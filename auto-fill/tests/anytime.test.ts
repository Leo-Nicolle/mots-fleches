import { describe, it, expect } from "vitest";
import {
  DictionaryIndex,
  AnytimeFiller,
  solutionQuality,
} from "../src/index";
import type { GridCell, RawSlot, Placement } from "../src/index";

const normalize = (w: string) =>
  w.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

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

describe("solutionQuality", () => {
  it("ranks theme-using solutions above otherwise-identical plain ones", () => {
    const priority = new Map([["RAT", 1]]);
    const theme = solutionQuality(
      [{ word: "RAT" }, { word: "CAT" }, { word: "DOG" }],
      [1, 1, 1],
      priority
    );
    const plain = solutionQuality(
      [{ word: "DOG" }, { word: "CAT" }, { word: "BOT" }],
      [1, 1, 1],
      priority
    );
    expect(theme).toBeGreaterThan(plain);
  });

  it("returns 0 for an empty solution", () => {
    expect(solutionQuality([], [])).toBe(0);
  });
});

describe("AnytimeFiller", () => {
  it("returns the shallow solution first and a better (theme) solution later", () => {
    // 3-slot "bridge" grid:
    //   . . .        (top horizontal, id 0)
    //   # . #        (no horizontal slot; vertical bridge runs through (1,1))
    //   . . .        (bottom horizontal, id 1)
    // Definitions at (0,1) and (2,1) leave one vertical slot (id 2) crossing
    // both horizontals.
    const def = new Set(["0,1", "2,1"]);
    const cells = makeCells(3, 3, def);
    const slots = buildSlots(cells, 3, 3);

    // Distractor words have middle 'O'; theme family has middle 'A'. Bridge
    // words "OOO" (O→O) and "OOA" (O→A) connect top/bottom middles.
    const words = ["BOT", "COT", "RAT", "CAT", "OOO", "OOA"].map(normalize);
    const dict = new DictionaryIndex(words);
    const priority = new Map([["RAT", 1]]);

    const anytime = new AnytimeFiller(dict);
    const seen: { placements: Placement[]; quality: number }[] = [];
    const result = anytime.search(cells, slots, {
      priority,
      onSolution: (placements, quality) => seen.push({ placements, quality }),
    });

    expect(result.status).toBe("solved");
    expect(seen.length).toBeGreaterThanOrEqual(2);

    // The first (shallow) solution predates the theme word…
    expect(seen[0].placements.map((p) => p.word)).not.toContain("RAT");

    // …and each later solution is strictly better.
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i].quality).toBeGreaterThan(seen[i - 1].quality);
    }

    // The best solution is the theme one and matches the final result.
    const best = seen[seen.length - 1];
    expect(best.placements.map((p) => p.word)).toContain("RAT");
    expect(result.quality).toBe(best.quality);
  });

  it("iterative deepening finds a better solution than a shallow tier alone", () => {
    // Same bridge grid as above: the theme word "RAT" only becomes reachable
    // once the bridge slot is allowed to try its second candidate ("OOA").
    // A shallow tier (maxCandidates=1) can only find distractor fills, while
    // deepening to maxCandidates=2 finds the on-theme fill.
    const words = ["BOT", "COT", "RAT", "CAT", "OOO", "OOA"].map(normalize);
    const dict = new DictionaryIndex(words);
    const def = new Set(["0,1", "2,1"]);
    const cells = makeCells(3, 3, def);
    const slots = buildSlots(cells, 3, 3);
    const priority = new Map([["RAT", 1]]);

    const shallow = new AnytimeFiller(dict).search(cells, slots, {
      priority,
      tiers: [1],
    });
    expect(shallow.status).toBe("solved");
    if (shallow.status === "solved") {
      expect(shallow.placements.map((p) => p.word)).not.toContain("RAT");
    }

    const deep = new AnytimeFiller(dict).search(cells, slots, {
      priority,
      tiers: [1, 2],
    });
    expect(deep.status).toBe("solved");
    if (deep.status === "solved") {
      expect(deep.placements.map((p) => p.word)).toContain("RAT");
    }
  });

  it("gives another fill each time, then none, when told what was already seen", () => {
    const words = ["BOT", "COT", "RAT", "CAT", "OOO", "OOA"].map(normalize);
    const dict = new DictionaryIndex(words);
    const cells = makeCells(3, 3, new Set(["0,1", "2,1"]));
    const slots = buildSlots(cells, 3, 3);
    const letters = (ps: Placement[]) => {
      const out = new Map<string, string>();
      ps.forEach((p) => p.cells.forEach((c, i) => out.set(`${c.x},${c.y}`, p.word[i])));
      return [...out].sort().join("|");
    };

    const avoid: Placement[][] = [];
    const seen = new Set<string>();
    for (;;) {
      const result = new AnytimeFiller(dict).search(cells, slots, { avoid });
      if (result.status === "unsolved") break;
      expect(seen.has(letters(result.placements))).toBe(false);
      seen.add(letters(result.placements));
      avoid.push(result.placements);
    }
    // Middle letter O: BOT, COT, OOO, OOA; middle letter A: RAT, CAT.
    // Bridge OOO joins O to O (4 x 4), bridge OOA joins O to A (4 x 2).
    expect(seen.size).toBe(24);
  });
});
