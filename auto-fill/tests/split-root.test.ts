/**
 * Phase 5 + 6 contract tests — split-root planning and proof merging.
 *
 * Contract: `.agents/tmp/solver-completeness-spec.md` §"Phase 5 + 6 — fan-out
 * and split-root proof", §"Non-negotiable semantics" (amendment v3 on `proof`),
 * and `.agents/plans/solver-completeness.md` §5 ("Split-root proof") / phase 6.
 *
 * The shape under test:
 *
 *   plan (root slot + one job per root-domain word)
 *     → one deep search per job (sequentially here; the pool is phase 5)
 *     → merge (deterministic, results aligned to plan order).
 *
 * A grid is **proven** unsolvable only when every job is conclusive (nothing
 * was cut, no candidate list truncated) *and* the split covered the whole root
 * domain (`omitted === 0`). `proof` follows the v3 rule: `"absolute"` iff no
 * job's candidate list was truncated; `"relative"` otherwise; `null` for
 * anything that is not an exhaustive proof. A `budget` job poisons the proof.
 *
 * Deterministic only: node budgets and ladders, never wall clock.
 */

import { describe, expect, it } from "vitest";
import {
  AC3Solver,
  DeepFiller,
  DictionaryIndex,
  Filler,
  mergeSplitRoot,
  planSplitRoot,
  proveUnfillable,
} from "../src/index";
import type {
  DeepOptions,
  DeepResult,
  GridCell,
  Placement,
  SplitRootPlan,
  SplitRootVerdict,
} from "../src/index";
import {
  buildSlots,
  cloneCells,
  gridAc3CleanButUnfillable,
  gridAc3Dead,
  gridExhaustedButBudgetCut,
  gridSolvable3x3,
} from "./helpers/grids";

/** One ready-made fixture, as the shared fixture module returns it. */
interface Fixture {
  name: string;
  cells: GridCell[][];
  slots: ReturnType<typeof buildSlots>;
  words: string[];
}

/**
 * The root slot the split *should* choose: the incomplete slot with the
 * smallest non-empty Domain, ties broken by slot id (the spec's MRV rule).
 */
function expectedRoot(
  dict: DictionaryIndex,
  fixture: Fixture,
  rootSlotId?: number
): { rootSlotId: number; words: string[] } {
  const solver = new AC3Solver(dict);
  solver.buildGraph(fixture.cells, fixture.slots);
  const result = solver.solve();
  if (rootSlotId !== undefined) {
    return { rootSlotId, words: solver.getWords(rootSlotId).sort() };
  }
  const candidates = result.slots.filter(
    (slot) =>
      slot.cells.some(({ x, y }) => fixture.cells[y][x].text === "") &&
      solver.getDomainSize(slot.id) > 0
  );
  const root = candidates.reduce((a, b) => {
    const da = solver.getDomainSize(a.id);
    const db = solver.getDomainSize(b.id);
    if (da !== db) return da < db ? a : b;
    return a.id <= b.id ? a : b;
  });
  return { rootSlotId: root.id, words: solver.getWords(root.id).sort() };
}

/** Write `placements` into a copy of `cells`. */
function fillInto(cells: GridCell[][], placements: Placement[]): GridCell[][] {
  const out = cloneCells(cells);
  for (const p of placements) {
    p.cells.forEach(({ x, y }, i) => {
      out[y][x].text = p.word[i];
    });
  }
  return out;
}

/**
 * The D1 property: a solved `SplitRootVerdict.placements` is a fill of the
 * **input** grid (the one the caller passed), not merely of a job grid. Replay
 * it and require every white square to hold a letter and every slot to spell a
 * dictionary word — a job-only fill leaves the root Slot blank, which is what
 * the verifier caught.
 */
function expectCoversInputGrid(
  words: string[],
  inputCells: GridCell[][],
  placements: Placement[]
): void {
  expect(placements.length).toBeGreaterThan(0);
  const filled = fillInto(inputCells, placements);
  for (const row of filled) {
    for (const cell of row) {
      if (!cell.definition) expect(cell.text).toHaveLength(1); // no white square left
    }
  }
  const slots = buildSlots(filled);
  const dict = new Set(words);
  expect(slots.length).toBeGreaterThan(0);
  for (const slot of slots) {
    const word = slot.cells.map(({ x, y }) => filled[y][x].text).join("");
    expect(dict.has(word)).toBe(true);
  }
  const solver = new AC3Solver(new DictionaryIndex(words));
  solver.buildGraph(filled, slots);
  expect(solver.solve().hasDeadEnd).toBe(false);
}

