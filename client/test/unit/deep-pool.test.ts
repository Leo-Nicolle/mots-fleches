import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Grid } from "grid";
import {
  DEFAULT_MAX_JOBS,
  DEFAULT_PROOF_MAX_NODES,
  DEFAULT_PROOF_TIME_BUDGET_MS,
  DEFAULT_VERIFY_MAX_NODES_PER_EDIT,
  DEFAULT_VERIFY_TIME_BUDGET_MS,
  DeepPool,
  poolSize,
} from "../../src/worker/deep-pool";

/**
 * `DeepPool` without a browser: a fake `Worker` speaks the protocol from
 * `deep-protocol.ts`, so the sizing formula, the measured defaults and the
 * cancellation path are all testable. The pool only ever touches
 * `grid.serialize()`, hence the stub grid.
 */

type Listener = (evt: unknown) => void;

function deepResult() {
  return {
    status: "unsolved",
    placements: [],
    deadSlots: [],
    blockedCells: [],
    reason: "dead-end",
    proof: null,
    nodes: 0,
    bounds: { maxCandidates: 40, maxNodes: 20_000, truncated: false },
    tier: { index: 0, maxCandidates: 40 },
  };
}

function solvedResult() {
  return {
    status: "solved",
    placements: [],
    deadSlots: [],
    blockedCells: [],
    reason: null,
    proof: null,
    nodes: 1,
    bounds: { maxCandidates: 40, maxNodes: 20_000, truncated: false },
    tier: { index: 0, maxCandidates: 40 },
  };
}

/** Answers one protocol request the way the real worker would. */
function answer(request: Record<string, any>) {
  switch (request.type) {
    case "split-plan":
      return {
        id: request.id,
        ok: true,
        result: { rootSlotId: 0, words: FakeWorker.planWords, omitted: 0 },
      };
    case "split-run": {
      const [start, end] = request.range as [number, number];
      const results = Array.from({ length: end - start }, (_, i) =>
        FakeWorker.solvedFirst && start + i === 0 ? solvedResult() : deepResult()
      );
      return { id: request.id, ok: true, result: results };
    }
    case "split-merge":
      return {
        id: request.id,
        ok: true,
        result: {
          status: "unsolved",
          placements: [],
          proven: false,
          reason: "budget",
          proof: null,
          nodes: 0,
          jobs: [],
        },
      };
    case "plan-edits":
      return { id: request.id, ok: true, result: [] };
    case "verify-edits":
      return {
        id: request.id,
        ok: true,
        result: (request.candidates as unknown[]).map(() => null),
      };
    case "rank-solutions":
      return { id: request.id, ok: true, result: request.solutions };
    case "explore":
      return { id: request.id, ok: true, result: [] };
    case "repair":
      // Only one of the workers finds something.
      return { id: request.id, ok: true, result: request.seed === 1 ? { edits: [] } : null };
    default:
      return { id: request.id, ok: false, error: `unknown request ${request.type}` };
  }
}

class FakeWorker {
  static instances: FakeWorker[] = [];
  /** When true, protocol requests are queued instead of answered (in-flight). */
  static holdRequests = false;
  /** Root-domain words the fake plan reports (one job per word). */
  static planWords: string[] = ["CAT"];
  /** When true, the first job's search resolves and the rest dead-end. */
  static solvedFirst = false;

  static reset() {
    FakeWorker.instances = [];
    FakeWorker.holdRequests = false;
    FakeWorker.planWords = ["CAT"];
    FakeWorker.solvedFirst = false;
  }

  readonly requests: Record<string, any>[] = [];
  terminated = false;
  private listeners: Record<string, Listener[]> = {};

  constructor(public url: URL, public options?: { type?: string }) {
    FakeWorker.instances.push(this);
  }

  addEventListener(type: string, fn: Listener) {
    (this.listeners[type] ||= []).push(fn);
  }

  removeEventListener(type: string, fn: Listener) {
    this.listeners[type] = (this.listeners[type] || []).filter((l) => l !== fn);
  }

  postMessage(data: Record<string, any>) {
    // Dictionary feed: always answered, so pool creation never hangs.
    if (Array.isArray(data.words)) {
      setTimeout(() => this.emit("message", { data: { type: "loaded" } }), 0);
      return;
    }
    this.requests.push(data);
    if (FakeWorker.holdRequests) return;
    setTimeout(() => this.emit("message", { data: answer(data) }), 0);
  }

  terminate() {
    this.terminated = true;
  }

  private emit(type: string, evt: unknown) {
    for (const fn of [...(this.listeners[type] || [])]) fn(evt);
  }
}

