import { describe, it, expect } from "vitest";
import type { GridShape, UnblockSolution } from "auto-fill";
import { describeProposal } from "../../src/js/unblockProposals";
import { cellName } from "../../src/js/slots";

/**
 * The Remplir aside names each proposal by what *applying* it does — the edits
 * only — and outlines the squares it touches on hover.
 */

const CLEAN: GridShape = { oneLetterWords: 0, definitions: 12, shortWords: 2, slots: 6, letters: 41 };

function solution(overrides: Partial<UnblockSolution> = {}): UnblockSolution {
  return {
    edits: [{ type: "set-definition", cell: { x: 2, y: 1 } }],
    placements: [
      { slotId: 0, word: "CAT", direction: "horizontal", cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] },
    ],
    quality: 0,
    removedBlocks: [],
    shape: CLEAN,
    proof: "solved",
    provenance: "search",
    ...overrides,
  };
}

// 3 × 3, row 1 holds "OVA".
const grid = {
  cells: [
    [{ text: "" }, { text: "" }, { text: "" }],
    [{ text: "O" }, { text: "V" }, { text: "A" }],
    [{ text: "" }, { text: "S" }, { text: "" }],
  ],
};

describe("describeProposal", () => {
  it("names a new definition square by its cell and outlines it", () => {
    const view = describeProposal(solution(), grid);
    expect(view.titles).toEqual([
      { key: "fill.unblock.setDefinition", params: { cell: cellName({ x: 2, y: 1 }) } },
    ]);
    expect(view.mentions).toEqual([{ x: 2, y: 1, dir: "horizontal", length: 1, focusDir: undefined }]);
  });

  it("names an erased word by the letters it holds now, and outlines the whole word", () => {
    const view = describeProposal(
      solution({ edits: [{ type: "clear-slot", slotId: 3, cells: [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }] }] }),
      grid
    );
    expect(view.titles[0]).toEqual({ key: "fill.unblock.clearWord", params: { word: "OVA" } });
    expect(view.mentions).toEqual([{ x: 0, y: 1, dir: "horizontal", length: 3, focusDir: "horizontal" }]);
  });

  it("reads a vertical word top to bottom, empty squares as dots", () => {
    const view = describeProposal(
      solution({ edits: [{ type: "clear-slot", slotId: 1, cells: [{ x: 1, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 2 }] }] }),
      grid
    );
    expect(view.titles[0].params.word).toBe("·VS");
    expect(view.mentions[0].dir).toBe("vertical");
  });

  it("outlines both squares of a moved definition", () => {
    const view = describeProposal(
      solution({ edits: [{ type: "move-definition", from: { x: 0, y: 0 }, to: { x: 2, y: 2 } }] }),
      grid
    );
    expect(view.titles[0].key).toBe("fill.unblock.moveDefinition");
    expect(view.mentions.map(({ x, y }) => [x, y])).toEqual([[0, 0], [2, 2]]);
  });

  it("counts the edits of a rearranged layout instead of naming each square", () => {
    const view = describeProposal(
      solution({
        edits: [
          { type: "set-definition", cell: { x: 0, y: 0 } },
          { type: "set-definition", cell: { x: 2, y: 2 } },
          { type: "clear-definition", cell: { x: 1, y: 1 } },
        ],
      }),
      grid
    );
    expect(view.titles).toEqual([
      { key: "fill.unblock.addCells", params: { n: 2 } },
      { key: "fill.unblock.removeCells", params: { n: 1 } },
    ]);
    expect(view.mentions).toHaveLength(3);
  });

  it("does not blame the fix for one-letter words the grid already had", () => {
    const s = solution({ shape: { ...CLEAN, oneLetterWords: 2 } });
    expect(describeProposal(s, grid, 2).warning).toBeNull();
    expect(describeProposal(s, grid, 1).warning?.params.n).toBe(1);
  });

  it("describes a removed definition square", () => {
    const view = describeProposal(
      solution({ edits: [{ type: "clear-definition", cell: { x: 0, y: 0 } }] }),
      grid
    );
    expect(view.titles[0].key).toBe("fill.unblock.clearDefinition");
  });

  it("says a fill exists — it does not write it", () => {
    expect(describeProposal(solution(), grid).description).toEqual({
      key: "fill.unblock.fillExists",
      params: { n: 1 },
    });
  });

  it("says the grid is complete when the edit leaves nothing to place", () => {
    expect(describeProposal(solution({ placements: [] }), grid).description.key).toBe(
      "fill.unblock.alreadyComplete"
    );
  });

  it("warns only when the edit leaves one-letter words", () => {
    expect(describeProposal(solution(), grid).warning).toBeNull();
    expect(
      describeProposal(solution({ shape: { ...CLEAN, oneLetterWords: 2 } }), grid).warning
    ).toEqual({ key: "fill.unblock.oneLetter", params: { n: 2 } });
  });
});
