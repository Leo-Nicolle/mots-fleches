import { describe, it, expect } from "vitest";
import { Grid } from "grid";
import { DictionaryIndex } from "auto-fill";
import type { FillBounds, FillResult } from "auto-fill";
import { canPlace, placeStatus } from "../../src/worker/utils/theme";

const BOUNDS: FillBounds = { maxCandidates: 40, maxNodes: Infinity, truncated: false };
const TRUNCATED: FillBounds = { ...BOUNDS, truncated: true };

/** An unsolved fill result with the given reason/bounds (the union is fiddly). */
function unsolved(reason: "dead-end" | "exhausted" | "budget", bounds: FillBounds): FillResult {
  return {
    status: "unsolved",
    placements: [],
    deadSlots: reason === "dead-end" ? [1] : [0, 2],
    blockedCells: [],
    reason,
    nodes: 42,
    bounds,
  };
}

/**
 * The click path is the **approximate** tier: it may say "no fill with this
 * word" (a verdict) or "couldn't verify" (a cut, or a search whose candidate
 * list was truncated), and the UI must never render the latter as a dead end.
 * These tests pin that tri-state mapping.
 *
 * The truncation cases use synthesised `FillResult`s: coaxing the real 40-cap
 * ladder into truncating would mean a dictionary where a slot has 41+ words
 * that all fail, which pins the mapping to the solver's pruning order rather
 * than to the rule under test. The real end-to-end paths (`solved`,
 * `dead-end`, pattern mismatch, no dictionary) are covered below.
 */
describe("placeStatus", () => {
  it("maps a solved fill to solved", () => {
    const result: FillResult = { status: "solved", placements: [], nodes: 3, bounds: BOUNDS };
    expect(placeStatus(result)).toBe("solved");
  });

  it("maps a root dead end to unsolved (cap-independent verdict)", () => {
    expect(placeStatus(unsolved("dead-end", BOUNDS))).toBe("unsolved");
    // A root dead end is the root state being inconsistent: truncation cannot
    // turn it into "couldn't verify".
    expect(placeStatus(unsolved("dead-end", TRUNCATED))).toBe("unsolved");
  });

  it("maps an un-truncated exhaustion to unsolved (tree fully explored)", () => {
    expect(placeStatus(unsolved("exhausted", BOUNDS))).toBe("unsolved");
  });

  it("maps a cap-truncated exhaustion to unknown (only a relative proof)", () => {
    // The 40-candidate ladder may have hidden the fill it would have found:
    // "no fill up to 40 candidates" is not "no fill".
    expect(placeStatus(unsolved("exhausted", TRUNCATED))).toBe("unknown");
  });

  it("never maps a budget cut to unsolved", () => {
    expect(placeStatus(unsolved("budget", TRUNCATED))).toBe("unknown");
    expect(placeStatus(unsolved("budget", BOUNDS))).toBe("unknown");
  });
});

/** 3x3 with a definition cell in the middle: four crossing 3-letter slots. */
function crossGrid(): Grid {
  const grid = new Grid(3, 3);
  grid.cells[1][1].definition = true;
  return grid;
}

const WORDS = ["CAT", "TMS"];

function place(
  dict: DictionaryIndex | null,
  grid: Grid,
  word: string,
  start = { x: 0, y: 0 }
) {
  return canPlace(
    dict,
    null,
    JSON.stringify(grid.serialize()),
    word,
    start,
    "horizontal",
    null,
    50
  );
}

describe("canPlace tri-state", () => {
  it("finds the fill when the placement completes the grid", () => {
    // CAT across the top, CAT down the left, TMS down the right, TMS along the
    // bottom — the whole grid follows deterministically.
    const result = place(new DictionaryIndex(WORDS), crossGrid(), "CAT");
    expect(result.status).toBe("solved");
    expect(result.deadSlots).toEqual([]);
  });

  it("reports a dead end (not unknown) when no fill can use the word", () => {
    const result = place(new DictionaryIndex(WORDS), crossGrid(), "TMS");
    expect(result.status).toBe("unsolved");
  });

  it("reports unsolved without a dictionary (no fill is possible at all)", () => {
    expect(place(null, crossGrid(), "CAT").status).toBe("unsolved");
  });

  it("reports unsolved when the word contradicts letters already filled", () => {
    const grid = crossGrid();
    grid.cells[0][2].text = "T";
    // "CAB" would need an A at (2,0), where a T already sits.
    const result = place(new DictionaryIndex(WORDS), grid, "CAB");
    expect(result.status).toBe("unsolved");
    expect(result.deadSlots).toEqual([]);
  });
});
