import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  validateAdminDeployConfig,
  validateAdminDistAndFunctions,
  validateHttpsOrigin,
  validateWebAdminRedirectConfig,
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
  assert.doesNotThrow(() =>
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

test("validates and canonicalizes web/admin redirect origins to prevent equivalent self-origin loops", () => {
  assert.deepEqual(
    validateWebAdminRedirectConfig({
      mode: "production",
      siteOrigin: "https://web.example:443/",
      adminUrl: "https://ADMIN.EXAMPLE:443/",
    }),
    {
      mode: "production",
      siteOrigin: "https://web.example",
      adminUrl: "https://admin.example",
    }
  );

  // Equivalent noncanonical origins must be rejected as self-origin loops.
  assert.throws(
    () =>
      validateWebAdminRedirectConfig({
        mode: "production",
        siteOrigin: "https://web.example:443",
        adminUrl: "https://web.example",
      }),
    /differ from SITE_ORIGIN/
  );
  assert.throws(
    () =>
      validateWebAdminRedirectConfig({
        mode: "preview",
        siteOrigin: "https://WEB.EXAMPLE/",
        adminUrl: "https://web.example:443/",
      }),
    /differ from SITE_ORIGIN/
  );

  // Malformed SITE_ORIGIN must fail in both modes.
  for (const bad of [
    "",
    "http://web.example",
    "https://web.example.",
    "https://web.example/en",
    " https://web.example",
  ]) {
    assert.throws(
      () =>
        validateWebAdminRedirectConfig({
          mode: "production",
          siteOrigin: bad,
          adminUrl: "https://admin.example",
        }),
      `prod ${bad}`
    );
    assert.throws(
      () =>
        validateWebAdminRedirectConfig({
          mode: "preview",
          siteOrigin: bad,
          adminUrl: "",
        }),
      `preview ${bad}`
    );
  }

  // Missing adminUrl fails closed in production and returns empty string in preview.
  assert.throws(
    () =>
      validateWebAdminRedirectConfig({
        mode: "production",
        siteOrigin: "https://web.example",
        adminUrl: "",
      }),
    /Missing required VITE_ADMIN_URL/
  );
  assert.deepEqual(
    validateWebAdminRedirectConfig({
      mode: "preview",
      siteOrigin: "https://pr-1.planetlogi.pages.dev",
      adminUrl: "",
    }),
    {
      mode: "preview",
      siteOrigin: "https://pr-1.planetlogi.pages.dev",
      adminUrl: "",
    }
  );
});
