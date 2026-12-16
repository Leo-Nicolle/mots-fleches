import type { Grid } from "grid";
import type { DeepResult, SplitRootVerdict, UnblockCandidate, UnblockSolution } from "auto-fill";
import {
  reassemble,
  shard,
  type DeepReply,
  type DeepRequest,
  type DeepRequestOptions,
  type SplitPlanSummary,
  type SplitOptions,
} from "./deep-protocol";

/** Dictionary payload every deep worker is fed (same shape as the theme worker's). */
export interface DeepDictionary {
  words: string[];
  bannedWords: string[];
  /** Words the machine never places by itself (`offensiveWords`). */
  autoBanned: string[];
  /** Knowability grade per word of `words` (`freq.bin`), when the locale has one. */
  frequencies?: Uint8Array | null;
}

/**
 * Hard cap on the pool (large machines only, see {@link poolSize}).
 *
 * **Measured cost: ~125 MB per worker** (56 MB JS heap + 69 MB typed arrays,
 * `auto-fill/bench/DEEP-RESULTS.md`) for the real 460k-word dictionary. The
 * dictionary copy is the scarce resource here, not the thread — which is why
 * the cap is 4 only on machines that can afford half a gigabyte of workers.
 */
export const MAX_POOL_SIZE = 4;

/** Pool cap on small machines (fewer than 8 cores): 2 workers, ~250 MB. */
export const SMALL_POOL_SIZE = 2;

/**
 * Default cap on split-root jobs.
 *
 * `planSplitRoot` builds one job per word of the MRV-minimal root domain, and
 * that domain can be thousands of words wide on a nearly empty grid. Every job
 * is a grid copy plus a complete search, so an uncapped split can exhaust the
 * tab's memory. Capping keeps the work bounded, and — because a plan that drops
 * root words cannot prove anything — `omitted > 0` makes the verdict come back
 * as `reason: "budget"`, `proven: false`: honestly inconclusive, never a false
 * "unsolvable". Callers can raise it through `options.maxJobs`.
 */
export const DEFAULT_MAX_JOBS = 512;

/**
 * Default node budget of one split-root job (`proveUnfillable`).
 *
 * Measured (`auto-fill/bench/DEEP-RESULTS.md`): deep search runs at 5-160
 * nodes/s on real grids, so 1e5 nodes is ~13 min and a wide-domain 13×10 proof
 * does not finish within 45 s (254 nodes). A worker deep search **cannot be
 * interrupted** (no `shouldStop` across `postMessage`, see the class JSDoc), so
 * an unbounded default would be an unkillable hang rather than a slow answer.
 * 20 000 nodes is a few minutes at the measured rate — already generous for a
 * per-job budget — and a proof that needs more is reported as `budget`
 * (inconclusive), which is the honest result anyway. Override per call.
 */
export const DEFAULT_PROOF_MAX_NODES = 20_000;

/**
 * Default node budget of **one** unblocking candidate verification
 * (`exploreUnblocks`).
 *
 * Measured: per-edit searches on real solvable grids take **1-9 nodes / 34-64
 * ms**, so 2 000 is two orders of magnitude of headroom. It is deliberately
 * lower than a proof's budget because the fan-out runs one of these per
 * candidate edit (dozens per grid): the pool's win is setup throughput, so a
 * per-edit budget that lets one candidate run for minutes would serialize the
 * whole fan-out on its slowest member. Override per call.
 */
export const DEFAULT_VERIFY_MAX_NODES_PER_EDIT = 2_000;

/**
 * Default **wall-clock** budget of one split-root job (`proveUnfillable`).
 *
 * Measured (`auto-fill/bench/DEEP-RESULTS.md`): what actually binds is nodes/s,
 * and 5 nodes/s in the worst case means the node ceiling alone can run for
 * minutes in a worker that cannot be interrupted — so a job also gets a clock.
 * 4 s is long enough for the easy jobs that make up most of a root domain and
 * short enough that a pathological one cannot hold the whole proof hostage: it
 * comes back `reason: "budget"` (inconclusive), which the merge reports
 * honestly as unproven.
 *
 * A clock cut makes the *set* of inconclusive jobs timing-dependent, which is
 * acceptable for interactive use — `proven: true` requires every job to be
 * conclusive, so a clock can only remove proofs, never invent one. The node
 * budgets stay the deterministic bound; pass `timeBudgetMs: Infinity` to opt
 * out.
 */
