import { Filler } from "./filler";
import type {
  FillBounds,
  FillProgress,
  FillReason,
  Placement,
  RawSlot,
} from "./filler";
import type { BlockedCell, GridCell } from "./ac3-solver";
import type { DictionaryIndex } from "./dictionary-index";
import type { Knowability } from "./knowability";

export interface AnytimeProgress extends FillProgress {
  /** 1-based index of the current deepening tier. */
  tier: number;
  /** `maxCandidates` used by the current tier. */
  maxCandidates: number;
}

export interface AnytimeOptions {
  /** Optional per-word priority (e.g. theme relevance). Higher = preferred. */
  priority?: Map<string, number>;
  /** Optional per-word knowability (zipf); a soft tax on the rare tail. */
  knowability?: Knowability;
  /** Weight of the knowability tax. Default 0 (off). */
  knowabilityWeight?: number;
  /**
   * Iterative-deepening ladder of `maxCandidates` values. Each tier restarts
   * the search with a fresh graph and transposition table, so early tiers
   * answer "is there a solution?" fast while later tiers answer "is there a
   * *good* solution?". Default `[5, 10, 20, 40, 80, 160, 320, 640]`.
   */
  tiers?: number[];
  /**
   * Wall-clock budget for the whole search (ms). Default: no deadline.
   *
   * `0` is a deterministic "cut before searching" (the deadline is compared with
   * `>=`), the same convention as `DeepFiller`. Wall-clock budgets make a *cut*
   * timing-dependent by nature, so use `maxNodes` wherever reproducibility
   * matters.
   */
  timeBudgetMs?: number;
  /**
   * Deterministic node budget for the whole search: each tier gets whatever is
   * left of it (placement commits, not milliseconds), so ladder results are
   * reproducible. Prefer this over `timeBudgetMs` in tests. Default `Infinity`.
   */
  maxNodes?: number;
  /** Return true to abort the search early (polled in the search loop). */
  shouldStop?: () => boolean;
  /** Forwarded to the Filler (slot-selection ordering). Default `"mrv"`. */
  variableOrder?: "mrv" | "longest-first";
  /** Fills already shown: look for another one (see `FillOptions.avoid`). */
  avoid?: Placement[][];
  /** Fires for every new-best complete solution across all tiers. */
  onSolution?: (placements: Placement[], quality: number) => void;
  /** Periodic progress, throttled by the Filler (≤ ~10 Hz). */
  onProgress?: (progress: AnytimeProgress) => void;
  progressIntervalMs?: number;
  /** Forwarded to the Filler (deep lookahead, opt-in). Default false. */
  lookahead?: boolean;
  /** Forwarded to the Filler (dead-end transposition table). Default true. */
  transposition?: boolean;
  maxTranspositions?: number;
}

/**
 * Which ladder tier produced the answer.
 *
 * The tier is 1-based, matching {@link AnytimeProgress.tier}, and
 * `maxCandidates` is the cap that tier ran with — so a caller can state the
 * scope of the verdict ("no fill up to 640 candidates per slot").
 *
 * **Invariant:** a non-null verdict means the run reached a *conclusive*
 * answer — `solved`, `dead-end`, or an `exhausted` whose
 * `bounds.truncated === false`. A truncated exhaustion (relative: "no fill up
 * to N candidates") and a plain cut leave it `null`, because neither rung
 * settled the question. Reading "verdict is set" as "this tier proved it" is
 * therefore safe; the candidate-cap guard is the invariant, not a field the
 * caller has to remember to check.
 */
export interface AnytimeVerdict {
  /** 1-based tier index. */
  tier: number;
  /** `maxCandidates` used by that tier. */
  maxCandidates: number;
}