/** Run every job of `plan` exactly as the reference sequential pool would. */
function runSequentially(
  dict: DictionaryIndex,
  plan: SplitRootPlan,
  options: DeepOptions
): DeepResult[] {
  return plan.jobs.map((job) =>
    new DeepFiller(dict).search(job.cells, job.rawSlots, options)
  );
}

// ─── planSplitRoot ──────────────────────────────────────────────────────

describe("planSplitRoot: root slot and job generation", () => {
  it("picks the MRV-minimal root domain, ties by slot id, and lists its words in ascending order", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const expected = expectedRoot(dict, f);
    expect(expected.rootSlotId).toBe(0); // every domain holds 2 words → lowest id
    expect(expected.words).toEqual(["LES", "SAL"]);

    const plan = planSplitRoot(dict, f.cells, f.slots);
    expect(plan.rootSlotId).toBe(expected.rootSlotId);
    expect(plan.jobs.map((job) => job.word)).toEqual(expected.words);
    expect(plan.omitted).toBe(0); // complete split of the root domain
  });

  it("prefers a smaller non-empty domain over a lower slot id", () => {
    const f = gridExhaustedButBudgetCut();
    const dict = new DictionaryIndex(f.words);
    const expected = expectedRoot(dict, f);
    expect(expected.rootSlotId).toBe(3); // the isolated "N**" slot: domain {NAC}
    expect(expected.words).toEqual(["NAC"]);

    const plan = planSplitRoot(dict, f.cells, f.slots);
    expect(plan.rootSlotId).toBe(3);
    expect(plan.jobs.map((job) => job.word)).toEqual(["NAC"]);
    expect(plan.omitted).toBe(0);
  });

  it("honours an explicit rootSlotId", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const expected = expectedRoot(dict, f, 3);
    const plan = planSplitRoot(dict, f.cells, f.slots, { rootSlotId: 3 });
    expect(plan.rootSlotId).toBe(3);
    expect(plan.jobs.map((job) => job.word)).toEqual(expected.words);
    expect(plan.omitted).toBe(0);
  });

  it("reports the words a maxJobs cap left out", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);

    const one = planSplitRoot(dict, f.cells, f.slots, { maxJobs: 1 });
    expect(one.jobs).toHaveLength(1);
    expect(one.jobs[0].word).toBe("LES"); // ascending order keeps the first word
    expect(one.omitted).toBe(1);

    // A cap that covers the whole domain omits nothing.
    const all = planSplitRoot(dict, f.cells, f.slots, { maxJobs: 5 });
    expect(all.jobs).toHaveLength(2);
    expect(all.omitted).toBe(0);
  });

  it("writes the forced word into each job grid, and the job really is that subtree", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots);
    const rootSlot = f.slots[plan.rootSlotId];

    for (const job of plan.jobs) {
      // The root word is really in the grid…
      expect(rootSlot.cells.map(({ x, y }) => job.cells[y][x].text).join("")).toBe(
        job.word
      );
      // …and nothing else changed.
      for (let y = 0; y < f.cells.length; y++) {
        for (let x = 0; x < f.cells[y].length; x++) {
          const inRoot = rootSlot.cells.some((c) => c.x === x && c.y === y);
          expect(job.cells[y][x].definition).toBe(f.cells[y][x].definition);
          if (!inRoot) expect(job.cells[y][x].text).toBe(f.cells[y][x].text);
        }
      }
      // The job's slot list still describes the job grid.
      const jobRootSlot = job.rawSlots.find(
        (slot) =>
          slot.cells.length === rootSlot.cells.length &&
          slot.cells.every(
            ({ x, y }, i) => x === rootSlot.cells[i].x && y === rootSlot.cells[i].y
          )
      );
      expect(jobRootSlot).toBeDefined();

      // Re-run the search: the subtree is conclusive and has no fill (the
      // fixture is unfillable, and forcing a root word cannot rescue it).
      const rerun = new DeepFiller(dict).search(job.cells, job.rawSlots, {
        tiers: [Infinity],
      });
      expect(rerun.status).toBe("unsolved");
      expect(rerun.reason).not.toBe("budget");
      const bruteForce = new Filler(dict).fill(job.cells, job.rawSlots, {
        maxCandidates: Infinity,
        maxNodes: Infinity,
      });
      expect(bruteForce.status).toBe("unsolved");
    }
  });
});

