/**
 * The web back office's tokens (apps/web/src/app/tokens.css), as the approved M2 mockups use
 * them. Light theme only for now.
 */
export const colors = {
  accent: "#0f766e",
  accentInk: "#ffffff",
  text: "#0f172a",
  textMuted: "#56617a",
  surface: "#ffffff",
  canvas: "#f5f7f9",
  line: "#e3e8ee",
} as const;

/** Extra tokens from the approved mockups. */
export const palette = {
  accentSoft: "#e6f4f2",
  field: "#cbd5e1",
  info: "#eef2f6",
  danger: "#b91c1c",
  dangerSoft: "#fef2f2",
  success: "#166534",
  successSoft: "#e8f6ec",
  successLine: "#bbf7d0",
  backdrop: "rgba(15,23,42,0.32)",
  gradientStart: "#0d9488",
  gradientEnd: "#0891b2",
  /** The days before today in Today's sales chart. */
  chartBar: "#a7dcd4",
} as const;

/** The amber and red chips from the mockups (issues, late tasks, the offline banner). */
export const tones = {
  warnBg: "#fdf1dc",
  warnLine: "#fde68a",
  warnInk: "#8a4b08",
  dangerBg: "#fdecec",
  dangerLine: "#fecaca",
  dangerInk: "#9f1c1c",
} as const;
