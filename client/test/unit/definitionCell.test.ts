import { describe, it, expect } from "vitest";
import { Grid, defaultStyles, cellWidth, cellAndBorderWidth } from "grid";
import type { ArrowDir, Cell } from "grid";
import {
  definitionArrows,
  definitionLines,
  definitionSplit,
  definitionTextSize,
} from "../../src/components/svg-renderer/utils";
import { appendToParagraph, displayParagraph, getParagraph, setParagraph } from "../../src/js/definitionText";

const style = defaultStyles;
const cw = cellWidth(style);

function defCell(text: string, arrows: ArrowDir[] = [], x = 0, y = 0): Cell {
  return { ...Grid.newCell(x, y), definition: true, text, arrows };
}

describe("definitionLines", () => {
  it("centres one line horizontally and spaces lines evenly in the cell", () => {
    const [line] = definitionLines(defCell("fleuve"), style);
    expect(line.text).toBe("fleuve");
    expect(line.x).toBe(cw / 2);
    // one line of cw/4: free space is split above and below it
    expect(line.y).toBeCloseTo((cw - cw / 4) / 2);
    expect(line.class).toBe("definition");
    expect(line["dominant-baseline"]).toBe("hanging");
  });

  it("keeps the lines in order and moves the bottom clue below the split border", () => {
    const lines = definitionLines(defCell("capitale\nde france\n\nfleuve"), style);
    expect(lines.map((l) => l.text)).toEqual(["capitale", "de france", "fleuve"]);
    const ys = lines.map((l) => l.y);
    expect(ys[0]).toBeLessThan(ys[1]);
    expect(ys[1]).toBeLessThan(ys[2]);
    // every line starts inside the cell
    ys.forEach((y) => expect(y).toBeGreaterThanOrEqual(0));
    ys.forEach((y) => expect(y).toBeLessThan(cw));
  });

  it("offsets every position by the origin, as the grid renderer does", () => {
    const cell = defCell("a\nb", [], 3, 2);
    const origin = { x: cellAndBorderWidth(style) * 3, y: cellAndBorderWidth(style) * 2 };
    const local = definitionLines(cell, style);
    const placed = definitionLines(cell, style, origin);
    placed.forEach((l, i) => {
      expect(l.x).toBeCloseTo(local[i].x + origin.x);
      expect(l.y).toBeCloseTo(local[i].y + origin.y);
    });
  });
});

describe("definitionArrows / definitionSplit", () => {
  it("draws the right exit at mid-height of a single-clue cell and skips 'none'", () => {
    const arrows = definitionArrows(defCell("x", ["right", "rightdown", "none"]), style);
    // the bottom-right exit only exists on a split cell
    expect(arrows.map((a) => a.index)).toEqual([0]);
    expect(arrows[0].x).toBe(cellAndBorderWidth(style));
    expect(arrows[0].y).toBe(cellAndBorderWidth(style) / 2);
  });

  it("puts the two right exits of a split cell in their halves, and the bottom one under the cell", () => {
    const arrows = definitionArrows(defCell("a\n\nb", ["right", "rightdown", "down"]), style);
    expect(arrows.map((a) => [a.index, a.dir])).toEqual([[0, "right"], [1, "rightdown"], [2, "down"]]);
    const w = cellAndBorderWidth(style);
    expect(arrows[0].y).toBe(w * 0.25);
    expect(arrows[1].y).toBe(w * 0.75);
    expect(arrows[2]).toMatchObject({ x: w * 0.5, y: w });
    expect(arrows[0].transform).toBe("rotate(180)scale(-1, -1)");
    expect(arrows[2].transform).toBe("scale(-1, 1)rotate(90)");
  });

  it("returns the split line only for a split cell", () => {
    expect(definitionSplit(defCell("a\nb"), style)).toBeNull();
    expect(definitionSplit(defCell("a\n\nb"), style)).toEqual({ x1: 0, x2: cw, y1: cw / 2, y2: cw / 2 });
    // two lines on top, one below: the split is lower
    expect(definitionSplit(defCell("a\nb\n\nc"), style)!.y1).toBeCloseTo((2 / 3) * cw);
  });
});