// ─── mergeSplitRoot: proof semantics ────────────────────────────────────

describe("mergeSplitRoot: proof semantics", () => {
  it("proves the grid unsolvable when every job exhausts inside complete bounds", () => {
    // This fixture is designed for a deterministic verdict: its MRV root is
    // the isolated singleton slot, so the one job is a genuine exhaustive
    // exhaustion (not a root dead end).
    const f = gridExhaustedButBudgetCut();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots);
    const results = runSequentially(dict, plan, { tiers: [Infinity] });

    for (const result of results) {
      expect(result.status).toBe("unsolved");
      expect(result.reason).toBe("exhausted");
      expect(result.bounds.truncated).toBe(false);
    }

    const verdict = mergeSplitRoot(plan, results);
    expect(verdict.status).toBe("unsolved");
    expect(verdict.reason).toBe("exhausted");
    expect(verdict.proven).toBe(true);
    expect(verdict.proof).toBe("absolute"); // nothing truncated
    expect(verdict.jobs.map((job) => job.word)).toEqual(
      plan.jobs.map((job) => job.word)
    );
    expect(verdict.jobs.every((job) => job.proven)).toBe(true);
    expect(verdict.nodes).toBe(results.reduce((sum, r) => sum + r.nodes, 0));
  });

  it("never proves a grid whose split left root-domain words out", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const partial = planSplitRoot(dict, f.cells, f.slots, { maxJobs: 1 });
    const results = runSequentially(dict, partial, { tiers: [Infinity] });

    // The single job is conclusive, but the split skipped the second root
    // word, so "no fill exists" is not established.
    expect(results[0].reason).not.toBe("budget");
    expect(partial.omitted).toBe(1);

    const verdict = mergeSplitRoot(partial, results);
    expect(verdict.status).toBe("unsolved");
    expect(verdict.proven).toBe(false);
  });

  it("treats a single budget job as unsolved, unproven and proof-less", () => {
    const f = gridExhaustedButBudgetCut();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots, { maxJobs: 1 });
    const results = runSequentially(dict, plan, {
      tiers: [Infinity],
      maxNodes: 0,
    });
    expect(results).toHaveLength(1);
    expect(results[0].reason).toBe("budget");

    const verdict = mergeSplitRoot(plan, results);
    expect(verdict.status).toBe("unsolved");
    expect(verdict.proven).toBe(false);
    expect(verdict.proof).toBeNull();
    expect(verdict.reason).toBe("budget"); // inconclusive, never "unsolvable"
  });

  it("weakens the proof to relative when a job's candidate list truncated", () => {
    const f = gridExhaustedButBudgetCut();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots);
    const results = runSequentially(dict, plan, { tiers: [1] });

    expect(results[0].bounds.truncated).toBe(true);
    expect(results[0].reason).toBe("exhausted");

    const verdict = mergeSplitRoot(plan, results);
    expect(verdict.status).toBe("unsolved");
    expect(verdict.proven).toBe(false); // a truncated list proves nothing complete
    // Spec §"Phase 5 + 6", v3 rule: `proof` is "relative" iff at least one
    // job's verdict rests on a truncated candidate list — the weaker but real
    // claim "no fill up to that job's `bounds.maxCandidates`". Reported
    // separately from `proven` so the caller can say "up to N candidates"
    // instead of "impossible".
    expect(verdict.proof).toBe("relative");
  });

  it("reports a solved verdict from the first solved job in plan order", () => {
    const f = gridSolvable3x3();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots, { maxJobs: 1 });
    expect(plan.jobs).toHaveLength(1);
    const results = runSequentially(dict, plan, { tiers: [Infinity] });
    expect(results[0].status).toBe("solved");

    const verdict = mergeSplitRoot(plan, results);
    expect(verdict.status).toBe("solved");
    expect(verdict.proven).toBe(false); // a fill is not a proof
    expect(verdict.proof).toBeNull();
    expect(verdict.reason).toBeNull();
    // The evidence is a complete fill of the **input** grid: the winning job's
    // placements prepended with the root Slot's own placement (a job grid
    // already holds the root word, so its placements never mention that Slot).
    expect(verdict.placements).toEqual([
      {
        slotId: plan.rootSlot?.slotId,
        word: plan.jobs[0].word,
        direction: plan.rootSlot?.direction,
        cells: plan.rootSlot?.cells,
      },
      ...results[0].placements,
    ]);
    expect(verdict.winningJobIndex).toBe(0);
    expect(verdict.winningWord).toBe(plan.jobs[0].word);
    // …and replaying it onto the grid the caller passed in really fills it.
    expectCoversInputGrid(f.words, f.cells, verdict.placements);
  });
});

