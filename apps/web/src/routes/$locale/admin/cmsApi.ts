import { ApiError } from "@planetlogi/api-client";
import { apiClient } from "../../../store/authStore";

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  (typeof window !== "undefined" ? "" : "http://localhost:8080");

export interface ValidationCheckDTO {
  code: string;
  severity: "ERROR" | "WARNING";
  passed: boolean;
  message: string;
}

export interface ValidationReportDTO {
  scopeDisclaimer: string;
  structuralValid: boolean;
  contentHash: string;
  checks: ValidationCheckDTO[];
  errorCount: number;
  warningCount: number;
  evaluatedAt: string;
}

export interface EditorialReviewChecklistDTO {
  mathCorrectnessVerified: boolean;
  bilingualAccuracyVerified: boolean;
  gradeAppropriatenessVerified: boolean;
  solutionPedagogyVerified: boolean;
}

export interface EditorialReviewDTO {
  decision: "PENDING" | "APPROVED" | "CHANGES_REQUESTED";
  checklist: EditorialReviewChecklistDTO;
  submittedBy?: string;
  submittedAt?: string;
  submittedContentHash?: string;
  reviewerId?: string;
  reviewerRole?: string;
  reviewedAt?: string;
  reviewedContentHash?: string;
  notes?: string;
  selfApproved?: boolean;
  selfApprovalReason?: string;
  invalidatedByEdit?: boolean;
}

export interface EditorialReviewInputDTO {
  decision: "APPROVED" | "CHANGES_REQUESTED";
  checklist: EditorialReviewChecklistDTO;
  notes?: string;
  selfApprovalReason?: string;
}

export interface AdminCMSQuestion {
  id?: string;
  code: string;
  grade: number;
  skillCode: string;
  difficulty: number;
  status?: "DRAFT" | "REVIEW" | "PUBLISHED";
  stemEn: string;
  stemId: string;
  hintEn: string;
  hintId: string;
  correctAnswer: string;
  solutionStepEn: string;
  solutionStepId: string;
  authorId?: string;
  authorRole?: string;
  contentHash?: string;
  review?: EditorialReviewDTO;
  validation?: ValidationReportDTO;
  publishedBy?: string;
  publishedAt?: string;
  updatedAt?: string;
}

export interface AdminFeedbackTicket {
  id: string;
  questionCode: string;
  locale: string;
  message: string;
  status: "OPEN" | "IN_REVIEW" | "RESOLVED";
  resolutionNote?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminAuditLogEntry {
  id: string;
  actorId: string;
  actorRole?: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  details?: Record<string, unknown>;
  recordedAt?: string;
}

export interface AdminCmsOverviewDTO {
  questions: AdminCMSQuestion[];
  templates: Array<{ code: string; grade: number; skillCode: string }>;
  feedback: AdminFeedbackTicket[];
  auditLogs: AdminAuditLogEntry[];
}

export interface TTSMetricsDTO {
  totalRequests: number;
  cacheHits: number;
  hitRatePct: number;
  cachedObjects: number;
  maxCachedObjects?: number;
  cacheScope?: string;
  durableStorage?: boolean;
  status?: string;
  providerConfigured?: boolean;
  cdnUploadConfigured?: boolean;
  audioAvailable?: boolean;
  fallbackMode?: string;
  notice?: string;
}

export interface TTSSynthesizeDTO {
  hash: string;
  locale: string;
  voiceId: string;
  verbalized: string;
  audioUrl: string;
  audioAvailable?: boolean;
  status?: string;
  providerConfigured?: boolean;
  cdnUploadConfigured?: boolean;
  storageScope?: string;
  fallbackReason?: string;
  cacheHit: boolean;
  cacheControl: string;
  fallbackMode: string;
}

async function cmsRequest<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const cleanBase = API_BASE.replace(/\/$/, "");
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(`${cleanBase}${path}`, {
    ...init,
    credentials: "include",
    headers,
  });
  if (res.status === 401 && !retried) {
    try {
      await apiClient.refresh();
      return cmsRequest<T>(path, init, true);
    } catch {
      // fall through to ApiError
    }
  }
  if (!res.ok) {
    let detail: string | undefined;
    try {
      const body = (await res.json()) as { detail?: string; title?: string };
      detail = body.detail ?? body.title;
    } catch {
      // ignore non-json error bodies
    }
    throw new ApiError(res.status, detail ?? `HTTP ${res.status}`, detail);
  }
  return (await res.json()) as T;
}

export const cmsApi = {
  getOverview() {
    return cmsRequest<AdminCmsOverviewDTO>("/api/v1/admin/cms/overview");
  },
  saveQuestion(q: AdminCMSQuestion) {
    const {
      id,
      code,
      grade,
      skillCode,
      difficulty,
      stemEn,
      stemId,
      hintEn,
      hintId,
      correctAnswer,
      solutionStepEn,
      solutionStepId,
    } = q;
    return cmsRequest<AdminCMSQuestion>("/api/v1/admin/cms/questions", {
      method: "POST",
      body: JSON.stringify({
        ...(id ? { id } : {}),
        code,
        grade,
        skillCode,
        difficulty,
        stemEn,
        stemId,
        hintEn,
        hintId,
        correctAnswer,
        solutionStepEn,
        solutionStepId,
      }),
    });
  },
  submitForReview(id: string) {
    return cmsRequest<AdminCMSQuestion>(
      `/api/v1/admin/cms/questions/${encodeURIComponent(id)}/submit-review`,
      { method: "POST" }
    );
  },
  reviewQuestion(id: string, input: EditorialReviewInputDTO) {
    return cmsRequest<AdminCMSQuestion>(
      `/api/v1/admin/cms/questions/${encodeURIComponent(id)}/review`,
      { method: "POST", body: JSON.stringify(input) }
    );
  },
  publishQuestion(id: string) {
    return cmsRequest<AdminCMSQuestion>(
      `/api/v1/admin/cms/questions/${encodeURIComponent(id)}/publish`,
      { method: "POST" }
    );
  },
  previewGenerator(templateCode: string, seed: number) {
    return cmsRequest<{ en: { stem: string }; id: { stem: string } }>(
      `/api/v1/admin/cms/generator/preview?templateCode=${encodeURIComponent(templateCode)}&seed=${seed}`
    );
  },
  createFeedback(input: { questionCode: string; locale: "en" | "id"; message: string }) {
    return cmsRequest<AdminFeedbackTicket>("/api/v1/admin/cms/feedback", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  triageFeedback(id: string, status: "OPEN" | "IN_REVIEW" | "RESOLVED", resolutionNote?: string) {
    return cmsRequest<AdminFeedbackTicket>(`/api/v1/admin/cms/feedback/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({
        status,
        ...(resolutionNote && resolutionNote.trim() ? { resolutionNote: resolutionNote.trim() } : {}),
      }),
    });
  },
  getTtsMetrics() {
    return cmsRequest<TTSMetricsDTO>("/api/v1/tts/metrics");
  },
  synthesizeTts(text: string, locale: "en" | "id") {
    return cmsRequest<TTSSynthesizeDTO>("/api/v1/tts/synthesize", {
      method: "POST",
      body: JSON.stringify({ text, locale }),
    });
  },
};
