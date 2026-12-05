import { Grid, Direction } from "grid";
import { AC3Solver, AnytimeFiller, DictionaryIndex, Filler, scorePlacements } from "auto-fill";
import type { FillReason, FillResult, Placement, RawSlot, PlacementCandidate } from "auto-fill";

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

/**
 * The grid's word slots in the shape `AC3Solver`/`Filler` expect (length ≥ 2).
 *
 * Shared with the deep worker (`workers/deep.ts`) so both sides derive slots
 * identically — the plan a worker recomputes and the grid the pool sent must
 * agree on slot ids.
 */
export function buildRawSlots(grid: Grid): RawSlot[] {
  const raw: RawSlot[] = [];
  (["horizontal", "vertical"] as Direction[]).forEach((direction) => {
    grid.getWords(direction).forEach((b) => {
      if (b.length < 2) return;
      raw.push({ direction, cells: b.cells.map(({ x, y }) => ({ x, y })) });
    });
  });
  return raw;
}

/** Words already fully placed in the grid (used to penalize redundancy). */
function getPlacedWords(grid: Grid): Set<string> {
  const placed = new Set<string>();
  (["horizontal", "vertical"] as Direction[]).forEach((direction) => {
    grid.getWords(direction).forEach((b) => {
      if (b.length < 2) return;
      if (b.cells.some(({ x, y }) => !grid.cells[y][x].text.length)) return;
      placed.add(b.cells.map(({ x, y }) => grid.cells[y][x].text).join(""));
    });
  });
  return placed;
}

/**
 * Grid cells in the shape AC3Solver expects (`cells[y][x]`), shared with the
 * deep worker like {@link buildRawSlots}.
 */
export function toCells(grid: Grid) {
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

  const placed = getPlacedWords(grid);
  candidates.sort((a, b) => {
    const pa = placed.has(a.word) ? 1 : 0;
    const pb = placed.has(b.word) ? 1 : 0;
    if (pa !== pb) return pa - pb; // non-placed words first (redundancy penalty)
    return b.possibilities - a.possibilities || b.relevance - a.relevance;
  });
  return { candidates: candidates.slice(0, topN), slots, heat, deadSlots, hasDeadEnd };
}

/**
 * Relevance penalty subtracted from words already placed in the grid, so the
 * solver avoids reusing them. Theme relevance is normalized to [-1, 1] and is
 * ≤ 1 for a match, so a penalty of 1 drops any placed word to (or below) a
 * non-theme word in the ranking.
 */
const REDUNDANCY_PENALTY = 1;

function buildPriority(
  vectors: ThemeVectors | null,
  theme: string | null,
  topN: number,
  placed?: Set<string>
): Map<string, number> | undefined {
  if (!vectors || !theme) return undefined;
  const query = embedQuery(vectors, theme);
  if (!query) return undefined;
  const ranked = rankCandidates(vectors, query, Math.max(topN, 300));
  const map = new Map<string, number>();
  for (const r of ranked) {
    map.set(r.word, placed?.has(r.word) ? r.relevance - REDUNDANCY_PENALTY : r.relevance);
  }
  return map;
}

/**
 * Verdict of the interactive click path on one placement
 * (`solver-completeness.md` §1).
 *
 * - `solved` — a full fill exists with this word in place: commit it.
 * - `unsolved` — the bounded search reached a verdict that the cap cannot
 *   change: a root dead end, or a tree fully explored without hitting the
 *   candidate cap. No fill exists with this word in place.
 * - `unknown` — **inconclusive**: the search was cut (3 s wall clock, node
 *   budget) or it ran out of candidate cap, so its "no fill" rests on a
 *   truncated candidate list. It must never be shown as "this word breaks the
 *   grid".
 */
export type PlaceStatus = "solved" | "unsolved" | "unknown";

export interface PlaceResult {
  status: PlaceStatus;
  /** Slots that died during the search: the witness for an unblocking edit. */
  deadSlots: number[];
}

