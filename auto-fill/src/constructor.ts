import { popcountAnd } from "./bitset";
import { knowabilityTax, type Knowability } from "./knowability";
import { solutionQuality } from "./scoring";
import type { DictionaryIndex } from "./dictionary-index";
import type { Direction, GridCell } from "./ac3-solver";
import { buildRuns } from "./slots";
import type { Run } from "./slots";

// ─── Types ──────────────────────────────────────────────────────────────

/** One committed placement, in the order it was placed. */
export interface ConstructorPlacement {
  direction: Direction;
  cells: { x: number; y: number }[];
  word: string;
  /** The Definition cell added just past the word (null when word fills the run). */
  definitionAdded: { x: number; y: number } | null;
  /** The mirrored Definition under 180° symmetry (null when symmetry off or none). */
  definitionMirrored: { x: number; y: number } | null;
}

export type RunOrder = "light" | "mrv";

export interface ConstructorOptions {
  rows: number;
  cols: number;
  /** Run-selection order. Default "light". */
  runOrder?: RunOrder;
  /** 180° rotational symmetry of the Definition pattern. Default false. */
  symmetry?: boolean;
  /** Initial Definition cells before any word is placed. Default [] (open grid). */
  seed?: { x: number; y: number }[];
  /** Per-word theme relevance (higher = preferred). Optional. */
  priority?: Map<string, number>;
  /**
   * Per-word knowability in zipf units (higher = more likely known, see
   * `scripts/build-frequency.mjs`). Optional; it is a *soft* term added to the
   * freedom score, so the rare tail stays reachable as an escape.
   */
  knowability?: Knowability;
  /**
   * Weight of the knowability term. Default 0 (off). 0.5 was measured to keep
   * the search converging while moving the placed words from the rare tail to
   * the known core (see `.agents/notes/word-knowability.md`).
   */
  knowabilityWeight?: number;
  /** Max candidates tried per run before backtracking. Default 60 (like Filler). */
  maxCandidates?: number;
  /** Deterministic node budget (placement commits). Default Infinity. */
  maxNodes?: number;
  /** Wall-clock budget (ms). Default none. */
  timeBudgetMs?: number;
  /** Return true to abort. */
  shouldStop?: () => boolean;
  /** Anytime: fires for every *new best* complete grid (never stop at first). */
  onSolution?: (solution: ConstructorSolution) => void;
  /** Throttled progress (see Filler). */
  onProgress?: (progress: ConstructorProgress) => void;
  progressIntervalMs?: number;
}

export interface ConstructorSolution {
  /** Complete grid (letters + definitions). */
  cells: GridCell[][];
  /** Full placement history. */
  placements: ConstructorPlacement[];
  /** solutionQuality(). */
  quality: number;
}

export interface ConstructorProgress {
  /** Placements currently committed. */
  depth: number;
  /** Placement commits explored. */
  nodes: number;
  /** Complete grids found. */
  solutions: number;
  /** Best quality so far. */
  best: number | null;
}

export type ConstructorReason = "dead-end" | "exhausted" | "budget";

export type ConstructorResult =
  | {
      status: "solved";
      cells: GridCell[][];
      placements: ConstructorPlacement[];
      quality: number;
      nodes: number;
    }
  | {
      status: "unsolved";
      reason: ConstructorReason;
      nodes: number;
    };

/** Why a single `applyPlacement` was rejected by the oracle. */
export type PlacementReason = "dead-end" | "one-letter" | "disconnect" | "symmetry";

/** One ranked candidate word for a run (step-mode `proposeNext`). */
export interface ConstructorCandidate {
  word: string;
  /** Freedom score (log-sum of cross-support, dictionary-based). */
  score: number;
  /** Theme relevance from `priority` (0 when unknown). */
  relevance: number;
}

export interface ConstructorStats {
  /** Fully-filled runs of length ≥ 2 (the words currently on the board). */
  wordsPlaced: number;
  /** Definition cells not part of the seed. */
  definitionsAdded: number;
  /** Runs of length ≥ 2 with at least one empty Letter cell. */
  openRunsRemaining: number;
  /** Always null in step mode (no complete grid → no solutionQuality). */
  bestQuality: number | null;
}

