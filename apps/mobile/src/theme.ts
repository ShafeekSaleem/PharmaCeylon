import { createContext, useContext } from "react";
import { StyleSheet } from "react-native";

/**
 * The web back office's tokens (apps/web/src/app/tokens.css), light and dark, as the approved
 * mockups use them (M2 #398; dark mode from the Dec 14 mockups). Screens read the theme with
 * `useTheme()` and build their styles with `makeStyles`, so a switch in the profile page redraws
 * every screen at once.
 */
const light = {
  colors: {
    accent: "#0f766e",
    accentInk: "#ffffff",
    text: "#0f172a",
    textMuted: "#56617a",
    surface: "#ffffff",
    canvas: "#f5f7f9",
    line: "#e3e8ee",
  },
  palette: {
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
    /** A row or card while a finger is on it (Dec 15 mockups). */
    pressed: "#e7edf3",
    /** Cards' soft shadow. */
    shadow: "0 1px 2px rgba(15,23,42,0.06), 0 4px 16px rgba(15,23,42,0.08)",
  },
  /** The amber and red chips (issues, late tasks, the offline banner). */
  tones: {
    warnBg: "#fdf1dc",
    warnLine: "#fde68a",
    warnInk: "#8a4b08",
    dangerBg: "#fdecec",
    dangerLine: "#fecaca",
    dangerInk: "#9f1c1c",
  },
};

type Tokens = typeof light;
type Widen<T> = { [K in keyof T]: { [P in keyof T[K]]: string } };

const dark: Widen<Tokens> = {
  colors: {
    accent: "#2dd4bf",
    accentInk: "#04201c",
    text: "#e6edf7",
    textMuted: "#9aa8bd",
    surface: "#131c2e",
    canvas: "#0b1220",
    line: "#26324a",
  },
  palette: {
    accentSoft: "#123a3a",
    field: "#34425c",
    info: "#1b2639",
    danger: "#fca5a5",
    dangerSoft: "#2a1416",
    success: "#6ee7b7",
    successSoft: "#0d2620",
    successLine: "#14532d",
    backdrop: "rgba(2,6,15,0.62)",
    gradientStart: "#115e59",
    gradientEnd: "#155e75",
    chartBar: "#1f4f4c",
    pressed: "#1f2c45",
    shadow: "0 1px 2px rgba(0,0,0,0.3)",
  },
  tones: {
    warnBg: "#2a1f0e",
    warnLine: "#78350f",
    warnInk: "#fcd34d",
    dangerBg: "#2a1416",
    dangerLine: "#7f1d1d",
    dangerInk: "#fca5a5",
  },
};

export type Scheme = "light" | "dark";
export type Theme = Widen<Tokens> & { scheme: Scheme };

export const lightTheme: Theme = { scheme: "light", ...light };
export const darkTheme: Theme = { scheme: "dark", ...dark };

/** White text and icons on the teal band and on the teal buttons' gradient, in both themes. */
export const ON_HERO = "#ffffff";

/** What the person picked on the profile page. "system" follows the phone's own setting. */
export type ThemeChoice = "system" | "light" | "dark";

export function resolveTheme(choice: ThemeChoice, system: string | null | undefined): Theme {
  const scheme = choice === "system" ? (system === "dark" ? "dark" : "light") : choice;
  return scheme === "dark" ? darkTheme : lightTheme;
}

export const ThemeContext = createContext<Theme>(lightTheme);

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/**
 * A screen's styles for the theme in use: `const useStyles = makeStyles((t) => ({ ... }))` at
 * the bottom of the file, then `const styles = useStyles()` in each component. Built once per
 * theme.
 */
type StyleInput = Parameters<typeof StyleSheet.create>[0];

export function makeStyles<T extends StyleInput>(
  factory: (theme: Theme) => T & StyleInput,
): () => Readonly<T> {
  const built = new Map<Theme, Readonly<T>>();
  return function useStyles() {
    const theme = useTheme();
    let styles = built.get(theme);
    if (!styles) {
      styles = StyleSheet.create(factory(theme));
      built.set(theme, styles);
    }
    return styles;
  };
}
