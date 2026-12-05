import { describe, it, expect } from "vitest";
import type { DeepenResult } from "../../src/worker/utils/theme";
import { deepenPresentation } from "../../src/worker/utils/deepen";

/**
 * Deepen runs on a **wall clock** (5 s), so an unsolved result is either a
 * verdict the ladder actually reached or a cut. The UI may only render a
 * verdict as a dead end; a cut gets its own "search cut short" message
 * (`solver-completeness.md` risk "UI copy"). This pins that decision.
 */

function result(overrides: Partial<DeepenResult> = {}): DeepenResult {
  return {
    status: "unsolved",
    placements: [],
    deadSlots: [0, 2],
    quality: 0,
    reason: "exhausted",
    ...overrides,
  };
}

describe("deepenPresentation", () => {
  it("presents a solved deepen as solved", () => {
    expect(deepenPresentation(result({ status: "solved", reason: null }))).toBe("solved");
  });

  it("presents an exhausted ladder as a dead end", () => {
    expect(deepenPresentation(result({ reason: "exhausted" }))).toBe("dead-end");
  });

  it("presents a root dead end as a dead end", () => {
    expect(deepenPresentation(result({ reason: "dead-end" }))).toBe("dead-end");
  });

  it("never presents a budget cut as a dead end", () => {
    // The 5 s wall clock ran out: the grid may well be fillable.
    expect(deepenPresentation(result({ reason: "budget" }))).toBe("cut");
  });

  it("treats a budget cut with dead slots as a cut, not as a witness verdict", () => {
    // `deadSlots` is only a witness on a cut; it must not upgrade the copy.
    expect(deepenPresentation(result({ reason: "budget", deadSlots: [1] }))).toBe("cut");
  });
});