export interface ProposeNextOptions {
  symmetry?: boolean;
  seed?: { x: number; y: number }[];
  priority?: Map<string, number>;
  /** Per-word knowability (zipf); see {@link ConstructorOptions.knowability}. */
  knowability?: Knowability;
  /** Weight of the knowability term. Default 0 (off). */
  knowabilityWeight?: number;
  runOrder?: RunOrder;
  /** Number of candidates returned. Default 5 (the plan's top-5). */
  topN?: number;
  /** Candidate cap passed to the ranking. Default 60. */
  maxCandidates?: number;
}

export interface ProposeNextResult {
  /** The current Run, or null when complete or stuck. */
  run: Run | null;
  candidates: ConstructorCandidate[];
  stats: ConstructorStats;
}

export interface ApplyPlacementOptions {
  symmetry?: boolean;
  seed?: { x: number; y: number }[];
  priority?: Map<string, number>;
  runOrder?: RunOrder;
}

export type ApplyPlacementResult =
  | {
      ok: true;
      cells: GridCell[][];
      definitionAdded: { x: number; y: number } | null;
      definitionMirrored: { x: number; y: number } | null;
    }
  | {
      ok: false;
      reason: PlacementReason;
      definitionAdded: null;
      definitionMirrored: null;
    };

// ─── Shared internals (one copy, used by construct() AND the step primitives) ─

interface CellChange {
  x: number;
  y: number;
  prevDefinition: boolean;
  prevText: string;
}

type WritePlacementResult =
  | {
      ok: true;
      changes: CellChange[];
      definitionAdded: { x: number; y: number } | null;
      definitionMirrored: { x: number; y: number } | null;
    }
  | { ok: false; reason: PlacementReason };

function copyCells(cells: GridCell[][]): GridCell[][] {
  return cells.map((row) => row.map((c) => ({ ...c })));
}

function makeOpenCells(rows: number, cols: number): GridCell[][] {
  return Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) => ({ x, y, definition: false, text: "" }))
  );
}

function undoChanges(cells: GridCell[][], changes: CellChange[]): void {
  for (let i = changes.length - 1; i >= 0; i--) {
    const c = changes[i];
    cells[c.y][c.x].definition = c.prevDefinition;
    cells[c.y][c.x].text = c.prevText;
  }
}

/**
 * Write a word into a run, adding the terminating Definition (and, under
 * symmetry, its mirror). The contract's `placeWord`.
 *
 * - Write `word` into `run.cells[0..word.length-1]`.
 * - When `word.length < run.length`, set `run.cells[word.length]` to a
 *   Definition (`definition: true, text: ""`). The cell must be empty — a
 *   crossing word may already occupy it, in which case the placement is
 *   rejected (`"dead-end"`).
 * - Under symmetry, mirror the Definition to `(cols-1-x, rows-1-y)` (180°
 *   rotational symmetry). The mirror is skipped when it is the same cell (grid
 *   center); rejected (`"symmetry"`) when it lands on a filled Letter cell.
 *
 * On success the cells are left mutated and the caller receives the change
 * record (for undo); on failure the cells are already reverted.
 */
function writePlacement(
  cells: GridCell[][],
  run: Run,
  word: string,
  symmetry: boolean
): WritePlacementResult {
  const rows = cells.length;
  const cols = cells[0].length;
  const changes: CellChange[] = [];
  const record = (x: number, y: number): void => {
    changes.push({ x, y, prevDefinition: cells[y][x].definition, prevText: cells[y][x].text });
  };
  const revert = (): void => undoChanges(cells, changes);

  for (let i = 0; i < word.length; i++) {
    const { x, y } = run.cells[i];
    record(x, y);
    cells[y][x].text = word[i];
    cells[y][x].definition = false;
  }

  let definitionAdded: { x: number; y: number } | null = null;
  let definitionMirrored: { x: number; y: number } | null = null;

  if (word.length < run.length) {
    const { x, y } = run.cells[word.length];
    if (cells[y][x].text !== "") {
      revert();
      return { ok: false, reason: "dead-end" };
    }
    record(x, y);
    cells[y][x].definition = true;
    cells[y][x].text = "";
    definitionAdded = { x, y };

    if (symmetry) {
      const mx = cols - 1 - x;
      const my = rows - 1 - y;
      if (mx === x && my === y) {
        // Grid center: the Definition is its own mirror.
      } else if (cells[my][mx].definition) {
        // Already a Definition (already symmetric): nothing to add.
      } else if (cells[my][mx].text !== "") {
        revert();
        return { ok: false, reason: "symmetry" };
      } else {
        record(mx, my);
        cells[my][mx].definition = true;
        cells[my][mx].text = "";
        definitionMirrored = { x: mx, y: my };
      }
    }
  }

  return { ok: true, changes, definitionAdded, definitionMirrored };
}

