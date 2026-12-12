/**
 * Theme packing: squeeze as many of the user's theme words as possible into a
 * grid, then build the rest of the shape around them and fill it.
 *
 * Three phases, each cheap on its own:
 *
 * 1. **Pack** (`packThemeWords`): place the theme words, one at a time, on a
 *    grid that only holds the mandatory row-0 / column-0 Definition staircase.
 *    A placed word closes itself (a Definition cell before and after it), so
 *    theme words choose their own positions and their Definition cells follow.
 *    Feasibility is checked with dictionary lookups only: every contiguous
 *    perpendicular letter segment a placement creates must still extend to a
 *    dictionary word.
 * 2. **Shape** (`buildShape`): every remaining free cell becomes a Letter cell,
 *    then Definition cells are cut into the free cells until no run is too
 *    long, every run still matches a dictionary word, and the density target is
 *    met. Randomised, so it can be retried.
 * 3. **Fill**: the existing shape-first {@link Filler}, under a node/time
 *    budget. Filler words are commodity; only the theme words are precious.
 *
 * `themeConstruct` chains the three with retries (reshape, then drop a word).
 */
import { Filler } from "./filler";
import type { Placement } from "./filler";
import type { DictionaryIndex } from "./dictionary-index";
import type { Knowability } from "./knowability";
import type { Direction, GridCell } from "./ac3-solver";
import { buildRawSlots } from "./slots";
import { BitSet, hasOverlap } from "./bitset";
import { gridQuality, gridScore } from "./grid-quality";
import type { GridScoreWeights } from "./grid-quality";
import { cleanUp } from "./grid-cleanup";

// ─── Board ───────────────────────────────────────────────────────────────

/**
 * Mutable construction state. A cell is a Definition (`def`), a Letter cell
 * with a known letter (`txt`), a Letter cell that must stay a Letter cell
 * (`keep`), or free (none of those: may still become either). On a Definition
 * cell, `keep` means it is mandatory (staircase, or closing a theme word) and
 * must not be removed.
 */
export interface Board {
  rows: number;
  cols: number;
  def: Uint8Array;
  /** Letter or "" — index y * cols + x. */
  txt: string[];
  /** 1 = must stay as it is: a Letter cell (staircase neighbours, theme letters) or a mandatory Definition. */
  keep: Uint8Array;
}

export interface ThemePlacement {
  /** The form written in the grid (the theme word itself, or an inflection of it). */
  word: string;
  x: number;
  y: number;
  direction: Direction;
  /** The theme word it stands for, when `word` is an inflection of it. */
  source?: string;
}

/**
 * Two forms belong to one word family when they share a prefix of at least
 * max(4, shorter length − 1) letters and differ by at most `maxDelta` letters
 * (PIRATE / PIRATES / PIRATER, CHEVAL / CHEVAUX, FLIBUSTIER / FLIBUSTIERE);
 * words of ≤ 3 letters only take a plural. The same rule the client uses to
 * keep near-duplicates out of a theme pool.
 */
export function sameFamily(a: string, b: string, maxDelta = 2): boolean {
  if (a === b) return false;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (l.length - s.length > maxDelta) return false;
  let p = 0;
  while (p < s.length && s[p] === l[p]) p++;
  if (s.length <= 3) return p === s.length && l.length - s.length <= 1;
  return p >= Math.max(4, s.length - 1);
}

/**
 * Other forms of `word` in the dictionary, found by prefix search: its
 * {@link sameFamily} relatives, closest length first. Placing one instead of
 * the word moves its closing clue cells while keeping the theme. A prefix
 * also catches unrelated words (RHUM → RHUME, PORT → PORTE): pass `related`
 * (e.g. an embedding similarity) to keep only forms with the same meaning.
 */
export function wordFamily(
  dict: DictionaryIndex,
  word: string,
  options: { maxDelta?: number; max?: number; related?: (form: string, word: string) => boolean } = {}
): string[] {
  const maxDelta = options.maxDelta ?? 2;
  const shortest = Math.max(3, word.length - maxDelta);
  // Every relative shares at least this prefix with the word.
  const prefix = word.slice(0, shortest <= 3 ? 3 : Math.max(4, shortest - 1));
  return [...new Set(dict.withPrefix(prefix, shortest, word.length + maxDelta))]
    .filter((f) => sameFamily(word, f, maxDelta) && (!options.related || options.related(f, word)))
    .sort((x, y) => Math.abs(x.length - word.length) - Math.abs(y.length - word.length) || (x < y ? -1 : 1))
    .slice(0, options.max ?? 8);
}

/** Long runs reserved before packing; lengths, 0 = none. */
export interface Anchors {
  /** Across and down runs ending in the bottom-right corner. */
  corner?: number;
  /** Across run on row 1 and down run on column 1, from the top-left. */
  topLeft?: number;
}

/**
 * {@link emptyBoard} with anchor runs whose cells can never become clue cells:
 * the shaper must build around them, so the grid gets long words there.
 * French grids are easiest to finish from the bottom-right corner, where
 * words end (E, S, R, T…).
 */
export function anchoredBoard(rows: number, cols: number, anchors: Anchors = {}): Board {
  const b = emptyBoard(rows, cols);
  const corner = Math.min(anchors.corner ?? 0, cols - 2, rows - 2);
  for (let k = 0; k < corner; k++) {
    b.keep[(rows - 1) * cols + cols - 1 - k] = 1;
    b.keep[(rows - 1 - k) * cols + cols - 1] = 1;
  }
  const across = Math.min(anchors.topLeft ?? 0, cols - 1);
  const down = Math.min(anchors.topLeft ?? 0, rows - 1);
  for (let k = 1; k <= across; k++) b.keep[cols + k] = 1;
  for (let k = 1; k <= down; k++) b.keep[k * cols + 1] = 1;
  return b;
}

export function emptyBoard(rows: number, cols: number): Board {
  const n = rows * cols;
  const b: Board = {
    rows,
    cols,
    def: new Uint8Array(n),
    txt: new Array(n).fill(""),
    keep: new Uint8Array(n),
  };
  // The alternating clue staircase on the first row and first column. The odd
  // cells between them are Letter cells, and so are the cells just below /
  // right of those (otherwise they would be one-letter islands).
  for (let x = 0; x < cols; x++) {
    if (x % 2 === 0) b.def[x] = b.keep[x] = 1;
    else {
      b.keep[x] = 1;
      if (rows > 1) b.keep[cols + x] = 1;
    }
  }
  for (let y = 0; y < rows; y++) {
    if (y % 2 === 0) b.def[y * cols] = b.keep[y * cols] = 1;
    else {
      b.keep[y * cols] = 1;
      if (cols > 1) b.keep[y * cols + 1] = 1;
    }
  }
  return b;
}

export function cloneBoard(b: Board): Board {
  return {
    rows: b.rows,
    cols: b.cols,
    def: b.def.slice(),
    txt: b.txt.slice(),
    keep: b.keep.slice(),
  };
}

const DX: Record<Direction, number> = { horizontal: 1, vertical: 0 };
const DY: Record<Direction, number> = { horizontal: 0, vertical: 1 };
const PERP: Record<Direction, Direction> = { horizontal: "vertical", vertical: "horizontal" };

function inside(b: Board, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < b.cols && y < b.rows;
}

// ─── Dictionary helpers ──────────────────────────────────────────────────

/** Memoised "how many dictionary words match this pattern". */
export class PatternCounter {
  private cache = new Map<string, number>();
  private dict: DictionaryIndex;
  constructor(dict: DictionaryIndex) {
    this.dict = dict;
  }
  count(pattern: string): number {
    let n = this.cache.get(pattern);
    if (n === undefined) {
      const bits = this.dict.getMatchingWords(pattern.length, pattern);
      n = bits ? bits.popcount() : 0;
      if (this.cache.size > 200_000) this.cache.clear();
      this.cache.set(pattern, n);
    }
    return n;
  }
}

// ─── Packing ─────────────────────────────────────────────────────────────

/**
 * Can the contiguous letter segment through (x, y) along `dir` still be part
 * of a dictionary word? Only segments of ≥ 2 letters are constrained: the run
 * holding them may extend through free cells (picking up further letters) but
 * not through Definition cells or the edge, and must end next to a cell that
 * can be a Definition (free / Definition / edge).
 */
