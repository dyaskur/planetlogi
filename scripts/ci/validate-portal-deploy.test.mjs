import assert from "node:assert/strict";
import test from "node:test";
import { validatePortalDeployConfig, validatePortalUrls } from "./validate-portal-deploy.mjs";

test("accepts valid production and isolated preview portal configs", () => {
  const prod = validatePortalDeployConfig({
    portal: "parent",
    mode: "production",
    project: "planetlogi-parent",
    siblingProjects: ["planetlogi-student", "planetlogi-teacher", "planetlogi-admin"],
    siteOrigin: "https://parent.planetlogi.example",
    apiUpstreamOrigin: "https://api.planetlogi.example",
  });
  assert.equal(prod.siteOrigin, "https://parent.planetlogi.example");
  assert.equal(prod.previewApiUpstreamOrigin, null);

  const preview = validatePortalDeployConfig({
    portal: "student",
    mode: "preview",
    project: "planetlogi-student",
    siblingProjects: ["planetlogi-parent", "planetlogi-admin"],
    siteOrigin: "https://pr-1.planetlogi-student.pages.dev",
    apiUpstreamOrigin: "https://api.planetlogi.example",
    previewApiUpstreamOrigin: "https://staging-api.planetlogi.example",
  });
  assert.equal(preview.previewApiUpstreamOrigin, "https://staging-api.planetlogi.example");
});

test("rejects project collisions, malformed origins, and shared prod preview APIs", () => {
  assert.throws(
    () =>
      validatePortalDeployConfig({
        portal: "parent",
        mode: "production",
        project: "planetlogi",
        siteOrigin: "https://parent.planetlogi.example",
        apiUpstreamOrigin: "https://api.planetlogi.example",
      }),
    /must not collide with web/
  );
  assert.throws(
    () =>
      validatePortalDeployConfig({
        portal: "parent",
        mode: "production",
        project: "planetlogi-student",
        siblingProjects: ["planetlogi-student"],
        siteOrigin: "https://parent.planetlogi.example",
        apiUpstreamOrigin: "https://api.planetlogi.example",
      }),
    /must not collide with sibling/
  );
  assert.throws(
    () =>
      validatePortalDeployConfig({
        portal: "teacher",
        mode: "preview",
        project: "planetlogi-teacher",
        siteOrigin: "https://pr-2.planetlogi-teacher.pages.dev",
        apiUpstreamOrigin: "https://api.planetlogi.example",
        previewApiUpstreamOrigin: "https://api.planetlogi.example.",
      }),
    /dot/
  );
  assert.throws(
    () =>
      validatePortalDeployConfig({
        portal: "parent",
        mode: "preview",
        project: "planetlogi-parent",
        siteOrigin: "https://pr-2.planetlogi-parent.pages.dev",
        apiUpstreamOrigin: "https://api.planetlogi.example",
        previewApiUpstreamOrigin: "https://API.PLANETLOGI.EXAMPLE:443",
      }),
    /must differ/
  );
  assert.throws(
    () =>
      validatePortalDeployConfig({
        portal: "public",
        mode: "production",
        project: "planetlogi-public",
        siteOrigin: " https://planetlogi.example",
        apiUpstreamOrigin: "https://api.planetlogi.example",
      }),
    /whitespace/
  );
  assert.throws(
    () =>
      validatePortalDeployConfig({
        portal: "public",
        mode: "production",
        project: "planetlogi-public",
        siteOrigin: "https://planetlogi.example",
      }),
    /PUBLIC_API_UPSTREAM_ORIGIN/
  );
  assert.throws(
    () =>
      validatePortalDeployConfig({
        portal: "public",
        mode: "preview",
        project: "planetlogi-public",
        siteOrigin: "https://pr-2.planetlogi-public.pages.dev",
        apiUpstreamOrigin: "https://api.planetlogi.example",
        previewApiUpstreamOrigin: "https://api.planetlogi.example",
      }),
    /must differ/
  );
});

test("rejects portal links that share an address or miss their portal", () => {
  const siteOrigin = "https://planetlogi.example";
  const STUDENT = "https://learn.planetlogi.example";
  const PARENT = "https://parent.planetlogi.example";
  const siteOrigins = { STUDENT, PARENT };
  assert.deepEqual(validatePortalUrls({ siteOrigin, urls: { STUDENT, PARENT, TEACHER: "" }, siteOrigins }), {
    STUDENT,
    PARENT,
    TEACHER: "",
  });
  assert.throws(() => validatePortalUrls({ siteOrigin, urls: { STUDENT, PARENT: STUDENT } }), /same address/);
  assert.throws(() => validatePortalUrls({ siteOrigin, urls: { STUDENT: siteOrigin } }), /same address/);
  assert.throws(() => validatePortalUrls({ siteOrigin, urls: { STUDENT: PARENT }, siteOrigins }), /must differ from PARENT/);
  // The student portal has no address yet, and the teacher link is switched off.
  assert.throws(
    () => validatePortalUrls({ siteOrigin, urls: { STUDENT, TEACHER: "" }, siteOrigins: { TEACHER: STUDENT } }),
    /must differ from TEACHER_SITE_ORIGIN/
  );
  // The public link may open either the combined site or the public portal; nothing else may.
  const web = { COMBINED: "https://combined.example", PUBLIC: "https://public.example" };
  for (const PUBLIC of Object.values(web)) {
    assert.deepEqual(validatePortalUrls({ siteOrigin, urls: { PUBLIC }, siteOrigins: web }), { PUBLIC });
    assert.throws(
      () => validatePortalUrls({ siteOrigin, urls: { STUDENT: PUBLIC }, siteOrigins: web }),
      /must differ from/
    );
  }
  assert.throws(() => validatePortalUrls({ siteOrigin, urls: { PUBLIC: PARENT }, siteOrigins: web }), /match PUBLIC_\S+ \S+ or COMBINED_/);
  // Rolling back one link leaves the others valid.
  assert.deepEqual(validatePortalUrls({ siteOrigin, urls: { STUDENT: "", PARENT }, siteOrigins }), { STUDENT: "", PARENT });
});