/**
 * Oracle 1 — one-letter run. `buildRuns` keeps length-1 runs; a Definition that
 * leaves a horizontal or vertical remainder of length exactly 1 (or strands a
 * lone cell) makes one appear. This must scan maximal runs of length ≥ 1,
 * because `buildRawSlots` filters length-1 runs out.
 *
 * A length-1 run in a direction whose grid dimension is 1 is inherent, not a
 * one-letter word (the vertical "runs" of a 1-row grid are single cells with no
 * down word), so only reject when that direction's dimension is ≥ 2.
 */
function hasLength1Run(cells: GridCell[][]): boolean {
  const rows = cells.length;
  const cols = rows > 0 ? cells[0].length : 0;
  for (const run of buildRuns(cells)) {
    if (run.length !== 1) continue;
    if (run.direction === "horizontal" && cols >= 2) return true;
    if (run.direction === "vertical" && rows >= 2) return true;
  }
  return false;
}

/**
 * Oracle 1b — a *completed* run (length ≥ 2, every cell filled) whose letters
 * are not a dictionary word. Without AC-3 this is the one place a non-word can
 * sneak in: a run filled entirely by crossing words is never selected, so no
 * word was ever placed in it. Reject the placement as soon as such a run
 * appears (its letters can only ever be added to, never changed, so a completed
 * non-word is permanently invalid on this branch).
 */
function hasCompletedNonDictRun(dict: DictionaryIndex, cells: GridCell[][]): boolean {
  for (const run of buildRuns(cells)) {
    if (run.length < 2) continue;
    if (!run.cells.every(({ x, y }) => cells[y][x].text !== "")) continue;
    if (!(dict.getMatchingWords(run.length, run.pattern)?.popcount() ?? 0)) return true;
  }
  return false;
}

/**
 * Oracle 2 — connectivity. All Letter cells (Definition cells excluded) must be
 * a single orthogonal component. A Definition must not isolate a region.
 *
 * A 1-row or 1-column grid has no second dimension to connect across: any
 * Definition in it necessarily splits the single row/column into separate words,
 * which is inherent, not isolation (mirror of the length-1 relaxation in
 * {@link hasLength1Run}). Connectivity is only meaningful in 2D grids.
 */
function isConnected(cells: GridCell[][]): boolean {
  const rows = cells.length;
  const cols = rows > 0 ? cells[0].length : 0;
  if (rows <= 1 || cols <= 1) return true;
  let sx = -1;
  let sy = -1;
  for (let y = 0; y < rows && sx < 0; y++) {
    for (let x = 0; x < cols; x++) {
      if (!cells[y][x].definition) {
        sx = x;
        sy = y;
        break;
      }
    }
  }
  if (sx < 0) return true; // no Letter cells: vacuously connected

  const seen = new Set<string>();
  const stack: [number, number][] = [[sx, sy]];
  seen.add(`${sx},${sy}`);
  while (stack.length > 0) {
    const [x, y] = stack.pop()!;
    const neighbors: [number, number][] = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      if (cells[ny][nx].definition) continue;
      const key = `${nx},${ny}`;
      if (seen.has(key)) continue;
      seen.add(key);
      stack.push([nx, ny]);
    }
  }

  let letterCount = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!cells[y][x].definition) letterCount++;
    }
  }
  return seen.size === letterCount;
}

/**
 * Oracle 3 — symmetry of the Definition pattern under 180° rotational symmetry
 * (mirror `(cols-1-x, rows-1-y)`). Used only to validate the seed: placements
 * maintain symmetry by construction (the mirror is added alongside each
 * Definition).
 */
function isSymmetric(cells: GridCell[][]): boolean {
  const rows = cells.length;
  const cols = cells[0].length;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const mx = cols - 1 - x;
      const my = rows - 1 - y;
      if (cells[y][x].definition !== cells[my][mx].definition) return false;
    }
  }
  return true;
}

