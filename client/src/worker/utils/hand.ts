import { Grid, Direction } from "grid";
import { AC3Solver, DictionaryIndex, KNOWLEDGE_PIVOT } from "auto-fill";
import type { BlockedCell, RawSlot } from "auto-fill";
import { gridSignature } from "../../js/slots";
import type { KnowledgeOptions } from "./theme";

/**
 * AC-3 analysis of a grid for the "by hand" fill mode: letters still playable
 * per cell, domain size per slot, the squares that block the grid (and why),
 * plus ranked suggestions for the slot being edited.
 */

export interface HandSlot {
  id: number;
  direction: Direction;
  start: { x: number; y: number };
  length: number;
  /** Words still valid for the slot after AC-3 (0 when blocked). */
  domainSize: number;
  /** True when the slot is a root cause of a dead end (not a cascade victim). */
  blocked: boolean;
}

export interface HandAnalysis {
  /** Grid letters/definitions this analysis was computed on. */
  signature: string;
  /**
   * letters[y][x]: letter → number of words still using it at this square;
   * null for squares outside any slot (definitions, isolated cells).
   */
  letters: (Record<string, number> | null)[][];
  slots: HandSlot[];
  /** Squares that must change for the grid to become solvable. Slot ids index `slots`. */
  blockedCells: BlockedCell[];
  /** Ranked words for the requested slot (null when none was asked). */
  suggestions: { slotId: number; words: string[]; total: number } | null;
}

/** Each pass quarantines the root dead slots found so far; stop after this many. */
const MAX_PASSES = 8;
const MAX_SUGGESTIONS = 500;


function rawSlotsOf(grid: Grid): RawSlot[] {
  const raw: RawSlot[] = [];
  (["horizontal", "vertical"] as Direction[]).forEach((direction) => {
    grid.getWords(direction).forEach((b) => {
      if (b.length < 2) return;
      raw.push({ direction, cells: b.cells.map(({ x, y }) => ({ x, y })) });
    });
  });
  return raw;
}

function cellsOf(grid: Grid) {
  return grid.cells.map((row, y) =>
    row.map((cell, x) => ({ x, y, definition: cell.definition, text: cell.text }))
  );
}

function patternOf(grid: Grid, slot: RawSlot): string {
  return slot.cells.map(({ x, y }) => grid.cells[y][x].text.toUpperCase() || "*").join("");
}

/** Per-position letter counts of the words matching a slot's own letters. */
function patternLetters(dict: DictionaryIndex, grid: Grid, slot: RawSlot): Record<string, number>[] {
  const len = slot.cells.length;
  const out: Record<string, number>[] = slot.cells.map(() => ({}));
  const domain = dict.getMatchingWords(len, patternOf(grid, slot));
  if (!domain) return out;
  for (const word of dict.getWords(len, domain)) {
    for (let i = 0; i < len; i++) {
      const l = word[i];
      out[i][l] = (out[i][l] || 0) + 1;
    }
  }
  return out;
}

function intersect(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const res: Record<string, number> = {};
  for (const l in a) if (b[l]) res[l] = Math.min(a[l], b[l]);
  return res;
}

/** Solver state kept between requests so a focus change only re-ranks words. */
interface State {
  signature: string;
  solver: AC3Solver;
  /** Solver slot id → original slot id. */
  kept: number[];
  analysis: Omit<HandAnalysis, "suggestions">;
}
let cache: State | null = null;