export const DEFAULT_PROOF_TIME_BUDGET_MS = 4_000;

/**
 * Default **wall-clock** budget of one candidate verification
 * (`exploreUnblocks`), applied per candidate, never per batch.
 *
 * The plan's per-edit figure (≈200 ms of measured search) plus the 30-40 ms of
 * AC-3 setup that dominates each candidate leaves each edit well inside a
 * second; 1.5 s is where a candidate is either about to answer or is lost in
 * the tree. Past it the candidate is dropped as inconclusive — it can never
 * become a verified solution. Override per call, or pass `Infinity` to be bound
 * by {@link DEFAULT_VERIFY_MAX_NODES_PER_EDIT} alone.
 */
export const DEFAULT_VERIFY_TIME_BUDGET_MS = 1_500;

/**
 * Wall-clock budget of one layout repair (every worker runs it once, side by
 * side). Measured on a 13×20 grid with three long theme words: the first
 * repair comes after 2–6 s, the rest of the time makes it smaller.
 */
export const DEFAULT_REPAIR_TIME_BUDGET_MS = 12_000;

/**
 * Number of deep workers to run, from the core count.
 *
 * `cap = hardwareConcurrency >= 8 ? 4 : 2`, then
 * `min(cap, max(1, hardwareConcurrency - 1))` — so **1-2 workers on small and
 * mobile machines** (2 cores ⇒ 1, 3-7 ⇒ 2) and **4 only from 8 cores up**.
 *
 * Data-driven (`auto-fill/bench/DEEP-RESULTS.md`): the pool's real win is
 * *setup throughput* (41 candidate edits = 1.6 s sequential at 30-40 ms of
 * fixed AC-3 setup each), not deep-search node rate — deep search is 5-160
 * nodes/s, i.e. the tree is the limiter, not the cores. Meanwhile each worker
 * costs ~125 MB, so scaling workers with cores on a 4-core laptop would spend
 * 500 MB to buy nothing.
 *
 * @param cores - core count; defaults to `navigator.hardwareConcurrency` (2
 *   when unavailable). Exported for tests and for callers that want to predict
 *   the pool size.
 */
export function poolSize(cores: number = detectCores()): number {
  const cap = cores >= 8 ? MAX_POOL_SIZE : SMALL_POOL_SIZE;
  return Math.min(cap, Math.max(1, cores - 1));
}

/** Core count of the host, with the 2-core assumption used everywhere else. */
function detectCores(): number {
  return typeof navigator !== "undefined" && navigator.hardwareConcurrency
    ? navigator.hardwareConcurrency
    : 2;
}

interface Pending<T> {
  worker: Worker;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
}

