import { DictionaryIndex } from "auto-fill";
import type { Knowability } from "auto-fill";
import {
  parseVectors,
  normalizeWord,
  resolveTheme,
  canPlace,
  finishGrid,
  nextPlacement,
  deepenGrid,
  type ThemeVectors,
} from "../utils/theme";
import { analyzeHand, resetHand } from "../utils/hand";
import { themeVocabulary, vocabularyQuery, constructTheme } from "../utils/theme-construct";
import { AutoDictionary, spelledWords } from "../utils/auto-dictionary";
import { admitsWord, gradePerSpelling, KnowabilityTable, KNOWLEDGE_WEIGHT } from "../utils/frequency";
import { Grid } from "grid";

// Bump this token to force a new hashed chunk filename (evicts clients that
// immutable-cached this worker before the COEP headers were fixed).
(globalThis as unknown as Record<string, string>).__workerBuild = "coep-1";

let vectors: ThemeVectors | null = null;
/** Full dictionary: the "by hand" analysis offers every word. */
let dict: DictionaryIndex | null = null;
/** What the machine places by itself: no offensive words (`offensiveWords`). */
let auto: AutoDictionary | null = null;
/**
 * Knowability of the words the machine places (from the zip's `freq.bin`), so a
 * generated grid stays in the known core. When the zip has no asset
 * `knowability` stays undefined and the solvers rank by freedom alone, exactly
 * as before.
 *
 * Only the *placing* paths take it. `canPlace` answers "does a fill exist?",
 * and a ranking bias must never move a verdict.
 */
let known: { knowability?: Knowability; knowabilityWeight: number } = {
  knowabilityWeight: KNOWLEDGE_WEIGHT,
};

onmessage = function (e) {
  if (e.data && e.data.clearVectors) {
    vectors = null;
    return;
  }
  if (e.data && e.data.buffer) {
    vectors = parseVectors(e.data.buffer);
    return postMessage({ type: "vectors-loaded" });
  }
  if (e.data && e.data.words) {
    const raw = e.data.words as string[];
    // The zip's grades are indexed by the *raw* spelling; folding happens here.
    // Keep them index for index with `normalized`, so the knowability table can
    // borrow that array instead of building a second copy of 440 k words.
    const rawGrades = gradePerSpelling(raw, e.data.frequencies ?? null);
    const seen = new Set<string>(((e.data.bannedWords as string[]) || []).map(normalizeWord));
    const normalized: string[] = [];
    const grades = rawGrades ? new Float32Array(raw.length).fill(NaN) : null;
    for (let i = 0; i < raw.length; i++) {
      const word = normalizeWord(raw[i]);
      if (seen.has(word)) continue;
      seen.add(word);
      if (grades && rawGrades && i < rawGrades.length) grades[normalized.length] = rawGrades[i];
      normalized.push(word);
    }
    dict = new DictionaryIndex(normalized);
    const knowability = KnowabilityTable.from(normalized, grades) ?? undefined;
    auto = new AutoDictionary(normalized, ((e.data.autoBanned as string[]) || []).map(normalizeWord), {
      // The machine never *introduces* a word no corpus has attested; the
      // dictionary the user edits with (`dict`) keeps every word, and so does
      // the deep tier, whose "no fill exists" must stay true of all of them.
      allow: knowability ? (word) => admitsWord(knowability.get(word)) : undefined,
    });
    known = { knowability, knowabilityWeight: KNOWLEDGE_WEIGHT };
    resetHand();
    return postMessage({ type: "loaded", loadId: e.data.loadId });
  }
  const { type, data } = e.data;
  if (type === "analyze") {
    const { grid, focus, dir } = JSON.parse(data);
    postMessage({
      type: "analyze-result",
      data: analyzeHand(dict, grid, focus ?? null, dir ?? null, known),
    });
  }
  if (type === "resolve") {
    const { theme, grid, topN } = JSON.parse(data);
    postMessage({
      type: "theme-result",
      data: resolveTheme(autoFor(grid), vectors, theme, grid, topN ?? 50, known),
    });
  }
  if (type === "place") {
    const { grid, word, start, direction, theme, topN } = JSON.parse(data);
    postMessage({
      type: "place-result",
      data: canPlace(autoFor(grid, word), vectors, grid, word, start, direction, theme ?? null, topN ?? 50),
    });
  }
  if (type === "finish") {
    const { grid, theme, topN } = JSON.parse(data);
    if (!auto) {
      return postMessage({ type: "finish-result", data: { status: "unsolved", placements: [], deadSlots: [] } });
    }
    postMessage({
      type: "finish-result",
      data: finishGrid(autoFor(grid)!, vectors, grid, theme ?? null, topN ?? 50, known),
    });
  }
  if (type === "next") {
    const { grid, theme, topN, skipped } = JSON.parse(data);
    postMessage({
      type: "next-result",
      data: nextPlacement(autoFor(grid), vectors, theme ?? "", grid, topN ?? 50, skipped ?? [], undefined, known),
    });
  }
  if (type === "vocab") {
    const { seeds, picks, rows, cols, n, perBand } = JSON.parse(data);
    const query = vocabularyQuery(vectors, seeds, picks);
    postMessage({ type: "vocab-result", data: themeVocabulary(autoFor(null), vectors, query, rows, cols, n ?? 40, perBand ?? 0) });
  }
  if (type === "construct") {
    postMessage({
      type: "construct-result",
      data: constructTheme(autoFor(null), vectors, JSON.parse(data), known),
    });
  }
  if (type === "deepen") {
    const { grid, theme, topN, budget, avoid } = JSON.parse(data);
    if (!auto) {
      // No dictionary: the ladder never ran, so `reason` is `"budget"`
      // (inconclusive) — never a dead end, which would claim the grid cannot
      // be finished.
      return postMessage({
        type: "deepen-result",
        data: { status: "unsolved", placements: [], deadSlots: [], quality: 0, reason: "budget" },
      });
    }
    postMessage({
      type: "deepen-result",
      data: deepenGrid(
        autoFor(grid),
        vectors,
        grid,
        theme ?? null,
        topN ?? 50,
        budget ?? 5000,
        (sol) => postMessage({ type: "deepen-solution", data: sol }),
        (prog) => postMessage({ type: "deepen-progress", data: prog }),
        undefined,
        known,
        avoid ?? []
      ),
    });
  }
};

/**
 * The machine's dictionary for a grid (JSON), keeping the banned words the
 * user already wrote there, plus `extra` (a word the user asked to place).
 */
function autoFor(grid: string | null, extra?: string): DictionaryIndex | null {
  if (!auto) return null;
  const spelled = grid ? spelledWords(Grid.unserialize(grid)) : new Set<string>();
  if (extra) spelled.add(normalizeWord(extra));
  return auto.forWords(spelled);
}
