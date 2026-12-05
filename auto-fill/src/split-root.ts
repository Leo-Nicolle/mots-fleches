import { AC3Solver } from "./ac3-solver";
import type { Direction, GridCell, WordSlot } from "./ac3-solver";
import { DeepFiller } from "./deep-filler";
import type { DeepOptions, DeepResult } from "./deep-filler";
import type { DictionaryIndex } from "./dictionary-index";
import type { FillReason, Placement, RawSlot } from "./filler";

/**
 * One unit of split-root work: the root Slot with one candidate word written
 * into it, ready for an independent search.
 *
 * Jobs are independent subproblems, so they may run in parallel (a worker pool,
 * `solver-completeness.md` §5) and be merged in plan order afterwards.
 */
export interface SplitRootJob {
  /** The root-Slot word this job assumes. */
  word: string;
  /** Grid with `word` written into the root slot (a private copy). */
  cells: GridCell[][];
  /** Slots of the same (unchanged) geometry as the planned grid. */
  rawSlots: RawSlot[];
}

export interface SplitRootPlan {
  /**
   * What the plan can conclude before any job runs — always set by
   * {@link planSplitRoot}, optional so a hand-built plan literal stays valid
   * (absent means `"split"`):
   *
   * - `"dead"` — AC-3 already found a Slot with an empty Domain: the root state
   *   is inconsistent, so no fill exists and **no job is needed**. A caller may
   *   short-circuit straight to the "cannot be filled" verdict (the plan has no
   *   jobs, and {@link mergeSplitRoot} returns `proven: true`,
   *   `reason: "dead-end"`, `proof: "absolute"` without any result).
   * - `"complete"` — no incomplete Slot is left: the grid is already filled, so
   *   it is trivially solvable and no job is needed ({@link fill} carries the
   *   existing fill as evidence).
   * - `"split"` — the normal case: `rootSlotId` + one job per root-Domain word.
   *
   * Plain JSON, so a plan (and this field) can cross a `postMessage` boundary.
   */
  kind?: "split" | "dead" | "complete";
  /**
   * MRV-minimal incomplete Slot (smallest Domain, ties by slot id), or `-1`
   * when the grid has no incomplete Slot with a non-empty Domain — in which
   * case the plan has no jobs and nothing can be split.
   */
  rootSlotId: number;
  /** One job per root-Domain word, in ascending word order. */
  jobs: SplitRootJob[];
  /** Root-Domain words deliberately not split into a job (0 = complete split). */
  omitted: number;
  /**
   * For a `kind: "complete"` plan: the grid's existing fill, one
   * {@link Placement} per Slot in slot id order (words uppercased, the
   * convention of every other `Placement`). Absent for other kinds.
   * {@link mergeSplitRoot} hands it back as the solved verdict's evidence.
   */
  fill?: Placement[];
  /**
   * For a `kind: "split"` plan: the root Slot's geometry (id, direction and
   * squares), so a merge can rebuild the root placement from the winning job's
   * word. Jobs carry the root word inside `cells`, but a {@link Placement} also
   * needs the slot it occupies — and the *input* grid's fill is what a solved
   * verdict must report, root word included.
   */
  rootSlot?: {
    slotId: number;
    direction: Direction;
    cells: { x: number; y: number }[];
  };
}

