import { AC3Solver } from "./ac3-solver";
import type { GridCell } from "./ac3-solver";
import { DictionaryIndex } from "./dictionary-index";
import type { RawSlot } from "./filler";

/** A candidate placement to score: `word` placed into `slotId`. */
export interface PlacementCandidate {
  slotId: number;
  word: string;
}

export interface PlacementScore {
  slotId: number;
  word: string;
  /**
   * Total word possibilities remaining across the grid after placement.
   * 0 when the placement dead-ends the grid.
   */
  possibilities: number;
  /** False when placing the word dead-ends the grid (possibilities === 0). */
  safe: boolean;
}

/**
 * Score many candidate placements with ONE graph + ONE initial AC-3 pass, then
 * one cheap local propagation per candidate (incremental AC-3 via
 * `setWord`/`revert`).
 *
 * This is optimization (C) from the solver-performance plan: it replaces the
 * "N full AC-3 passes for N candidates" loop in the old `placementScore`.
 *
 * @param baseSolver - optional already-built/solved solver (from the same
 *   `cells`/`rawSlots`). When provided, its graph and domains are reused
 *   instead of building a second one.
 */
export function scorePlacements(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  candidates: PlacementCandidate[],
  baseSolver?: AC3Solver
): PlacementScore[] {
  if (candidates.length === 0) return [];

  let solver = baseSolver;
  if (!solver) {
    solver = new AC3Solver(dict);
    solver.buildGraph(cells, rawSlots);
    solver.solve();
  }

  const dead = solver.getDeadSlots().length > 0;
  const toDead = ({ slotId, word }: PlacementCandidate): PlacementScore => ({
    slotId,
    word,
    possibilities: 0,
    safe: false,
  });

  // If the grid is already dead, every placement is dead (callers usually
  // short-circuit before this, but stay safe).
  if (dead) return candidates.map(toDead);

  const baseTotal = solver.sumDomainSizes();
  const out: PlacementScore[] = new Array(candidates.length);

  for (let i = 0; i < candidates.length; i++) {
    const { slotId, word } = candidates[i];
    const res = solver.setWord(slotId, word);
    const possibilities = res.hasDeadEnd ? 0 : baseTotal + res.domainSizeDelta;
    out[i] = {
      slotId,
      word,
      possibilities,
      safe: possibilities > 0,
    };
    solver.revert();
  }

  return out;
}