/** Light order: row-major start-cell scan, horizontal preferred on an exact tie. */
function compareStart(
  a: { cells: { x: number; y: number }[]; direction: Direction },
  b: { cells: { x: number; y: number }[]; direction: Direction }
): number {
  const ca = a.cells[0];
  const cb = b.cells[0];
  if (ca.y !== cb.y) return ca.y - cb.y;
  if (ca.x !== cb.x) return ca.x - cb.x;
  if (a.direction !== b.direction) return a.direction === "horizontal" ? -1 : 1;
  return 0;
}

/**
 * Number of dictionary words matching a run's full pattern — a cheap, AC-3-free
 * "how constrained is this run" signal for MRV. A run with no full-length word
 * is still splittable (word-first), but it is *more* constrained, so a 0 is a
 * fine MRV key.
 */
function domainSize(dict: DictionaryIndex, run: Run): number {
  return dict.getMatchingWords(run.length, run.pattern)?.popcount() ?? 0;
}

/**
 * Select the next open run (length ≥ 2, at least one empty cell), or null.
 * Dictionary-based (no AC-3): light order is a start-cell scan; MRV picks the
 * fewest matching words, tie-broken by light order.
 */
function selectOpenRun(
  dict: DictionaryIndex,
  runs: Run[],
  cells: GridCell[][],
  runOrder: RunOrder
): Run | null {
  const open = runs.filter((r) => r.cells.some(({ x, y }) => cells[y][x].text === ""));
  if (open.length === 0) return null;
  if (runOrder === "mrv") {
    return open.reduce((a, b) => {
      const da = domainSize(dict, a);
      const db = domainSize(dict, b);
      if (da !== db) return da < db ? a : b;
      return compareStart(a, b) < 0 ? a : b;
    });
  }
  return open.reduce((a, b) => (compareStart(a, b) < 0 ? a : b));
}

/**
 * Support counts for one cell: `letter` → number of words in the crossing
 * (perpendicular) slot's pattern domain that allow that letter at that
 * position. Computed from the dictionary's letter-at bitsets via `popcountAnd`,
 * so it is cheap (no per-word string enumeration) and deterministic.
 *
 * The freedom heuristic is read from the crossing run's *pattern* domain (its
 * current letters only — no AC-3 arc consistency), which is the cheap signal the
 * constructor ranks on.
 */
function supportAtPattern(
  dict: DictionaryIndex,
  length: number,
  pattern: string,
  pos: number
): number[] | null {
  const la = dict.letterAt.get(length);
  const domain = dict.getMatchingWords(length, pattern);
  if (!la || !domain) return null;
  const counts = new Array<number>(26);
  for (let c = 0; c < 26; c++) {
    counts[c] = popcountAnd(domain, la[pos][c]);
  }
  return counts;
}

/**
 * Rank the words that can fill `run` by (1) `priority` desc, then (2) a
 * dictionary-based freedom heuristic (log-sum of cross-support, read from each
 * crossing run's *pattern* domain — no AC-3), blunted or sharpened by a soft
 * knowability term, and cap to `maxCandidates`.
 *
 * - **Full-length words** (fill the run exactly) are the dictionary words
 *   matching `run.pattern`, scored with the freedom heuristic.
 * - **Shorter (split) words** — the "shorter word + Definition" move — are
 *   enumerated on a bounded budget: per length W, at most `maxCandidates` words
 *   (dictionary order, deterministic) are scored. A split word's freedom is a
 *   heuristic, so a bounded ranking is acceptable and avoids enumerating every
 *   word of every length in [2, run.length).
 *
 * Knowability is added as `weight × (zipf − 3)`, i.e. it is a *tax on the tail*,
 * never a gate: an uncommon word still wins when it is the only one left at its
 * crossings, which is what keeps the search converging. Words absent from the
 * map take no tax (0), so an asset-less locale behaves exactly as before.
 */
