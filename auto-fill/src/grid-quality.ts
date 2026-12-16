/**
 * Structural quality of a grid's shape (independent of which words fill it).
 *
 * - **Checked rate**: share of Letter cells that belong to both an across and
 *   a down word (≥ 2 letters). Every checked letter is a second chance for the
 *   solver. Row 0 and column 0 are left out: the mandatory clue staircase there
 *   puts each letter between two clue cells, so it is checked one way only.
 * - **Clue density**: share of cells that are clue (Definition) cells. Fewer
 *   clue cells force longer words and tighter construction.
 * - **Word lengths**: mean length, share of 2-letter and ≤ 3-letter words.
 * - **Total word length** (sum of word lengths) = letters + checked letters:
 *   rewards both long entries and crossings. Reported per cell.
 * - **Grid flow**: algebraic connectivity (λ₂ of the normalised Laplacian) of
 *   the word graph — words are nodes, a shared cell is an edge — scaled by the
 *   checked rate. 0 for a grid that falls apart in pieces; higher when every
 *   region is reachable from every other through many crossings.
 * - **Bottom-right corner**: share of short words (≤ 3) among the words in the
 *   bottom-right quarter, and the lengths of the two words ending in the
 *   corner. Short words pile up there and read as filler.
 */
import type { GridCell } from "./ac3-solver";

export interface GridQuality {
  cells: number;
  letters: number;
  clues: number;
  words: number;
  /** Clue cells / cells. */
  clueDensity: number;
  /** Letters in an across AND a down word / letters (row 0 and column 0 excluded). */
  checkedRate: number;
  avgLength: number;
  /** Share of 2-letter words. */
  twoShare: number;
  /** Share of ≤ 3-letter words. */
  shortShare: number;
  /** Σ word lengths / cells. */
  totalLengthPerCell: number;
  /** λ₂ of the normalised Laplacian of the word graph, in [0, 2]. */
  connectivity: number;
  /** connectivity × checkedRate. */
  flow: number;
  /** Words per clue cell. */
  wordsPerClue: number;
  /** Share of ≤ 3-letter words among words with a cell in the bottom-right quarter. */
  cornerShortShare: number;
  /** Lengths of the across / down words through the bottom-right cell (0 = clue cell). */
  cornerAcross: number;
  cornerDown: number;
  /**
   * Share of clue cells off the row-0 / column-0 staircase with another such
   * clue cell beside them (as in `gridLayout`). Magazine grids: ~1 %.
   */
  touchingShare: number;
  /**
   * Share of clue cells off the row-0 / column-0 staircase with another clue
   * cell diagonally adjacent (corner-to-corner). `touchingShare` counts only
   * side-by-side neighbours; diagonal pairs are the softer echo of a wall and
   * also eat two letter cells that could have been checked.
   */
  diagonalShare: number;
}

export interface Word {
  cells: number[];
  horizontal: boolean;
}

/** Words (runs of ≥ 2 letters) as row-major cell indices, across first. */
export function wordsOf(cells: GridCell[][]): Word[] {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  const out: Word[] = [];
  for (const horizontal of [true, false]) {
    const outer = horizontal ? rows : cols;
    const inner = horizontal ? cols : rows;
    for (let a = 0; a < outer; a++) {
      let run: number[] = [];
      for (let b = 0; b <= inner; b++) {
        const x = horizontal ? b : a;
        const y = horizontal ? a : b;
        if (b < inner && !cells[y][x].definition) {
          run.push(y * cols + x);
          continue;
        }
        if (run.length >= 2) out.push({ cells: run, horizontal });
        run = [];
      }
    }
  }
  return out;
}

/**
 * Eigen-decomposition of a symmetric n×n matrix (cyclic Jacobi), ascending.
 * `vectors[k]` is the unit eigenvector of `values[k]`. Fine up to a few
 * hundred nodes.
 */
