/**
 * Phase 2 contract tests — `DeepFiller` / `DEEP_TIERS` / `defaultTranspositionSize`.
 *
 * Contract: `.agents/tmp/solver-completeness-spec.md` §"Non-negotiable
 * semantics" (amendment v3 on `proof`) and §"Phase 2 — deep tier".
 * Deterministic: ladders + node budgets only, never wall clock.
 *
 * The deep tier is *configuration + orchestration over `Filler`*: a widening
 * candidate ladder that stops at the first rung which returns a verdict, and
 * reports which rung decided plus the bounds it ran under, so the strength of
 * "no fill exists" is always visible.
 */

import { describe, expect, it } from "vitest";
import {
  AC3Solver,
  DEEP_TIERS,
  DeepFiller,
  DictionaryIndex,
  Filler,
  defaultTranspositionSize,
} from "../src/index";
import type { DeepResult, GridCell, Placement } from "../src/index";
import {
  gridAc3CleanButUnfillable,
  gridAc3Dead,
  gridCapTruncated,
  gridExhaustedButBudgetCut,
  gridSolvable3x3,
} from "./helpers/grids";
import type { GridFixture } from "./helpers/grids";

/**
 * The v3 proof rule: `proof` is computed only for an unsolved result whose
 * `reason === "exhausted"`, and is `"absolute"` iff nothing was truncated.
 *
 * Rationale baked into the assertion: by the precedence rule, a non-`budget`
 * verdict means no node/clock/`shouldStop` cut ever fired, so a finite node
 * *allowance* in `bounds.maxNodes` is irrelevant — only actual candidate-list
 * truncation weakens the proof. It is `null` for `solved`, `dead-end` and
 * `budget`.
 */
function expectProofFollowsV3Rule(result: DeepResult): void {
  if (result.status !== "unsolved" || result.reason !== "exhausted") {
    expect(result.proof).toBeNull();
    return;
  }
  expect(result.proof).toBe(result.bounds.truncated ? "relative" : "absolute");
}

/**
 * Resolve `result.tier.index` against the ladder that ran and return the
 * 0-based index of the rung the verdict came from. The spec does not pin
 * 0-based vs 1-based, so this accepts either convention (the implementation
 * documents 0-based; `AnytimeFiller.verdict` uses 1-based) but still asserts
 * that the index *identifies the rung whose cap is reported*.
 */
function verdictTierIndex(
  ladder: readonly number[],
  tier: { index: number; maxCandidates: number }
): number {
  const expected = ladder.indexOf(tier.maxCandidates);
  expect(expected).toBeGreaterThanOrEqual(0);
  expect([expected, expected + 1]).toContain(tier.index);
  return expected;
}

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

/** Assert a fill really completes the grid, and that AC-3 agrees. */
function expectValidFill(fixture: GridFixture, placements: Placement[]): void {
  const filled = fillInto(fixture.cells, placements);
  for (const row of filled) {
    for (const cell of row) {
      if (!cell.definition) expect(cell.text).toHaveLength(1);
    }
  }
  for (const slot of fixture.slots) {
    const word = slot.cells.map(({ x, y }) => filled[y][x].text).join("");
    expect(fixture.words).toContain(word);
  }
  const solver = new AC3Solver(new DictionaryIndex(fixture.words));
  solver.buildGraph(filled, fixture.slots);
  expect(solver.solve().hasDeadEnd).toBe(false);
}

function expectSameDeepResult(actual: DeepResult, expected: DeepResult): void {
  expect(actual.status).toBe(expected.status);
  expect(actual.reason).toBe(expected.reason);
  expect(actual.proof).toBe(expected.proof);
  expect(actual.nodes).toBe(expected.nodes);
  expect(actual.tier).toEqual(expected.tier);
  expect(actual.bounds.maxCandidates).toBe(expected.bounds.maxCandidates);
  expect(actual.bounds.maxNodes).toBe(expected.bounds.maxNodes);
  expect(actual.bounds.truncated).toBe(expected.bounds.truncated);
  expect(actual.deadSlots).toEqual(expected.deadSlots);
  expect(actual.blockedCells).toEqual(expected.blockedCells);
  expect(actual.placements).toEqual(expected.placements);
}

