/**
 * Phase 1 contract tests — `Filler`'s `FillResult` status vocabulary.
 *
 * Contract: `.agents/tmp/solver-completeness-spec.md` §"Non-negotiable
 * semantics (proof honesty)" + §"Phase 1". Every assertion below is
 * deterministic: node budgets only (`maxNodes`), never wall clock, never
 * randomness.
 *
 * The epistemic promise being pinned: a result always says *what it knows*
 * (`reason`) and *how far it looked* (`bounds`), so a truncated search can
 * never be presented as "unfillable", and a grid that is provably dead as-is
 * says `dead-end` rather than "the search found nothing".
 */

import { describe, expect, it } from "vitest";
import { AC3Solver, DictionaryIndex, Filler } from "../src/index";
import type { GridCell, Placement } from "../src/index";
import {
  gridAc3CleanButUnfillable,
  gridAc3Dead,
  gridCapTruncated,
  gridExhaustedButBudgetCut,
  gridSolvable3x3,
} from "./helpers/grids";

/** Copy the fixture's cells and write the placements into the copy. */
function fillInto(cells: GridCell[][], placements: Placement[]): GridCell[][] {
  const out = cells.map((row) => row.map((cell) => ({ ...cell })));
  for (const p of placements) {
    p.cells.forEach(({ x, y }, i) => {
      out[y][x] = { ...out[y][x], text: p.word[i] };
    });
  }
  return out;
}

describe("Filler: solved results", () => {
  it("carry nodes and the bounds the search actually ran under", () => {
    const f = gridSolvable3x3();
    const dict = new DictionaryIndex(f.words);
    const result = new Filler(dict).fill(f.cells, f.slots, {
      maxCandidates: Infinity,
      maxNodes: Infinity,
    });

    expect(result.status).toBe("solved");
    if (result.status !== "solved") return;

    expect(result.nodes).toBeGreaterThan(0);
    expect(result.placements).toHaveLength(2); // 2 slots in this grid
    expect(result.bounds.maxCandidates).toBe(Infinity);
    expect(result.bounds.maxNodes).toBe(Infinity);
    expect(result.bounds.truncated).toBe(false);

    // The fill itself must be valid: every fillable cell lettered, both words
    // from the fixture dictionary, and one shared letter at the crossing.
    const filled = fillInto(f.cells, result.placements);
    for (const row of filled) {
      for (const cell of row) {
        if (!cell.definition) expect(cell.text).toHaveLength(1);
      }
    }
    const horizontal = [filled[1][0].text, filled[1][1].text, filled[1][2].text].join("");
    const vertical = [filled[0][1].text, filled[1][1].text, filled[2][1].text].join("");
    expect(f.words).toContain(horizontal);
    expect(f.words).toContain(vertical);
    expect(horizontal[1]).toBe(vertical[1]);
  });

  it("record the documented defaults when the caller passes no options", () => {
    const f = gridSolvable3x3();
    const result = new Filler(new DictionaryIndex(f.words)).fill(f.cells, f.slots);

    expect(result.status).toBe("solved");
    // bounds describe the search that ran, not the caller's intent: 60 is the
    // documented per-slot default and the node budget is unbounded.
    expect(result.bounds.maxCandidates).toBe(60);
    expect(result.bounds.maxNodes).toBe(Infinity);
    expect(result.bounds.truncated).toBe(false);
  });
});

