import type { Direction, GridCell } from "./ac3-solver";
import type { RawSlot } from "./filler";

/**
 * A maximal straight run of Letter cells (the thing a word fills), bounded by
 * the grid edge or Definition cells. Unlike a `RawSlot`, a `Run` also carries
 * its length and its `pattern` (uppercase letters for filled cells, `*` for
 * empty), which is what the constructor uses to pick candidate words.
 */
export interface Run {
  direction: Direction;
  cells: { x: number; y: number }[];
  length: number;
  /** Uppercase letters for filled cells, '*' for empty (same as WordSlot.pattern). */
  pattern: string;
}

/**
 * Derive every maximal run of Letter cells from the grid, **including runs of
 * length 1**.
 *
 * The order is deterministic and identical to `tests/helpers/grids.ts::buildSlots`
 * (and to the client's `buildRawSlots`): all horizontal runs top-to-bottom, then
 * all vertical runs left-to-right. Length-1 runs are kept here on purpose — the
 * constructor must detect the one-letter runs that `buildRawSlots` deliberately
 * filters out (see the contract's "Length-1 detection").
 */
export function buildRuns(cells: GridCell[][]): Run[] {
  const rows = cells.length;
  const cols = rows > 0 ? cells[0].length : 0;
  const runs: Run[] = [];

  for (let y = 0; y < rows; y++) {
    let run: { x: number; y: number }[] = [];
    for (let x = 0; x <= cols; x++) {
      if (x === cols || cells[y][x].definition) {
        if (run.length > 0) runs.push(makeRun("horizontal", run, cells));
        run = [];
      } else {
        run.push({ x, y });
      }
    }
  }

  for (let x = 0; x < cols; x++) {
    let run: { x: number; y: number }[] = [];
    for (let y = 0; y <= rows; y++) {
      if (y === rows || cells[y][x].definition) {
        if (run.length > 0) runs.push(makeRun("vertical", run, cells));
        run = [];
      } else {
        run.push({ x, y });
      }
    }
  }

  return runs;
}

/** Build the `{ direction, cells }` slots `AC3Solver`/`Filler` expect (length ≥ 2). */
export function buildRawSlots(cells: GridCell[][]): RawSlot[] {
  return buildRuns(cells)
    .filter((r) => r.length > 1)
    .map((r) => ({ direction: r.direction, cells: r.cells }));
}

function makeRun(
  direction: Direction,
  run: { x: number; y: number }[],
  cells: GridCell[][]
): Run {
  const pattern = run
    .map(({ x, y }) => {
      const text = cells[y][x].text;
      return text.length > 0 ? text.toUpperCase() : "*";
    })
    .join("");
  return { direction, cells: run, length: run.length, pattern };
}
