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

/**
 * Candidate-cap ladder used by {@link DeepFiller}, narrow first.
 *
 * The last rung (`Infinity`) is the *complete* setting: no per-slot candidate
 * cap and no lookahead truncation, so a verdict from it is a full search. The
 * narrower rungs exist so easy grids and clearly-dead ones answer fast, and so
 * a hard grid escalates instead of paying the complete tier's price up front.
 */
export const DEEP_TIERS: readonly number[] = [40, 160, 640, Infinity];

/**
 * Node allowance a narrow tier gets when the *whole* search is unbounded: with
 * nothing to divide, each rung still probes a bounded amount and escalates, so
 * a pathological narrow tier cannot keep the complete tier from ever running.
 */
const NARROW_PROBE_BASE_NODES = 20_000;
/** Transposition entries per slot before the memory-safety ceiling applies. */
const TRANSPOSITIONS_PER_SLOT = 1024;
/** Floor: the Filler's fixed 4096-entry FIFO, so a deep search is never smaller. */
const MIN_TRANSPOSITIONS = 4_096;
/**
 * Ceiling: each entry is a grid-hash key (≈ one character per Square), so ~32k
 * keys is the low tens of MB even on a large grid. Measured (`bench/DEEP-RESULTS.md`
 * §3): 32 768 and 4 096 give the *same* node count on a real grid, and 131 072 is
 * slower (14.4 vs 22.8 nodes/s) — so this is a memory-safety bound, not a
 * speed lever.
 */
const MAX_TRANSPOSITIONS = 32_768;

/**
 * Dead-end transposition-table size for a deep search.
 *
 * Sizing heuristic: the table memoizes *states*, so the addressable space scales
 * with the search's own size — roughly `slotCount × per-slot branching` — not
 * with the number of words in the **Dictionary**. One entry per slot (×1024
 * candidates, the scale of a complete search's branching) is clamped to
 * [4096, 32768] so a deep search is never *smaller* than the `Filler`'s fixed
 * 4096-entry FIFO and never spends more than a few tens of MB of keys.
 *
 * **This is a safety/no-regression bound, not a measured win.** Measurement
 * (`bench/DEEP-RESULTS.md` §3, real 13×10 grid, 460k-word dictionary) found
 * 4 096 and 32 768 entries give the *identical* verdict and node count (126),
 * and 131 072 is slower per node (14.4 vs 22.8 nodes/s). What actually matters
 * is that the table is **on**: disabling it costs +67 % nodes (210 vs 126) and
 * ~2.5× wall clock. So keep the default sizing (it is harmless and stays inside
 * the memory bound) and keep `transposition` enabled — do not expect a larger
 * table to shrink the tree.
 *
 * @param slotCount - number of fillable Slots in the grid.
 */
export function defaultTranspositionSize(slotCount: number): number {
  const slots = Number.isFinite(slotCount) ? Math.max(1, Math.floor(slotCount)) : 1;
  const scaled = slots * TRANSPOSITIONS_PER_SLOT;
  return Math.min(MAX_TRANSPOSITIONS, Math.max(MIN_TRANSPOSITIONS, scaled));
}

/**
 * Node allowance for one rung of the ladder.
 *
 * Narrow tiers are probes, so no rung may eat the budget the complete tier
 * needs: a rung gets half of the remaining budget per rung still to come
 * (`remaining / 2^tiersLeft`), so shares grow geometrically as fewer rungs
 * remain, and the last (complete) rung always gets everything left — with the
 * default unbounded budget, `Infinity`. When the whole search is unbounded the
 * narrow rungs divide {@link NARROW_PROBE_BASE_NODES} instead, so they stay
 * cheap probes rather than becoming accidental unbounded searches.
 *
 * (`Math.floor(x / 2^n)` rather than `x >> n`: a bitwise shift wraps above
 * 2^31, and a deep budget can legitimately be larger.)
 */
function tierNodeBudget(index: number, tierCount: number, remaining: number): number {
  const tiersLeft = tierCount - index - 1;
  // The last rung is the complete one: everything that is left.
  if (tiersLeft <= 0) return remaining;
  const base = remaining === Infinity ? NARROW_PROBE_BASE_NODES : remaining;
  const share = Math.floor(base / Math.pow(2, tiersLeft));
  // At least one commit, but never more than the whole search has left.
  return Math.min(remaining, Math.max(1, share));
}