describe("Filler: why an unsolved search ended", () => {
  it("reports a root dead-end as dead-end (the AC-3 diagnosis agrees)", () => {
    // 1x4 grid against a 3-letter dictionary: the single slot can never be
    // filled, so the root state is inconsistent before any branching.
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const solver = new AC3Solver(dict);
    solver.buildGraph(f.cells, f.slots);
    const ac3 = solver.solve();
    expect(ac3.hasDeadEnd).toBe(true);
    expect(ac3.deadSlots).toEqual([0]);

    const result = new Filler(dict).fill(f.cells, f.slots, {
      maxCandidates: Infinity,
      maxNodes: Infinity,
    });
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("dead-end");
    expect(result.nodes).toBe(0);
    expect(result.deadSlots).toContain(0);
    expect(result.blockedCells).toHaveLength(4);
    for (const cell of result.blockedCells) expect(cell.reason).toBe("length");
  });

  it("keeps the dead-end verdict even when the caller stops immediately", () => {
    // Spec precedence: root dead-end → dead-end; else stopped → budget.
    const f = gridAc3Dead();
    const result = new Filler(new DictionaryIndex(f.words)).fill(f.cells, f.slots, {
      shouldStop: () => true,
    });
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("dead-end");
  });

  it("reports AC-3-clean-but-unfillable as exhausted, never dead-end", () => {
    // THE boundary case: no Domain is empty at the root, every root candidate
    // dies inside `setWord`, so the search commits ZERO nodes — and still must
    // not be called a root dead-end.
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);

    // Guard: the fixture really is AC-3-clean with 2 candidates per slot.
    const solver = new AC3Solver(dict);
    solver.buildGraph(f.cells, f.slots);
    const ac3 = solver.solve();
    expect(ac3.hasDeadEnd).toBe(false);
    expect(ac3.blockedCells).toHaveLength(0);
    expect(ac3.slots).toHaveLength(6);
    for (const slot of ac3.slots) expect(solver.getDomainSize(slot.id)).toBe(2);

    const result = new Filler(dict).fill(f.cells, f.slots, {
      maxCandidates: Infinity,
      maxNodes: Infinity,
    });
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("exhausted");
    expect(result.nodes).toBe(0);
    expect(result.bounds.truncated).toBe(false);
    expect(result.bounds.maxCandidates).toBe(Infinity);
    expect(result.bounds.maxNodes).toBe(Infinity);
    expect(result.blockedCells).toHaveLength(0); // AC-3 has nothing to diagnose
  });

  it("reports a deadSlots witness on an exhaustively dead grid (amended rule)", () => {
    // Amendment v2: the slots whose Domain empties during a pruned `setWord`
    // must also be recorded — otherwise phase 3's "seed from the search
    // witness" fallback has nothing to seed on exactly this grid class.
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const run = () =>
      new Filler(dict).fill(f.cells, f.slots, {
        maxCandidates: Infinity,
        maxNodes: Infinity,
      });

    const result = run();
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;

    // A real slot died, so the witness must be non-empty…
    expect(result.deadSlots.length).toBeGreaterThan(0);
    // …and it must be a deduped list of real slot ids…
    const slotIds = new Set(result.deadSlots.map((id) => id));
    expect(slotIds.size).toBe(result.deadSlots.length);
    for (const id of result.deadSlots) {
      expect(Number.isInteger(id)).toBe(true);
      expect(id).toBeGreaterThanOrEqual(0);
      expect(id).toBeLessThan(f.slots.length);
    }
    // …stable across runs (first-occurrence order, no timing input).
    const again = run();
    expect(again.status).toBe("unsolved");
    if (again.status !== "unsolved") return;
    expect(again.deadSlots).toEqual(result.deadSlots);
    expect(again.nodes).toBe(result.nodes);
  });

  it("reports a node-budget cut as budget on a grid that exhausts without one", () => {
    // The singleton slot makes the search commit at least one placement, so a
    // maxNodes cut is reachable; the unfillable square above it makes the
    // uncut search exhaust.
    const dict = new DictionaryIndex(gridExhaustedButBudgetCut().words);
    const run = (options: { maxCandidates: number; maxNodes: number }) => {
      const f = gridExhaustedButBudgetCut();
      return new Filler(dict).fill(f.cells, f.slots, options);
    };

    const full = run({ maxCandidates: Infinity, maxNodes: Infinity });
    expect(full.status).toBe("unsolved");
    if (full.status !== "unsolved") return;
    expect(full.reason).toBe("exhausted");
    expect(full.nodes).toBe(1); // the isolated singleton commits first
    expect(full.bounds.maxNodes).toBe(Infinity);
    expect(full.bounds.truncated).toBe(false);

    const cut = run({ maxCandidates: Infinity, maxNodes: 1 });
    expect(cut.status).toBe("unsolved");
    if (cut.status !== "unsolved") return;
    expect(cut.reason).toBe("budget"); // inconclusive, never "unsolvable"
    expect(cut.bounds.maxNodes).toBe(1);
    expect(cut.nodes).toBeLessThanOrEqual(full.nodes);

    // The cut is the budget, not the grid: a slightly larger budget still
    // reaches the exhausted verdict on the same search.
    const two = run({ maxCandidates: Infinity, maxNodes: 2 });
    expect(two.status).toBe("unsolved");
    if (two.status !== "unsolved") return;
    expect(two.reason).toBe("exhausted");
  });

  it("reports a zero-node budget as budget deterministically", () => {
    const f = gridExhaustedButBudgetCut();
    const result = new Filler(new DictionaryIndex(f.words)).fill(f.cells, f.slots, {
      maxCandidates: Infinity,
      maxNodes: 0,
    });
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("budget");
    expect(result.nodes).toBe(0);
    expect(result.bounds.maxNodes).toBe(0);
  });
});

