import type { Locale } from "@planetlogi/i18n";
import type { MovieLesson } from "./lessonMovies";

export type MovieRecordingManifest = {
  version: 1;
  lesson: string;
  locale: Locale;
  /** SHA-256 fingerprint of voice, model and format (never raw credentials or voice IDs). */
  configHash: string;
  /** Public CDN/R2 base URL (e.g. https://audio.example.com) or empty string for same-origin paths. */
  baseUrl: string;
  /** Exact screen/narration line -> clip path/key (content-hashed). */
  clips: Record<string, string>;
};

// Lazy per-(lesson, locale) glob so the first download never pulls in all narration texts.
const manifestLoaders = import.meta.glob<{ default: MovieRecordingManifest }>(
  "./lessons/*/recordings.{en,id}.json"
);

const resolvedCache = new Map<string, Readonly<Record<string, string>>>();

export function resolveClipUrl(baseUrl: string, clipPath: string): string {
  if (/^https?:\/\//i.test(clipPath) || clipPath.startsWith("/")) {
    return clipPath;
  }
  const base = baseUrl.trim().replace(/\/+$/, "");
  const rel = clipPath.replace(/^\/+/, "");
  return base ? `${base}/${rel}` : `/${rel}`;
}

export function resolveManifestRecordings(
  manifest: MovieRecordingManifest
): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [line, clipPath] of Object.entries(manifest.clips)) {
    out[line] = resolveClipUrl(manifest.baseUrl, clipPath);
  }
  return out;
}

export async function loadLessonRecordings(
  lessonCode: MovieLesson,
  locale: Locale
): Promise<Readonly<Record<string, string>> | null> {
  const cacheKey = `${lessonCode}:${locale}`;
  const cached = resolvedCache.get(cacheKey);
  if (cached) return cached;

  const loader = manifestLoaders[`./lessons/${lessonCode}/recordings.${locale}.json`];
  if (!loader) return null;

  const mod = await loader();
  const manifest = mod?.default;
  if (!manifest || typeof manifest !== "object" || !manifest.clips) return null;

  const resolved = resolveManifestRecordings(manifest);
  resolvedCache.set(cacheKey, resolved);
  return resolved;
}
