import type { Edit, GridCell, Placement, UnblockSolution } from "auto-fill";

/**
 * Grid edits and fills, expressed as a flat list of grid-API operations.
 *
 * The editor applies unblocking proposals to its grid, and getting the
 * order or the mapping wrong is invisible in a diff but visible as a broken
 * grid on screen, so the translation is a pure function here (unit-tested
 * against a real `Grid`) instead of living in the component.
 *
 * Two rules the tests pin:
 * - **edits come first**: `set-definition` flips change the slot geometry, and
 *   a solution's `placements` are expressed on the *edited* grid (plain
 *   coordinates, slot ids recomputed) — so they may only be written after every
 *   flip is applied.
 * - **one letter per cell**: `placement.cells[i]` ↔ `placement.word[i]`.
 */

/** One write to the grid, in the only two shapes the `grid` API offers. */
export type GridOperation =
  | { type: "definition"; x: number; y: number; value: boolean }
  | { type: "text"; x: number; y: number; value: string };

/** The subset of `Grid` these operations need (also what the tests fake). */
export interface GridWriter {
  setText(cell: { x: number; y: number }, value: string): void;
  setDefinition(cell: { x: number; y: number }, value: boolean): void;
}

/** What applying a solution's edits does to the grid. */
export function editsToOperations(edits: readonly Edit[]): GridOperation[] {
  const operations: GridOperation[] = [];
  for (const edit of edits) {
    switch (edit.type) {
      case "clear-slot":
        // Empty the word's letters; the squares stay white.
        for (const { x, y } of edit.cells) {
          operations.push({ type: "text", x, y, value: "" });
        }
        break;
      case "set-definition":
        operations.push({ type: "definition", x: edit.cell.x, y: edit.cell.y, value: true });
        break;
      case "clear-definition":
        operations.push({ type: "definition", x: edit.cell.x, y: edit.cell.y, value: false });
        break;
      case "move-definition":
        // Free the square first, then make the other one black: the reverse
        // order would briefly delete the letter the flip is meant to keep.
        operations.push({ type: "definition", x: edit.from.x, y: edit.from.y, value: false });
        operations.push({ type: "definition", x: edit.to.x, y: edit.to.y, value: true });
        break;
    }
  }
  return operations;
}

/** What writing a fill does to the grid. */
export function placementsToOperations(
  placements: readonly Placement[]
): GridOperation[] {
  const operations: GridOperation[] = [];
  for (const placement of placements) {
    const length = Math.min(placement.cells.length, placement.word.length);
    for (let i = 0; i < length; i++) {
      const { x, y } = placement.cells[i];
      operations.push({ type: "text", x, y, value: placement.word[i] });
    }
  }
  return operations;
}

/**
 * What applying an unblocking proposal does: **only its edits**.
 *
 * The verified fill (`solution.placements`) is evidence that the edited grid
 * can be finished, not something to write: the user keeps filling by hand.
 */
export function unblockOperations(solution: UnblockSolution): GridOperation[] {
  return editsToOperations(solution.edits);
}

/** A full solution: the edits, then the verified fill they unlock. */
export function solutionOperations(solution: UnblockSolution): GridOperation[] {
  return [
    ...editsToOperations(solution.edits),
    ...placementsToOperations(solution.placements),
  ];
}

/** Apply operations in order through the grid API. */
export function applyOperations(
  grid: GridWriter,
  operations: readonly GridOperation[]
): void {
  for (const operation of operations) {
    if (operation.type === "definition") {
      grid.setDefinition({ x: operation.x, y: operation.y }, operation.value);
    } else {
      grid.setText({ x: operation.x, y: operation.y }, operation.value);
    }
  }
}

/** The cells of a grid-like object, in the `cells[y][x]` shape `auto-fill` takes. */
export interface GridLikeCells {
  cells: { definition: boolean; text: string }[][];
}

/**
 * Snapshot a grid's definition/letter layout for a pure measurement such as
 * `shapeOf` — no solver, no dictionary, no mutation.
 */
export function shapeCellsOf(grid: GridLikeCells): GridCell[][] {
  return grid.cells.map((row, y) =>
    row.map((cell, x) => ({ x, y, definition: cell.definition, text: cell.text }))
  );
}
