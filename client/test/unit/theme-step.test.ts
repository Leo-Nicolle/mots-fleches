import { describe, it, expect } from "vitest";
import { Grid } from "grid";
import { DictionaryIndex } from "auto-fill";
import { nextPlacement } from "../../src/worker/utils/theme";
import type { ThemeVectors } from "../../src/worker/utils/theme";

/** Build a 3x3 "bridge" grid with definitions at (0,1) and (2,1).
 *  Slots: 0 = top horizontal, 1 = bottom horizontal, 2 = vertical bridge. */
function bridgeGrid(): Grid {
  const grid = new Grid(3, 3);
  grid.cells[1][0].definition = true;
  grid.cells[1][2].definition = true;
  return grid;
}

const WORDS = ["BOT", "COT", "RAT", "CAT", "OOO", "OOA"];

/** Minimal embedding vectors where only LION is on-theme (relevance 1). */
function lionVectors(): ThemeVectors {
  const words = ["LION", "CHAT", "BIRD", "WOLF"];
  const index = new Map(words.map((w, i) => [w, i]));
  const dim = 2;
  const matrix = new Int8Array(words.length * dim);
  matrix[0 * dim + 0] = 127; // LION = [127, 0]
  return { dim, words, index, matrix };
}

/** Two on-theme words: LION (≈1.0) and WOLF (≈0.8). */
function lionWolfVectors(): ThemeVectors {
  const words = ["LION", "WOLF", "CHAT", "BIRD"];
  const index = new Map(words.map((w, i) => [w, i]));
  const dim = 2;
  const matrix = new Int8Array(words.length * dim);
  matrix[0 * dim + 0] = 127; // LION
  matrix[1 * dim + 0] = 101; // WOLF
  return { dim, words, index, matrix };
}

describe("nextPlacement (step API)", () => {
  it("returns the most-constrained slot (MRV) with ranked candidates", () => {
    const grid = bridgeGrid();
    const dict = new DictionaryIndex(WORDS);
    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50);

    expect(res.hasDeadEnd).toBe(false);
    // The vertical bridge is the most constrained (2 domains after AC-3,
    // highest degree), so it is recommended first.
    expect(res.slot).not.toBeNull();
    expect(res.slot!.direction).toBe("vertical");
    expect(res.slot!.id).toBe(2);

    // Without a theme, candidates are ranked by freedom (log-domain), so the
    // O→O bridge word (more support) comes before the O→A one.
    expect(res.candidates.length).toBeGreaterThanOrEqual(2);
    expect(res.candidates[0].word).toBe("OOO");
    expect(res.candidates.every((c) => c.safe)).toBe(true);
  });

  it("respects skipped slots and falls through to the next most constrained", () => {
    const grid = bridgeGrid();
    const dict = new DictionaryIndex(WORDS);
    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50, [2]);

    // Bridge is skipped → top horizontal (domain 4) is chosen over bottom (6).
    expect(res.slot!.id).toBe(0);
    expect(res.slot!.direction).toBe("horizontal");
  });

  it("returns a null slot when the grid is already complete", () => {
    const grid = new Grid(1, 3);
    grid.setWord("CAT", { x: 0, y: 0 }, "horizontal");
    const dict = new DictionaryIndex(["CAT"]);
    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50);

    expect(res.slot).toBeNull();
    expect(res.candidates).toEqual([]);
  });

  it("reports a dead end and no slot when a slot has no valid word", () => {
    const grid = new Grid(1, 4); // length-4 slot, but only length-3 words
    const dict = new DictionaryIndex(["CAT"]);
    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50);

    expect(res.hasDeadEnd).toBe(true);
    expect(res.deadSlots.length).toBeGreaterThan(0);
    expect(res.slot).toBeNull();
  });

  it("returns empty heat/candidates with no dictionary loaded", () => {
    const grid = new Grid(1, 3);
    const res = nextPlacement(null, null, "", JSON.stringify(grid.serialize()), 50);
    expect(res.slot).toBeNull();
    expect(res.candidates).toEqual([]);
    expect(res.hasDeadEnd).toBe(false);
  });

  it("prefers a slot that hosts a theme word over plain MRV", () => {
    // One 2-letter slot (domain 3) and one 4-letter slot (domain 4). MRV would
    // pick the 2-letter slot, but the theme word LION only fits the 4-letter
    // slot, so that must be recommended first.
    const grid = new Grid(1, 7);
    grid.cells[0][2].definition = true;
    const dict = new DictionaryIndex(["AB", "AC", "AD", "LION", "CHAT", "BIRD", "WOLF"]);

    // Sanity: without a theme, MRV picks the 2-letter slot.
    const plain = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50);
    expect(plain.slot!.length).toBe(2);

    const res = nextPlacement(dict, lionVectors(), "lion", JSON.stringify(grid.serialize()), 50);
    expect(res.slot!.length).toBe(4);
    expect(res.candidates[0].word).toBe("LION");
    expect(res.candidates[0].relevance).toBeGreaterThan(0);
    expect(res.themeExhausted).toBe(false);
  });

  it("signals themeExhausted when no theme word fits any remaining slot", () => {
    // Only a 2-letter slot; LION (4 letters) can't fit, so the theme is
    // exhausted and we fall back to MRV.
    const grid = new Grid(1, 2);
    const dict = new DictionaryIndex(["AB", "AC", "AD", "LION"]);
    const res = nextPlacement(dict, lionVectors(), "lion", JSON.stringify(grid.serialize()), 50);

    expect(res.themeExhausted).toBe(true);
    expect(res.slot!.length).toBe(2);
    expect(res.candidates.every((c) => c.relevance === 0)).toBe(true);
  });

  it("penalizes words already placed in the grid", () => {
    // Two 4-letter slots side by side (split by a definition cell). LION is
    // already placed in the first; the recommendation should target the second
    // slot, put the remaining theme word (WOLF) first, and push the placed LION
    // to the bottom of the candidate list.
    const grid = new Grid(1, 9);
    grid.cells[0][4].definition = true;
    grid.setWord("LION", { x: 0, y: 0 }, "horizontal");
    const dict = new DictionaryIndex(["LION", "WOLF", "CHAT", "BIRD"]);

    const res = nextPlacement(dict, lionWolfVectors(), "lion", JSON.stringify(grid.serialize()), 50);

    // The recommended slot is the empty 4-letter slot.
    expect(res.slot).not.toBeNull();
    expect(res.slot!.direction).toBe("horizontal");
    expect(res.slot!.length).toBe(4);
    expect(res.themeExhausted).toBe(false);

    const words = res.candidates.map((c) => c.word);
    expect(words[0]).toBe("WOLF");
    expect(words).toContain("LION");
    expect(words[words.length - 1]).toBe("LION");
  });
});