// ─── proveUnfillable ────────────────────────────────────────────────────

describe("proveUnfillable: the pool-size-1 reference path", () => {
  it("proves the AC-3-clean-but-unfillable grid with an absolute proof", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);

    const verdict = proveUnfillable(dict, f.cells, f.slots);
    expect(verdict.status).toBe("unsolved");
    expect(verdict.proven).toBe(true);
    expect(verdict.proof).toBe("absolute");
    // On this fixture every root word dead-ends the sub-grid at the root (the
    // root split makes AC-3 die before branching), so the aggregate reason is
    // a conclusive one — the spec does not pin `dead-end` vs `exhausted` for
    // the merged verdict, only that it must never be an inconclusive cut.
    expect(verdict.reason).not.toBe("budget");
    expect(verdict.reason).not.toBeNull();
    // A root `dead-end` per job is a *conclusive* job: writing the root word
    // into the grid makes it inconsistent before any branching, which is
    // candidate-cap independent. Counting it is what makes the verdict usable
    // on exactly the grid class split-root exists for.
    expect(verdict.jobs.length).toBeGreaterThan(0);
    expect(verdict.jobs.every((job) => job.reason === "dead-end")).toBe(true);
    expect(verdict.jobs.every((job) => job.proven)).toBe(true);
  });

  it("proves the AC-3-clean grid deterministically under a node budget", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const options = { maxNodes: 5_000 } as const;
    const a = proveUnfillable(dict, f.cells, f.slots, options);
    const b = proveUnfillable(dict, f.cells, f.slots, options);
    expect(b).toEqual(a);
    expect(a.status).toBe("unsolved");
  });

  it("returns a solved verdict with a verified fill on a solvable grid", () => {
    const f = gridSolvable3x3();
    const dict = new DictionaryIndex(f.words);
    const verdict = proveUnfillable(dict, f.cells, f.slots, {
      maxNodes: 5_000,
    });

    expect(verdict.status).toBe("solved");
    expect(verdict.proven).toBe(false);
    expect(verdict.proof).toBeNull();
    expect(verdict.placements.length).toBeGreaterThan(0);
    // D1: the evidence is a complete fill of the **input** grid — the winning
    // job's placements plus the root Slot's own placement.
    expectCoversInputGrid(f.words, f.cells, verdict.placements);
  });

  it("stops at the first solved job instead of running the whole root domain", () => {
    // D5: one fill settles the question. The plan has one job per root-Domain
    // word (20 on this fixture), but `proveUnfillable` must stop at the first
    // solution — the *evidence* of how many searches ran is the verdict's
    // `nodes` and its one-entry job list.
    const f = gridSolvable3x3();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots);
    expect(plan.jobs).toHaveLength(20); // the whole root domain is planned

    const verdict = proveUnfillable(dict, f.cells, f.slots, { tiers: [Infinity] });
    expect(verdict.status).toBe("solved");
    expect(verdict.jobs).toHaveLength(1); // exactly one search is reflected
    expect(verdict.winningJobIndex).toBe(0);
    expect(verdict.winningWord).toBe(plan.jobs[0].word); // ascending-first word

    const onlyJob = new DeepFiller(dict).search(
      plan.jobs[0].cells,
      plan.jobs[0].rawSlots,
      { tiers: [Infinity] }
    );
    expect(onlyJob.status).toBe("solved");
    expect(verdict.nodes).toBe(onlyJob.nodes); // not the sum of 20 searches
    expect(verdict.nodes).toBeGreaterThan(0); // the one search really ran
  });

  it("never proves anything when the node budget cuts every job", () => {
    const f = gridExhaustedButBudgetCut();
    const dict = new DictionaryIndex(f.words);
    const verdict = proveUnfillable(dict, f.cells, f.slots, {
      tiers: [Infinity],
      maxNodes: 0,
    });
    expect(verdict.status).toBe("unsolved");
    expect(verdict.proven).toBe(false);
    expect(verdict.proof).toBeNull();
    expect(verdict.reason).toBe("budget");
  });

  it("equals mergeSplitRoot over sequentially-computed job results", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const options: DeepOptions = { tiers: [Infinity] };

    const plan = planSplitRoot(dict, f.cells, f.slots);
    const sequential = runSequentially(dict, plan, options);
    const merged = mergeSplitRoot(plan, sequential);
    const direct = proveUnfillable(dict, f.cells, f.slots, options);

    expect(direct).toEqual(merged);
  });
});

