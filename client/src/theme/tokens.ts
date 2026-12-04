/**
 * Design tokens for the MotsFlex UI chrome.
 *
 * These colour the application (header, panels, buttons, overlays drawn on
 * top of the grid). They must never be used for the printed grid itself:
 * that is driven by the user's `GridStyle`.
 */
export const colors = {
  ink: "#2B0B17",
  ink2: "#6A4552",
  ink3: "#8D7F86",
  paper: "#FBF5EE",
  surface: "#FFFFFF",
  line: "#EADCD2",
  lineStrong: "#D6C2B5",

  primary: "#17645F",
  primaryHover: "#1E7D77",
  primaryPressed: "#11504C",
  primarySoft: "#DDF1EE",

  accent: "#FFCF99",
  accentSoft: "#FFF1E0",
  onAccent: "#7E420B",

  magenta: "#D84797",
  magentaStrong: "#9E1E63",
  magentaSoft: "#FBE3EF",

  error: "#820933",
  errorHover: "#9E1E43",
  errorSoft: "#F7DDE5",

  ok: "#1F7A3A",
  okDot: "#A3F7B5",

  info: "#1C5A85",
  infoSoft: "#9FD0F0",
} as const;

/** Overlay colours drawn on top of the grid in the editor. */
export const overlay = {
  /** ≥ 200 possible words */
  heatHigh: "rgba(163,247,181,.55)",
  /** 50 – 200 */
  heatMid: "rgba(255,207,153,.75)",
  /** < 50 */
  heatLow: "rgba(216,71,151,.30)",
  /** no word fits */
  heatNone: "rgba(130,9,51,.42)",
  /** letters imposed by a crossing word */
  imposed: "rgba(159,208,240,.75)",
  /** preview of a suggested word */
  preview: "rgba(47,156,149,.16)",
  /** theme mode wash */
  theme: "rgba(216,71,151,.13)",
  /** outline of the current slot */
  slotOutline: colors.primary,
} as const;

export const fonts = {
  ui: "'Archivo', system-ui, -apple-system, 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

export const radii = {
  sm: "7px",
  md: "8px",
  lg: "10px",
  card: "14px",
} as const;