export interface SplitRootVerdict {
  status: "solved" | "unsolved";
  /**
   * A **complete fill of the input grid** — the grid passed to
   * {@link proveUnfillable} / {@link mergeSplitRoot} — when there is one:
   *
   * - a `"split"` where a job solved: that job's placements **prepended with the
   *   root Slot's placement** (`plan.rootSlot`). A job's placements fill the
   *   *job* grid, which already has the root word written in, so they would never
   *   mention the root Slot; the root comes first because it was committed
   *   first. Together they cover every fillable square of the input grid. When
   *   the plan carries no `rootSlot` (e.g. a hand-built plan literal), the job's
   *   own placements are returned as they are — the root placement is simply
   *   absent, so check `winningWord` / `plan.rootSlot` before assuming the array
   *   covers the root Slot.
   * - a `"complete"` plan: the fill the grid already had.
   * - otherwise `[]` (every unsolved verdict).
   *
   * Note this differs in meaning from `UnblockSolution.placements`, which is a
   * complete fill of the **edited** grid, where slot ids are recomputed after
   * the definition flips.
   */
  placements: Placement[];
  /**
   * True only when the grid is **proven unsolvable**: every planned root word
   * was searched to a conclusive, un-truncated verdict, no job was cut, and no
   * root-Domain word was omitted. Exactly equivalent to `proof === "absolute"`.
   * See {@link mergeSplitRoot} for the exact rule.
   */
  proven: boolean;
  /**
   * Aggregate reason: `null` when solved; `"exhausted"` when the whole split was
   * explored and every job is a verdict; `"budget"` when the exploration was cut
   * or incomplete — **inconclusive**, never "unsolvable".
   */
  reason: FillReason | null;
  /**
   * Strength of the aggregate claim, following the v3 proof rule:
   * `"absolute"` when no job's verdict rests on a truncated candidate list (the
   * grid really has no fill), `"relative"` when at least one does (then the
   * claim is "no fill up to that job's `bounds.maxCandidates`" and `proven` is
   * false), `null` when there is no claim at all (`solved`, a `budget` job, a
   * missing job result or an incomplete split).
   */
  proof: "absolute" | "relative" | null;
  /** Placement commits summed over every job result. */
  nodes: number;
  /**
   * Which job produced the fill, when `status` is `"solved"` and the plan is a
   * split: `winningJobIndex` indexes `plan.jobs`, `winningWord` is its
   * root-Domain word. Set whenever a job solved, whether or not the plan
   * recorded a `rootSlot` (the winner is the job, the root Slot is only how the
   * evidence is rebuilt). `undefined` for every unsolved verdict and for
   * `kind: "complete"` plans (no job ran at all).
   */
  winningJobIndex?: number;
  winningWord?: string;
  /**
   * Per-job verdicts, in plan order. `reason` is the job's own reason (`null`
   * for a job that found a fill) and `proven` says whether that job's subtree is
   * proven dead under complete bounds.
   */
  jobs: { word: string; reason: FillReason | null; nodes: number; proven: boolean }[];
}

/**
 * Split the search on one root Slot: pick the most constrained incomplete Slot
 * and build one subproblem per word in its Domain.
 *
 * Splitting is how a complete verdict becomes interactive-latency-plausible
 * (`solver-completeness.md` §5): each job is an independent complete search, and
 * a grid is proven unsolvable only when *all* jobs are (see
 * {@link mergeSplitRoot}) — which is exactly the root candidate enumeration of a
 * complete search, just distributed.
 *
 * Deterministic by construction: the root Slot is the MRV minimum (ties by slot
 * id), jobs are ordered by `word` ascending, and `maxJobs` keeps the *first*
 * `maxJobs` of that order, reporting the rest as `omitted` (a non-zero
 * `omitted` makes any verdict unproven — a plan that drops words cannot prove
 * anything).
 *
 * `kind` is always set, and it is how a caller avoids paying for a fan-out that
 * cannot change the answer: a `"dead"` plan (AC-3 already found an empty
 * Domain) is a proof that the grid cannot be filled, and a `"complete"` plan
 * (no incomplete Slot) is a grid that already fills — neither has jobs, so
 * short-circuit on `kind` instead of posting work to a pool. `"split"` is the
 * normal case.
 *
 * @param dict - the dictionary used for the diagnosis and by every job.
 * @param cells - `cells[y][x]` grid; never mutated.
 * @param rawSlots - its word slots.
 * @param options - `rootSlotId` forces the split Slot (e.g. to resume a job
 *   set); an id with no non-empty Domain yields an empty `"split"` plan (never
 *   a `"complete"` claim: only a grid-derived plan may say that). `maxJobs`
 *   caps the number of jobs (default: every root-Domain word).
 */