// ─── Determinism and order independence ─────────────────────────────────

describe("mergeSplitRoot: determinism and result order", () => {
  it("does not depend on the order jobs finished in", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const options: DeepOptions = { tiers: [Infinity] };
    const plan = planSplitRoot(dict, f.cells, f.slots);

    const forwards = runSequentially(dict, plan, options);
    // Same searches, started in the opposite order, stored back into plan
    // order: a pool that finishes out of order must merge to the same verdict.
    const backwards: DeepResult[] = new Array(plan.jobs.length);
    for (let i = plan.jobs.length - 1; i >= 0; i--) {
      backwards[i] = new DeepFiller(dict).search(
        plan.jobs[i].cells,
        plan.jobs[i].rawSlots,
        options
      );
    }
    expect(backwards).toEqual(forwards);
    expect(mergeSplitRoot(plan, backwards)).toEqual(
      mergeSplitRoot(plan, forwards)
    );
  });

  it("aligns results by position (plan order), not by job word", () => {
    const f = gridSolvable3x3();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots, { maxJobs: 2 });
    expect(plan.jobs.map((job) => job.word)).toEqual(["BAT", "BED"]);

    const results = runSequentially(dict, plan, { tiers: [Infinity] });
    const first = results[0];
    const second = results[1];
    expect(first.status).toBe("solved");
    expect(second.status).toBe("solved");
    expect(first.placements).not.toEqual(second.placements);

    // Documented contract: `results[i]` belongs to `plan.jobs[i]`, and the
    // first solved job *in plan order* wins. Feed the same two results in the
    // opposite order and the verdict follows the position, not the fill: the
    // evidence of position 0 is that result's placements, completed with the
    // root word position 0 implies (`plan.jobs[0].word` — a result carries no
    // word of its own, so the plan is the only source for it).
    const rootSlot = plan.rootSlot;
    expect(rootSlot).toBeDefined();
    const rootPlacement = (word: string): Placement => ({
      slotId: rootSlot!.slotId,
      word,
      direction: rootSlot!.direction,
      cells: rootSlot!.cells,
    });

    const inOrder: SplitRootVerdict = mergeSplitRoot(plan, [first, second]);
    const swapped: SplitRootVerdict = mergeSplitRoot(plan, [second, first]);
    expect(inOrder.placements).toEqual([rootPlacement("BAT"), ...first.placements]);
    // `second` is BED's search, but it now sits in position 0, so the verdict
    // names position 0's word: a misaligned call is *detectably* inconsistent
    // (BAT's root with BED's crossing fill), which is exactly why the contract
    // says results must be reassembled by job index.
    expect(swapped.placements).toEqual([rootPlacement("BAT"), ...second.placements]);
    expect(inOrder.winningJobIndex).toBe(0);
    expect(swapped.winningJobIndex).toBe(0); // position, not the fill's origin
    expect(inOrder.winningWord).toBe("BAT");
    expect(swapped.winningWord).toBe("BAT"); // plan order decides the word
    expect(inOrder.jobs[0].word).toBe("BAT"); // plan order survives
    expect(swapped.jobs[0].word).toBe("BAT");
    // The aligned verdict's evidence is a real fill of the input grid.
    expectCoversInputGrid(f.words, f.cells, inOrder.placements);
  });

  it("merges the same inputs to the same verdict every time", () => {
    const f = gridExhaustedButBudgetCut();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots);
    const results = runSequentially(dict, plan, { tiers: [Infinity] });
    expect(mergeSplitRoot(plan, results)).toEqual(
      mergeSplitRoot(plan, results)
    );
  });
});