function segmentAlive(b: Board, pc: PatternCounter, x: number, y: number, dir: Direction): boolean {
  const dx = DX[dir];
  const dy = DY[dir];
  const at = (k: number) => (y + dy * k) * b.cols + (x + dx * k);
  const ok = (k: number) => inside(b, x + dx * k, y + dy * k);
  if (!b.txt[at(0)]) return true;
  // Segment of known letters.
  let s = 0;
  while (ok(s - 1) && b.txt[at(s - 1)]) s--;
  let e = 0;
  while (ok(e + 1) && b.txt[at(e + 1)]) e++;
  if (e - s + 1 < 2) return true;
  // Extent the run could grow to (until a Definition or the edge).
  let lo = s;
  while (ok(lo - 1) && !b.def[at(lo - 1)]) lo--;
  let hi = e;
  while (ok(hi + 1) && !b.def[at(hi + 1)]) hi++;
  // Try every window [a, z] ⊇ [s, e] whose outer neighbours can be Definitions.
  const canClose = (k: number) => !ok(k) || b.def[at(k)] || (!b.txt[at(k)] && !b.keep[at(k)]);
  for (let a = s; a >= lo; a--) {
    if (!canClose(a - 1)) continue;
    for (let z = e; z <= hi; z++) {
      if (!canClose(z + 1)) continue;
      let pattern = "";
      for (let k = a; k <= z; k++) pattern += b.txt[at(k)] || "*";
      if (pc.count(pattern) > 0) return true;
    }
  }
  return false;
}

/** The changes a placement makes, so it can be applied and scored. */
interface Move {
  p: ThemePlacement;
  cells: number[];
  newDefs: number[];
  crossings: number;
  /** Per word cell: was it already a letter (a crossing)? */
  crossed: boolean[];
  /** Word cells whose perpendicular neighbour is a letter it does not cross. */
  contacts: number;
}

function planMove(b: Board, word: string, x: number, y: number, dir: Direction): Move | null {
  const dx = DX[dir];
  const dy = DY[dir];
  const L = word.length;
  const ex = x + dx * (L - 1);
  const ey = y + dy * (L - 1);
  if (!inside(b, x, y) || !inside(b, ex, ey)) return null;
  const cells: number[] = [];
  const crossed: boolean[] = [];
  let crossings = 0;
  for (let k = 0; k < L; k++) {
    const i = (y + dy * k) * b.cols + (x + dx * k);
    if (b.def[i]) return null;
    const t = b.txt[i];
    if (t) {
      if (t !== word[k]) return null;
      crossings++;
    }
    cells.push(i);
    crossed.push(!!t);
  }
  if (crossings === L) return null;
  const newDefs: number[] = [];
  // Close the run before the start…
  const bx = x - dx;
  const by = y - dy;
  if (inside(b, bx, by)) {
    const i = by * b.cols + bx;
    if (!b.def[i]) {
      if (b.txt[i] || b.keep[i]) return null;
      newDefs.push(i);
    }
  } else {
    // …or, at the edge, the clue must come from the perpendicular neighbour.
    const fx = x - DX[PERP[dir]];
    const fy = y - DY[PERP[dir]];
    if (!inside(b, fx, fy)) return null;
    const i = fy * b.cols + fx;
    if (!b.def[i]) {
      if (b.txt[i] || b.keep[i]) return null;
      newDefs.push(i);
    }
  }
  // …and after the end.
  const ax = ex + dx;
  const ay = ey + dy;
  if (inside(b, ax, ay)) {
    const i = ay * b.cols + ax;
    if (!b.def[i]) {
      if (b.txt[i] || b.keep[i]) return null;
      newDefs.push(i);
    }
  }
  let contacts = 0;
  const px = DX[PERP[dir]];
  const py = DY[PERP[dir]];
  for (let k = 0; k < L; k++) {
    const cx = x + dx * k;
    const cy = y + dy * k;
    if (b.txt[cy * b.cols + cx]) continue;
    for (const s of [-1, 1]) {
      const nx = cx + px * s;
      const ny = cy + py * s;
      if (inside(b, nx, ny) && b.txt[ny * b.cols + nx]) contacts++;
    }
  }
  return { p: { word, x, y, direction: dir }, cells, newDefs, crossings, crossed, contacts };
}

function applyMove(b: Board, m: Move): void {
  m.cells.forEach((i, k) => {
    b.txt[i] = m.p.word[k];
    b.keep[i] = 1;
  });
  // The clue cells closing a theme word are as fixed as the word itself.
  for (const i of m.newDefs) b.def[i] = b.keep[i] = 1;
}

/**
 * Replay `placed` (in order) on `start`: the packed board a construction
 * started from, with each word's letters and closing clue cells. Bench-only.
 */
export function replayPlacements(start: Board, placed: ThemePlacement[]): Board {
  const b = cloneBoard(start);
  for (const p of placed) {
    const m = planMove(b, p.word, p.x, p.y, p.direction);
    if (m) applyMove(b, m);
  }
  return b;
}

/**
 * Apply `m` to `b`, run `fn`, and undo the move: scoring a candidate without
 * cloning the board.
 */
function withMove<T>(b: Board, m: Move, fn: () => T): T {
  const txt = m.cells.map((i) => b.txt[i]);
  const keep = m.cells.map((i) => b.keep[i]);
  const defKeep = m.newDefs.map((i) => b.keep[i]);
  applyMove(b, m);
  try {
    return fn();
  } finally {
    m.cells.forEach((i, k) => {
      b.txt[i] = txt[k];
      b.keep[i] = keep[k];
    });
    m.newDefs.forEach((i, k) => {
      b.def[i] = 0;
      b.keep[i] = defKeep[k];
    });
  }
}

/** What a placement leaves the shaper, in defects it is likely to force. */
export interface Leftover {
  /** Cells left with a 1-letter piece one way (future unchecked letters). */
  singles: number;
  /** Cells whose best piece one way is 2 letters (future 2-letter words). */
  twos: number;
  /** Word cells with a parallel theme word one free line away. */
  parallel1: number;
  /** …two free lines away. */
  parallel2: number;
}

/**
 * Length class of the best dictionary-supported piece through (x, y) along
 * `dir` that holds its known letters and can be closed at both ends (by the
 * edge, a clue cell or a free cell that may become one): 3 for any piece of
 * 3 to `cap` letters, else 2, else 1 when the cell can only be closed off on
 * both sides, 0 when even that is impossible.
 */
function bestPiece(b: Board, pc: PatternCounter, x: number, y: number, dir: Direction, cap: number): number {
  const dx = DX[dir];
  const dy = DY[dir];
  const at = (k: number) => (y + dy * k) * b.cols + (x + dx * k);
  const ok = (k: number) => inside(b, x + dx * k, y + dy * k);
  let s = 0;
  while (ok(s - 1) && b.txt[at(s - 1)]) s--;
  let e = 0;
  while (ok(e + 1) && b.txt[at(e + 1)]) e++;
  let lo = s;
  while (ok(lo - 1) && !b.def[at(lo - 1)]) lo--;
  let hi = e;
  while (ok(hi + 1) && !b.def[at(hi + 1)]) hi++;
  const canClose = (k: number) => !ok(k) || b.def[at(k)] || (!b.txt[at(k)] && !b.keep[at(k)]);
  const alive = (len: number) => {
    for (let a = Math.max(lo, e - len + 1); a <= s && a + len - 1 <= hi; a++) {
      const z = a + len - 1;
      if (!canClose(a - 1) || !canClose(z + 1)) continue;
      let pattern = "";
      for (let k = a; k <= z; k++) pattern += b.txt[at(k)] || "*";
      if (pc.count(pattern) > 0) return true;
    }
    return false;
  };
  // Short windows have the most stars: try them first.
  const most = Math.min(cap, hi - lo + 1);
  for (let len = Math.max(3, e - s + 1); len <= most; len++) if (alive(len)) return 3;
  if (e - s + 1 <= 2 && alive(2)) return 2;
  return s === e && canClose(-1) && canClose(1) ? 1 : 0;
}

/**
 * Score what placing `m` (already applied to `b`) leaves the shaper:
 * - each new letter's perpendicular piece: 1 letter → a future unchecked
 *   letter, 2 letters → a future 2-letter word;
 * - each new closing clue cell: the room it leaves a neighbouring line
 *   (between it and the next clue cell or the edge), when 1–2 letters;
 * - parallel theme words 1–2 lines apart (the lines between get squeezed by
 *   fixed letters on both sides).
 */
