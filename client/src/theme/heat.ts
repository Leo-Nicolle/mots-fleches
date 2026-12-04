import { overlay } from "./tokens";

export type HeatBucket = "high" | "mid" | "low" | "none";

/** Legend thresholds: number of words that can still go through a cell. */
export const HEAT_THRESHOLDS = { high: 200, mid: 50 } as const;

export function heatBucket(words: number): HeatBucket {
  if (words <= 0) return "none";
  if (words < HEAT_THRESHOLDS.mid) return "low";
  if (words < HEAT_THRESHOLDS.high) return "mid";
  return "high";
}

export const heatColors: Record<HeatBucket, string> = {
  high: overlay.heatHigh,
  mid: overlay.heatMid,
  low: overlay.heatLow,
  none: overlay.heatNone,
};
