import {
  DeepFiller,
  DictionaryIndex,
  exploreUnblocks,
  mergeSplitRoot,
  planSplitRoot,
  planUnblockEdits,
  rankRepairs,
  rankUnblockSolutions,
  repairLayout,
  verifyUnblockCandidate,
} from "auto-fill";
import type {
  DeepOptions,
  DeepResult,
  ExploreOptions,
  SplitRootVerdict,
  UnblockCandidate,
  UnblockSolution,
} from "auto-fill";
import { Grid } from "grid";
import type { GridState } from "grid";
import { buildRawSlots, normalizeWord, toCells } from "../utils/theme";
import { AutoDictionary } from "../utils/auto-dictionary";
import { admitsWord, gradePerSpelling, KNOWLEDGE_WEIGHT, KnowabilityTable } from "../utils/frequency";
import type {
  DeepReply,
  DeepRequest,
  DeepRequestOptions,
  SplitPlanSummary,
} from "../deep-protocol";

// Bump this token to force a new hashed chunk filename (same trick as
// workers/theme.ts), so clients that cached an older worker get the new one.
(globalThis as unknown as Record<string, string>).__workerBuild = "deep-2";

/**
 * Everything here places words by itself (proofs, unblocking suggestions), so
 * it searches the machine's dictionary: no offensive words, except those the
 * user already wrote in the grid (`AutoDictionary`).
 */
let auto: AutoDictionary | null = null;
/**
 * What the Auto mode fills from: `auto` without the words nobody knows. A
 * repair must use it, or Auto could not finish the grid it repaired. Built on
 * the first repair only (a second index of the whole dictionary).
 */
let graded: (() => { auto: AutoDictionary; knowability?: KnowabilityTable }) | null = null;

/**
 * Deep-search worker (`solver-completeness.md` §5, phases 5-6).
 *
 * Holds the dictionary (~461k words in a `DictionaryIndex`) and answers the
 * `deep-protocol.ts` messages by running the complete-search tier, the
 * split-root proof and the unblocking pipeline. It never talks to the UI: the
 * pool in `deep-pool.ts` owns all of that, and the click path (`canPlace`)
 * stays on the bounded ladder in `workers/theme.ts`.
 *
 * The dictionary arrives exactly like `workers/theme.ts` gets it — one
 * `{ words, bannedWords }` message, answered with `{ type: "loaded" }` — and is
 * posted again on every locale change, which rebuilds the index.
 */
onmessage = function (e) {
  if (e.data && e.data.words) {
    const raw = e.data.words as string[];
    const rawGrades = gradePerSpelling(raw, e.data.frequencies ?? null);
    const seen = new Set<string>(((e.data.bannedWords as string[]) || []).map(normalizeWord));
    const normalized: string[] = [];
    const grades: number[] = [];
    raw.forEach((spelling, i) => {
      const w = normalizeWord(spelling);
      if (seen.has(w)) return;
      seen.add(w);
      normalized.push(w);
      if (rawGrades) grades.push(rawGrades[i]);
    });
    const banned = ((e.data.autoBanned as string[]) || []).map(normalizeWord);
    const plain = new AutoDictionary(normalized, banned);
    auto = plain;
    let built: ReturnType<NonNullable<typeof graded>> | null = null;
    graded = () => {
      if (built) return built;
      const knowability = KnowabilityTable.from(normalized, rawGrades && Float32Array.from(grades)) ?? undefined;
      built = knowability
        ? { auto: new AutoDictionary(normalized, banned, { allow: (w) => admitsWord(knowability.get(w)) }), knowability }
        : { auto: plain };
      return built;
    };
    return postMessage({ type: "loaded" });
  }
  try {
    handle(e.data as DeepRequest);
  } catch (err) {
    postError(e.data?.id, err);
  }
};