function generateCandidates(
  dict: DictionaryIndex,
  runs: Run[],
  cells: GridCell[][],
  run: Run,
  maxCandidates: number,
  priority?: Map<string, number>,
  knowability?: Knowability,
  knowabilityWeight = 0
): { word: string; score: number }[] {
  const candidates: { word: string; score: number; known: number }[] = [];
  const tax = knowabilityWeight > 0 && knowability ? knowability : null;
  /** The tax a word pays for being obscure (0 for a word with no score). */
  const knownBonus = (word: string): number =>
    tax ? knowabilityTax(tax, word, knowabilityWeight) : 0;

  // Per-cell support from crossing (perpendicular) runs' pattern domains.
  const cellToPerp = new Map<string, { length: number; pattern: string; pos: number }>();
  for (const r of runs) {
    if (r.direction === run.direction) continue;
    r.cells.forEach((c, pos) => {
      cellToPerp.set(`${c.x},${c.y}`, { length: r.length, pattern: r.pattern, pos });
    });
  }
  const supports: (number[] | null)[] = new Array(run.length);
  for (let i = 0; i < run.length; i++) {
    const { x, y } = run.cells[i];
    const perp = cellToPerp.get(`${x},${y}`);
    supports[i] = perp ? supportAtPattern(dict, perp.length, perp.pattern, perp.pos) : null;
  }

  const freedomScore = (word: string): number => {
    let score = 0;
    for (let i = 0; i < word.length; i++) {
      const sup = supports[i];
      if (!sup) continue; // no crossing at this cell (e.g. 1×N grid)
      const s = sup[word.charCodeAt(i) - 65];
      if (s === 0) return -Infinity;
      score += Math.log(s);
    }
    // Normalize to per-cell average so a longer (full-length) word does not
    // automatically outrank a shorter (split) word just by accumulating more
    // log terms. Word-first needs splits to compete with full-length fills.
    return score / word.length;
  };

  // Full-length words (fill the run exactly).
  const fullDomain = dict.getMatchingWords(run.length, run.pattern);
  if (fullDomain) {
    for (const word of dict.getWords(run.length, fullDomain)) {
      const score = freedomScore(word);
      if (score !== -Infinity) candidates.push({ word, score, known: knownBonus(word) });
    }
  }

  // Shorter (split) words — score every one so the freedom-best split words
  // reach the capped candidate list, instead of only a dictionary-order sample.
  if (run.length > 2) {
    for (let w = 2; w < run.length; w++) {
      // A shorter word's Definition lands at run.cells[w]; skip when occupied.
      if (cells[run.cells[w].y][run.cells[w].x].text !== "") continue;
      const domain = dict.getMatchingWords(w, run.pattern.slice(0, w));
      if (!domain) continue;
      for (const word of dict.getWords(w, domain)) {
        const score = freedomScore(word);
        if (score !== -Infinity) candidates.push({ word, score, known: knownBonus(word) });
      }
    }
  }

  if (priority) {
    candidates.sort((a, b) => {
      const pa = priority.get(a.word) ?? 0;
      const pb = priority.get(b.word) ?? 0;
      if (pa !== pb) return pb - pa;
      return b.score + b.known - (a.score + a.known);
    });
  } else if (tax) {
    candidates.sort((a, b) => b.score + b.known - (a.score + a.known));
  } else {
    candidates.sort((a, b) => b.score - a.score);
  }

  if (maxCandidates !== Infinity && candidates.length > maxCandidates) {
    candidates.length = maxCandidates;
  }
  return candidates;
}

function computeStats(
  cells: GridCell[][],
  seed: { x: number; y: number }[] | undefined
): ConstructorStats {
  let wordsPlaced = 0;
  let openRuns = 0;
  for (const run of buildRuns(cells)) {
    if (run.length < 2) continue;
    if (run.cells.some(({ x, y }) => cells[y][x].text === "")) openRuns++;
    else wordsPlaced++;
  }
  let definitionCount = 0;
  for (const row of cells) {
    for (const c of row) if (c.definition) definitionCount++;
  }
  const seedCount = seed ? new Set(seed.map(({ x, y }) => `${x},${y}`)).size : 0;
  return {
    wordsPlaced,
    definitionsAdded: Math.max(0, definitionCount - seedCount),
    openRunsRemaining: openRuns,
    bestQuality: null,
  };
}

// ─── Step-mode primitives (phase 4) ─────────────────────────────────────

/**
 * Propose the next run to fill and its ranked candidate words (step mode).
 *
 * @param dict - the dictionary (same one `Constructor.construct` uses).
 * @param cells - the current partial grid.
 * @param opts - `symmetry`, `seed`, `priority`, `runOrder`, `topN`, `maxCandidates`.
 */
