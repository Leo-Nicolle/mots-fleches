import { describe, it, expect, beforeEach } from "vitest";
import { Grid } from "grid";
import {
  computeProgress,
  gridStatus,
  rememberBlocked,
  resumeStep,
} from "../../src/js/gridProgress";

/**
 * 3 × 3 grid, definition cell at (0,0):
 *   D A B
 *   C . .
 *   E . .
 * Slots ≥ 2 letters: row 0 (x1..2), row 1, row 2, col 0 (y1..2), col 1, col 2.
 */
function smallGrid(): Grid {
  const grid = new Grid(3, 3);
  grid.cells[0][0].definition = true;
  return grid;
}

describe("computeProgress", () => {
  beforeEach(() => localStorage.clear());

  it("counts letters, slots and missing arrows on an empty grid", () => {
    const p = computeProgress(smallGrid());
    expect(p.totalLetters).toBe(8);
    expect(p.letters).toBe(0);
    expect(p.totalSlots).toBe(6);
    expect(p.arrows).toBe(0);
    expect(p.clueSlots).toBe(0);
    expect(p.missingArrows).toBe(6);
    expect(resumeStep(p)).toBe("fill");
  });

  it("counts arrows and the definitions written for them", () => {
    const grid = smallGrid();
    grid.cells.flat().forEach((c) => !c.definition && (c.text = "A"));
    grid.cells[0][0].arrows = ["right", "none", "down"];
    grid.cells[0][0].text = "Clue\n\nOther";
    const p = computeProgress(grid);
    expect(p.letters).toBe(8);
    // row 0 fed by "right", col 0 fed by "down"
    expect(p.arrows).toBe(2);
    expect(p.clueSlots).toBe(2);
    expect(p.definitions).toBe(2);
    expect(resumeStep(p)).toBe("arrows");
    expect(gridStatus(grid, p)).toBe("in-progress");
  });

  it("reads the second clue of a split definition from the second paragraph", () => {
    const grid = smallGrid();
    grid.cells[0][0].arrows = ["right", "none", "down"];
    grid.cells[0][0].text = "First\n\n";
    expect(computeProgress(grid).definitions).toBe(1);
    grid.cells[0][0].text = "First\n\nSecond";
    expect(computeProgress(grid).definitions).toBe(2);
  });

  it("reads a lone bottom clue from the only paragraph", () => {
    const grid = smallGrid();
    grid.cells[0][0].arrows = ["none", "none", "down"];
    grid.cells[0][0].text = "Only";
    expect(computeProgress(grid).definitions).toBe(1);
  });

  it("reports blocked grids remembered by the editor", () => {
    const grid = smallGrid();
    rememberBlocked(grid.id, true);
    expect(gridStatus(grid)).toBe("blocked");
    rememberBlocked(grid.id, false);
    expect(gridStatus(grid)).toBe("in-progress");
  });
});
