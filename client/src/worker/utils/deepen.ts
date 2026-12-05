import type { DeepenResult } from "./theme";

/**
 * How an unsolved deepen result may be presented
 * (`solver-completeness.md` §1/§3, risk "UI copy"):
 *
 * - `solved` — a fill was found (the "accept / accept one" UI);
 * - `dead-end` — the ladder reached a verdict (`dead-end` or `exhausted`), so
 *   "could not finish: dead end" is a claim the search actually made;
 * - `cut` — the 5 s wall clock (or `shouldStop`) interrupted the ladder
 *   (`budget`): **inconclusive**, so the dead-end copy would be a lie and it
 *   gets the muted "search cut short" message instead.
 */
export type DeepenPresentation = "solved" | "dead-end" | "cut";

/**
 * Map a deepen result to what the UI is allowed to say about it.
 *
 * Deepen runs on a wall clock, so this is the same honesty rule as the click
 * path's tri-state: only a result the search actually reached becomes a
 * verdict, and a cut never does. Kept pure and dependency-free so it can be
 * imported by the component without dragging the solver into the main bundle.
 */
export function deepenPresentation(result: DeepenResult): DeepenPresentation {
  if (result.status === "solved") return "solved";
  return result.reason === "budget" ? "cut" : "dead-end";
}
