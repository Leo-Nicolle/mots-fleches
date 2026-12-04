import { Grid, Direction } from "grid";
import { AC3Solver, DictionaryIndex, Filler, scorePlacements } from "auto-fill";
import type { Placement, RawSlot, PlacementCandidate } from "auto-fill";

/** A parsed per-locale embedding asset (see scripts/build-embeddings.mjs). */
export interface ThemeVectors {
  dim: number;
  words: string[];
  index: Map<string, number>;
  matrix: Int8Array;
}

/** A grid word slot with the info the theme UI needs to place words. */
export interface SlotInfo {
  id: number;
  direction: Direction;
  pattern: string;
  length: number;
  start: { x: number; y: number };
  cells: { x: number; y: number }[];
  empty: boolean;
  /** Number of dictionary words still valid for this slot after AC-3 (0 = dead). */
  domainSize: number;
  /** True when no dictionary word fits this slot. */
  dead: boolean;
}

export interface ThemeCandidate {
  word: string;
  relevance: number;
  fitSlots: number[];
  /** Total word possibilities remaining after placing this word; 0 = dead end. */
  possibilities: number;
  /** False when placing the word dead-ends the grid (possibilities === 0). */
  safe: boolean;
}

/** Per-cell heat: the smallest slot domain passing through the empty cell. */
export interface ThemeHeat {
  x: number;
  y: number;
  domain: number;
}

export interface ThemeResult {
  candidates: ThemeCandidate[];
  slots: SlotInfo[];
  heat: ThemeHeat[];
  deadSlots: number[];
  hasDeadEnd: boolean;
}

/** Matches scripts/build-embeddings.mjs normalizeDictWord. */
export function normalizeWord(w: string): string {
  return w
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ ?'?-?/g, "")
    .toUpperCase();
}

export function parseVectors(buffer: ArrayBuffer): ThemeVectors {
  const view = new DataView(buffer);
  let off = 0;
  const magic = String.fromCharCode(
    view.getUint8(off),
    view.getUint8(off + 1),
    view.getUint8(off + 2),
    view.getUint8(off + 3),
    view.getUint8(off + 4)
  );
  off += 5;
  if (magic !== "MFVEC") throw new Error("bad embedding asset magic");
  const version = view.getUint8(off);
  off += 1;
  if (version !== 1) throw new Error(`unsupported embedding version ${version}`);
  const dim = view.getUint32(off, true);
  off += 4;
  const count = view.getUint32(off, true);
  off += 4;

  const words: string[] = new Array(count);
  const index = new Map<string, number>();
  const matrix = new Int8Array(count * dim);
  const decoder = new TextDecoder("utf-8");

  for (let i = 0; i < count; i++) {
    const len = view.getUint16(off, true);
    off += 2;
    const word = decoder.decode(new Uint8Array(buffer, off, len));
    off += len;
    words[i] = word;
    index.set(word, i);
    for (let d = 0; d < dim; d++) {
      matrix[i * dim + d] = view.getInt8(off + d);
    }
    off += dim;
  }
  return { dim, words, index, matrix };
}

/** Embed a free-text theme by averaging the vectors of its tokens. */
export function embedQuery(vectors: ThemeVectors, query: string): Float32Array | null {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  const acc = new Float32Array(vectors.dim);
  let n = 0;
  for (const token of tokens) {
    const idx = vectors.index.get(normalizeWord(token));
    if (idx === undefined) continue;
    const base = idx * vectors.dim;
    for (let d = 0; d < vectors.dim; d++) acc[d] += vectors.matrix[base + d];
    n++;
  }
  if (n === 0) return null;
  let sum = 0;
  for (let d = 0; d < vectors.dim; d++) sum += acc[d] * acc[d];
  const norm = Math.sqrt(sum) || 1;
  for (let d = 0; d < vectors.dim; d++) acc[d] /= norm;
  return acc;
}

/** Rank all words by cosine similarity to the query (≈ dot/127). */
export function rankCandidates(
  vectors: ThemeVectors,
  query: Float32Array,
  topN: number
): { word: string; relevance: number }[] {
  const { words, matrix, dim } = vectors;
  const scores: { word: string; relevance: number }[] = new Array(words.length);
  for (let i = 0; i < words.length; i++) {
    let dot = 0;
    const base = i * dim;
    for (let d = 0; d < dim; d++) dot += matrix[base + d] * query[d];
    scores[i] = { word: words[i], relevance: dot / 127 };
  }
  scores.sort((a, b) => b.relevance - a.relevance);
  return scores.slice(0, topN);
}