describe("DeepFiller: ladder shape", () => {
  it("DEEP_TIERS widens strictly and ends on the complete (Infinity) rung", () => {
    expect(DEEP_TIERS.length).toBeGreaterThanOrEqual(2);
    expect(DEEP_TIERS[DEEP_TIERS.length - 1]).toBe(Infinity);
    for (let i = 0; i < DEEP_TIERS.length; i++) {
      expect(DEEP_TIERS[i]).toBeGreaterThan(0);
      if (i > 0) expect(DEEP_TIERS[i]).toBeGreaterThan(DEEP_TIERS[i - 1]);
    }
  });
});

describe("DeepFiller: verdicts and escalation", () => {
  it("escalates past a truncated tier to a complete tier and reports the verdict rung", () => {
    const ladder = [2, Infinity] as const;
    const dict = new DictionaryIndex(gridCapTruncated().words);

    const f = gridCapTruncated();
    const solved = new DeepFiller(dict).search(f.cells, f.slots, { tiers: ladder });
    expect(solved.status).toBe("solved");
    expect(solved.reason).toBeNull();
    expect(solved.proof).toBeNull();
    expect(verdictTierIndex(ladder, solved.tier)).toBe(1); // the complete rung
    expect(solved.tier.maxCandidates).toBe(Infinity);
    expect(solved.bounds.maxCandidates).toBe(Infinity); // bounds of that rung
    expect(solved.bounds.truncated).toBe(false);
    expectValidFill(gridCapTruncated(), solved.placements);

    // Mirror: the truncated rung alone is not a verdict, only a relative proof.
    const only = new DeepFiller(dict).search(gridCapTruncated().cells, gridCapTruncated().slots, {
      tiers: [2],
    });
    expect(only.status).toBe("unsolved");
    if (only.status !== "unsolved") return;
    expect(only.reason).toBe("exhausted");
    expect(only.proof).toBe("relative"); // truncated → never "absolute"
    expect(only.bounds.truncated).toBe(true);
    expect(only.bounds.maxCandidates).toBe(2);
    expect(only.tier.maxCandidates).toBe(2);
  });

  it("ends the ladder on a solved first tier (a verdict, not a quality search)", () => {
    const f = gridSolvable3x3();
    const solved = new DeepFiller(new DictionaryIndex(f.words)).search(f.cells, f.slots);
    expect(solved.status).toBe("solved");
    expect(solved.reason).toBeNull();
    expect(solved.proof).toBeNull();
    expectValidFill(gridSolvable3x3(), solved.placements);
  });

  it("ends the ladder on an untruncated exhaustion and proves it absolutely when uncapped", () => {
    const ladder = [Infinity] as const;
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);

    const result = new DeepFiller(dict).search(f.cells, f.slots, { tiers: ladder });
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("exhausted");
    expect(result.proof).toBe("absolute"); // both caps Infinity, nothing truncated
    expect(result.bounds.truncated).toBe(false);
    expect(result.bounds.maxCandidates).toBe(Infinity);
    expect(result.bounds.maxNodes).toBe(Infinity);
    expect(result.tier.maxCandidates).toBe(Infinity);
    expect(verdictTierIndex(ladder, result.tier)).toBe(0);
    expectProofFollowsV3Rule(result);

    // It also ends the ladder at the *first* rung that yields an untruncated
    // exhaustion: a wider rung queued behind does not get run.
    const wideLadder = [40, Infinity] as const;
    const first = new DeepFiller(dict).search(f.cells, f.slots, { tiers: wideLadder });
    expect(first.reason).toBe("exhausted");
    expect(verdictTierIndex(wideLadder, first.tier)).toBe(0);
    expect(first.tier.maxCandidates).toBe(40);
  });

  it("proves the default ladder's complete search absolutely (v3: finite allowance is not truncation)", () => {
    const f = gridAc3CleanButUnfillable();
    const result = new DeepFiller(new DictionaryIndex(f.words)).search(f.cells, f.slots);

    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("exhausted");
    // Domains hold 2 words, so even the narrowest default rung cannot truncate:
    // this is a genuinely complete search, and the finite node *allowance* of a
    // narrow rung must not downgrade it to a relative proof (v3 explicitly
    // rejects v2's `maxNodes === Infinity` clause here).
    expect(result.bounds.truncated).toBe(false);
    expect(result.proof).toBe("absolute");
    expect(result.bounds.maxCandidates).toBe(result.tier.maxCandidates);
    expectProofFollowsV3Rule(result);
  });

  it("an untruncated candidate cap does not weaken the proof", () => {
    const f = gridAc3CleanButUnfillable();
    // Every slot holds 2 candidates, so a cap of 40 can never bind — but it is
    // configured, and a v1 "absolute needs maxCandidates === Infinity" reading
    // would wrongly downgrade this fully explored tree to a relative proof.
    const result = new DeepFiller(new DictionaryIndex(f.words)).search(f.cells, f.slots, {
      tiers: [40],
    });
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("exhausted");
    expect(result.bounds.maxCandidates).toBe(40); // a cap was configured…
    expect(result.bounds.truncated).toBe(false); // …and never truncated
    expect(result.proof).toBe("absolute"); // so the tree really was explored
  });

  it("a node-budget cut is budget with no proof, on a grid that exhausts without one", () => {
    const dict = new DictionaryIndex(gridExhaustedButBudgetCut().words);
    const run = (options: { tiers?: readonly number[]; maxNodes: number }) => {
      const f = gridExhaustedButBudgetCut();
      return new DeepFiller(dict).search(f.cells, f.slots, options);
    };

    const defaultLadder = run({ maxNodes: 1 });
    expect(defaultLadder.status).toBe("unsolved");
    expect(defaultLadder.reason).toBe("budget");
    expect(defaultLadder.proof).toBeNull();
    expect(defaultLadder.nodes).toBeLessThanOrEqual(1);
    expect(defaultLadder.bounds.maxNodes).toBeLessThanOrEqual(1);

    // Unambiguous single-rung form: one rung, one node, one answer.
    const single = run({ tiers: [Infinity], maxNodes: 1 });
    expect(single.status).toBe("unsolved");
    expect(single.reason).toBe("budget");
    expect(single.proof).toBeNull();
    expect(single.nodes).toBe(1);
    expect(single.bounds.maxNodes).toBe(1);
    expect(single.bounds.maxCandidates).toBe(Infinity);

    // A zero budget cuts deterministically and proves nothing.
    const zero = run({ tiers: [Infinity], maxNodes: 0 });
    expect(zero.status).toBe("unsolved");
    expect(zero.reason).toBe("budget");
    expect(zero.proof).toBeNull();
    expect(zero.nodes).toBe(0);
  });

  it("ends the ladder on the first rung that returns a root dead-end", () => {
    // v3: a root dead-end is a cap-independent verdict, so the ladder must stop
    // at the rung that produced it and report *that* rung — escalating would
    // spend the remaining budget to learn nothing.
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);

    const ladder = [2, Infinity] as const;
    const result = new DeepFiller(dict).search(f.cells, f.slots, { tiers: ladder });
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("dead-end");
    expect(result.proof).toBeNull(); // a verdict, but not a completeness proof
    expect(result.nodes).toBe(0);
    expect(result.deadSlots).toContain(0);
    expect(result.blockedCells).toHaveLength(4);
    expect(verdictTierIndex(ladder, result.tier)).toBe(0); // the first rung
    expect(result.tier.maxCandidates).toBe(2);
    expect(result.bounds.maxCandidates).toBe(2);

    const defaults = new DeepFiller(dict).search(f.cells, f.slots);
    expect(defaults.reason).toBe("dead-end");
    expect(defaults.tier.maxCandidates).toBe(DEEP_TIERS[0]);
  });

  it("shares a stop request across the ladder and reports a budget cut", () => {
    const f = gridSolvable3x3();
    const dict = new DictionaryIndex(f.words);
    for (const tiers of [undefined, [2, Infinity] as const]) {
      const result = new DeepFiller(dict).search(f.cells, f.slots, {
        tiers,
        shouldStop: () => true,
      });
      expect(result.status).toBe("unsolved");
      expect(result.reason).toBe("budget"); // interrupted → inconclusive
      expect(result.proof).toBeNull();
      expect(result.nodes).toBe(0);
    }
  });
});

