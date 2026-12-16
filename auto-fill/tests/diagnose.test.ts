import { describe, it, expect } from "vitest";
import { AC3Solver, DictionaryIndex, Filler, AnytimeFiller } from "../src/index";
import type { BlockedCell, GridCell, RawSlot } from "../src/index";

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

function coords(cells: BlockedCell[]): Set<string> {
  return new Set(cells.map((c) => `${c.x},${c.y}`));
}

describe("AC3Solver.blockedCells", () => {
  it("reports every square of a slot that has no dictionary word of its length", () => {
    const dict = new DictionaryIndex(["CAT", "DOG", "RAT"]); // length-3 only
    const cells = makeCells(1, 4, new Set()); // a single length-4 slot
    const solver = new AC3Solver(dict);
    solver.buildGraph(cells, buildSlots(cells, 1, 4));

    const res = solver.solve();
    expect(res.hasDeadEnd).toBe(true);
    expect(res.blockedCells).toHaveLength(4);
    expect(coords(res.blockedCells)).toEqual(
      new Set(["0,0", "1,0", "2,0", "3,0"])
    );
    for (const cell of res.blockedCells) expect(cell.reason).toBe("length");
  });

  it("reports the filled squares when a slot's letters match no word", () => {
    const dict = new DictionaryIndex(["CHAT", "CHAR", "CHEF", "CHER"]);
    const cells = makeCells(1, 4, new Set());
    cells[0][0].text = "W";
    cells[0][1].text = "K"; // "WK**" matches no dictionary word
    const solver = new AC3Solver(dict);
    solver.buildGraph(cells, buildSlots(cells, 1, 4));

    const res = solver.solve();
    expect(res.hasDeadEnd).toBe(true);
    expect(coords(res.blockedCells)).toEqual(new Set(["0,0", "1,0"]));
    for (const cell of res.blockedCells) expect(cell.reason).toBe("pattern");
  });

  it("reports the crossing square when two words clash on a letter", () => {
    // H (row 1) is forced to start with B → "BAT" (middle A); V (col 1) is
    // forced to start with C → "COT" (middle O). They meet at (1,1) and cannot
    // agree on the letter.
    const dict = new DictionaryIndex(["BAT", "COT"]);
    const def = new Set(["0,0", "2,0", "0,2", "2,2"]);
    const cells = makeCells(3, 3, def);
    cells[1][0].text = "B"; // horizontal start
    cells[0][1].text = "C"; // vertical start
    const solver = new AC3Solver(dict);
    solver.buildGraph(cells, buildSlots(cells, 3, 3));

    const res = solver.solve();
    expect(res.hasDeadEnd).toBe(true);

    const clash = res.blockedCells.filter((c) => c.reason === "clash");
    expect(clash).toHaveLength(1);
    expect(clash[0].x).toBe(1);
    expect(clash[0].y).toBe(1);
    expect(new Set([clash[0].letters, clash[0].otherLetters])).toEqual(
      new Set(["A", "O"])
    );
  });

  it("reports the letters the solver saw, not the pattern-only ones", () => {
    // X (col 1) and Y (row 1) cross at (1,1). Taken alone, both allow A or O
    // there. Z (row 0) forces X to BAT and W (col 2) forces Y to DOG, so after
    // propagation one side only allows A, the other only O. Reporting the
    // pattern-only letters would claim "no common letter" between two lists
    // that share one.
    //   # Z Z
    //   Y X Y      X = col 1, W = col 2 (rows 0-1)
    //   # X #
    const dict = new DictionaryIndex(["BAT", "DOG", "BQ", "QG"]);
    const def = new Set(["0,0", "0,2", "2,2"]);
    const cells = makeCells(3, 3, def);
    const solver = new AC3Solver(dict);
    solver.buildGraph(cells, buildSlots(cells, 3, 3));

    const res = solver.solve();
    expect(res.hasDeadEnd).toBe(true);
    const clashes = res.blockedCells.filter((c) => c.reason === "clash");
    expect(clashes.length).toBeGreaterThan(0);
    for (const c of clashes) {
      expect(c.letters).toBeTruthy();
      expect(c.otherLetters).toBeTruthy();
      const common = [...c.letters!].filter((l) => c.otherLetters!.includes(l));
      expect(common).toEqual([]);
    }
  });

  it("resolves a cascade death to the root too-long slot, not a fake crossing", () => {
    // Row 1 is a length-4 slot (too long for a length-3 dictionary); col 1 is
    // a valid length-3 slot that crosses it at (1,1). The vertical slot only
    // dies because its neighbour did, so the diagnosis must point at the long
    // horizontal slot, not at (1,1).
    const dict = new DictionaryIndex(["CAT", "DOG", "RAT"]);
    const def = new Set(["0,0", "2,0", "3,0", "0,2", "2,2", "3,2"]);
    const cells = makeCells(3, 4, def);
    const solver = new AC3Solver(dict);
    solver.buildGraph(cells, buildSlots(cells, 3, 4));

    const res = solver.solve();
    expect(res.hasDeadEnd).toBe(true);
    expect(res.blockedCells).toHaveLength(4);
    expect(coords(res.blockedCells)).toEqual(
      new Set(["0,1", "1,1", "2,1", "3,1"])
    );
    for (const cell of res.blockedCells) expect(cell.reason).toBe("length");
  });
});

describe("blockedCells through the fillers", () => {
  it("Filler.fill surfaces blockedCells on an unsolved grid", () => {
    const dict = new DictionaryIndex(["CAT", "DOG", "RAT"]);
    const cells = makeCells(1, 4, new Set());
    const result = new Filler(dict).fill(cells, buildSlots(cells, 1, 4));

    expect(result.status).toBe("unsolved");
    if (result.status === "unsolved") {
      expect(result.blockedCells).toHaveLength(4);
      for (const cell of result.blockedCells) expect(cell.reason).toBe("length");
    }
  });

  it("AnytimeFiller.search surfaces blockedCells on an unsolved grid", () => {
    const dict = new DictionaryIndex(["CAT", "DOG", "RAT"]);
    const cells = makeCells(1, 4, new Set());
    const result = new AnytimeFiller(dict).search(
      cells,
      buildSlots(cells, 1, 4),
      { tiers: [5, 10] }
    );

    expect(result.status).toBe("unsolved");
    if (result.status === "unsolved") {
      expect(result.blockedCells).toHaveLength(4);
      for (const cell of result.blockedCells) expect(cell.reason).toBe("length");
    }
  });
});
