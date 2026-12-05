/**
 * Fixture guards for `tests/helpers/grids.ts`.
 *
 * The fixtures encode *measured* claims (domain sizes, AC-3 cleanliness, slot
 * layout). If a solver change quietly makes `gridAc3CleanButUnfillable`
 * AC-3-dirty, every assertion built on it would still pass while testing the
 * wrong thing — exactly the failure mode the spec's honesty rules exist to
 * prevent. These guards are cheap and fast; they protect the rest.
 */

import { describe, expect, it } from "vitest";
import { AC3Solver, DictionaryIndex } from "../src/index";
import {
  applyWord,
  buildSlots,
  gridAc3CleanButUnfillable,
  gridAc3Dead,
  gridCapTruncated,
  gridExhaustedButBudgetCut,
  gridSolvable3x3,
  makeCells,
  setText,
  tinyDict,
} from "./helpers/grids";
import type { GridFixture } from "./helpers/grids";

interface Shape {
  factory: () => GridFixture;
  rows: number;
  cols: number;
  lengths: number[];
  directions: ("horizontal" | "vertical")[];
  words: number;
}

const SHAPES: Shape[] = [
  {
    factory: gridSolvable3x3,
    rows: 3,
    cols: 3,
    lengths: [3, 3],
    directions: ["horizontal", "vertical"],
    words: 20,
  },
  {
    factory: gridAc3Dead,
    rows: 1,
    cols: 4,
    lengths: [4],
    directions: ["horizontal"],
    words: 20,
  },
  {
    factory: gridAc3CleanButUnfillable,
    rows: 3,
    cols: 3,
    lengths: [3, 3, 3, 3, 3, 3],
    directions: [
      "horizontal",
      "horizontal",
      "horizontal",
      "vertical",
      "vertical",
      "vertical",
    ],
    words: 8,
  },
  {
    factory: gridExhaustedButBudgetCut,
    rows: 5,
    cols: 3,
    lengths: [3, 3, 3, 3, 3, 3, 3],
    // Rows 0, 1, 2 and 4 are the horizontal slots (top to bottom, so row 4
    // follows the three-starred ones); then the three vertical columns.
    directions: [
      "horizontal",
      "horizontal",
      "horizontal",
      "horizontal",
      "vertical",
      "vertical",
      "vertical",
    ],
    words: 8,
  },
  {
    factory: gridCapTruncated,
    rows: 3,
    cols: 3,
    lengths: [3, 3, 3, 3, 3, 3],
    directions: [
      "horizontal",
      "horizontal",
      "horizontal",
      "vertical",
      "vertical",
      "vertical",
    ],
    words: 15,
  },
];

describe("fixtures: layout", () => {
  it("have the documented grid size, slots, lengths and unique words", () => {
    for (const shape of SHAPES) {
      const f = shape.factory();
      expect(f.cells).toHaveLength(shape.rows);
      for (const row of f.cells) expect(row).toHaveLength(shape.cols);
      expect(f.slots).toHaveLength(shape.lengths.length);
      expect(f.slots.map((slot) => slot.cells.length)).toEqual(shape.lengths);
      expect(f.slots.map((slot) => slot.direction)).toEqual(shape.directions);
      // Duplicate words would change domain sizes and skew every assertion.
      expect(new Set(f.words).size).toBe(f.words.length);
      expect(f.words).toHaveLength(shape.words);
    }
  });

  it("derive H before V, and drop length-1 runs", () => {
    const open2x2 = makeCells(2, 2, new Set());
    expect(buildSlots(open2x2).map((slot) => slot.direction)).toEqual([
      "horizontal",
      "horizontal",
      "vertical",
      "vertical",
    ]);
    // Isolated single cells are not word slots.
    const splitRow = makeCells(1, 3, new Set(["1,0"]));
    expect(buildSlots(splitRow)).toHaveLength(0);
    expect(buildSlots(makeCells(1, 1, new Set()))).toHaveLength(0);
  });
});

