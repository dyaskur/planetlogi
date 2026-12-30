export type WebPortalName = "public" | "student" | "parent" | "teacher";
export type PortalBuildTarget = "all" | WebPortalName;

export interface PortalManifestConfig {
  id: string;
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  iconFile: string;
}

export interface PortalCustomIconConfig {
  source: string;
  dest: string;
  /** Full-bleed PNGs. The 180 px file is also the iOS home-screen icon. */
  pngs: { size: number; source: string; dest: string }[];
}

export interface PortalBuildConfig {
  portal: PortalBuildTarget;
  outDir: string;
  entryScript: string;
  devHost: string;
  devPort: number;
  pwa: boolean;
  prerender: boolean;
  noindex: boolean;
  title: string;
  description: string;
  manifest: PortalManifestConfig | null;
  cacheId: string | null;
  customIcon: PortalCustomIconConfig | null;
}

export const WEB_PORTALS: readonly WebPortalName[];
export const PORTAL_BUILD_CONFIGS: Record<PortalBuildTarget, PortalBuildConfig>;
export const PORTAL_FORBIDDEN_MODULE_PATTERNS: Record<WebPortalName, readonly string[]>;
export function resolvePortalBuildConfig(rawPortal?: string): PortalBuildConfig;
