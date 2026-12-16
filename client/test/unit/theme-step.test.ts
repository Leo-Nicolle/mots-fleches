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

/** Only the 2-letter word AB is on-theme (relevance 1). */
function abThemeVectors(): ThemeVectors {
  const words = ["AB", "LION", "CHAT", "BIRD", "WOLF"];
  const index = new Map(words.map((w, i) => [w, i]));
  const dim = 2;
  const matrix = new Int8Array(words.length * dim);
  matrix[0 * dim + 0] = 127; // AB = [127, 0]
  return { dim, words, index, matrix };
}

/** Vectors where every word is as relevant as the query word THEME. */
function everyWordOnTheme(words: string[]): ThemeVectors {
  const all = ["THEME", ...words];
  const dim = 2;
  const matrix = new Int8Array(all.length * dim);
  all.forEach((_, i) => (matrix[i * dim] = 127));
  return { dim, words: all, index: new Map(all.map((w, i) => [w, i])), matrix };
}

describe("nextPlacement (step API)", () => {
  it("never offers a word that would block the grid", () => {
    // Found by search: in this 3×3 grid the top row's AC-3 domain still holds
    // ACC, BCB and CCB, but placing any of them empties another slot.
    const grid = new Grid(3, 3);
    const dict = new DictionaryIndex(["ABA", "ABB", "ACA", "ACC", "BAB", "BAC", "BCB", "CCB"]);
    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50);

    expect(res.slot!.id).toBe(0);
    const words = res.candidates.map((c) => c.word);
    expect(words).not.toContain("ACC");
    expect(words).not.toContain("BCB");
    expect(words).not.toContain("CCB");
    expect(words.length).toBeGreaterThan(0);
    expect(res.candidates.every((c) => c.possibilities > 0)).toBe(true);
    expect(res.stuck).toBe(false);
  });

  it("drops a theme word that only a real search shows would block the grid", () => {
    // Found by search: AC-3 accepts BABB in the top row (it scores > 0), but a
    // complete search proves no fill exists once it is placed.
    const words = ["AAAB", "AABA", "ABAB", "ABBA", "BABB", "BBAA"];
    const grid = new Grid(4, 4);
    const dict = new DictionaryIndex(words);
    const json = JSON.stringify(grid.serialize());
    const vectors = everyWordOnTheme(words);

    const unchecked = nextPlacement(dict, vectors, "THEME", json, 50, [], 0);
    expect(unchecked.slot!.id).toBe(0);
    expect(unchecked.candidates.map((c) => c.word)).toContain("BABB");

    const res = nextPlacement(dict, vectors, "THEME", json, 50);
    const kept = res.candidates.map((c) => c.word);
    expect(kept).not.toContain("BABB");
    expect(kept).toEqual(unchecked.candidates.map((c) => c.word).filter((w) => w !== "BABB"));
    expect(res.stuck).toBe(false);
  });

  it("flags the slot as stuck when every word of it blocks the grid", () => {
    // Found by search: AC-3 sees no dead slot, yet each word of the
    // recommended slot dead-ends the grid once placed.
    const grid = new Grid(3, 4);
    const dict = new DictionaryIndex([
      "AABC", "ABBA", "BAAC", "BABA", "BABB", "BACA", "BBAC",
      "BBB", "BBCC", "BCC", "CABA", "CBA", "CBC", "CCBB",
    ]);
    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50);

    expect(res.hasDeadEnd).toBe(false);
    expect(res.slot).not.toBeNull();
    expect(res.candidates).toEqual([]);
    expect(res.stuck).toBe(true);
  });

  it("returns the complete fill its word check came across", () => {
    const grid = new Grid(3, 3);
    const words = new Set(["ABA", "ABB", "ACA", "ACC", "BAB", "BAC", "BCB", "CCB"]);
    const dict = new DictionaryIndex([...words]);
    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50);

    expect(res.doubtful).toBe(false);
    const fill = res.fill!;
    for (const p of fill) grid.setWord(p.word, p.cells[0], p.direction);
    expect(grid.cells.flat().every((c) => c.text)).toBe(true);
    for (const dir of ["horizontal", "vertical"] as const)
      for (const b of grid.getWords(dir)) expect(words.has(b.cells.map((c) => c.text).join(""))).toBe(true);
    // The word it starts from is one of those offered.
    const start = fill.find((p) => p.slotId === res.slot!.id)!;
    expect(res.candidates.map((c) => c.word)).toContain(start.word);
  });

  it("recommends the most constrained among equal-length slots (MRV + degree)", () => {
    const grid = bridgeGrid();
    const dict = new DictionaryIndex(WORDS);
    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50);

    expect(res.hasDeadEnd).toBe(false);
    // All three slots are length 3, so the longest-first tie falls through to
    // MRV: the vertical bridge is the most constrained (2 domains after AC-3,
    // highest degree), so it is recommended first.
    expect(res.slot).not.toBeNull();
    expect(res.slot!.direction).toBe("vertical");
    expect(res.slot!.id).toBe(2);

    // Without a theme, candidates are ranked by freedom (log-domain), so the
    // O→O bridge word (more support) comes before the O→A one.
    expect(res.candidates.length).toBeGreaterThanOrEqual(2);
    expect(res.candidates[0].word).toBe("OOO");
    expect(res.candidates.every((c) => c.possibilities > 0)).toBe(true);
    expect(res.stuck).toBe(false);
  });

  it("respects skipped slots and falls through to the next most constrained", () => {
    const grid = bridgeGrid();
    const dict = new DictionaryIndex(WORDS);
    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50, [2]);

    // Bridge is skipped → top horizontal (domain 4) is chosen over bottom (6);
    // both are length 3, so the longest-first tie falls through to MRV.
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

  it("prefers the longest slot first when no theme is set", () => {
    // One 2-letter slot (domain 3) and one 4-letter slot (domain 4). Plain MRV
    // would pick the 2-letter slot; longest-first picks the 4-letter slot and
    // defers the short filler.
    const grid = new Grid(1, 7);
    grid.cells[0][2].definition = true;
    const dict = new DictionaryIndex(["AB", "AC", "AD", "LION", "CHAT", "BIRD", "WOLF"]);

    const res = nextPlacement(dict, null, "", JSON.stringify(grid.serialize()), 50);
    expect(res.slot!.length).toBe(4);
    expect(res.slot!.direction).toBe("horizontal");
    expect(res.themeExhausted).toBe(false);
  });

  it("prefers a theme-hosting slot over a longer non-theme slot", () => {
    // AB is on-theme and fits the 2-letter slot, while LION/CHAT/BIRD/WOLF fit
    // the longer 4-letter slot but are off-theme. Theme relevance outranks
    // length, so the short theme slot must be recommended first.
    const grid = new Grid(1, 7);
    grid.cells[0][2].definition = true;
    const dict = new DictionaryIndex(["AB", "AC", "AD", "LION", "CHAT", "BIRD", "WOLF"]);

    const res = nextPlacement(dict, abThemeVectors(), "ab", JSON.stringify(grid.serialize()), 50);
    expect(res.slot!.length).toBe(2);
    expect(res.candidates[0].word).toBe("AB");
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