export function planSplitRoot(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  options: { rootSlotId?: number; maxJobs?: number } = {}
): SplitRootPlan {
  const solver = new AC3Solver(dict);
  solver.buildGraph(cells, rawSlots);
  const res = solver.solve();

  // AC-3 already proved the grid dead (a Slot's Domain is empty): no split can
  // change that, so this is a verdict, not a "don't know".
  if (res.hasDeadEnd) {
    return { kind: "dead", rootSlotId: -1, jobs: [], omitted: 0 };
  }

  const rootSlotId = options.rootSlotId ?? mrvsSlot(solver, res.slots, cells);
  const root = res.slots[rootSlotId];
  if (!root) {
    // No incomplete Slot at all: the grid is already filled. Only a plan
    // derived from the grid may claim that — a bogus explicit `rootSlotId`
    // stays an empty *split* (inconclusive), never a "complete" claim.
    if (options.rootSlotId === undefined) {
      return {
        kind: "complete",
        rootSlotId: -1,
        jobs: [],
        omitted: 0,
        fill: existingFill(res.slots, cells),
      };
    }
    return { kind: "split", rootSlotId: -1, jobs: [], omitted: 0 };
  }

  // Domain words, ascending: the plan order must not depend on the dictionary's
  // insertion order or on the suggestion ranking.
  const words = solver.getWords(rootSlotId).sort(compareStrings);
  const maxJobs =
    options.maxJobs !== undefined
      ? Math.max(0, Math.floor(options.maxJobs))
      : words.length;
  const kept = words.slice(0, maxJobs);

  const jobs: SplitRootJob[] = kept.map((word) => {
    const jobCells = cells.map((row) => row.map((cell) => ({ ...cell })));
    root.cells.forEach(({ x, y }, i) => {
      jobCells[y][x] = { ...jobCells[y][x], text: word[i] };
    });
    return { word, cells: jobCells, rawSlots };
  });

  return {
    kind: "split",
    rootSlotId,
    jobs,
    omitted: words.length - jobs.length,
    rootSlot: {
      slotId: root.id,
      direction: root.direction,
      cells: root.cells.map(({ x, y }) => ({ x, y })),
    },
  };
}

/**
 * The grid's current letters, one {@link Placement} per Slot in slot id order —
 * the evidence behind a `kind: "complete"` plan (the grid already fills).
 * Only called when every Slot has its letters, so each `word` is the Slot's
 * complete text (uppercased, as every other `Placement` word is).
 */
function existingFill(
  slots: readonly WordSlot[],
  cells: GridCell[][]
): Placement[] {
  return slots.map((slot) => ({
    slotId: slot.id,
    word: slot.cells
      .map(({ x, y }) => cells[y][x].text)
      .join("")
      .toUpperCase(),
    direction: slot.direction,
    cells: slot.cells.map(({ x, y }) => ({ x, y })),
  }));
}

/**
 * The root Slot's word as a {@link Placement}: the job grids carry it in their
 * `cells`, but a solved verdict must also name the Slot it fills, so the merged
 * evidence is a complete fill of the **input** grid.
 */
function rootPlacement(
  word: string,
  root: NonNullable<SplitRootPlan["rootSlot"]>
): Placement {
  return {
    slotId: root.slotId,
    word,
    direction: root.direction,
    cells: root.cells.map(({ x, y }) => ({ x, y })),
  };
}

/**
 * Merge per-job deep results into one verdict. **Order-independent** with
 * respect to worker completion: `results` must be in `plan.jobs` order (a pool
 * reassembles them by job index), and every tiebreak here is fixed.
 *
 * `plan.kind` decides the question before any result is looked at, so a caller
 * may skip the whole fan-out:
 *
 * - `"dead"` — AC-3 already found a Slot with an empty Domain, so the root
 *   state is inconsistent and no candidate cap, ladder or budget can change it:
 *   `{ status: "unsolved", placements: [], proven: true, reason: "dead-end",
 *   proof: "absolute", nodes: 0, jobs: [] }`. A real proof, not "don't know".
 * - `"complete"` — no incomplete Slot was left, so the grid is already filled:
 *   `{ status: "solved", placements: plan.fill, proven: false, reason: null,
 *   proof: null, nodes: 0, jobs: [] }`. Nothing to prove about the absence of a
 *   fill the grid already has.
 * - `"split"` (or `kind` absent) — the rules below.
 *
 * **Invariant, for every kind and every result list:**
 * `proven === (proof === "absolute")`. `proven` is only ever the absolute
 * claim, and `"relative"` (a truncated candidate list) or `null` (a cut, a
 * missing result, a dropped word, a solved grid) always leaves it false.
 *
 * A job is *conclusive* when it is proven dead in its own right: `exhausted`
 * with `bounds.truncated === false`, **or** `dead-end`.
 *
 * A job's `dead-end` means its root state is inconsistent, i.e. that root word
 * makes the job grid itself unfillable before any branching. That is
 * candidate-cap-independent, so it is as conclusive for that subtree as an
 * un-truncated exhaustion — and counting it is what makes the verdict usable:
 * writing a root word into the grid very often dead-ends the subgrid at the
 * root (measured on the AC-3-clean-but-unfillable fixture, where both root
 * candidates dead-end at the root and the grid is nonetheless proven
 * unfillable). Splitting on a root candidate and exploring its subtree
 * completely *is* the root-candidate enumeration of a complete search, so
 * "every job conclusive" means the search tree was fully explored: the
 * aggregate `reason` is `"exhausted"`.
 *
 * The verdict, in precedence order:
 *
 * - any `solved` job ⇒ `status: "solved"`, `proven: false`, `reason: null`,
 *   `proof: null`, with the **input grid's** fill as evidence: the first solved
 *   job's placements (plan order) prepended by the root Slot's placement from
 *   `plan.rootSlot`, plus `winningJobIndex`/`winningWord` naming that job. A job
 *   grid already holds the root word, so its placements alone would look like
 *   they fill the wrong grid; the prefix makes the evidence checkable against
 *   the grid the caller passed in. A plan without `rootSlot` (a hand-built
 *   literal) gets the job's placements unprefixed; the winner is still named;
 * - a `budget` job, a missing result, a dropped root word (`plan.omitted > 0`)
 *   or an empty plan ⇒ `status: "unsolved"`, `reason: "budget"` (inconclusive),
 *   `proven: false`, `proof: null` — never "unsolvable";
 * - otherwise every planned job is conclusive: `reason: "exhausted"`, `proof`
 *   per the v3 rule — `"absolute"` iff no job's candidate list was truncated,
 *   `"relative"` when at least one was (then the claim is "no fill up to that
 *   job's `bounds.maxCandidates`") — and `proven` exactly when `proof` is
 *   `"absolute"`. A truncated job yields `proven: false` with
 *   `proof: "relative"`: a weaker claim, not a strong one.
 */
