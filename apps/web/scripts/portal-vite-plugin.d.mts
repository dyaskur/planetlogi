import type { Plugin } from "vite";
import type { PortalBuildConfig } from "./portal-build-config.mjs";

export function getActivePortalBuildConfig(): PortalBuildConfig;
export function createPortalBuildPlugin(config: PortalBuildConfig): Plugin;
