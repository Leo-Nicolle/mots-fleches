import type { DeepenResult } from "./theme";

/**
 * How an unsolved deepen result may be presented
 * (`solver-completeness.md` §1/§3, risk "UI copy"):
 *
 * - `solved` — a fill was found (the "accept / accept one" UI);
 * - `dead-end` — the ladder reached a verdict the caps cannot overturn, so
 *   "could not finish: dead end" is a claim the search actually made;
 * - `cut` — inconclusive: the clock or `shouldStop` interrupted the ladder, the
 *   candidate cap truncated it, or the result does not say what it ran under.
 *   Gets the muted "search cut short" message, never the dead-end error.
 */
export type DeepenPresentation = "solved" | "dead-end" | "cut";

/**
 * Map a deepen result to what the UI is allowed to say about it — the same
 * honesty rule as the click path's `placeStatus`, applied to the anytime
 * ladder:
 *
 * | deepen result                                 | presentation |
 * | --------------------------------------------- | ------------ |
 * | `solved`                                      | `solved`     |
 * | `unsolved` + `exhausted`, `!bounds.truncated` | `dead-end`   |
 * | `unsolved` + `exhausted`, `bounds.truncated`  | `cut`        |
 * | `unsolved` + `budget`                         | `cut`        |
 * | `unsolved` + no `bounds` (unknown provenance) | `cut`        |
 *
 * `dead-end` (the root state is inconsistent) is candidate-cap independent, so
 * it stays a verdict whenever the bounds are known — the same rule
 * `placeStatus` applies. An `exhausted` is different: the ladder caps candidates
 * per tier as well, so a **truncated** exhaustion only proves "no fill up to N
 * candidates per slot" and must never be rendered as "this grid cannot be
 * finished".
 *
 * A result with **no** bounds gets `cut` because no verdict can be justified
 * without knowing the caps it ran under — under-claiming is the safe error
 * here, over-claiming is the bug this plan exists to remove.
 *
 * Kept pure and dependency-free so the component can import it without dragging
 * the solver into the main bundle.
 */
export function deepenPresentation(result: DeepenResult): DeepenPresentation {
  if (result.status === "solved") return "solved";
  // No bounds ⇒ nothing justifies a verdict (e.g. the ladder never ran).
  if (!result.bounds) return "cut";
  if (result.reason === "budget") return "cut";
  if (result.reason === "exhausted") {
    return result.bounds.truncated ? "cut" : "dead-end";
  }
  // `dead-end`: the root state is inconsistent whatever the candidate cap.
  return "dead-end";
}
