/**
 * Phase 1 (anytime surface) contract tests — `AnytimeResult.reason` / `nodes` /
 * `verdict` / `bounds` (unsolved branch only).
 *
 * Contract: `.agents/tmp/solver-completeness-spec.md` §"Phase 1 — status
 * contract" (anytime sub-section, amendment v3: `reason` is `null` for a solved
 * result) plus the epistemic rules of §"Non-negotiable semantics".
 *
 * `verdict` answers "which tier produced this answer"; without it an anytime
 * result cannot be turned into an honest proof claim, and a refused (cut)
 * ladder must have no verdict at all. An *unsolved* result also carries the
 * `bounds` of that rung, because `reason: "exhausted"` alone cannot distinguish
 * an absolute exhaustion from one that rests on a truncated candidate list —
 * and that distinction is exactly what stops a relative claim from being shown
 * as "dead end".
 *
 * Aggregate precedence: the first *conclusive* rung (`dead-end`, or `exhausted`
 * with `bounds.truncated === false`) wins and is never overwritten by a later
 * `budget` cut, and its `deadSlots`/`blockedCells` witness is reported with it —
 * so `reason`, `verdict`, `bounds` and the witness cannot disagree.
 *
 * Deterministic: `tiers`, `maxNodes` and `shouldStop` only — never wall clock —
 * with one exception: `timeBudgetMs: 0` is a deterministic pre-first-rung cut
 * (its own test pins five identical runs).
 */

import { describe, expect, it } from "vitest";
import { AnytimeFiller, DictionaryIndex, Filler } from "../src/index";
import type { AnytimeOptions, AnytimeResult, FillBounds } from "../src/index";
import {
  gridAc3CleanButUnfillable,
  gridAc3Dead,
  gridCapTruncated,
  gridExhaustedButBudgetCut,
  gridSolvable3x3,
} from "./helpers/grids";

/** Compare a `FillBounds` field by field (`JSON.stringify` turns `Infinity` into `null`). */
function expectBounds(bounds: FillBounds, expected: FillBounds): void {
  expect(bounds.maxCandidates).toBe(expected.maxCandidates);
  expect(bounds.maxNodes).toBe(expected.maxNodes);
  expect(bounds.truncated).toBe(expected.truncated);
}

/**
 * The documented verdict invariant: a non-null `verdict` means the run
 * *concluded* — it found a fill, or a rung returned `dead-end` / an untruncated
 * `exhausted`. A truncated exhaustion and any `budget` cut leave it `null`, so a
 * consumer may read `verdict !== null` as "this answer is a verdict".
 */
function expectVerdictInvariant(result: AnytimeResult): void {
  let concluded: boolean;
  if (result.status === "solved") {
    concluded = true;
  } else {
    concluded =
      result.reason === "dead-end" ||
      (result.reason === "exhausted" && !result.bounds.truncated);
  }
  expect(result.verdict !== null).toBe(concluded);
}

describe("AnytimeFiller: verdict and reason", () => {
  it("names the tier that produced the fill, with no reason on a solved result", () => {
    const dict = new DictionaryIndex(gridCapTruncated().words);
    const f = gridCapTruncated();
    const result = new AnytimeFiller(dict).search(f.cells, f.slots, {
      tiers: [2, Infinity],
    });

    expect(result.status).toBe("solved");
    if (result.status !== "solved") return;
    // 1-based tier index, as the progress callback already uses.
    expect(result.verdict).toEqual({ tier: 2, maxCandidates: Infinity });
    expect(result.nodes).toBeGreaterThan(0);
    // v3: a solved result carries no reason — the fill is the verdict.
    expect(result.reason).toBeNull();
  });

  it("keeps a solved result's reason null under the default ladder", () => {
    const f = gridSolvable3x3();
    const result = new AnytimeFiller(new DictionaryIndex(f.words)).search(f.cells, f.slots);
    expect(result.status).toBe("solved");
    if (result.status !== "solved") return;
    expect(result.reason).toBeNull();
    expect(result.nodes).toBeGreaterThan(0);
    expect(result.verdict).not.toBeNull();
    expect(result.verdict?.tier).toBe(1); // the first tier can already fill this grid
  });

  it("reports verdict and reason on a proven-unfillable grid", () => {
    const dict = new DictionaryIndex(gridExhaustedButBudgetCut().words);
    const result = new AnytimeFiller(dict).search(
      gridExhaustedButBudgetCut().cells,
      gridExhaustedButBudgetCut().slots,
      { tiers: [Infinity] }
    );

    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("exhausted"); // a verdict, not a cut
    expect(result.verdict).toEqual({ tier: 1, maxCandidates: Infinity });
    expect(result.nodes).toBeGreaterThanOrEqual(1);
    expect(result.deadSlots.length).toBeGreaterThan(0); // the search's witness
  });

  it("names the tier of a dead-end verdict", () => {
    const f = gridAc3Dead();
    const result = new AnytimeFiller(new DictionaryIndex(f.words)).search(f.cells, f.slots, {
      tiers: [Infinity],
    });
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("dead-end");
    expect(result.verdict).toEqual({ tier: 1, maxCandidates: Infinity });
    expect(result.deadSlots).toContain(0);
  });

  it("sums nodes across the tiers that ran", () => {
    const dict = new DictionaryIndex(gridCapTruncated().words);
    const run = (tiers: number[]) => {
      const f = gridCapTruncated();
      return new AnytimeFiller(dict).search(f.cells, f.slots, { tiers });
    };

    const shallow = run([2]);
    const complete = run([Infinity]);
    const both = run([2, Infinity]);

    expect(shallow.status).toBe("unsolved"); // cap 2 cannot reach the fill
    expect(complete.status).toBe("solved");
    expect(both.status).toBe("solved");
    // Each tier restarts the search with its own cap, so the totals add up.
    expect(both.nodes).toBe(shallow.nodes + complete.nodes);
  });
});