function leftover(b: Board, pc: PatternCounter, m: Move): Leftover {
  const out: Leftover = { singles: 0, twos: 0, parallel1: 0, parallel2: 0 };
  const dir = m.p.direction;
  const perp = PERP[dir];
  const px = DX[perp];
  const py = DY[perp];
  m.cells.forEach((i, k) => {
    const x = i % b.cols;
    const y = Math.floor(i / b.cols);
    // Row 0 / column 0 letters sit between staircase clue cells: one way only.
    const staircase = perp === "vertical" ? y === 0 : x === 0;
    if (m.crossed[k]) return; // its perpendicular piece is the crossed theme word
    if (!staircase) {
      const best = bestPiece(b, pc, x, y, perp, 7);
      if (best === 1) out.singles++;
      else if (best === 2) out.twos++;
    }
    for (const s of [-1, 1]) {
      const at = (d: number) => (y + py * s * d) * b.cols + (x + px * s * d);
      const fits = (d: number) => inside(b, x + px * s * d, y + py * s * d);
      if (!fits(2) || b.def[at(1)] || b.txt[at(1)]) continue;
      if (b.txt[at(2)]) out.parallel1++;
      else if (fits(3) && !b.def[at(2)] && b.txt[at(3)]) out.parallel2++;
    }
  });
  for (const c of m.newDefs) {
    const cx = c % b.cols;
    const cy = Math.floor(c / b.cols);
    for (const [ddx, ddy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      // Lines toward the staircase end there: the staircase defines them.
      let r = 0;
      while (inside(b, cx + ddx * (r + 1), cy + ddy * (r + 1)) && !b.def[(cy + ddy * (r + 1)) * b.cols + cx + ddx * (r + 1)]) r++;
      if (r === 0) continue;
      const nx = cx + ddx;
      const ny = cy + ddy;
      if (nx === 0 || ny === 0) continue;
      // The word this clue cell closes is already counted.
      if (m.cells.includes(ny * b.cols + nx)) continue;
      if (r === 1) out.singles++;
      else if (r === 2) out.twos++;
    }
  }
  return out;
}

/** After applying `m` to `b`, is every letter segment it touched still alive? */
function moveAlive(b: Board, pc: PatternCounter, m: Move): boolean {
  // Its clue cells must each define a word, and leave every clue cell nearby
  // able to define one (free cells may still become letters), with no 2×2 block.
  if (m.newDefs.length > 0 && !lettersConnected(b)) return false;
  for (const i of m.newDefs) {
    if (inDefBlock(b, i)) return false;
    for (const j of defsAround(b, i, 2)) if (clueFeeds(b, j) === 0) return false;
  }
  const perp = PERP[m.p.direction];
  for (const i of m.cells) {
    if (!segmentAlive(b, pc, i % b.cols, Math.floor(i / b.cols), perp)) return false;
  }
  // New Definitions shorten the room neighbouring segments can grow into.
  for (const i of m.newDefs) {
    const x = i % b.cols;
    const y = Math.floor(i / b.cols);
    for (const [nx, ny, dir] of [
      [x - 1, y, "horizontal"],
      [x + 1, y, "horizontal"],
      [x, y - 1, "vertical"],
      [x, y + 1, "vertical"],
    ] as [number, number, Direction][]) {
      if (inside(b, nx, ny) && !segmentAlive(b, pc, nx, ny, dir)) return false;
    }
  }
  return true;
}

export interface PackOptions {
  rng?: () => number;
  /** Weight of a crossing with an already placed theme word. Default 3. */
  crossWeight?: number;
  /** Penalty per side-by-side contact with a letter (forced 2-letter segments). Default 2. */
  contactPenalty?: number;
  /**
   * Allow a word to run alongside another theme word (touching it without
   * crossing). Default false: the forced letter pairs it creates can rarely be
   * closed off without clue cells that define nothing.
   */
  allowContacts?: boolean;
  /** Stop once this many words are placed. Default: all. */
  maxWords?: number;
  /** Stop once theme letters cover this fraction of the grid. Default 1. */
  maxCoverage?: number;
  /**
   * Alternative forms a theme word may be placed as (see {@link wordFamily}),
   * tried with a small penalty against the exact word. Default: none.
   */
  variants?: (word: string) => string[];
  /** Score penalty of placing an inflection instead of the word. Default 1.5. */
  variantPenalty?: number;
  /**
   * Penalty per contact between a new closing clue cell and another clue cell
   * off the row-0 / column-0 staircase. Default Infinity: forbidden.
   */
  touchPenalty?: number;
  /**
   * Penalties per defect a placement is likely to leave the shaper (see
   * {@link Leftover}). All 0 = score placements by crossings alone.
   */
  leftover?: Partial<LeftoverWeights>;
  /**
   * What one theme word is worth, in {@link leftover} penalty: a placement
   * whose look-ahead cost is higher is not taken (the word is skipped if no
   * cheaper one exists). Trades theme words for grid quality, per grid.
   * Default {@link WORD_VALUE_CELLS} / cells; Infinity places every word that fits.
   */
  wordValue?: number;
  /**
   * Bonus for a long word on row 1 / column 1 (the full-length lines from the
   * top-left): `showcase` × (2 · length / line − 1), so 0 for half the line,
   * full for the whole line. Default 4: with the long picks packed first (as
   * the client does), it puts one on row 1 like published grids, at no
   * measured cost.
   */
  showcase?: number;
}

export interface LeftoverWeights {
  single: number;
  two: number;
  parallel1: number;
  parallel2: number;
}

/**
 * Default {@link PackOptions.wordValue} = this / cells: 1.9 at 13×20, 3 at
 * 13×13, 5 at 10×10. A small grid has room for few theme words, so each one
 * is worth more defects.
 */
export const WORD_VALUE_CELLS = 500;

export const DEFAULT_LEFTOVER_WEIGHTS: LeftoverWeights = { single: 1, two: 1, parallel1: 0.5, parallel2: 0.25 };

export interface PackResult {
  board: Board;
  placed: ThemePlacement[];
  skipped: string[];
}

/**
 * Greedily place `words` (in order) on `start`: each word takes its best
 * legal, still-alive placement, or is skipped.
 */
export function packThemeWords(
  dict: DictionaryIndex,
  start: Board,
  words: string[],
  options: PackOptions = {},
  pc: PatternCounter = new PatternCounter(dict)
): PackResult {
  const rng = options.rng ?? Math.random;
  const crossWeight = options.crossWeight ?? 3;
  const contactPenalty = options.contactPenalty ?? 2;
  const maxWords = options.maxWords ?? Infinity;
  const maxCoverage = options.maxCoverage ?? 1;
  const allowContacts = options.allowContacts ?? false;
  const b = cloneBoard(start);
  const placed: ThemePlacement[] = [];
  const skipped: string[] = [];
  const total = b.rows * b.cols;
  let letters = b.txt.filter(Boolean).length;

  const variantPenalty = options.variantPenalty ?? 1.5;
  const touchPenalty = options.touchPenalty ?? Infinity;
  const showcase = options.showcase ?? 4;
  const lw: LeftoverWeights = { ...DEFAULT_LEFTOVER_WEIGHTS, ...options.leftover };
  const wordValue = options.wordValue ?? WORD_VALUE_CELLS / (b.rows * b.cols);
  const lookahead = lw.single !== 0 || lw.two !== 0 || lw.parallel1 !== 0 || lw.parallel2 !== 0;

  /** Score of placing `m` (form `form` of theme word `word`) on `on`, null when not allowed. */
  const moveScore = (on: Board, m: Move, word: string, form: string): number | null => {
    if (!allowContacts && m.contacts > 0) return null;
    // A clue on the last row/column can barely feed a word: it would
    // mostly sit there unused.
    const edgeDefs = m.newDefs.filter(
      (i) => i % on.cols === on.cols - 1 || Math.floor(i / on.cols) === on.rows - 1
    ).length;
    // …and clue cells side by side read as a wall.
    let touching = 0;
    let inner = 0;
    for (const i of m.newDefs) {
      const nx = i % on.cols;
      const ny = Math.floor(i / on.cols);
      for (const [ax, ay] of [[nx - 1, ny], [nx + 1, ny], [nx, ny - 1], [nx, ny + 1]]) {
        if (inside(on, ax, ay) && on.def[ay * on.cols + ax]) {
          touching++;
          if (ax > 0 && ay > 0 && nx > 0 && ny > 0) inner++;
        }
      }
    }
    if (inner > 0 && touchPenalty === Infinity) return null;
    let ahead = 0;
    if (lookahead) {
      const l = withMove(on, m, () => leftover(on, pc, m));
      ahead = lw.single * l.singles + lw.two * l.twos + lw.parallel1 * l.parallel1 + lw.parallel2 * l.parallel2;
      if (ahead > wordValue) return null;
    }
    // A long word along row 1 / column 1 (full-length lines from the
    // top-left) is the showcase entry of published grids.
    const line = m.p.direction === "horizontal" ? on.cols : on.rows;
    const onTopLine = m.p.direction === "horizontal" ? m.p.y === 1 : m.p.x === 1;
    const show = onTopLine ? showcase * Math.max(0, (2 * form.length) / line - 1) : 0;
    if (form !== word) m.p.source = word;
    return (
      crossWeight * m.crossings +
      show -
      ahead -
      contactPenalty * m.contacts -
      0.5 * m.newDefs.length -
      1.5 * edgeDefs -
      (touchPenalty === Infinity ? 2 : touchPenalty) * touching -
      (form === word ? 0 : variantPenalty)
    );
  };

  /** Allowed placements of `word` or a form of it on `on`, best (with noise) first. */
  const candidates = (on: Board, word: string, written: Set<string>) => {
    const forms = [word, ...(options.variants?.(word) ?? [])].filter((f) => !written.has(f));
    const moves: { m: Move; score: number; key: number }[] = [];
    for (const form of forms)
      for (const dir of ["horizontal", "vertical"] as Direction[])
        for (let y = 0; y < on.rows; y++)
          for (let x = 0; x < on.cols; x++) {
            const m = planMove(on, form, x, y, dir);
            if (!m) continue;
            const score = moveScore(on, m, word, form);
            if (score !== null) moves.push({ m, score, key: score + rng() });
          }
    return moves.sort((p, q) => q.key - p.key);
  };

  /** The first of `moves` that leaves every segment alive. */
  const firstAlive = (on: Board, moves: { m: Move }[]): Move | null => {
    for (const { m } of moves) {
      const trial = cloneBoard(on);
      applyMove(trial, m);
      if (moveAlive(trial, pc, m)) return m;
    }
    return null;
  };

  const place = (word: string) => {
    if (placed.length >= maxWords || letters / total >= maxCoverage) return false;
    const m = firstAlive(b, candidates(b, word, new Set(placed.map((p) => p.word))));
    if (!m) return false;
    applyMove(b, m);
    placed.push(m.p);
    letters += m.cells.length - m.crossings;
    return true;
  };

  for (const word of words) if (!place(word)) skipped.push(word);

  return { board: b, placed, skipped };
}

// ─── Shape ───────────────────────────────────────────────────────────────

export interface RunInfo {
  dir: Direction;
  cells: number[];
  pattern: string;
}

/** Runs of a fully decided board (free cells count as Letter cells). */
export function runsOf(b: Board): RunInfo[] {
  const runs: RunInfo[] = [];
  const push = (dir: Direction, cells: number[]) => {
    if (cells.length === 0) return;
    runs.push({ dir, cells, pattern: cells.map((i) => b.txt[i] || "*").join("") });
  };
  for (let y = 0; y < b.rows; y++) {
    let cur: number[] = [];
    for (let x = 0; x <= b.cols; x++) {
      const i = y * b.cols + x;
      if (x === b.cols || b.def[i]) {
        push("horizontal", cur);
        cur = [];
      } else cur.push(i);
    }
  }
  for (let x = 0; x < b.cols; x++) {
    let cur: number[] = [];
    for (let y = 0; y <= b.rows; y++) {
      const i = y * b.cols + x;
      if (y === b.rows || b.def[i]) {
        push("vertical", cur);
        cur = [];
      } else cur.push(i);
    }
  }
  return runs;
}

// ─── Clue cells: every one must define a word ────────────────────────────

/**
 * Length of the run that **starts** at (x, y) along `dir` (0 when the cell is
 * a Definition, outside the grid, or not the first letter of its run). Free
 * cells count as letters.
 */
function runStartingAt(b: Board, x: number, y: number, dir: Direction): number {
  if (!inside(b, x, y) || b.def[y * b.cols + x]) return 0;
  const dx = DX[dir];
  const dy = DY[dir];
  if (inside(b, x - dx, y - dy) && !b.def[(y - dy) * b.cols + (x - dx)]) return 0;
  let n = 0;
  while (inside(b, x + dx * n, y + dy * n) && !b.def[(y + dy * n) * b.cols + (x + dx * n)]) n++;
  return n;
}

/**
 * How many words (runs of ≥ 2 letters) the clue cell at `i` can define: the
 * runs starting right of it (straight → or bent ↓) and below it (straight ↓ or
 * bent →). 0 = a "wall": a clue square with nothing to define.
 */
export function clueFeeds(b: Board, i: number): number {
  const x = i % b.cols;
  const y = Math.floor(i / b.cols);
  let n = 0;
  for (const [cx, cy] of [
    [x + 1, y],
    [x, y + 1],
  ]) {
    if (runStartingAt(b, cx, cy, "horizontal") >= 2) n++;
    if (runStartingAt(b, cx, cy, "vertical") >= 2) n++;
  }
  return n;
}

/** Clue cells that define no word (walls). */
export function wallClues(b: Board): number[] {
  const out: number[] = [];
  for (let i = 0; i < b.def.length; i++) if (b.def[i] && clueFeeds(b, i) === 0) out.push(i);
  return out;
}

/**
 * Does the Definition cell at `i` complete a 2×2 block of Definition cells, or
 * three in a line (row or column)? Both read as a wall rather than as clues.
 * The mandatory staircase on row 0 / column 0 does not count.
 */
function inDefBlock(b: Board, i: number): boolean {
  const x = i % b.cols;
  const y = Math.floor(i / b.cols);
  const d = (cx: number, cy: number) => inside(b, cx, cy) && !!b.def[cy * b.cols + cx];
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ]) {
    for (let o = -2; o <= 0; o++) {
      const cells = [0, 1, 2].map((k) => [x + dx * (o + k), y + dy * (o + k)]);
      // A line along row 0 or column 0 is the staircase plus its neighbour.
      const onEdge = cells.every(([cx, cy]) => (dx === 1 ? cy === 0 : cx === 0));
      if (!onEdge && cells.every(([cx, cy]) => d(cx, cy))) return true;
    }
  }
  for (const [ox, oy] of [
    [0, 0],
    [-1, 0],
    [0, -1],
    [-1, -1],
  ]) {
    if (d(x + ox, y + oy) && d(x + ox + 1, y + oy) && d(x + ox, y + oy + 1) && d(x + ox + 1, y + oy + 1)) return true;
  }
  return false;
}

