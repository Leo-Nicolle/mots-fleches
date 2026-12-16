import { describe, it, expect } from "vitest";
import { DictionaryIndex, proposeUnblocks } from "../src/index";
import type { GridCell, RawSlot, UnblockProposal } from "../src/index";

function makeCells(rows: number, cols: number, def: Set<string>): GridCell[][] {
  return Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) => ({
      x,
      y,
      definition: def.has(`${x},${y}`),
      text: "",
    }))
  );
}

function buildSlots(cells: GridCell[][], rows: number, cols: number): RawSlot[] {
  const slots: RawSlot[] = [];
  for (let y = 0; y < rows; y++) {
    let run: { x: number; y: number }[] = [];
    for (let x = 0; x <= cols; x++) {
      if (x === cols || cells[y][x].definition) {
        if (run.length > 1) slots.push({ direction: "horizontal", cells: run });
        run = [];
      } else run.push({ x, y });
    }
  }
  for (let x = 0; x < cols; x++) {
    let run: { x: number; y: number }[] = [];
    for (let y = 0; y <= rows; y++) {
      if (y === rows || cells[y][x].definition) {
        if (run.length > 1) slots.push({ direction: "vertical", cells: run });
        run = [];
      } else run.push({ x, y });
    }
  }
  return slots;
}

function key(p: UnblockProposal): string {
  if (p.type === "clear-word") return `clear:${p.slotId}`;
  return `move:${p.cell.x},${p.cell.y}`;
}

describe("proposeUnblocks", () => {
  it("returns no proposals for a solvable grid", () => {
    const dict = new DictionaryIndex(["CAT", "DOG", "RAT"]);
    const def = new Set(["0,0", "2,0", "0,2", "2,2"]);
    const cells = makeCells(3, 3, def);
    expect(proposeUnblocks(dict, cells, buildSlots(cells, 3, 3))).toEqual([]);
  });

  it("proposes clearing a word whose letters match no dictionary word", () => {
    const dict = new DictionaryIndex(["CHAT", "CHAR", "CHEF", "CHER"]);
    const cells = makeCells(1, 4, new Set());
    cells[0][0].text = "W";
    cells[0][1].text = "K"; // "WK**" matches nothing

    const proposals = proposeUnblocks(dict, cells, buildSlots(cells, 1, 4));
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({
      type: "clear-word",
      slotId: 0,
      cells: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
    });
  });

  it("proposes clearing either of the two clashing crossing words", () => {
    const dict = new DictionaryIndex(["BAT", "COT"]);
    const def = new Set(["0,0", "2,0", "0,2", "2,2"]);
    const cells = makeCells(3, 3, def);
    cells[1][0].text = "B"; // horizontal "B**" → BAT (middle A)
    cells[0][1].text = "C"; // vertical "C**" → COT (middle O)

    const proposals = proposeUnblocks(dict, cells, buildSlots(cells, 3, 3));
    const keys = proposals.map(key).sort();
    expect(keys).toEqual(["clear:0", "clear:1"]);
    for (const p of proposals) {
      expect(p.type).toBe("clear-word");
      if (p.type === "clear-word") expect(p.cells).toHaveLength(1);
    }
  });

  it("proposes moving a definition to shorten a too-long word", () => {
    const dict = new DictionaryIndex(["CAT", "DOG", "RAT"]); // length 3 only
    const cells = makeCells(1, 4, new Set()); // single length-4 slot

    const proposals = proposeUnblocks(dict, cells, buildSlots(cells, 1, 4));
    const keys = proposals.map(key).sort();
    // Flipping either end cell shortens the word to length 3.
    expect(keys).toEqual(["move:0,0", "move:3,0"]);
    for (const p of proposals) {
      expect(p.type).toBe("move-definition");
    }
  });

  it("proposes moving a definition to split a too-long word", () => {
    const dict = new DictionaryIndex(["AT", "DE", "CAT", "DOG", "RAT"]); // lengths 2 & 3
    const cells = makeCells(1, 5, new Set()); // length-5 slot → split into 2 + 2

    const proposals = proposeUnblocks(dict, cells, buildSlots(cells, 1, 5));
    const keys = proposals.map(key);
    expect(keys).toEqual(["move:2,0"]);
  });

  it("only proposes fixing the root too-long word in a cascade", () => {
    const dict = new DictionaryIndex(["CAT", "DOG", "RAT"]);
    // Row 1 is a length-4 slot (too long); col 1 is a valid length-3 slot that
    // crosses it and only dies because its neighbour did.
    const def = new Set(["0,0", "2,0", "3,0", "0,2", "2,2", "3,2"]);
    const cells = makeCells(3, 4, def);

    const proposals = proposeUnblocks(dict, cells, buildSlots(cells, 3, 4));
    const keys = proposals.map(key).sort();
    // Shorten the long horizontal word (slot 0) from either end.
    expect(keys).toEqual(["move:0,1", "move:3,1"]);
    for (const p of proposals) {
      expect(p.type).toBe("move-definition");
      if (p.type === "move-definition") expect(p.slotId).toBe(0);
    }
  });
});