export type AnytimeResult =
  | {
      status: "solved";
      placements: Placement[];
      deadSlots: [];
      blockedCells: [];
      quality: number;
      /**
       * Always `null`: a solved result has no failure {@link FillReason}, and
       * in particular never carries a cut's `"budget"`.
       */
      reason: null;
      /** Placement commits summed over every tier that ran. */
      nodes: number;
      /**
       * The tier whose search found the returned fill. Non-null here, and by the
       * {@link AnytimeVerdict} invariant a non-null verdict always means a
       * conclusive answer.
       */
      verdict: AnytimeVerdict | null;
    }
  | {
      status: "unsolved";
      placements: [];
      deadSlots: number[];
      /** Squares that must change for the grid to become solvable. */
      blockedCells: BlockedCell[];
      quality: number;
      /**
       * Why the ladder has no fill — with a fixed precedence:
       *
       * - **a conclusive rung outranks a later cut.** If any rung returned
       *   `dead-end`, or `exhausted` with `bounds.truncated === false`, that
       *   answer is reported here (with that rung's `verdict`, `bounds`, and
       *   `deadSlots`/`blockedCells` witness) even when a wider rung afterwards
       *   ran out of budget. Those two verdicts are cap-independent under the
       *   recorded ordering, so a later cut cannot weaken them; saying
       *   "couldn't tell" would discard a proof the ladder already had.
       * - otherwise {@link FillReason} from the last tier that ran. `"budget"`
       *   means the ladder was cut and the result is **inconclusive** — never
       *   "unsolvable".
       */
      reason: FillReason;
      /** Placement commits summed over every tier that ran. */
      nodes: number;
      /**
       * The tier that reached a **conclusive** answer — `dead-end`, or an
       * `exhausted` with `bounds.truncated === false` — or `null` when no rung
       * did. Per the {@link AnytimeVerdict} invariant, `verdict !== null` ⇒ the
       * run concluded: a truncated exhaustion (relative proof) and a plain cut
       * both leave it `null`, so a non-null verdict is never just "the last rung
       * that said something".
       */
      verdict: AnytimeVerdict | null;
      /**
       * The caps the reported answer was actually read under: the conclusive
       * rung's bounds when there is one, otherwise the first rung that stated an
       * answer (a **truncated** exhaustion — `truncated: true` is then the only
       * guard, since {@link verdict} stays `null`), otherwise the rung that was
       * cut.
       *
       * When **no rung ran at all** (a zero node budget, or `shouldStop` before
       * the first tier), `bounds.maxCandidates` is `tiers[0] ?? Infinity` — the
       * cap that *would* have applied first, not `Infinity` — with
       * `truncated: false`, because nothing was truncated.
       *
       * This is how a consumer tells the two kinds of `"exhausted"` apart,
       * which {@link reason} alone cannot: with a custom `tiers` ladder (e.g.
       * `[1, 2]` on a grid that needs 3 candidates) the search can exhaust its
       * tree and still be **relative** — `bounds.truncated === true` means the
       * per-slot candidate cap cut at least one list, so the claim is only "no
       * fill up to `bounds.maxCandidates` candidates per slot". Exhaustion with
       * `truncated === false` is the absolute claim. For `reason: "budget"` the
       * bounds describe the cut rung and prove nothing at all.
       */
      bounds: FillBounds;
    };

export const DEFAULT_TIERS = [5, 10, 20, 40, 80, 160, 320, 640];

/**
 * An anytime, stepwise solver: finds the shallowest solution first, then keeps
 * deepening (via a growing `maxCandidates` budget) to find *better* solutions,
 * streaming each improvement to `onSolution`.
 *
 * Every run reports its epistemic status: `verdict` names the tier that
 * produced the answer (null when the ladder was cut before any tier reached
 * one) and `reason` is the last tier's {@link FillReason} (`null` once a fill
 * was found), so a `"budget"` cut is never presented as "this grid cannot be
 * filled". A conclusive rung outranks a later cut: if some rung proved the tree
 * dead (`dead-end`, or an untruncated `exhausted`), the aggregate reports *that*
 * reason and rung even when a wider rung ran out of budget afterwards. An
 * unsolved result also carries `bounds` — the caps of the rung the verdict came
 * from — because a custom ladder can reach an `"exhausted"` that is only
 * *relative* (`bounds.truncated === true`: no fill up to this candidate cap),
 * and `reason` alone cannot say that.
 */
export class AnytimeFiller {
  private dict: DictionaryIndex;

  constructor(dict: DictionaryIndex) {
    this.dict = dict;
  }