export function proposeNext(
  dict: DictionaryIndex,
  cells: GridCell[][],
  opts: ProposeNextOptions = {}
): ProposeNextResult {
  const runOrder = opts.runOrder ?? "light";
  const topN = opts.topN ?? 5;
  const maxCandidates = opts.maxCandidates ?? 60;
  const priority = opts.priority;

  const stats = computeStats(cells, opts.seed);

  if (hasLength1Run(cells)) return { run: null, candidates: [], stats };

  const runs = buildRuns(cells).filter((r) => r.length >= 2);
  const run = selectOpenRun(dict, runs, cells, runOrder);
  if (!run) return { run: null, candidates: [], stats };

  const ranked = generateCandidates(
    dict,
    runs,
    cells,
    run,
    maxCandidates,
    priority,
    opts.knowability,
    opts.knowabilityWeight ?? 0
  );
  const candidates: ConstructorCandidate[] = ranked.slice(0, topN).map((c) => ({
    word: c.word,
    score: c.score,
    relevance: priority?.get(c.word) ?? 0,
  }));

  return { run, candidates, stats };
}

/**
 * Commit a word into a run and run the oracle (step mode).
 *
 * Writes the word, adds the Definition at `run.cells[word.length]` when the
 * word is shorter than the run, mirrors it under symmetry, then rejects on a
 * length/pattern mismatch, a non-dictionary word, a one-letter run, a
 * disconnect, or a symmetry clash. Returns the new full cell state on success.
 *
 * A letter clash at a crossing is *not* verified here (no AC-3): word-first's
 * open grid is rarely ruined by a single placement, and a clash surfaces later
 * as an unfillable run, which the search then backtracks from.
 */
export function applyPlacement(
  dict: DictionaryIndex,
  cells: GridCell[][],
  run: Run,
  word: string,
  opts: ApplyPlacementOptions = {}
): ApplyPlacementResult {
  const symmetry = opts.symmetry === true;
  const fail = (reason: PlacementReason): ApplyPlacementResult => ({
    ok: false,
    reason,
    definitionAdded: null,
    definitionMirrored: null,
  });

  if (word.length > run.length || word.length < 2) return fail("dead-end");
  for (let i = 0; i < word.length; i++) {
    const p = run.pattern[i];
    if (p !== "*" && p !== word[i]) return fail("dead-end");
  }
  // Word-first invariant: every placed word must be a dictionary word.
  if (!(dict.getMatchingWords(word.length, word)?.popcount() ?? 0)) return fail("dead-end");

  const working = copyCells(cells);
  const written = writePlacement(working, run, word, symmetry);
  if (!written.ok) return fail(written.reason);

  if (hasLength1Run(working)) return fail("one-letter");
  if (!isConnected(working)) return fail("disconnect");
  if (hasCompletedNonDictRun(dict, working)) return fail("dead-end");

  return {
    ok: true,
    cells: working,
    definitionAdded: written.definitionAdded,
    definitionMirrored: written.definitionMirrored,
  };
}

// ─── Constructor ────────────────────────────────────────────────────────

/**
 * Builds *and* fills a grid word-first: place words, and let the grid close
 * itself off by adding a Definition cell at the end of every word shorter than
 * its run. No separate fill step — the grid is complete the moment it is
 * constructed.
 *
 * There is **no per-node AC-3 solve**. Word-first starts from an open grid
 * (maximal freedom), so a single placement rarely dead-ends the whole graph.
 * Feasibility is checked cheaply: a candidate must match the run's pattern and
 * be a dictionary word, and a placement must not create a one-letter run,
 * disconnect the Letter cells, or break symmetry. A letter clash surfaces later
 * as a run with no candidate, and the search backtracks from it naturally.
 */
export class Constructor {
  private dict: DictionaryIndex;

  constructor(dict: DictionaryIndex) {
    this.dict = dict;
  }

