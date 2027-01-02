import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = new URL("../apps/web/src/routes/$locale/academy/movie/lessons/", import.meta.url);
const catalog = JSON.parse(readFileSync(new URL("../content/academy/g1-g6-lessons.json", import.meta.url), "utf8"));
const lessons = new Map(catalog.topics.flatMap(({ grade, lessons }) =>
  lessons.map(({ code, translations }) => [code, { grade, title: translations.id }])));

function metadata(code) {
  if (!lessons.has(code)) throw new Error(`Unknown Academy lesson: ${code}`);
  return lessons.get(code);
}

function signature(value) {
  if (typeof value === "string" && value.trim()) {
    return [...value.matchAll(/{{\s*([^}]+?)\s*}}/g)].map((match) => match[1]).sort();
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length) {
    throw new Error("Expected a non-empty translation or group");
  }
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, signature(value[key])]));
}

export async function discoverMovies(existing, helpers, directory = root) {
  const movies = {};
  for (const folder of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!folder.isDirectory() || folder.name.startsWith(".")) continue;
    const code = folder.name;
    const info = metadata(code);
    const dir = new URL(code + "/", directory);
    const files = readdirSync(dir, { withFileTypes: true }).filter((file) => file.isFile()).map((file) => file.name);
    if (!files.includes("index.ts")) throw new Error(`${code}: missing index.ts`);
    if (existing[code]) {
      if (files.includes("preview.mjs")) throw new Error(`${code}: duplicate preview`);
      movies[code] = existing[code];
      continue;
    }
    for (const file of ["Movie.tsx", "Movie.test.tsx", "en.json", "id.json", "preview.mjs"]) {
      if (!files.includes(file)) throw new Error(`${code}: missing ${file}`);
    }
    const copy = (locale) => JSON.parse(readFileSync(new URL(locale + ".json", dir), "utf8"));
    if (JSON.stringify(signature(copy("en"))) !== JSON.stringify(signature(copy("id")))) {
      throw new Error(`${code}: EN/ID keys or interpolation variables differ`);
    }
    const { default: preview } = await import(new URL("preview.mjs", dir));
    if (typeof preview !== "function") throw new Error(`${code}: preview.mjs must default-export a function`);
    const { drag, then } = preview(helpers) ?? {};
    if (typeof drag !== "function" || (then !== undefined && typeof then !== "function")) {
      throw new Error(`${code}: invalid preview interaction`);
    }
    movies[code] = { ...info, drag, then };
  }
  for (const code of Object.keys(existing)) {
    if (!movies[code]) throw new Error(`${code}: missing movie folder`);
  }
  return movies;
}

export function scaffold(code, directory = root) {
  metadata(code);
  const dir = new URL(code + "/", directory);
  mkdirSync(dir); // Exclusive creation also protects concurrent authors of the same lesson.
  const write = (name, source) => writeFileSync(new URL(name, dir), source, { flag: "wx" });
  write("index.ts", 'export { default } from "./Movie";\n');
  write("en.json", JSON.stringify({ hello: "Hi, I'm Ali!", count: "How many stars do you see?", done: "Two stars!" }, null, 2) + "\n");
  write("id.json", JSON.stringify({ hello: "Assalamualaikum, aku Ali!", count: "Ada berapa bintang?", done: "Dua bintang!" }, null, 2) + "\n");
  write("art.tsx", `export function Stars() {
  return <g fill="gold">{[150, 250].map((x) => (
    <path key={x} transform={"translate(" + x + " 100)"} d="M0 -30 L9 -9 30 -9 13 5 19 27 0 14 -19 27 -13 5 -30 -9 -9 -9Z" />
  ))}</g>;
}
`);
  write("Movie.tsx", `import { createPortal } from "react-dom";
import { useState } from "react";
import { NumberButtons } from "../../answerButtons";
import type { LessonMovie, MovieSceneProps } from "../../MoviePlayer";
import { Stars } from "./art";
import en from "./en.json";
import id from "./id.json";

function Scene({ controls, turn, solve }: MovieSceneProps) {
  const [wrong, setWrong] = useState<number[]>([]);
  return <>
    <svg viewBox="0 0 400 200"><Stars /></svg>
    {controls && turn && createPortal(
      <NumberButtons options={[1, 2, 3]} wrong={wrong}
        onAnswer={(n) => n === 2 ? solve() : setWrong([...wrong, n])} />, controls)}
  </>;
}

export default {
  Scene,
  poster: { cue: "hello", at: 0 },
  cues: [
    { id: "hello", say: { en: en.hello, id: id.hello } },
    { id: "count", say: { en: en.count, id: id.count }, turn: true },
    { id: "done", say: { en: en.done, id: id.done } },
  ],
} satisfies LessonMovie;
`);
  write("preview.mjs", "export default ({ tryPrediction }) => ({ drag: tryPrediction(1) });\n");
  write("Movie.test.tsx", `// @vitest-environment jsdom
import { expect, it } from "vitest";
import { startMovie } from "../../movieTestKit";
import en from "./en.json";
import id from "./id.json";

it.each(["en", "id"] as const)("plays the first challenge in %s", async (locale) => {
  const movie = await startMovie("${code}", locale);
  try {
    await movie.run(10);
    expect(movie.subtitle()).toContain(({ en, id })[locale].count);
    await movie.press("1");
    expect(movie.find("1")?.getAttribute("aria-disabled")).toBe("true");
    await movie.press("2");
  } finally {
    await movie.stop();
  }
});
`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  scaffold(process.argv[2]);
  console.log("Replace the counting example with the lesson, then run pnpm movie:check.");
}