export function mergeSplitRoot(
  plan: SplitRootPlan,
  results: DeepResult[]
): SplitRootVerdict {
  // Plans that already decide the question need no results at all.
  const kind = plan.kind ?? "split";
  if (kind === "dead") {
    // AC-3 found an empty Domain: the root state is inconsistent, which no
    // candidate cap or budget can change. A real proof.
    return {
      status: "unsolved",
      placements: [],
      proven: true,
      reason: "dead-end",
      proof: "absolute",
      nodes: 0,
      jobs: [],
    };
  }
  if (kind === "complete") {
    // Every Slot already holds its letters: the grid is filled. The evidence is
    // the fill the planner captured (`plan.fill`), copied so the verdict owns it.
    return {
      status: "solved",
      placements: (plan.fill ?? []).map((placement) => ({
        ...placement,
        cells: placement.cells.map(({ x, y }) => ({ x, y })),
      })),
      proven: false,
      reason: null,
      proof: null,
      nodes: 0,
      jobs: [],
    };
  }

  const jobs: SplitRootVerdict["jobs"] = [];
  const count = Math.min(plan.jobs.length, results.length);
  let nodes = 0;
  /** The first solved job in plan order, as a fill of the **input** grid. */
  let solved: Placement[] | null = null;
  let winningJobIndex: number | undefined;
  let winningWord: string | undefined;
  let anyBudget = false;
  let anyTruncatedExhaustion = false;

  for (let i = 0; i < count; i++) {
    const result = results[i];
    nodes += result.nodes;

    if (result.status === "solved") {
      if (!solved) {
        // A job's placements fill that job's grid, which already has the root
        // word written in — so they never mention the root Slot. Prepend it: it
        // was committed first, and the verdict's evidence must fill the grid the
        // caller passed in.
        const root = plan.rootSlot
          ? [rootPlacement(plan.jobs[i].word, plan.rootSlot)]
          : [];
        solved = [...root, ...result.placements];
        winningJobIndex = i;
        winningWord = plan.jobs[i].word;
      }
      jobs.push({
        word: plan.jobs[i].word,
        reason: null,
        nodes: result.nodes,
        proven: false,
      });
      continue;
    }

    // A job is proven dead by an un-truncated exhaustion or by a root dead end.
    const proven =
      result.reason === "dead-end" ||
      (result.reason === "exhausted" && !result.bounds.truncated);
    if (result.reason === "budget") anyBudget = true;
    if (result.reason === "exhausted" && result.bounds.truncated) {
      anyTruncatedExhaustion = true;
    }
    jobs.push({
      word: plan.jobs[i].word,
      reason: result.reason,
      nodes: result.nodes,
      proven,
    });
  }

  if (solved) {
    return {
      status: "solved",
      placements: solved,
      proven: false,
      reason: null,
      proof: null,
      nodes,
      // `undefined` when the plan had no `rootSlot` (a hand-built split plan).
      winningJobIndex,
      winningWord,
      jobs,
    };
  }

  // Coverage: every planned job has a result and no root word was dropped, and
  // no job was cut — otherwise part of the search tree was never explored.
  const complete =
    plan.jobs.length > 0 && count === plan.jobs.length && plan.omitted === 0;
  if (!complete || anyBudget) {
    return {
      status: "unsolved",
      placements: [],
      proven: false,
      reason: "budget",
      proof: null,
      nodes,
      jobs,
    };
  }

  // Every job is a verdict, so the tree was fully explored. v3: the claim is
  // absolute unless a candidate cap truncated some job's list.
  const proof: SplitRootVerdict["proof"] = anyTruncatedExhaustion
    ? "relative"
    : "absolute";
  return {
    status: "unsolved",
    placements: [],
    proven: proof === "absolute",
    reason: "exhausted",
    proof,
    nodes,
    jobs,
  };
}

