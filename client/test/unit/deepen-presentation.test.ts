import { describe, it, expect } from "vitest";
import { Grid } from "grid";
import { DictionaryIndex } from "auto-fill";
import type { FillBounds } from "auto-fill";
import { deepenGrid } from "../../src/worker/utils/theme";
import type { DeepenResult } from "../../src/worker/utils/theme";
import { deepenPresentation } from "../../src/worker/utils/deepen";

/**
 * Deepen runs on a **wall clock** and its anytime ladder also caps candidates
 * per tier, so an unsolved result is either a verdict the ladder reached or an
 * inconclusive cut (clock, or a truncated candidate list). The UI may only
 * render a verdict as a dead end (`solver-completeness.md` risk "UI copy").
 * This pins that decision, including the truncation case.
 */

const UNTRUNCATED: FillBounds = { maxCandidates: 640, maxNodes: Infinity, truncated: false };
const TRUNCATED: FillBounds = { maxCandidates: 1, maxNodes: Infinity, truncated: true };

function result(overrides: Partial<DeepenResult> = {}): DeepenResult {
  return {
    status: "unsolved",
    placements: [],
    deadSlots: [0, 2],
    quality: 0,
    reason: "exhausted",
    bounds: UNTRUNCATED,
    ...overrides,
  };
}

describe("deepenPresentation", () => {
  it("presents a solved deepen as solved", () => {
    expect(deepenPresentation(result({ status: "solved", reason: null }))).toBe("solved");
  });

  it("presents an un-truncated exhaustion as a dead end", () => {
    expect(deepenPresentation(result({ reason: "exhausted", bounds: UNTRUNCATED }))).toBe(
      "dead-end"
    );
  });

  it("presents a truncated exhaustion as a cut, never a dead end", () => {
    // `tiers: [1, 2]` on a fillable grid answers unsolved/exhausted without ever
    // widening: that proves "no fill up to 1 candidate per slot", not "no fill".
    expect(deepenPresentation(result({ reason: "exhausted", bounds: TRUNCATED }))).toBe("cut");
  });

  it("presents a root dead end as a dead end (cap-independent)", () => {
    expect(deepenPresentation(result({ reason: "dead-end", bounds: UNTRUNCATED }))).toBe(
      "dead-end"
    );
    // Truncation cannot turn a root inconsistency into a non-verdict.
    expect(deepenPresentation(result({ reason: "dead-end", bounds: TRUNCATED }))).toBe(
      "dead-end"
    );
  });

  it("never presents a budget cut as a dead end", () => {
    // The 5 s wall clock ran out: the grid may well be fillable.
    expect(deepenPresentation(result({ reason: "budget", bounds: TRUNCATED }))).toBe("cut");
    expect(deepenPresentation(result({ reason: "budget", bounds: UNTRUNCATED }))).toBe("cut");
  });

  it("presents an unsolved result with no bounds as a cut (unknown provenance)", () => {
    // Nothing is known about the caps it ran under, so no verdict may be shown.
    expect(deepenPresentation(result({ reason: "exhausted", bounds: undefined }))).toBe("cut");
    expect(deepenPresentation(result({ reason: "dead-end", bounds: undefined }))).toBe("cut");
    expect(deepenPresentation(result({ reason: "budget", bounds: undefined }))).toBe("cut");
  });

  it("treats a cut with dead slots as a cut, not as a witness verdict", () => {
    // `deadSlots` is only a witness on a cut; it must not upgrade the copy.
    expect(
      deepenPresentation(result({ reason: "budget", deadSlots: [1], bounds: UNTRUNCATED }))
    ).toBe("cut");
  });

  it("presents the anytime-fix aggregate shape (conclusive rung outranks a later cut)", () => {
    // `AnytimeFiller` now lets a conclusive rung (un-truncated exhaustion, or a
    // root dead-end) outrank a later `budget` cut, so an unsolved result can have
    // `reason: "exhausted"` together with a non-null `verdict` and the bounds of
    // that rung. Untruncated ⇒ the dead-end copy is reachable again; the same
    // verdict read under a truncated cap stays muted.
    const conclusive = result({ reason: "exhausted", bounds: UNTRUNCATED });
    expect(deepenPresentation(conclusive)).toBe("dead-end");
    expect(deepenPresentation({ ...conclusive, bounds: TRUNCATED })).toBe("cut");
  });
});

/** 3x3 with a definition cell in the middle: four crossing 3-letter slots. */
function crossGrid(): Grid {
  const grid = new Grid(3, 3);
  grid.cells[1][1].definition = true;
  return grid;
}

function runDeepen(
  dict: DictionaryIndex,
  grid: Grid,
  shouldStop?: () => boolean
): DeepenResult {
  return deepenGrid(
    dict,
    null,
    JSON.stringify(grid.serialize()),
    null,
    50,
    2000,
    () => undefined,
    () => undefined,
    shouldStop
  );
}

describe("deepenGrid bounds (end to end)", () => {
  it("carries real bounds and presents a genuine dead end through the real filler", () => {
    // CAT cannot cross itself on this grid, so the ladder reaches a verdict on
    // the very first rung — the error copy is the honest answer here.
    const result = runDeepen(new DictionaryIndex(["CAT"]), crossGrid());
    expect(result.status).toBe("unsolved");
    expect(result.bounds).toBeDefined();
    expect(result.bounds?.truncated).toBe(false);
    expect(deepenPresentation(result)).toBe("dead-end");
  });

  it("carries bounds but stays a cut when the clock interrupts the ladder", () => {
    const result = runDeepen(
      new DictionaryIndex(["CAT", "TMS", "DOG", "GAS"]),
      crossGrid(),
      () => true
    );
    expect(result.status).toBe("unsolved");
    expect(result.reason).toBe("budget");
    // Bounds still travel (they describe the cut rung), but they prove nothing.
    expect(result.bounds).toBeDefined();
    expect(deepenPresentation(result)).toBe("cut");
  });
});
