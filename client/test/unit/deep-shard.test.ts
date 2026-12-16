import { describe, it, expect } from "vitest";
import {
  DeepFiller,
  DictionaryIndex,
  mergeSplitRoot,
  planSplitRoot,
  proveUnfillable,
} from "auto-fill";
import type { DeepResult, GridCell, RawSlot, SplitRootVerdict } from "auto-fill";
import { reassemble, shard } from "../../src/worker/deep-protocol";

/**
 * The pool's split-root fan-out, exercised without a `Worker`: exactly what
 * `workers/deep.ts` does per range (recompute the plan, search a slice of the
 * jobs) plus what `deep-pool.ts` does on the main thread (reassemble by plan
 * index, then merge).
 *
 * The point of these tests is the **pool-disabled correctness guarantee**
 * (`solver-completeness.md` §5): the sharded result must equal the sequential
 * reference `proveUnfillable`, whatever the pool size. The verdict vocabulary
 * itself belongs to the library and is not re-asserted here (only forwarded),
 * so these tests keep holding when `mergeSplitRoot` learns new verdicts.
 */

/** 3x3 with a definition cell in the middle: four crossing 3-letter slots. */
function crossCells(): GridCell[][] {
  const cells: GridCell[][] = [];
  for (let y = 0; y < 3; y++) {
    const row: GridCell[] = [];
    for (let x = 0; x < 3; x++) row.push({ x, y, definition: x === 1 && y === 1, text: "" });
    cells.push(row);
  }
  return cells;
}

function crossSlots(): RawSlot[] {
  return [
    { direction: "horizontal", cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] },
    { direction: "horizontal", cells: [{ x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }] },
    { direction: "vertical", cells: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }] },
    { direction: "vertical", cells: [{ x: 2, y: 0 }, { x: 2, y: 1 }, { x: 2, y: 2 }] },
  ];
}

/**
 * Plan once, run every job (one deep search each) through `parts` contiguous
 * ranges — the worker half of the protocol — then reassemble by plan index and
 * merge on the "main thread", exactly as `DeepPool.proveUnfillable` does.
 */
function shardedSplit(
  dict: DictionaryIndex,
  cells: GridCell[][],
  slots: RawSlot[],
  parts: number,
  options?: { maxJobs?: number }
): { jobs: number; results: DeepResult[]; verdict: SplitRootVerdict } {
  const plan = planSplitRoot(dict, cells, slots, options);
  const ranges = shard(plan.jobs.length, parts);
  const filler = new DeepFiller(dict);
  const chunks = ranges.map(([start, end]) => ({
    start,
    items: plan.jobs.slice(start, end).map((job) => filler.search(job.cells, job.rawSlots)),
  }));
  const merged = reassemble<DeepResult>(plan.jobs.length, chunks);
  expect(merged.slice(0, plan.jobs.length).every((r) => r !== undefined)).toBe(true);
  const results = merged as DeepResult[];
  // Same prefix trim as `DeepPool.proveUnfillable`: one fill settles the
  // question, so the tail is dropped exactly like the sequential loop's `break`.
  const solvedAt = results.findIndex((r) => r.status === "solved");
  const trimmed = solvedAt >= 0 ? results.slice(0, solvedAt + 1) : results;
  return { jobs: plan.jobs.length, results: trimmed, verdict: mergeSplitRoot(plan, trimmed) };
}

describe("split-root sharding", () => {
  it("splits a two-job proof across 1, 2 and 4 workers, all equal to the reference", () => {
    // CAT/TMS and DOG/GAS are two independent fills, so the root slot has two
    // surviving candidates and the plan has two jobs.
    const dict = new DictionaryIndex(["CAT", "TMS", "DOG", "GAS"]);
    const cells = crossCells();
    const slots = crossSlots();
    const reference = proveUnfillable(dict, cells, slots);
    expect(reference.status).toBe("solved");

    for (const parts of [1, 2, 4]) {
      const { jobs, results, verdict } = shardedSplit(dict, cells, slots, parts);
      expect(jobs).toBe(2);
      // Identical to the sequential reference, `nodes`/`jobs` summary included:
      // the tail after the first solved job is dropped, not merged.
      expect(verdict).toEqual(reference);
      expect(results).toHaveLength(reference.jobs.length);
      // Plan order, not completion order: the first solved job wins.
      expect(verdict.placements).toEqual(reference.placements);
    }
  });

  it("forwards the plan-level verdict of an AC-3-dead grid (kind: \"dead\")", () => {
    // CAT alone cannot cross itself on this grid, so AC-3 empties a Domain
    // before the split ever runs: the plan is `kind: "dead"` with no jobs, and
    // the merge answers from the diagnosis alone. That used to be the
    // inconclusive `reason: "budget"`; the pool must forward the new verdict
    // untouched (it never re-derives it), which is what this pins.
    const dict = new DictionaryIndex(["CAT"]);
    const cells = crossCells();
    const slots = crossSlots();
    const plan = planSplitRoot(dict, cells, slots);
    expect(plan.kind).toBe("dead");
    expect(plan.jobs).toHaveLength(0);

    const reference = proveUnfillable(dict, cells, slots);
    expect(reference.status).toBe("unsolved");
    expect(reference.proven).toBe(true);
    expect(reference.reason).toBe("dead-end");
    expect(reference.proof).toBe("absolute");

    for (const parts of [1, 4]) {
      // No job to fan out: the pool posts no split-run at all and merges an
      // empty result list, which must still produce the same proof.
      expect(shardedSplit(dict, cells, slots, parts).verdict).toEqual(reference);
    }
  });

  it("forwards an already-complete grid as solved without any job", () => {
    // CAT / TMS cross correctly: rows CAT, TMS and columns CAT, TMS.
    const cells = crossCells();
    const letters: [number, number, string][] = [
      [0, 0, "C"], [1, 0, "A"], [2, 0, "T"],
      [0, 1, "A"], [2, 1, "M"],
      [0, 2, "T"], [1, 2, "M"], [2, 2, "S"],
    ];
    for (const [x, y, text] of letters) cells[y][x] = { ...cells[y][x], text };
    const dict = new DictionaryIndex(["CAT", "TMS"]);
    const plan = planSplitRoot(dict, cells, crossSlots());
    expect(plan.kind).toBe("complete");
    expect(plan.jobs).toHaveLength(0);

    const reference = proveUnfillable(dict, cells, crossSlots());
    expect(reference.status).toBe("solved");
    expect(reference.proven).toBe(false);
    expect(reference.placements.map((p) => p.word)).toEqual(["CAT", "TMS", "CAT", "TMS"]);
    expect(shardedSplit(dict, cells, crossSlots(), 4).verdict).toEqual(reference);
  });

  it("keeps a job-capped plan honestly unproven", () => {
    const dict = new DictionaryIndex(["CAT", "TMS", "DOG", "GAS"]);
    const cells = crossCells();
    const slots = crossSlots();
    const capped = shardedSplit(dict, cells, slots, 4, { maxJobs: 1 });
    // One root word was dropped, so no verdict may claim the grid is
    // unfillable — the library reports that as an incomplete (budget) plan.
    expect(capped.jobs).toBe(1);
    expect(planSplitRoot(dict, cells, slots, { maxJobs: 1 }).omitted).toBe(1);
    expect(capped.verdict.proven).toBe(false);
    expect(capped.verdict.proof).toBeNull();
  });
});