/** Definition cells within `r` (Chebyshev) of `i`. */
function defsAround(b: Board, i: number, r: number): number[] {
  const x = i % b.cols;
  const y = Math.floor(i / b.cols);
  const out: number[] = [];
  for (let cy = y - r; cy <= y + r; cy++)
    for (let cx = x - r; cx <= x + r; cx++)
      if (inside(b, cx, cy) && b.def[cy * b.cols + cx]) out.push(cy * b.cols + cx);
  return out;
}

/**
 * Plan turning the free cell `i` into a Definition without breaking the clue
 * rules: it must define a word itself and must not complete a 2×2 block or a
 * line of three. A neighbouring clue cell left with nothing to define is
 * **moved**, not kept as a wall: it is removed in the same step, which is
 * allowed only when it is not mandatory and the runs it merges stay legal.
 * Returns the clue cells to remove, or null when the cut is not allowed.
 */
export function planCut(b: Board, pc: PatternCounter, i: number, maxLen: number): number[] | null {
  const before = new Map<number, number>();
  for (const j of defsAround(b, i, 2)) before.set(j, clueFeeds(b, j));
  b.def[i] = 1;
  const removes: number[] = [];
  let ok = clueFeeds(b, i) > 0 && !inDefBlock(b, i);
  for (const [j, n] of before) {
    if (!ok) break;
    if (n === 0 || clueFeeds(b, j) > 0) continue;
    if (b.keep[j]) {
      ok = false;
      break;
    }
    removes.push(j);
  }
  if (ok && removes.length > 0) {
    for (const j of removes) b.def[j] = 0;
    for (const j of removes) {
      const x = j % b.cols;
      const y = Math.floor(j / b.cols);
      for (const dir of ["horizontal", "vertical"] as Direction[]) {
        const piece = pieceFrom(b, x, y, dir, () => false);
        if (piece.length >= 2 && (piece.length > maxLen || pc.count(piece.pattern) === 0)) ok = false;
      }
    }
    // The removal must not leave another clue cell (or the new one) useless.
    if (ok && clueFeeds(b, i) === 0) ok = false;
    if (ok) for (const j of defsAround(b, i, 3)) if (clueFeeds(b, j) === 0) ok = false;
    if (ok && !lettersConnected(b)) ok = false;
    for (const j of removes) b.def[j] = 1;
  } else if (ok && !lettersConnected(b)) ok = false;
  b.def[i] = 0;
  return ok ? removes : null;
}

/**
 * Do the letter cells (free cells count as letters) form one piece? A grid
 * split into islands is invalid; it also hides itself well, since each island
 * can be valid on its own.
 */
export function lettersConnected(b: Board): boolean {
  const n = b.rows * b.cols;
  let start = -1;
  let letters = 0;
  for (let i = 0; i < n; i++) {
    if (b.def[i]) continue;
    letters++;
    if (start < 0) start = i;
  }
  if (letters === 0) return true;
  const seen = new Uint8Array(n);
  const stack = [start];
  seen[start] = 1;
  let reached = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % b.cols;
    const y = Math.floor(i / b.cols);
    const visit = (j: number) => {
      if (!seen[j] && !b.def[j]) {
        seen[j] = 1;
        reached++;
        stack.push(j);
      }
    };
    if (x > 0) visit(i - 1);
    if (x + 1 < b.cols) visit(i + 1);
    if (y > 0) visit(i - b.cols);
    if (y + 1 < b.rows) visit(i + b.cols);
  }
  return reached === letters;
}

