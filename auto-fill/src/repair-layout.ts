/**
 * Repair the layout of a grid that cannot be filled: add as few Definition
 * cells as possible, then take others away so the grid stays as dense.
 *
 * `exploreUnblocks` tries one edit and refuses any that reveals another block,
 * so it finds nothing on a grid with several independent blocks. Here cuts are
 * chained until the grid really fills:
 *
 * 1. **Cut** — `firstDeadRun` names the first word that cannot exist; the best
 *    legal cut in it is applied, and again until no word is dead.
 * 2. **Prove** — the layout is filled for real. When the fill fails, the cut
 *    goes into the slot that died most often during the search.
 * 3. **Densify** — with the fill in hand, take clue cells away one by one with
 *    a local refill (`tryChange`), until as many left as were added.
 *
 * The cuts are greedy with a random tie-break, so 1–3 restart until the time
 * is up and the best grid wins ({@link rankRepairs}).
 *
 * Letters already in the grid are never changed.
 */
import type { GridCell } from "./ac3-solver";
import type { DictionaryIndex } from "./dictionary-index";
import { Filler } from "./filler";
import type { Placement } from "./filler";
import { toBoard, tryChange } from "./grid-cleanup";
import type { Knowability } from "./knowability";
import { solutionQuality } from "./scoring";
import { buildRawSlots } from "./slots";
import { bestCut, boardToCells, firstDeadRun, PatternCounter, planCut, runsOf } from "./theme-pack";
import type { Board } from "./theme-pack";
import { rankUnblockSolutions, shapeOf } from "./unblock";
import type { Edit, UnblockSolution } from "./unblock";

export interface RepairOptions {
  /** Wall-clock budget for the whole repair. Default 10 000 ms. */
  timeBudgetMs?: number;
  /** Most clue cells added before densifying. Default 12. */
  maxCuts?: number;
  /** Random source of the tie-breaks; seed it for repeatable results. */
  rng?: () => number;
  priority?: Map<string, number>;
  knowability?: Knowability;
  knowabilityWeight?: number;
}

interface Point {
  x: number;
  y: number;
}

/** A fill stuck in a hard corner rarely recovers: cut there instead. */
const FILL_NODES = 1500;
const FILL_MS = 600;
/** Word length the cuts aim for at most (longer words fill badly). */
const CUT_MAX_LEN = 9;
/** Time given to one removal: nearly all that work take < 50 ms. */
const CHANGE_MS = 150;
/** Share of cuts that consider the crossing words straight away. */
const CROSSING_FIRST = 0.4;

/**
 * The repaired grid as one solution: the edits, and a complete fill of the
 * edited grid as evidence. No edit at all when the grid fills as it is. Null
 * when nothing was found within the budget, which proves nothing.
 */
export function repairLayout(dict: DictionaryIndex, original: GridCell[][], options: RepairOptions = {}): UnblockSolution | null {
  const budget = options.timeBudgetMs ?? 10_000;
  const deadline = performance.now() + budget;
  // A fill found at the very end still needs time to be densified.
  const searchUntil = deadline - budget / 4;
  const rng = options.rng ?? Math.random;
  const pc = new PatternCounter(dict);
  const cols = original[0]?.length ?? 0;

  let best: UnblockSolution | null = null;
  let limit = options.maxCuts ?? 12;
  while (performance.now() < searchUntil) {
    const board = toBoard(original);
    // The staircase of row 0 / column 0 stays as it is.
    for (let i = 0; i < board.def.length; i++) if (i < cols || i % cols === 0) board.keep[i] = 1;
    for (let cuts = 0; cuts <= limit && performance.now() < searchUntil; cuts++) {
      const dead = firstDeadRun(dict, board);
      let stuck = dead ? [dead.cells] : [];
      if (!dead) {
        const res = proveFill(dict, boardToCells(board), options, searchUntil);
        if (res.filled) {
          // Nothing to repair: the fill is the answer.
          if (cuts === 0) return toSolution(original, res.filled, options);
          // More cuts than this rarely densify to a better grid.
          limit = Math.min(limit, cuts);
          const found = toSolution(original, densify(dict, original, res.filled, options, deadline), options);
          best = rankRepairs(best ? [best, found] : [found])[0];
          break;
        }
        stuck = res.hardest;
      }
      if (cuts === limit || !cutNear(board, pc, stuck, rng)) break;
    }
  }
  return best;
}

/**
 * Best repair first. `rankUnblockSolutions` puts the fewest one-letter words
 * before anything else, which would prefer many clue cells to a single
 * unchecked letter; here both count the same, its order settles the ties.
 */
export function rankRepairs(solutions: UnblockSolution[]): UnblockSolution[] {
  const cost = ({ shape }: UnblockSolution) => shape.definitions + shape.oneLetterWords;
  return rankUnblockSolutions(solutions).sort((a, b) => cost(a) - cost(b));
}

/**
 * Cut the first of the `stuck` words that can be, or a word crossing it. The
 * crossing words come first now and then: the word that dies is not always the
 * one to blame, and restarts must not all take the same path.
 */
function cutNear(board: Board, pc: PatternCounter, stuck: number[][], rng: () => number): boolean {
  const runs = runsOf(board);
  for (const word of stuck) {
    const own = new Set(word);
    const around = runs.filter((r) => r.cells.some((i) => own.has(i))).flatMap((r) => r.cells);
    const tries = rng() < CROSSING_FIRST ? [around] : [word, around];
    if (tries.some((cells) => cutOne(board, pc, cells, rng))) return true;
  }
  return false;
}

