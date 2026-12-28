// Validate the public timeline, or explicitly add one curated major release.
import assert from "node:assert/strict";
import { access, readFile, writeFile } from "node:fs/promises";

const file = new URL("../apps/web/src/routes/$locale/whats-new/entries.json", import.meta.url);
const entries = JSON.parse(await readFile(file, "utf8"));
const [command, draft] = process.argv.slice(2);
if (command === "release" && draft) {
  const entry = JSON.parse(await readFile(draft, "utf8"));
  assert.equal(entry.kind, "release");
  entries.unshift(entry);
} else {
  assert.equal(command, "check", "Use check or release <draft.json>");
}

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ids = new Set();
function date(value) {
  assert.match(value, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(value).toISOString().slice(0, 10), value);
}
let previous;
for (const entry of entries) {
  assert.match(entry.id, slug);
  assert(!ids.has(entry.id), "Duplicate entry " + entry.id);
  ids.add(entry.id);
  date(entry.date);
  assert(!previous || entry.date <= previous, "Newest entries go first");
  previous = entry.date;
  assert(["update", "release"].includes(entry.kind));
  assert.equal(entry.start, undefined);
  assert(Array.isArray(entry.items) && entry.items.length);
  for (const item of entry.items) {
    assert(["content", "feature", "improvement", "fix"].includes(item.category));
    assert.match(item.route, /^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/);
    if (item.helpLink !== undefined) {
      assert.match(item.helpLink, /^help(?:#[A-Za-z0-9_-]+)?$/, entry.id + " invalid helpLink");
    }
    for (const locale of ["en", "id"]) {
      assert(item.title[locale]?.trim() && item.summary[locale]?.trim(), entry.id + " missing " + locale);
      for (const picture of [item.media, item.media?.before].filter(Boolean)) {
        assert.match(picture.src, slug);
        assert(picture.alt[locale]?.trim(), entry.id + " missing alt text " + locale);
        await access(new URL(`../apps/web/public/changelog/${entry.id}/${locale}-${picture.src}.webp`, import.meta.url));
      }
    }
  }
}
if (command === "release") {
  await writeFile(file, JSON.stringify(entries, null, 2) + "\n");
}
console.log("Validated PlanetLogi changelog entries:", entries.length);