describe("DeepFiller: parity with Filler", () => {
  it("agrees with Filler on every fixture at identical bounds", () => {
    const factories = [
      gridSolvable3x3,
      gridAc3Dead,
      gridAc3CleanButUnfillable,
      gridExhaustedButBudgetCut,
      gridCapTruncated,
    ];

    for (const factory of factories) {
      const f = factory();
      const dict = new DictionaryIndex(f.words);
      const filler = new Filler(dict).fill(f.cells, f.slots, {
        maxCandidates: Infinity,
        maxNodes: Infinity,
      });
      const deep = new DeepFiller(dict).search(f.cells, f.slots, { tiers: [Infinity] });

      expect(deep.status).toBe(filler.status);
      expect(deep.nodes).toBe(filler.nodes);
      if (filler.status === "unsolved") {
        expect(deep.status).toBe("unsolved");
        if (deep.status !== "unsolved") return;
        expect(deep.reason).toBe(filler.reason);
        expect(deep.deadSlots).toEqual(filler.deadSlots);
        expect(deep.blockedCells).toEqual(filler.blockedCells);
        expect(deep.proof).toBe(filler.reason === "exhausted" ? "absolute" : null);
        expectProofFollowsV3Rule(deep);
      } else {
        expect(deep.status).toBe("solved");
        if (deep.status !== "solved" || filler.status !== "solved") return;
        expectValidFill(factory(), deep.placements);
        expectValidFill(factory(), filler.placements);
      }
    }
  });
});

