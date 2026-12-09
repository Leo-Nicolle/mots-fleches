import { DictionaryIndex } from "auto-fill";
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
import { themeVocabulary, constructTheme } from "../utils/theme-construct";
import { AutoDictionary, spelledWords } from "../utils/auto-dictionary";
import { Grid } from "grid";

// Bump this token to force a new hashed chunk filename (evicts clients that
// immutable-cached this worker before the COEP headers were fixed).
(globalThis as unknown as Record<string, string>).__workerBuild = "coep-1";

let vectors: ThemeVectors | null = null;
/** Full dictionary: the "by hand" analysis offers every word. */
let dict: DictionaryIndex | null = null;
/** What the machine places by itself: no offensive words (`offensiveWords`). */
let auto: AutoDictionary | null = null;

onmessage = function (e) {
  if (e.data && e.data.buffer) {
    vectors = parseVectors(e.data.buffer);
    return postMessage({ type: "loaded" });
  }
  if (e.data && e.data.words) {
    const seen = new Set<string>(((e.data.bannedWords as string[]) || []).map(normalizeWord));
    const normalized = (e.data.words as string[]).map(normalizeWord).filter((w) => {
      if (seen.has(w)) return false;
      seen.add(w);
      return true;
    });
    dict = new DictionaryIndex(normalized);
    auto = new AutoDictionary(normalized, ((e.data.autoBanned as string[]) || []).map(normalizeWord));
    resetHand();
    return postMessage({ type: "loaded" });
  }
  const { type, data } = e.data;
  if (type === "analyze") {
    const { grid, focus, dir } = JSON.parse(data);
    postMessage({ type: "analyze-result", data: analyzeHand(dict, grid, focus ?? null, dir ?? null) });
  }
  if (type === "resolve") {
    const { theme, grid, topN } = JSON.parse(data);
    postMessage({ type: "theme-result", data: resolveTheme(autoFor(grid), vectors, theme, grid, topN ?? 50) });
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
    postMessage({ type: "finish-result", data: finishGrid(autoFor(grid)!, vectors, grid, theme ?? null, topN ?? 50) });
  }
  if (type === "next") {
    const { grid, theme, topN, skipped } = JSON.parse(data);
    postMessage({
      type: "next-result",
      data: nextPlacement(autoFor(grid), vectors, theme ?? "", grid, topN ?? 50, skipped ?? []),
    });
  }
  if (type === "vocab") {
    const { theme, rows, cols, n, perBand } = JSON.parse(data);
    postMessage({ type: "vocab-result", data: themeVocabulary(autoFor(null), vectors, theme, rows, cols, n ?? 40, perBand ?? 0) });
  }
  if (type === "construct") {
    postMessage({ type: "construct-result", data: constructTheme(autoFor(null), vectors, JSON.parse(data)) });
  }
  if (type === "deepen") {
    const { grid, theme, topN, budget } = JSON.parse(data);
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
        (prog) => postMessage({ type: "deepen-progress", data: prog })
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