describe("AnytimeFiller: a cut is not a verdict", () => {
  it("has no verdict when the whole ladder is cut before any tier finishes", () => {
    const f = gridSolvable3x3();
    const result = new AnytimeFiller(new DictionaryIndex(f.words)).search(f.cells, f.slots, {
      tiers: [5, 10],
      shouldStop: () => true,
    });

    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("budget"); // inconclusive
    expect(result.verdict).toBeNull(); // NOT { tier: 0, ... }
    expect(result.nodes).toBe(0);
  });

  it("carries no evidence for a cut (empty arrays, zero quality, no solution streamed)", () => {
    const f = gridSolvable3x3();
    let solutions = 0;
    const result = new AnytimeFiller(new DictionaryIndex(f.words)).search(f.cells, f.slots, {
      tiers: [5, 10],
      shouldStop: () => true,
      onSolution: () => {
        solutions++;
      },
    });

    expect(result.status).toBe("unsolved");
    expect(result.placements).toHaveLength(0);
    expect(result.deadSlots).toHaveLength(0);
    expect(result.blockedCells).toHaveLength(0);
    expect(result.quality).toBe(0);
    expect(solutions).toBe(0);
  });

  it("a node-budget cut mid-ladder is budget with no verdict", () => {
    const dict = new DictionaryIndex(gridExhaustedButBudgetCut().words);
    const result = new AnytimeFiller(dict).search(
      gridExhaustedButBudgetCut().cells,
      gridExhaustedButBudgetCut().slots,
      { tiers: [Infinity], maxNodes: 1 }
    );

    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("budget");
    expect(result.verdict).toBeNull();
    expect(result.nodes).toBeLessThanOrEqual(1);
  });
});