// ─── Plan kinds: the "dead" and "complete" short-circuits ───────────────

/**
 * The documented invariant on every verdict: `proven` is the *absolute* claim
 * only, so it is true exactly when `proof` is `"absolute"`. A truncated job
 * (`"relative"`) or a cut/dropped word/solved grid (`null`) always leaves it
 * false — a calling pool may render `proven` alone only because of this.
 */
function expectProofInvariant(verdict: SplitRootVerdict): void {
  expect(verdict.proven).toBe(verdict.proof === "absolute");
  if (verdict.status === "solved") expect(verdict.proven).toBe(false);
}

/** The solvable fixture, filled with its own verified fill. */
function filledSolvable(): Fixture {
  const f = gridSolvable3x3();
  const filled = new Filler(new DictionaryIndex(f.words)).fill(f.cells, f.slots, {
    maxCandidates: Infinity,
    maxNodes: Infinity,
  });
  expect(filled.status).toBe("solved");
  const cells = cloneCells(f.cells);
  if (filled.status === "solved") {
    for (const placement of filled.placements) {
      placement.cells.forEach(({ x, y }, i) => {
        cells[y][x].text = placement.word[i];
      });
    }
  }
  return { name: "filled-solvable", cells, slots: buildSlots(cells), words: f.words };
}

/**
 * The AC-3-dead 1×4 row with a letter in every cell: "filled" in the trivial
 * sense, but invalid for a 3-letter dictionary — AC-3 must win over any
 * "the grid is complete" claim.
 */
function filledButInvalid(): Fixture {
  const base = gridAc3Dead();
  const cells = cloneCells(base.cells);
  for (let x = 0; x < 4; x++) cells[0][x].text = "B";
  return { name: "filled-invalid", cells, slots: buildSlots(cells), words: base.words };
}

describe('planSplitRoot: the "dead" kind short-circuits the fan-out', () => {
  it("proves an AC-3-dead grid without running a single job", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots);
    expect(plan.kind).toBe("dead");
    expect(plan.jobs).toEqual([]);
    expect(plan.omitted).toBe(0);

    const verdict = mergeSplitRoot(plan, []);
    expect(verdict.status).toBe("unsolved");
    expect(verdict.placements).toEqual([]);
    expect(verdict.proven).toBe(true);
    expect(verdict.reason).toBe("dead-end");
    expect(verdict.proof).toBe("absolute");
    expect(verdict.nodes).toBe(0);
    expect(verdict.jobs).toEqual([]);
    expectProofInvariant(verdict);

    // The reference path agrees exactly, and it too ran no job.
    expect(proveUnfillable(dict, f.cells, f.slots)).toEqual(verdict);
  });

  it("ignores a stray results array once the plan has decided", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots);

    const solved = gridSolvable3x3();
    const stray: DeepResult = new DeepFiller(
      new DictionaryIndex(solved.words)
    ).search(solved.cells, solved.slots, { tiers: [Infinity] });
    expect(stray.status).toBe("solved");

    expect(mergeSplitRoot(plan, [stray])).toEqual(mergeSplitRoot(plan, []));
  });

  it("reports dead for a filled-but-invalid grid (AC-3 wins over complete)", () => {
    const f = filledButInvalid();
    const dict = new DictionaryIndex(f.words);
    // Every cell really does hold a letter, and the one slot is "filled"…
    for (const row of f.cells) {
      for (const cell of row) expect(cell.text).toHaveLength(1);
    }
    expect(f.slots).toHaveLength(1);
    // …but "BBBB" is no word of a 3-letter dictionary, so the grid is dead.
    const plan = planSplitRoot(dict, f.cells, f.slots);
    expect(plan.kind).toBe("dead");
    const verdict = mergeSplitRoot(plan, []);
    expect(verdict.status).toBe("unsolved");
    expect(verdict.proven).toBe(true);
    expect(verdict.reason).toBe("dead-end");
    expect(verdict.proof).toBe("absolute");
    expectProofInvariant(verdict);
    expect(proveUnfillable(dict, f.cells, f.slots)).toEqual(verdict);
  });

  it("dead wins over an explicit rootSlotId", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots, { rootSlotId: 0 });
    expect(plan.kind).toBe("dead");
    expect(mergeSplitRoot(plan, []).proven).toBe(true);
  });
});

