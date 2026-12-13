import { computed, shallowRef, toRaw, triggerRef } from "vue";
import type { ArrowDir, Cell, Grid } from "grid";

/**
 * Undo / redo of the grid editor, kept in memory for the current page only.
 *
 * The history keeps a baseline (what the grid looked like after the last
 * recorded step) and records each step as the cells that differ from it, so
 * a step stays small even on a big grid. Only what the user edits is tracked:
 * letters, definitions, arrows, walls and the grid's size; the transient
 * `highlighted` / `suggestion` fields are ignored, so previews never make a step.
 *
 * Undo only puts a cell back when it still holds what the step wrote: in a
 * collaborative grid, a cell someone else changed since is left alone.
 */

/** Every kind of step, named so the editor can say what undo will take back. */
export type HistoryLabel =
  | "type-letters"
  | "edit-definition"
  | "toggle-definition-cell"
  | "set-arrow"
  | "place-arrows"
  | "toggle-wall"
  | "auto-fill"
  | "assisted-place"
  | "theme-build"
  | "unblock"
  | "make-definition"
  | "agreement-fix"
  | "place-word"
  | "apply-suggestion"
  | "auto-wrap"
  | "resize"
  | "regenerate"
  | "edit";

export type CommitOptions = {
  /** A step with the same key as the last one is merged into it. */
  mergeKey?: string;
  /** Merge only when the last step was recorded less than `mergeWindow` ms ago. */
  mergeWindow?: number;
};

export type CellState = {
  text: string;
  definition: boolean;
  arrows: ArrowDir[];
  spaceH: boolean;
  spaceV: boolean;
};
type Snapshot = { rows: number; cols: number; cells: CellState[][] };
type CellChange = { x: number; y: number; before: CellState; after: CellState };
export type HistoryStep = {
  label: HistoryLabel;
  mergeKey?: string;
  time: number;
  changes: CellChange[];
  /** Set when the size changed: the whole grid before and after. */
  resize?: { before: Snapshot; after: Snapshot };
};

/** What undo / redo did: `skipped` counts cells changed by someone else since. */
export type RestoreResult = { done: boolean; label?: HistoryLabel; skipped: number };

export const HISTORY_LIMIT = 100;

function cellState(c: Cell): CellState {
  return {
    text: c.text,
    definition: c.definition,
    arrows: [...(c.arrows || [])],
    spaceH: c.spaceH,
    spaceV: c.spaceV,
  };
}

function sameState(a: CellState, b: CellState): boolean {
  return (
    a.text === b.text &&
    a.definition === b.definition &&
    a.spaceH === b.spaceH &&
    a.spaceV === b.spaceV &&
    a.arrows.length === b.arrows.length &&
    a.arrows.every((d, i) => d === b.arrows[i])
  );
}

function writeCell(c: Cell, s: CellState) {
  c.text = s.text;
  c.definition = s.definition;
  c.arrows = [...s.arrows];
  c.spaceH = s.spaceH;
  c.spaceV = s.spaceV;
}

function snapshot(grid: Grid): Snapshot {
  const g = toRaw(grid);
  return {
    rows: g.rows,
    cols: g.cols,
    cells: g.cells.map((row) => row.map(cellState)),
  };
}