describe("paragraph helpers", () => {
  it("reads the top and bottom clues", () => {
    expect(getParagraph("capitale\n\nfleuve", 0)).toBe("capitale");
    expect(getParagraph("capitale\n\nfleuve", 1)).toBe("fleuve");
    expect(getParagraph("capitale", 1)).toBe("");
    expect(getParagraph("", 0)).toBe("");
  });

  it("writes one clue without touching the other", () => {
    expect(setParagraph("capitale\n\nfleuve", 0, "ville")).toBe("ville\n\nfleuve");
    expect(setParagraph("capitale\n\nfleuve", 1, "rivière")).toBe("capitale\n\nrivière");
  });

  it("creates the split when the bottom clue is written", () => {
    expect(setParagraph("capitale", 1, "fleuve")).toBe("capitale\n\nfleuve");
    expect(setParagraph("", 1, "fleuve")).toBe("\n\nfleuve");
  });

  it("keeps the split when the bottom clue is emptied (the arrows decide)", () => {
    expect(setParagraph("capitale\n\nfleuve", 1, "")).toBe("capitale\n\n");
    expect(setParagraph("capitale\n\n", 0, "ville")).toBe("ville\n\n");
  });

  it("keeps the split when the top clue is emptied", () => {
    expect(setParagraph("capitale\n\nfleuve", 0, "")).toBe("\n\nfleuve");
  });

  it("adds no split to a single clue", () => {
    expect(setParagraph("capitale", 0, "ville")).toBe("ville");
  });

  it("never lets a blank line inside a clue become a second split", () => {
    expect(setParagraph("a\n\nb", 0, "x\n\ny")).toBe("x\ny\n\nb");
  });

  it("appends a suggestion to the right clue, or fills it when empty", () => {
    expect(appendToParagraph("capitale\n\nfleuve", 1, "cours d'eau")).toBe("capitale\n\nfleuve\ncours d'eau");
    expect(appendToParagraph("capitale", 1, "fleuve")).toBe("capitale\n\nfleuve");
    expect(appendToParagraph("", 0, "capitale")).toBe("capitale");
    expect(appendToParagraph("capitale\n\nfleuve", 0, "ville")).toBe("capitale\nville\n\nfleuve");
  });
});

describe("split line vs. lines", () => {
  /** the split must sit below the last top line and above the first bottom line */
  function expectBetween(text: string, topLines: number) {
    const cell = defCell(text);
    const lines = definitionLines(cell, style);
    const split = definitionSplit(cell, style)!;
    const font = definitionTextSize(style);
    const lastTop = lines[topLines - 1];
    const firstBottom = lines[topLines];
    expect(lastTop.y + font).toBeLessThanOrEqual(split.y1 + 1e-9);
    expect(split.y1).toBeLessThanOrEqual(firstBottom.y);
  }

  it("2 top lines + 1 bottom line", () => expectBetween("capitale de\nfrance\n\nfleuve", 2));
  it("1 top line + 2 bottom lines", () => expectBetween("capitale\n\nfleuve de\nparis", 1));
  it("3 + 1 and 2 + 2", () => {
    expectBetween("a\nb\nc\n\nd", 3);
    expectBetween("a\nb\n\nc\nd", 2);
  });
  it("4 top lines + 1 (auto-wrapped top clue)", () => expectBetween("capitale\nde la\nbelle\nfrance\n\nfleuve", 4));
});

describe("displayParagraph", () => {
  it("keeps a trailing line break typed at the end of a clue", () => {
    expect(displayParagraph("capitale", "capitale\n")).toBe("capitale\n");
  });
  it("shows the stored text otherwise", () => {
    expect(displayParagraph("capitale", undefined)).toBe("capitale");
    expect(displayParagraph("capitale\nde", "capitale de")).toBe("capitale\nde");
    expect(displayParagraph("ville", "capitale\n")).toBe("ville");
  });
});
