import { describe, it, expect } from "vitest";
import { AC3Solver, DictionaryIndex, Filler, scorePlacements } from "../src/index";
import type { GridCell, RawSlot } from "../src/index";

// ─── Helpers ──────────────────────────────────────────────────────────────

function makeDict(): DictionaryIndex {
  // A small but cross-rich French-ish vocabulary across several lengths.
  const raw = [
    "CHAT", "CHAS", "CHAR", "CHEF", "CHER", "CHOC",
    "RAT",  "RAS",  "RAP",  "RUÉ",  "RIZ",  "ROC",
    "MAIN", "MAIS", "MARC", "MARE", "MARS", "MATH",
    "PAIN", "PAIR", "PAIX", "PARC", "PARE", "PART",
    "SOIN", "SOIR", "SOL",  "SON",  "SOT",  "SOU",
    "TOIT", "TOI",  "TON",  "TOP",  "TOT",  "TOUR",
    "ROI",  "ROT",  "ROUÉ", "ROUX",
  ].map((w) =>
    w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
  );
  return new DictionaryIndex(raw);
}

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

function deepCopy(cells: GridCell[][]): GridCell[][] {
  return cells.map((row) => row.map((c) => ({ ...c })));
}

// ─── Tests ────────────────────────────────────────────────────────────────

describe("incremental AC-3 (setWord/revert)", () => {
  it("reverts domains and patterns exactly after a placement", () => {
    const dict = makeDict();
    // 3x3 with two length-3 slots crossing at (1,1).
    const def = new Set(["0,0", "2,0", "0,2", "2,2"]);
    const cells = makeCells(3, 3, def);
    const slots = buildSlots(cells, 3, 3);

    const solver = new AC3Solver(dict);
    solver.buildGraph(cells, slots);
    const before = solver.solve();

    const sizesBefore = before.slots.map((s) => solver.getDomainSize(s.id));
    const target = before.slots.find((s) => solver.getDomainSize(s.id) > 0)!;
    const word = solver.suggest(target.id, 1)[0].word;

    const res = solver.setWord(target.id, word);
    expect(res.changedSlots.length).toBeGreaterThan(0);

    solver.revert();
    for (const slot of before.slots) {
      expect(solver.getDomainSize(slot.id)).toBe(sizesBefore[slot.id]);
    }
  });

  it("setWord flags a dead end when the placed word is not in the dictionary", () => {
    const dict = new DictionaryIndex(["CAT", "DOG"]);
    // Two length-3 slots crossing at the shared middle cell (1,1): the grid is
    // solvable ("CAT"/"DOG" share middle letters), but a non-dictionary word
    // empties its slot and, via propagation, its neighbour.
    const def = new Set(["0,0", "2,0", "0,2", "2,2"]);
    const cells = makeCells(3, 3, def);
    const slots = buildSlots(cells, 3, 3);

    const solver = new AC3Solver(dict);
    solver.buildGraph(cells, slots);
    const initial = solver.solve();
    expect(initial.hasDeadEnd).toBe(false);

    const res = solver.setWord(0, "XYZ");
    expect(res.hasDeadEnd).toBe(true);
  });
});

describe("batched candidate scoring", () => {
  it("matches a naive full-solve per candidate", () => {
    const dict = makeDict();
    const def = new Set(["0,0", "2,0", "0,2", "2,2"]);
    const cells = makeCells(3, 3, def);
    const slots = buildSlots(cells, 3, 3);

    const solver = new AC3Solver(dict);
    solver.buildGraph(cells, slots);
    const res = solver.solve();
    const target = res.slots.find((s) => solver.getDomainSize(s.id) > 0)!;
    const words = solver.suggest(target.id, 50).map((s) => s.word);

    const batched = scorePlacements(
      dict,
      cells,
      slots,
      words.map((word) => ({ slotId: target.id, word }))
    );

    // Naive: full solve per candidate.
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const next = deepCopy(cells);
      target.cells.forEach(({ x, y }, j) => {
        next[y][x] = { ...next[y][x], text: word[j] };
      });
      const s = new AC3Solver(dict);
      s.buildGraph(next, slots);
      const r = s.solve();
      const naive = r.hasDeadEnd
        ? 0
        : r.slots.reduce((sum, slot) => sum + s.getDomainSize(slot.id), 0);
      expect(batched[i].possibilities).toBe(naive);
      expect(batched[i].safe).toBe(naive > 0);
    }
  });

  it("matches the fresh-solver result when given a pre-built solver", () => {
    const dict = makeDict();
    const def = new Set(["0,0", "2,0", "0,2", "2,2"]);
    const cells = makeCells(3, 3, def);
    const slots = buildSlots(cells, 3, 3);

    const fresh = new AC3Solver(dict);
    fresh.buildGraph(cells, slots);
    const base = fresh.solve();
    const target = base.slots.find((s) => fresh.getDomainSize(s.id) > 0)!;
    const words = fresh.suggest(target.id, 40).map((s) => s.word);
    const cands = words.map((word) => ({ slotId: target.id, word }));

    // Same solver reused (as resolveTheme does).
    const viaBase = scorePlacements(dict, cells, slots, cands, fresh);
    // Fresh solver (as the standalone path does).
    const viaFresh = scorePlacements(dict, cells, slots, cands);

    for (let i = 0; i < words.length; i++) {
      expect(viaBase[i].possibilities).toBe(viaFresh[i].possibilities);
    }
  });
});

describe("Filler (incremental + transposition)", () => {
  it("produces a complete, crossing-consistent fill", () => {
    // Two length-3 slots crossing at (1,1); dictionary has plenty of
    // middle-'A' and middle-'O' words so a fill exists.
    const dict = makeDict();
    const def = new Set(["0,0", "2,0", "0,2", "2,2"]);
    const cells = makeCells(3, 3, def);
    const slots = buildSlots(cells, 3, 3);

    const result = new Filler(dict).fill(cells, slots, { maxCandidates: 60 });
    expect(result.status).toBe("solved");

    const out = deepCopy(cells);
    for (const p of result.placements) {
      p.cells.forEach(({ x, y }, i) => {
        out[y][x] = { ...out[y][x], text: p.word[i] };
      });
    }

    // Every non-definition cell filled.
    for (const row of out) {
      for (const c of row) {
        if (!c.definition) expect(c.text).toHaveLength(1);
      }
    }

    // Re-solve and check the fill is fully consistent (no dead slot).
    const checker = new AC3Solver(dict);
    checker.buildGraph(out, slots);
    const r = checker.solve();
    expect(r.hasDeadEnd).toBe(false);
  });
});
