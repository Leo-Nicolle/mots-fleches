/**
 * Phase 1 (anytime surface) contract tests — `AnytimeResult.reason` / `nodes` /
 * `verdict`.
 *
 * Contract: `.agents/tmp/solver-completeness-spec.md` §"Phase 1 — status
 * contract" (anytime sub-section, amendment v3: `reason` is `null` for a solved
 * result) plus the epistemic rules of §"Non-negotiable semantics".
 *
 * `verdict` answers "which tier produced this answer"; without it an anytime
 * result cannot be turned into an honest proof claim, and a refused (cut)
 * ladder must have no verdict at all. Deterministic: `tiers` and `shouldStop`
 * only, never wall clock.
 */

import { describe, expect, it } from "vitest";
import { AnytimeFiller, DictionaryIndex } from "../src/index";
import {
  gridAc3Dead,
  gridCapTruncated,
  gridExhaustedButBudgetCut,
  gridSolvable3x3,
} from "./helpers/grids";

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
