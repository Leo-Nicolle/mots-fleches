/**
 * The check step's advisory *définition accordée* list (plan part D) is
 * rendered from the rows the editor hands it: the request, the slot matching and
 * the stale-answer guard live in `Editor.vue` behind `js/gridProgress.ts`, and
 * are tested in `gridProgress.test.ts`. Here: the section, the step bar's
 * wording, and the link back to the definition field.
 */
import { describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { Grid } from "grid";
import { i18n } from "../../src/i18n";
import type { AgreementRow } from "../../src/js/gridProgress";
import CheckStep from "../../src/components/steps/CheckStep.vue";

// the component offers "add an unknown word", and the api module opens an
// IndexedDB database at import time (the `api.db` is not exercised here).
vi.mock("../../src/api", () => ({ api: { db: { pushWord: async () => {} } } }));

// `BlockedSlot`/`UnblockSolutions` talk to the workers, and `worker/index.ts`
// builds real `Worker`s (and refuses to run outside a secure context) at import.
vi.mock("../../src/worker", () => {
  const handlers: Record<string, ((...args: unknown[]) => void)[]> = {};
  const noop = () => {};
  return {
    workerController: {
      on(event: string, fn: (...args: unknown[]) => void) {
        (handlers[event] ??= []).push(fn);
      },
      off(event: string, fn: (...args: unknown[]) => void) {
        handlers[event] = (handlers[event] ?? []).filter((h) => h !== fn);
      },
      once: noop,
      emit: noop,
      checkGrid: noop,
      analyze: noop,
      unblock: noop,
    },
  };
});

/** A 1 × 5 grid: a definition cell at the left, its `right` arrow feeding LION. */
function gridWithClue(): Grid {
  const grid = new Grid(1, 5);
  grid.cells[0][0].definition = true;
  grid.cells[0][0].arrows = ["right", "none", "down"];
  grid.cells[0][0].text = "FÉLIN";
  ["L", "I", "O", "N"].forEach((letter, i) => (grid.cells[0][i + 1].text = letter));
  return grid;
}

const grid = gridWithClue();

const row: AgreementRow = {
  id: 0,
  word: "LION",
  clue: "FÉLIN",
  head: "FÉLIN",
  headLabel: "singulier",
  wordLabel: "pluriel",
  expected: "FÉLINS",
  cell: grid.cells[0][0],
  line: 0,
  dir: "horizontal",
  bounds: { start: { x: 1, y: 0 }, end: { x: 4, y: 0 }, cells: grid.cells[0].slice(1), length: 4 },
};

function mountStep(agreements: AgreementRow[] = []) {
  return mount(CheckStep, {
    props: { grid, analysis: null, version: 0, agreements },
    global: { plugins: [i18n] },
  });
}

describe("CheckStep agreement list", () => {
  it("renders nothing when every clue agrees", () => {
    expect(mountStep().html()).not.toContain("accord à corriger");
  });

  it("renders the mismatch with the form to write", () => {
    const wrapper = mountStep([row]);
    const html = wrapper.html();
    expect(html).toContain("FÉLINS");
    expect(html).toContain("FÉLIN");
    expect(html).toContain("accord à corriger");
    // the step's own count switches from "nothing to report" to the warning
    expect(wrapper.find(".step-eyebrow").text()).toContain("accord à corriger");
    expect(html).not.toContain("Rien à signaler");
    // …and the row says what a click does
    expect(wrapper.find(".agreement-action").text()).toContain("appliquer");
  });

  it("applies a rewrite instead of leaving the step", async () => {
    const wrapper = mountStep([row]);
    await wrapper.find(".issue").trigger("click");
    expect(wrapper.emitted("apply")?.[0]?.[0]).toMatchObject({ word: "LION", expected: "FÉLINS" });
    expect(wrapper.emitted("go")).toBeUndefined();
  });

  it("opens the exact clue (cell and paragraph) when there is no rewrite", async () => {
    const { expected: _none, ...noFix } = row;
    const wrapper = mountStep([{ ...noFix, line: 1 }]);
    expect(wrapper.find(".agreement-action").text()).toContain("ouvrir");
    await wrapper.find(".issue").trigger("click");
    const go = wrapper.emitted("go")?.[0] as unknown[] | undefined;
    expect(go?.[0]).toBe("definitions");
    const cell = go?.[1] as { x: number; y: number };
    expect([cell.x, cell.y]).toEqual([0, 0]);
    expect(go?.[3]).toBe(1);
  });

  it("still says everything is fine when the grid is clean", () => {
    const wrapper = mountStep();
    expect(wrapper.find(".step-eyebrow").text()).toContain("tout est réglé");
  });
});