export interface DeepOptions {
  /** Optional per-word priority (e.g. theme relevance). Higher = preferred. */
  priority?: Map<string, number>;
  /**
   * Deterministic node budget for the **whole** search (placement commits).
   * Shared by the ladder: each rung gets a geometric share of what is left and
   * the complete rung gets the rest. Default `Infinity`.
   */
  maxNodes?: number;
  /** Wall-clock budget for the whole search (ms); hitting it → reason `"budget"`. */
  timeBudgetMs?: number;
  /** Return true to abort the search (shared by every rung). */
  shouldStop?: () => boolean;
  /** Forwarded to the Filler (deep lookahead, opt-in). Default false. */
  lookahead?: boolean;
  /** Forwarded to the Filler (dead-end transposition table). Default true. */
  transposition?: boolean;
  /** Defaults to {@link defaultTranspositionSize} of this grid's slot count. */
  maxTranspositions?: number;
  /** Progress from the rung currently running. */
  onProgress?: (progress: FillProgress) => void;
  progressIntervalMs?: number;
  /** Ladder to use; default {@link DEEP_TIERS}. Tests may pass e.g. `[Infinity]`. */
  tiers?: readonly number[];
}

export interface DeepResult {
  status: "solved" | "unsolved";
  placements: Placement[];
  deadSlots: number[];
  /** Squares that must change for the grid to become solvable. */
  blockedCells: BlockedCell[];
  /** `null` when solved. */
  reason: FillReason | null;
  /**
   * How strong the "no fill exists" claim is — computed only for
   * `reason: "exhausted"`:
   *
   * - `"absolute"` — no candidate list was truncated, so the tree really was
   *   fully explored and no fill exists at all. A finite node *allowance* the
   *   search finished inside does not weaken this (see
   *   {@link FillBounds.maxNodes}).
   * - `"relative"` — a candidate cap truncated at least one slot's list: the
   *   claim is "proven unsolvable up to `bounds.maxCandidates` candidates per
   *   slot". Never present it as plain "impossible".
   * - `null` — not a proof (`solved`, `dead-end`, or a `budget` cut).
   */
  proof: "absolute" | "relative" | null;
  /** Placement commits summed over every rung that ran. */
  nodes: number;
  /** Bounds of the rung that produced the verdict. */
  bounds: FillBounds;
  /** Which rung produced the verdict; `index` is 0-based into the ladder. */
  tier: { index: number; maxCandidates: number };
}

/**
 * Complete-search configuration of the existing {@link Filler} — no new solver
 * algorithm, only widening, budgeting and proof bookkeeping.
 *
 * It runs a ladder of candidate caps (see {@link DEEP_TIERS}) and stops at the
 * first rung that returns a *verdict*: a `solved` fill, a `dead-end` (the root
 * state is inconsistent, whatever the candidate cap, so widening cannot change
 * it), or an `exhausted` search whose candidate cap never truncated. A
 * truncated exhaustion (relative proof only) or a `budget` cut is escalated to
 * the next rung with whatever node budget is left, because a wider rung may
 * close the gap. Answers are therefore one of:
 *
 * - `solved`;
 * - `unsolved` + `reason: "exhausted"` with `proof: "absolute" | "relative"`;
 * - `unsolved` + `reason: "dead-end"` (the root state is inconsistent);
 * - `unsolved` + `reason: "budget"` — interrupted, **inconclusive**.
 *
 * Only the two non-`budget` unsolved reasons are conclusions. The deep tier
 * optimises for a verdict, not for a pretty fill: the first rung that finds a
 * fill wins (see `AnytimeFiller` for the quality-searching variant).
 */
export class DeepFiller {
  private dict: DictionaryIndex;

  constructor(dict: DictionaryIndex) {
    this.dict = dict;
  }

