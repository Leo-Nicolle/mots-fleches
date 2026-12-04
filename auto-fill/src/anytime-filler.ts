import { Filler } from "./filler";
import type { FillProgress, Placement, RawSlot } from "./filler";
import type { GridCell } from "./ac3-solver";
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

export type AnytimeResult =
  | { status: "solved"; placements: Placement[]; deadSlots: []; quality: number }
  | { status: "unsolved"; placements: []; deadSlots: number[]; quality: number };

export const DEFAULT_TIERS = [5, 10, 20, 40, 80, 160, 320, 640];

/**
 * An anytime, stepwise solver: finds the shallowest solution first, then keeps
 * deepening (via a growing `maxCandidates` budget) to find *better* solutions,
 * streaming each improvement to `onSolution`.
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

    for (let i = 0; i < tiers.length; i++) {
      if (shouldStop()) break;
      const maxCandidates = tiers[i];
      const filler = new Filler(this.dict);
      const result = filler.fill(cells, rawSlots, {
        priority: options.priority,
        maxCandidates,
        shouldStop,
        lookahead: options.lookahead,
        transposition: options.transposition,
        maxTranspositions: options.maxTranspositions,
        progressIntervalMs: options.progressIntervalMs,
        onSolution: (placements, quality) => {
          if (!best.value || quality > best.value.quality) {
            best.value = { placements, quality };
            options.onSolution?.(placements, quality);
          }
        },
        onProgress: (p) => {
          options.onProgress?.({ ...p, tier: i + 1, maxCandidates });
        },
      });

      if (result.status === "unsolved") {
        lastDeadSlots = result.deadSlots;
      }
    }

    if (best.value) {
      return { status: "solved", placements: best.value.placements, deadSlots: [], quality: best.value.quality };
    }
    return { status: "unsolved", placements: [], deadSlots: lastDeadSlots, quality: 0 };
  }
}
