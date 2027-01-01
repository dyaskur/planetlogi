export type ThemeId =
  | "twilight"
  | "berry"
  | "aurora"
  | "deep-space"
  | "cloud-sky"
  | "cotton-candy";

export type ThemeMode = "dark" | "light";
export type ThemeGroup = "cosmic" | "bright";

export interface ThemeSwatch {
  bg: string;
  surface: string;
  primary: string;
  accent: string;
  gold: string;
}

export interface ThemeAliPalette {
  trim: string;
  visor: string;
  boots: string;
}

export interface ThemeDefinition {
  id: ThemeId;
  mode: ThemeMode;
  group: ThemeGroup;
  themeColorHex: string;
  swatch: ThemeSwatch;
  ali: ThemeAliPalette;
}

export const DEFAULT_THEME_ID: ThemeId = "twilight";
export const THEME_STORAGE_KEY = "planetlogi:theme:v1";

export const PLANETLOGI_THEMES: readonly ThemeDefinition[] = [
  {
    id: "twilight",
    mode: "dark",
    group: "cosmic",
    themeColorHex: "#191336",
    swatch: {
      bg: "#191336",
      surface: "#251B4A",
      primary: "#8B5CF6",
      accent: "#FB7185",
      gold: "#FBBF24",
    },
    ali: { trim: "#A78BFA", visor: "#FDE047", boots: "#FB7185" },
  },
  {
    id: "berry",
    mode: "dark",
    group: "cosmic",
    themeColorHex: "#24102E",
    swatch: {
      bg: "#24102E",
      surface: "#341640",
      primary: "#EC4899",
      accent: "#FDBA74",
      gold: "#FDE047",
    },
    ali: { trim: "#F472B6", visor: "#FDE047", boots: "#FB923C" },
  },
  {
    id: "aurora",
    mode: "dark",
    group: "cosmic",
    themeColorHex: "#0A2229",
    swatch: {
      bg: "#0A2229",
      surface: "#0F3038",
      primary: "#10B981",
      accent: "#38BDF8",
      gold: "#FBBF24",
    },
    ali: { trim: "#10B981", visor: "#6EE7B7", boots: "#FBBF24" },
  },
  {
    id: "deep-space",
    mode: "dark",
    group: "cosmic",
    themeColorHex: "#0B1026",
    swatch: {
      bg: "#0B1026",
      surface: "#131B3A",
      primary: "#6366F1",
      accent: "#22D3EE",
      gold: "#FBBF24",
    },
    ali: { trim: "#6366F1", visor: "#22D3EE", boots: "#F97316" },
  },
  {
    id: "cloud-sky",
    mode: "light",
    group: "bright",
    themeColorHex: "#EFF6FF",
    swatch: {
      bg: "#EFF6FF",
      surface: "#FFFFFF",
      primary: "#2563EB",
      accent: "#0EA5E9",
      gold: "#D97706",
    },
    ali: { trim: "#3B82F6", visor: "#38BDF8", boots: "#F59E0B" },
  },
  {
    id: "cotton-candy",
    mode: "light",
    group: "bright",
    themeColorHex: "#FFF7FA",
    swatch: {
      bg: "#FFF7FA",
      surface: "#FFFFFF",
      primary: "#E11D48",
      accent: "#8B5CF6",
      gold: "#D97706",
    },
    ali: { trim: "#F43F5E", visor: "#F9A8D4", boots: "#A78BFA" },
  },
] as const;

const THEME_MAP: Record<ThemeId, ThemeDefinition> = Object.fromEntries(
  PLANETLOGI_THEMES.map((theme) => [theme.id, theme])
) as Record<ThemeId, ThemeDefinition>;

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(THEME_MAP, value);
}

export function resolveThemeId(value: unknown): ThemeId {
  return isThemeId(value) ? value : DEFAULT_THEME_ID;
}

export function getThemeDefinition(id: unknown): ThemeDefinition {
  return THEME_MAP[resolveThemeId(id)];
}

export function readStoredTheme(): ThemeId {
  if (typeof window === "undefined") return DEFAULT_THEME_ID;
  try {
    return resolveThemeId(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function writeStoredTheme(id: ThemeId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    // Ignore restricted/private-mode storage failures.
  }
}

export function applyThemeToDocument(id: unknown): ThemeDefinition {
  const theme = getThemeDefinition(id);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.dataset.theme = theme.id;
    root.dataset.themeMode = theme.mode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", theme.themeColorHex);
    }
  }
  return theme;
}
