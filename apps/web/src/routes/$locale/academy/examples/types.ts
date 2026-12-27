import type { DiagramSpec } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";

export type WorkedExampleSource = "mathengine" | "supplemental";

export interface WorkedExampleOption {
  key: string;
  label: string;
}

export interface WorkedExampleStep {
  text: string;
  diagram?: DiagramSpec;
}

export interface WorkedExampleDTO {
  lessonCode: string;
  grade: number;
  skillCode: string;
  title: string;
  conceptTitle: string;
  source: WorkedExampleSource;
  reviewStatus?: string;
  seed?: number;
  stem: string;
  conceptSummary: string;
  hints?: string[];
  diagram?: DiagramSpec;
  options?: WorkedExampleOption[];
  steps: WorkedExampleStep[];
  answer: string;
  recap?: string;
}

export interface WorkedExampleGradeBundle {
  version: string;
  locale: Locale;
  grade: number;
  examples: Record<string, WorkedExampleDTO>;
}

export interface WorkedExampleManifestEntry {
  lessonCode: string;
  topicCode: string;
  grade: number;
  skillCode: string;
  templateCode: string;
  source: WorkedExampleSource;
  reviewStatus?: string;
  seed?: number;
  hasDiagramEn: boolean;
  hasDiagramId: boolean;
  stepCountEn: number;
  stepCountId: number;
  hasHintsEn: boolean;
  hasHintsId: boolean;
}

export interface WorkedExampleManifest {
  version: string;
  total: number;
  byGrade: Record<string, number>;
  bySource: Record<string, number>;
  pendingSupplementalCount: number;
  pendingSupplementalLessons: string[];
  lessons: WorkedExampleManifestEntry[];
}
