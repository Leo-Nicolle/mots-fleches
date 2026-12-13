/**
 * Message protocol of the deep-search worker pool (`solver-completeness.md`
 * §5, phases 5-6).
 *
 * The dictionary only exists **inside** the workers (each one builds its own
 * ~461k-word `DictionaryIndex`), so every plan has to be computed in a worker,
 * not on the main thread. This module is the contract between the two sides.
 * Payloads are plain JSON only: no class instances, no `Map`s, no BitSets.
 *
 * Two rules follow from that and are worth knowing before touching it:
 *
 * - `split-run` carries a job **range**, never the job grids: the worker
 *   recomputes `planSplitRoot` from the same dictionary and grid, which is
 *   deterministic (same dict + same grid ⇒ same plan), so every worker agrees
 *   on the job list without shipping thousands of grids through `postMessage`.
 * - Every request carries an `id` and every reply echoes it, so the pool can
 *   reassemble results **by plan index** whatever order the workers finish in.
 *   Completion order therefore never influences the answer.
 * - Budgets are per **unit of work** (one job, one candidate, one call), never
 *   per worker: an interrupted batch of candidates must not starve the ones
 *   behind it.
 */
import type {
  DeepResult,
  SplitRootVerdict,
  UnblockCandidate,
  UnblockSolution,
} from "auto-fill";
import type { GridState } from "grid";

/**
 * Options the pool forwards to a worker: the serializable subset of the
 * library's `DeepOptions` / `ExploreOptions`.
 *
 * `shouldStop` and `onSolution` are functions and `priority` is a `Map`, so
 * none of them can cross `postMessage`. Everything that does cross is plain
 * JSON.
 */
export interface DeepRequestOptions {
  /** Unblocking: try clearing every word with letters (`ExploreOptions.clearAnyWord`). */
  clearAnyWord?: boolean;
  /**
   * Deterministic node budget of one deep search (split-root: per job). This is
   * the bound that makes a result reproducible, so prefer it over
   * {@link timeBudgetMs} whenever the answer has to be repeated.
   */
  maxNodes?: number;
  /**
   * Wall-clock budget of one unit of deep work — measured as the binding
   * constraint (5-160 nodes/s on real grids, so a node ceiling alone can run
   * for minutes in a worker that cannot be interrupted):
   *
   * - `split-run`: one **job** (default `DEFAULT_PROOF_TIME_BUDGET_MS`, 4 s);
   * - `verify-edits`: one **candidate** (default
   *   `DEFAULT_VERIFY_TIME_BUDGET_MS`, 1.5 s);
   * - `plan-edits` / `explore`: the whole call (one planning step, or one
   *   compound exploration).
   *
   * A clock cut surfaces as `reason: "budget"` — inconclusive, never a verdict,
   * so a clock can make results *fewer* but can never manufacture a
   * `proven: true`. What it *does* change is which results are inconclusive, so
   * a timed run is not reproducible; the node budgets remain the deterministic
   * bound. Pass `Infinity` to opt out entirely.
   */
  timeBudgetMs?: number;
  /**
   * Cap on the number of split-root jobs (default
   * {@link DEFAULT_MAX_JOBS}). Dropping root words makes any verdict
   * *unproven* — the merge reports `reason: "budget"`, never "unsolvable".
   */
  maxJobs?: number;
  /** Force the split-root slot instead of the MRV pick. */
  rootSlotId?: number;
  /** 1 = single edits, fanned out; >1 = compound edits, one worker. */
  maxEdits?: number;
  /** Deterministic node budget of one candidate verification. */
  maxNodesPerEdit?: number;
  /** Candidate-cap ladder forwarded to the deep tier (tests use `[Infinity]`). */
  tiers?: readonly number[];
}

/** Options of the two split-root messages (a subset of the above). */
export interface SplitOptions {
  rootSlotId?: number;
  maxJobs?: number;
}

/** `split-plan` → the job list, summarised to the words (enough to shard). */
export interface SplitPlanRequest {
  id: number;
  type: "split-plan";
  grid: GridState;
  options?: SplitOptions;
}

/** `split-run` → one `DeepResult` per job in `range`, in plan order. */
export interface SplitRunRequest {
  id: number;
  type: "split-run";
  grid: GridState;
  /** Half-open job range `[start, end)` in plan order. */
  range: [number, number];
  options?: DeepRequestOptions;
}

/** `split-merge` → the aggregate verdict, merged in plan order. */
export interface SplitMergeRequest {
  id: number;
  type: "split-merge";
  grid: GridState;
  /** Per-job results in plan order (the pool reassembles them by index). */
  results: DeepResult[];
  options?: DeepRequestOptions;
}

