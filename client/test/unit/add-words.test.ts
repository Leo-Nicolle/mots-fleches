import { describe, it, expect } from "vitest";
import { Grid } from "grid";
import { DictionaryIndex } from "auto-fill";
import { analyzeHand, resetHand } from "../../src/worker/utils/hand";
import { blockedSlots } from "../../src/js/slots";
import { mergeWords, normalizeWord } from "../../src/worker/utils/normalize";

/**
 * « ajouter le mot au dictionnaire » — the fourth way out of an impossible slot.
 *
 * Two things have to hold for it to work: the word must reach the workers in the
 * form they index (`normalizeWord`, deduped), and the new dictionary must make
 * the block disappear — which is what the theme worker's cache reset is for
 * (`analyzeHand` caches on the grid signature only, so a reloaded dictionary
 * must call `resetHand()` or the stale analysis would survive).
 */

describe("normalizeWord", () => {
  it("strips accents, apostrophes and hyphens, then uppercases", () => {
    expect(normalizeWord("  été  ")).toBe("ETE");
    expect(normalizeWord("l'école")).toBe("LECOLE");
    expect(normalizeWord("vis-à-vis")).toBe("VISAVIS");
    expect(normalizeWord("sex")).toBe("SEX");
  });
});

describe("mergeWords", () => {
  it("normalises and drops what the dictionary already has", () => {
    expect(mergeWords(["CHAT", "SEXE"], ["sex", "Été", "chat"])).toEqual(["SEX", "ETE"]);
  });

  it("reports nothing new for a word already known (the 'already there' case)", () => {
    expect(mergeWords(["SEX"], ["sex"])).toEqual([]);
    expect(mergeWords(["SÉX"], ["SEX"])).toEqual([]);
  });

  it("drops entries that can never fill a slot", () => {
    expect(mergeWords([], ["", " A ", "12", "AB"])).toEqual(["AB"]);
  });

  it("keeps the given order and dedupes within the batch", () => {
    expect(mergeWords([], ["ABC", "abc", "DEF"])).toEqual(["ABC", "DEF"]);
  });

  it("does not mutate the existing list", () => {
    const existing = ["CHAT"];
    mergeWords(existing, ["SEX"]);
    expect(existing).toEqual(["CHAT"]);
  });
});

/** 3x3 with a definition cell in the middle: four crossing 3-letter slots. */
function sexGrid(): Grid {
  const grid = new Grid(3, 3);
  grid.cells[1][1].definition = true;
  // The user typed S-E-X across the top; no French dictionary has that word.
  (["S", "E", "X"] as const).forEach((letter, x) => grid.setText({ x, y: 0 }, letter));
  return grid;
}

/** Enough to fill the grid once SEX exists: SEX / SAC / XIS / CES. */
const SUPPORT = ["SAC", "XIS", "CES"];

describe("adding the blocked slot's word to the dictionary", () => {
  it("turns the SEX dead end into a fillable grid once the word is known", () => {
    const grid = sexGrid();
    const json = JSON.stringify(grid.serialize());
    const withoutSex = new DictionaryIndex(SUPPORT);

    // Before: the top slot is pattern-dead, exactly what the user sees.
    resetHand();
    const before = analyzeHand(withoutSex, json, null, null);
    expect(before).not.toBeNull();
    expect(blockedSlots(grid, before).length).toBeGreaterThan(0);

    // The word is added: `mergeWords` says it is new, and the worker rebuilds
    // its index from the extended list.
    const added = mergeWords(SUPPORT, ["sex"]);
    expect(added).toEqual(["SEX"]);
    const withSex = new DictionaryIndex([...SUPPORT, ...added]);

    // The theme worker resets its cache in its "loaded" handler; without that
    // the stale analysis would survive the reload.
    resetHand();
    const after = analyzeHand(withSex, json, null, null);
    expect(after).not.toBeNull();
    expect(blockedSlots(grid, after)).toEqual([]);
    const top = after!.slots.find(
      (slot) => slot.direction === "horizontal" && slot.start.y === 0
    );
    expect(top?.blocked).toBe(false);
    expect(top?.domainSize).toBe(1);
  });
});