export function symmetricEigen(a: Float64Array, n: number): { values: number[]; vectors: Float64Array[] } {
  const m = Float64Array.from(a);
  const v = new Float64Array(n * n);
  for (let i = 0; i < n; i++) v[i * n + i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += m[p * n + q] ** 2;
    if (off < 1e-18) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = m[p * n + q];
        if (Math.abs(apq) < 1e-14) continue;
        const theta = (m[q * n + q] - m[p * n + p]) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = m[k * n + p];
          const akq = m[k * n + q];
          m[k * n + p] = c * akp - s * akq;
          m[k * n + q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = m[p * n + k];
          const aqk = m[q * n + k];
          m[p * n + k] = c * apk - s * aqk;
          m[q * n + k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k * n + p];
          const vkq = v[k * n + q];
          v[k * n + p] = c * vkp - s * vkq;
          v[k * n + q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((x, y) => m[x * n + x] - m[y * n + y]);
  return {
    values: order.map((i) => m[i * n + i]),
    vectors: order.map((i) => Float64Array.from({ length: n }, (_, k) => v[k * n + i])),
  };
}

/** The normalised Laplacian I − D^-½ A D^-½ of a graph, and its degrees. */
export function normalizedLaplacian(n: number, edges: [number, number][]): { l: Float64Array; deg: Float64Array } {
  const deg = new Float64Array(n);
  for (const [u, v] of edges) {
    deg[u]++;
    deg[v]++;
  }
  const l = new Float64Array(n * n);
  for (let i = 0; i < n; i++) if (deg[i] > 0) l[i * n + i] = 1;
  for (const [u, v] of edges) {
    const w = 1 / Math.sqrt(deg[u] * deg[v]);
    l[u * n + v] -= w;
    l[v * n + u] -= w;
  }
  return { l, deg };
}

/** λ₂ of the normalised Laplacian I − D^-½ A D^-½ (0 when disconnected). */
export function algebraicConnectivity(n: number, edges: [number, number][]): number {
  if (n < 2) return 0;
  const { l, deg } = normalizedLaplacian(n, edges);
  if (deg.some((d) => d === 0)) return 0;
  return Math.max(0, symmetricEigen(l, n).values[1]);
}

export function gridQuality(cells: GridCell[][]): GridQuality {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  const total = rows * cols;
  const words = wordsOf(cells);
  let clues = 0;
  for (const row of cells) for (const c of row) if (c.definition) clues++;
  const letters = total - clues;

  const across = new Int32Array(total).fill(-1);
  const down = new Int32Array(total).fill(-1);
  words.forEach((w, k) => w.cells.forEach((i) => ((w.horizontal ? across : down)[i] = k)));
  let checked = 0;
  let checkable = 0;
  const edges: [number, number][] = [];
  for (let i = 0; i < total; i++) {
    const both = across[i] >= 0 && down[i] >= 0;
    if (both) edges.push([across[i], down[i]]);
    if (i < cols || i % cols === 0 || cells[Math.floor(i / cols)][i % cols].definition) continue;
    checkable++;
    if (both) checked++;
  }

  let lenSum = 0;
  let twos = 0;
  let shorts = 0;
  let cornerWords = 0;
  let cornerShorts = 0;
  for (const w of words) {
    const L = w.cells.length;
    lenSum += L;
    if (L === 2) twos++;
    if (L <= 3) shorts++;
    const inCorner = w.cells.some((i) => i % cols >= cols / 2 && Math.floor(i / cols) >= rows / 2);
    if (inCorner) {
      cornerWords++;
      if (L <= 3) cornerShorts++;
    }
  }
  let inner = 0;
  let touching = 0;
  let diagonal = 0;
  const innerClue = (x: number, y: number) => x >= 1 && y >= 1 && x < cols && y < rows && cells[y][x].definition;
  const diagClue = (x: number, y: number) =>
    innerClue(x - 1, y - 1) || innerClue(x + 1, y - 1) || innerClue(x - 1, y + 1) || innerClue(x + 1, y + 1);
  for (let y = 1; y < rows; y++)
    for (let x = 1; x < cols; x++) {
      if (!cells[y][x].definition) continue;
      inner++;
      if (innerClue(x - 1, y) || innerClue(x + 1, y) || innerClue(x, y - 1) || innerClue(x, y + 1)) touching++;
      if (diagClue(x, y)) diagonal++;
    }
  const last = total - 1;
  const connectivity = algebraicConnectivity(words.length, edges);
  const checkedRate = checkable ? checked / checkable : 0;
  const n = Math.max(1, words.length);
  return {
    cells: total,
    letters,
    clues,
    words: words.length,
    clueDensity: clues / total,
    checkedRate,
    avgLength: lenSum / n,
    twoShare: twos / n,
    shortShare: shorts / n,
    totalLengthPerCell: lenSum / total,
    connectivity,
    flow: connectivity * checkedRate,
    wordsPerClue: clues ? words.length / clues : 0,
    cornerShortShare: cornerWords ? cornerShorts / cornerWords : 0,
    cornerAcross: across[last] >= 0 ? words[across[last]].cells.length : 0,
    cornerDown: down[last] >= 0 ? words[down[last]].cells.length : 0,
    touchingShare: inner ? touching / inner : 0,
    diagonalShare: inner ? diagonal / inner : 0,
  };
}

/**
 * Weights of {@link gridScore}. Theme letters come first (they are why the
 * grid exists); then crossings, word length, few short words — especially in
 * the bottom-right corner — and few clue cells, whether side by side
 * ({@link GridQuality.touchingShare}) or corner-to-corner
 * ({@link GridQuality.diagonalShare}).
 */
export const GRID_SCORE_WEIGHTS = {
  themeCoverage: 3,
  checkedRate: 1,
  avgLength: 0.25,
  twoShare: -1,
  shortShare: -0.5,
  cornerShortShare: -0.5,
  clueDensity: -1,
  touchingShare: 0,
  diagonalShare: -1,
};

export type GridScoreWeights = typeof GRID_SCORE_WEIGHTS;

/**
 * One number to rank grids of the same size (higher is better).
 * `themeCoverage` = share of cells holding theme letters.
 */
export function gridScore(q: GridQuality, themeCoverage = 0, weights: Partial<GridScoreWeights> = {}): number {
  const w = { ...GRID_SCORE_WEIGHTS, ...weights };
  return (
    w.themeCoverage * themeCoverage +
    w.checkedRate * q.checkedRate +
    w.avgLength * q.avgLength +
    w.twoShare * q.twoShare +
    w.shortShare * q.shortShare +
    w.cornerShortShare * q.cornerShortShare +
    w.clueDensity * q.clueDensity +
    w.touchingShare * q.touchingShare +
    w.diagonalShare * q.diagonalShare
  );
}