export function createHistory(now: () => number = () => Date.now()) {
  let getGrid: () => Grid | undefined = () => undefined;
  let onCommit: ((label: HistoryLabel) => void) | undefined;
  let baseline: Snapshot | null = null;
  let pending: { label: HistoryLabel; opts?: CommitOptions } | null = null;
  const undoStack = shallowRef<HistoryStep[]>([]);
  const redoStack = shallowRef<HistoryStep[]>([]);

  function touch() {
    triggerRef(undoStack);
    triggerRef(redoStack);
  }

  /**
   * Follow this grid (a getter, so a replaced grid object is followed too).
   * `committed` is told the name of each edit recorded, merged ones included.
   */
  function attach(getter: () => Grid | undefined, committed?: (label: HistoryLabel) => void) {
    getGrid = getter;
    onCommit = committed;
    reset();
  }

  /** Forget every step and start from the grid as it is now. */
  function reset() {
    undoStack.value = [];
    redoStack.value = [];
    pending = null;
    rebase();
  }

  /** Take the grid as it is now as the baseline, without recording a step (remote edits). */
  function rebase() {
    const g = getGrid();
    baseline = g ? snapshot(g) : null;
  }

  /** Name the next commit: called by an action right before it reports its update. */
  function label(name: HistoryLabel, opts?: CommitOptions) {
    pending = { label: name, opts };
  }

  /** The step from the baseline to the grid as it is now, or null when nothing changed. */
  function diff(g: Grid): Omit<HistoryStep, "label" | "time" | "mergeKey"> | null {
    if (!baseline) return null;
    if (baseline.rows !== g.rows || baseline.cols !== g.cols) {
      return { changes: [], resize: { before: baseline, after: snapshot(g) } };
    }
    const changes: CellChange[] = [];
    const raw = toRaw(g);
    for (let y = 0; y < g.rows; y++) {
      for (let x = 0; x < g.cols; x++) {
        const before = baseline.cells[y][x];
        const cell = raw.cells[y]?.[x];
        if (!cell) continue;
        const after = cellState(cell);
        if (!sameState(before, after)) changes.push({ x, y, before, after });
      }
    }
    return changes.length ? { changes } : null;
  }

  /**
   * Record what changed since the last step, named `name`; without a name,
   * the one set by `label()` (or "edit").
   */
  function commit(name?: HistoryLabel, commitOpts?: CommitOptions): boolean {
    const g = getGrid();
    const chosen = name ? { label: name, opts: commitOpts } : pending ?? { label: "edit" as HistoryLabel, opts: undefined };
    const opts = chosen.opts;
    name = chosen.label;
    pending = null;
    if (!g) return false;
    if (!baseline) {
      rebase();
      return false;
    }
    const d = diff(g);
    if (!d) return false;
    baseline = d.resize ? d.resize.after : snapshot(g);
    const time = now();
    const stack = undoStack.value;
    const top = stack[stack.length - 1];
    const canMerge =
      top &&
      opts?.mergeKey &&
      top.mergeKey === opts.mergeKey &&
      !top.resize &&
      !d.resize &&
      redoStack.value.length === 0 &&
      (opts.mergeWindow === undefined || time - top.time <= opts.mergeWindow);
    if (canMerge) {
      mergeInto(top, d.changes);
      top.time = time;
      if (!top.changes.length) stack.pop();
    } else {
      stack.push({ label: name, mergeKey: opts?.mergeKey, time, ...d });
      if (stack.length > HISTORY_LIMIT) stack.splice(0, stack.length - HISTORY_LIMIT);
    }
    redoStack.value = [];
    touch();
    onCommit?.(name);
    return true;
  }

  function mergeInto(step: HistoryStep, changes: CellChange[]) {
    const byKey = new Map(step.changes.map((c) => [`${c.x},${c.y}`, c]));
    for (const c of changes) {
      const known = byKey.get(`${c.x},${c.y}`);
      if (known) known.after = c.after;
      else byKey.set(`${c.x},${c.y}`, c);
    }
    step.changes = [...byKey.values()].filter((c) => !sameState(c.before, c.after));
  }

  /** Write one side of a step into the grid; `from` is what the cells must still hold. */
  function apply(g: Grid, step: HistoryStep, side: "before" | "after"): number {
    const other = side === "before" ? "after" : "before";
    let skipped = 0;
    if (step.resize) {
      const from = step.resize[other];
      const to = step.resize[side];
      if (g.rows !== from.rows || g.cols !== from.cols) return g.rows * g.cols || 1;
      g.resize(to.rows, to.cols);
      for (let y = 0; y < to.rows; y++) {
        for (let x = 0; x < to.cols; x++) {
          const cell = g.cells[y][x];
          const was = from.cells[y]?.[x];
          // a cell someone else changed since is kept as it is
          if (was && !sameState(cellState(cell), was)) {
            skipped++;
            continue;
          }
          writeCell(cell, to.cells[y][x]);
        }
      }
      return skipped;
    }
    for (const c of step.changes) {
      const cell = g.cells[c.y]?.[c.x];
      if (!cell || !sameState(cellState(cell), c[other])) {
        skipped++;
        continue;
      }
      writeCell(cell, c[side]);
    }
    return skipped;
  }

  /** Before undo / redo: an edit not reported yet becomes its own step. */
  function flush() {
    pending = null;
    commit("edit");
  }

  function undo(): RestoreResult {
    const g = getGrid();
    if (!g) return { done: false, skipped: 0 };
    flush();
    const step = undoStack.value.pop();
    if (!step) return { done: false, skipped: 0 };
    const skipped = apply(g, step, "before");
    redoStack.value.push(step);
    rebase();
    touch();
    return { done: true, label: step.label, skipped };
  }

  function redo(): RestoreResult {
    const g = getGrid();
    if (!g) return { done: false, skipped: 0 };
    flush();
    const step = redoStack.value.pop();
    if (!step) return { done: false, skipped: 0 };
    const skipped = apply(g, step, "after");
    undoStack.value.push(step);
    rebase();
    touch();
    return { done: true, label: step.label, skipped };
  }

  const canUndo = computed(() => undoStack.value.length > 0);
  const canRedo = computed(() => redoStack.value.length > 0);
  const undoLabel = computed(() => undoStack.value[undoStack.value.length - 1]?.label ?? null);
  const redoLabel = computed(() => redoStack.value[redoStack.value.length - 1]?.label ?? null);

  return {
    attach,
    reset,
    rebase,
    label,
    commit,
    undo,
    redo,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    /** for tests */
    steps: () => undoStack.value,
  };
}

export type History = ReturnType<typeof createHistory>;

/** The editor's history: one grid is edited at a time. */
export const history = createHistory();

/** How long consecutive letters typed in the same word stay one step. */
export const LETTERS_WINDOW = 1000;
