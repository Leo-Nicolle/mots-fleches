/**
 * Clean-up after a solved fill: merge away 2-letter words, unchecked letters
 * and touching clue cells by removing a clue cell next to them, then refill
 * the area around it. A change is kept only when the grid's score improves.
 *
 * Works on top of any packing and shaping: the fill already proves the grid,
 * so each attempt only refills a neighbourhood (cheap), and a failed attempt
 * costs nothing but time.
 */
import { Filler } from "./filler";
import type { Placement } from "./filler";
import type { DictionaryIndex } from "./dictionary-index";
import type { GridCell } from "./ac3-solver";
import type { Knowability } from "./knowability";
import { buildRawSlots } from "./slots";
import { gridQuality, gridScore } from "./grid-quality";
import type { GridScoreWeights } from "./grid-quality";
import { cluesAssignable, covered, lettersConnected, runsOf, wallClues } from "./theme-pack";
import type { Board, ThemePlacement } from "./theme-pack";

/** Bench-only: why clean-up attempts failed. */
export const cleanupFail: Record<string, number> = {};
const why = (k: string): null => {
  cleanupFail[k] = (cleanupFail[k] ?? 0) + 1;
  return null;
};

export interface CleanupOptions {
  /** Stop starting new attempts after this time (`performance.now()`). */
  deadline: number;
  /** Longest run allowed. */
  maxLen: number;
  /** Filler node budget per attempt. Default 400. */
  fillNodes?: number;
  priority?: Map<string, number>;
  /** Optional per-word knowability (zipf); see {@link CleanupOptions.priority}. */
  knowability?: Knowability;
  /** Weight of the knowability tax. Default 0 (off). */
  knowabilityWeight?: number;
  scoreWeights?: Partial<GridScoreWeights>;
}

export interface CleanupResult {
  cells: GridCell[][];
  /** Placements of every slot that is not all theme letters. */
  fill: Placement[];
  /** Clue cells removed. */
  removed: number;
  /** Clue cells moved. */
  moved: number;
  attempts: number;
}

/**
 * Remove clue cells around the defects of a solved grid while the score
 * improves and time remains. Theme letters, the row-0 / column-0 staircase
 * and the clue cells closing theme words never change. Returns null when
 * nothing was removed.
 */
export function cleanUp(
  dict: DictionaryIndex,
  solved: GridCell[][],
  placed: ThemePlacement[],
  options: CleanupOptions
): CleanupResult | null {
  const rows = solved.length;
  const cols = solved[0].length;
  const n = rows * cols;
  const theme = new Uint8Array(n);
  const fixed = new Uint8Array(n);
  for (const p of placed) {
    const [dx, dy] = p.direction === "horizontal" ? [1, 0] : [0, 1];
    for (let k = 0; k < p.word.length; k++) theme[(p.y + dy * k) * cols + p.x + dx * k] = 1;
    for (const [x, y] of [
      [p.x - dx, p.y - dy],
      [p.x + dx * p.word.length, p.y + dy * p.word.length],
    ])
      if (x >= 0 && y >= 0 && x < cols && y < rows) fixed[y * cols + x] = 1;
  }
  let coverage = 0;
  for (let i = 0; i < n; i++) coverage += theme[i];
  coverage /= n;
  const score = (g: GridCell[][]) => gridScore(gridQuality(g), coverage, options.scoreWeights);
  const filler = new Filler(dict);

  let g = clone(solved);
  let best = score(g);
  let removed = 0;
  let moved = 0;
  let attempts = 0;
  const failed = new Set<number>();
  for (;;) {
    let improved = false;
    for (const d of candidates(g, fixed)) {
      if (performance.now() > options.deadline || improved) break;
      if (failed.has(d)) continue;
      // Remove the clue cell, or move it 1–2 cells along a run it closed.
      for (const add of [-1, ...moves(g, d, theme, fixed)]) {
        if (performance.now() > options.deadline) break;
        attempts++;
        const next = tryChange(filler, g, d, add, theme, options);
        const s = next ? score(next) : -Infinity;
        if (next && s <= best) why("score");
        if (next && s > best) {
          g = next;
          best = s;
          if (add < 0) removed++;
          else moved++;
          improved = true;
          // The neighbourhood changed: earlier failures may succeed now.
          failed.clear();
          break;
        }
      }
      if (!improved) failed.add(d);
    }
    if (performance.now() > options.deadline) why("out-of-time");
    if (!improved || performance.now() > options.deadline) break;
  }
  if (removed + moved === 0) return null;
  const fill: Placement[] = [];
  buildRawSlots(g).forEach((slot, slotId) => {
    if (slot.cells.every(({ x, y }) => theme[y * cols + x])) return;
    fill.push({ slotId, word: slot.cells.map(({ x, y }) => g[y][x].text).join(""), direction: slot.direction, cells: slot.cells });
  });
  return { cells: g, fill, removed, moved, attempts };
}

/**
 * Clue cells worth removing, most defects first: the ones closing a
 * 2-letter word or boxing in an unchecked letter, and touching ones (off the
 * staircase). Never a fixed one.
 */
