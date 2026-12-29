import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  validateAdminDeployConfig,
  validateAdminDistAndFunctions,
  validateHttpsOrigin,
} from "./validate-admin-deploy.mjs";

test("validates exact HTTPS origins and rejects insecure or malformed values", () => {
  assert.equal(validateHttpsOrigin("https://admin.planetlogi.yaskur.net", "ADMIN_SITE_ORIGIN"), "https://admin.planetlogi.yaskur.net");
  assert.equal(validateHttpsOrigin("https://api.yaskur.net/", "ADMIN_API_UPSTREAM_ORIGIN"), "https://api.yaskur.net");
  assert.throws(() => validateHttpsOrigin("", "ADMIN_SITE_ORIGIN"));
  assert.throws(() => validateHttpsOrigin("http://admin.planetlogi.yaskur.net", "ADMIN_SITE_ORIGIN"));
  assert.throws(() => validateHttpsOrigin("https://api.yaskur.net/v1", "ADMIN_API_UPSTREAM_ORIGIN"));
  assert.throws(() => validateHttpsOrigin("https://api.yaskur.net?a=1", "ADMIN_API_UPSTREAM_ORIGIN"));
  assert.throws(() => validateHttpsOrigin("https://user:pass@api.yaskur.net", "ADMIN_API_UPSTREAM_ORIGIN"));
  for (const bad of [
    "https:prod.example.test",
    "https://prod.example.test/dir/..",
    "https://api.example.test.",
    "https://api.example.test.:443",
    "https://api.example.test//",
    "https://api.example.test:",
    "https://api%2eexample.test",
    " https://api.example.test",
    "https://api.example.test\r\n",
    "\thttps://api.example.test",
    "https://192.0.2.1.:443",
    "https://192.0.2.1.",
    "https://api..example.test",
    "https://.api.example.test",
    "https://api.example.test:0443",
    "https://api.example.test:0",
  ]) {
    assert.throws(() => validateHttpsOrigin(bad, "ADMIN_API_UPSTREAM_ORIGIN"), bad);
    assert.throws(
      () =>
        validateAdminDeployConfig({
          mode: "production",
          project: "planetlogi-admin",
          siteOrigin: "https://admin.planetlogi.yaskur.net",
          apiUpstreamOrigin: bad,
        }),
      `production ${bad}`
    );
    assert.throws(
      () =>
        validateAdminDeployConfig({
          mode: "preview",
          project: "planetlogi-admin",
          siteOrigin: "https://pr-1.planetlogi-admin.pages.dev",
          apiUpstreamOrigin: "https://api.example.test",
          previewApiUpstreamOrigin: bad,
        }),
      `preview ${bad}`
    );
    assert.throws(
      () =>
        validateAdminDeployConfig({
          mode: "preview",
          project: "planetlogi-admin",
          siteOrigin: "https://pr-1.planetlogi-admin.pages.dev",
          apiUpstreamOrigin: bad,
          previewApiUpstreamOrigin: "https://api-staging.example.test",
        }),
      `preview prod ${bad}`
    );
  }
});

test("enforces explicit production config and preview upstream isolation", () => {
  const prod = validateAdminDeployConfig({
    mode: "production",
    project: "planetlogi-admin",
    siteOrigin: "https://admin.planetlogi.yaskur.net",
    apiUpstreamOrigin: "https://api.yaskur.net",
  });
  assert.equal(prod.siteOrigin, "https://admin.planetlogi.yaskur.net");
  assert.equal(prod.apiUpstreamOrigin, "https://api.yaskur.net");

  assert.throws(() =>
    validateAdminDeployConfig({
      mode: "production",
      project: "planetlogi-admin",
      siteOrigin: "",
      apiUpstreamOrigin: "https://api.yaskur.net",
    })
  );
  assert.throws(() =>
    validateAdminDeployConfig({
      mode: "preview",
      project: "planetlogi-admin",
      siteOrigin: "https://pr-1.planetlogi-admin.pages.dev",
      apiUpstreamOrigin: "https://api.yaskur.net",
      previewApiUpstreamOrigin: "https://api.yaskur.net",
    })
  );
  assert.throws(() =>
    validateAdminDeployConfig({
      mode: "preview",
      project: "planetlogi-admin",
      siteOrigin: "https://pr-1.planetlogi-admin.pages.dev",
      apiUpstreamOrigin: "https://api.yaskur.net",
      previewApiUpstreamOrigin: "",
    })
  );

  assert.throws(() =>
    validateAdminDeployConfig({
      mode: "preview",
      project: "planetlogi-admin",
      siteOrigin: "https://pr-1.planetlogi-admin.pages.dev",
      apiUpstreamOrigin: "",
      previewApiUpstreamOrigin: "https://api-staging.yaskur.net",
    })
  );
  assert.throws(() =>
    validateAdminDeployConfig({
      mode: "preview",
      project: "planetlogi-admin",
      siteOrigin: "https://pr-1.planetlogi-admin.pages.dev",
      apiUpstreamOrigin: "http://api.yaskur.net",
      previewApiUpstreamOrigin: "https://api-staging.yaskur.net",
    })
  );
  assert.throws(() =>
    validateAdminDeployConfig({
      mode: "production",
      project: "planetlogi",
      webProject: "planetlogi",
      siteOrigin: "https://admin.planetlogi.yaskur.net",
      apiUpstreamOrigin: "https://api.yaskur.net",
    })
  );

  const preview = validateAdminDeployConfig({
    mode: "preview",
    project: "planetlogi-admin",
    siteOrigin: "https://pr-1.planetlogi-admin.pages.dev",
    apiUpstreamOrigin: "https://api.yaskur.net",
    previewApiUpstreamOrigin: "https://api-staging.yaskur.net",
  });
  assert.equal(preview.previewApiUpstreamOrigin, "https://api-staging.yaskur.net");
});

test("validates admin dist headers, routes, icons, function presence, and absence of PWA files", () => {
  const root = mkdtempSync(join(tmpdir(), "pl-admin-dist-"));
  try {
    const dist = join(root, "apps/admin/dist");
    const icons = join(dist, "icons");
    const fnDir = join(root, "apps/admin/functions/api");
    mkdirSync(icons, { recursive: true });
    mkdirSync(fnDir, { recursive: true });

    writeFileSync(join(dist, "index.html"), "<!doctype html>");
    writeFileSync(join(dist, "_headers"), "/*\n  X-Robots-Tag: noindex, nofollow\n");
    writeFileSync(join(dist, "_routes.json"), JSON.stringify({ version: 1, include: ["/api/*"], exclude: [] }));
    writeFileSync(join(icons, "planetlogi-icon.svg"), "<svg/>");
    writeFileSync(join(icons, "apple-touch-icon.png"), "png");
    writeFileSync(join(fnDir, "[[path]].ts"), "export function onRequest() {}");

    assert.equal(validateAdminDistAndFunctions(root), true);

    writeFileSync(join(dist, "sw.js"), "// forbidden");
    assert.throws(() => validateAdminDistAndFunctions(root), /sw\.js/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