describe('planSplitRoot: the "complete" kind reports the existing fill', () => {
  it("merges a filled grid to its own fill, in slot id order", () => {
    const f = filledSolvable();
    const dict = new DictionaryIndex(f.words);
    const plan = planSplitRoot(dict, f.cells, f.slots);
    expect(plan.kind).toBe("complete");
    expect(plan.jobs).toEqual([]);

    const fill = plan.fill ?? [];
    expect(fill.map((placement) => placement.slotId)).toEqual(
      f.slots.map((_, index) => index)
    );
    for (const placement of fill) {
      // The word is the grid's own letters, uppercased like every Placement.
      const letters = placement.cells
        .map(({ x, y }) => f.cells[y][x].text)
        .join("")
        .toUpperCase();
      expect(placement.word).toBe(letters);
      expect(f.words).toContain(placement.word);
    }

    const verdict = mergeSplitRoot(plan, []);
    expect(verdict.status).toBe("solved");
    expect(verdict.placements).toEqual(fill);
    expect(verdict.proven).toBe(false);
    expect(verdict.reason).toBeNull();
    expect(verdict.proof).toBeNull();
    expect(verdict.nodes).toBe(0);
    expect(verdict.jobs).toEqual([]);
    expectProofInvariant(verdict);
    // D1: a "complete" verdict's evidence is the input grid's own fill.
    expectCoversInputGrid(f.words, f.cells, verdict.placements);

    // The reference path runs no job either: the pool has nothing to shard.
    expect(proveUnfillable(dict, f.cells, f.slots)).toEqual(verdict);
  });

  it('reports solved with no placements for a hand-built "complete" plan without fill', () => {
    const plan: SplitRootPlan = {
      kind: "complete",
      rootSlotId: -1,
      jobs: [],
      omitted: 0,
    };
    const verdict = mergeSplitRoot(plan, []);
    expect(verdict.status).toBe("solved");
    expect(verdict.placements).toEqual([]);
    expect(verdict.proven).toBe(false);
    expect(verdict.proof).toBeNull();
    expectProofInvariant(verdict);
  });

  it('keeps an explicit rootSlotId a "split", never "complete"', () => {
    const f = filledSolvable();
    const dict = new DictionaryIndex(f.words);

    // Pointing at a real (already complete) slot: the grid is filled, but an
    // explicit id always means "split on this slot", so the plan may not claim
    // the grid itself decided the question.
    const onSlot = planSplitRoot(dict, f.cells, f.slots, { rootSlotId: 0 });
    expect(onSlot.kind).toBe("split");
    const slot0Word = f.slots[0].cells
      .map(({ x, y }) => f.cells[y][x].text)
      .join("")
      .toUpperCase();
    expect(onSlot.jobs.map((job) => job.word)).toEqual([slot0Word]);
    const onSlotVerdict = mergeSplitRoot(onSlot, []);
    expect(onSlotVerdict.status).toBe("unsolved"); // no results → inconclusive
    expect(onSlotVerdict.proven).toBe(false);
    expect(onSlotVerdict.proof).toBeNull();
    expectProofInvariant(onSlotVerdict);

    // A slot id that does not exist is an empty, inconclusive split.
    const bogus = planSplitRoot(dict, f.cells, f.slots, { rootSlotId: 99 });
    expect(bogus.kind).toBe("split");
    expect(bogus.jobs).toEqual([]);
    const bogusVerdict = mergeSplitRoot(bogus, []);
    expect(bogusVerdict.status).toBe("unsolved");
    expect(bogusVerdict.proven).toBe(false);
    expect(bogusVerdict.proof).toBeNull();
    expectProofInvariant(bogusVerdict);
  });
});

