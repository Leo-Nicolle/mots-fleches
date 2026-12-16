import { describe, it, expect } from "vitest";
import { Grid } from "grid";
import { AutoDictionary, spelledWords } from "../../src/worker/utils/auto-dictionary";
import { offensiveWords } from "../../src/worker/utils/offensive-words";
import { finishGrid } from "../../src/worker/utils/theme";

/**
 * 3x3 with a definition cell in the middle: four crossing 3-letter slots.
 * Two fills exist: SEX/SAC/XIS/CES and TET/TAC/TIS/CES. SEX stands in for a
 * banned word.
 */
const WORDS = ["SEX", "SAC", "XIS", "CES", "TET", "TAC", "TIS"];

function emptyGrid(): Grid {
  const grid = new Grid(3, 3);
  grid.cells[1][1].definition = true;
  return grid;
}

describe("offensiveWords", () => {
  it("lists slurs in every form, but not innocent homographs", () => {
    const fr = offensiveWords("fr-fr");
    expect(fr).toEqual(expect.arrayContaining(["NAZI", "NAZIES", "PEDE", "PEDES", "NEGRE", "ENCULER"]));
    expect(fr).not.toContain("BRANLE"); // mettre en branle
    expect(fr).not.toContain("NIQUE"); // faire la nique
    expect(fr.every((w) => /^[A-Z]+$/.test(w))).toBe(true);
    expect(offensiveWords("en-en")).toContain("FAGGOT");
    expect(offensiveWords("xx-xx")).toEqual([]);
  });
});

describe("AutoDictionary", () => {
  it("drops banned words from the machine's index", () => {
    const auto = new AutoDictionary(WORDS, ["SEX"]);
    expect(auto.forWords([]).getWords(3, auto.forWords([]).getMatchingWords(3, "SE*")!)).toEqual([]);
    expect(auto.forWords([]).getWords(3, auto.forWords([]).getMatchingWords(3, "SA*")!)).toEqual(["SAC"]);
  });

  it("drops the words its `allow` filter rejects (the knowability floor)", () => {
    // `SEX` is unattested in the asset: the machine may not introduce it...
    const zipf = new Map([
      ["SEX", 0],
      ["SAC", 3.5],
      ["TET", 4],
    ]);
    const auto = new AutoDictionary(WORDS, [], { allow: (w) => (zipf.get(w) ?? 1) > 0 });
    const index = auto.forWords([]);
    // Every fixture word is 3 letters.
    const words = index.getWords(3, index.getMatchingWords(3, "***")!);
    expect(words).not.toContain("SEX");
    expect(words).toContain("SAC");
    // ...but a word with no grade at all (a user's own addition) is not dropped:
    // the floor removes the *unknown*, never the *unmeasured*.
    expect(words).toContain("XIS");
    // And a floor-filtered word the user wrote herself stays placeable for that grid.
    const withOwn = auto.forWords(["SEX"]);
    expect(withOwn.getWords(3, withOwn.getMatchingWords(3, "SE*")!)).toEqual(["SEX"]);
  });

  it("keeps a banned word the user already wrote in full", () => {
    const auto = new AutoDictionary(WORDS, ["SEX"]);
    const grid = emptyGrid();
    (["S", "E"] as const).forEach((l, x) => grid.setText({ x, y: 0 }, l));
    expect(auto.forGrid(grid)).toBe(auto.forWords([])); // SE_ is not a word yet
    grid.setText({ x: 2, y: 0 }, "X");
    expect(spelledWords(grid)).toContain("SEX");
    const index = auto.forGrid(grid);
    expect(index.getWords(3, index.getMatchingWords(3, "SEX")!)).toEqual(["SEX"]);
    expect(auto.forGrid(grid)).toBe(index); // cached
  });

  it("never lets the machine place a banned word, but finishes around the user's", () => {
    const auto = new AutoDictionary(WORDS, ["SEX"]);
    const empty = emptyGrid();
    const machine = finishGrid(auto.forGrid(empty), null, JSON.stringify(empty.serialize()), null, 50);
    expect(machine.status).toBe("solved");
    expect(machine.placements.map((p) => p.word)).not.toContain("SEX");

    const typed = emptyGrid();
    (["S", "E", "X"] as const).forEach((l, x) => typed.setText({ x, y: 0 }, l));
    const json = JSON.stringify(typed.serialize());
    expect(finishGrid(auto.forGrid(typed), null, json, null, 50).status).toBe("solved");
  });
});
