import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Grid, defaultStyles } from "grid";
import type { Cell } from "grid";
import preferences from "../../src/js/preferences";
import {
  definitionFont,
  isDefinitionFontReady,
  layoutDefinitionText,
  relayoutWhenFontReady,
} from "../../src/js/definitionLayout";

/**
 * A fake canvas: characters are 4px wide with the fallback font and 6px wide
 * once the definition font is "loaded" (Roboto is wider than the fallback).
 */
let loaded = false;
let lastFont = "";
beforeEach(() => {
  loaded = false;
  preferences.set("editing.autoLayoutDefinitions", true);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({
    set font(f: string) { lastFont = f; },
    get font() { return lastFont; },
    measureText: (t: string) => ({ width: t.length * (loaded ? 6 : 4) }),
  }) as unknown as CanvasRenderingContext2D);
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: {
      check: () => loaded,
      load: vi.fn(() => { loaded = true; return Promise.resolve([]); }),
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
    const cell: Cell = { ...Grid.newCell(0, 0), definition: true };
    // cell width 54 - border 1 = 53px: "capitale de" = 11 chars
    // fallback: 44px, fits on one line; loaded font: 66px, must wrap
    cell.text = layoutDefinitionText("capitale de", defaultStyles);
    expect(cell.text).toBe("capitale de");
    expect(isDefinitionFontReady(defaultStyles, cell.text)).toBe(false);
    const apply = vi.fn((t: string) => (cell.text = t));
    await relayoutWhenFontReady(cell, defaultStyles, apply);
    expect(document.fonts.load).toHaveBeenCalled();
    expect(apply).toHaveBeenCalledWith("capitale\nde");
  });

  it("does nothing when the font is already loaded", async () => {
    loaded = true;
    const cell: Cell = { ...Grid.newCell(0, 0), definition: true, text: "capitale\nde" };
    const apply = vi.fn();
    await relayoutWhenFontReady(cell, defaultStyles, apply);
    expect(apply).not.toHaveBeenCalled();
  });
});