describe("AnytimeFiller: bounds scope of an unsolved answer", () => {
  it("reports the caps the answer was actually read under", () => {
    const capDict = new DictionaryIndex(gridCapTruncated().words);
    const runCap = (options: AnytimeOptions) =>
      new AnytimeFiller(capDict).search(
        gridCapTruncated().cells,
        gridCapTruncated().slots,
        options
      );

    // A custom ladder whose first rung states a (relative) answer: the bounds
    // are that rung's caps, and the rung leaves `verdict` null because a
    // truncated exhaustion is not conclusive.
    const truncated = runCap({ tiers: [1, 2] });
    expect(truncated.status).toBe("unsolved");
    if (truncated.status !== "unsolved") return;
    expect(truncated.reason).toBe("exhausted");
    expect(truncated.verdict).toBeNull(); // truncated ⇒ no verdict
    expect(truncated.bounds.maxCandidates).toBe(1);
    expectBounds(truncated.bounds, {
      maxCandidates: 1,
      maxNodes: Infinity,
      truncated: true,
    });

    // Unfillable grid, complete rung: conclusive, so the verdict names it and
    // the bounds are its caps.
    const clean = gridAc3CleanButUnfillable();
    const cleanResult = new AnytimeFiller(
      new DictionaryIndex(clean.words)
    ).search(clean.cells, clean.slots, { tiers: [Infinity] });
    expect(cleanResult.status).toBe("unsolved");
    if (cleanResult.status !== "unsolved") return;
    expect(cleanResult.reason).toBe("exhausted");
    expect(cleanResult.verdict).toEqual({ tier: 1, maxCandidates: Infinity });
    expect(cleanResult.bounds.maxCandidates).toBe(
      cleanResult.verdict?.maxCandidates
    );
    expectBounds(cleanResult.bounds, {
      maxCandidates: Infinity,
      maxNodes: Infinity,
      truncated: false,
    });

    // Here rung 1 states a truncated (relative) answer and rung 2 is then cut
    // by the node budget. `bounds` still describes the rung that stated the
    // answer (cap 2, truncated), not the cut rung (Infinity, untruncated), and
    // neither rung concluded, so `verdict` is null.
    const mixed = runCap({ tiers: [2, Infinity], maxNodes: 1 });
    expect(mixed.status).toBe("unsolved");
    if (mixed.status !== "unsolved") return;
    expect(mixed.verdict).toBeNull();
    expect(mixed.bounds.maxCandidates).toBe(2);
    expect(mixed.bounds.maxNodes).toBe(1);
    expect(mixed.bounds.truncated).toBe(true);
  });

  it("distinguishes an absolute exhaustion from a candidate-cap-relative one", () => {
    // `reason: "exhausted"` is the same string in both cases; only `bounds` can
    // tell a consumer that the second one is "no fill up to N candidates".
    const capDict = new DictionaryIndex(gridCapTruncated().words);
    const relative = new AnytimeFiller(capDict).search(
      gridCapTruncated().cells,
      gridCapTruncated().slots,
      { tiers: [1, 2] }
    );
    expect(relative.status).toBe("unsolved");
    if (relative.status !== "unsolved") return;
    expect(relative.reason).toBe("exhausted");
    expect(relative.bounds.truncated).toBe(true); // relative only
    expect(relative.bounds.maxCandidates).toBe(1);

    const clean = gridAc3CleanButUnfillable();
    const absolute = new AnytimeFiller(new DictionaryIndex(clean.words)).search(
      clean.cells,
      clean.slots,
      { tiers: [Infinity] }
    );
    expect(absolute.status).toBe("unsolved");
    if (absolute.status !== "unsolved") return;
    expect(absolute.reason).toBe("exhausted");
    expect(absolute.bounds.truncated).toBe(false); // the absolute claim
    expect(absolute.bounds.maxCandidates).toBe(Infinity);
  });

  it("reports the cut rung's bounds and proves nothing when the budget runs out", () => {
    const dict = new DictionaryIndex(gridExhaustedButBudgetCut().words);

    // A rung ran and was cut: bounds describe that cut rung exactly.
    const cut = new AnytimeFiller(dict).search(
      gridExhaustedButBudgetCut().cells,
      gridExhaustedButBudgetCut().slots,
      { tiers: [Infinity], maxNodes: 1 }
    );
    expect(cut.status).toBe("unsolved");
    if (cut.status !== "unsolved") return;
    expect(cut.reason).toBe("budget");
    expect(cut.verdict).toBeNull();
    expect(cut.nodes).toBe(1);
    expectBounds(cut.bounds, {
      maxCandidates: Infinity,
      maxNodes: 1,
      truncated: false,
    });
    expect(cut.placements).toHaveLength(0);

    // Zero budget: the ladder is cut before any rung can spend a node. The
    // bounds name the rung the ladder would have started with — `tiers[0]` —
    // and nothing was truncated.
    const zero = new AnytimeFiller(dict).search(
      gridExhaustedButBudgetCut().cells,
      gridExhaustedButBudgetCut().slots,
      { tiers: [5, 10], maxNodes: 0 }
    );
    expect(zero.status).toBe("unsolved");
    if (zero.status !== "unsolved") return;
    expect(zero.reason).toBe("budget");
    expect(zero.verdict).toBeNull();
    expect(zero.nodes).toBe(0);
    expect(zero.bounds.maxNodes).toBe(0);
    expect(zero.bounds.truncated).toBe(false);
    expect(zero.bounds.maxCandidates).toBe(5); // tiers[0]

    // Same convention when the first cap is the complete one.
    const zeroComplete = new AnytimeFiller(dict).search(
      gridExhaustedButBudgetCut().cells,
      gridExhaustedButBudgetCut().slots,
      { tiers: [Infinity], maxNodes: 0 }
    );
    expect(zeroComplete.status).toBe("unsolved");
    if (zeroComplete.status !== "unsolved") return;
    expect(zeroComplete.reason).toBe("budget");
    expect(zeroComplete.verdict).toBeNull();
    expect(zeroComplete.bounds.maxCandidates).toBe(Infinity); // tiers[0]
    expect(zeroComplete.bounds.maxNodes).toBe(0);
    expect(zeroComplete.bounds.truncated).toBe(false);

    // An external stop before any rung starts behaves the same way.
    const stopped = new AnytimeFiller(
      new DictionaryIndex(gridSolvable3x3().words)
    ).search(gridSolvable3x3().cells, gridSolvable3x3().slots, {
      tiers: [5, 10],
      shouldStop: () => true,
    });
    expect(stopped.status).toBe("unsolved");
    if (stopped.status !== "unsolved") return;
    expect(stopped.reason).toBe("budget");
    expect(stopped.verdict).toBeNull();
    expect(stopped.bounds.maxNodes).toBe(Infinity);
    expect(stopped.bounds.truncated).toBe(false);
    expect(stopped.bounds.maxCandidates).toBe(5); // tiers[0]
  });

  it("has no bounds key on a solved result (consumers switch on status)", () => {
    const capDict = new DictionaryIndex(gridCapTruncated().words);
    for (const options of [{ tiers: [Infinity] }, { tiers: [2, Infinity] }]) {
      const solved = new AnytimeFiller(capDict).search(
        gridCapTruncated().cells,
        gridCapTruncated().slots,
        options
      );
      expect(solved.status).toBe("solved");
      expect("bounds" in solved).toBe(false);
      expect(Object.keys(solved)).not.toContain("bounds");
    }

    const solvable = gridSolvable3x3();
    const defaults = new AnytimeFiller(
      new DictionaryIndex(solvable.words)
    ).search(solvable.cells, solvable.slots);
    expect(defaults.status).toBe("solved");
    expect("bounds" in defaults).toBe(false);
  });

  it("is deterministic, bounds included", () => {
    const capDict = new DictionaryIndex(gridCapTruncated().words);
    const clean = gridAc3CleanButUnfillable();

    const cases: {
      dict: DictionaryIndex;
      fixture: typeof clean;
      options: AnytimeOptions;
    }[] = [
      { dict: capDict, fixture: gridCapTruncated(), options: { tiers: [1, 2] } },
      {
        dict: new DictionaryIndex(clean.words),
        fixture: clean,
        options: { tiers: [Infinity] },
      },
    ];

    for (const { dict, fixture, options } of cases) {
      const a = new AnytimeFiller(dict).search(fixture.cells, fixture.slots, options);
      const b = new AnytimeFiller(dict).search(fixture.cells, fixture.slots, options);
      expect(b.status).toBe(a.status);
      expect(b.reason).toBe(a.reason);
      expect(b.nodes).toBe(a.nodes);
      expect(b.verdict).toEqual(a.verdict);
      expect(a.status).toBe("unsolved");
      if (a.status !== "unsolved" || b.status !== "unsolved") return;
      expectBounds(b.bounds, a.bounds);
      expect(b.deadSlots).toEqual(a.deadSlots);
      expect(b.blockedCells).toEqual(a.blockedCells);
    }

    const budgetDict = new DictionaryIndex(gridExhaustedButBudgetCut().words);
    const runCut = () =>
      new AnytimeFiller(budgetDict).search(
        gridExhaustedButBudgetCut().cells,
        gridExhaustedButBudgetCut().slots,
        { tiers: [Infinity], maxNodes: 1 }
      );
    const c1 = runCut();
    const c2 = runCut();
    expect(c2.reason).toBe(c1.reason);
    expect(c2.nodes).toBe(c1.nodes);
    expect(c1.status).toBe("unsolved");
    if (c1.status !== "unsolved" || c2.status !== "unsolved") return;
    expectBounds(c2.bounds, c1.bounds);
  });

  it("cuts deterministically at timeBudgetMs: 0, on every run", () => {
    // The one sanctioned wall-clock use: a zero budget is a cut *before* any
    // rung (`>=` the deadline), so it can never depend on how much time a tier
    // happened to spend. Five consecutive runs must be identical — previously
    // a later run could let a tier start and commit nodes.
    const dict = new DictionaryIndex(gridSolvable3x3().words);
    const runs = Array.from({ length: 5 }, () =>
      new AnytimeFiller(dict).search(gridSolvable3x3().cells, gridSolvable3x3().slots, {
        tiers: [Infinity],
        timeBudgetMs: 0,
      })
    );
    const first = runs[0];
    for (const run of runs) {
      expect(run.status).toBe("unsolved");
      if (run.status !== "unsolved") return;
      expect(run.reason).toBe("budget");
      expect(run.nodes).toBe(0);
      expect(run.verdict).toBeNull();
      expect(run.placements).toHaveLength(0);
      // No rung ran: bounds name the rung the ladder would have started with.
      expectBounds(run.bounds, {
        maxCandidates: Infinity, // tiers[0]
        maxNodes: Infinity,
        truncated: false,
      });
    }
    expect(first.status).toBe("unsolved");
    if (first.status !== "unsolved") return;
    for (const run of runs) {
      expect(run.status).toBe(first.status);
      if (run.status !== "unsolved") return;
      expectBounds(run.bounds, first.bounds);
    }
  });
});