  construct(options: ConstructorOptions): ConstructorResult {
    const dict = this.dict;
    const rows = options.rows;
    const cols = options.cols;
    const runOrder = options.runOrder ?? "light";
    const symmetry = options.symmetry === true;
    const maxCandidates = options.maxCandidates ?? 60;
    const maxNodes = options.maxNodes ?? Infinity;
    const deadline =
      options.timeBudgetMs !== undefined ? Date.now() + options.timeBudgetMs : null;
    const priority = options.priority;
    const onSolution = options.onSolution;
    const onProgress = options.onProgress;
    const progressIntervalMs = options.progressIntervalMs ?? 100;
    const anytime = !!onSolution;

    const shouldStop = (): boolean => {
      if (options.shouldStop?.()) return true;
      if (deadline !== null && Date.now() >= deadline) return true;
      return false;
    };

    // Build the initial grid (open + seed) and validate the root state.
    const cells = makeOpenCells(rows, cols);
    for (const { x, y } of options.seed ?? []) {
      if (x < 0 || x >= cols || y < 0 || y >= rows) {
        return { status: "unsolved", reason: "dead-end", nodes: 0 };
      }
      cells[y][x].definition = true;
      cells[y][x].text = "";
    }
    if (hasLength1Run(cells) || !isConnected(cells) || (symmetry && !isSymmetric(cells))) {
      return { status: "unsolved", reason: "dead-end", nodes: 0 };
    }

    let nodes = 0;
    let solutions = 0;
    // Held behind a property so TypeScript does not narrow the closure-only
    // assignment to `null` (a property access keeps its declared type).
    const best: { value: ConstructorSolution | null } = { value: null };
    let stopped = false;
    let halt = false;
    let lastProgressAt = 0;
    const placements: ConstructorPlacement[] = [];
    const scores: number[] = [];

    const emitProgress = (force = false): void => {
      if (!onProgress) return;
      const now = Date.now();
      if (!force && now - lastProgressAt < progressIntervalMs) return;
      lastProgressAt = now;
      onProgress({
        depth: placements.length,
        nodes,
        solutions,
        best: best.value?.quality ?? null,
      });
    };

    const recordSolution = (): void => {
      solutions++;
      const quality = solutionQuality(placements, scores, priority, options.knowability);
      if (!best.value || quality > best.value.quality) {
        best.value = {
          cells: copyCells(cells),
          placements: placements.map(clonePlacement),
          quality,
        };
        onSolution?.({
          cells: copyCells(best.value.cells),
          placements: best.value.placements.map(clonePlacement),
          quality,
        });
      }
    };

    const dfs = (): void => {
      if (stopped || halt) return;
      if (nodes >= maxNodes || shouldStop()) {
        stopped = true;
        return;
      }

      const runs = buildRuns(cells).filter((r) => r.length >= 2);
      const run = selectOpenRun(dict, runs, cells, runOrder);
      if (!run) {
        recordSolution();
        emitProgress();
        if (!anytime) halt = true;
        return;
      }

      const candidates = generateCandidates(
        dict,
        runs,
        cells,
        run,
        maxCandidates,
        priority,
        options.knowability,
        options.knowabilityWeight ?? 0
      );

      for (const cand of candidates) {
        if (stopped || halt) return;

        const written = writePlacement(cells, run, cand.word, symmetry);
        if (!written.ok) continue;

        // Cheapest oracles before recursing: one-letter run, then connectivity.
        // (Symmetry was enforced inside writePlacement.)
        if (hasLength1Run(cells) || !isConnected(cells) || hasCompletedNonDictRun(dict, cells)) {
          undoChanges(cells, written.changes);
          continue;
        }

        const placement: ConstructorPlacement = {
          direction: run.direction,
          cells: run.cells.slice(0, cand.word.length).map((c) => ({ ...c })),
          word: cand.word,
          definitionAdded: written.definitionAdded ? { ...written.definitionAdded } : null,
          definitionMirrored: written.definitionMirrored
            ? { ...written.definitionMirrored }
            : null,
        };
        placements.push(placement);
        scores.push(cand.score);
        nodes++;
        emitProgress();

        dfs();

        scores.pop();
        placements.pop();
        undoChanges(cells, written.changes);
      }
    };

    dfs();
    emitProgress(true);

    if (best.value) {
      return {
        status: "solved",
        cells: best.value.cells,
        placements: best.value.placements,
        quality: best.value.quality,
        nodes,
      };
    }
    return { status: "unsolved", reason: stopped ? "budget" : "exhausted", nodes };
  }
}

function clonePlacement(p: ConstructorPlacement): ConstructorPlacement {
  return {
    direction: p.direction,
    cells: p.cells.map((c) => ({ ...c })),
    word: p.word,
    definitionAdded: p.definitionAdded ? { ...p.definitionAdded } : null,
    definitionMirrored: p.definitionMirrored ? { ...p.definitionMirrored } : null,
  };
}
