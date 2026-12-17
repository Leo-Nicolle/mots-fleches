import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { defaultStyles } from "grid";
import type { GridStyle } from "grid";
import preferences from "../../src/js/preferences";
import {
  clearDefinitionLayoutCache,
  definitionCellLayout,
  definitionFont,
  fontsVersion,
} from "../../src/js/definitionLayout";

/**
 * A fake canvas: characters are 4px wide with the fallback font and 6px wide
 * once the definition font is "loaded" (Roboto is wider than the fallback),
 * at a 13.5px font. Widths scale with the font size.
 */
let loaded = false;
let lastFont = "";
const style: GridStyle = {
  ...defaultStyles,
  definition: { ...defaultStyles.definition, minSize: 1, maxSize: 1 },
};
beforeEach(() => {
  loaded = false;
  clearDefinitionLayoutCache();
  preferences.set("editing.autoLayoutDefinitions", true);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({
    set font(f: string) { lastFont = f; },
    get font() { return lastFont; },
    measureText: (t: string) => {
      const px = parseFloat(lastFont.split(" ")[1]);
      return { width: (t.length * (loaded ? 6 : 4) * px) / 13.5 };
    },
  }) as unknown as CanvasRenderingContext2D);
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: {
      check: () => loaded,
      load: vi.fn(() => Promise.resolve().then(() => { loaded = true; return []; })),
      addEventListener: () => undefined,
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  // @ts-expect-error test cleanup
  delete document.fonts;
});

describe("definition font", () => {
  it("quotes a single family name and keeps a family list as is", () => {
    expect(definitionFont(defaultStyles, 13.5)).toBe('400 13.5px "Roboto"');
    const list = { ...defaultStyles, definition: { ...defaultStyles.definition, family: "Roboto, sans-serif" } };
    expect(definitionFont(list, 13.5)).toBe("400 13.5px Roboto, sans-serif");
  });

  it("lays the text out again once the font is loaded", async () => {
    // cell width 54 - border 1 = 53: "capitale de" = 11 chars
    // fallback: 44, fits on one line; loaded font: 66, must wrap
    const before = fontsVersion.value;
    expect(definitionCellLayout("capitale de", style).halves[0].lines).toEqual(["capitale de"]);
    expect(document.fonts.load).toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    expect(fontsVersion.value).toBe(before + 1);
    expect(definitionCellLayout("capitale de", style).halves[0].lines).toEqual(["capitale", "de"]);
  });

  it("follows the auto-wrap preference", () => {
    loaded = true;
    expect(definitionCellLayout("capitale de", style).halves[0].lines).toEqual(["capitale", "de"]);
    preferences.set("editing.autoLayoutDefinitions", false);
    expect(definitionCellLayout("capitale de", style).halves[0].lines).toEqual(["capitale de"]);
  });
});
