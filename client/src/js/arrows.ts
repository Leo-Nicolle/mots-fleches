import { Grid, arrowPositions } from "grid";
import type { ArrowDir, Bounds, Cell, Direction, Vec } from "grid";
import { gridSlots, slotFeeds } from "./gridProgress";

/** Where an arrow leaving a definition cell starts its word, and in which direction. */
export const ARROW_TARGET: Record<Exclude<ArrowDir, "none">, { dx: number; dy: number; dir: Direction }> = {
  right: { dx: 1, dy: 0, dir: "horizontal" },
  rightdown: { dx: 1, dy: 0, dir: "vertical" },
  down: { dx: 0, dy: 1, dir: "vertical" },
  downright: { dx: 0, dy: 1, dir: "horizontal" },
};

export type Exit = {
  /** index in `cell.arrows` */
  index: number;
  side: "right" | "bottom";
  straight: Exclude<ArrowDir, "none">;
  bent: Exclude<ArrowDir, "none">;
};

/** Exits of a definition cell: one or two on the right (split cell), one at the bottom. */
export function exitsOf(cell: Cell): Exit[] {
  const rights = arrowPositions(cell).filter((p) => p.x === 1 && p.y > 0);
  const exits: Exit[] = rights.map((_, i) => ({ index: i, side: "right", straight: "right", bent: "rightdown" }));
  exits.push({ index: 2, side: "bottom", straight: "down", bent: "downright" });
  return exits;
}

/** Word fed by an arrow, or null when the arrow points nowhere useful. */
export function fedSlot(grid: Grid, from: Vec, arrow: ArrowDir): { bounds: Bounds; dir: Direction } | null {
  if (arrow === "none") return null;
  const { dx, dy, dir } = ARROW_TARGET[arrow];
  const start = { x: from.x + dx, y: from.y + dy };
  if (!grid.isValid(start) || grid.isDefinition(start)) return null;
  const bounds = grid.getBounds(start, dir);
  if (!bounds || bounds.length < 2) return null;
  // The arrow must point at the first letter of the word.
  if (bounds.start.x !== start.x || bounds.start.y !== start.y) return null;
  return { bounds, dir };
}

/** Words fed by no arrow. */
export function slotsWithoutArrow(grid: Grid) {
  return gridSlots(grid).filter(({ bounds, dir }) => slotFeeds(grid, bounds, dir).length === 0);
}

/**
 * For each word without arrow, the arrow to add when exactly one free exit
 * of a neighbouring definition cell can feed it.
 */
export function proposeArrows(grid: Grid): { cell: Vec; index: number; arrow: ArrowDir }[] {
  const proposals: { cell: Vec; index: number; arrow: ArrowDir }[] = [];
  const taken = new Set<string>();
  for (const { bounds, dir } of slotsWithoutArrow(grid)) {
    const s = bounds.start;
    const options: { cell: Vec; arrow: ArrowDir; side: "right" | "bottom" }[] =
      dir === "horizontal"
        ? [
          { cell: { x: s.x - 1, y: s.y }, arrow: "right", side: "right" },
          { cell: { x: s.x, y: s.y - 1 }, arrow: "downright", side: "bottom" },
        ]
        : [
          { cell: { x: s.x, y: s.y - 1 }, arrow: "down", side: "bottom" },
          { cell: { x: s.x - 1, y: s.y }, arrow: "rightdown", side: "right" },
        ];
    const free = options
      .filter((o) => grid.isValid(o.cell) && grid.isDefinition(o.cell))
      .flatMap((o) => {
        const cell = grid.cells[o.cell.y][o.cell.x];
        return exitsOf(cell)
          .filter((e) => e.side === o.side)
          .filter((e) => (cell.arrows?.[e.index] ?? "none") === "none" && !taken.has(`${o.cell.x}-${o.cell.y}-${e.index}`))
          .slice(0, 1)
          .map((e) => ({ cell: o.cell, index: e.index, arrow: o.arrow }));
      });
    if (free.length !== 1) continue;
    taken.add(`${free[0].cell.x}-${free[0].cell.y}-${free[0].index}`);
    proposals.push(free[0]);
  }
  return proposals;
}

export function applyArrows(grid: Grid, proposals: { cell: Vec; index: number; arrow: ArrowDir }[]) {
  for (const p of proposals) {
    const cell = grid.cells[p.cell.y][p.cell.x];
    if (!cell.arrows || cell.arrows.length < 3) {
      cell.arrows = [...(cell.arrows || []), "none", "none", "none"].slice(0, 3) as ArrowDir[];
    }
    Grid.setArrow(cell, p.index, p.arrow);
  }
}
