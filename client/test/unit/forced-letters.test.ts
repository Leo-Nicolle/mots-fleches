import { describe, it, expect } from "vitest";
import { Grid } from "grid";
import { forcedLetters } from "../../src/js/forcedLetters";
import { gridSignature } from "../../src/js/slots";
import type { HandAnalysis } from "../../src/worker/utils/hand";

function analysisOf(grid: Grid, letters: HandAnalysis["letters"], blocked = false): HandAnalysis {
  return {
    signature: gridSignature(grid),
    letters,
    slots: [],
    blockedCells: blocked ? [{} as HandAnalysis["blockedCells"][number]] : [],
    suggestions: null,
  };
}

describe("forcedLetters", () => {
  const grid = new Grid(2, 2);
  grid.cells.forEach((row) => row.forEach((c) => { c.definition = false; c.text = ""; }));
  grid.cells[0][1].text = "B";
  const letters = [
    [{ A: 3, E: 0 }, { B: 5 }],
    [{ C: 1, D: 2 }, null],
  ];

  it("returns the only letter left in an empty square", () => {
    expect([...forcedLetters(grid, analysisOf(grid, letters))]).toEqual([["0,0", "A"]]);
  });

  it("ignores squares already written", () => {
    expect(forcedLetters(grid, analysisOf(grid, letters)).has("1,0")).toBe(false);
  });

  it("shows nothing for a blocked grid or a stale analysis", () => {
    expect(forcedLetters(grid, analysisOf(grid, letters, true)).size).toBe(0);
    const stale = { ...analysisOf(grid, letters), signature: "other" };
    expect(forcedLetters(grid, stale).size).toBe(0);
    expect(forcedLetters(grid, null).size).toBe(0);
  });
});
