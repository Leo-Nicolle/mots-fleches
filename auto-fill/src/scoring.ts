import { AC3Solver } from "./ac3-solver";
import type { GridCell } from "./ac3-solver";
import { DictionaryIndex } from "./dictionary-index";
import { knowledgeFraction, type Knowability } from "./knowability";
import type { RawSlot } from "./filler";

/** A candidate placement to score: `word` placed into `slotId`. */
export interface PlacementCandidate {
  slotId: number;
  word: string;
}

/**
 * Weights for {@link solutionQuality}. Exposed as constants so the tunable
 * quality metric lives in one place (see autocomplete.md).
 */
export const QUALITY_THEME_WEIGHT = 0.7;
export const QUALITY_FREEDOM_WEIGHT = 0.3;
/** Log-domain freedom scale: saturates the freedom term near ~this value. */
export const QUALITY_FREEDOM_SCALE = 8;
/**
 * How much of a solution's quality comes from its words being *known* when a
 * {@link Knowability} map is supplied. The theme + freedom pair keeps the
 * remaining share, so the three terms still sum to 1 and qualities stay
 * comparable between grids with and without the term.
 */
export const QUALITY_KNOWN_WEIGHT = 0.35;

/**
 * Rank a complete solution. Higher is better.
 *
 * Quality = theme weight × mean relevance + freedom weight × normalized freedom,
 * and, when a {@link Knowability} map is supplied,
 * `(1 − QUALITY_KNOWN_WEIGHT) × that + QUALITY_KNOWN_WEIGHT × mean knowability`.
 * Relevance is the per-word theme priority (0 when unknown); freedom is the
 * log-domain suggest score captured for each placement at the moment it was
 * committed, normalized with a smooth saturation so it sits in [0, 1); the
 * knowability term is the mean {@link knowledgeFraction} of the placed words, so
 * a grid of words nobody knows cannot win a best-of-N comparison against a grid
 * of common ones.
 *
 * Without a map the result is byte-for-byte what it was before the term existed.
 */
export function solutionQuality(
  placements: { word: string }[],
  scores: number[],
  priority?: Map<string, number>,
  knowability?: Knowability
): number {
  if (placements.length === 0) return 0;
  let theme = 0;
  let freedom = 0;
  let known = 0;
  for (let i = 0; i < placements.length; i++) {
    theme += priority?.get(placements[i].word) ?? 0;
    freedom += Math.max(0, scores[i] ?? 0);
    if (knowability) known += knowledgeFraction(knowability, placements[i].word);
  }
  const n = placements.length;
  const themeScore = Math.max(0, Math.min(1, theme / n));
  const freedomScore =
    1 - Math.exp(-freedom / (n * QUALITY_FREEDOM_SCALE));
  const base = QUALITY_THEME_WEIGHT * themeScore + QUALITY_FREEDOM_WEIGHT * freedomScore;
  if (!knowability) return base;
  return (1 - QUALITY_KNOWN_WEIGHT) * base + QUALITY_KNOWN_WEIGHT * (known / n);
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
