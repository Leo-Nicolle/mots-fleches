import { describe, expect, it } from "vitest";
import { Grid } from "grid";
import type { Placement } from "auto-fill";
import { wordOfFill } from "../../src/js/slots";

/** One row, two 3-letter slots around a clue cell. */
function twoSlots(): Grid {
  const grid = new Grid(1, 7);
  grid.cells[0][3].definition = true;
  return grid;
}
const place = (word: string, x: number): Placement => ({
  slotId: 0,
  word,
  direction: "horizontal",
  cells: [0, 1, 2].map((k) => ({ x: x + k, y: 0 })),
});
const fill = [place("CAT", 0), place("DOG", 4)];

describe("wordOfFill", () => {
  it("names the word the known fill puts in a slot", () => {
    expect(wordOfFill(twoSlots(), fill, { x: 4, y: 0 }, "horizontal")).toBe("DOG");
  });

  it("still holds once one of its words is written", () => {
    const grid = twoSlots();
    grid.setWord("CAT", { x: 0, y: 0 }, "horizontal");
    expect(wordOfFill(grid, fill, { x: 4, y: 0 }, "horizontal")).toBe("DOG");
  });

  it("is dropped when another word was written, anywhere", () => {
    const grid = twoSlots();
    grid.setWord("COT", { x: 0, y: 0 }, "horizontal");
    expect(wordOfFill(grid, fill, { x: 4, y: 0 }, "horizontal")).toBeNull();
  });

  it("is dropped when a clue cell moved", () => {
    const grid = twoSlots();
    grid.cells[0][3].definition = false;
    expect(wordOfFill(grid, fill, { x: 4, y: 0 }, "horizontal")).toBeNull();
  });

  it("holds when the fill leaves out a slot its crossings write", () => {
    const grid = new Grid(2, 2);
    const down = (word: string, x: number): Placement => ({
      slotId: x,
      word,
      direction: "vertical",
      cells: [0, 1].map((y) => ({ x, y })),
    });
    expect(wordOfFill(grid, [down("AC", 0), down("BD", 1)], { x: 0, y: 1 }, "horizontal")).toBe("CD");
  });
});