describe("fixtures: AC-3 facts", () => {
  function solve(f: GridFixture) {
    const solver = new AC3Solver(new DictionaryIndex(f.words));
    solver.buildGraph(f.cells, f.slots);
    const result = solver.solve();
    return { solver, result };
  }

  it("gridSolvable3x3 is AC-3 clean with both domains at the full dictionary", () => {
    const { solver, result } = solve(gridSolvable3x3());
    expect(result.hasDeadEnd).toBe(false);
    expect(result.blockedCells).toHaveLength(0);
    expect(result.slots).toHaveLength(2);
    expect(result.slots.map((slot) => solver.getDomainSize(slot.id))).toEqual([20, 20]);
  });

  it("gridAc3Dead is a root dead end with four length blocks", () => {
    const { result } = solve(gridAc3Dead());
    expect(result.hasDeadEnd).toBe(true);
    expect(result.deadSlots).toEqual([0]);
    expect(result.blockedCells).toHaveLength(4);
    for (const cell of result.blockedCells) expect(cell.reason).toBe("length");
  });

  it("gridAc3CleanButUnfillable is AC-3 clean with six 2-candidate slots of degree 3", () => {
    const { solver, result } = solve(gridAc3CleanButUnfillable());
    expect(result.hasDeadEnd).toBe(false);
    expect(result.blockedCells).toHaveLength(0);
    expect(result.slots).toHaveLength(6);
    for (const slot of result.slots) {
      expect(solver.getDomainSize(slot.id)).toBe(2);
      expect(solver.getCrossingCount(slot.id)).toBe(3);
    }
  });

  it("gridExhaustedButBudgetCut is AC-3 clean with a single-candidate isolated slot", () => {
    const { solver, result } = solve(gridExhaustedButBudgetCut());
    expect(result.hasDeadEnd).toBe(false);
    expect(result.blockedCells).toHaveLength(0);
    expect(result.slots).toHaveLength(7);
    expect(result.slots.map((slot) => solver.getDomainSize(slot.id))).toEqual([
      2, 2, 2, 1, 2, 2, 2,
    ]);
    // The singleton slot crosses nothing, so it can always be committed.
    expect(solver.getCrossingCount(3)).toBe(0);
  });

  it("gridCapTruncated is AC-3 clean with six 3-candidate slots", () => {
    const { solver, result } = solve(gridCapTruncated());
    expect(result.hasDeadEnd).toBe(false);
    expect(result.blockedCells).toHaveLength(0);
    expect(result.slots).toHaveLength(6);
    for (const slot of result.slots) expect(solver.getDomainSize(slot.id)).toBe(3);
  });
});

describe("fixtures: freshness", () => {
  it("returns fresh cells and words on every call", () => {
    const a = gridAc3CleanButUnfillable();
    const b = gridAc3CleanButUnfillable();
    expect(b.cells).not.toBe(a.cells);
    expect(b.cells[0]).not.toBe(a.cells[0]);
    expect(b.words).not.toBe(a.words);
    expect(b.slots).not.toBe(a.slots);

    // Mutating one call's grid must not leak into the next call.
    setText(a.cells, 0, 0, "Z");
    expect(gridAc3CleanButUnfillable().cells[0][0].text).toBe("");
  });
});

describe("fixtures: primitives", () => {
  it("setText refuses definition cells", () => {
    const cells = makeCells(1, 1, new Set(["0,0"]));
    expect(() => setText(cells, 0, 0, "A")).toThrow();
  });

  it("applyWord refuses a word that does not fit the slot", () => {
    const f = gridSolvable3x3();
    expect(() => applyWord(f.cells, f.slots[0], "AB")).toThrow();
    expect(() => applyWord(f.cells, f.slots[0], "CAT")).not.toThrow();
  });

  it("tinyDict is the documented 20 distinct 3-letter words", () => {
    const words = tinyDict();
    expect(words).toHaveLength(20);
    expect(new Set(words).size).toBe(20);
    for (const word of words) expect(word).toHaveLength(3);
  });
});