  search(
    cells: GridCell[][],
    rawSlots: RawSlot[],
    options: DeepOptions = {}
  ): DeepResult {
    // An empty ladder has nothing to escalate along, so it means "default".
    const tiers =
      options.tiers && options.tiers.length > 0 ? options.tiers : DEEP_TIERS;
    const maxNodes = options.maxNodes ?? Infinity;
    const deadline =
      options.timeBudgetMs !== undefined ? Date.now() + options.timeBudgetMs : null;
    const slotCount = rawSlots.filter((s) => s.cells.length > 1).length;
    const maxTranspositions =
      options.maxTranspositions ?? defaultTranspositionSize(slotCount);

    const externallyStopped = (): boolean => {
      if (options.shouldStop?.()) return true;
      // `>=` so a zero budget (`timeBudgetMs: 0`) is deterministically a cut
      // rather than depending on whether the clock ticked.
      if (deadline !== null && Date.now() >= deadline) return true;
      return false;
    };

    let nodes = 0;
    /**
     * Last rung that ran and found nothing: the honest fallback when no rung
     * reached a verdict. Held as plain fields (not the `FillResult` union) so
     * the narrowing of the union does not leak into the fallback below.
     */
    let lastMiss: {
      deadSlots: number[];
      blockedCells: BlockedCell[];
      reason: FillReason;
      bounds: FillBounds;
    } | null = null;

    for (let i = 0; i < tiers.length; i++) {
      const maxCandidates = tiers[i];
      const allowance = tierNodeBudget(i, tiers.length, maxNodes - nodes);
      const tier = { index: i, maxCandidates };

      // Shared deadline/stop: cut before spending this rung. Still a budget,
      // reported on the rung that was cut, with the previous rung's witness.
      if (externallyStopped()) {
        return {
          status: "unsolved",
          placements: [],
          deadSlots: lastMiss?.deadSlots ?? [],
          blockedCells: lastMiss?.blockedCells ?? [],
          reason: "budget",
          proof: null,
          nodes,
          bounds: { maxCandidates, maxNodes: allowance, truncated: false },
          tier,
        };
      }

      const result = new Filler(this.dict).fill(cells, rawSlots, {
        priority: options.priority,
        maxCandidates,
        maxNodes: allowance,
        shouldStop: externallyStopped,
        lookahead: options.lookahead,
        transposition: options.transposition,
        maxTranspositions,
        onProgress: options.onProgress,
        progressIntervalMs: options.progressIntervalMs,
      });
      nodes += result.nodes;

      if (result.status === "solved") {
        return {
          status: "solved",
          placements: result.placements,
          deadSlots: [],
          blockedCells: [],
          reason: null,
          proof: null,
          nodes,
          bounds: result.bounds,
          tier,
        };
      }

      // A root dead end is candidate-cap independent: the root state is
      // inconsistent however wide the rung, so it is a verdict and ends the
      // ladder.
      if (result.reason === "dead-end") {
        return {
          status: "unsolved",
          placements: [],
          deadSlots: result.deadSlots,
          blockedCells: result.blockedCells,
          reason: "dead-end",
          proof: null,
          nodes,
          bounds: result.bounds,
          tier,
        };
      }

      // A truncated exhaustion is only a relative proof, so a wider rung may
      // still find a fill: escalate. Un-truncated exhaustion is a verdict.
      if (result.reason === "exhausted" && !result.bounds.truncated) {
        return {
          status: "unsolved",
          placements: [],
          deadSlots: result.deadSlots,
          blockedCells: result.blockedCells,
          reason: "exhausted",
          proof: proofOf(result.bounds),
          nodes,
          bounds: result.bounds,
          tier,
        };
      }

      lastMiss = {
        deadSlots: result.deadSlots,
        blockedCells: result.blockedCells,
        reason: result.reason,
        bounds: result.bounds,
      };
    }

    if (!lastMiss) {
      // Unreachable in practice (the ladder is never empty), but a search that
      // ran nothing has proven nothing.
      return {
        status: "unsolved",
        placements: [],
        deadSlots: [],
        blockedCells: [],
        reason: "budget",
        proof: null,
        nodes: 0,
        bounds: { maxCandidates: Infinity, maxNodes, truncated: false },
        tier: { index: 0, maxCandidates: Infinity },
      };
    }

    // Every rung escalated: report the last one honestly. A truncated
    // exhaustion stays "exhausted" but only ever relative; a cut stays a cut.
    const lastIndex = tiers.length - 1;
    return {
      status: "unsolved",
      placements: [],
      deadSlots: lastMiss.deadSlots,
      blockedCells: lastMiss.blockedCells,
      reason: lastMiss.reason,
      proof: lastMiss.reason === "exhausted" ? proofOf(lastMiss.bounds) : null,
      nodes,
      bounds: lastMiss.bounds,
      tier: { index: lastIndex, maxCandidates: tiers[lastIndex] },
    };
  }
}

/**
 * How strong an `"exhausted"` verdict is.
 *
 * Absolute when nothing was truncated: by the reason precedence, a non-`budget`
 * verdict already means no node, clock or `shouldStop` cut fired, so the node
 * allowance in `bounds` (applied, not necessarily consumed) cannot weaken the
 * proof. Relative only when the verdict rests on a truncated candidate list,
 * i.e. "proven unsolvable up to `bounds.maxCandidates` candidates per slot".
 */
function proofOf(bounds: FillBounds): "absolute" | "relative" {
  return bounds.truncated ? "relative" : "absolute";
}
