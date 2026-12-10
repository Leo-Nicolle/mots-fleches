import type { Grid } from "grid";
import type { HandAnalysis } from "../worker/utils/hand";
import { gridSignature } from "./slots";

/**
 * Empty squares where the solver leaves a single possible letter, keyed `x,y`.
 *
 * `analysis.letters[y][x]` counts, after AC-3, the words of the crossing slots
 * still using each letter at that square: when only one letter is left, every
 * completion of the grid writes it there. Nothing is returned for a blocked
 * grid (its domains no longer describe a completion) or for an analysis made
 * on other letters than the grid's current ones.
 */
export function forcedLetters(grid: Grid, analysis: HandAnalysis | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!analysis || analysis.blockedCells.length) return out;
  if (analysis.signature !== gridSignature(grid)) return out;
  grid.cells.forEach((row, y) =>
    row.forEach((cell, x) => {
      if (cell.definition || cell.text) return;
      const letters = analysis.letters[y]?.[x];
      if (!letters) return;
      const alive = Object.entries(letters).filter(([, n]) => n > 0);
      if (alive.length === 1) out.set(`${x},${y}`, alive[0][0].toUpperCase());
    })
  );
  return out;
}
