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
import type { Direction, GridCell } from "./ac3-solver";
import { buildRawSlots } from "./slots";
import { BitSet, popcountAnd } from "./bitset";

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
  word: string;
  x: number;
  y: number;
  direction: Direction;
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
  return { p: { word, x, y, direction: dir }, cells, newDefs, crossings, contacts };
}

function applyMove(b: Board, m: Move): void {
  m.cells.forEach((i, k) => {
    b.txt[i] = m.p.word[k];
    b.keep[i] = 1;
  });
  // The clue cells closing a theme word are as fixed as the word itself.
  for (const i of m.newDefs) b.def[i] = b.keep[i] = 1;
}

/** After applying `m` to `b`, is every letter segment it touched still alive? */
function moveAlive(b: Board, pc: PatternCounter, m: Move): boolean {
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
  /** Stop once this many words are placed. Default: all. */
  maxWords?: number;
  /** Stop once theme letters cover this fraction of the grid. Default 1. */
  maxCoverage?: number;
}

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
  const b = cloneBoard(start);
  const placed: ThemePlacement[] = [];
  const skipped: string[] = [];
  const total = b.rows * b.cols;
  let letters = b.txt.filter(Boolean).length;

  for (const word of words) {
    if (placed.length >= maxWords || letters / total >= maxCoverage) {
      skipped.push(word);
      continue;
    }
    const moves: { m: Move; score: number }[] = [];
    for (const dir of ["horizontal", "vertical"] as Direction[]) {
      for (let y = 0; y < b.rows; y++) {
        for (let x = 0; x < b.cols; x++) {
          const m = planMove(b, word, x, y, dir);
          if (!m) continue;
          // A clue on the last row/column can barely feed a word: it would
          // mostly sit there unused.
          const edgeDefs = m.newDefs.filter(
            (i) => i % b.cols === b.cols - 1 || Math.floor(i / b.cols) === b.rows - 1
          ).length;
          const score =
            crossWeight * m.crossings -
            contactPenalty * m.contacts -
            0.5 * m.newDefs.length -
            1.5 * edgeDefs +
            rng();
          moves.push({ m, score });
        }
      }
    }
    moves.sort((a, z) => z.score - a.score);
    let done = false;
    for (const { m } of moves) {
      const trial = cloneBoard(b);
      applyMove(trial, m);
      if (!moveAlive(trial, pc, m)) continue;
      applyMove(b, m);
      placed.push(m.p);
      letters += m.cells.length - m.crossings;
      done = true;
      break;
    }
    if (!done) skipped.push(word);
  }
  return { board: b, placed, skipped };
}

// ─── Shape ───────────────────────────────────────────────────────────────

interface RunInfo {
  dir: Direction;
  cells: number[];
  pattern: string;
}

