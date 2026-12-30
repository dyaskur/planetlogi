import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { WEB_PORTALS } from "../../apps/web/scripts/portal-build-config.mjs";
import { validateHttpsOrigin } from "./validate-admin-deploy.mjs";

const PROJECT_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Checks the addresses that link one site to the others. Two sites sharing an address, or an
 * address that is not where that portal is deployed, would send people to the wrong place.
 * siteOrigins lists every deployed site, including those whose link is switched off.
 */
export function validatePortalUrls({ siteOrigin, urls, siteOrigins = {} }) {
  const seen = new Map([[siteOrigin.toLowerCase(), "this site"]]);
  const deployed = {};
  for (const [owner, raw] of Object.entries(siteOrigins)) {
    const origin = String(raw ?? "").trim();
    if (origin) deployed[owner] = validateHttpsOrigin(origin, `${owner}_SITE_ORIGIN`).toLowerCase();
  }
  const result = {};
  for (const [name, raw] of Object.entries(urls)) {
    const value = String(raw ?? "").trim();
    if (value === "") {
      result[name] = "";
      continue;
    }
    const url = validateHttpsOrigin(value, `VITE_${name}_URL`);
    const taken = seen.get(url.toLowerCase());
    if (taken) throw new Error(`VITE_${name}_URL has the same address as ${taken}: ${url}`);
    // Until the public portal is live, the public link may also open the combined site.
    const owners = name === "PUBLIC" ? ["PUBLIC", "COMBINED"] : [name];
    const isDeployedAs = (owner) => deployed[owner] === url.toLowerCase();
    const other = Object.keys(deployed).find((owner) => !owners.includes(owner) && isDeployedAs(owner));
    if (other) throw new Error(`VITE_${name}_URL (${url}) must differ from ${other}_SITE_ORIGIN`);
    if (owners.some((owner) => deployed[owner]) && !owners.some(isDeployedAs)) {
      throw new Error(`VITE_${name}_URL (${url}) must match ${owners.filter((o) => deployed[o]).map((o) => `${o}_SITE_ORIGIN (${deployed[o]})`).join(" or ")}`);
    }
    seen.set(url.toLowerCase(), `VITE_${name}_URL`);
    result[name] = url;
  }
  return result;
}

export function validatePortalDeployConfig({
  portal,
  mode,
  project,
  webProject = "planetlogi",
  siblingProjects = [],
  siteOrigin,
  apiUpstreamOrigin,
  previewApiUpstreamOrigin,
}) {
  if (!WEB_PORTALS.includes(portal)) {
    throw new Error(`Invalid portal "${String(portal)}". Expected one of: ${WEB_PORTALS.join(", ")}`);
  }
  if (mode !== "production" && mode !== "preview") {
    throw new Error(`Invalid deploy mode: ${String(mode)}`);
  }
  if (typeof project !== "string" || !PROJECT_SLUG_RE.test(project)) {
    throw new Error(`Invalid ${portal} Pages project slug: ${String(project)}`);
  }
  if (typeof webProject !== "string" || !PROJECT_SLUG_RE.test(webProject)) {
    throw new Error(`Invalid web Pages project slug: ${String(webProject)}`);
  }
  if (project.toLowerCase() === webProject.toLowerCase()) {
    throw new Error(
      `${portal} Pages project "${project}" must not collide with web Pages project "${webProject}"`
    );
  }
  for (const sibling of siblingProjects) {
    if (!sibling) continue;
    if (project.toLowerCase() === String(sibling).toLowerCase()) {
      throw new Error(
        `${portal} Pages project "${project}" must not collide with sibling project "${sibling}"`
      );
    }
  }

  const normalizedSiteOrigin = validateHttpsOrigin(siteOrigin, `${portal.toUpperCase()}_SITE_ORIGIN`);
  const normalizedProdUpstream = validateHttpsOrigin(
    apiUpstreamOrigin,
    `${portal.toUpperCase()}_API_UPSTREAM_ORIGIN`
  );

  if (mode === "preview") {
    const normalizedPreviewUpstream = validateHttpsOrigin(
      previewApiUpstreamOrigin,
      `${portal.toUpperCase()}_PREVIEW_API_UPSTREAM_ORIGIN`
    );
    if (normalizedPreviewUpstream.toLowerCase() === normalizedProdUpstream.toLowerCase()) {
      throw new Error(
        `${portal.toUpperCase()}_PREVIEW_API_UPSTREAM_ORIGIN must differ from ${portal.toUpperCase()}_API_UPSTREAM_ORIGIN`
      );
    }
    return {
      portal,
      mode,
      project,
      webProject,
      siteOrigin: normalizedSiteOrigin,
      apiUpstreamOrigin: normalizedProdUpstream,
      previewApiUpstreamOrigin: normalizedPreviewUpstream,
    };
  }

  return {
    portal,
    mode,
    project,
    webProject,
    siteOrigin: normalizedSiteOrigin,
    apiUpstreamOrigin: normalizedProdUpstream,
    previewApiUpstreamOrigin: null,
  };
}

function main() {
  const result = validatePortalDeployConfig({
    portal: process.env.PORTAL_NAME,
    mode: process.env.DEPLOY_MODE,
    project: process.env.CF_PROJECT,
    webProject: process.env.CF_WEB_PAGES_PROJECT || "planetlogi",
    siblingProjects: (process.env.CF_SIBLING_PROJECTS || "").split(",").filter(Boolean),
    siteOrigin: process.env.PORTAL_SITE_ORIGIN,
    apiUpstreamOrigin: process.env.PORTAL_API_UPSTREAM_ORIGIN,
    previewApiUpstreamOrigin: process.env.PORTAL_PREVIEW_API_UPSTREAM_ORIGIN,
  });
  const names = ["PUBLIC", "ADMIN", "STUDENT", "PARENT", "TEACHER"];
  validatePortalUrls({
    siteOrigin: result.siteOrigin,
    urls: Object.fromEntries(names.map((name) => [name, process.env[`VITE_${name}_URL`]])),
    siteOrigins: Object.fromEntries([...names, "COMBINED"].map((name) => [name, process.env[`LINK_${name}_SITE_ORIGIN`]])),
  });
  console.log(JSON.stringify(result, null, 2));
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  main();
}