describe("AnytimeFiller: aggregate reason precedence", () => {
  it("reports the conclusive rung's answer instead of a later cut", () => {
    // Rung 1 (cap 2) exhausts with an untruncated candidate list — conclusive.
    // Rung 2 (complete cap) then runs out of the shared node budget — a cut.
    // The verdict must stay rung 1's `exhausted`; reporting the cut would turn
    // a proof into "couldn't tell".
    const dict = new DictionaryIndex(gridExhaustedButBudgetCut().words);
    const run = () =>
      new AnytimeFiller(dict).search(
        gridExhaustedButBudgetCut().cells,
        gridExhaustedButBudgetCut().slots,
        { tiers: [2, Infinity], maxNodes: 2 }
      );
    const result = run();

    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("exhausted"); // not the later cut's "budget"
    expect(result.verdict).toEqual({ tier: 1, maxCandidates: 2 });
    expectBounds(result.bounds, {
      maxCandidates: 2,
      maxNodes: 2,
      truncated: false,
    });

    // The witness belongs to the conclusive rung, not to the cut rung (which
    // reported none), so reason, verdict and witness cannot disagree.
    const rung1 = new Filler(dict).fill(
      gridExhaustedButBudgetCut().cells,
      gridExhaustedButBudgetCut().slots,
      { maxCandidates: 2, maxNodes: 2 }
    );
    expect(rung1.status).toBe("unsolved");
    if (rung1.status !== "unsolved") return;
    expect(rung1.reason).toBe("exhausted");
    expect(result.deadSlots.length).toBeGreaterThan(0);
    expect(result.deadSlots).toEqual(rung1.deadSlots);
    expect(result.blockedCells).toEqual(rung1.blockedCells);

    // `nodes` still sums every rung that ran: the conclusive one plus the cut.
    const cutRung = new Filler(dict).fill(
      gridExhaustedButBudgetCut().cells,
      gridExhaustedButBudgetCut().slots,
      { maxCandidates: Infinity, maxNodes: 1 }
    );
    expect(result.nodes).toBe(rung1.nodes + cutRung.nodes);
  });

  it("keeps a dead-end rung as the reported verdict over a wider rung", () => {
    const dead = gridAc3Dead();
    const result = new AnytimeFiller(new DictionaryIndex(dead.words)).search(
      dead.cells,
      dead.slots,
      { tiers: [2, Infinity] }
    );
    expect(result.status).toBe("unsolved");
    if (result.status !== "unsolved") return;
    expect(result.reason).toBe("dead-end");
    expect(result.verdict).toEqual({ tier: 1, maxCandidates: 2 }); // first rung
    expect(result.bounds.maxCandidates).toBe(2);
    expect(result.deadSlots).toContain(0);
    expect(result.blockedCells).toHaveLength(4);
  });

  it("does not promote a truncated rung to conclusive because a later rung is cut", () => {
    // Rung 1 (cap 2 of a 3-candidate grid) exhausts only *relative* to the cap,
    // so it is not a verdict; the cut on rung 2 leaves the answer inconclusive.
    const dict = new DictionaryIndex(gridCapTruncated().words);
    for (const maxNodes of [1, 2]) {
      const result = new AnytimeFiller(dict).search(
        gridCapTruncated().cells,
        gridCapTruncated().slots,
        { tiers: [2, Infinity], maxNodes }
      );
      expect(result.status).toBe("unsolved");
      if (result.status !== "unsolved") return;
      expect(result.reason).toBe("budget"); // the truncated rung is not conclusive
      expect(result.bounds.truncated).toBe(true); // and the scope says why
      expect(result.bounds.maxCandidates).toBe(2); // the rung that ran out wide
      expect(result.verdict).toBeNull(); // truncated ⇒ not a verdict
      expectVerdictInvariant(result);
    }
  });
});

