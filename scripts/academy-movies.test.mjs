import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { discoverMovies, scaffold } from "./academy-movies.mjs";

function workspace(t) {
  const path = mkdtempSync(join(tmpdir(), "academy-movies-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return pathToFileURL(path + "/");
}

const helpers = { tryPrediction: (n) => () => n };

test("two independent scaffolds register together and cannot overwrite one another", async (t) => {
  const dir = workspace(t);
  assert.throws(() => scaffold("../unknown", dir), /Unknown Academy lesson/);
  scaffold("g2-a1k-l1", dir);
  scaffold("g2-a1k-l2", dir);
  assert.throws(() => scaffold("g2-a1k-l1", dir), { code: "EEXIST" });
  const movies = await discoverMovies({}, helpers, dir);
  assert.deepEqual(Object.keys(movies).sort(), ["g2-a1k-l1", "g2-a1k-l2"]);
  assert.equal(movies["g2-a1k-l1"].grade, 2);
  assert.equal(movies["g2-a1k-l2"].drag(), 1);
  await assert.rejects(discoverMovies({ "g2-a1k-l1": {} }, helpers, dir), /duplicate preview/);
});

test("invalid preview exports and interactions identify the lesson", async (t) => {
  for (const [source, error] of [
    ["export const invalid = true;", /g2-a1k-l1: preview.mjs must default-export a function/],
    ["export default () => null;", /g2-a1k-l1: invalid preview interaction/],
  ]) {
    const dir = workspace(t);
    scaffold("g2-a1k-l1", dir);
    writeFileSync(new URL("g2-a1k-l1/preview.mjs", dir), source);
    await assert.rejects(discoverMovies({}, helpers, dir), error);
  }
});

test("missing entries, previews and mismatched copy fail before capture", async (t) => {
  const dir = workspace(t);
  scaffold("g2-a1k-l1", dir);
  const file = (name) => new URL("g2-a1k-l1/" + name, dir);
  const check = () => discoverMovies({}, helpers, dir);
  const original = readFileSync(file("id.json"));
  for (const copy of [{ hello: "Halo" }, { hello: "Halo {{name}}", count: "Hitung", done: "Selesai" }]) {
    writeFileSync(file("id.json"), JSON.stringify(copy));
    await assert.rejects(check(), /EN\/ID/);
  }
  writeFileSync(file("id.json"), original);
  unlinkSync(file("preview.mjs"));
  await assert.rejects(check(), /missing preview/);
  unlinkSync(file("index.ts"));
  await assert.rejects(check(), /missing index/);
});