/**
 * Worker pool for the deep-search tier (`solver-completeness.md` §5, phases
 * 5-6).
 *
 * The pool owns *all* browser-side deep search: proving a grid unfillable
 * (split-root across workers) and finding verified unblocking edits (one deep
 * search per candidate edit). It is never touched by the interactive click
 * path — `canPlace` keeps its bounded ladder — and it adds no UI.
 *
 * **Lazy by design.** Nothing is created at app start: the first deep request
 * builds the workers and feeds them the dictionary (a ~461k-word
 * `DictionaryIndex` rebuild each). **Measured cost: ~125 MB per worker**
 * (56 MB heap + 69 MB typed arrays, `auto-fill/bench/DEEP-RESULTS.md`), which
 * is why {@link poolSize} is 1-2 on small machines and 4 only from 8 cores up.
 * A session that never asks for a proof never pays for one.
 *
 * **Bounded by default.** Deep search measured 5-160 nodes/s, so an unbounded
 * budget in an uninterruptible worker is a hang, not an answer: proofs default
 * to {@link DEFAULT_PROOF_MAX_NODES} / {@link DEFAULT_PROOF_TIME_BUDGET_MS} per
 * job, candidate verifications to {@link DEFAULT_VERIFY_MAX_NODES_PER_EDIT} /
 * {@link DEFAULT_VERIFY_TIME_BUDGET_MS} per edit. Anything that needs more comes
 * back as `budget` — inconclusive, never a verdict. The clock budgets make the
 * *set* of inconclusive results timing-dependent (fine for interactive use,
 * since a proof needs every job conclusive and a clock can only remove proofs);
 * the node budgets are the reproducible bound, and `timeBudgetMs: Infinity`
 * opts out of the clock entirely.
 *
 * **Deterministic merge.** Jobs are sharded into contiguous ranges and results
 * are reassembled **by plan index**, never in completion order, then merged and
 * ranked in a worker. So a 4-worker run and a 1-worker run produce the same
 * answer, and the answer cannot depend on which worker was faster.
 *
 * **Correct at size 1.** With `poolSize() === 1` every job still goes through
 * the same shard → verify → merge pipeline (one range covering everything), so
 * the "pool disabled" path is the same code, not a special case.
 *
 * **No main-thread fallback.** The dictionary lives in the workers only, so a
 * host without `Worker` cannot run the deep tier at all. The pool rejects with
 * an explicit error rather than reporting an unproven verdict as a proof.
 *
 * **Protocol limitations** (why the option list is shorter than the library's
 * `DeepOptions`/`ExploreOptions`, see `deep-protocol.ts`):
 *
 * - `priority` is a `Map`, so a theme-biased deep search cannot cross
 *   `postMessage`; a caller that wants one would need an entries array in the
 *   protocol, rebuilt into a `Map` worker-side. Not implemented.
 * - `shouldStop` and `onSolution` are functions: a deep request inside a worker
 *   cannot be interrupted and cannot stream. The only bounds are `maxNodes` /
 *   `maxNodesPerEdit` (deterministic) plus `timeBudgetMs` (a clock cut that can
 *   only make a result inconclusive), and the only way to stop a running search
 *   is to kill the workers — {@link cancel} (or {@link destroy}) — which loses
 *   the pool and every other in-flight request with it.
 * - `timeBudgetMs` *is* offered (measured to be the binding constraint), but it
 *   is a clock: it can shorten the set of results, never manufacture a verdict.
 *   Prefer the node budgets whenever a run has to be reproducible.
 */
export class DeepPool {
  private workers: Worker[] = [];
  /** In-flight requests by id, shared across workers. */
  private pending = new Map<number, Pending<unknown>>();
  private nextId = 1;
  /** Resolves once the workers exist and every one has the dictionary. */
  private ready: Promise<void> | null = null;

  constructor(private readonly getDictionary: () => DeepDictionary | null) {}

  /** Live worker count (0 before the first request, or after cancel/destroy). */
  get size(): number {
    return this.workers.length;
  }

  /**
   * Cancel in-flight deep work.
   *
   * A worker deep search is uninterruptible (see the class JSDoc), so the only
   * honest way to stop one is to kill the workers: they are terminated, every
   * pending request is rejected with a `cancelled` error, and the pool is reset
   * so the next request lazily rebuilds it and replays the current dictionary.
   * Callers must treat the rejection as "no answer", never as a verdict.
   */
  cancel(): void {
    this._teardown("cancelled");
  }

  /**
   * Terminate every worker and drop the pool (the next request recreates it).
   * Same teardown as {@link cancel}, with a `destroyed` reason so a shutdown
   * can be told apart from a user cancellation in the logs.
   */
  destroy(): void {
    this._teardown("destroyed");
  }

  private _teardown(reason: "cancelled" | "destroyed"): void {
    const workers = this.workers;
    this.workers = [];
    this.ready = null;
    const message =
      reason === "cancelled"
        ? "[deep-pool] cancelled: the deep search was stopped before it answered"
        : "[deep-pool] destroyed";
    for (const [, entry] of this.pending) entry.reject(new Error(message));
    this.pending.clear();
    for (const worker of workers) worker.terminate();
  }

  /**
   * Feed a new dictionary to an existing pool (locale change). A pool that has
   * not been created yet needs nothing: `_create` reads the getter.
   */
  setDictionary(dictionary: DeepDictionary): void {
    if (this.workers.length === 0) return;
    const workers = this.workers;
    const reload = Promise.all(workers.map((w) => this._load(w, dictionary))).then(
      () => undefined
    );
    this.ready = reload;
    // A failed refeed must not poison every later request: drop the ready
    // pointer so the next one rebuilds the pool from scratch.
    reload.catch((err) => {
      console.error("[deep-pool] dictionary reload failed:", err);
      if (this.ready === reload) this.ready = null;
    });
  }