const grid = { serialize: () => ({ rows: 3, cols: 3 }) } as unknown as Grid;
const dictionary = { words: ["CAT"], bannedWords: [], autoBanned: [] };

function fakePool() {
  return new DeepPool(() => dictionary);
}

/** Every request of one type the pool sent, across all fake workers. */
function requestsOfType(type: string) {
  return FakeWorker.instances.flatMap((w) => w.requests.filter((r) => r.type === type));
}

async function waitFor(predicate: () => boolean, timeout = 2000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

beforeEach(() => {
  FakeWorker.reset();
  vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
  vi.unstubAllGlobals();
  // Remove the core-count override some tests install (jsdom's own value, if
  // any, lives on the prototype and reappears).
  delete (navigator as unknown as Record<string, unknown>).hardwareConcurrency;
});

describe("poolSize", () => {
  it("stays at 1-2 workers below 8 cores and reaches 4 only from 8 cores", () => {
    // Measured ~125 MB per worker: the dictionary copy is the scarce resource,
    // so a 4-core laptop gets 2 workers, not 3.
    expect(poolSize(1)).toBe(1);
    expect(poolSize(2)).toBe(1);
    expect(poolSize(3)).toBe(2);
    expect(poolSize(4)).toBe(2);
    expect(poolSize(7)).toBe(2);
    expect(poolSize(8)).toBe(4);
    expect(poolSize(16)).toBe(4);
    expect(poolSize(64)).toBe(4);
  });

  it("never asks for fewer than one worker", () => {
    expect(poolSize(0)).toBe(1);
    expect(poolSize()).toBeGreaterThanOrEqual(1);
  });
});

describe("measured defaults", () => {
  it("bounds a proof with 20k nodes per job unless overridden", async () => {
    const pool = fakePool();
    await pool.proveUnfillable(grid);
    const runs = requestsOfType("split-run");
    expect(runs).toHaveLength(1);
    expect(runs[0].options.maxNodes).toBe(DEFAULT_PROOF_MAX_NODES);
    expect(DEFAULT_PROOF_MAX_NODES).toBe(20_000);
    // The job cap is applied to plan and merge alike, so they agree.
    expect(runs[0].options.maxJobs).toBe(DEFAULT_MAX_JOBS);
    expect(requestsOfType("split-merge")[0].options.maxJobs).toBe(DEFAULT_MAX_JOBS);
    pool.destroy();
  });

  it("honours an explicit proof budget", async () => {
    const pool = fakePool();
    await pool.proveUnfillable(grid, { maxNodes: 1234 });
    expect(requestsOfType("split-run")[0].options.maxNodes).toBe(1234);
    pool.destroy();
  });

  it("bounds one candidate verification with 2k nodes unless overridden", async () => {
    const pool = fakePool();
    await pool.exploreUnblocks(grid);
    expect(DEFAULT_VERIFY_MAX_NODES_PER_EDIT).toBe(2_000);
    expect(requestsOfType("plan-edits")[0].options.maxNodesPerEdit).toBe(2_000);
    pool.destroy();
  });

  it("honours an explicit per-edit budget, and routes compound edits to one worker", async () => {
    const pool = fakePool();
    await pool.exploreUnblocks(grid, { maxNodesPerEdit: 7, maxEdits: 2 });
    const explore = requestsOfType("explore");
    expect(explore).toHaveLength(1);
    expect(explore[0].options.maxNodesPerEdit).toBe(7);
    expect(explore[0].options.maxEdits).toBe(2);
    // Compound edits are not shardable: no candidate fan-out happens.
    expect(requestsOfType("plan-edits")).toHaveLength(0);
    pool.destroy();
  });
});

describe("repairLayout", () => {
  it("gives every worker its own seed and ranks what they found", async () => {
    const pool = fakePool();
    const solutions = await pool.repairLayout(grid);
    const seeds = requestsOfType("repair").map((r) => r.seed);
    expect(seeds).toHaveLength(pool.size);
    expect(new Set(seeds).size).toBe(pool.size);
    expect(requestsOfType("rank-solutions")[0].solutions).toHaveLength(1);
    expect(solutions).toHaveLength(1);
    pool.destroy();
  });
});

describe("clock budgets", () => {
  it("gives each split-root job 4 s unless overridden", async () => {
    const pool = fakePool();
    await pool.proveUnfillable(grid);
    expect(DEFAULT_PROOF_TIME_BUDGET_MS).toBe(4_000);
    expect(requestsOfType("split-run")[0].options.timeBudgetMs).toBe(4_000);
    pool.destroy();
  });

  it("gives each candidate verification 1.5 s unless overridden", async () => {
    const pool = fakePool();
    await pool.exploreUnblocks(grid);
    expect(DEFAULT_VERIFY_TIME_BUDGET_MS).toBe(1_500);
    expect(requestsOfType("plan-edits")[0].options.timeBudgetMs).toBe(1_500);
    pool.destroy();
  });

  it("honours an explicit clock budget and the Infinity opt-out", async () => {
    const pool = fakePool();
    await pool.proveUnfillable(grid, { timeBudgetMs: 250 });
    expect(requestsOfType("split-run")[0].options.timeBudgetMs).toBe(250);

    const optedOut = fakePool();
    // `Infinity` must survive the defaulting and the postMessage, otherwise a
    // caller cannot ask for a clock-free (node-bounded only) run.
    await optedOut.proveUnfillable(grid, { timeBudgetMs: Infinity });
    const runs = requestsOfType("split-run");
    expect(runs[runs.length - 1].options.timeBudgetMs).toBe(Infinity);
    pool.destroy();
    optedOut.destroy();
  });

  it("merges only the prefix up to the first solved job, across shards", async () => {
    // 8 cores ⇒ 4 workers, so a 3-job plan really is sharded into 3 requests;
    // the solved job is in the first shard and the two dead ones follow it.
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 8, configurable: true });
    FakeWorker.planWords = ["AAA", "BBB", "CCC"];
    FakeWorker.solvedFirst = true;
    const pool = fakePool();
    await pool.proveUnfillable(grid);
    expect(pool.size).toBe(4);
    expect(requestsOfType("split-run")).toHaveLength(3);
    // One fill settles the question (the sequential reference stops there too),
    // so the merged verdict must carry that prefix only — never the tail.
    const merge = requestsOfType("split-merge")[0];
    expect(merge.results).toHaveLength(1);
    expect(merge.results[0].status).toBe("solved");
    pool.destroy();
  });

  it("keeps the node budgets as the deterministic bound alongside the clock", async () => {
    const pool = fakePool();
    await pool.proveUnfillable(grid, { timeBudgetMs: 250, maxNodes: 99 });
    const options = requestsOfType("split-run")[0].options;
    expect(options.timeBudgetMs).toBe(250);
    expect(options.maxNodes).toBe(99);
    pool.destroy();
  });
});