  search(
    cells: GridCell[][],
    rawSlots: RawSlot[],
    options: AnytimeOptions = {}
  ): AnytimeResult {
    const tiers = options.tiers ?? DEFAULT_TIERS;
    const maxNodes = options.maxNodes ?? Infinity;
    const deadline =
      options.timeBudgetMs !== undefined ? Date.now() + options.timeBudgetMs : null;

    const shouldStop = (): boolean => {
      if (options.shouldStop?.()) return true;
      // `>=`, as in `DeepFiller`: a zero budget must cut *before* the first rung
      // on every run, instead of depending on whether the clock ticked.
      if (deadline !== null && Date.now() >= deadline) return true;
      return false;
    };

    // Held behind a property so TypeScript does not narrow the closure-only
    // assignment to `null` (a property access keeps its declared type).
    const best: { value: { placements: Placement[]; quality: number } | null } =
      { value: null };
    let lastDeadSlots: number[] = [];
    let lastBlockedCells: BlockedCell[] = [];
    let nodes = 0;
    // Nothing ran yet → the ladder was cut, which is a budget, not a verdict.
    let lastReason: FillReason = "budget";
    let verdict: AnytimeVerdict | null = null;
    /**
     * Bounds of the first rung that stated an answer — `dead-end`/`exhausted`,
     * truncated or not (null while none has). Feeds `bounds` when no conclusive
     * rung exists, so a relative exhaustion still reports the caps it was read
     * under even though it leaves `verdict` null.
     */
    let answerBounds: FillBounds | null = null;
    /**
     * Bounds of the last rung that ran. When no rung ran at all this stays the
     * rung the ladder would have started with: `tiers[0]`, nothing truncated.
     */
    let lastBounds: FillBounds = {
      maxCandidates: tiers[0] ?? Infinity,
      maxNodes,
      truncated: false,
    };
    /**
     * The first rung whose answer is conclusive on its own — `dead-end`, or
     * `exhausted` with an untruncated candidate list. Nothing wider can change
     * such an answer (a root inconsistency is cap-independent, and an untruncated
     * exhaustion explored the whole tree under the ranking), so it outranks a
     * later rung that was merely cut: reporting the cut would turn a proof into
     * "couldn't tell".
     */
    let conclusive: {
      reason: FillReason;
      bounds: FillBounds;
      deadSlots: number[];
      blockedCells: BlockedCell[];
    } | null = null;

    for (let i = 0; i < tiers.length; i++) {
      if (shouldStop()) break;
      const maxCandidates = tiers[i];
      const remaining = maxNodes - nodes;
      // The node budget is spent: stop here rather than starting a tier that
      // cannot commit a single placement. `reason` keeps the last tier's own
      // answer — no tier ran, so none can report a cut.
      if (remaining <= 0) break;
      const filler = new Filler(this.dict);
      const result = filler.fill(cells, rawSlots, {
        priority: options.priority,
        knowability: options.knowability,
        knowabilityWeight: options.knowabilityWeight,
        maxCandidates,
        maxNodes: remaining,
        shouldStop,
        lookahead: options.lookahead,
        transposition: options.transposition,
        maxTranspositions: options.maxTranspositions,
        progressIntervalMs: options.progressIntervalMs,
        variableOrder: options.variableOrder,
        avoid: options.avoid,
        onSolution: (placements, quality) => {
          if (!best.value || quality > best.value.quality) {
            best.value = { placements, quality };
            // This tier found the fill we end up returning.
            verdict = { tier: i + 1, maxCandidates };
            options.onSolution?.(placements, quality);
          }
        },
        onProgress: (p) => {
          options.onProgress?.({ ...p, tier: i + 1, maxCandidates });
        },
      });
      nodes += result.nodes;

      if (result.status === "unsolved") {
        lastReason = result.reason;
        lastDeadSlots = result.deadSlots;
        lastBlockedCells = result.blockedCells;
        lastBounds = result.bounds;
        // The first rung that stated an answer (a truncated exhaustion counts)
        // names the caps `bounds` reports, whatever `verdict` ends up saying.
        if (result.reason !== "budget" && answerBounds === null) {
          answerBounds = result.bounds;
        }
        // Only a *conclusive* rung sets `verdict` (see `AnytimeVerdict`): a
        // truncated exhaustion is relative, and a cut is not an answer at all.
        // The first conclusive rung wins and is never overwritten by a later
        // cut: see `conclusive` above.
        if (
          conclusive === null &&
          (result.reason === "dead-end" ||
            (result.reason === "exhausted" && !result.bounds.truncated))
        ) {
          verdict = { tier: i + 1, maxCandidates };
          conclusive = {
            reason: result.reason,
            bounds: result.bounds,
            deadSlots: result.deadSlots,
            blockedCells: result.blockedCells,
          };
        }
      }
    }

    if (best.value) {
      return {
        status: "solved",
        placements: best.value.placements,
        deadSlots: [],
        blockedCells: [],
        quality: best.value.quality,
        reason: null,
        nodes,
        verdict,
      };
    }
    return {
      status: "unsolved",
      placements: [],
      // A conclusive rung outranks any later cut: its answer, its witness and
      // its caps are reported together, so the fields cannot contradict.
      deadSlots: conclusive?.deadSlots ?? lastDeadSlots,
      blockedCells: conclusive?.blockedCells ?? lastBlockedCells,
      quality: 0,
      reason: conclusive?.reason ?? lastReason,
      nodes,
      // `null` unless a rung concluded (see `AnytimeVerdict`).
      verdict,
      bounds: conclusive?.bounds ?? answerBounds ?? lastBounds,
    };
  }
}