/** Put one clue cell among `cells`; one it leaves without a word moves there. */
function cutOne(board: Board, pc: PatternCounter, cells: number[], rng: () => number): boolean {
  const cut = bestCut(board, pc, cells, rng, CUT_MAX_LEN);
  if (cut < 0) return false;
  const removes = planCut(board, pc, cut, CUT_MAX_LEN) ?? [];
  board.def[cut] = 1;
  for (const i of removes) {
    board.def[i] = 0;
    board.keep[i] = 1;
  }
  return true;
}

/** Fill a layout; on failure, name the slots that died, most often first. */
function proveFill(
  dict: DictionaryIndex,
  cells: GridCell[][],
  options: RepairOptions,
  deadline: number
): { filled: GridCell[][] | null; hardest: number[][] } {
  const slots = buildRawSlots(cells);
  const cols = cells[0].length;
  const deaths = new Map<number, number>();
  const stopAt = Math.min(deadline, performance.now() + FILL_MS);
  const res = new Filler(dict).fill(cells, slots, {
    maxCandidates: 40,
    maxNodes: FILL_NODES,
    priority: options.priority,
    knowability: options.knowability,
    knowabilityWeight: options.knowabilityWeight,
    shouldStop: () => performance.now() > stopAt,
    onBacktrack: (dead) => {
      for (const id of dead) deaths.set(id, (deaths.get(id) ?? 0) + 1);
    },
  });
  if (res.status === "solved") {
    const filled = cells.map((r) => r.map((c) => ({ ...c })));
    for (const p of res.placements) p.cells.forEach(({ x, y }, k) => (filled[y][x].text = p.word[k]));
    return { filled, hardest: [] };
  }
  const ranked = deaths.size ? [...deaths].sort((a, b) => b[1] - a[1]).map(([id]) => id) : res.deadSlots;
  return { filled: null, hardest: ranked.map((id) => slots[id].cells.map(({ x, y }) => y * cols + x)) };
}

/**
 * Take clue cells away from a filled grid until none is left over from the
 * repair, best resulting grid first. The added cells may go too: a later cut
 * can make an earlier one useless.
 */
function densify(
  dict: DictionaryIndex,
  original: GridCell[][],
  filled: GridCell[][],
  options: RepairOptions,
  deadline: number
): GridCell[][] {
  const cols = original[0].length;
  const typed = Uint8Array.from(original.flat(), (c) => (c.text ? 1 : 0));
  const target = countClues(original);
  const filler = new Filler(dict);
  const change = (grid: GridCell[][], from: number, to: number) =>
    tryChange(filler, grid, from, to, typed, {
      ...options,
      maxLen: Infinity,
      deadline: Math.min(deadline, performance.now() + CHANGE_MS),
    });
  const clues = (grid: GridCell[][]) =>
    grid
      .flat()
      .filter((c) => c.definition && c.x > 0 && c.y > 0)
      .map(({ x, y }) => y * cols + x);

  let grid = filled;
  while (countClues(grid) > target && performance.now() < deadline) {
    const ranked = clues(grid)
      .map((cell) => ({ cell, score: removalScore(grid, cell) }))
      .sort((a, b) => b.score - a.score);
    let next: GridCell[][] | null = null;
    for (const { cell } of ranked) {
      if ((next = change(grid, cell, -1)) || performance.now() > deadline) break;
    }
    if (!next) break;
    grid = next;
  }
  return grid;
}

/** How good the grid's words get without this clue cell: longer, all crossed. */
function removalScore(grid: GridCell[][], cell: number): number {
  const cols = grid[0].length;
  const x = cell % cols;
  const y = Math.floor(cell / cols);
  const open = grid.map((r) => r.slice());
  open[y][x] = { x, y, definition: false, text: "" };
  const { oneLetterWords, shortWords } = shapeOf(open);
  return -2 * oneLetterWords - shortWords;
}

function toSolution(original: GridCell[][], filled: GridCell[][], options: RepairOptions): UnblockSolution {
  const added: Point[] = [];
  const removed: Point[] = [];
  for (const { x, y, definition } of filled.flat()) {
    if (definition === original[y][x].definition) continue;
    (definition ? added : removed).push({ x, y });
  }
  const edits: Edit[] = [];
  for (const to of added) {
    // A clue cell that left a line for a square nearby reads as a move.
    const i = removed.findIndex((r) => (r.x === to.x || r.y === to.y) && Math.abs(r.x - to.x) + Math.abs(r.y - to.y) <= 3);
    if (i < 0) edits.push({ type: "set-definition", cell: to });
    else edits.push({ type: "move-definition", from: removed.splice(i, 1)[0], to });
  }
  for (const cell of removed) edits.push({ type: "clear-definition", cell });
  const placements: Placement[] = [];
  buildRawSlots(filled).forEach(({ cells, direction }, slotId) => {
    if (cells.every(({ x, y }) => original[y][x].text)) return;
    placements.push({ slotId, direction, cells, word: cells.map(({ x, y }) => filled[y][x].text).join("") });
  });
  return {
    edits,
    placements,
    quality: solutionQuality(placements, [], options.priority, options.knowability),
    removedBlocks: [],
    shape: shapeOf(filled),
    proof: "solved",
    provenance: "search",
  };
}

function countClues(cells: GridCell[][]): number {
  return cells.flat().filter((c) => c.definition).length;
}