/**
 * The exact clue rule of a finished shape: every word (run of ≥ 2 letters)
 * gets a clue from a neighbouring clue cell, every clue cell defines at least
 * one word, and no clue cell exceeds its exits (2 on the right side, 1 at the
 * bottom). A flow with lower bounds (every word = 1, every clue cell ≥ 1),
 * solved by the standard reduction to a max flow.
 */
export function cluesAssignable(b: Board, runs: RunInfo[]): boolean {
  const words = runs.filter((r) => r.cells.length >= 2);
  const defs: number[] = [];
  const defNode = new Map<number, number>();
  for (let i = 0; i < b.def.length; i++) if (b.def[i]) defs.push(i);
  // Nodes: 0 = S, 1 = T, 2 = SS, 3 = TT, words, exits (2 per clue), clues.
  const W0 = 4;
  const E0 = W0 + words.length;
  const D0 = E0 + 2 * defs.length;
  const N = D0 + defs.length;
  defs.forEach((d, k) => defNode.set(d, k));
  const head: number[] = new Array(N).fill(-1);
  const to: number[] = [];
  const cap: number[] = [];
  const next: number[] = [];
  const edge = (u: number, v: number, c: number) => {
    to.push(v); cap.push(c); next.push(head[u]); head[u] = to.length - 1;
    to.push(u); cap.push(0); next.push(head[v]); head[v] = to.length - 1;
  };
  words.forEach((r, k) => {
    const s = r.cells[0];
    const x = s % b.cols;
    const y = Math.floor(s / b.cols);
    if (x > 0 && b.def[s - 1]) edge(W0 + k, E0 + 2 * defNode.get(s - 1)!, 1); // right side
    if (y > 0 && b.def[s - b.cols]) edge(W0 + k, E0 + 2 * defNode.get(s - b.cols)! + 1, 1); // bottom
  });
  defs.forEach((_, k) => {
    edge(E0 + 2 * k, D0 + k, 2);
    edge(E0 + 2 * k + 1, D0 + k, 1);
    edge(D0 + k, 1, 2); // upper 3 − lower 1
    edge(D0 + k, 3, 1); // lower bound: clue → TT
  });
  words.forEach((_, k) => edge(2, W0 + k, 1)); // lower bound: SS → word
  edge(2, 1, defs.length); // SS → T (T's demand from the clue lower bounds)
  edge(0, 3, words.length); // S → TT (S's supply to the word lower bounds)
  edge(1, 0, 1 << 30); // T → S
  // Edmonds–Karp from SS (2) to TT (3).
  let flow = 0;
  const need = words.length + defs.length;
  const prev = new Int32Array(N);
  for (;;) {
    prev.fill(-1);
    prev[2] = -2;
    const queue = [2];
    for (let q = 0; q < queue.length && prev[3] === -1; q++) {
      const u = queue[q];
      for (let e = head[u]; e !== -1; e = next[e]) {
        if (cap[e] > 0 && prev[to[e]] === -1) {
          prev[to[e]] = e;
          queue.push(to[e]);
        }
      }
    }
    if (prev[3] === -1) break;
    let aug = Infinity;
    for (let v = 3; v !== 2; v = to[prev[v] ^ 1]) aug = Math.min(aug, cap[prev[v]]);
    for (let v = 3; v !== 2; v = to[prev[v] ^ 1]) {
      cap[prev[v]] -= aug;
      cap[prev[v] ^ 1] += aug;
    }
    flow += aug;
  }
  return flow === need;
}

/** Every Letter cell belongs to a run of ≥ 2 letters. */
export function covered(b: Board, runs: RunInfo[]): boolean {
  const ok = new Uint8Array(b.rows * b.cols);
  for (const r of runs) if (r.cells.length >= 2) for (const i of r.cells) ok[i] = 1;
  for (let i = 0; i < ok.length; i++) if (!b.def[i] && !ok[i]) return false;
  return true;
}

/**
 * Can every word get its clue? Each run of ≥ 2 letters needs a Definition
 * cell before its first letter (straight arrow) or beside it (bent arrow). A
 * Definition cell has 2 exits on its right side and 1 at the bottom. Solved
 * as a small bipartite matching (augmenting paths).
 */
export function arrowsAssignable(b: Board, runs: RunInfo[]): boolean {
  const words = runs.filter((r) => r.cells.length >= 2);
  // Exit nodes: cell*2 + side (0 = right, cap 2; 1 = bottom, cap 1).
  const cap = (node: number) => (node % 2 === 0 ? 2 : 1);
  const options: number[][] = words.map((r) => {
    const s = r.cells[0];
    const x = s % b.cols;
    const y = Math.floor(s / b.cols);
    const opts: number[] = [];
    const left = x > 0 && b.def[s - 1] ? (s - 1) * 2 : -1; // right side of the left cell
    const up = y > 0 && b.def[s - b.cols] ? (s - b.cols) * 2 + 1 : -1; // bottom of the upper cell
    if (r.dir === "horizontal") {
      if (left >= 0) opts.push(left);
      if (up >= 0) opts.push(up);
    } else {
      if (up >= 0) opts.push(up);
      if (left >= 0) opts.push(left);
    }
    return opts;
  });
  const used = new Map<number, number[]>();
  const tryAssign = (w: number, seen: Set<number>): boolean => {
    for (const node of options[w]) {
      if (seen.has(node)) continue;
      seen.add(node);
      const holders = used.get(node) ?? [];
      if (holders.length < cap(node)) {
        holders.push(w);
        used.set(node, holders);
        return true;
      }
      for (let h = 0; h < holders.length; h++) {
        if (tryAssign(holders[h], seen)) {
          holders[h] = w;
          return true;
        }
      }
    }
    return false;
  };
  for (let w = 0; w < words.length; w++) {
    if (options[w].length === 0) return false;
    if (!tryAssign(w, new Set())) return false;
  }
  return true;
}

export interface ShapeOptions {
  rng?: () => number;
  /** Longest run allowed. Default `max(rows, cols)` capped at 9. */
  maxLen?: number;
  /**
   * Minimum fraction of Definition cells (staircase included). Default 0:
   * clue cells appear only where a word must end — as few as possible.
   */
  density?: number;
  /** Run {@link firstDeadRun} on a finished shape and keep cutting where it dies. Default true. */
  propagate?: boolean;
  /** Called with the cells of the runs it could not fix when shaping gives up. */
  onStuck?: (cells: number[]) => void;
  /** Weights of the cut score (grid quality). See {@link CutWeights}. */
  weights?: Partial<CutWeights>;
}

/**
 * How a cut is scored, i.e. what grid the shaper aims for. Measured with
 * `bench/grid-quality.ts`.
 */
export interface CutWeights {
  /**
   * Score of a 2-letter piece, relative to a 4–7 letter one (1). Negative: a
   * cut that leaves one must beat every alternative by a margin. 0.15 → −1
   * took 2-letter words from 20 % to 14 % of theme grids, at no cost.
   */
  two: number;
  /** Score of a 1-letter piece: a letter left in one word only (unchecked). */
  single: number;
  /** Score of a piece of 8+ letters. */
  long: number;
  /** Penalty per clue cell touching the new one (side by side). */
  touch: number;
  /**
   * Penalty per clue cell off the row-0 / column-0 staircase touching the
   * new one. Infinity (default) forbids it unless no other cut is legal
   * (then {@link TOUCH_FALLBACK}). Magazine grids: 1 % touching; this took
   * ours from 11–13 % to 5–7 %, for ~+3 points of 2-letter words at 13×20.
   */
  touchInner: number;
  /**
   * Penalty per clue cell diagonally adjacent (corner-to-corner) to the new
   * one. Diagonal pairs are the softer echo of a wall and eat two letter
   * cells that could be checked; the magazine keeps them at ~17 % of interior
   * clue cells while ours ran at ~67 %. Softer than {@link touch} because a
   * diagonal neighbour does not block a run.
   */
  touchDiag: number;
  /** Bonus per extra word the new clue cell defines. */
  feeds: number;
}

export const DEFAULT_CUT_WEIGHTS: CutWeights = { two: -1, single: -1, long: 0.5, touch: 3, touchInner: Infinity, touchDiag: 1, feeds: 0.5 };

/** Run lengths the shape aims for: short-to-medium words fill easily. */
function lengthWeight(len: number, w: CutWeights = DEFAULT_CUT_WEIGHTS): number {
  if (len === 0) return 1;
  if (len === 1) return w.single; // fine only when the cell is covered the other way
  if (len === 2) return w.two;
  if (len === 3) return 0.6;
  if (len <= 7) return 1;
  return w.long;
}

/**
 * Turn every free cell into a Letter cell, then cut Definition cells into free
 * cells until the grid is valid: no run longer than `maxLen`, every run matches
 * a dictionary word, every Letter cell is covered, every word can get an arrow,
 * and the Definition density reaches the target. Returns null when the random
 * cutting paints itself into a corner (retry with another seed).
 */