describe("cancel", () => {
  it("rejects an in-flight search with a cancelled error and kills the workers", async () => {
    const pool = fakePool();
    FakeWorker.holdRequests = true;
    const inflight = pool.proveUnfillable(grid);
    inflight.catch(() => undefined); // asserted below; avoids an unhandled rejection
    await waitFor(() => requestsOfType("split-plan").length === 1);
    expect(pool.size).toBeGreaterThan(0);

    pool.cancel();

    await expect(inflight).rejects.toThrow(/cancelled/);
    expect(pool.size).toBe(0);
    expect(FakeWorker.instances.every((w) => w.terminated)).toBe(true);
  });

  it("restarts cleanly: the next request recreates the pool and replays the dictionary", async () => {
    const pool = fakePool();
    FakeWorker.holdRequests = true;
    const cancelled = pool.proveUnfillable(grid);
    cancelled.catch(() => undefined);
    await waitFor(() => requestsOfType("split-plan").length === 1);
    pool.cancel();
    await expect(cancelled).rejects.toThrow(/cancelled/);

    const workersBefore = FakeWorker.instances.length;
    FakeWorker.holdRequests = false;
    // A cancelled pool must not be poisoned: the next request rebuilds it.
    await expect(pool.proveUnfillable(grid)).resolves.toBeDefined();
    expect(pool.size).toBeGreaterThan(0);
    expect(FakeWorker.instances.length).toBeGreaterThan(workersBefore);
    const fresh = FakeWorker.instances.slice(workersBefore);
    expect(fresh.every((w) => !w.terminated)).toBe(true);
    pool.destroy();
  });

  it("destroy rejects with a destroyed error and is idempotent", async () => {
    const pool = fakePool();
    FakeWorker.holdRequests = true;
    const inflight = pool.proveUnfillable(grid);
    inflight.catch(() => undefined);
    await waitFor(() => requestsOfType("split-plan").length === 1);
    pool.destroy();
    await expect(inflight).rejects.toThrow(/destroyed/);
    expect(pool.size).toBe(0);
    expect(() => pool.destroy()).not.toThrow();
  });
});
