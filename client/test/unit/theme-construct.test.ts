import { describe, it, expect } from "vitest";
import { DictionaryIndex } from "auto-fill";
import {
  isNearDuplicate,
  dedupeNear,
  poolSize,
  buildPool,
  themeVocabulary,
  vocabularyQuery,
  constructTheme,
} from "../../src/worker/utils/theme-construct";
import type { ThemeVectors } from "../../src/worker/utils/theme";

/** Vectors where relevance to "LION" decreases along `words`. */
function vectors(words: string[]): ThemeVectors {
  const dim = 2;
  const matrix = new Int8Array(words.length * dim);
  words.forEach((_, i) => {
    matrix[i * dim] = Math.max(0, 127 - i * 5);
    matrix[i * dim + 1] = i * 5;
  });
  return { dim, words, index: new Map(words.map((w, i) => [w, i])), matrix };
}

describe("isNearDuplicate", () => {
  it("groups inflections and close derivatives", () => {
    expect(isNearDuplicate("CUISINE", "CUISINES")).toBe(true);
    expect(isNearDuplicate("CUISINE", "CUISINIERE")).toBe(true);
    expect(isNearDuplicate("ANIMAL", "ANIMAUX")).toBe(true);
    expect(isNearDuplicate("MER", "MERS")).toBe(true);
    expect(isNearDuplicate("JARDIN", "JARDINIER")).toBe(true);
  });

  it("keeps distinct words apart", () => {
    expect(isNearDuplicate("MER", "MERLE")).toBe(false);
    expect(isNearDuplicate("MUSIQUE", "MUSICALE")).toBe(false);
    expect(isNearDuplicate("LION", "LAPIN")).toBe(false);
  });
});

describe("dedupeNear", () => {
  it("keeps the first of each group, in order, and honours already kept words", () => {
    expect(dedupeNear(["CHIEN", "CHIENS", "CHAT", "CHATS"], (w) => w)).toEqual(["CHIEN", "CHAT"]);
    expect(dedupeNear(["CHIENS", "LOUP"], (w) => w, ["CHIEN"])).toEqual(["LOUP"]);
  });
});

describe("buildPool", () => {
  const vocab = ["LION", "LIONS", "TIGRE", "ZEBRE", "GIRAFE", "HYENE", "PUMA", "LYNX", "OURS", "LOUP", "RENARD", "CERF", "BICHE", "DAIM"].map(
    (word, i) => ({ word, relevance: 1 - i / 20 })
  );

  it("puts the user's picks first, then tops up without near-duplicates", () => {
    const pool = buildPool(["zèbre", "LION"], vocab, 9, 9);
    expect(pool.slice(0, 2)).toEqual(["ZEBRE", "LION"]);
    expect(pool).not.toContain("LIONS");
    expect(pool.filter((w) => w === "ZEBRE")).toHaveLength(1);
    expect(pool).toHaveLength(Math.min(poolSize(9, 9), vocab.length - 1));
  });

  it("slices an oversized selection to the grid's pool size", () => {
    const many = Array.from({ length: 50 }, (_, i) => `MOT${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);
    const pool = buildPool(many, [], 9, 9);
    expect(pool).toHaveLength(poolSize(9, 9));
    expect(pool[0]).toBe("MOTAA");
  });

  it("drops picks that cannot fit the grid", () => {
    expect(buildPool(["HIPPOPOTAME"], [], 9, 9)).toEqual([]);
  });
});

describe("poolSize", () => {
  it("scales with the grid and stays within 12..32", () => {
    expect(poolSize(5, 5)).toBe(12);
    expect(poolSize(13, 13)).toBe(21);
    expect(poolSize(13, 20)).toBe(32);
    expect(poolSize(30, 30)).toBe(32);
  });
});

describe("vocabularyQuery", () => {
  // Two orthogonal themes: love on the first axis, industry on the second.
  const love = ["AMOUR", "TENDRESSE", "DESIR", "ARDEUR", "PASSION"];
  const industry = ["INDUSTRIE", "USINE", "ACIER"];
  const words = [...love, ...industry];
  const matrix = new Int8Array(words.flatMap((w) => (love.includes(w) ? [127, 0] : [0, 127])));
  const vecs: ThemeVectors = { dim: 2, words, index: new Map(words.map((w, i) => [w, i])), matrix };

  it("follows a replaced seed, whatever the picks left from the old one", () => {
    const query = vocabularyQuery(vecs, ["industrie"], ["TENDRESSE", "AMOUR", "DESIR", "ARDEUR"]);
    expect(query).toBe("industrie industrie");
    const list = themeVocabulary(new DictionaryIndex(words), vecs, query, 13, 13).map((v) => v.word);
    expect(list.slice(0, 3).sort()).toEqual(["ACIER", "INDUSTRIE", "USINE"]);
  });

  it("keeps the picks close to any of the seeds", () => {
    expect(vocabularyQuery(vecs, ["industrie"], ["DESIR", "USINE"])).toBe("industrie industrie USINE");
    expect(vocabularyQuery(vecs, ["industrie", "amour"], ["DESIR", "USINE"])).toBe(
      "industrie amour industrie amour DESIR USINE"
    );
  });

  it("uses every pick when no seed has a vector", () => {
    expect(vocabularyQuery(vecs, [], ["DESIR", "USINE"])).toBe("DESIR USINE");
    expect(vocabularyQuery(vecs, ["xyz"], ["DESIR"])).toBe("xyz xyz DESIR");
  });
});

describe("themeVocabulary / constructTheme", () => {
  const words = ["LION", "LIONS", "TIGRE", "OURS"];
  const vecs = vectors(words);

  it("returns fitting dictionary words without near-duplicates", () => {
    const dict = new DictionaryIndex(words);
    const vocab = themeVocabulary(dict, vecs, "lion", 9, 9).map((v) => v.word);
    expect(vocab).toContain("LION");
    expect(vocab).not.toContain("LIONS");
  });

  it("balances the vocabulary across length bands with perBand", () => {
    const many = ["FLIBUSTIER", "CORSAIRE", "PIRATE", "GALION", "RHUM", "ILE", ...words];
    const dict = new DictionaryIndex(many);
    const vocab = themeVocabulary(dict, vectors(many), "flibustier", 13, 13, 2, 1).map((v) => v.word);
    // One per band, longest band first, even though n = 2.
    expect(vocab).toEqual(["FLIBUSTIER", "PIRATE", "RHUM"]);
  });

  it("reports an unsolved result (no throw) without a dictionary", () => {
    const res = constructTheme(null, vecs, { rows: 9, cols: 9, theme: "lion", picks: ["LION"] });
    expect(res.status).toBe("unsolved");
    expect(res.picksDropped).toEqual(["LION"]);
  });
});
