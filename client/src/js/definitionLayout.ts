import { layoutDefinitionCell, normalizeDefinitionText } from "grid";
import type { DefinitionCellLayout, GridStyle } from "grid";
import { ref } from "vue";
import preferences from "./preferences";

/**
 * Render-time layout of definition cells (font size per clue, wrapping,
 * split position): see layoutDefinitionCell in the grid package. This module
 * measures text with a canvas and caches the layouts.
 *
 * The cell text only holds the user's own line breaks; wrapping happens when
 * drawing, so it follows the style (cell size, font, size range).
 */

let measureCtx: CanvasRenderingContext2D | null | undefined;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx === undefined) {
    measureCtx = typeof document !== "undefined"
      ? document.createElement("canvas").getContext("2d")
      : null;
  }
  return measureCtx;
}

/** CSS font of a definition cell's text, as drawn by Grid.vue */
export function definitionFont(style: GridStyle, fontSizePx: number): string {
  const family = style.definition.family;
  // a single family name is quoted (digits or symbols would break the shorthand)
  const fam = /[,"']/.test(family) ? family : `"${family}"`;
  return `${style.definition.weight} ${fontSizePx}px ${fam}`;
}

/**
 * Bumped when a font finishes loading: until then the canvas measures with a
 * fallback font (narrower than Roboto), so the layouts must be computed again.
 */
export const fontsVersion = ref(0);
/** The "auto line wrap" preference (editing.autoLayoutDefinitions), reactive. */
export const autoWrap = ref(true);

let listening = false;
const requested = new Set<string>();
function setup() {
  if (listening) return;
  listening = true;
  autoWrap.value = (preferences.get("editing.autoLayoutDefinitions") as unknown) !== false;
  preferences.on("update", (p) => {
    autoWrap.value = p.editing.autoLayoutDefinitions !== false;
  });
  const fonts = typeof document !== "undefined" ? document.fonts : undefined;
  if (fonts && typeof fonts.addEventListener === "function") {
    fonts.addEventListener("loadingdone", () => fontsVersion.value++);
  }
}

/** Asks the browser to load a font that isn't ready yet, once; re-lays out when it is. */
function ensureFont(font: string) {
  const fonts = typeof document !== "undefined" ? document.fonts : undefined;
  if (!fonts || typeof fonts.check !== "function" || requested.has(font)) return;
  requested.add(font);
  if (fonts.check(font, "a")) return;
  fonts.load(font, "a").then(
    () => fontsVersion.value++,
    () => undefined
  );
}

/** Width of `text` in the definition font at `fontSize`, in grid units. */
function measurer(style: GridStyle) {
  const ctx = getMeasureCtx();
  // the canvas works in px: measure at a fixed size and scale
  const REF = 100;
  const font = definitionFont(style, REF);
  const widths = new Map<string, number>();
  if (ctx) {
    ensureFont(font);
    ctx.font = font;
  }
  return (text: string, fontSize: number) => {
    let w = widths.get(text);
    if (w === undefined) {
      // no canvas (tests): an average glyph is about half an em wide
      w = ctx ? ctx.measureText(text).width : text.length * REF * 0.55;
      widths.set(text, w);
    }
    return (w * fontSize) / REF;
  };
}

const cache = new Map<string, DefinitionCellLayout>();
const MAX_CACHE = 5000;

/**
 * Layout of a definition cell's text with the given style. Reactive: reading
 * it in a computed re-runs the computed when a font loads or the auto-wrap
 * preference changes.
 */
export function definitionCellLayout(text: string, style: GridStyle): DefinitionCellLayout {
  setup();
  const version = fontsVersion.value;
  const wrap = autoWrap.value;
  const d = style.definition;
  const key = JSON.stringify([
    version, wrap, text, d.family, d.weight, d.size, d.minSize, d.maxSize,
    style.grid.cellSize, style.grid.borderSize, d.lineSpacings,
  ]);
  let layout = cache.get(key);
  if (!layout) {
    if (cache.size > MAX_CACHE) cache.clear();
    layout = layoutDefinitionCell(normalizeDefinitionText(text || ""), style, measurer(style), { wrap });
    cache.set(key, layout);
  }
  return layout;
}

/** for tests: forget the measured layouts */
export function clearDefinitionLayoutCache() {
  cache.clear();
  requested.clear();
  measureCtx = undefined;
}