/**
 * Map a bounded fill to the tri-state click verdict — the click path may only
 * claim what it actually computed:
 *
 * | fill result                                   | verdict      |
 * | --------------------------------------------- | ------------ |
 * | `solved`                                      | `solved`     |
 * | `unsolved` + `dead-end`                       | `unsolved`   |
 * | `unsolved` + `exhausted`, `!bounds.truncated` | `unsolved`   |
 * | `unsolved` + `exhausted`, `bounds.truncated`  | `unknown`    |
 * | `unsolved` + `budget`                         | `unknown`    |
 *
 * `dead-end` is a root inconsistency, so it is candidate-cap independent and a
 * real verdict. An `exhausted` tree is a verdict **only when the candidate cap
 * never cut a slot's list**: the click path runs with `maxCandidates: 40`, so a
 * truncated exhaustion proves merely "no fill up to 40 candidates per slot" —
 * relative, hence `unknown`, exactly like the `budget` cut it is easy to
 * confuse it with.
 */
export function placeStatus(result: FillResult): PlaceStatus {
  if (result.status === "solved") return "solved";
  if (result.reason === "dead-end") return "unsolved";
  if (result.reason === "exhausted") {
    return result.bounds.truncated ? "unknown" : "unsolved";
  }
  // `budget`: interrupted, inconclusive by construction.
  return "unknown";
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
 *
 * This stays the **approximate** tier (`solver-completeness.md` §3): bounded by
 * 40 candidates per slot and 3 s of wall clock, run on every click. So it
 * answers tri-state — the caller must render `"unknown"` as "couldn't verify",
 * never as a dead end. Only the deep tier (the worker pool) may claim that a
 * grid cannot be filled.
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
  // No dictionary ⇒ no fill is possible at all (every slot is filled from it),
  // so this placement cannot complete anything: a verdict, not a cut.
  if (!dict) return { status: "unsolved", deadSlots: [] };

  // The word does not fit a word slot as entered (single cell) — dead end.
  const bounds = grid.getBounds(start, direction);
  if (bounds.length < 2) return { status: "unsolved", deadSlots: [] };
  const pattern = bounds.cells
    .map((c) => (c.text.length ? c.text : "*"))
    .join("");
  // The word contradicts letters already in the slot — a real dead end.
  if (!matchesPattern(word, pattern)) return { status: "unsolved", deadSlots: [] };

  const cells = toCells(grid);
  bounds.cells.forEach(({ x, y }, i) => {
    cells[y][x] = { ...cells[y][x], text: word[i] };
  });

  const rawSlots = buildRawSlots(grid);
  const priority = buildPriority(vectors, theme, topN, getPlacedWords(grid));
  const deadline = Date.now() + 3000;
  const filler = new Filler(dict);
  const result = filler.fill(cells, rawSlots, {
    priority,
    maxCandidates: 40,
    shouldStop: () => Date.now() > deadline,
  });

  return {
    status: placeStatus(result),
    deadSlots: result.status === "solved" ? [] : result.deadSlots,
  };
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
  const priority = buildPriority(vectors, theme, topN, getPlacedWords(grid));

  const filler = new Filler(dict);
  const result = filler.fill(cells, rawSlots, { priority, maxCandidates: 40 });

  return result.status === "solved"
    ? { status: "solved", placements: result.placements, deadSlots: [] }
    : { status: "unsolved", placements: result.placements, deadSlots: result.deadSlots };
}

/** One candidate for the recommended slot in step mode. */
export interface StepCandidate {
  word: string;
  /** Total word possibilities remaining after placing this word; 0 = dead end. */
  possibilities: number;
  /** Theme relevance (0 when no theme/vectors). */
  relevance: number;
  /** False when placing the word dead-ends the grid (possibilities === 0). */
  safe: boolean;
}

export interface StepResult {
  /** The recommended slot, or null when none remains. */
  slot: SlotInfo | null;
  candidates: StepCandidate[];
  slots: SlotInfo[];
  heat: ThemeHeat[];
  deadSlots: number[];
  hasDeadEnd: boolean;
  /**
   * True when a theme is set but no theme word fits any remaining empty slot.
   * The UI uses this to guide the user from "place theme words" to
   * "complete with whatever fits" (deepen).
   */
  themeExhausted: boolean;
}