/**
 * Arc-consistency over the runs of a shaped board that stops at the **first**
 * run whose domain empties and returns it (null when the board survives).
 * Unlike a full AC-3 fixpoint, which wipes every domain once one dies, this
 * localises the conflict, so the shape builder knows where to cut.
 */
export function firstDeadRun(dict: DictionaryIndex, b: Board, maxSteps = 4000): RunInfo | null {
  const runs = runsOf(b).filter((r) => r.cells.length >= 2);
  const domains = runs.map((r) => dict.getMatchingWords(r.cells.length, r.pattern));
  for (let k = 0; k < runs.length; k++) {
    if (!domains[k] || domains[k]!.isEmpty()) return runs[k];
  }
  const byCell = new Map<number, number[]>();
  runs.forEach((r, k) => r.cells.forEach((i) => byCell.set(i, [...(byCell.get(i) ?? []), k])));
  const ALL = (1 << 26) - 1;
  const mask = new Map<number, number>();
  const allowed = (k: number, pos: number): number => {
    const L = runs[k].cells.length;
    const letters = dict.letterAt.get(L)![pos];
    const d = domains[k]!;
    let m = 0;
    for (let c = 0; c < 26; c++) if (hasOverlap(d, letters[c])) m |= 1 << c;
    return m;
  };
  const queue: number[] = runs.map((_, k) => k);
  const queued = new Uint8Array(runs.length).fill(1);
  // Mask last applied to (run, position): skip cells whose mask did not change.
  const applied = runs.map((r) => new Array<number>(r.cells.length).fill(ALL));
  const propagated = new Uint8Array(runs.length);
  let steps = 0;
  while (queue.length > 0 && steps++ < maxSteps) {
    const k = queue.shift()!;
    queued[k] = 0;
    const r = runs[k];
    const L = r.cells.length;
    const d = domains[k]!;
    // Restrict the domain to the letters still allowed at each crossing cell.
    let changed = !propagated[k];
    r.cells.forEach((i, pos) => {
      const m = mask.get(i) ?? ALL;
      if (m === applied[k][pos]) return;
      applied[k][pos] = m;
      const letters = dict.letterAt.get(L)![pos];
      const keep = new BitSet(d.wordCount * 32);
      for (let c = 0; c < 26; c++) if (m & (1 << c)) keep.orWith(letters[c]);
      if (d.andWith(keep)) changed = true;
    });
    if (d.isEmpty()) return r;
    // An unchanged domain allows the same letters as last time.
    if (!changed) continue;
    propagated[k] = 1;
    r.cells.forEach((i, pos) => {
      // Only crossing cells pass information on.
      if ((byCell.get(i)?.length ?? 0) < 2) return;
      const old = mask.get(i) ?? ALL;
      const next = old & allowed(k, pos);
      if (next !== old) {
        mask.set(i, next);
        for (const other of byCell.get(i) ?? []) {
          if (other !== k && !queued[other]) {
            queued[other] = 1;
            queue.push(other);
          }
        }
      }
    });
  }
  return null;
}

/**
 * Diagnostic tallies of why shape / fill attempts failed, keyed by reason.
 * Bench-only instrumentation (`bench/theme-pack.ts` reads and resets them).
 */
export const shapeFail: Record<string, number> = {};
/** Bench-only: why the shaper cut each clue cell it added (`long`, `dead`, `propagate`, `density`). */
export const cutReasons: Record<string, number> = {};
export const fillFail: Record<string, number> = {};
const fail = (why: string): null => {
  shapeFail[why] = (shapeFail[why] ?? 0) + 1;
  return null;
};

export function buildShape(
  dict: DictionaryIndex,
  packed: Board,
  options: ShapeOptions = {},
  pc: PatternCounter = new PatternCounter(dict)
): Board | null {
  const rng = options.rng ?? Math.random;
  const b = cloneBoard(packed);
  const maxLen = options.maxLen ?? Math.min(9, Math.max(b.rows, b.cols));
  const density = options.density ?? 0;
  const propagate = options.propagate ?? true;
  const w: CutWeights = { ...DEFAULT_CUT_WEIGHTS, ...options.weights };
  const total = b.rows * b.cols;
  const cuttable = (i: number) => !b.def[i] && !b.txt[i] && !b.keep[i];

  let cutReason = "";
  for (let iter = 0; iter < 2 * total; iter++) {
    const runs = runsOf(b);
    const defs = b.def.reduce((a, v) => a + v, 0);
    const bad = runs.filter(
      (r) =>
        (r.cells.length > maxLen && r.cells.some(cuttable)) ||
        (r.cells.length >= 2 && pc.count(r.pattern) === 0)
    );
    if (bad.length === 0 && defs / total >= density) {
      if (covered(b, runs)) {
        // A clue cell that defines no word (a wall) is invalid: turn it back
        // into a Letter cell (for good, so it is never cut again) when both
        // merged runs stay legal, else give up on this shape.
        let pruned = false;
        for (const i of wallClues(b)) {
          if (b.keep[i]) continue;
          b.def[i] = 0;
          const x = i % b.cols;
          const y = Math.floor(i / b.cols);
          const ok = (["horizontal", "vertical"] as Direction[]).every((dir) => {
            const piece = pieceFrom(b, x, y, dir, () => false);
            return piece.length < 2 || (piece.length <= maxLen && pc.count(piece.pattern) > 0);
          });
          if (ok) {
            b.keep[i] = 1;
            pruned = true;
          } else b.def[i] = 1;
        }
        if (pruned) continue;
        if (wallClues(b).length > 0) return fail("wall");
        if (!lettersConnected(b)) return fail("islands");
        if (!cluesAssignable(b, runs)) return fail("clues");
        if (!propagate) return b;
        const dead = firstDeadRun(dict, b);
        if (!dead) return b;
        // Cut inside the first run to die, or in the runs crossing it.
        const near = new Set(dead.cells);
        for (const r of runs) if (r.cells.some((i) => near.has(i))) bad.push(r);
        bad.push(dead);
        cutReason = "propagate";
      }
    }
    // Candidate cuts: free cells of bad runs, else of any run ≥ 4.
    if (!cutReason) cutReason = bad.some((r) => r.cells.length > maxLen) ? "long" : bad.length ? "dead" : "density";
    const pool = bad.length > 0 ? bad : runs.filter((r) => r.cells.length >= 4);
    const cands = new Set<number>();
    for (const r of pool) for (const i of r.cells) if (cuttable(i)) cands.add(i);
    if (cands.size === 0) {
      if (bad.length > 0) {
        options.onStuck?.(bad.flatMap((r) => r.cells));
        return fail("bad-run-uncuttable");
      }
      return fail(!covered(b, runs) ? "uncovered" : "clues");
    }
    let { best, removes: bestRemoves } = pickCut(b, pc, cands, maxLen, w, rng);
    // A forbidden contact (touchInner = Infinity) is taken only when no other
    // cut is legal, at a high price, rather than losing the shape.
    if (best < 0 && w.touchInner === Infinity) {
      ({ best, removes: bestRemoves } = pickCut(b, pc, cands, maxLen, { ...w, touchInner: TOUCH_FALLBACK }, rng));
    }
    if (best < 0) {
      options.onStuck?.(bad.flatMap((r) => r.cells));
      return fail(bad.length > 0 ? "no-legal-cut-bad" : "no-legal-cut-density");
    }
    b.def[best] = 1;
    cutReasons[cutReason] = (cutReasons[cutReason] ?? 0) + 1;
    cutReason = "";
    for (const j of bestRemoves) {
      b.def[j] = 0;
      b.keep[j] = 1; // moved for good: never cut again
    }
  }
  return fail("iterations");
}

/** Penalty of a touching clue cell when the strict rule has no legal cut left. */
const TOUCH_FALLBACK = 20;

/**
 * Rank the candidate cuts by the cheap score, then check the clue rules from
 * the top down: a plain cut is taken at once; a move (cut + clue removal) is
 * rescored and taken once nothing ranked below it can beat it.
 */
function pickCut(
  b: Board,
  pc: PatternCounter,
  cands: Iterable<number>,
  maxLen: number,
  w: CutWeights,
  rng: () => number
): { best: number; removes: number[] } {
  const ranked: { i: number; s: number }[] = [];
  for (const i of cands) {
    const sc = scoreCut(b, pc, i, maxLen, [], w);
    if (sc !== -Infinity) ranked.push({ i, s: sc + rng() * 1.5 });
  }
  ranked.sort((p, q) => q.s - p.s);
  let move: { i: number; s: number; removes: number[] } | null = null;
  for (const c of ranked) {
    if (move && move.s >= c.s) break;
    const removes = planCut(b, pc, c.i, maxLen);
    if (!removes) continue;
    if (removes.length === 0) return { best: c.i, removes };
    const full = scoreCut(b, pc, c.i, maxLen, removes, w);
    if (full === -Infinity) continue;
    const s = c.s + (full - scoreCut(b, pc, c.i, maxLen, [], w));
    if (!move || s > move.s) move = { i: c.i, s, removes };
  }
  return move ? { best: move.i, removes: move.removes } : { best: -1, removes: [] };
}

