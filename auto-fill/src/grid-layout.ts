/**
 * Layout of a grid: how its clue cells are spaced, and whether its words form
 * one well-knit whole or regions hanging on a few crossings.
 *
 * Spacing (clue cells off the row-0 / column-0 staircase, which is fixed):
 * - **touching**: share of them with another one beside them;
 * - **Clark–Evans R**: mean distance to the nearest other one, over what a
 *   random scatter of the same density would give. ≈ 1 random, > 1 evenly
 *   spread, < 1 clustered;
 * - **block CV**: coefficient of variation of their count per 3×3 block —
 *   0 = the same everywhere;
 * - **largest open square**: side of the largest square without a clue cell.
 *
 * Connectivity (words = nodes, crossings = edges):
 * - **islands**: connected groups of letter cells; **components** of the word
 *   graph. A valid grid has 1 of each;
 * - **cut words**: words whose removal would split the grid (articulation
 *   points); **bridges**: single crossings holding a region on;
 * - **seam**: the weakest split found by a sweep over the Fiedler vector —
 *   the crossings that link the smaller side to the rest, and its conductance
 *   (crossings / crossings-ends on the smaller side). A seam of 2 crossings
 *   between two halves of a grid is an island in all but name.
 */
import type { GridCell } from "./ac3-solver";
import { normalizedLaplacian, symmetricEigen, wordsOf } from "./grid-quality";

export interface GridLayout {
  /** Clue cells off the staircase. */
  interiorClues: number;
  touchingShare: number;
  clarkEvans: number;
  blockCV: number;
  largestOpenSquare: number;
  islands: number;
  components: number;
  cutWords: number;
  bridges: number;
  /** Crossings across the weakest seam. */
  seamCrossings: number;
  /** Words on the smaller side of the seam. */
  seamWords: number;
  /** Share of all words on the smaller side. */
  seamShare: number;
  seamConductance: number;
  /** Cells of the words on the smaller side (row-major), for display. */
  seamCells: number[];
}