function handle(msg: DeepRequest) {
  switch (msg.type) {
    case "split-plan": {
      // Cheap: one AC-3 solve. The pool only needs the job count to shard.
      const { rootSlotId, words, omitted } = splitPlan(msg.grid, msg.options);
      const summary: SplitPlanSummary = { rootSlotId, words, omitted };
      return reply(msg.id, summary);
    }
    case "split-run": {
      // Recomputing the plan per range costs one AC-3 solve and saves posting
      // thousands of job grids; the plan is deterministic, so every range
      // indexes the same job list.
      const { plan } = splitPlan(msg.grid, msg.options);
      const [start, end] = msg.range;
      const options = deepOptions(msg.options);
      const filler = new DeepFiller(dictionary(msg.grid));
      const results: DeepResult[] = [];
      for (let i = start; i < end && i < plan.jobs.length; i++) {
        const job = plan.jobs[i];
        results.push(filler.search(job.cells, job.rawSlots, options));
      }
      return reply(msg.id, results);
    }
    case "split-merge": {
      // The plan is recomputed here (the same deterministic plan every other
      // split-* message sees), so the merge is a pass-through: whatever
      // `planSplitRoot` reports about the grid — the job list, `omitted`, and
      // any plan-level verdict for an already-dead or already-complete grid —
      // reaches `mergeSplitRoot` without the worker editing it.
      const { plan } = splitPlan(msg.grid, msg.options);
      const verdict: SplitRootVerdict = mergeSplitRoot(plan, msg.results);
      return reply(msg.id, verdict);
    }
    case "plan-edits": {
      const grid = Grid.unserialize(msg.grid);
      const candidates: UnblockCandidate[] = planUnblockEdits(
        dictionary(grid),
        toCells(grid),
        buildRawSlots(grid),
        exploreOptions(msg.options)
      );
      return reply(msg.id, candidates);
    }
    case "verify-edits": {
      const grid = Grid.unserialize(msg.grid);
      const cells = toCells(grid);
      const rawSlots = buildRawSlots(grid);
      // One candidate = one call = one budget: `timeBudgetMs` restarts inside
      // every `verifyUnblockCandidate`, so a slow candidate cannot eat the
      // budget of the ones behind it in this batch.
      const options = exploreOptions(msg.options);
      const dict = dictionary(grid);
      const solutions = msg.candidates.map((candidate) =>
        verifyUnblockCandidate(dict, cells, rawSlots, candidate, options)
      );
      return reply(msg.id, solutions);
    }
    case "rank-solutions": {
      const ranked: UnblockSolution[] = (msg.repairs ? rankRepairs : rankUnblockSolutions)(msg.solutions);
      return reply(msg.id, ranked);
    }
    case "explore": {
      const grid = Grid.unserialize(msg.grid);
      const solutions: UnblockSolution[] = exploreUnblocks(
        dictionary(grid),
        toCells(grid),
        buildRawSlots(grid),
        exploreOptions(msg.options)
      );
      return reply(msg.id, solutions);
    }
    case "repair": {
      if (!graded) throw new Error("deep worker: dictionary not loaded");
      const { auto: words, knowability } = graded();
      const grid = Grid.unserialize(msg.grid);
      const solution = repairLayout(words.forGrid(grid), toCells(grid), {
        timeBudgetMs: msg.timeBudgetMs,
        rng: seededRandom(msg.seed),
        knowability,
        knowabilityWeight: KNOWLEDGE_WEIGHT,
      });
      return reply(msg.id, solution);
    }
    default:
      throw new Error(`unknown deep request "${(msg as { type?: string }).type}"`);
  }
}

/**
 * Plan the split-root jobs. Returned as the library's plan object (it carries
 * the job grids) because every split-* handler immediately consumes it.
 */
function splitPlan(grid: GridState, options?: { rootSlotId?: number; maxJobs?: number }) {
  const parsed = Grid.unserialize(grid);
  const plan = planSplitRoot(
    dictionary(parsed),
    toCells(parsed),
    buildRawSlots(parsed),
    options
  );
  return {
    plan,
    rootSlotId: plan.rootSlotId,
    words: plan.jobs.map((job) => job.word),
    omitted: plan.omitted,
  };
}

/**
 * The deep tier's options as they can arrive from the pool. `priority`,
 * `shouldStop` and `onSolution` cannot cross `postMessage` (see
 * `deep-protocol.ts`); `maxNodes` is the deterministic bound and
 * `timeBudgetMs` the clock one the pool defaults per job.
 */
function deepOptions(options: DeepRequestOptions = {}): DeepOptions {
  return {
    maxNodes: options.maxNodes,
    tiers: options.tiers,
    timeBudgetMs: options.timeBudgetMs,
  };
}

/**
 * Same for the unblocking pipeline: level-1 shards, or one compound run.
 *
 * `timeBudgetMs` keeps the pool's "one unit of work" meaning, because each of
 * these entry points is a single call: one planning step, one candidate
 * verification, or one whole compound exploration.
 */
function exploreOptions(options: DeepRequestOptions = {}): ExploreOptions {
  return {
    maxEdits: options.maxEdits,
    clearAnyWord: options.clearAnyWord,
    maxNodesPerEdit: options.maxNodesPerEdit,
    tiers: options.tiers,
    timeBudgetMs: options.timeBudgetMs,
  };
}

function dictionary(grid: Grid | GridState): DictionaryIndex {
  if (!auto) throw new Error("deep worker: dictionary not loaded");
  return auto.forGrid(grid);
}

/** mulberry32: a small repeatable random source, one path per seed. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function reply<T>(id: number, result: T) {
  const message: DeepReply<T> = { id, ok: true, result };
  postMessage(message);
}

function postError(id: number | undefined, err: unknown) {
  const message: DeepReply<never> = {
    id: typeof id === "number" ? id : -1,
    ok: false,
    error: err instanceof Error ? err.message : String(err),
  };
  postMessage(message);
}