  /**
   * Prove whether the grid can be filled at all, or that it cannot.
   *
   * Split-root across the pool: the plan is computed in a worker (the
   * dictionary lives there), the jobs are sharded into contiguous ranges, every
   * worker proves its range with a complete search bounded by
   * `options.maxNodes` **per job**, and the per-job results are reassembled by
   * index and merged. The verdict is the library's, forwarded untouched:
   * `status: "solved"` carries a fill; `proven: true` means no fill exists —
   * either because every root word was searched to a conclusive, un-truncated
   * verdict, or because the plan itself diagnosed the grid before splitting
   * (AC-3-dead). `reason: "budget"` with `proven: false` is inconclusive —
   * never render it as "unsolvable".
   */
  async proveUnfillable(
    grid: Grid,
    options: DeepRequestOptions = {}
  ): Promise<SplitRootVerdict> {
    await this._ensure();
    const snapshot = grid.serialize();
    const split: SplitOptions = {
      rootSlotId: options.rootSlotId,
      maxJobs: options.maxJobs ?? DEFAULT_MAX_JOBS,
    };
    // A finite per-job budget is not an optimisation, it is what keeps an
    // uninterruptible worker honest: see DEFAULT_PROOF_MAX_NODES and
    // DEFAULT_PROOF_TIME_BUDGET_MS.
    const requestOptions: DeepRequestOptions = {
      ...options,
      ...split,
      maxNodes: options.maxNodes ?? DEFAULT_PROOF_MAX_NODES,
      timeBudgetMs: options.timeBudgetMs ?? DEFAULT_PROOF_TIME_BUDGET_MS,
    };
    const plan = await this._one<SplitPlanSummary>({
      id: this.nextId++,
      type: "split-plan",
      grid: snapshot,
      options: split,
    });
    const total = plan.words.length;
    const ranges = shard(total, this.workers.length);
    // `ranges.length === 0` (nothing to split — an AC-3-dead or already-complete
    // grid, or a `rootSlotId` with no domain) still goes through the merge: the
    // library derives that verdict from the plan itself, and for an ordinary
    // empty plan reports it as inconclusive "budget".
    const chunkResults = await Promise.all(
      ranges.map(([start, end], workerIndex) =>
        this._ask<DeepResult[]>(workerIndex, {
          id: this.nextId++,
          type: "split-run",
          grid: snapshot,
          range: [start, end],
          options: requestOptions,
        })
      )
    );
    const merged = reassemble<DeepResult>(
      total,
      ranges.map(([start], i) => ({ start, items: chunkResults[i] }))
    );
    const results = merged.filter((r): r is DeepResult => r !== undefined);
    if (results.length !== total) {
      // A shortened job list would be reported by mergeSplitRoot as
      // "inconclusive", which is honest but hides a real failure. Fail loudly.
      throw new Error(
        `[deep-pool] split-run returned ${results.length}/${total} job results`
      );
    }
    // One fill settles the question: the merge only ever uses the first solved
    // job in plan order, so the sequential `proveUnfillable` stops there and its
    // `nodes`/`jobs` cover that prefix only. A fan-out cannot skip the tail (it
    // is already in flight), so it drops it here instead — same answer, same
    // summary, byte-for-byte, whatever the completion order.
    const solvedAt = results.findIndex((r) => r.status === "solved");
    const mergedResults = solvedAt >= 0 ? results.slice(0, solvedAt + 1) : results;
    return this._one<SplitRootVerdict>({
      id: this.nextId++,
      type: "split-merge",
      grid: snapshot,
      results: mergedResults,
      options: requestOptions,
    });
  }