describe("mergeSplitRoot: proof invariant and plan JSON round-trip", () => {
  it('holds proven === (proof === "absolute") on every verdict this suite makes', () => {
    const unfillable = gridAc3CleanButUnfillable();
    const unfillableDict = new DictionaryIndex(unfillable.words);
    const splitPlan = planSplitRoot(unfillableDict, unfillable.cells, unfillable.slots);
    const splitResults = runSequentially(unfillableDict, splitPlan, {
      tiers: [Infinity],
    });

    const cut = gridExhaustedButBudgetCut();
    const cutDict = new DictionaryIndex(cut.words);
    const cutPlan = planSplitRoot(cutDict, cut.cells, cut.slots);

    const solvable = gridSolvable3x3();
    const solvableDict = new DictionaryIndex(solvable.words);
    const solvablePlan = planSplitRoot(solvableDict, solvable.cells, solvable.slots, {
      maxJobs: 1,
    });

    const filled = filledSolvable();
    const dead = gridAc3Dead();

    const verdicts: SplitRootVerdict[] = [
      // dead
      mergeSplitRoot(
        planSplitRoot(new DictionaryIndex(dead.words), dead.cells, dead.slots),
        []
      ),
      // complete
      mergeSplitRoot(
        planSplitRoot(
          new DictionaryIndex(filled.words),
          filled.cells,
          filled.slots
        ),
        []
      ),
      // split, exhaustive proof
      mergeSplitRoot(splitPlan, splitResults),
      // split, truncated candidate lists
      mergeSplitRoot(cutPlan, runSequentially(cutDict, cutPlan, { tiers: [1] })),
      // split, node-budget cut
      mergeSplitRoot(
        cutPlan,
        runSequentially(cutDict, cutPlan, { tiers: [Infinity], maxNodes: 0 })
      ),
      // split, a solved job
      mergeSplitRoot(
        solvablePlan,
        runSequentially(solvableDict, solvablePlan, { tiers: [Infinity] })
      ),
      // split, root words omitted
      mergeSplitRoot(
        planSplitRoot(unfillableDict, unfillable.cells, unfillable.slots, {
          maxJobs: 1,
        }),
        splitResults.slice(0, 1)
      ),
      // split, no results at all
      mergeSplitRoot(splitPlan, []),
    ];

    for (const verdict of verdicts) expectProofInvariant(verdict);
    // Two verdicts prove unsolvability here — the AC-3-dead plan and the
    // exhaustive split proof — and the invariant makes them the only two
    // absolute ones. The truncated one is `"relative"` and proves nothing.
    expect(verdicts.filter((verdict) => verdict.proven)).toHaveLength(2);
    expect(
      verdicts.filter((verdict) => verdict.proof === "absolute")
    ).toHaveLength(2);
    expect(verdicts.filter((verdict) => verdict.proof === "relative")).toHaveLength(
      1
    );
  });

  it("merges a JSON round-tripped plan to the same verdict (plans cross postMessage)", () => {
    const unfillable = gridAc3CleanButUnfillable();
    const unfillableDict = new DictionaryIndex(unfillable.words);
    const splitPlan = planSplitRoot(unfillableDict, unfillable.cells, unfillable.slots);
    const splitResults = runSequentially(unfillableDict, splitPlan, {
      tiers: [Infinity],
    });

    const completeFixture = filledSolvable();
    const completePlan = planSplitRoot(
      new DictionaryIndex(completeFixture.words),
      completeFixture.cells,
      completeFixture.slots
    );

    const deadFixture = gridAc3Dead();
    const deadPlan = planSplitRoot(
      new DictionaryIndex(deadFixture.words),
      deadFixture.cells,
      deadFixture.slots
    );

    const cases: { plan: SplitRootPlan; results: DeepResult[] }[] = [
      { plan: deadPlan, results: [] },
      { plan: completePlan, results: [] },
      { plan: splitPlan, results: splitResults },
    ];

    for (const { plan, results } of cases) {
      const roundTripped = JSON.parse(JSON.stringify(plan)) as SplitRootPlan;
      // A plan is plain JSON: the round trip loses nothing…
      expect(roundTripped).toEqual(plan);
      expect(roundTripped.kind).toBe(plan.kind);
      // …and merges to the same verdict.
      expect(mergeSplitRoot(roundTripped, results)).toEqual(
        mergeSplitRoot(plan, results)
      );
    }
  });
});
