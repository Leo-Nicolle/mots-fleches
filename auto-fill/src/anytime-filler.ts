import { Filler } from "./filler";
import type { FillProgress, FillReason, Placement, RawSlot } from "./filler";
import type { BlockedCell, GridCell } from "./ac3-solver";
import type { DictionaryIndex } from "./dictionary-index";

export interface AnytimeProgress extends FillProgress {
  /** 1-based index of the current deepening tier. */
  tier: number;
  /** `maxCandidates` used by the current tier. */
  maxCandidates: number;
}

export interface AnytimeOptions {
  /** Optional per-word priority (e.g. theme relevance). Higher = preferred. */
  priority?: Map<string, number>;
  /**
   * Iterative-deepening ladder of `maxCandidates` values. Each tier restarts
   * the search with a fresh graph and transposition table, so early tiers
   * answer "is there a solution?" fast while later tiers answer "is there a
   * *good* solution?". Default `[5, 10, 20, 40, 80, 160, 320, 640]`.
   */
  tiers?: number[];
  /** Wall-clock budget for the whole search (ms). Default: no deadline. */
  timeBudgetMs?: number;
  /**
   * Deterministic node budget for the whole search: each tier gets whatever is
   * left of it (placement commits, not milliseconds), so ladder results are
   * reproducible. Prefer this over `timeBudgetMs` in tests. Default `Infinity`.
   */
  maxNodes?: number;
  /** Return true to abort the search early (polled in the search loop). */
  shouldStop?: () => boolean;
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
      /** The tier whose search found the returned fill. */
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
       * {@link FillReason} from the last tier that ran. `"budget"` means the
       * ladder was cut and the result is **inconclusive** — never "unsolvable".
       */
      reason: FillReason;
      /** Placement commits summed over every tier that ran. */
      nodes: number;
      /** The tier that reached the verdict, or null when none did (cut). */
      verdict: AnytimeVerdict | null;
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
 * filled".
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
      if (deadline !== null && Date.now() > deadline) return true;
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
        maxCandidates,
        maxNodes: remaining,
        shouldStop,
        lookahead: options.lookahead,
        transposition: options.transposition,
        maxTranspositions: options.maxTranspositions,
        progressIntervalMs: options.progressIntervalMs,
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
        // A cut (`budget`) is not a verdict; keep deepening to look for one.
        if (result.reason !== "budget" && verdict === null) {
          verdict = { tier: i + 1, maxCandidates };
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
      deadSlots: lastDeadSlots,
      blockedCells: lastBlockedCells,
      quality: 0,
      reason: lastReason,
      nodes,
      verdict,
    };
  }
}
