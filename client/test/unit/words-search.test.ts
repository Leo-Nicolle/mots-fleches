import { describe, expect, it, vi } from "vitest";
import MiniSearch from "minisearch";
import { WordsSearch } from "../../src/worker/utils/words-search";

describe("WordsSearch", () => {
  it("builds the full-text index on the first search only, and again after a reload", () => {
    const addAll = vi.spyOn(MiniSearch.prototype, "addAll");
    const search = new WordsSearch();
    search.load(["été", "chat", "chien"], ["CHIEN"]);
    expect(addAll).not.toHaveBeenCalled();
    expect([...search.wordsMap.keys()]).toEqual(["ETE", "CHAT"]);
    expect(search.getDistribution()).toEqual([[3, 1], [4, 1]]);

    expect(search.searchWord("chat")).toEqual(["CHAT"]);
    search.searchWord("ete");
    expect(addAll).toHaveBeenCalledTimes(1);

    search.load(["loup"], []);
    expect(search.searchWord("loup")).toEqual(["LOUP"]);
    expect(search.searchWord("chat")).toEqual([]);
    expect(addAll).toHaveBeenCalledTimes(2);
  });
});