/**
 * Theme words that fit a slot's current domain, ranked by relevance desc.
 * Only words with positive relevance are returned, so the caller can tell
 * whether a slot can actually host an on-theme word.
 */
function themeWordsForSlot(
  slotId: number,
  solver: AC3Solver,
  priority: Map<string, number>
): { word: string; relevance: number }[] {
  const out: { word: string; relevance: number }[] = [];
  for (const word of solver.getWords(slotId)) {
    const relevance = priority.get(word) ?? 0;
    if (relevance > 0) out.push({ word, relevance });
  }
  out.sort((a, b) => b.relevance - a.relevance);
  return out;
}

/**
 * Step mode: propose a single next placement, biased toward theme words.
 *
 * Slot choice (phase 2 "place the theme words first"): prefer empty slots that
 * can host a theme word; among those, pick the most constrained (MRV, degree
 * tie-break). When no theme word fits anywhere, fall back to plain MRV (phase 3
 * "complete with whatever fits") and set `themeExhausted`.
 *
 * Candidates are ranked theme-relevance first, then freedom; theme words that
 * fit the slot are always included (not pruned by the freedom top-K). One
 * graph + one AC-3 pass is reused for batched scoring.
 */
export function nextPlacement(
  dict: DictionaryIndex | null,
  vectors: ThemeVectors | null,
  theme: string,
  gridJson: string,
  topN: number,
  skipped: number[] = []
): StepResult {
  const grid = Grid.unserialize(gridJson);
  const slots = buildSlots(grid);
  const rawSlots = buildRawSlots(grid);
  if (!dict) {
    return { slot: null, candidates: [], slots, heat: [], deadSlots: [], hasDeadEnd: false, themeExhausted: false };
  }

  const solver = new AC3Solver(dict);
  solver.buildGraph(toCells(grid), rawSlots);
  const res = solver.solve();
  const deadSet = new Set(res.deadSlots);
  for (const slot of slots) {
    slot.domainSize = solver.getDomainSize(slot.id);
    slot.dead = deadSet.has(slot.id);
  }
  const heat = buildHeat(grid, slots);
  const skipSet = new Set(skipped);

  const empty = slots.filter(
    (s) => s.empty && !s.dead && solver.getDomainSize(s.id) > 0 && !skipSet.has(s.id)
  );
  if (empty.length === 0) {
    return {
      slot: null,
      candidates: [],
      slots,
      heat,
      deadSlots: res.deadSlots,
      hasDeadEnd: res.hasDeadEnd,
      themeExhausted: false,
    };
  }

  const placed = getPlacedWords(grid);
  const priority = buildPriority(vectors, theme, topN);

  // Prefer slots that can host a (not-yet-placed) theme word.
  const themeBySlot = new Map<number, { word: string; relevance: number }[]>();
  const themeSlots: SlotInfo[] = [];
  if (priority) {
    for (const s of empty) {
      const tw = themeWordsForSlot(s.id, solver, priority).filter(
        (t) => !placed.has(t.word)
      );
      if (tw.length > 0) {
        themeBySlot.set(s.id, tw);
        themeSlots.push(s);
      }
    }
  }
  const themeExhausted = !!priority && themeSlots.length === 0;

  const candidatesPool = themeSlots.length > 0 ? themeSlots : empty;
  const target = candidatesPool.reduce((a, b) => {
    const da = solver.getDomainSize(a.id);
    const db = solver.getDomainSize(b.id);
    if (da !== db) return da <= db ? a : b;
    return solver.getCrossingCount(a.id) >= solver.getCrossingCount(b.id) ? a : b;
  });

  // Candidates: theme words first (relevance desc), then freedom-ranked words.
  // Words already placed in the grid are penalized (sorted to the bottom).
  const picked: { word: string; relevance: number; score: number }[] = [];
  const seen = new Set<string>();
  for (const t of priority ? themeWordsForSlot(target.id, solver, priority) : []) {
    picked.push({ word: t.word, relevance: t.relevance, score: 0 });
    seen.add(t.word);
  }
  for (const s of solver.suggest(target.id, Math.max(topN, 50))) {
    if (seen.has(s.word)) continue;
    picked.push({ word: s.word, relevance: 0, score: s.score });
    if (picked.length >= topN) break;
  }
  picked.sort((a, b) => {
    const pa = placed.has(a.word) ? 1 : 0;
    const pb = placed.has(b.word) ? 1 : 0;
    if (pa !== pb) return pa - pb; // non-placed first
    if (a.relevance !== b.relevance) return b.relevance - a.relevance;
    return b.score - a.score;
  });
  const top = picked.slice(0, topN);

  const placementCandidates: PlacementCandidate[] = top.map((s) => ({
    slotId: target.id,
    word: s.word,
  }));
  const scores = scorePlacements(dict, toCells(grid), rawSlots, placementCandidates, solver);
  const byWord = new Map(scores.map((s) => [s.word, s.possibilities]));

  const candidates: StepCandidate[] = top.map((s) => {
    const possibilities = byWord.get(s.word) ?? 0;
    return {
      word: s.word,
      possibilities,
      relevance: s.relevance,
      safe: possibilities > 0,
    };
  });

  return {
    slot: target,
    candidates,
    slots,
    heat,
    deadSlots: res.deadSlots,
    hasDeadEnd: res.hasDeadEnd,
    themeExhausted,
  };
}