  /**
   * Find grid edits whose edited grid really fills, ranked (search-verified
   * tier of `unblocking.md`).
   *
   * Fan-out: the candidate list is planned **once** in a worker, then sharded
   * across the pool with one deep search per candidate, and the merged
   * solutions are ranked by the library's total order — the same array a
   * sequential `exploreUnblocks` returns. Compound edits (`maxEdits > 1`)
   * depend on the verification feedback of the previous level, so they run in
   * one worker as the whole sequential pipeline.
   *
   * `[]` means "no verified unblock found" — never "this grid cannot be
   * unblocked"; only {@link proveUnfillable} may claim that.
   */
  async exploreUnblocks(
    grid: Grid,
    options: DeepRequestOptions = {}
  ): Promise<UnblockSolution[]> {
    await this._ensure();
    const snapshot = grid.serialize();
    // Measured: 1-9 nodes per candidate on real solvable grids, so this default
    // is generous — and it bounds the slowest candidate of the fan-out, which
    // is what would otherwise serialize the whole pool. The clock budget does
    // the same for the pathological ones. See
    // DEFAULT_VERIFY_MAX_NODES_PER_EDIT / DEFAULT_VERIFY_TIME_BUDGET_MS.
    const requestOptions: DeepRequestOptions = {
      ...options,
      maxNodesPerEdit: options.maxNodesPerEdit ?? DEFAULT_VERIFY_MAX_NODES_PER_EDIT,
      timeBudgetMs: options.timeBudgetMs ?? DEFAULT_VERIFY_TIME_BUDGET_MS,
    };
    if ((requestOptions.maxEdits ?? 1) > 1) {
      return this._ask<UnblockSolution[]>(0, {
        id: this.nextId++,
        type: "explore",
        grid: snapshot,
        options: requestOptions,
      });
    }
    const candidates = await this._one<UnblockCandidate[]>({
      id: this.nextId++,
      type: "plan-edits",
      grid: snapshot,
      options: requestOptions,
    });
    if (candidates.length === 0) return [];
    const ranges = shard(candidates.length, this.workers.length);
    const chunkSolutions = await Promise.all(
      ranges.map(([start, end], workerIndex) =>
        this._ask<(UnblockSolution | null)[]>(workerIndex, {
          id: this.nextId++,
          type: "verify-edits",
          grid: snapshot,
          candidates: candidates.slice(start, end),
          options: requestOptions,
        })
      )
    );
    const merged = reassemble<UnblockSolution | null>(
      candidates.length,
      ranges.map(([start], i) => ({ start, items: chunkSolutions[i] }))
    );
    const solutions = merged.filter((s): s is UnblockSolution => !!s);
    if (solutions.length === 0) return [];
    return this._one<UnblockSolution[]>({
      id: this.nextId++,
      type: "rank-solutions",
      solutions,
    });
  }

  /**
   * Rearrange the clue cells until the grid fills: as few added as possible,
   * others taken away in exchange. For grids no single edit can fix.
   *
   * The search is random, so every worker runs it with its own seed and the
   * distinct results are ranked together. `[]` proves nothing about the grid.
   */
  async repairLayout(grid: Grid, timeBudgetMs = DEFAULT_REPAIR_TIME_BUDGET_MS): Promise<UnblockSolution[]> {
    await this._ensure();
    const snapshot = grid.serialize();
    const found = await Promise.all(
      this.workers.map((_, i) =>
        this._ask<UnblockSolution | null>(i, {
          id: this.nextId++,
          type: "repair",
          grid: snapshot,
          seed: i + 1,
          timeBudgetMs,
        })
      )
    );
    const solutions = found.filter((s): s is UnblockSolution => !!s);
    if (solutions.length === 0) return [];
    return this._one<UnblockSolution[]>({ id: this.nextId++, type: "rank-solutions", solutions, repairs: true });
  }

  /** Create the pool on first use; resolve once every worker has the dictionary. */
  private _ensure(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = this._create();
    // Do not cache a failed creation: the next request retries (e.g. after the
    // dictionary finished loading).
    this.ready.catch(() => {
      this.ready = null;
    });
    return this.ready;
  }

