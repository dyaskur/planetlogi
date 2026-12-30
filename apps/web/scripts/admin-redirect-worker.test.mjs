import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { ADMIN_REDIRECT_ROUTES, buildAdminRedirectWorkerSource } from "./admin-redirect-worker.mjs";

const ADMIN_ORIGIN = "https://admin.planetlogi.yaskur.net";

test("exports strict route scope covering exact and nested EN/ID admin paths only", () => {
  assert.deepEqual(ADMIN_REDIRECT_ROUTES, {
    version: 1,
    include: ["/en/admin", "/en/admin/*", "/id/admin", "/id/admin/*"],
    exclude: [],
  });
});

test("rejects invalid origins when generating redirect worker source", () => {
  for (const bad of ["", "http://admin.example", "https://admin.example/en", "https://admin.example."]) {
    assert.throws(() => buildAdminRedirectWorkerSource(bad), bad);
  }
});

test("generated worker strips query params, emits empty fragment, enforces methods, and avoids loops", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pl-admin-worker-"));
  try {
    const workerFile = join(dir, "_worker.js");
    writeFileSync(workerFile, buildAdminRedirectWorkerSource(`${ADMIN_ORIGIN}:443/`), "utf8");
    const mod = await import(`${pathToFileURL(workerFile).href}?t=${Date.now()}`);
    const worker = mod.default;

    const assetCalls = [];
    const env = {
      ASSETS: {
        async fetch(req) {
          assetCalls.push(req.url);
          return new Response("asset-ok", { status: 200 });
        },
      },
    };

    for (const [path, locale] of [
      ["/en/admin?review=round1&token=secret", "en"],
      ["/en/admin/", "en"],
      ["/en/admin/schools/123?a=1", "en"],
      ["/id/admin?review=round1&token=secret", "id"],
      ["/id/admin/", "id"],
      ["/id/admin/schools/123?a=1", "id"],
    ]) {
      const res = await worker.fetch(new Request(`https://planetlogi.yaskur.net${path}`), env);
      assert.equal(res.status, 302, path);
      assert.equal(res.headers.get("location"), `${ADMIN_ORIGIN}/${locale}#`, path);
      assert.equal(res.headers.get("cache-control"), "no-store", path);
      assert.equal(res.headers.get("referrer-policy"), "no-referrer", path);
      assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow", path);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
      assert.equal(res.headers.get("x-frame-options"), "DENY", path);
      assert.equal(
        res.headers.get("strict-transport-security"),
        "max-age=31536000; includeSubDomains",
        path
      );
    }

    const headRes = await worker.fetch(
      new Request("https://planetlogi.yaskur.net/en/admin?x=1", { method: "HEAD" }),
      env
    );
    assert.equal(headRes.status, 302);
    assert.equal(headRes.headers.get("location"), `${ADMIN_ORIGIN}/en#`);

    for (const method of ["POST", "PUT", "DELETE"]) {
      const res = await worker.fetch(
        new Request("https://planetlogi.yaskur.net/en/admin?x=1", { method }),
        env
      );
      assert.equal(res.status, 405, method);
      assert.equal(res.headers.get("allow"), "GET, HEAD", method);
      assert.equal(res.headers.get("cache-control"), "no-store", method);
      assert.equal(res.headers.get("referrer-policy"), "no-referrer", method);
      assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow", method);
    }

    for (const passthrough of [
      "https://planetlogi.yaskur.net/en/administrator",
      "https://planetlogi.yaskur.net/en/landing",
      `${ADMIN_ORIGIN}/en/admin`,
    ]) {
      const res = await worker.fetch(new Request(passthrough), env);
      assert.equal(res.status, 200, passthrough);
      assert.equal(await res.text(), "asset-ok", passthrough);
    }
    assert.equal(assetCalls.length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