/**
 * The reference **sequential** split-root proof (pool size 1): plan, run every
 * job with one {@link DeepFiller}, merge. Same verdict as the parallel merge,
 * just slower — the correctness baseline the pool is diffed against.
 *
 * `options.maxNodes` is a **per-job** node budget (each job must prove its own
 * subtree within it), which is what makes the pool honest: N jobs × per-job
 * budget is the parallelism, not a shortcut around completeness.
 *
 * Grids AC-3 can already decide cost nothing here: a `"dead"` plan
 * (`status: "unsolved"`, `proven: true`, `reason: "dead-end"`,
 * `proof: "absolute"`) and a `"complete"` plan (`status: "solved"` with the
 * grid's existing fill) run **no jobs** at all. A split stops at the first job
 * that solves, because one fill settles the question.
 *
 * **There is deliberately no default `maxJobs`.** A complete split must cover
 * the whole root Domain or the verdict cannot be `proven`, so capping silently
 * would turn "unsolvable" into "don't know" without saying so. The price is
 * real: a wide root Domain (a 5-letter Slot on the real dictionary has ~9 000
 * candidates) materialises one grid copy and one complete search **per root
 * word**. Interactive callers must therefore cap `maxJobs` explicitly and
 * accept `omitted > 0` ⇒ `proven: false` (report "couldn't decide", never
 * "unsolvable").
 *
 * **Scope.** `proven: true` means "no fill exists": every root-Domain word was
 * searched to a complete, un-truncated verdict. `proof: "relative"` weakens
 * that to "no fill up to the truncated candidate caps of the jobs reporting it".
 * `proven: false` with `reason: "budget"` is **inconclusive** — never render it
 * as "unsolvable".
 */
export function proveUnfillable(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  options: (DeepOptions & { rootSlotId?: number; maxJobs?: number }) = {}
): SplitRootVerdict {
  const plan = planSplitRoot(dict, cells, rawSlots, {
    rootSlotId: options.rootSlotId,
    maxJobs: options.maxJobs,
  });
  const filler = new DeepFiller(dict);
  const results: DeepResult[] = [];
  for (const job of plan.jobs) {
    const result = filler.search(job.cells, job.rawSlots, options);
    results.push(result);
    // One fill settles the question: the merge only ever uses the first solved
    // job (plan order), so every later job would be paid for and discarded.
    if (result.status === "solved") break;
  }
  return mergeSplitRoot(plan, results);
}

/**
 * The MRV-minimal incomplete Slot: smallest non-empty Domain among Slots that
 * still need letters, ties by slot id (iteration order), `-1` when there is
 * none.
 */
function mrvsSlot(
  solver: AC3Solver,
  slots: readonly WordSlot[],
  cells: GridCell[][]
): number {
  let best = -1;
  let bestSize = Number.POSITIVE_INFINITY;
  for (const slot of slots) {
    const size = solver.getDomainSize(slot.id);
    // An empty Domain has nothing to enumerate: splitting it cannot decide
    // anything (the grid is dead for another reason).
    if (size === 0) continue;
    if (!slot.cells.some(({ x, y }) => cells[y][x].text === "")) continue;
    // Strict `<` keeps the first (lowest) slot id on a tie.
    if (size < bestSize) {
      best = slot.id;
      bestSize = size;
    }
  }
  return best;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