  private async _create(): Promise<void> {
    // Retry safety: a failed dictionary reload resets `ready`, and the next
    // request rebuilds the pool — never leak the previous workers.
    for (const worker of this.workers) worker.terminate();
    this.workers = [];
    if (typeof Worker === "undefined") {
      // The dictionary is rebuilt inside the workers (~461k words); there is no
      // "run it on the main thread" fallback that would not re-download and
      // re-index the whole dictionary on the calling thread. Refusing is the
      // only honest option: a deep verdict must never be faked.
      throw new Error(
        "[deep-pool] Worker is unavailable: the deep tier needs its dictionary indexed in a worker"
      );
    }
    const dictionary = this.getDictionary();
    if (!dictionary) {
      throw new Error("[deep-pool] dictionary not loaded yet");
    }
    const size = poolSize();
    this.workers = [];
    for (let i = 0; i < size; i++) {
      const worker = new Worker(new URL("./workers/deep", import.meta.url), {
        type: "module",
      });
      worker.addEventListener("message", (evt: MessageEvent) =>
        this._onReply(worker, evt)
      );
      worker.addEventListener("error", (evt) =>
        this._onWorkerError(worker, evt)
      );
      this.workers.push(worker);
    }
    await Promise.all(this.workers.map((w) => this._load(w, dictionary)));
  }

  /** Post the dictionary and wait for the worker's `{ type: "loaded" }`. */
  private _load(worker: Worker, dictionary: DeepDictionary): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const onMessage = (evt: MessageEvent) => {
        if (evt.data && evt.data.type === "loaded") {
          cleanup();
          resolve();
        }
      };
      const onError = (evt: ErrorEvent) => {
        cleanup();
        reject(new Error(`[deep-pool] worker failed to load: ${evt.message || evt}`));
      };
      const cleanup = () => {
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      try {
        worker.postMessage({
          words: dictionary.words,
          bannedWords: dictionary.bannedWords,
          autoBanned: dictionary.autoBanned,
          frequencies: dictionary.frequencies,
        });
      } catch (err) {
        cleanup();
        reject(new Error(`[deep-pool] dictionary postMessage failed: ${err}`));
      }
    });
  }

  /** Route a reply to its request by id (order of arrival is irrelevant). */
  private _onReply(worker: Worker, evt: MessageEvent) {
    const data = evt.data as DeepReply<unknown> | undefined;
    if (!data || typeof data.id !== "number") return;
    const entry = this.pending.get(data.id);
    if (!entry) return;
    this.pending.delete(data.id);
    if (data.ok) entry.resolve(data.result);
    else entry.reject(new Error(`[deep-pool] worker error: ${data.error}`));
  }

  /** Fail every request issued to a crashed worker instead of hanging. */
  private _onWorkerError(worker: Worker, evt: ErrorEvent) {
    console.error("[deep-pool] worker crashed:", evt.message || evt);
    for (const [id, entry] of [...this.pending]) {
      if (entry.worker === worker) {
        this.pending.delete(id);
        entry.reject(new Error(`[deep-pool] worker crashed: ${evt.message || evt}`));
      }
    }
  }

  /** Send one request to a specific worker and await its reply. */
  private _ask<T>(workerIndex: number, request: DeepRequest): Promise<T> {
    const worker = this.workers[workerIndex % this.workers.length];
    if (!worker) {
      return Promise.reject(new Error("[deep-pool] no worker available"));
    }
    return new Promise<T>((resolve, reject) => {
      this.pending.set(request.id, {
        worker,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      try {
        worker.postMessage(request);
      } catch (err) {
        this.pending.delete(request.id);
        reject(new Error(`[deep-pool] postMessage("${request.type}") failed: ${err}`));
      }
    });
  }

  /** Send one request to the least loaded worker (plan/merge/rank steps). */
  private _one<T>(request: DeepRequest): Promise<T> {
    return this._ask<T>(this._leastBusy(), request);
  }

  /**
   * Worker with the fewest in-flight requests, ties by index. The choice only
   * decides *where* a plan/merge/rank step runs — every worker recomputes the
   * same deterministic plan — but it is deterministic so a repeated request
   * does not scatter for scheduling reasons.
   */
  private _leastBusy(): number {
    const load = this.workers.map(() => 0);
    for (const [, entry] of this.pending) {
      const index = this.workers.indexOf(entry.worker);
      if (index >= 0) load[index]++;
    }
    let best = 0;
    for (let i = 1; i < load.length; i++) {
      if (load[i] < load[best]) best = i;
    }
    return best;
  }
}
