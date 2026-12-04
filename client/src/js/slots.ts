import { Grid } from "grid";
import type { Bounds, Cell, CellProba, Direction, Vec } from "grid";

/** Spreadsheet-like name of a cell: column letter + row number, e.g. "G0". */
export function cellName({ x, y }: Vec): string {
  let col = "";
  let n = x;
  do {
    col = String.fromCharCode(65 + (n % 26)) + col;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `${col}${y}`;
}

/** Index shown in "Colonne 3" / "Ligne 2". */
export function slotIndex(bounds: Bounds, dir: Direction): number {
  return dir === "vertical" ? bounds.start.x : bounds.start.y;
}

/** Text of a slot, with "·" for empty cells. */
export function slotPattern(bounds: Bounds): string {
  return bounds.cells.map((c) => (c.text ? c.text : "·")).join("");
}

/** Word crossing `cell` in the other direction, if it has 2+ letters. */
export function crossingBounds(grid: Grid, cell: Vec, dir: Direction): Bounds | null {
  const b = grid.getBounds(cell, Grid.perpendicular(dir));
  return b && b.length >= 2 ? b : null;
}

/** Letters that can still go in a cell, from the heatmap data (-1: unknown). */
export function playableLetters(cellProbas: CellProba[][], { x, y }: Vec): number {
  const p = cellProbas?.[y]?.[x];
  if (!p) return -1;
  return Object.values(p.inter).filter((v) => v > 0).length;
}

/** Empty cells of a slot where no letter fits any more. */
export function deadCells(cellProbas: CellProba[][], bounds: Bounds): Cell[] {
  if (!cellProbas.length) return [];
  return bounds.cells.filter((c) => !c.text && playableLetters(cellProbas, c) === 0);
}

/** All slots that contain a dead cell (one entry per slot). */
export function deadSlots(
  grid: Grid,
  cellProbas: CellProba[][]
): { bounds: Bounds; dir: Direction; dead: Cell[] }[] {
  if (!cellProbas.length) return [];
  const res: { bounds: Bounds; dir: Direction; dead: Cell[] }[] = [];
  for (const dir of ["horizontal", "vertical"] as Direction[]) {
    for (const bounds of grid.getWords(dir)) {
      if (bounds.length < 2) continue;
      const dead = deadCells(cellProbas, bounds);
      if (dead.length) res.push({ bounds, dir, dead });
    }
  }
  return res;
}
