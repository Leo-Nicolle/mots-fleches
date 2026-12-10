/**
 * The check step can send the definitions step to *one* clue of a cell: a cell
 * that feeds two words keeps one clue per paragraph, and opening the wrong one
 * makes the fix look impossible. `focusLine` names the paragraph.
 */
import { describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { Grid, defaultStyles } from "grid";
import { computeProgress } from "../../src/js/gridProgress";
import { i18n } from "../../src/i18n";
import DefinitionsStep from "../../src/components/steps/DefinitionsStep.vue";

vi.mock("../../src/api", () => ({ api: { db: { pushWord: async () => {} } } }));
vi.mock("../../src/worker", () => ({
  workerController: { on() {}, off() {}, searchDefinition() {} },
}));
const measure = { font: "", measureText: (text: string) => ({ width: text.length * 7 }) };
HTMLCanvasElement.prototype.getContext = (() => measure) as unknown as HTMLCanvasElement["getContext"];

/**
 * One definition cell at the top-left feeding two words: `LION` to its right and
 * `CHAT` below it. Its text holds both clues, top then bottom.
 */
function twoClueGrid(): Grid {
  const grid = new Grid(5, 5);
  grid.cells[0][0].definition = true;
  grid.cells[0][0].arrows = ["right", "down", "none"];
  grid.cells[0][0].text = "FÉLIN\n\nANIMAL";
  ["L", "I", "O", "N"].forEach((letter, i) => (grid.cells[0][i + 1].text = letter));
  ["C", "H", "A", "T"].forEach((letter, i) => (grid.cells[i + 1][0].text = letter));
  return grid;
}

function mountStep(focusLine?: number) {
  const grid = twoClueGrid();
  return mount(DefinitionsStep, {
    props: {
      grid,
      focus: grid.cells[0][0],
      dir: "horizontal" as const,
      style: defaultStyles,
      progress: computeProgress(grid),
      version: 0,
      focusLine,
    },
    global: { plugins: [i18n] },
  });
}

/** The word of the clue field the step opened. */
const activeWord = (wrapper: ReturnType<typeof mountStep>) =>
  wrapper.find(".clue-field--active .mini-letters").text().replace(/\s+/g, "");

describe("DefinitionsStep focus", () => {
  it("opens the clue of the current direction by default", () => {
    expect(activeWord(mountStep())).toBe("LION");
  });

  it("opens the paragraph the check step named", () => {
    // the bottom clue (line 1) is the vertical word
    expect(activeWord(mountStep(1))).toBe("CHAT");
    expect(activeWord(mountStep(0))).toBe("LION");
  });
});