function isPlaceable(word: string): boolean {
  if (word.length < 2) return false;
  for (let i = 0; i < word.length; i++) {
    const c = word.charCodeAt(i);
    if (c < 65 || c > 90) return false;
  }
  return true;
}

function buildSlots(grid: Grid): SlotInfo[] {
  const slots: SlotInfo[] = [];
  (["horizontal", "vertical"] as Direction[]).forEach((direction) => {
    grid.getWords(direction).forEach((b) => {
      if (b.length < 2) return;
      const pattern = b.cells
        .map(({ x, y }) => (grid.cells[y][x].text.length ? grid.cells[y][x].text : "*"))
        .join("");
      slots.push({
        id: slots.length,
        direction,
        pattern,
        length: b.length,
        start: { x: b.start.x, y: b.start.y },
        cells: b.cells.map(({ x, y }) => ({ x, y })),
        empty: b.cells.some(({ x, y }) => !grid.cells[y][x].text.length),
        domainSize: 0,
        dead: false,
      });
    });
  });
  return slots;
}

function buildRawSlots(grid: Grid): RawSlot[] {
  const raw: RawSlot[] = [];
  (["horizontal", "vertical"] as Direction[]).forEach((direction) => {
    grid.getWords(direction).forEach((b) => {
      if (b.length < 2) return;
      raw.push({ direction, cells: b.cells.map(({ x, y }) => ({ x, y })) });
    });
  });
  return raw;
}

/** Grid cells in the shape AC3Solver expects. */
function toCells(grid: Grid) {
  return grid.cells.map((row, y) =>
    row.map((cell, x) => ({
      x,
      y,
      definition: cell.definition,
      text: cell.text,
    }))
  );
}

function matchesPattern(word: string, pattern: string): boolean {
  if (word.length !== pattern.length) return false;
  for (let i = 0; i < word.length; i++) {
    const p = pattern[i];
    if (p !== "*" && p !== word[i]) return false;
  }
  return true;
}

function wordMatchesSlot(word: string, slot: SlotInfo): boolean {
  return matchesPattern(word, slot.pattern);
}

function buildHeat(grid: Grid, slots: SlotInfo[]): ThemeHeat[] {
  const byCell = new Map<string, number>();
  for (const slot of slots) {
    for (const { x, y } of slot.cells) {
      if (grid.cells[y][x].text.length) continue; // only empty letter cells
      const key = `${x},${y}`;
      const cur = byCell.get(key);
      if (cur === undefined || slot.domainSize < cur) {
        byCell.set(key, slot.domainSize);
      }
    }
  }
  return [...byCell.entries()].map(([key, domain]) => {
    const [x, y] = key.split(",").map(Number);
    return { x, y, domain };
  });
}

/**
 * Resolve a theme: top-N candidates that currently fit somewhere in the grid,
 * ordered by freedom (most possibilities left) first, then relevance.
 */
