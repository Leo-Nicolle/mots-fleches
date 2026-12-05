import { describe, it, expect } from "vitest";
import { Grid } from "grid";
import { DictionaryIndex, exploreUnblocks, shapeOf } from "auto-fill";
import type { UnblockSolution } from "auto-fill";
import { analyzeHand } from "../../src/worker/utils/hand";
import { buildRawSlots, toCells } from "../../src/worker/utils/theme";
import { blockedSlots } from "../../src/js/slots";
import {
  applyOperations,
  editsToOperations,
  placementsToOperations,
  shapeCellsOf,
  solutionOperations,
  unblockOperations,
} from "../../src/worker/utils/grid-ops";

/**
 * The dev panel writes to the editor's grid, and the order of those writes is
 * not cosmetic: definition flips change the slot geometry, so a solution's
 * placements (expressed on the *edited* grid) may only land after every flip.
 * These tests pin the operation list, and — more importantly — check that a
 * fully applied solution leaves a grid the editor's own hand analysis considers
 * clean, i.e. that a *refreshed* analysis does not still report a dead slot.
 */

const WORDS = ["CAT", "TMS", "DOG", "GAS"];

/** 3x3 with a definition cell in the middle: four crossing 3-letter slots. */
function crossGrid(): Grid {
  const grid = new Grid(3, 3);
  grid.cells[1][1].definition = true;
  return grid;
}

function fakeWriter() {
  const calls: string[] = [];
  return {
    calls,
    setText(cell: { x: number; y: number }, value: string) {
      calls.push(`text ${cell.x},${cell.y}=${value}`);
    },
    setDefinition(cell: { x: number; y: number }, value: boolean) {
      calls.push(`def ${cell.x},${cell.y}=${value}`);
    },
  };
}

describe("editsToOperations", () => {
  it("empties the cells of a cleared word", () => {
    expect(
      editsToOperations([
        { type: "clear-slot", slotId: 0, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }] },
      ])
    ).toEqual([
      { type: "text", x: 0, y: 0, value: "" },
      { type: "text", x: 1, y: 0, value: "" },
    ]);
  });

  it("flips definitions the right way round", () => {
    expect(editsToOperations([{ type: "set-definition", cell: { x: 2, y: 1 } }])).toEqual([
      { type: "definition", x: 2, y: 1, value: true },
    ]);
    expect(editsToOperations([{ type: "clear-definition", cell: { x: 2, y: 1 } }])).toEqual([
      { type: "definition", x: 2, y: 1, value: false },
    ]);
  });

  it("frees the source square before blackening the target of a move", () => {
    expect(
      editsToOperations([
        { type: "move-definition", from: { x: 0, y: 0 }, to: { x: 3, y: 3 } },
      ])
    ).toEqual([
      { type: "definition", x: 0, y: 0, value: false },
      { type: "definition", x: 3, y: 3, value: true },
    ]);
  });
});

describe("placementsToOperations", () => {
  it("writes one letter per cell, in word order", () => {
    expect(
      placementsToOperations([
        {
          slotId: 0,
          word: "CAT",
          direction: "horizontal",
          cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }],
        },
      ])
    ).toEqual([
      { type: "text", x: 0, y: 0, value: "C" },
      { type: "text", x: 1, y: 0, value: "A" },
      { type: "text", x: 2, y: 0, value: "T" },
    ]);
  });
});

describe("solutionOperations", () => {
  it("lists every edit before the fill", () => {
    const solution: UnblockSolution = {
      edits: [{ type: "set-definition", cell: { x: 2, y: 1 } }],
      placements: [
        {
          slotId: 0,
          word: "CAT",
          direction: "horizontal",
          cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }],
        },
      ],
      quality: 0,
      removedBlocks: [],
      proof: "solved",
      provenance: "ac3",
    };
    const ops = solutionOperations(solution);
    expect(ops[0]).toEqual({ type: "definition", x: 2, y: 1, value: true });
    expect(ops.slice(1)).toEqual(placementsToOperations(solution.placements));
  });

  it("applies through the grid API in order", () => {
    const writer = fakeWriter();
    applyOperations(writer, solutionOperations({
      edits: [{ type: "move-definition", from: { x: 0, y: 0 }, to: { x: 1, y: 1 } }],
      placements: [
        {
          slotId: 2,
          word: "OK",
          direction: "vertical",
          cells: [{ x: 2, y: 0 }, { x: 2, y: 1 }],
        },
      ],
      quality: 0,
      removedBlocks: [],
      proof: "solved",
      provenance: "search",
    }));
    expect(writer.calls).toEqual([
      "def 0,0=false",
      "def 1,1=true",
      "text 2,0=O",
      "text 2,1=K",
    ]);
  });
});

describe("applying a verified solution to a real grid", () => {
  it("leaves a grid the editor's own analysis reports as unblocked", () => {
    const dict = new DictionaryIndex(WORDS);
    const grid = crossGrid();
    // "X" cannot start any 3-letter word here: a pattern block on the top slot.
    grid.setText({ x: 0, y: 0 }, "X");

    const before = analyzeHand(dict, JSON.stringify(grid.serialize()), null, null);
    expect(before).not.toBeNull();
    expect(blockedSlots(grid, before).length).toBeGreaterThan(0);

    const solutions = exploreUnblocks(dict, toCells(grid), buildRawSlots(grid));
    expect(solutions.length).toBeGreaterThan(0);
    applyOperations(grid, solutionOperations(solutions[0]));

    // The editor re-runs exactly this after the panel's apply: if a *refreshed*
    // analysis still flagged a blocked slot, the panel would be claiming a fix
    // it did not make.
    const after = analyzeHand(dict, JSON.stringify(grid.serialize()), null, null);
    expect(after).not.toBeNull();
    expect(blockedSlots(grid, after)).toEqual([]);
    expect(after!.slots.every((slot) => !slot.blocked)).toBe(true);

    // The panel's post-apply shape line measures the grid it just produced:
    // it must agree with the shape the solution reported, otherwise the row and
    // the confirmation would contradict each other.
    expect(shapeOf(shapeCellsOf(grid))).toEqual(solutions[0].shape);

    // And the fill really covers every word slot of the grid.
    for (const direction of ["horizontal", "vertical"] as const) {
      for (const bounds of grid.getWords(direction)) {
        if (bounds.length < 2) continue;
        expect(bounds.cells.every(({ x, y }) => grid.cells[y][x].text.length > 0)).toBe(true);
      }
    }
  });
});

describe("applying an unblocking proposal", () => {
  it("writes the edits only, never the verified fill", () => {
    const dict = new DictionaryIndex(WORDS);
    const grid = crossGrid();
    grid.setText({ x: 0, y: 0 }, "X");
    const solutions = exploreUnblocks(dict, toCells(grid), buildRawSlots(grid));
    expect(solutions.length).toBeGreaterThan(0);
    const solution = solutions[0];

    const ops = unblockOperations(solution);
    expect(ops).toEqual(editsToOperations(solution.edits));

    const before = grid.cells.map((row) => row.map((cell) => cell.text));
    applyOperations(grid, ops);
    // Every square the edits did not touch keeps exactly what it had: the
    // user, not the solver, fills the rest.
    const touched = new Set(ops.map(({ x, y }) => `${x},${y}`));
    grid.cells.forEach((row, y) =>
      row.forEach((cell, x) => {
        if (!touched.has(`${x},${y}`)) expect(cell.text).toBe(before[y][x]);
      })
    );
  });
});