export function gridLayout(cells: GridCell[][]): GridLayout {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  const isClue = (x: number, y: number) => cells[y][x].definition;

  // ── Spacing ──
  const inner: [number, number][] = [];
  for (let y = 1; y < rows; y++) for (let x = 1; x < cols; x++) if (isClue(x, y)) inner.push([x, y]);
  let touching = 0;
  for (const [x, y] of inner) {
    const near = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(
      ([nx, ny]) => nx >= 1 && ny >= 1 && nx < cols && ny < rows && isClue(nx, ny)
    );
    if (near) touching++;
  }
  let nnSum = 0;
  for (const [x, y] of inner) {
    let best = Infinity;
    for (const [ox, oy] of inner) if (ox !== x || oy !== y) best = Math.min(best, Math.hypot(ox - x, oy - y));
    nnSum += best;
  }
  const area = (rows - 1) * (cols - 1);
  const clarkEvans = inner.length >= 2 ? nnSum / inner.length / (0.5 / Math.sqrt(inner.length / area)) : 0;
  const blocks: number[] = [];
  for (let by = 1; by + 3 <= rows; by += 3) {
    for (let bx = 1; bx + 3 <= cols; bx += 3) {
      let n = 0;
      for (let y = by; y < by + 3; y++) for (let x = bx; x < bx + 3; x++) if (isClue(x, y)) n++;
      blocks.push(n);
    }
  }
  const mean = blocks.reduce((a, b) => a + b, 0) / Math.max(1, blocks.length);
  const sd = Math.sqrt(blocks.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, blocks.length));
  // Largest open square: classic DP over "side of the open square ending here".
  const side = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  let largestOpenSquare = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (isClue(x, y)) continue;
      side[y][x] = x && y ? 1 + Math.min(side[y - 1][x], side[y][x - 1], side[y - 1][x - 1]) : 1;
      largestOpenSquare = Math.max(largestOpenSquare, side[y][x]);
    }
  }

  // ── Connectivity ──
  const seen = new Uint8Array(rows * cols);
  let islands = 0;
  for (let i = 0; i < rows * cols; i++) {
    if (seen[i] || isClue(i % cols, Math.floor(i / cols))) continue;
    islands++;
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!;
      const x = j % cols;
      const y = Math.floor(j / cols);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const k = ny * cols + nx;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[k] && !isClue(nx, ny)) {
          seen[k] = 1;
          stack.push(k);
        }
      }
    }
  }

  const words = wordsOf(cells);
  const n = words.length;
  const owner = new Map<number, number>();
  const edges: [number, number][] = [];
  words.forEach((w, k) =>
    w.cells.forEach((c) => {
      const other = owner.get(c);
      if (other !== undefined) edges.push([other, k]);
      else owner.set(c, k);
    })
  );
  const adj: number[][] = Array.from({ length: n }, () => []);
  edges.forEach(([u, v], e) => {
    adj[u].push(e);
    adj[v].push(e);
  });
  const otherEnd = (e: number, u: number) => (edges[e][0] === u ? edges[e][1] : edges[e][0]);

  // Tarjan: components, articulation points, bridges.
  const disc = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  let time = 0;
  let components = 0;
  let bridges = 0;
  const cut = new Uint8Array(n);
  const dfs = (u: number, parentEdge: number) => {
    disc[u] = low[u] = time++;
    let children = 0;
    for (const e of adj[u]) {
      if (e === parentEdge) continue;
      const v = otherEnd(e, u);
      if (disc[v] < 0) {
        children++;
        dfs(v, e);
        low[u] = Math.min(low[u], low[v]);
        if (low[v] > disc[u]) bridges++;
        if (parentEdge >= 0 && low[v] >= disc[u]) cut[u] = 1;
      } else low[u] = Math.min(low[u], disc[v]);
    }
    if (parentEdge < 0 && children > 1) cut[u] = 1;
  };
  for (let u = 0; u < n; u++) {
    if (disc[u] < 0) {
      components++;
      dfs(u, -1);
    }
  }

  // Weakest seam: sweep cut over the Fiedler vector (Cheeger rounding).
  let seamCrossings = 0;
  let seamWords = 0;
  let seamConductance = 0;
  let seamSide: number[] = [];
  if (components === 1 && n >= 4) {
    const { l, deg } = normalizedLaplacian(n, edges);
    const f = symmetricEigen(l, n).vectors[1];
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => f[a] / Math.sqrt(deg[a]) - f[b] / Math.sqrt(deg[b]));
    const inS = new Uint8Array(n);
    const total = deg.reduce((a, b) => a + b, 0);
    let vol = 0;
    let crossing = 0;
    let best = Infinity;
    let bestK = 0;
    for (let k = 0; k < n - 1; k++) {
      const u = order[k];
      inS[u] = 1;
      vol += deg[u];
      for (const e of adj[u]) crossing += inS[otherEnd(e, u)] ? -1 : 1;
      const phi = crossing / Math.min(vol, total - vol);
      if (phi < best) {
        best = phi;
        bestK = k + 1;
        seamCrossings = crossing;
      }
    }
    const small = bestK <= n / 2 ? order.slice(0, bestK) : order.slice(bestK);
    seamWords = small.length;
    seamConductance = best;
    seamSide = small;
  }
  const seamCells = [...new Set(seamSide.flatMap((k) => words[k].cells))].sort((a, b) => a - b);

  return {
    interiorClues: inner.length,
    touchingShare: inner.length ? touching / inner.length : 0,
    clarkEvans,
    blockCV: mean ? sd / mean : 0,
    largestOpenSquare,
    islands,
    components,
    cutWords: cut.reduce((a, b) => a + b, 0),
    bridges,
    seamCrossings,
    seamWords,
    seamShare: n ? seamWords / n : 0,
    seamConductance,
    seamCells,
  };
}