export function resolveTheme(
  dict: DictionaryIndex | null,
  vectors: ThemeVectors | null,
  theme: string,
  gridJson: string,
  topN: number
): ThemeResult {
  const grid = Grid.unserialize(gridJson);
  if (!dict) {
    return { candidates: [], slots: buildSlots(grid), heat: [], deadSlots: [], hasDeadEnd: false };
  }

  const slots = buildSlots(grid);
  const rawSlots = buildRawSlots(grid);
  const solver = new AC3Solver(dict);
  solver.buildGraph(toCells(grid), rawSlots);
  const res = solver.solve();
  const deadSet = new Set(res.deadSlots);
  for (const slot of slots) {
    slot.domainSize = solver.getDomainSize(slot.id);
    slot.dead = deadSet.has(slot.id);
  }
  const heat = buildHeat(grid, slots);
  const deadSlots = res.deadSlots;
  const hasDeadEnd = res.hasDeadEnd;

  if (!vectors) return { candidates: [], slots, heat, deadSlots, hasDeadEnd };

  const query = embedQuery(vectors, theme);
  if (!query) return { candidates: [], slots, heat, deadSlots, hasDeadEnd };

  const pool = Math.max(topN, 200);
  const ranked = rankCandidates(vectors, query, pool);

  // Score every fitting theme word by how many possibilities it leaves after
  // placement. One graph + one initial AC-3 pass, then a cheap incremental
  // delta per candidate (batched scoring, optimization C) instead of a full
  // AC-3 pass per candidate.
  const candidates: ThemeCandidate[] = [];
  const placementCandidates: PlacementCandidate[] = [];
  for (const { word, relevance } of ranked) {
    if (!isPlaceable(word)) continue;
    const fitSlots = slots.filter((s) => s.empty && wordMatchesSlot(word, s)).map((s) => s.id);
    if (fitSlots.length === 0) continue;

    placementCandidates.push({ slotId: fitSlots[0], word });
    candidates.push({ word, relevance, fitSlots, possibilities: 0, safe: false });
  }

  const scores = scorePlacements(dict, toCells(grid), rawSlots, placementCandidates, solver);
  const scoreByPlacement = new Map<string, number>();
  for (const s of scores) scoreByPlacement.set(`${s.slotId}:${s.word}`, s.possibilities);

  for (const c of candidates) {
    c.possibilities = scoreByPlacement.get(`${c.fitSlots[0]}:${c.word}`) ?? 0;
    c.safe = c.possibilities > 0;
  }

  candidates.sort((a, b) => b.possibilities - a.possibilities || b.relevance - a.relevance);
  return { candidates: candidates.slice(0, topN), slots, heat, deadSlots, hasDeadEnd };
}

function buildPriority(
  vectors: ThemeVectors | null,
  theme: string | null,
  topN: number
): Map<string, number> | undefined {
  if (!vectors || !theme) return undefined;
  const query = embedQuery(vectors, theme);
  if (!query) return undefined;
  const ranked = rankCandidates(vectors, query, Math.max(topN, 300));
  return new Map(ranked.map((r) => [r.word, r.relevance]));
}

export interface PlaceResult {
  solved: boolean;
  deadSlots: number[];
}

export interface FinishResult {
  status: "solved" | "unsolved";
  placements: Placement[];
  deadSlots: number[];
}

/**
 * Check whether the grid can still be completed if `word` is placed at
 * `start`/`direction`. Runs a real backtracking fill (bounded), so it rejects
 * placements that only arc-consistency would wrongly accept.
 */
export function canPlace(
  dict: DictionaryIndex | null,
  vectors: ThemeVectors | null,
  gridJson: string,
  word: string,
  start: { x: number; y: number },
  direction: Direction,
  theme: string | null,
  topN: number
): PlaceResult {
  const grid = Grid.unserialize(gridJson);
  if (!dict) return { solved: false, deadSlots: [] };

  const bounds = grid.getBounds(start, direction);
  if (bounds.length < 2) return { solved: false, deadSlots: [] };
  const pattern = bounds.cells
    .map((c) => (c.text.length ? c.text : "*"))
    .join("");
  if (!matchesPattern(word, pattern)) return { solved: false, deadSlots: [] };

  const cells = toCells(grid);
  bounds.cells.forEach(({ x, y }, i) => {
    cells[y][x] = { ...cells[y][x], text: word[i] };
  });

  const rawSlots = buildRawSlots(grid);
  const priority = buildPriority(vectors, theme, topN);
  const deadline = Date.now() + 3000;
  const filler = new Filler(dict);
  const result = filler.fill(cells, rawSlots, {
    priority,
    maxCandidates: 40,
    shouldStop: () => Date.now() > deadline,
  });

  return result.status === "solved"
    ? { solved: true, deadSlots: [] }
    : { solved: false, deadSlots: result.deadSlots };
}

/** Complete the grid with backtracking, biased toward theme words. */
export function finishGrid(
  dict: DictionaryIndex,
  vectors: ThemeVectors | null,
  gridJson: string,
  theme: string | null,
  topN: number
): FinishResult {
  const grid = Grid.unserialize(gridJson);
  const cells = grid.cells.map((row, y) =>
    row.map((cell, x) => ({
      x,
      y,
      definition: cell.definition,
      text: cell.text,
    }))
  );
  const rawSlots = buildRawSlots(grid);
  const priority = buildPriority(vectors, theme, topN);

  const filler = new Filler(dict);
  const result = filler.fill(cells, rawSlots, { priority, maxCandidates: 40 });

  return result.status === "solved"
    ? { status: "solved", placements: result.placements, deadSlots: [] }
    : { status: "unsolved", placements: result.placements, deadSlots: result.deadSlots };
}
