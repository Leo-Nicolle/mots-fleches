/**
 * Clicking a suggestion in the definitions step writes it into the field being
 * edited: it **replaces** that clue (the top or bottom paragraph of the cell).
 * It used to append, which is how a cell ended up carrying two definitions for
 * one arrow.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { Grid, defaultStyles } from "grid";
import type { GridStyle } from "grid";
import { i18n } from "../../src/i18n";
import Definition from "../../src/components/sidebars/Definition.vue";

/** What the definition worker answered, replayed by the test. */
const results: unknown[][] = [];

vi.mock("../../src/worker", () => {
  const handlers: Record<string, ((...args: unknown[]) => void)[]> = {};
  return {
    workerController: {
      on(event: string, fn: (...args: unknown[]) => void) {
        (handlers[event] ??= []).push(fn);
      },
      off(event: string, fn: (...args: unknown[]) => void) {
        handlers[event] = (handlers[event] ?? []).filter((h) => h !== fn);
      },
      searchDefinition() {
        for (const args of results) for (const fn of handlers["searchdefinition-result"] ?? []) fn(...args);
      },
    },
  };
});

const style: GridStyle = defaultStyles;

/**
 * jsdom has no canvas: the layout measures text with a 2D context, so give it a
 * stub that reports a plausible width (the wrapping itself is not under test
 * here — see `definitionCell.test.ts`).
 */
const measure = { font: "", measureText: (text: string) => ({ width: text.length * 7 }) };
HTMLCanvasElement.prototype.getContext = (() => measure) as unknown as HTMLCanvasElement["getContext"];

/** A definition cell at (0,0) holding `text`, and the word `LION` to its right. */
function gridWith(text: string, arrows = ["right", "none", "down"]): Grid {
  const grid = new Grid(1, 5);
  grid.cells[0][0].definition = true;
  grid.cells[0][0].arrows = arrows;
  grid.cells[0][0].text = text;
  ["L", "I", "O", "N"].forEach((letter, i) => (grid.cells[0][i + 1].text = letter));
  return grid;
}

/** Mount with the definition worker answering one dictionary suggestion. */
function mountStep(grid: Grid, paragraph: number) {
  results.push([[{ title: "LION", text: "FÉLIN AFRICAIN" }]]);
  return mount(Definition, {
    props: { grid, focus: grid.cells[0][0], dir: "horizontal" as const, style, paragraph, letters: ["L", "I", "O", "N"] },
    global: { plugins: [i18n] },
  });
}

describe("a clicked suggestion", () => {
  beforeEach(() => (results.length = 0));

  it("replaces the clue of the field being edited", async () => {
    const grid = gridWith("ANCIENNE DÉFINITION");
    const wrapper = mountStep(grid, 0);
    await new Promise((r) => setTimeout(r, 300));
    const items = wrapper.findAll("li");
    expect(items.length).toBeGreaterThan(0);
    await items[0].trigger("click");
    // the cell now holds the suggestion, not the old clue plus the suggestion
    // (the cell layout lowercases and wraps the text: compare on the letters)
    const text = grid.cells[0][0].text;
    expect(text).not.toMatch(/ancienne/i);
    expect(text).toMatch(/félin/i);
  });

  it("replaces only its own paragraph in a two-clue cell", async () => {
    // the cell feeds two words: top clue for one, bottom clue for the other
    const grid = gridWith("HAUT\n\nBAS");
    const wrapper = mountStep(grid, 1);
    await new Promise((r) => setTimeout(r, 300));
    await wrapper.findAll("li")[0].trigger("click");
    const text = grid.cells[0][0].text;
    expect(text).toMatch(/^haut/i);
    expect(text).not.toMatch(/bas/i);
    expect(text).toMatch(/félin/i);
  });
});
