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

// Bump this token to force a new hashed chunk filename (evicts clients that
// immutable-cached this worker before the COEP headers were fixed).
(globalThis as unknown as Record<string, string>).__workerBuild = "coep-1";

let vectors: ThemeVectors | null = null;
let dict: DictionaryIndex | null = null;

onmessage = function (e) {
  if (e.data && e.data.buffer) {
    vectors = parseVectors(e.data.buffer);
    return postMessage({ type: "loaded" });
  }
  if (e.data && e.data.words) {
    const seen = new Set<string>();
    const normalized = (e.data.words as string[]).map(normalizeWord).filter((w) => {
      if (seen.has(w)) return false;
      seen.add(w);
      return true;
    });
    dict = new DictionaryIndex(normalized);
    return postMessage({ type: "loaded" });
  }
  const { type, data } = e.data;
  if (type === "resolve") {
    const { theme, grid, topN } = JSON.parse(data);
    postMessage({ type: "theme-result", data: resolveTheme(dict, vectors, theme, grid, topN ?? 50) });
  }
  if (type === "place") {
    const { grid, word, start, direction, theme, topN } = JSON.parse(data);
    postMessage({
      type: "place-result",
      data: canPlace(dict, vectors, grid, word, start, direction, theme ?? null, topN ?? 50),
    });
  }
  if (type === "finish") {
    const { grid, theme, topN } = JSON.parse(data);
    if (!dict) {
      return postMessage({ type: "finish-result", data: { status: "unsolved", placements: [], deadSlots: [] } });
    }
    postMessage({ type: "finish-result", data: finishGrid(dict, vectors, grid, theme ?? null, topN ?? 50) });
  }
  if (type === "next") {
    const { grid, theme, topN, skipped } = JSON.parse(data);
    postMessage({
      type: "next-result",
      data: nextPlacement(dict, vectors, theme ?? "", grid, topN ?? 50, skipped ?? []),
    });
  }
  if (type === "deepen") {
    const { grid, theme, topN, budget } = JSON.parse(data);
    if (!dict) {
      return postMessage({ type: "deepen-result", data: { status: "unsolved", placements: [], deadSlots: [], quality: 0 } });
    }
    postMessage({
      type: "deepen-result",
      data: deepenGrid(
        dict,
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