/** Runs of a fully decided board (free cells count as Letter cells). */
function runsOf(b: Board): RunInfo[] {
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

/**
 * Clue cells that can feed no word: no run of ≥ 2 letters starts right of
 * them or below them (the only cells a clue's arrows can reach).
 */
export function idleClues(b: Board, runs: RunInfo[]): number[] {
  const starts = new Set<number>();
  for (const r of runs) if (r.cells.length >= 2) starts.add(r.cells[0]);
  const out: number[] = [];
  for (let i = 0; i < b.def.length; i++) {
    if (!b.def[i]) continue;
    const x = i % b.cols;
    const feedsRight = x + 1 < b.cols && starts.has(i + 1);
    const feedsDown = i + b.cols < b.def.length && starts.has(i + b.cols);
    if (!feedsRight && !feedsDown) out.push(i);
  }
  return out;
}

/** Every Letter cell belongs to a run of ≥ 2 letters. */
function covered(b: Board, runs: RunInfo[]): boolean {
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
  /** Target fraction of Definition cells (staircase included). Default 0.24. */
  density?: number;
  /** Run {@link firstDeadRun} on a finished shape and keep cutting where it dies. Default true. */
  propagate?: boolean;
}

/** Run lengths the shape aims for: short-to-medium words fill easily. */
function lengthWeight(len: number): number {
  if (len === 0) return 1;
  if (len === 1) return 0.5; // fine only when the cell is covered the other way
  if (len === 2) return 0.15;
  if (len === 3) return 0.6;
  if (len <= 7) return 1;
  return 0.5;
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
    for (let c = 0; c < 26; c++) if (popcountAnd(d, letters[c]) > 0) m |= 1 << c;
    return m;
  };
  const queue: number[] = runs.map((_, k) => k);
  const queued = new Uint8Array(runs.length).fill(1);
  let steps = 0;
  while (queue.length > 0 && steps++ < maxSteps) {
    const k = queue.shift()!;
    queued[k] = 0;
    const r = runs[k];
    const L = r.cells.length;
    const d = domains[k]!;
    // Restrict the domain to the letters still allowed at each crossing cell.
    r.cells.forEach((i, pos) => {
      const m = mask.get(i) ?? ALL;
      if (m === ALL) return;
      const letters = dict.letterAt.get(L)![pos];
      const keep = new BitSet(d.wordCount * 32);
      for (let c = 0; c < 26; c++) if (m & (1 << c)) keep.orWith(letters[c]);
      d.andWith(keep);
    });
    if (d.isEmpty()) return r;
    r.cells.forEach((i, pos) => {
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
  const density = options.density ?? 0.24;
  const propagate = options.propagate ?? true;
  const total = b.rows * b.cols;
  const cuttable = (i: number) => !b.def[i] && !b.txt[i] && !b.keep[i];

  for (let iter = 0; iter < 2 * total; iter++) {
    const runs = runsOf(b);
    const defs = b.def.reduce((a, v) => a + v, 0);
    const bad = runs.filter(
      (r) =>
        (r.cells.length > maxLen && r.cells.some(cuttable)) ||
        (r.cells.length >= 2 && pc.count(r.pattern) === 0)
    );
    if (bad.length === 0 && defs / total >= density) {
      if (covered(b, runs) && arrowsAssignable(b, runs)) {
        // A clue cell that feeds no word is wasted: turn it back into a
        // Letter cell (for good, so it is never cut again) and re-validate.
        // Only when both merged runs stay legal, so it never costs a reshape.
        let pruned = false;
        for (const i of idleClues(b, runs)) {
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
        if (!propagate) return b;
        const dead = firstDeadRun(dict, b);
        if (!dead) return b;
        // Cut inside the first run to die, or in the runs crossing it.
        const near = new Set(dead.cells);
        for (const r of runs) if (r.cells.some((i) => near.has(i))) bad.push(r);
        bad.push(dead);
      }
    }
    // Candidate cuts: free cells of bad runs, else of any run ≥ 4.
    const pool = bad.length > 0 ? bad : runs.filter((r) => r.cells.length >= 4);
    const cands = new Set<number>();
    for (const r of pool) for (const i of r.cells) if (cuttable(i)) cands.add(i);
    if (cands.size === 0) {
      if (bad.length === 0 && covered(b, runs) && arrowsAssignable(b, runs)) return b;
      if (bad.length > 0) return fail("bad-run-uncuttable");
      return fail(!covered(b, runs) ? "uncovered" : "arrows");
    }
    let best = -1;
    let bestScore = -Infinity;
    for (const i of cands) {
      const s = scoreCut(b, pc, i, maxLen);
      if (s === -Infinity) continue;
      const noisy = s + rng() * 1.5;
      if (noisy > bestScore) {
        bestScore = noisy;
        best = i;
      }
    }
    if (best < 0) return fail(bad.length > 0 ? "no-legal-cut-bad" : "no-legal-cut-density");
    b.def[best] = 1;
  }
  return fail("iterations");
}

/**
 * Score cutting cell `i` into a Definition: the four pieces it leaves must be
 * legal (no uncovered cell, no dead pattern), short-to-medium lengths and
 * well-supported patterns score higher.
 */
function scoreCut(b: Board, pc: PatternCounter, i: number, maxLen: number): number {
  const x = i % b.cols;
  const y = Math.floor(i / b.cols);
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
      score += 2 * lengthWeight(Math.min(piece.length, maxLen + 1)) + 0.1 * Math.min(Math.log2(1 + n), 10);
      if (piece.length > maxLen) score -= 0.5;
    } else {
      score += 2 * lengthWeight(piece.length);
    }
  }
  // A Definition cell that feeds nothing is wasted ink: prefer cells whose
  // right or bottom neighbour starts a word.
  const feeds =
    (x + 1 < b.cols && !b.def[i + 1]) || (y + 1 < b.rows && !b.def[i + b.cols]) ? 0.5 : -1;
  b.def[i] = 0;
  return legal ? score + feeds : -Infinity;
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
  maxLen: number
): number {
  let best = -1;
  let bestScore = -Infinity;
  for (const i of cells) {
    if (b.def[i] || b.txt[i] || b.keep[i]) continue;
    const s = scoreCut(b, pc, i, maxLen);
    if (s === -Infinity) continue;
    const noisy = s + rng() * 1.5;
    if (noisy > bestScore) {
      bestScore = noisy;
      best = i;
    }
  }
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
  priority?: Map<string, number>;
}

export interface ConstructResult {
  status: "solved" | "unsolved";
  /** Theme words in the final grid. */
  placed: ThemePlacement[];
  /** Theme words that did not make it. */
  dropped: string[];
  cells: GridCell[][] | null;
  fill: Placement[];
  stats: { packMs: number; packed: number; repairs: number; shapeAttempts: number; fillAttempts: number; fillNodes: number; ms: number };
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
  let packed = packThemeWords(dict, emptyBoard(rows, cols), pool, { ...options.pack, rng }, pc);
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
        owner.set(y * cols + x, p.word);
      }
    }
    const blame = new Map<string, number>();
    for (let t = 0; t < shapeTries && performance.now() < deadline; t++) {
      stats.shapeAttempts++;
      let shaped = buildShape(dict, packed.board, { ...options.shape, rng }, pc);
      for (let repair = 0; shaped && repair <= maxRepairs && performance.now() < deadline; repair++) {
        const cells = boardToCells(shaped);
        const slots = buildRawSlots(cells);
        stats.fillAttempts++;
        const res = filler.fill(cells, slots, {
          maxCandidates: 40,
          maxNodes: fillNodes,
          priority: options.priority,
          shouldStop: () => performance.now() > deadline,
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
        const cut = bestCut(shaped, pc, dead, rng, options.shape?.maxLen ?? Math.min(9, Math.max(rows, cols)));
        if (cut < 0) {
          for (const i of dead) {
            const w = owner.get(i);
            if (w) blame.set(w, (blame.get(w) ?? 0) + 1);
          }
          break;
        }
        stats.repairs++;
        const next = cloneBoard(shaped);
        next.def[cut] = 1;
        shaped = buildShape(dict, next, { ...options.shape, rng }, pc);
      }
    }
    if (packed.placed.length === 0) break;
    // Drop the most-blamed theme word (else the lowest-priority one) and re-pack.
    let victim = packed.placed[packed.placed.length - 1].word;
    let most = 0;
    for (const [w, n] of blame) if (n > most) [victim, most] = [w, n];
    pool = pool.filter((w) => w !== victim);
    removed.push(victim);
    packed = packThemeWords(dict, emptyBoard(rows, cols), pool, { ...options.pack, rng }, pc);
    packed.skipped.push(...removed);
  }
  stats.ms = performance.now() - t0;
  return { status: "unsolved", placed: packed.placed, dropped: packed.skipped, cells: null, fill: [], stats };
}
