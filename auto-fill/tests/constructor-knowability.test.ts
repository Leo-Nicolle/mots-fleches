import { describe, it, expect } from "vitest";
import { Constructor, DictionaryIndex, proposeNext } from "../src/index";
import type { GridCell } from "../src/index";

/**
 * The knowability term (`knowability` + `knowabilityWeight`): a soft tax on
 * obscure words added to the freedom score, so a rare word still wins when it is
 * the only one left at its crossings — a preference, never a filter.
 */

function dict(words: string[]): DictionaryIndex {
  return new DictionaryIndex(words);
}

function cells(rows: number, cols: number): GridCell[][] {
  return Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) => ({ x, y, definition: false, text: "" }))
  );
}

describe("knowability tax", () => {
  it("changes nothing when the weight is 0 (the default)", () => {
    const d = dict(["RARE", "BAER", "RACE", "ABER", "RAVE", "BARE"]);
    const baseline = new Constructor(d).construct({ rows: 4, cols: 4, maxNodes: 2000 });
    const weighted = new Constructor(d).construct({
      rows: 4,
      cols: 4,
      maxNodes: 2000,
      knowability: new Map([
        ["RARE", 0],
        ["BAER", 6],
      ]),
      knowabilityWeight: 0,
    });
    expect(weighted).toEqual(baseline);
  });

  it("ranks a known word first at equal freedom, and flips with the scores", () => {
    // One 4-letter slot, two words that fit it exactly: with no crossing and no
    // definition the freedom score is identical, so only the tax can order them.
    const d = dict(["ABRI", "ZORG"]);
    const plain = proposeNext(d, cells(1, 4));
    expect(plain.candidates.map((c) => c.word)).toEqual(["ABRI", "ZORG"]);

    const known = proposeNext(d, cells(1, 4), {
      knowability: new Map([
        ["ABRI", 6],
        ["ZORG", 0],
      ]),
      knowabilityWeight: 1,
    });
    expect(known.candidates[0].word).toBe("ABRI");

    const inverted = proposeNext(d, cells(1, 4), {
      knowability: new Map([
        ["ABRI", 0],
        ["ZORG", 6],
      ]),
      knowabilityWeight: 1,
    });
    expect(inverted.candidates[0].word).toBe("ZORG");
  });

  it("keeps the rare word reachable when it is the only fit", () => {
    const d = dict(["ABRI", "ZORG"]);
    const res = proposeNext(d, cells(1, 4), {
      knowability: new Map([["ZORG", 0]]),
      knowabilityWeight: 4,
    });
    expect(res.candidates.map((c) => c.word)).toContain("ZORG");
  });

  it("does not tax a word that has no score", () => {
    // An asset-less locale (or a user word) has no entry: 0 tax, so the ranking
    // is exactly the freedom ranking.
    const d = dict(["ABRI", "ZORG"]);
    const withMap = proposeNext(d, cells(1, 4), {
      knowability: new Map([["ABRI", 6]]),
      knowabilityWeight: 1,
    });
    const noMap = proposeNext(d, cells(1, 4));
    expect(withMap.candidates.map((c) => c.word)).toEqual(noMap.candidates.map((c) => c.word));
  });

  it("carries the tax through construct(), not just proposeNext()", () => {
    // Dictionary order puts the obscure word first, so the plain construction
    // ties and keeps it; the tax must reorder the same tie inside construct().
    const d = dict(["ZORG", "ABRI"]);
    const plain = new Constructor(d).construct({ rows: 1, cols: 4 });
    const weighted = new Constructor(d).construct({
      rows: 1,
      cols: 4,
      knowability: new Map([
        ["ABRI", 6],
        ["ZORG", 0],
      ]),
      knowabilityWeight: 1,
    });
    expect(plain.status).toBe("solved");
    expect(weighted.status).toBe("solved");
    if (plain.status !== "solved" || weighted.status !== "solved") return;
    expect(plain.placements[0].word).toBe("ZORG");
    expect(weighted.placements[0].word).toBe("ABRI");
  });
});