/**
 * Score cutting cell `i` into a Definition: the four pieces it leaves must be
 * legal (no uncovered cell, no dead pattern), short-to-medium lengths and
 * well-supported patterns score higher.
 */
function scoreCut(
  b: Board,
  pc: PatternCounter,
  i: number,
  maxLen: number,
  removes: number[] = [],
  w: CutWeights = DEFAULT_CUT_WEIGHTS
): number {
  const x = i % b.cols;
  const y = Math.floor(i / b.cols);
  // Scored with the moved clue cells already removed. The clue rules
  // themselves are checked by the caller ({@link planCut}), lazily.
  for (const j of removes) b.def[j] = 0;
  const cuttableAt = (j: number) => !b.def[j] && !b.txt[j] && !b.keep[j];
  b.def[i] = 1;
  let score = 0;
  let legal = true;
  for (const [dx, dy] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inside(b, nx, ny) || b.def[ny * b.cols + nx]) continue;
    const dir: Direction = dx !== 0 ? "horizontal" : "vertical";
    const piece = pieceFrom(b, nx, ny, dir, cuttableAt);
    const cross = pieceFrom(b, nx, ny, PERP[dir], cuttableAt);
    if (piece.length < 2 && cross.length < 2) {
      legal = false; // the neighbour becomes a one-letter island
      break;
    }
    if (piece.length >= 2) {
      const n = pc.count(piece.pattern);
      if (n === 0) {
        // Dead for good only when no later cut can shorten it.
        if (!piece.cuttable) {
          legal = false;
          break;
        }
        score -= 1;
        continue;
      }
      // Length preference dominates; support only breaks near-ties (dividing
      // it by length would make 2-letter pieces win every time).
      const lw = lengthWeight(Math.min(piece.length, maxLen + 1), w);
      score += 2 * lw + 0.1 * Math.min(Math.log2(1 + n), 10);
      if (piece.length > maxLen) score -= 0.5;
    } else {
      score += 2 * lengthWeight(piece.length, w);
    }
  }
  // Clue cells side by side read as a wall: prefer isolated ones, and ones
  // that define two words.
  let touching = 0;
  let inner = 0;
  for (const [nx, ny] of [
    [x - 1, y],
    [x + 1, y],
    [x, y - 1],
    [x, y + 1],
  ]) {
    if (inside(b, nx, ny) && b.def[ny * b.cols + nx]) {
      touching++;
      if (nx > 0 && ny > 0) inner++;
    }
  }
  // Diagonal neighbours are a softer wall: penalise them, but not as hard as
  // side-by-side ones (they leave the four runs around the cut intact).
  let diagonal = 0;
  for (const [nx, ny] of [
    [x - 1, y - 1],
    [x + 1, y - 1],
    [x - 1, y + 1],
    [x + 1, y + 1],
  ]) {
    if (inside(b, nx, ny) && b.def[ny * b.cols + nx]) diagonal++;
  }
  if (inner > 0 && w.touchInner === Infinity) legal = false;
  const feeds = clueFeeds(b, i);
  b.def[i] = 0;
  for (const j of removes) b.def[j] = 1;
  // A move (cut + removal) is a little worse than a plain cut.
  return legal ? score - w.touch * touching - (inner ? w.touchInner * inner : 0) - w.touchDiag * diagonal + w.feeds * (feeds - 1) - removes.length : -Infinity;
}

function pieceFrom(
  b: Board,
  x: number,
  y: number,
  dir: Direction,
  cuttableAt: (i: number) => boolean
): { length: number; pattern: string; cuttable: boolean } {
  const dx = DX[dir];
  const dy = DY[dir];
  let s = 0;
  while (inside(b, x + dx * (s - 1), y + dy * (s - 1)) && !b.def[(y + dy * (s - 1)) * b.cols + x + dx * (s - 1)]) s--;
  let e = 0;
  while (inside(b, x + dx * (e + 1), y + dy * (e + 1)) && !b.def[(y + dy * (e + 1)) * b.cols + x + dx * (e + 1)]) e++;
  let pattern = "";
  let cuttable = false;
  for (let k = s; k <= e; k++) {
    const j = (y + dy * k) * b.cols + x + dx * k;
    pattern += b.txt[j] || "*";
    if (cuttableAt(j)) cuttable = true;
  }
  return { length: e - s + 1, pattern, cuttable };
}

/** The best legal Definition cut among `cells` (free cells only), or -1. */
export function bestCut(
  b: Board,
  pc: PatternCounter,
  cells: Iterable<number>,
  rng: () => number,
  maxLen: number,
  weights: Partial<CutWeights> = {}
): number {
  const w: CutWeights = { ...DEFAULT_CUT_WEIGHTS, ...weights };
  const list = [...cells];
  let best = -1;
  let bestScore = -Infinity;
  for (const i of list) {
    if (b.def[i] || b.txt[i] || b.keep[i]) continue;
    const removes = planCut(b, pc, i, maxLen);
    if (!removes) continue;
    const s = scoreCut(b, pc, i, maxLen, removes, w);
    if (s === -Infinity) continue;
    const noisy = s + rng() * 1.5;
    if (noisy > bestScore) {
      bestScore = noisy;
      best = i;
    }
  }
  if (best < 0 && w.touchInner === Infinity) return bestCut(b, pc, list, rng, maxLen, { ...w, touchInner: TOUCH_FALLBACK });
  return best;
}

// ─── Fill + orchestration ────────────────────────────────────────────────

export function boardToCells(b: Board): GridCell[][] {
  const cells: GridCell[][] = [];
  for (let y = 0; y < b.rows; y++) {
    const row: GridCell[] = [];
    for (let x = 0; x < b.cols; x++) {
      const i = y * b.cols + x;
      row.push({ x, y, definition: !!b.def[i], text: b.txt[i] });
    }
    cells.push(row);
  }
  return cells;
}

export interface ConstructOptions {
  rng?: () => number;
  /** Wall-clock budget for the whole construction. Default 3000 ms. */
  budgetMs?: number;
  /** Filler node budget per shape attempt. Default 2000. */
  fillNodes?: number;
  /** Shape attempts per packing before dropping a theme word. Default 4. */
  shapeTries?: number;
  /** Dead-end repairs (extra Definition cuts) per shape attempt. Default 12. */
  maxRepairs?: number;
  pack?: PackOptions;
  shape?: ShapeOptions;
  /**
   * Cut weights for the last shape attempt before a theme word is dropped:
   * a strict shape rule (e.g. no touching clue cells) is relaxed there
   * rather than losing a theme word to it.
   */
  relaxWeights?: Partial<CutWeights>;
  priority?: Map<string, number>;
  /**
   * Optional per-word knowability (zipf) for the fill: a soft tax that keeps the
   * grid's words in the known core. See `auto-fill/src/knowability.ts`.
   */
  knowability?: Knowability;
  /** Weight of the knowability tax. Default 0 (off); 0.5 is the measured value. */
  knowabilityWeight?: number;
  /**
   * Long runs reserved before packing (see {@link anchoredBoard}). Default: a
   * corner pair of min(6, 60 % of the short side), no top-left pair (it cost
   * theme words).
   */
  anchors?: Anchors;
  /**
   * Keep building other grids until this much time has passed, and return the
   * best by {@link gridScore}. Default 0: the first grid found.
   */
  qualityMs?: number;
  /** Most grids compared when `qualityMs` > 0. Default 8. */
  maxCandidates?: number;
  /**
   * Whether a dictionary form may stand for a theme word (see
   * {@link wordFamily}); default: any form of the same family.
   */
  related?: (form: string, word: string) => boolean;
  /** Overrides of {@link GRID_SCORE_WEIGHTS} for the best-of-N selection. */
  scoreWeights?: Partial<GridScoreWeights>;
  /**
   * Time for the clean-up of the grid returned ({@link cleanUp}: remove clue
   * cells around 2-letter words, unchecked letters and touching clue cells,
   * refill locally). Default 0 = none: ~2 clue cells per grid in 400 ms at
   * 13×20, worth ~1 point of 2-letter words (bench/GRID-QUALITY.md).
   */
  cleanupMs?: number;
}

export interface ConstructResult {
  status: "solved" | "unsolved";
  /** Theme words in the final grid. */
  placed: ThemePlacement[];
  /** Theme words that did not make it. */
  dropped: string[];
  cells: GridCell[][] | null;
  fill: Placement[];
  stats: {
    packMs: number;
    packed: number;
    repairs: number;
    shapeAttempts: number;
    fillAttempts: number;
    fillNodes: number;
    ms: number;
    /** Complete grids built and compared (best kept). */
    candidates?: number;
    /** {@link gridScore} of the grid returned. */
    score?: number;
    /** Clue cells the clean-up removed or moved, and its attempts. */
    cleaned?: number;
    cleanupAttempts?: number;
  };
}

