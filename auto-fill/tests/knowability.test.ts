import { describe, it, expect } from "vitest";
import {
  AnytimeFiller,
  DictionaryIndex,
  Filler,
  KNOWLEDGE_CEILING,
  KNOWLEDGE_FLOOR,
  KNOWLEDGE_PIVOT,
  QUALITY_KNOWN_WEIGHT,
  knowabilityTax,
  knowledgeFraction,
  solutionQuality,
} from "../src/index";
import { buildSlots, makeCells } from "./helpers/grids";

/**
 * The knowability term, in the three places it can act:
 *
 * - `solutionQuality` — a best-of-N comparison must prefer the grid a person can
 *   play, even when its freedom/saturation is no better;
 * - `Filler.fill` — the *tax* that reorders candidates (never filters them);
 * - `AnytimeFiller` — the same, per tier.
 *
 * The fixtures are tiny and hand-checkable; every word is 4 letters so a 4-cell
 * slot is the whole search.
 */
const zipf = new Map([
  ["ABRI", 6],
  ["CHAT", 5.5],
  ["ZORG", 0.5],
]);

describe("knowabilityTax", () => {
  it("is zero at the pivot, negative below it, positive above it", () => {
    const at = new Map([["MOYEN", KNOWLEDGE_PIVOT]]);
    expect(knowabilityTax(at, "MOYEN", 1)).toBe(0);
    expect(knowabilityTax(zipf, "ZORG", 1)).toBeLessThan(0);
    expect(knowabilityTax(zipf, "CHAT", 1)).toBeGreaterThan(0);
  });

  it("does nothing without a map, without a weight, or for an unscored word", () => {
    expect(knowabilityTax(undefined, "CHAT", 1)).toBe(0);
    expect(knowabilityTax(zipf, "CHAT", 0)).toBe(0);
    expect(knowabilityTax(zipf, "INCONNU", 1)).toBe(0);
  });
});

describe("knowledgeFraction", () => {
  it("clamps to [0, 1] at the floor and the ceiling", () => {
    const f = (zipfValue: number) => knowledgeFraction(new Map([["W", zipfValue]]), "W");
    expect(f(KNOWLEDGE_FLOOR)).toBe(0);
    expect(f(KNOWLEDGE_FLOOR - 1)).toBe(0);
    expect(f(KNOWLEDGE_CEILING)).toBe(1);
    expect(f(KNOWLEDGE_CEILING + 2)).toBe(1);
    expect(f((KNOWLEDGE_FLOOR + KNOWLEDGE_CEILING) / 2)).toBeCloseTo(0.5, 6);
  });

  it("treats an unscored word as the pivot, not as a rare one", () => {
    expect(knowledgeFraction(zipf, "MOTMAISON")).toBe(
      knowledgeFraction(new Map([["MOTMAISON", KNOWLEDGE_PIVOT]]), "MOTMAISON")
    );
  });
});

describe("solutionQuality knowability term", () => {
  const placements = [{ word: "CHAT" }, { word: "ABRI" }];
  const scores = [1, 1];

  it("is unchanged when no map is supplied", () => {
    const withoutMap = solutionQuality(placements, scores);
    expect(solutionQuality(placements, scores, undefined, undefined)).toBe(withoutMap);
    // Theme + freedom only: nothing about the words themselves.
    const other = solutionQuality([{ word: "ZORG" }, { word: "ZORG" }], scores);
    expect(other).toBe(withoutMap);
  });

  it("ranks a grid of common words above the same grid of exotica", () => {
    const common = solutionQuality(placements, scores, undefined, zipf);
    const exotic = solutionQuality(
      [
        { word: "ZORG" },
        { word: "ZORG" },
      ],
      scores,
      undefined,
      zipf
    );
    expect(common).toBeGreaterThan(exotic);
    // The known term is a real share of the score, not a rounding error.
    expect(common - exotic).toBeGreaterThan(QUALITY_KNOWN_WEIGHT / 2);
  });

  it("stays in [0, 1] and keeps the theme term inside it", () => {
    const priority = new Map([["CHAT", 1]]);
    const q = solutionQuality(placements, scores, priority, zipf);
    expect(q).toBeGreaterThanOrEqual(0);
    expect(q).toBeLessThanOrEqual(1);
  });
});

describe("Filler knowability tax", () => {
  /** A 1×4 grid: one horizontal slot, no crossings, two words fit it. */
  function slot() {
    const cells = makeCells(1, 4, new Set());
    return { cells, slots: buildSlots(cells) };
  }

  it("tries the known word first", () => {
    const dict = new DictionaryIndex(["ZORG", "ABRI"]);
    const { cells, slots } = slot();
    const res = new Filler(dict).fill(cells, slots, {
      knowability: zipf,
      knowabilityWeight: 1,
    });
    expect(res.status).toBe("solved");
    if (res.status !== "solved") return;
    expect(res.placements[0].word).toBe("ABRI");
  });

  it("falls back to the obscure word when it is the only fit", () => {
    const dict = new DictionaryIndex(["ZORG"]);
    const { cells, slots } = slot();
    const res = new Filler(dict).fill(cells, slots, {
      knowability: zipf,
      knowabilityWeight: 5,
    });
    expect(res.status).toBe("solved");
    if (res.status !== "solved") return;
    expect(res.placements[0].word).toBe("ZORG");
  });

  it("changes nothing when the weight is 0 (the default)", () => {
    const dict = new DictionaryIndex(["ZORG", "ABRI"]);
    const plain = slot();
    const taxed = slot();
    const a = new Filler(dict).fill(plain.cells, plain.slots, {});
    const b = new Filler(dict).fill(taxed.cells, taxed.slots, {
      knowability: zipf,
      knowabilityWeight: 0,
    });
    expect(b).toEqual(a);
  });

  it("prefers the known word through the anytime ladder too", () => {
    const dict = new DictionaryIndex(["ZORG", "ABRI"]);
    const { cells, slots } = slot();
    const res = new AnytimeFiller(dict).search(cells, slots, {
      knowability: zipf,
      knowabilityWeight: 1,
      tiers: [10],
      maxNodes: 50,
    });
    expect(res.status).toBe("solved");
    if (res.status !== "solved") return;
    expect(res.placements[0].word).toBe("ABRI");
  });
});
