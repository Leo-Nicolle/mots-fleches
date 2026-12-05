import { describe, it, expect } from "vitest";
import { Grid } from "grid";
import { DictionaryIndex } from "auto-fill";
import { analyzeHand, resetHand } from "../../src/worker/utils/hand";
import { blockedSlots, playableLetters } from "../../src/js/slots";

/** 3×3 with definitions in the corners: row 1 (horizontal) crosses column 1 (vertical) at (1,1). */
function crossGrid(): Grid {
  const grid = new Grid(3, 3);
  for (const [x, y] of [[0, 0], [2, 0], [0, 2], [2, 2]]) grid.cells[y][x].definition = true;
  return grid;
}

function run(dict: DictionaryIndex, grid: Grid, focus: { x: number; y: number } | null = null, dir: "horizontal" | "vertical" | null = null) {
  resetHand();
  return analyzeHand(dict, JSON.stringify(grid.serialize()), focus, dir)!;
}

describe("analyzeHand", () => {
  it("returns null until the dictionary is loaded", () => {
    expect(analyzeHand(null, JSON.stringify(crossGrid().serialize()), null, null)).toBeNull();
  });

  it("counts playable letters and ranks words for the focused slot", () => {
    const dict = new DictionaryIndex(["BAT", "COT", "CAT", "RAT"]);
    const a = run(dict, crossGrid(), { x: 0, y: 1 }, "horizontal");
    expect(a.blockedCells).toEqual([]);
    expect(a.slots.every((s) => !s.blocked && s.domainSize > 0)).toBe(true);
    // (1,1) is the middle letter of both words: A or O.
    expect(Object.keys(a.letters[1][1]!).sort()).toEqual(["A", "O"]);
    expect(a.letters[0][0]).toBeNull(); // definition
    expect(a.suggestions?.words.length).toBeGreaterThan(0);
  });

  it("reports a crossing clash without killing the crossing word", () => {
    // Row 1 must be BAT (middle A), column 1 must be COT (middle O).
    const dict = new DictionaryIndex(["BAT", "COT"]);
    const grid = crossGrid();
    grid.cells[1][0].text = "B";
    grid.cells[0][1].text = "C";
    const a = run(dict, grid);

    expect(a.blockedCells).toHaveLength(1);
    const [b] = a.blockedCells;
    expect(b.reason).toBe("clash");
    expect([b.x, b.y]).toEqual([1, 1]);
    expect(new Set([b.letters, b.otherLetters])).toEqual(new Set(["A", "O"]));

    // One slot is set aside; the other keeps its word instead of cascading to 0.
    expect(a.slots.filter((s) => s.blocked)).toHaveLength(1);
    expect(a.slots.find((s) => !s.blocked)!.domainSize).toBe(1);
    expect(playableLetters(a, { x: 1, y: 1 })).toBe(0);

    const blocked = blockedSlots(grid, a);
    expect(blocked).toHaveLength(1);
    expect(blocked[0].causes[0].reason).toBe("clash");
  });

  it("blames the letters of a slot that matches no word", () => {
    const dict = new DictionaryIndex(["CHAT", "CHAR"]);
    const grid = new Grid(1, 4);
    grid.cells[0][0].text = "W";
    grid.cells[0][1].text = "K";
    const a = run(dict, grid);
    expect(a.blockedCells.map((b) => [b.x, b.reason])).toEqual([[0, "pattern"], [1, "pattern"]]);
    expect(blockedSlots(grid, a)[0].slot.domainSize).toBe(0);
  });

  it("blames a slot longer than every dictionary word", () => {
    const dict = new DictionaryIndex(["CAT", "DOG"]);
    const a = run(dict, new Grid(1, 4));
    expect(a.blockedCells).toHaveLength(4);
    expect(a.blockedCells.every((b) => b.reason === "length")).toBe(true);
  });
});