describe("Filler: candidate-cap truncation", () => {
  it("sets bounds.truncated when the cap actually cut a slot's candidate list", () => {
    const dict = new DictionaryIndex(gridCapTruncated().words);
    const run = (options: { maxCandidates: number; maxNodes?: number }) => {
      const f = gridCapTruncated();
      return new Filler(dict).fill(f.cells, f.slots, options);
    };

    // Guard: every slot holds exactly 3 candidates, so a cap of 3 is exactly
    // complete and only 1–2 can truncate.
    const f = gridCapTruncated();
    const solver = new AC3Solver(dict);
    solver.buildGraph(f.cells, f.slots);
    const ac3 = solver.solve();
    expect(ac3.slots).toHaveLength(6);
    for (const slot of ac3.slots) expect(solver.getDomainSize(slot.id)).toBe(3);

    const full = run({ maxCandidates: Infinity });
    expect(full.status).toBe("solved");
    if (full.status !== "solved") return;
    expect(full.bounds.truncated).toBe(false);

    // Cap == domain size: nothing was cut, so no truncation…
    const exact = run({ maxCandidates: 3 });
    expect(exact.status).toBe("solved");
    if (exact.status !== "solved") return;
    expect(exact.bounds.truncated).toBe(false);

    // …while a narrower cap provably cannot reach the fill.
    const cap2 = run({ maxCandidates: 2 });
    expect(cap2.status).toBe("unsolved");
    if (cap2.status !== "unsolved") return;
    expect(cap2.reason).toBe("exhausted"); // everything it was allowed, explored
    expect(cap2.bounds.truncated).toBe(true); // …but only up to the cap
    expect(cap2.bounds.maxCandidates).toBe(2);
    expect(cap2.bounds.maxNodes).toBe(Infinity);

    const cap1 = run({ maxCandidates: 1 });
    expect(cap1.status).toBe("unsolved");
    if (cap1.status !== "unsolved") return;
    expect(cap1.bounds.truncated).toBe(true);
    expect(cap1.bounds.maxCandidates).toBe(1);
  });

  it("does not call a never-binding cap truncated on a narrower domain", () => {
    // The unfillable fixture's slots hold 2 words each: a cap of 2 is
    // configured, but it never cut anything, so the tree was fully explored.
    const f = gridAc3CleanButUnfillable();
    const result = new Filler(new DictionaryIndex(f.words)).fill(f.cells, f.slots, {
      maxCandidates: 2,
      maxNodes: Infinity,
    });
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("exhausted");
    expect(result.bounds.maxCandidates).toBe(2);
    expect(result.bounds.truncated).toBe(false);
  });
});

describe("Filler: determinism", () => {
  it("returns the same reason, nodes, deadSlots and bounds on a second run", () => {
    const dict = new DictionaryIndex(gridExhaustedButBudgetCut().words);
    const run = () => {
      const f = gridExhaustedButBudgetCut();
      return new Filler(dict).fill(f.cells, f.slots, {
        maxCandidates: Infinity,
        maxNodes: 1,
      });
    };

    const a = run();
    const b = run();
    expect(b.status).toBe(a.status);
    expect(b.nodes).toBe(a.nodes);
    expect(b.bounds.maxCandidates).toBe(a.bounds.maxCandidates);
    expect(b.bounds.maxNodes).toBe(a.bounds.maxNodes);
    expect(b.bounds.truncated).toBe(a.bounds.truncated);
    expect(a.status).toBe("unsolved");
    if (a.status !== "unsolved" || b.status !== "unsolved") return;
    expect(b.reason).toBe(a.reason);
    expect(b.deadSlots).toEqual(a.deadSlots);
    expect(b.blockedCells).toEqual(a.blockedCells);
  });
});
