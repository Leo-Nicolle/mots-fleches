import { describe, it, expect, beforeEach } from "vitest";
import { Grid } from "grid";
import type { ArrowDir } from "grid";
import {
  agreementRows,
  clueSlots,
  computeProgress,
  gridSlots,
  gridStages,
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

/**
 * A 1 × 5 grid: a definition cell holding `clue` at the left, its `right` arrow
 * feeding the word `LION` — the shape the check step reads a clue from.
 */
function clueGrid(clue: string, arrows: ArrowDir[] = ["right", "none", "down"]): Grid {
  const grid = new Grid(1, 5);
  grid.cells[0][0].definition = true;
  grid.cells[0][0].arrows = arrows;
  grid.cells[0][0].text = clue;
  ["L", "I", "O", "N"].forEach((letter, i) => (grid.cells[0][i + 1].text = letter));
  return grid;
}

describe("clueSlots", () => {
  it("lists a word with the clue written for it", () => {
    const [slot] = clueSlots(clueGrid("FÉLIN"));
    expect(slot.word).toBe("LION");
    expect(slot.clue).toBe("FÉLIN");
    expect(slot.bounds.length).toBe(4);
    expect([slot.cell.x, slot.cell.y]).toEqual([0, 0]);
    expect(slot.line).toBe(0);
    expect(slot.dir).toBe("horizontal");
  });

  it("reads the clue as drawn, not as the cell lays it out", () => {
    // `hyphenateWord` (definitionLayout) breaks an over-long word like this
    const [slot] = clueSlots(clueGrid("Critique-\nront"));
    expect(slot.clue).toBe("Critiqueront");
    // and a wrap at a space is one clue, not two lines
    expect(clueSlots(clueGrid("FÉLIN\nDOMESTIQUE"))[0].clue).toBe("FÉLIN DOMESTIQUE");
  });

  it("skips what has no clue or no single arrow", () => {
    expect(clueSlots(clueGrid(""))).toEqual([]);
    // a slot fed by two arrows is already reported as such: `LION` below is
    // reachable from the cell on its left *and* from the one above-right
    const twice = new Grid(2, 5);
    twice.cells[1][0].definition = true;
    twice.cells[1][0].arrows = ["right", "none", "down"];
    twice.cells[0][1].definition = true;
    twice.cells[0][1].arrows = ["downright", "none", "down"];
    ["L", "I", "O", "N"].forEach((letter, i) => (twice.cells[1][i + 1].text = letter));
    expect(gridSlots(twice).some(({ bounds }) => bounds.start.x === 1 && bounds.start.y === 1)).toBe(true);
    expect(clueSlots(twice)).toEqual([]);
    // an incomplete word has no answer to compare the clue with
    const incomplete = clueGrid("FÉLIN");
    incomplete.cells[0][3].text = "";
    expect(clueSlots(incomplete)).toEqual([]);
  });

  it("names the paragraph a two-clue cell keeps the clue in", () => {
    const twice = new Grid(2, 5);
    twice.cells[1][0].definition = true;
    twice.cells[1][0].arrows = ["right", "down"];
    twice.cells[1][0].text = "HAUT\n\nBAS";
    twice.cells[0][0].definition = true;
    twice.cells[0][0].arrows = ["down", "none", "none"];
    ["L", "I", "O", "N"].forEach((letter, i) => (twice.cells[1][i + 1].text = letter));
    ["X", "X", "X", "X"].forEach((letter, i) => (twice.cells[0][i + 1].text = letter));
    const slots = clueSlots(twice);
    // the horizontal slot's arrow is first in the cell, so its clue is the top one
    expect(slots.find((s) => s.word === "LION")?.line).toBe(0);
  });

  it("keys each slot by its position, so an answer can be matched back", () => {
    const slots = clueSlots(clueGrid("FÉLIN"));
    expect(slots.map((s) => s.id)).toEqual([0]);
  });
});

describe("agreementRows", () => {
  const slot = () => clueSlots(clueGrid("FÉLIN"))[0];
  const issue = {
    id: 0,
    word: "LION",
    clue: "FÉLIN",
    head: "FÉLIN",
    headLabel: "singulier",
    wordLabel: "pluriel",
    expected: "FÉLINS",
  };

  it("attaches an issue to the slot it was asked about", () => {
    const [row] = agreementRows([slot()], [issue]);
    expect(row.expected).toBe("FÉLINS");
    expect([row.cell.x, row.cell.y]).toEqual([0, 0]);
    expect(row.line).toBe(0);
    expect(row.bounds.length).toBe(4);
  });

  it("drops an answer for text the grid no longer holds", () => {
    expect(agreementRows([slot()], [{ ...issue, word: "CHATS" }])).toEqual([]);
    expect(agreementRows([slot()], [{ ...issue, clue: "FÉLINE" }])).toEqual([]);
    expect(agreementRows([slot()], [{ ...issue, id: 3 }])).toEqual([]);
  });
});

describe("gridStages", () => {
  const stages = (grid: Grid, words: string[] = []) =>
    [...gridStages(computeProgress(grid), grid.check(new Map(words.map((w, i) => [w, i]))))];

  it("finds nothing done in an empty grid", () => {
    expect(stages(smallGrid())).toEqual([]);
  });

  it("tells filled from valid, whatever the arrows", () => {
    const grid = smallGrid();
    grid.cells.flat().forEach((c) => !c.definition && (c.text = "A"));
    expect(stages(grid)).toEqual(["filled"]);
    expect(stages(grid, ["AA", "AAA"])).toEqual(["filled", "valid"]);
  });

  it("sees arrows, then clues, before the letters are in", () => {
    // D . .  : a single word, fed by the definition cell
    const grid = new Grid(1, 3);
    grid.cells[0][0].definition = true;
    grid.cells[0][0].arrows = ["right", "none", "none"];
    expect(stages(grid)).toEqual(["arrows"]);
    grid.cells[0][0].text = "Clue";
    expect(stages(grid)).toEqual(["arrows", "definitions"]);
    grid.cells[0][1].text = grid.cells[0][2].text = "A";
    expect(stages(grid, ["AA"])).toEqual(["filled", "valid", "arrows", "definitions", "completed"]);
  });
});