describe("AnytimeFiller: the verdict invariant", () => {
  it("sets verdict exactly when the run concluded", () => {
    // Documented contract: `verdict !== null` ⇒ the answer is a verdict. It is
    // set by a conclusive rung (`dead-end`, or `exhausted` with an untruncated
    // candidate list) or by the rung that found the fill — and never by a
    // truncated exhaustion or a `budget` cut.
    const capDict = new DictionaryIndex(gridCapTruncated().words);
    const budgetDict = new DictionaryIndex(gridExhaustedButBudgetCut().words);
    const clean = gridAc3CleanButUnfillable();
    const dead = gridAc3Dead();
    const solvable = gridSolvable3x3();

    // 1. Conclusive dead-end.
    const deadRun = new AnytimeFiller(new DictionaryIndex(dead.words)).search(
      dead.cells,
      dead.slots,
      { tiers: [Infinity] }
    );
    expectVerdictInvariant(deadRun);
    expect(deadRun.status).toBe("unsolved");
    if (deadRun.status !== "unsolved") return;
    expect(deadRun.reason).toBe("dead-end");
    expect(deadRun.verdict).toEqual({ tier: 1, maxCandidates: Infinity });

    // 2. Conclusive untruncated exhaustion.
    const cleanRun = new AnytimeFiller(new DictionaryIndex(clean.words)).search(
      clean.cells,
      clean.slots,
      { tiers: [Infinity] }
    );
    expectVerdictInvariant(cleanRun);
    expect(cleanRun.status).toBe("unsolved");
    if (cleanRun.status !== "unsolved") return;
    expect(cleanRun.reason).toBe("exhausted");
    expect(cleanRun.bounds.truncated).toBe(false);
    expect(cleanRun.verdict).toEqual({ tier: 1, maxCandidates: Infinity });

    // 3. Truncated exhaustion: `exhausted`, but no verdict.
    const truncatedRun = new AnytimeFiller(capDict).search(
      gridCapTruncated().cells,
      gridCapTruncated().slots,
      { tiers: [1, 2] }
    );
    expectVerdictInvariant(truncatedRun);
    expect(truncatedRun.status).toBe("unsolved");
    if (truncatedRun.status !== "unsolved") return;
    expect(truncatedRun.reason).toBe("exhausted");
    expect(truncatedRun.bounds.truncated).toBe(true);
    expect(truncatedRun.verdict).toBeNull();

    // 4. A pure node-budget cut: no verdict.
    const cutRun = new AnytimeFiller(budgetDict).search(
      gridExhaustedButBudgetCut().cells,
      gridExhaustedButBudgetCut().slots,
      { tiers: [Infinity], maxNodes: 1 }
    );
    expectVerdictInvariant(cutRun);
    expect(cutRun.status).toBe("unsolved");
    if (cutRun.status !== "unsolved") return;
    expect(cutRun.reason).toBe("budget");
    expect(cutRun.verdict).toBeNull();

    // 5. A whole-ladder cut before any rung ran: no verdict.
    const ladderCut = new AnytimeFiller(
      new DictionaryIndex(solvable.words)
    ).search(gridSolvable3x3().cells, gridSolvable3x3().slots, {
      tiers: [5, 10],
      shouldStop: () => true,
    });
    expectVerdictInvariant(ladderCut);
    expect(ladderCut.status).toBe("unsolved");
    if (ladderCut.status !== "unsolved") return;
    expect(ladderCut.reason).toBe("budget");
    expect(ladderCut.verdict).toBeNull();

    // 6. Solved: the verdict names the rung that found the fill.
    const solvedRun = new AnytimeFiller(capDict).search(
      gridCapTruncated().cells,
      gridCapTruncated().slots,
      { tiers: [Infinity] }
    );
    expectVerdictInvariant(solvedRun);
    expect(solvedRun.status).toBe("solved");
    expect(solvedRun.verdict).toEqual({ tier: 1, maxCandidates: Infinity });
  });
});
