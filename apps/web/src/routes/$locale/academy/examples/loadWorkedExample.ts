import type { Locale } from "@planetlogi/i18n";
import type { WorkedExampleDTO, WorkedExampleGradeBundle } from "./types";

const bundleCache = new Map<string, Promise<WorkedExampleGradeBundle>>();

const BUNDLE_LOADERS: Record<Locale, Record<number, () => Promise<{ default: WorkedExampleGradeBundle }>>> = {
  en: {
    1: () => import("./data/en/g1.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    2: () => import("./data/en/g2.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    3: () => import("./data/en/g3.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    4: () => import("./data/en/g4.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    5: () => import("./data/en/g5.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    6: () => import("./data/en/g6.json") as Promise<{ default: WorkedExampleGradeBundle }>,
  },
  id: {
    1: () => import("./data/id/g1.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    2: () => import("./data/id/g2.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    3: () => import("./data/id/g3.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    4: () => import("./data/id/g4.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    5: () => import("./data/id/g5.json") as Promise<{ default: WorkedExampleGradeBundle }>,
    6: () => import("./data/id/g6.json") as Promise<{ default: WorkedExampleGradeBundle }>,
  },
};

export function inferLessonGrade(lessonCode: string, fallbackGrade?: number): number | null {
  const match = /^g([1-6])-/.exec(lessonCode);
  if (match) return Number(match[1]);
  if (fallbackGrade && Number.isInteger(fallbackGrade) && fallbackGrade >= 1 && fallbackGrade <= 6) {
    return fallbackGrade;
  }
  return null;
}

export async function loadWorkedExample(
  lessonCode: string,
  locale: Locale,
  gradeHint?: number
): Promise<WorkedExampleDTO | null> {
  const grade = inferLessonGrade(lessonCode, gradeHint);
  if (!grade) return null;

  const loader = BUNDLE_LOADERS[locale]?.[grade];
  if (!loader) return null;

  const cacheKey = `${locale}:g${grade}`;
  let pending = bundleCache.get(cacheKey);
  if (!pending) {
    pending = loader()
      .then((mod) => mod.default)
      .catch((err) => {
        // Evict failed chunks so a retry triggers a fresh dynamic import.
        bundleCache.delete(cacheKey);
        throw err;
      });
    bundleCache.set(cacheKey, pending);
  }

  const bundle = await pending;
  return bundle.examples[lessonCode] ?? null;
}

export function clearWorkedExampleCache(): void {
  bundleCache.clear();
}
