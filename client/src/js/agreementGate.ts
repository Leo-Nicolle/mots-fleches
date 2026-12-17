import type { Step } from "../types";
import type { ScreenSize } from "./useResponsive";

/**
 * Should the clue-agreement check run on this step?
 *
 * It loads the definitions and the morphology map, the heaviest data of the
 * app. A phone browser may kill the page over it, so phones wait for a step
 * that is about clues; larger screens show the count on every step.
 */
export function needsAgreement(screenSize: ScreenSize, step: Step): boolean {
  return screenSize !== "phone" || step === "definitions" || step === "check";
}