/** `plan-edits` → the shardable unblocking work list. */
export interface PlanEditsRequest {
  id: number;
  type: "plan-edits";
  grid: GridState;
  options?: DeepRequestOptions;
}

/** `verify-edits` → one solution (or `null`) per candidate, in input order. */
export interface VerifyEditsRequest {
  id: number;
  type: "verify-edits";
  grid: GridState;
  candidates: UnblockCandidate[];
  options?: DeepRequestOptions;
}

/** `rank-solutions` → the tier's total order, applied to a merged list. */
export interface RankSolutionsRequest {
  id: number;
  type: "rank-solutions";
  solutions: UnblockSolution[];
  /** Layout repairs have their own order (`rankRepairs`). */
  repairs?: boolean;
}

/**
 * `explore` → the whole sequential pipeline on one worker. Only used for
 * compound edits (`maxEdits > 1`), whose levels depend on verification
 * feedback and therefore cannot be sharded.
 */
export interface ExploreRequest {
  id: number;
  type: "explore";
  grid: GridState;
  options?: DeepRequestOptions;
}

/**
 * `repair` → the grid's layout changed until it fills (`repairLayout`), or
 * null. Each worker explores its own random path: same seed, same path.
 */
export interface RepairRequest {
  id: number;
  type: "repair";
  grid: GridState;
  seed: number;
  timeBudgetMs: number;
}

export type DeepRequest =
  | SplitPlanRequest
  | SplitRunRequest
  | SplitMergeRequest
  | PlanEditsRequest
  | VerifyEditsRequest
  | RankSolutionsRequest
  | ExploreRequest
  | RepairRequest;

/** Reply envelope: `result` on success, an error message otherwise. */
export type DeepReply<T> =
  | { id: number; ok: true; result: T }
  | { id: number; ok: false; error: string };

/** Reply of `split-plan`: what the pool needs to shard and re-merge. */
export interface SplitPlanSummary {
  /** MRV-minimal incomplete slot, or -1 when there is nothing to split. */
  rootSlotId: number;
  /** The root-domain words that became jobs, in plan order. */
  words: string[];
  /** Root words dropped by `maxJobs` (0 = complete split). */
  omitted: number;
}

/** Per-message-type reply shapes, for reference at the call sites. */
export interface DeepReplyMap {
  "split-plan": SplitPlanSummary;
  "split-run": DeepResult[];
  "split-merge": SplitRootVerdict;
  "plan-edits": UnblockCandidate[];
  "verify-edits": (UnblockSolution | null)[];
  "rank-solutions": UnblockSolution[];
  explore: UnblockSolution[];
  repair: UnblockSolution | null;
}

/**
 * Split `total` items into at most `parts` contiguous, non-empty ranges, in
 * ascending order.
 *
 * Ranges are contiguous (not interleaved) because a range is what a worker
 * receives and what the results are reassembled against; contiguous also keeps
 * a proven-dead prefix together on one worker. The split is a pure function of
 * `(total, parts)`, so every worker derives the same job list from its range
 * no matter when it was dispatched.
 *
 * @param total - number of items to split (0 ⇒ no ranges).
 * @param parts - requested parallelism; clamped to `[1, total]`.
 */
export function shard(total: number, parts: number): [number, number][] {
  const count = Math.max(0, Math.floor(total));
  if (count === 0) return [];
  const n = Math.min(Math.max(1, Math.floor(parts) || 1), count);
  const base = Math.floor(count / n);
  const extra = count % n;
  const ranges: [number, number][] = [];
  let start = 0;
  for (let i = 0; i < n; i++) {
    const size = base + (i < extra ? 1 : 0);
    ranges.push([start, start + size]);
    start += size;
  }
  return ranges;
}

/**
 * Put chunk results back at their original index.
 *
 * The pool always merges by index and never in completion order, which is what
 * makes a fan-out byte-identical to the sequential path. Holes (a chunk that
 * returned fewer items than its range) stay `undefined` so the caller has to
 * decide — a silently shortened list would be a wrong answer, not a missing
 * one.
 *
 * @param total - length of the reassembled array.
 * @param chunks - `start` is the chunk's first original index; `items` are its
 *   results in order.
 */
export function reassemble<T>(
  total: number,
  chunks: { start: number; items: readonly T[] }[]
): (T | undefined)[] {
  const out: (T | undefined)[] = new Array(Math.max(0, total));
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.items.length; i++) {
      const index = chunk.start + i;
      if (index >= 0 && index < out.length) out[index] = chunk.items[i];
    }
  }
  return out;
}
