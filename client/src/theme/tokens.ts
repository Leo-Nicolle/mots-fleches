/**
 * Design tokens for the MotsFlex UI chrome.
 *
 * These colour the application (header, panels, buttons, overlays drawn on
 * top of the grid). They must never be used for the printed grid itself:
 * that is driven by the user's `GridStyle`.
 */
export const colors = {
  ink: "#104547",
  ink2: "#4A6366",
  ink3: "#7C8E90",
  paper: "#F3F7F6",
  surface: "#FFFFFF",
  line: "#DCE5E3",
  lineStrong: "#C3D1CE",

  primary: "#17645F",
  primaryHover: "#1E7D77",
  primaryPressed: "#11504C",
  primarySoft: "#DDF1EE",

  accent: "#A3F7B5",
  accentSoft: "#DDFBE4",
  onAccent: "#104547",

  magenta: "#D84797",
  magentaStrong: "#9E1E63",
  magentaSoft: "#FBE3EF",

  error: "#820933",
  errorHover: "#9E1E43",
  errorSoft: "#F7DDE5",

  blocked: "#8E1240",
  blockedSoft: "#FCEBF1",
  blockedDot: "#F2B8CC",

  ok: "#1F7A3A",
  okDot: "#A3F7B5",

  /** Advisory, not an error (the check step's agreement warnings). */
  warn: "#B4690E",
  warnSoft: "#FCEEDC",
  info: "#2B4F86",
  infoSoft: "#A9C6F2",
} as const;

/** Overlay colours drawn on top of the grid in the editor. */
export const overlay = {
  /** ≥ 200 possible words */
  heatHigh: "rgba(163,247,181,.55)",
  /** 50 – 200 */
  heatMid: "rgba(47,156,149,.38)",
  /** < 50 */
  heatLow: "rgba(216,71,151,.30)",
  /** no word fits */
  heatNone: "rgba(130,9,51,.42)",
  /** letters imposed by a crossing word */
  imposed: "rgba(150,186,240,.7)",
  /** preview of a suggested word */
  preview: "rgba(47,156,149,.16)",
  /** theme mode wash */
  theme: "rgba(216,71,151,.13)",
  /** outline of the current slot */
  slotOutline: colors.primary,
  /** outline of a slot that blocks the grid */
  blockedOutline: colors.error,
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