function analyze(dict: DictionaryIndex, grid: Grid, signature: string): State {
  const raw = rawSlotsOf(grid);
  const cells = cellsOf(grid);
  const blockedCells: BlockedCell[] = [];
  const seen = new Set<string>();
  const quarantined = new Set<number>();

  let kept = raw.map((_, i) => i);
  let solver = new AC3Solver(dict);
  solver.buildGraph(cells, raw);
  let res = solver.solve();

  // A dead slot empties every slot it is connected to (cascade). Quarantine the
  // root causes and solve again, so the rest of the grid keeps real counts and
  // independent blocks elsewhere are found too.
  for (let pass = 0; res.hasDeadEnd && pass < MAX_PASSES; pass++) {
    for (const b of res.blockedCells) {
      const cell: BlockedCell = {
        ...b,
        slotId: kept[b.slotId],
        otherSlotId: b.otherSlotId === undefined ? undefined : kept[b.otherSlotId],
      };
      const key = `${cell.x},${cell.y}:${cell.slotId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      blockedCells.push(cell);
      quarantined.add(cell.slotId);
    }
    const next = kept.filter((id) => !quarantined.has(id));
    if (next.length === kept.length) break; // nothing new to set aside
    kept = next;
    solver = new AC3Solver(dict);
    solver.buildGraph(cells, kept.map((id) => raw[id]));
    res = solver.solve();
  }

  const domainOf = new Map<number, number>();
  kept.forEach((id, local) => domainOf.set(id, res.hasDeadEnd ? 0 : solver.getDomainSize(local)));

  const slots: HandSlot[] = raw.map((s, id) => ({
    id,
    direction: s.direction,
    start: s.cells[0],
    length: s.cells.length,
    domainSize: domainOf.get(id) ?? 0,
    blocked: quarantined.has(id),
  }));

  // Letters per square: from the solved domains, then narrowed by what each
  // quarantined slot's own letters still allow there.
  const letters: (Record<string, number> | null)[][] = grid.cells.map((row) => row.map(() => null));
  for (const row of res.cells) {
    for (const info of row) {
      if (info.empty && letters[info.y]?.[info.x] !== undefined) {
        letters[info.y][info.x] = res.hasDeadEnd ? {} : { ...info.possibilities };
      }
    }
  }
  for (const id of quarantined) {
    const own = patternLetters(dict, grid, raw[id]);
    raw[id].cells.forEach(({ x, y }, i) => {
      const cur = letters[y][x];
      letters[y][x] = cur ? intersect(cur, own[i]) : own[i];
    });
  }
  // A clash square is where the two sides share no letter.
  for (const b of blockedCells) {
    if (b.reason === "clash" && b.letters !== undefined && b.otherLetters !== undefined) {
      const ok = [...b.letters].filter((l) => b.otherLetters!.includes(l));
      if (!ok.length) letters[b.y][b.x] = {};
    }
  }

  return { signature, solver, kept, analysis: { signature, letters, slots, blockedCells } };
}

function suggestionsFor(
  state: State,
  grid: Grid,
  focus: { x: number; y: number } | null,
  dir: Direction | null,
  known?: KnowledgeOptions
): HandAnalysis["suggestions"] {
  if (!focus || !dir) return null;
  const b = grid.getBounds(focus, dir);
  if (!b || b.length < 2) return null;
  const slot = state.analysis.slots.find(
    (s) => s.direction === dir && s.start.x === b.start.x && s.start.y === b.start.y
  );
  if (!slot) return null;
  const local = state.kept.indexOf(slot.id);
  if (local < 0 || slot.blocked) return { slotId: slot.id, words: [], total: 0 };
  // Rank by crossing support, but let a word people know outrank an equally
  // supportive obscurity: same blend as the generating paths (see `theme.ts`).
  const weight = known?.knowabilityWeight ?? 0;
  const tax = (word: string): number =>
    weight === 0
      ? 0
      : weight * ((known?.knowability?.get(word) ?? KNOWLEDGE_PIVOT) - KNOWLEDGE_PIVOT);
  const forSlot = state.solver.suggest(local, MAX_SUGGESTIONS);
  const ordered =
    weight === 0
      ? forSlot
      : forSlot
          .map((w) => ({ w, blend: w.score + tax(w.word) }))
          .sort((a, b) => b.blend - a.blend)
          .map((e) => e.w);
  const words = ordered.map((w) => w.word);
  return { slotId: slot.id, words, total: Math.max(words.length, slot.domainSize) };
}

export function analyzeHand(
  dict: DictionaryIndex | null,
  gridJson: string,
  focus: { x: number; y: number } | null,
  dir: Direction | null,
  known?: KnowledgeOptions
): HandAnalysis | null {
  if (!dict) return null;
  const grid = Grid.unserialize(gridJson);
  const signature = gridSignature(grid);
  if (!cache || cache.signature !== signature) cache = analyze(dict, grid, signature);
  return { ...cache.analysis, suggestions: suggestionsFor(cache, grid, focus, dir, known) };
}

/** Forget the cached solver (the dictionary changed). */
export function resetHand() {
  cache = null;
}