export interface DeepenProgress {
  depth: number;
  nodes: number;
  solutions: number;
  best: number | null;
  tier: number;
  maxCandidates: number;
}

export interface DeepenSolution {
  placements: Placement[];
  quality: number;
}

export interface DeepenResult {
  status: "solved" | "unsolved";
  placements: Placement[];
  deadSlots: number[];
  quality: number;
  /**
   * Why the run ended without a fill, forwarded from `AnytimeResult.reason`
   * (`solver-completeness.md` §1):
   *
   * - `"budget"` — the ladder was **cut** (the 5 s wall clock or `shouldStop`):
   *   inconclusive, so it must never be shown as "this grid cannot be
   *   finished";
   * - `"dead-end"` / `"exhausted"` — a verdict (the ladder reached one);
   * - `null` — the grid was solved.
   */
  reason: FillReason | null;
}

/**
 * Deepen mode: run an anytime, iterative-deepening search. Streams every new
 * best solution to `onSolution` and throttled progress to `onProgress`, and
 * returns the best found when the budget (`timeBudgetMs` or `shouldStop`) is
 * exhausted.
 *
 * Because that budget is a **wall clock**, an unsolved result is only a verdict
 * when `reason` is `"dead-end"`/`"exhausted"`; `"budget"` means the run was cut
 * and proves nothing. Callers must keep the two apart
 * (see `utils/deepen.ts::deepenPresentation`).
 */
export function deepenGrid(
  dict: DictionaryIndex | null,
  vectors: ThemeVectors | null,
  gridJson: string,
  theme: string | null,
  topN: number,
  timeBudgetMs: number,
  onSolution: (s: DeepenSolution) => void,
  onProgress: (p: DeepenProgress) => void,
  shouldStop?: () => boolean
): DeepenResult {
  if (!dict) {
    // Nothing ran at all, so there is no verdict to report — and
    // `reason: null` means "solved". `budget` is the inconclusive reason.
    return { status: "unsolved", placements: [], deadSlots: [], quality: 0, reason: "budget" };
  }
  const grid = Grid.unserialize(gridJson);
  const cells = toCells(grid);
  const rawSlots = buildRawSlots(grid);
  const priority = buildPriority(vectors, theme, topN, getPlacedWords(grid));

  const anytime = new AnytimeFiller(dict);
  const result = anytime.search(cells, rawSlots, {
    priority,
    timeBudgetMs,
    shouldStop,
    onSolution: (placements, quality) => onSolution({ placements, quality }),
    onProgress,
  });

  return result.status === "solved"
    ? {
        status: "solved",
        placements: result.placements,
        deadSlots: [],
        quality: result.quality,
        reason: null,
      }
    : {
        status: "unsolved",
        placements: [],
        deadSlots: result.deadSlots,
        quality: 0,
        reason: result.reason,
      };
}