describe("DeepFiller: determinism", () => {
  it("returns identical results under a node budget", () => {
    const dict = new DictionaryIndex(gridExhaustedButBudgetCut().words);
    const run = () =>
      new DeepFiller(dict).search(
        gridExhaustedButBudgetCut().cells,
        gridExhaustedButBudgetCut().slots,
        { maxNodes: 1 }
      );
    const a = run();
    const b = run();
    expectSameDeepResult(b, a);
    expect(a.reason).toBe("budget");
  });

  it("returns identical results on a multi-tier ladder", () => {
    const dict = new DictionaryIndex(gridCapTruncated().words);
    const run = () =>
      new DeepFiller(dict).search(gridCapTruncated().cells, gridCapTruncated().slots, {
        tiers: [1, 2, Infinity],
        maxNodes: 5_000,
      });
    const a = run();
    const b = run();
    expectSameDeepResult(b, a);
    // The rungs share one node budget: no rung may overspend it.
    expect(a.nodes).toBeLessThanOrEqual(5_000);
    // With these bounds the ladder reaches a verdict rather than running dry:
    // a "budget" here would mean the node split starved the complete rung.
    expect(a.reason).not.toBe("budget");
  });
});

describe("defaultTranspositionSize", () => {
  it("is monotonic in slot count, floored and bounded", () => {
    const sizes = [0, 1, 2, 5, 10, 50, 200, 1000].map((n) => defaultTranspositionSize(n));
    for (const size of sizes) {
      expect(Number.isInteger(size)).toBe(true);
      expect(Number.isFinite(size)).toBe(true);
      expect(size).toBeGreaterThanOrEqual(4096); // floor: the old fixed FIFO
      expect(size).toBeLessThanOrEqual(4 * 1024 * 1024); // memory-sane ceiling
    }
    for (let i = 1; i < sizes.length; i++) {
      expect(sizes[i]).toBeGreaterThanOrEqual(sizes[i - 1]);
    }
    // Huge grids must clamp, not allocate without bound.
    const huge = defaultTranspositionSize(1_000_000);
    expect(huge).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(huge).toBeGreaterThanOrEqual(sizes[sizes.length - 1]);
  });
});