function candidates(g: GridCell[][], fixed: Uint8Array): number[] {
  const rows = g.length;
  const cols = g[0].length;
  const votes = new Map<number, number>();
  const isDef = (x: number, y: number) => x < 0 || y < 0 || x >= cols || y >= rows || g[y][x].definition;
  const vote = (x: number, y: number) => {
    if (x <= 0 || y <= 0 || x >= cols || y >= rows || !g[y][x].definition) return;
    const i = y * cols + x;
    if (!fixed[i]) votes.set(i, (votes.get(i) ?? 0) + 1);
  };
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (g[y][x].definition) {
        if (x === 0 || y === 0) continue;
        for (const [nx, ny] of [[x + 1, y], [x, y + 1]])
          if (nx < cols && ny < rows && g[ny][nx].definition) {
            vote(x, y);
            vote(nx, ny);
          }
        continue;
      }
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        // A 2-letter word starting here: either clue cell around it.
        if (isDef(x - dx, y - dy) && !isDef(x + dx, y + dy) && isDef(x + 2 * dx, y + 2 * dy)) {
          vote(x - dx, y - dy);
          vote(x + 2 * dx, y + 2 * dy);
        }
        // A 1-letter piece (row 0 / column 0 letters are unchecked by design).
        if (x > 0 && y > 0 && isDef(x - dx, y - dy) && isDef(x + dx, y + dy)) {
          vote(x - dx, y - dy);
          vote(x + dx, y + dy);
        }
      }
    }
  return [...votes].sort((a, b) => b[1] - a[1]).map(([i]) => i);
}

/**
 * Where clue cell `d` may move: letter cells 1–2 cells away in a line, off
 * the staircase, not theme letters, not touching another inner clue cell.
 */
function moves(g: GridCell[][], d: number, theme: Uint8Array, fixed: Uint8Array): number[] {
  const rows = g.length;
  const cols = g[0].length;
  const x = d % cols;
  const y = Math.floor(d / cols);
  const out: number[] = [];
  const innerDef = (cx: number, cy: number) => cx > 0 && cy > 0 && cx < cols && cy < rows && cy * cols + cx !== d && g[cy][cx].definition;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
    for (let k = 1; k <= 2; k++) {
      const cx = x + dx * k;
      const cy = y + dy * k;
      if (cx <= 0 || cy <= 0 || cx >= cols || cy >= rows || g[cy][cx].definition) break;
      const c = cy * cols + cx;
      if (theme[c] || fixed[c]) break;
      if (innerDef(cx - 1, cy) || innerDef(cx + 1, cy) || innerDef(cx, cy - 1) || innerDef(cx, cy + 1)) continue;
      out.push(c);
    }
  return out;
}

/**
 * Turn clue cell `d` into a letter (and cell `add` into a clue cell, unless
 * -1) and refill around it: the runs near the changed cells and the runs
 * crossing those lose their non-theme letters. Null when the shape breaks a
 * rule or the refill fails.
 */
export function tryChange(
  filler: Filler,
  g: GridCell[][],
  d: number,
  add: number,
  theme: Uint8Array,
  options: CleanupOptions
): GridCell[][] | null {
  const rows = g.length;
  const cols = g[0].length;
  const b = toBoard(g);
  b.def[d] = 0;
  if (add >= 0) b.def[add] = 1;
  const runs = runsOf(b);
  // Only the run through `d` grew (theme words may be longer than maxLen).
  if (runs.some((r) => r.cells.length > options.maxLen && r.cells.includes(d))) return why("long");
  if (wallClues(b).length > 0) return why("wall");
  if (!covered(b, runs) || !lettersConnected(b)) return why("covered");
  if (!cluesAssignable(b, runs)) return why("clues");
  const near = new Set<number>();
  for (const c of add >= 0 ? [d, add] : [d])
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const cx = (c % cols) + dx;
        const cy = Math.floor(c / cols) + dy;
        if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) near.add(cy * cols + cx);
      }
  const level1 = new Set(runs.filter((r) => r.cells.some((i) => near.has(i))).flatMap((r) => r.cells));
  const clear = new Set(level1);
  for (const r of runs) if (r.cells.length >= 2 && r.cells.some((i) => level1.has(i))) for (const i of r.cells) clear.add(i);
  const next = clone(g);
  next[Math.floor(d / cols)][d % cols].definition = false;
  if (add >= 0) {
    next[Math.floor(add / cols)][add % cols].definition = true;
    next[Math.floor(add / cols)][add % cols].text = "";
  }
  for (const i of clear) if (!theme[i]) next[Math.floor(i / cols)][i % cols].text = "";
  // Full slots are already words: only the cleared ones need a search.
  const open = buildRawSlots(next).filter((slot) => slot.cells.some(({ x, y }) => !next[y][x].text));
  const res = filler.fill(next, open, {
    maxCandidates: 40,
    maxNodes: options.fillNodes ?? 400,
    priority: options.priority,
    knowability: options.knowability,
    knowabilityWeight: options.knowabilityWeight,
    shouldStop: () => performance.now() > options.deadline,
  });
  if (res.status !== "solved") return why(`fill-${res.reason}`);
  for (const p of res.placements) p.cells.forEach(({ x, y }, k) => (next[y][x].text = p.word[k]));
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (!next[y][x].definition && !next[y][x].text) return null;
  return next;
}

export function toBoard(g: GridCell[][]): Board {
  const rows = g.length;
  const cols = g[0].length;
  const b: Board = { rows, cols, def: new Uint8Array(rows * cols), txt: new Array(rows * cols).fill(""), keep: new Uint8Array(rows * cols) };
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      b.def[y * cols + x] = g[y][x].definition ? 1 : 0;
      b.txt[y * cols + x] = g[y][x].text;
    }
  return b;
}

function clone(g: GridCell[][]): GridCell[][] {
  return g.map((r) => r.map((c) => ({ ...c })));
}
