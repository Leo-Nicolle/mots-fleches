import { describe, it, expect, beforeEach } from "vitest";
import { Grid } from "grid";
import { createHistory, HISTORY_LIMIT, type History } from "../../src/js/history";

let grid: Grid;
let clock: number;
let h: History;

beforeEach(() => {
  grid = new Grid(4, 5);
  clock = 0;
  h = createHistory(() => clock);
  h.attach(() => grid);
});

const text = (x: number, y: number) => grid.cells[y][x].text;

describe("history", () => {
  it("reports each recorded edit by name, and nothing when the grid did not change", () => {
    const names: string[] = [];
    h.attach(() => grid, (name) => names.push(name));
    h.commit("edit");
    grid.setText({ x: 0, y: 0 }, "A");
    h.label("place-word");
    h.commit();
    h.undo();
    h.redo();
    expect(names).toEqual(["place-word"]);
  });

  it("undoes and redoes a step", () => {
    grid.setText({ x: 0, y: 0 }, "A");
    h.commit("type-letters");
    expect(h.undoLabel.value).toBe("type-letters");
    expect(h.undo()).toEqual({ done: true, label: "type-letters", skipped: 0 });
    expect(text(0, 0)).toBe("");
    expect(h.canUndo.value).toBe(false);
    expect(h.redoLabel.value).toBe("type-letters");
    h.redo();
    expect(text(0, 0)).toBe("A");
    expect(h.canRedo.value).toBe(false);
  });

  it("records no step when nothing changed", () => {
    expect(h.commit("edit")).toBe(false);
    grid.cells[0][0].highlighted = true;
    grid.cells[0][0].suggestion = "Z";
    expect(h.commit("edit")).toBe(false);
    expect(h.canUndo.value).toBe(false);
  });

  it("uses the pending label, then forgets it", () => {
    h.label("place-arrows");
    grid.setArrow({ x: 0, y: 0 }, 0, "right");
    h.commit();
    grid.setText({ x: 1, y: 1 }, "B");
    h.commit();
    expect(h.steps().map((s) => s.label)).toEqual(["place-arrows", "edit"]);
  });

  it("merges steps with the same key inside the window", () => {
    const opts = { mergeKey: "letters:h:0,0", mergeWindow: 1000 };
    grid.setText({ x: 0, y: 0 }, "C");
    h.commit("type-letters", opts);
    clock = 500;
    grid.setText({ x: 1, y: 0 }, "H");
    h.commit("type-letters", opts);
    clock = 3000;
    grid.setText({ x: 2, y: 0 }, "A");
    h.commit("type-letters", opts);
    expect(h.steps()).toHaveLength(2);
    h.undo();
    expect([text(0, 0), text(1, 0), text(2, 0)]).toEqual(["C", "H", ""]);
    h.undo();
    expect([text(0, 0), text(1, 0)]).toEqual(["", ""]);
  });

  it("merges a whole definition edit without time limit", () => {
    grid.setDefinition({ x: 0, y: 0 }, true);
    h.commit("toggle-definition-cell");
    for (const t of ["L", "LE", "LE C", "LE CHAT"]) {
      clock += 60_000;
      grid.setText({ x: 0, y: 0 }, t);
      h.commit("edit-definition", { mergeKey: "def:0,0" });
    }
    expect(h.steps().map((s) => s.label)).toEqual(["toggle-definition-cell", "edit-definition"]);
    h.undo();
    expect(text(0, 0)).toBe("");
    expect(grid.cells[0][0].definition).toBe(true);
  });

  it("drops a merged step that ends where it started", () => {
    const opts = { mergeKey: "letters:h:0,0", mergeWindow: 1000 };
    grid.setText({ x: 0, y: 0 }, "C");
    h.commit("type-letters", opts);
    grid.setText({ x: 0, y: 0 }, "");
    h.commit("type-letters", opts);
    expect(h.canUndo.value).toBe(false);
  });

  it("keeps at most HISTORY_LIMIT steps", () => {
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) {
      grid.setText({ x: 0, y: 0 }, i % 2 ? "A" : "B");
      h.commit("type-letters");
    }
    expect(h.steps()).toHaveLength(HISTORY_LIMIT);
  });

  it("clears redo after a new step", () => {
    grid.setText({ x: 0, y: 0 }, "A");
    h.commit("type-letters");
    h.undo();
    grid.setText({ x: 1, y: 0 }, "B");
    h.commit("type-letters");
    expect(h.canRedo.value).toBe(false);
  });

  it("turns an edit not reported yet into its own step before undoing", () => {
    grid.setText({ x: 0, y: 0 }, "A");
    h.commit("type-letters");
    grid.setText({ x: 1, y: 0 }, "B");
    h.undo();
    expect([text(0, 0), text(1, 0)]).toEqual(["A", ""]);
  });

  it("restores the size and the cells of a resize", () => {
    grid.setText({ x: 4, y: 3 }, "Z");
    h.commit("type-letters");
    grid.resize(3, 3);
    h.commit("resize");
    expect([grid.rows, grid.cols]).toEqual([3, 3]);
    h.undo();
    expect([grid.rows, grid.cols]).toEqual([4, 5]);
    expect(grid.cells).toHaveLength(4);
    expect(grid.cells[0]).toHaveLength(5);
    expect(text(4, 3)).toBe("Z");
    h.redo();
    expect([grid.rows, grid.cols]).toEqual([3, 3]);
  });

  it("restores walls and arrows", () => {
    grid.setDefinition({ x: 0, y: 0 }, true);
    h.commit("toggle-definition-cell");
    grid.setArrow({ x: 0, y: 0 }, 0, "right");
    grid.setSpaceH({ x: 2, y: 2 }, true);
    h.commit("place-arrows");
    h.undo();
    expect(grid.cells[0][0].arrows[0]).toBe("none");
    expect(grid.cells[2][2].spaceH).toBe(false);
  });

  describe("collaboration", () => {
    it("does not record someone else's edits", () => {
      grid.setText({ x: 0, y: 0 }, "A");
      h.commit("type-letters");
      // remote edit
      grid.cells[1][1].text = "R";
      h.rebase();
      h.commit("edit");
      expect(h.steps()).toHaveLength(1);
      h.undo();
      expect(text(0, 0)).toBe("");
      expect(text(1, 1)).toBe("R");
    });

    it("leaves a cell someone else changed since", () => {
      grid.setText({ x: 0, y: 0 }, "A");
      grid.setText({ x: 1, y: 0 }, "B");
      h.commit("auto-fill");
      grid.cells[0][0].text = "X";
      h.rebase();
      const r = h.undo();
      expect(r.skipped).toBe(1);
      expect([text(0, 0), text(1, 0)]).toEqual(["X", ""]);
    });
  });
});