/**
 * Pack `words`, then shape + fill around them. When AC-3 proves a shape
 * dead, it is repaired by cutting a Definition cell into a dead slot. When the
 * shapes keep failing, the theme word most often found in uncuttable dead
 * slots (else the lowest-priority one) is dropped and the rest re-packed in
 * the same order, so the grid keeps the user's highest-priority words.
 */
export function themeConstruct(
  dict: DictionaryIndex,
  rows: number,
  cols: number,
  words: string[],
  options: ConstructOptions = {}
): ConstructResult {
  const t0 = performance.now();
  const budgetMs = options.budgetMs ?? 3000;
  const qualityMs = options.qualityMs ?? 0;
  const maxCandidates = options.maxCandidates ?? 8;
  let best: ConstructResult | null = null;
  let last: ConstructResult | null = null;
  let firstMs = 0;
  let candidates = 0;
  for (;;) {
    const elapsed = performance.now() - t0;
    const left = budgetMs - elapsed;
    if (left <= 0) break;
    // Later attempts must not eat the budget the first one did not need.
    const res = constructOnce(dict, rows, cols, words, { ...options, budgetMs: best ? Math.min(left, 2 * firstMs + 200) : left });
    last = res;
    if (res.status === "solved") {
      if (!best) firstMs = res.stats.ms;
      candidates++;
      res.stats.score = scoreConstruct(res, rows, cols, options.scoreWeights);
      if (!best || res.stats.score > best.stats.score!) best = res;
    }
    if (!best || candidates >= maxCandidates || performance.now() - t0 >= qualityMs) break;
  }
  const out = best ?? last!;
  const cleanupMs = options.cleanupMs ?? 0;
  if (best && cleanupMs > 0) {
    const tidy = cleanUp(dict, best.cells!, best.placed, {
      deadline: performance.now() + cleanupMs,
      // The refill proves a longer run fillable: allow 2 letters more than the shaper.
      maxLen: Math.min(Math.max(rows, cols), (options.shape?.maxLen ?? Math.min(9, Math.max(rows, cols))) + 2),
      priority: options.priority,
      knowability: options.knowability,
      knowabilityWeight: options.knowabilityWeight,
      scoreWeights: options.scoreWeights,
    });
    if (tidy) {
      best.cells = tidy.cells;
      best.fill = tidy.fill;
      best.stats.score = scoreConstruct(best, rows, cols, options.scoreWeights);
    }
    best.stats.cleaned = (tidy?.removed ?? 0) + (tidy?.moved ?? 0);
    best.stats.cleanupAttempts = tidy?.attempts ?? 0;
  }
  out.stats.ms = performance.now() - t0;
  out.stats.candidates = candidates;
  return out;
}

/** Share of the grid's cells holding theme letters. */
function themeCoverage(placed: ThemePlacement[], rows: number, cols: number): number {
  const theme = new Set<number>();
  for (const p of placed) {
    for (let k = 0; k < p.word.length; k++) theme.add((p.y + DY[p.direction] * k) * cols + p.x + DX[p.direction] * k);
  }
  return theme.size / (rows * cols);
}

function scoreConstruct(res: ConstructResult, rows: number, cols: number, weights?: Partial<GridScoreWeights>): number {
  return gridScore(gridQuality(res.cells!), themeCoverage(res.placed, rows, cols), weights);
}

function constructOnce(
  dict: DictionaryIndex,
  rows: number,
  cols: number,
  words: string[],
  options: ConstructOptions
): ConstructResult {
  const t0 = performance.now();
  const rng = options.rng ?? Math.random;
  const budgetMs = options.budgetMs ?? 3000;
  const deadline = t0 + budgetMs;
  const fillNodes = options.fillNodes ?? 2000;
  const shapeTries = options.shapeTries ?? 4;
  const pc = new PatternCounter(dict);
  const filler = new Filler(dict);
  const stats = { packMs: 0, packed: 0, repairs: 0, shapeAttempts: 0, fillAttempts: 0, fillNodes: 0, ms: 0 };

  let pool = words.slice();
  const removed: string[] = [];
  // Each theme word's family, looked up once for the whole construction.
  const families = new Map(words.map((w) => [w, wordFamily(dict, w, { related: options.related })]));
  const variants = (w: string) => families.get(w) ?? [];
  const packOptions = { variants, ...options.pack, rng };
  const anchors = options.anchors ?? { corner: Math.min(6, Math.round(0.6 * Math.min(rows, cols))) };
  const start = () => anchoredBoard(rows, cols, anchors);
  let packed = packThemeWords(dict, start(), pool, packOptions, pc);
  stats.packMs = performance.now() - t0;
  stats.packed = packed.placed.length;

  const maxRepairs = options.maxRepairs ?? 12;
  while (performance.now() < deadline) {
    // Theme word owning each cell, to blame a word when a dead slot is all theme letters.
    const owner = new Map<number, string>();
    for (const p of packed.placed) {
      for (let k = 0; k < p.word.length; k++) {
        const x = p.x + DX[p.direction] * k;
        const y = p.y + DY[p.direction] * k;
        owner.set(y * cols + x, p.source ?? p.word);
      }
    }
    const blame = new Map<string, number>();
    for (let t = 0; t < shapeTries && performance.now() < deadline; t++) {
      stats.shapeAttempts++;
      const onStuck = (cells: number[]) => {
        for (const i of cells) {
          const w = owner.get(i);
          if (w) blame.set(w, (blame.get(w) ?? 0) + 1);
        }
      };
      const relaxed = t === shapeTries - 1 && options.relaxWeights;
      const shapeOpts: ShapeOptions = relaxed
        ? { ...options.shape, weights: { ...options.shape?.weights, ...options.relaxWeights } }
        : { ...options.shape };
      let shaped = buildShape(dict, packed.board, { ...shapeOpts, rng, onStuck }, pc);
      for (let repair = 0; shaped && repair <= maxRepairs && performance.now() < deadline; repair++) {
        const cells = boardToCells(shaped);
        const slots = buildRawSlots(cells);
        stats.fillAttempts++;
        // A fill stuck in a hard corner rarely recovers: give each attempt a
        // slice of the budget, then move on to another shape.
        const fillDeadline = Math.min(deadline, performance.now() + Math.max(250, budgetMs / 5));
        const res = filler.fill(cells, slots, {
          maxCandidates: 40,
          maxNodes: fillNodes,
          priority: options.priority,
          knowability: options.knowability,
          knowabilityWeight: options.knowabilityWeight,
          shouldStop: () => performance.now() > fillDeadline,
        });
        stats.fillNodes += res.nodes;
        if (res.status === "solved") {
          for (const p of res.placements) p.cells.forEach(({ x, y }, k) => (cells[y][x].text = p.word[k]));
          stats.ms = performance.now() - t0;
          return { status: "solved", placed: packed.placed, dropped: packed.skipped, cells, fill: res.placements, stats };
        }
        fillFail[res.reason] = (fillFail[res.reason] ?? 0) + 1;
        if (res.reason !== "dead-end") break;
        // Repair: cut a Definition cell inside the dead slots, then re-validate.
        // AC-3 wipes every domain, so localise the first run to die ourselves.
        const first = firstDeadRun(dict, shaped);
        if (!first) break;
        const dead = new Set<number>(first.cells);
        const cut = bestCut(shaped, pc, dead, rng, options.shape?.maxLen ?? Math.min(9, Math.max(rows, cols)), shapeOpts.weights);
        if (cut < 0) {
          for (const i of dead) {
            const w = owner.get(i);
            if (w) blame.set(w, (blame.get(w) ?? 0) + 1);
          }
          break;
        }
        stats.repairs++;
        const next = cloneBoard(shaped);
        const removes = planCut(next, pc, cut, options.shape?.maxLen ?? Math.min(9, Math.max(rows, cols))) ?? [];
        next.def[cut] = 1;
        for (const j of removes) {
          next.def[j] = 0;
          next.keep[j] = 1;
        }
        shaped = buildShape(dict, next, { ...shapeOpts, rng, onStuck }, pc);
      }
    }
    if (packed.placed.length === 0) break;
    // Drop the most-blamed theme word (else the lowest-priority one) and re-pack.
    const lastPlaced = packed.placed[packed.placed.length - 1];
    let victim = lastPlaced.source ?? lastPlaced.word;
    let most = 0;
    for (const [w, n] of blame) if (n > most) [victim, most] = [w, n];
    pool = pool.filter((w) => w !== victim);
    removed.push(victim);
    packed = packThemeWords(dict, start(), pool, packOptions, pc);
    packed.skipped.push(...removed);
  }
  stats.ms = performance.now() - t0;
  return { status: "unsolved", placed: packed.placed, dropped: packed.skipped, cells: null, fill: [], stats };
}
