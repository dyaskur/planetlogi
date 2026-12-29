import { useCallback, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileEdit,
  FlaskConical,
  History,
  MessageSquare,
  ShieldAlert,
  Volume2,
  XCircle,
} from "lucide-react";
import type { Locale } from "@planetlogi/i18n/config";
import { ApiError, type SupportTicketDTO } from "@planetlogi/api-client";
import { GalaxyButton } from "@planetlogi/ui/GalaxyButton";
import { GalaxyCard } from "@planetlogi/ui/GalaxyCard";
import {
  canManageSchools,
  currentSessionGeneration,
  isSessionCurrent,
  resolveApiUrl,
  useAccountScope,
  useAuthStore,
} from "../../auth/authStore";
import {
  cmsApi,
  type AdminCMSQuestion,
  type EditorialReviewChecklistDTO,
} from "./cmsApi";
import i18n from "../../i18n/init";
import { CMS_NAMESPACE, cmsErrorKey, ensureAdminCmsI18n } from "./cmsI18n";
import { AdminSchoolsOnboarding } from "../schools/AdminSchoolsOnboarding";
import {
  StaffCredentialModal,
  type CredentialModalData,
} from "../schools/StaffCredentialModal";

ensureAdminCmsI18n();

function createInitialDraft(): AdminCMSQuestion {
  const tEn = i18n.getFixedT("en", CMS_NAMESPACE);
  const tId = i18n.getFixedT("id", CMS_NAMESPACE);
  return {
    code: "",
    grade: 3,
    skillCode: "frac-add-like",
    difficulty: 2,
    stemEn: tEn("sampleDraft.stem"),
    stemId: tId("sampleDraft.stem"),
    hintEn: tEn("sampleDraft.hint"),
    hintId: tId("sampleDraft.hint"),
    correctAnswer: "3/5",
    solutionStepEn: tEn("sampleDraft.solutionStep"),
    solutionStepId: tId("sampleDraft.solutionStep"),
  };
}

const emptyChecklist: EditorialReviewChecklistDTO = {
  mathCorrectnessVerified: false,
  bilingualAccuracyVerified: false,
  gradeAppropriatenessVerified: false,
  solutionPedagogyVerified: false,
};

function draftContentMatches(a: AdminCMSQuestion, b: AdminCMSQuestion | null): boolean {
  if (!b) return false;
  return (
    a.code.trim() === b.code.trim() &&
    a.grade === b.grade &&
    a.skillCode.trim() === b.skillCode.trim() &&
    a.difficulty === b.difficulty &&
    a.stemEn.trim() === b.stemEn.trim() &&
    a.stemId.trim() === b.stemId.trim() &&
    a.hintEn.trim() === b.hintEn.trim() &&
    a.hintId.trim() === b.hintId.trim() &&
    a.correctAnswer.trim() === b.correctAnswer.trim() &&
    a.solutionStepEn.trim() === b.solutionStepEn.trim() &&
    a.solutionStepId.trim() === b.solutionStepId.trim()
  );
}

type CmsBanner = {
  kind: "ok" | "err";
  ns: "teacher-admin" | "admin-cms";
  key: string;
};

export function AdminCmsPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation("teacher-admin");
  const { t: tc } = useTranslation(CMS_NAMESPACE);
  function errorBanner(
    err: unknown,
    fallbackNs: "teacher-admin" | "admin-cms",
    fallbackKey: string
  ): CmsBanner {
    if (err instanceof ApiError) {
      const key = cmsErrorKey(err.status, err.detail);
      if (key) return { kind: "err", ns: "admin-cms", key };
    }
    return { kind: "err", ns: fallbackNs, key: fallbackKey };
  }
  function renderBanner(msg: CmsBanner): string {
    return msg.ns === "teacher-admin" ? t(msg.key) : tc(msg.key);
  }
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const scope = useAccountScope();
  const isAdmin = canManageSchools(user);

  const [provisionedCredQueue, setProvisionedCredQueue] = useState<CredentialModalData[]>([]);
  const [trackedCredState, setTrackedCredState] = useState({
    scope,
    sessionExpired,
    isAdmin,
  });
  if (
    trackedCredState.scope !== scope ||
    trackedCredState.sessionExpired !== sessionExpired ||
    trackedCredState.isAdmin !== isAdmin
  ) {
    setTrackedCredState({ scope, sessionExpired, isAdmin });
    if (trackedCredState.scope !== scope || sessionExpired || !isAdmin) {
      setProvisionedCredQueue([]);
    }
  }

  const enqueueProvisionedCredential = useCallback((data: CredentialModalData) => {
    const state = useAuthStore.getState();
    if (state.sessionExpired || !canManageSchools(state.user)) return;
    setProvisionedCredQueue((prev) => [...prev, data]);
  }, []);

  const handleCloseCredentialModal = useCallback(() => {
    setProvisionedCredQueue((prev) => prev.slice(1));
  }, []);

  const [tab, setTab] = useState<"editor" | "generator" | "tts" | "feedback" | "audit" | "schools">("editor");
  const [draft, setDraft] = useState<AdminCMSQuestion>(() => createInitialDraft());
  const [savedSnapshot, setSavedSnapshot] = useState<AdminCMSQuestion | null>(null);
  const [statusMsg, setStatusMsg] = useState<CmsBanner | null>(null);

  // Editorial review state
  const [checklist, setChecklist] = useState<EditorialReviewChecklistDTO>(emptyChecklist);
  const [reviewNotes, setReviewNotes] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  // Generator tester state
  const [tplCode, setTplCode] = useState("g1_add_within_20");
  // A string, because reported assignment seeds exceed exact JavaScript integers.
  const [seed, setSeed] = useState("42");

  // TTS preview state
  const [ttsSampleText, setTtsSampleText] = useState("3/4 + 1/4 = 1");
  const [ttsSampleLocale, setTtsSampleLocale] = useState<"en" | "id">(locale);

  // Feedback create / note / support queue state
  const [fbNotes, setFbNotes] = useState<Record<string, string>>({});
  const [fbReplies, setFbReplies] = useState<Record<string, string>>({});
  const [fbFilters, setFbFilters] = useState({
    status: "",
    category: "",
    locale: "",
    priority: "",
  });
  const [newFbCode, setNewFbCode] = useState("");
  const [newFbLocale, setNewFbLocale] = useState<"en" | "id">(locale);
  const [newFbMessage, setNewFbMessage] = useState("");
  const [fbMsg, setFbMsg] = useState<CmsBanner | null>(null);
  const [fbReplyMsg, setFbReplyMsg] = useState<CmsBanner | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["admin-cms-overview", scope, locale],
    queryFn: () => cmsApi.getOverview(),
  });

  const supportQuery = useQuery({
    queryKey: [
      "admin-support-tickets",
      scope,
      locale,
      fbFilters.status,
      fbFilters.category,
      fbFilters.locale,
      fbFilters.priority,
    ],
    queryFn: () => cmsApi.getSupportTickets(fbFilters),
    enabled: tab === "feedback",
  });

  const previewQuery = useQuery({
    queryKey: ["admin-cms-gen-preview", scope, tplCode, seed],
    queryFn: () => cmsApi.previewGenerator(tplCode, seed),
    enabled: tab === "generator",
  });

  const ttsMetricsQuery = useQuery({
    queryKey: ["admin-tts-metrics", scope],
    queryFn: () => cmsApi.getTtsMetrics(),
    enabled: tab === "tts",
  });

  const ttsSynthMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      gen: number;
      startScope: string;
      text: string;
      locale: "en" | "id";
    }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return null;
      const result = await cmsApi.synthesizeTts(vars.text, vars.locale);
      return isSessionCurrent(vars.gen, vars.startScope) ? result : null;
    },
    onSuccess: (result, vars) => {
      if (!result || !isSessionCurrent(vars.gen, vars.startScope)) return;
      void qc.invalidateQueries({ queryKey: ["admin-tts-metrics", vars.startScope] });
    },
  });

  const overview = overviewQuery.data;

  // Keep snapshot aligned with persisted record when opening or saving.
  const activePersisted =
    (draft.id && overview?.questions?.find((q) => q.id === draft.id)) || savedSnapshot;

  const isSavedAndClean = Boolean(draft.id && draft.contentHash && savedSnapshot && draftContentMatches(draft, savedSnapshot));
  const validation = draft.validation ?? activePersisted?.validation;
  const review = draft.review ?? activePersisted?.review;
  const currentStatus = (draft.status ?? activePersisted?.status ?? "DRAFT") as "DRAFT" | "REVIEW" | "PUBLISHED";
  const authorId = draft.authorId ?? activePersisted?.authorId ?? "";
  const isSameAuthor = Boolean(user && authorId && user.id === authorId);
  const allChecklistChecked =
    checklist.mathCorrectnessVerified &&
    checklist.bilingualAccuracyVerified &&
    checklist.gradeAppropriatenessVerified &&
    checklist.solutionPedagogyVerified;

  const canSubmitForReview =
    isSavedAndClean &&
    currentStatus === "DRAFT" &&
    Boolean(validation?.structuralValid);

  const canPublish =
    isSavedAndClean &&
    currentStatus === "REVIEW" &&
    Boolean(validation?.structuralValid) &&
    review?.decision === "APPROVED" &&
    Boolean(draft.contentHash && review.reviewedContentHash === draft.contentHash);

  const approveBlockedBySoD = isSameAuthor && (!isAdmin || Array.from(overrideReason.trim()).length < 12);

  function loadQuestionIntoEditor(q: AdminCMSQuestion) {
    setDraft(q);
    setSavedSnapshot(q);
    setChecklist(q.review?.checklist ?? emptyChecklist);
    setReviewNotes(q.review?.notes ?? "");
    setOverrideReason("");
    setStatusMsg(null);
  }

  const saveMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: { gen: number; startScope: string; draft: AdminCMSQuestion }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return null;
      const saved = await cmsApi.saveQuestion(vars.draft);
      return isSessionCurrent(vars.gen, vars.startScope) ? saved : null;
    },
    onMutate: (vars) => {
      if (isSessionCurrent(vars.gen, vars.startScope)) setStatusMsg(null);
    },
    onSuccess: (saved, vars) => {
      if (!saved || !isSessionCurrent(vars.gen, vars.startScope)) return;
      loadQuestionIntoEditor(saved);
      setStatusMsg({ kind: "ok", ns: "teacher-admin", key: "admin.saveSuccess" });
      void qc.invalidateQueries({ queryKey: ["admin-cms-overview", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return;
      setStatusMsg(errorBanner(err, "teacher-admin", "admin.saveError"));
    },
  });

  const submitReviewMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: { gen: number; startScope: string; id: string }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return null;
      const updated = await cmsApi.submitForReview(vars.id);
      return isSessionCurrent(vars.gen, vars.startScope) ? updated : null;
    },
    onMutate: (vars) => {
      if (isSessionCurrent(vars.gen, vars.startScope)) setStatusMsg(null);
    },
    onSuccess: (updated, vars) => {
      if (!updated || !isSessionCurrent(vars.gen, vars.startScope)) return;
      loadQuestionIntoEditor(updated);
      setStatusMsg({ kind: "ok", ns: "admin-cms", key: "submitReviewSuccess" });
      void qc.invalidateQueries({ queryKey: ["admin-cms-overview", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return;
      setStatusMsg(errorBanner(err, "admin-cms", "submitReviewError"));
    },
  });

  const reviewMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      gen: number;
      startScope: string;
      id: string;
      expectedContentHash: string;
      decision: "APPROVED" | "CHANGES_REQUESTED";
      checklist: EditorialReviewChecklistDTO;
      notes: string;
      selfApprovalReason?: string;
    }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return null;
      const updated = await cmsApi.reviewQuestion(vars.id, {
        expectedContentHash: vars.expectedContentHash,
        decision: vars.decision,
        checklist: vars.checklist,
        notes: vars.notes,
        ...(vars.selfApprovalReason ? { selfApprovalReason: vars.selfApprovalReason } : {}),
      });
      return isSessionCurrent(vars.gen, vars.startScope) ? updated : null;
    },
    onMutate: (vars) => {
      if (isSessionCurrent(vars.gen, vars.startScope)) setStatusMsg(null);
    },
    onSuccess: (updated, vars) => {
      if (!updated || !isSessionCurrent(vars.gen, vars.startScope)) return;
      loadQuestionIntoEditor(updated);
      setStatusMsg({
        kind: "ok",
        ns: "admin-cms",
        key:
          updated.review?.decision === "APPROVED"
            ? "reviewApproveSuccess"
            : "reviewChangesSuccess",
      });
      void qc.invalidateQueries({ queryKey: ["admin-cms-overview", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return;
      if (err instanceof ApiError && err.status === 409) {
        setChecklist(emptyChecklist);
        void qc.invalidateQueries({ queryKey: ["admin-cms-overview", vars.startScope] });
      }
      setStatusMsg(errorBanner(err, "admin-cms", "reviewError"));
    },
  });

  const publishMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: { gen: number; startScope: string; id: string }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return null;
      const pub = await cmsApi.publishQuestion(vars.id);
      return isSessionCurrent(vars.gen, vars.startScope) ? pub : null;
    },
    onMutate: (vars) => {
      if (isSessionCurrent(vars.gen, vars.startScope)) setStatusMsg(null);
    },
    onSuccess: (pub, vars) => {
      if (!pub || !isSessionCurrent(vars.gen, vars.startScope)) return;
      loadQuestionIntoEditor(pub);
      setStatusMsg({ kind: "ok", ns: "admin-cms", key: "publishReviewedSuccess" });
      void qc.invalidateQueries({ queryKey: ["admin-cms-overview", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return;
      setStatusMsg(errorBanner(err, "admin-cms", "publishReviewedError"));
    },
  });

  const createFbMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      gen: number;
      startScope: string;
      questionCode: string;
      locale: "en" | "id";
      message: string;
    }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return { stale: true as const };
      await cmsApi.createFeedback({
        questionCode: vars.questionCode,
        locale: vars.locale,
        message: vars.message,
      });
      return { stale: !isSessionCurrent(vars.gen, vars.startScope) };
    },
    onMutate: (vars) => {
      if (isSessionCurrent(vars.gen, vars.startScope)) setFbMsg(null);
    },
    onSuccess: (result, vars) => {
      if (result.stale || !isSessionCurrent(vars.gen, vars.startScope)) return;
      setNewFbCode("");
      setNewFbMessage("");
      setFbMsg({ kind: "ok", ns: "admin-cms", key: "feedbackCreateSuccess" });
      void qc.invalidateQueries({ queryKey: ["admin-cms-overview", vars.startScope] });
      void qc.invalidateQueries({ queryKey: ["admin-support-tickets", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return;
      setFbMsg(errorBanner(err, "admin-cms", "feedbackCreateError"));
    },
  });

  const triageMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      gen: number;
      startScope: string;
      id: string;
      status: "OPEN" | "IN_REVIEW" | "RESOLVED";
      note?: string;
    }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return { stale: true as const };
      await cmsApi.triageFeedback(vars.id, vars.status, vars.note);
      return { stale: !isSessionCurrent(vars.gen, vars.startScope) };
    },
    onSuccess: (result, vars) => {
      if (result.stale || !isSessionCurrent(vars.gen, vars.startScope)) return;
      void qc.invalidateQueries({ queryKey: ["admin-cms-overview", vars.startScope] });
      void qc.invalidateQueries({ queryKey: ["admin-support-tickets", vars.startScope] });
    },
  });

  const supportReplyMut = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (vars: {
      gen: number;
      startScope: string;
      id: string;
      visibility: "PUBLIC_REPLY" | "INTERNAL_NOTE";
      body: string;
    }) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return { stale: true as const };
      await cmsApi.replySupportTicket(vars.id, { visibility: vars.visibility, body: vars.body });
      return { stale: !isSessionCurrent(vars.gen, vars.startScope) };
    },
    onMutate: (vars) => {
      if (isSessionCurrent(vars.gen, vars.startScope)) setFbReplyMsg(null);
    },
    onSuccess: (result, vars) => {
      if (result.stale || !isSessionCurrent(vars.gen, vars.startScope)) return;
      setFbReplies((prev) =>
        (prev[vars.id] ?? "").trim() === vars.body
          ? { ...prev, [vars.id]: "" }
          : prev
      );
      setFbReplyMsg({ kind: "ok", ns: "admin-cms", key: "feedbackReplySent" });
      void qc.invalidateQueries({ queryKey: ["admin-cms-overview", vars.startScope] });
      void qc.invalidateQueries({ queryKey: ["admin-support-tickets", vars.startScope] });
    },
    onError: (err, vars) => {
      if (!isSessionCurrent(vars.gen, vars.startScope)) return;
      setFbReplyMsg(errorBanner(err, "admin-cms", "feedbackReplyError"));
    },
  });

  const supportTickets: SupportTicketDTO[] =
    supportQuery.data?.tickets ??
    (overview?.feedback ?? [])
      .filter((fb) => !fbFilters.status || fb.status === fbFilters.status)
      .filter((fb) => !fbFilters.category || (fb.category ?? "GENERAL") === fbFilters.category)
      .filter((fb) => !fbFilters.locale || fb.locale === fbFilters.locale)
      .filter((fb) => !fbFilters.priority || (fb.priority ?? "NORMAL") === fbFilters.priority)
      .map((fb) => ({ ...fb, messages: [] }));

  const editorBusy =
    saveMut.isPending || submitReviewMut.isPending || reviewMut.isPending || publishMut.isPending;

  const statusBadgeText =
    currentStatus === "PUBLISHED"
      ? tc("statusPublished")
      : currentStatus === "REVIEW"
        ? review?.decision === "APPROVED"
          ? tc("statusReviewApproved")
          : tc("statusReviewPending")
        : tc("statusDraft");

  const statusBadgeClass =
    currentStatus === "PUBLISHED"
      ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/30"
      : currentStatus === "REVIEW"
        ? review?.decision === "APPROVED"
          ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/30"
          : "bg-amber-500/20 text-amber-200 border-amber-400/30"
        : "bg-slate-500/20 text-slate-200 border-slate-400/30";

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold text-white sm:text-3xl">{t("admin.title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("admin.subtitle")}</p>
        </div>
        <span className="inline-flex items-center rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-200">
          {tc("persistenceBadge")}
        </span>
      </div>

      {overviewQuery.isError ? (
        <div role="alert" className="text-sm text-rose-300">
          {t("admin.overviewError")}{" "}
          <button
            type="button"
            className="min-h-11 px-2 underline cursor-pointer"
            onClick={() => void overviewQuery.refetch()}
          >
            {t("admin.retry")}
          </button>
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "editor", label: t("admin.editorTab"), icon: FileEdit },
            { id: "generator", label: t("admin.generatorTab"), icon: FlaskConical },
            { id: "tts", label: tc("ttsTab"), icon: Volume2 },
            { id: "feedback", label: t("admin.feedbackTab"), icon: MessageSquare },
            { id: "audit", label: t("admin.auditTab"), icon: History },
            ...(isAdmin
              ? [{ id: "schools" as const, label: t("admin.schoolsTab"), icon: Building2 }]
              : []),
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold cursor-pointer ${
                tab === item.id ? "bg-[#6366F1] text-white" : "bg-[#1E2A55] text-slate-200"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {tab === "editor" ? (
        <fieldset disabled={editorBusy} className="grid min-w-0 gap-6 lg:grid-cols-2">
          {/* Authoring Form */}
          <GalaxyCard className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-bold ${statusBadgeClass}`}>
                {statusBadgeText}
              </span>
              {draft.id ? (
                <span className="truncate text-xs font-mono text-slate-400">{draft.id}</span>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-300">
                {tc("codeLabel")}
                <input
                  type="text"
                  value={draft.code}
                  placeholder={tc("codePlaceholder")}
                  onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                />
              </label>
              <label className="text-xs font-bold text-slate-300">
                {t("admin.skillLabel")}
                <input
                  type="text"
                  value={draft.skillCode}
                  onChange={(e) => setDraft((d) => ({ ...d, skillCode: e.target.value }))}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-bold text-slate-300">
                {t("admin.gradeLabel")}
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={draft.grade}
                  onChange={(e) => setDraft((d) => ({ ...d, grade: Number(e.target.value) }))}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                />
              </label>
              <label className="text-xs font-bold text-slate-300">
                {tc("difficultyLabel")}
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={draft.difficulty}
                  onChange={(e) => setDraft((d) => ({ ...d, difficulty: Number(e.target.value) }))}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                />
              </label>
              <label className="text-xs font-bold text-slate-300">
                {t("admin.answerLabel")}
                <input
                  type="text"
                  value={draft.correctAnswer}
                  onChange={(e) => setDraft((d) => ({ ...d, correctAnswer: e.target.value }))}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-bold text-cyan-200">
                {t("admin.stemEnLabel")}
                <textarea
                  value={draft.stemEn}
                  onChange={(e) => setDraft((d) => ({ ...d, stemEn: e.target.value }))}
                  rows={4}
                  className="mt-1 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] p-3 text-sm text-white"
                />
              </label>
              <label className="text-xs font-bold text-amber-200">
                {t("admin.stemIdLabel")}
                <textarea
                  value={draft.stemId}
                  onChange={(e) => setDraft((d) => ({ ...d, stemId: e.target.value }))}
                  rows={4}
                  className="mt-1 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] p-3 text-sm text-white"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["hintEn", "admin.hintEnLabel"],
                  ["hintId", "admin.hintIdLabel"],
                  ["solutionStepEn", "admin.solutionEnLabel"],
                  ["solutionStepId", "admin.solutionIdLabel"],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="text-xs font-bold text-slate-300">
                  {t(label)}
                  <textarea
                    value={draft[field]}
                    onChange={(e) => setDraft((d) => ({ ...d, [field]: e.target.value }))}
                    rows={3}
                    className="mt-1 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] p-3 text-sm text-white"
                  />
                </label>
              ))}
            </div>

            {!isSavedAndClean ? (
              <p className="text-xs font-semibold text-amber-200">{tc("unsavedHint")}</p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <GalaxyButton
                variant="secondary"
                onClick={() => {
                  if (window.confirm(t("admin.discardDraft"))) {
                    setDraft(createInitialDraft());
                    setSavedSnapshot(null);
                    setChecklist(emptyChecklist);
                    setReviewNotes("");
                    setOverrideReason("");
                    setStatusMsg(null);
                  }
                }}
              >
                {t("admin.newDraft")}
              </GalaxyButton>
              <GalaxyButton
                variant="secondary"
                onClick={() =>
                  saveMut.mutate({ gen: currentSessionGeneration(), startScope: scope, draft })
                }
                disabled={saveMut.isPending}
              >
                {t("admin.saveDraftBtn")}
              </GalaxyButton>
              <GalaxyButton
                variant="secondary"
                onClick={() => {
                  if (!draft.id) return;
                  submitReviewMut.mutate({
                    gen: currentSessionGeneration(),
                    startScope: scope,
                    id: draft.id,
                  });
                }}
                disabled={!canSubmitForReview || submitReviewMut.isPending}
              >
                <ClipboardCheck className="mr-1.5 h-4 w-4" />
                {tc("submitReviewBtn")}
              </GalaxyButton>
              <GalaxyButton
                onClick={() => {
                  if (!draft.id) return;
                  publishMut.mutate({
                    gen: currentSessionGeneration(),
                    startScope: scope,
                    id: draft.id,
                  });
                }}
                disabled={!canPublish || publishMut.isPending}
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                {tc("publishReviewedBtn")}
              </GalaxyButton>
            </div>

            {statusMsg ? (
              <p
                role={statusMsg.kind === "err" ? "alert" : "status"}
                className={`text-sm font-bold ${
                  statusMsg.kind === "ok" ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {renderBanner(statusMsg)}
              </p>
            ) : null}
          </GalaxyCard>

          {/* Right column: Preview, Structural Validation, Editorial Review, Saved List */}
          <div className="min-w-0 space-y-6">
            {/* Live Preview */}
            <GalaxyCard className="min-w-0 space-y-3">
              <h2 className="text-lg font-extrabold text-white">{t("admin.previewTitle")}</h2>
              <div className="space-y-1 rounded-2xl border border-cyan-400/25 bg-[#0B1026] p-4">
                <span className="text-[11px] font-bold uppercase text-cyan-300">EN</span>
                <p className="text-sm font-semibold text-white break-words">{draft.stemEn}</p>
              </div>
              <div className="space-y-1 rounded-2xl border border-amber-400/25 bg-[#0B1026] p-4">
                <span className="text-[11px] font-bold uppercase text-amber-300">ID</span>
                <p className="text-sm font-semibold text-white break-words">{draft.stemId}</p>
              </div>
            </GalaxyCard>

            {/* Honest Structural Validation Panel */}
            <GalaxyCard className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-extrabold text-white">{tc("validationTitle")}</h2>
                {validation ? (
                  <span className="text-xs font-bold text-slate-300">
                    {tc("validationSummary", {
                      errors: validation.errorCount,
                      warnings: validation.warningCount,
                    })}
                  </span>
                ) : null}
              </div>
              <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-100">
                {tc("validationSubtitle")}
              </div>
              {validation ? (
                <>
                  <p
                    className={`text-xs font-bold ${
                      validation.structuralValid ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {validation.structuralValid ? tc("validationValid") : tc("validationBlocked")}
                  </p>
                  <ul className="space-y-1.5 text-xs">
                    {validation.checks.map((chk) => {
                      const isErr = !chk.passed && chk.severity === "ERROR";
                      const isWarn = !chk.passed && chk.severity === "WARNING";
                      const label = tc(`checks.${chk.code}`, { defaultValue: chk.code });
                      return (
                        <li
                          key={chk.code}
                          className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-white/5 px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-white">{label}</p>
                            <p className="text-slate-300 break-words">{chk.passed
                                ? tc("checkPassed", { label })
                                : tc(`checkFixes.${chk.code}`, { defaultValue: tc("checkFailed", { label }) })}</p>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 font-bold ${
                              chk.passed
                                ? "bg-emerald-500/20 text-emerald-300"
                                : isErr
                                  ? "bg-rose-500/20 text-rose-300"
                                  : "bg-amber-500/20 text-amber-200"
                            }`}
                          >
                            {chk.passed ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : isErr ? (
                              <XCircle className="h-3 w-3" />
                            ) : isWarn ? (
                              <AlertTriangle className="h-3 w-3" />
                            ) : null}
                            {chk.passed
                              ? tc("validationPass")
                              : isErr
                                ? tc("validationError")
                                : tc("validationWarning")}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : (
                <p className="text-xs text-slate-400">{tc("validationEmpty")}</p>
              )}
            </GalaxyCard>

            {/* Editorial Review Workflow Panel */}
            <GalaxyCard className="min-w-0 space-y-3">
              <h2 className="text-lg font-extrabold text-white">{tc("editorialTitle")}</h2>
              <div className="flex flex-wrap gap-3 text-xs text-slate-300">
                {authorId ? <span>{tc("authorMeta", { author: authorId })}</span> : null}
                {review?.reviewerId ? (
                  <span>{tc("reviewerMeta", { reviewer: review.reviewerId })}</span>
                ) : null}
                {draft.publishedBy ? (
                  <span>{tc("publishedMeta", { actor: draft.publishedBy })}</span>
                ) : null}
              </div>

              {review?.selfApproved ? (
                <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-200">
                  {tc("selfApprovedBadge")}
                </div>
              ) : null}

              {review?.invalidatedByEdit ? (
                <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                  {tc("invalidatedNotice")}
                </div>
              ) : null}

              {review?.decision === "CHANGES_REQUESTED" && review.notes ? (
                <div className="rounded-lg border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
                  {tc("changesRequestedNotice", { notes: review.notes })}
                </div>
              ) : null}

              {currentStatus === "REVIEW" && draft.id ? (
                <div className="space-y-3 border-t border-indigo-400/20 pt-3">
                  <p className="text-xs font-bold text-cyan-200">{tc("checklistTitle")}</p>
                  <div className="space-y-1.5">
                    {(
                      [
                        ["mathCorrectnessVerified", "checklistMath"],
                        ["bilingualAccuracyVerified", "checklistBilingual"],
                        ["gradeAppropriatenessVerified", "checklistGrade"],
                        ["solutionPedagogyVerified", "checklistPedagogy"],
                      ] as const
                    ).map(([field, labelKey]) => (
                      <label
                        key={field}
                        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-white/5 px-3 py-2 text-xs text-white"
                      >
                        <input
                          type="checkbox"
                          className="h-5 w-5 shrink-0 accent-indigo-500"
                          checked={checklist[field]}
                          onChange={(e) =>
                            setChecklist((prev) => ({ ...prev, [field]: e.target.checked }))
                          }
                        />
                        <span>{tc(labelKey)}</span>
                      </label>
                    ))}
                  </div>

                  <label className="block text-xs font-bold text-slate-300">
                    {tc("reviewNotesLabel")}
                    <textarea
                      rows={2}
                      value={reviewNotes}
                      placeholder={tc("reviewNotesPlaceholder")}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] p-3 text-sm text-white"
                    />
                  </label>

                  {isSameAuthor ? (
                    isAdmin ? (
                      <div className="space-y-2 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
                          <ShieldAlert className="h-4 w-4 shrink-0" />
                          <span>{tc("adminOverrideHint")}</span>
                        </div>
                        <label className="block text-xs font-bold text-amber-100">
                          {tc("adminOverrideLabel")}
                          <input
                            type="text"
                            value={overrideReason}
                            placeholder={tc("adminOverridePlaceholder")}
                            onChange={(e) => setOverrideReason(e.target.value)}
                            className="mt-1 min-h-11 w-full rounded-xl border border-amber-400/35 bg-[#0B1026] px-3 text-sm text-white"
                          />
                        </label>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 p-3 text-xs font-semibold text-rose-100">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{tc("selfReviewBlocked")}</span>
                      </div>
                    )
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    <GalaxyButton
                      onClick={() => {
                        if (!draft.id || !draft.contentHash) return;
                        reviewMut.mutate({
                          gen: currentSessionGeneration(),
                          startScope: scope,
                          id: draft.id,
                          expectedContentHash: draft.contentHash,
                          decision: "APPROVED",
                          checklist,
                          notes: reviewNotes,
                          ...(isSameAuthor && isAdmin
                            ? { selfApprovalReason: overrideReason.trim() }
                            : {}),
                        });
                      }}
                      disabled={
                        !isSavedAndClean ||
                        !allChecklistChecked ||
                        approveBlockedBySoD ||
                        reviewMut.isPending
                      }
                    >
                      <CheckCircle2 className="mr-1.5 h-4 w-4" />
                      {tc("approveReviewBtn")}
                    </GalaxyButton>
                    <GalaxyButton
                      variant="secondary"
                      onClick={() => {
                        if (!draft.id || !draft.contentHash) return;
                        reviewMut.mutate({
                          gen: currentSessionGeneration(),
                          startScope: scope,
                          id: draft.id,
                          expectedContentHash: draft.contentHash,
                          decision: "CHANGES_REQUESTED",
                          checklist,
                          notes: reviewNotes,
                        });
                      }}
                      disabled={!isSavedAndClean || reviewNotes.trim() === "" || reviewMut.isPending}
                    >
                      {tc("requestChangesBtn")}
                    </GalaxyButton>
                  </div>
                </div>
              ) : null}
            </GalaxyCard>

            {/* Saved Questions List */}
            <GalaxyCard className="min-w-0 space-y-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-300">
                {tc("questionsListTitle")}
              </h2>
              <div className="space-y-2">
                {(overview?.questions ?? []).map((q) => (
                  <div
                    key={q.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-white break-all">
                        {q.code} (G{q.grade})
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {q.review?.decision === "APPROVED" && q.status === "REVIEW" ? (
                        <span className="rounded bg-cyan-500/20 px-2 py-0.5 font-bold text-cyan-200">
                          {tc("reviewApprovedChip")}
                        </span>
                      ) : q.status === "REVIEW" ? (
                        <span className="rounded bg-amber-500/20 px-2 py-0.5 font-bold text-amber-200">
                          {tc("reviewPendingChip")}
                        </span>
                      ) : q.review?.decision === "CHANGES_REQUESTED" ? (
                        <span className="rounded bg-rose-500/20 px-2 py-0.5 font-bold text-rose-200">
                          {tc("reviewChangesChip")}
                        </span>
                      ) : null}
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-300">
                        {q.status === "PUBLISHED"
                          ? tc("statusPublished")
                          : q.status === "REVIEW"
                            ? tc("statusReview")
                            : q.status === "DRAFT"
                              ? tc("statusDraft")
                              : q.status}
                      </span>
                      <button
                        type="button"
                        className="min-h-11 px-3 font-bold text-cyan-300 cursor-pointer"
                        onClick={() => {
                          if (window.confirm(t("admin.discardDraft"))) {
                            loadQuestionIntoEditor(q);
                          }
                        }}
                      >
                        {t("admin.openQuestion")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </GalaxyCard>
          </div>
        </fieldset>
      ) : null}

      {tab === "generator" ? (
        <GalaxyCard className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-bold text-slate-300">
              {t("admin.templateSelect")}
              <select
                value={tplCode}
                onChange={(e) => setTplCode(e.target.value)}
                className="mt-1 block min-h-11 rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
              >
                {(overview?.templates ?? []).map((tpl) => (
                  <option key={tpl.code} value={tpl.code}>
                    G{tpl.grade} • {tpl.code}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-300">
              {t("admin.seedLabel")}
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(e.target.value || "0")}
                className="mt-1 block min-h-11 w-60 rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
              />
            </label>
          </div>
          {previewQuery.data ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1 rounded-2xl bg-[#0B1026] p-4">
                <p className="text-xs font-bold text-cyan-300">EN</p>
                <p className="text-sm font-semibold text-white">{previewQuery.data.en.stem}</p>
              </div>
              <div className="space-y-1 rounded-2xl bg-[#0B1026] p-4">
                <p className="text-xs font-bold text-amber-300">ID</p>
                <p className="text-sm font-semibold text-white">{previewQuery.data.id.stem}</p>
              </div>
            </div>
          ) : null}
          {previewQuery.isError ? (
            <div role="alert" className="text-sm text-rose-300">
              {t("admin.previewError")}{" "}
              <button
                type="button"
                className="min-h-11 px-2 underline cursor-pointer"
                onClick={() => void previewQuery.refetch()}
              >
                {t("admin.retry")}
              </button>
            </div>
          ) : null}
        </GalaxyCard>
      ) : null}

      {tab === "tts" ? (
        <div className="min-w-0 space-y-6">
          <GalaxyCard className="min-w-0 space-y-4">
            <div>
              <h2 className="text-lg font-extrabold text-white">{tc("ttsTitle")}</h2>
              <p className="mt-1 text-xs text-slate-300">{tc("ttsSubtitle")}</p>
            </div>

            {ttsMetricsQuery.isLoading ? (
              <p className="text-sm text-slate-300">{tc("ttsStatusLoading")}</p>
            ) : null}
            {ttsMetricsQuery.isError ? (
              <p role="alert" className="text-sm text-rose-300">
                {tc("ttsStatusError")}
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-amber-400/30 bg-[#0B1026] p-3">
                <p className="text-[11px] font-bold uppercase text-slate-400">
                  {tc("ttsProviderLabel")}
                </p>
                <p className="mt-1 text-sm font-bold text-amber-200">
                  {ttsMetricsQuery.data?.providerConfigured
                    ? tc("ttsConfigured")
                    : tc("ttsNotConfigured")}
                </p>
              </div>
              <div className="rounded-xl border border-amber-400/30 bg-[#0B1026] p-3">
                <p className="text-[11px] font-bold uppercase text-slate-400">
                  {tc("ttsCdnLabel")}
                </p>
                <p className="mt-1 text-sm font-bold text-amber-200">
                  {ttsMetricsQuery.data?.cdnUploadConfigured
                    ? tc("ttsConfigured")
                    : tc("ttsNotConfigured")}
                </p>
              </div>
              <div className="rounded-xl border border-cyan-400/30 bg-[#0B1026] p-3">
                <p className="text-[11px] font-bold uppercase text-slate-400">
                  {tc("ttsPlaybackLabel")}
                </p>
                <p className="mt-1 text-sm font-bold text-cyan-200">
                  {ttsMetricsQuery.data?.audioAvailable
                    ? tc("ttsNeuralPlayback")
                    : tc("ttsFallbackPlayback")}
                </p>
              </div>
              <div className="rounded-xl border border-indigo-400/30 bg-[#0B1026] p-3">
                <p className="text-[11px] font-bold uppercase text-slate-400">
                  {tc("ttsCacheScopeLabel")}
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-200">
                  {ttsMetricsQuery.data?.durableStorage
                    ? tc("ttsCacheExternal")
                    : tc("ttsCacheMemoryOnly")}
                </p>
              </div>
            </div>

            {ttsMetricsQuery.data ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-white/5 p-3">
                  <p className="text-[11px] text-slate-400">{tc("ttsMetricsRequests")}</p>
                  <p className="text-lg font-extrabold text-white">
                    {ttsMetricsQuery.data.totalRequests}
                  </p>
                </div>
                <div className="rounded-xl bg-white/5 p-3">
                  <p className="text-[11px] text-slate-400">{tc("ttsMetricsHits")}</p>
                  <p className="text-lg font-extrabold text-white">
                    {ttsMetricsQuery.data.cacheHits}
                  </p>
                </div>
                <div className="rounded-xl bg-white/5 p-3">
                  <p className="text-[11px] text-slate-400">{tc("ttsMetricsRate")}</p>
                  <p className="text-lg font-extrabold text-white">
                    {ttsMetricsQuery.data.hitRatePct.toFixed(1)}%
                  </p>
                </div>
                <div className="rounded-xl bg-white/5 p-3">
                  <p className="text-[11px] text-slate-400">{tc("ttsMetricsObjects")}</p>
                  <p className="text-lg font-extrabold text-white">
                    {ttsMetricsQuery.data.cachedObjects}
                  </p>
                </div>
              </div>
            ) : null}
          </GalaxyCard>

          <GalaxyCard className="min-w-0 space-y-4">
            <h3 className="text-base font-extrabold text-white">{tc("ttsPreviewTitle")}</h3>
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-0 flex-1 text-xs font-bold text-slate-300">
                {tc("ttsPreviewInputLabel")}
                <input
                  type="text"
                  value={ttsSampleText}
                  onChange={(e) => setTtsSampleText(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                />
              </label>
              <label className="text-xs font-bold text-slate-300">
                {tc("ttsPreviewLocaleLabel")}
                <select
                  value={ttsSampleLocale}
                  onChange={(e) => setTtsSampleLocale(e.target.value === "id" ? "id" : "en")}
                  className="mt-1 block min-h-11 rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                >
                  <option value="en">EN</option>
                  <option value="id">ID</option>
                </select>
              </label>
              <GalaxyButton
                onClick={() =>
                  ttsSynthMut.mutate({
                    gen: currentSessionGeneration(),
                    startScope: scope,
                    text: ttsSampleText,
                    locale: ttsSampleLocale,
                  })
                }
                disabled={ttsSynthMut.isPending || ttsSampleText.trim() === ""}
              >
                {tc("ttsPreviewRunBtn")}
              </GalaxyButton>
            </div>

            {ttsSynthMut.isError ? (
              <p role="alert" className="text-sm text-rose-300">
                {tc("ttsPreviewError")}
              </p>
            ) : null}

            {ttsSynthMut.data ? (
              <div className="grid gap-3 rounded-2xl border border-indigo-400/25 bg-[#0B1026] p-4 text-xs sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <p className="font-bold text-cyan-300">{tc("ttsVerbalizedLabel")}</p>
                  <p className="mt-1 text-sm font-semibold text-white">
                    {ttsSynthMut.data.verbalized}
                  </p>
                </div>
                <div>
                  <p className="font-bold text-slate-400">{tc("ttsAudioUrlLabel")}</p>
                  <p className="mt-0.5 text-amber-200 break-all">
                    {ttsSynthMut.data.audioAvailable && ttsSynthMut.data.audioUrl
                      ? ttsSynthMut.data.audioUrl
                      : tc("ttsNoAudioUrl")}
                  </p>
                  {ttsSynthMut.data.audioAvailable && ttsSynthMut.data.audioUrl ? (
                    <audio
                      controls
                      playsInline
                      src={resolveApiUrl(ttsSynthMut.data.audioUrl)}
                      className="mt-2 w-full"
                    />
                  ) : null}
                </div>
                <div>
                  <p className="font-bold text-slate-400">{tc("ttsCacheStatusLabel")}</p>
                  <p className="mt-0.5 text-white">
                    {ttsSynthMut.data.cacheHit ? tc("ttsCacheHit") : tc("ttsCacheMiss")} •{" "}
                    {tc("ttsCacheControlLabel")}: {ttsSynthMut.data.cacheControl}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="font-bold text-slate-400">{tc("ttsHashLabel")}</p>
                  <p className="mt-0.5 font-mono text-slate-300 break-all">
                    {ttsSynthMut.data.hash}
                  </p>
                </div>
              </div>
            ) : null}
          </GalaxyCard>
        </div>
      ) : null}

      {tab === "feedback" ? (
        <div className="space-y-4">
          <GalaxyCard className="space-y-3">
            <h2 className="text-base font-extrabold text-white">{tc("feedbackNewTitle")}</h2>
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="text-xs font-bold text-slate-300 sm:col-span-2">
                {tc("feedbackCodeLabel")}
                <input
                  type="text"
                  value={newFbCode}
                  onChange={(e) => setNewFbCode(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                />
              </label>
              <label className="text-xs font-bold text-slate-300">
                {tc("feedbackLocaleLabel")}
                <select
                  value={newFbLocale}
                  onChange={(e) => setNewFbLocale(e.target.value === "id" ? "id" : "en")}
                  className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                >
                  <option value="en">EN</option>
                  <option value="id">ID</option>
                </select>
              </label>
              <div className="flex items-end">
                <GalaxyButton
                  variant="secondary"
                  onClick={() =>
                    createFbMut.mutate({
                      gen: currentSessionGeneration(),
                      startScope: scope,
                      questionCode: newFbCode,
                      locale: newFbLocale,
                      message: newFbMessage,
                    })
                  }
                  disabled={
                    createFbMut.isPending || newFbCode.trim() === "" || newFbMessage.trim() === ""
                  }
                >
                  {tc("feedbackCreateBtn")}
                </GalaxyButton>
              </div>
            </div>
            <label className="block text-xs font-bold text-slate-300">
              {tc("feedbackMessageLabel")}
              <input
                type="text"
                value={newFbMessage}
                onChange={(e) => setNewFbMessage(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
              />
            </label>
            {fbMsg ? (
              <p
                role={fbMsg.kind === "err" ? "alert" : "status"}
                className={`text-sm font-bold ${
                  fbMsg.kind === "ok" ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {renderBanner(fbMsg)}
              </p>
            ) : null}
          </GalaxyCard>

          <GalaxyCard className="space-y-3">
            <h2 className="text-base font-extrabold text-white">{tc("feedbackQueueTitle")}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ["status", "feedbackFilterStatus", ["OPEN", "IN_REVIEW", "RESOLVED"]],
                  [
                    "category",
                    "feedbackFilterCategory",
                    ["GENERAL", "QUESTION", "VIDEO_AUDIO", "PRINTING", "ACCOUNT_SETTINGS", "OTHER"],
                  ],
                  ["locale", "feedbackFilterLocale", ["en", "id"]],
                  ["priority", "feedbackFilterPriority", ["LOW", "NORMAL", "HIGH", "URGENT"]],
                ] as const
              ).map(([field, labelKey, options]) => (
                <label key={field} className="text-xs font-bold text-slate-300">
                  {tc(labelKey)}
                  <select
                    value={fbFilters[field]}
                    onChange={(e) =>
                      setFbFilters((prev) => ({ ...prev, [field]: e.target.value }))
                    }
                    className="mt-1 block min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                  >
                    <option value="">{tc("feedbackFilterAll")}</option>
                    {options.map((value) => (
                      <option key={value} value={value}>
                        {field === "status"
                          ? tc(`feedbackStatuses.${value}`)
                          : field === "category"
                            ? tc(`feedbackCategories.${value}`)
                            : field === "priority"
                              ? tc(`feedbackPriorities.${value}`)
                              : value.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {supportQuery.isError ? (
              <p role="alert" className="text-sm font-semibold text-rose-300">
                {t("admin.overviewError")}
              </p>
            ) : null}
          </GalaxyCard>

          {triageMut.isError ? (
            <p role="alert" className="text-sm text-rose-300">
              {t("admin.triageError")}
            </p>
          ) : null}
          {fbReplyMsg ? (
            <p
              role={fbReplyMsg.kind === "err" ? "alert" : "status"}
              className={`text-sm font-bold ${
                fbReplyMsg.kind === "ok" ? "text-emerald-300" : "text-rose-300"
              }`}
            >
              {renderBanner(fbReplyMsg)}
            </p>
          ) : null}

          {supportTickets.length === 0 ? (
            <p className="text-sm text-slate-400">{tc("feedbackEmptyFiltered")}</p>
          ) : null}

          <div className="space-y-3">
            {supportTickets.map((fb) => (
              <GalaxyCard key={fb.id} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white break-words">
                      {fb.question?.templateCode ?? fb.questionCode} ({fb.locale.toUpperCase()}) —{" "}
                      {tc(`feedbackStatuses.${fb.status}`)}
                    </p>
                    <p className="text-xs font-semibold text-slate-300 break-words">
                      {tc(`feedbackCategories.${fb.category ?? "GENERAL"}`)} •{" "}
                      {tc(`feedbackPriorities.${fb.priority ?? "NORMAL"}`)}
                    </p>
                    {fb.question ? (
                      <p className="text-xs font-semibold text-cyan-200 break-words">
                        {tc("feedbackQuestionMeta", {
                          mode: tc(`feedbackModes.${fb.question.mode}`),
                          seed: fb.question.seed,
                        })}
                      </p>
                    ) : null}
                    {fb.question?.reason ? (
                      <p className="text-sm font-bold text-amber-200 break-words">
                        {tc(`feedbackReasons.${fb.question.reason}`)}
                      </p>
                    ) : null}
                    {fb.message ? (
                      <p className="text-sm text-slate-300 break-words">{fb.message}</p>
                    ) : null}
                    {fb.resolutionNote ? (
                      <p className="mt-1 text-xs font-semibold text-emerald-300 break-words">
                        {tc("feedbackNoteLabel", { note: fb.resolutionNote })}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-2 border-t border-indigo-400/15 pt-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    {tc("feedbackMessagesTitle")}
                  </p>
                  {!supportQuery.isSuccess ? (
                    <p className="text-xs text-slate-400">
                      {supportQuery.isLoading
                        ? tc("feedbackMessagesLoading")
                        : tc("feedbackMessagesUnavailable")}
                    </p>
                  ) : fb.messages.length === 0 ? (
                    <p className="text-xs text-slate-400">{tc("feedbackNoMessages")}</p>
                  ) : (
                    <ul className="space-y-2">
                      {fb.messages.map((message) => (
                        <li
                          key={message.id}
                          className={`rounded-xl border px-3 py-2 text-xs ${
                            message.visibility === "INTERNAL_NOTE"
                              ? "border-amber-400/35 bg-amber-500/10"
                              : "border-cyan-400/25 bg-cyan-500/10"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-100">
                              {tc(`feedbackVisibility.${message.visibility}`)}
                              {message.authorRole
                                ? ` • ${tc(`feedbackAuthorRoles.${message.authorRole}`, {
                                    defaultValue: message.authorRole,
                                  })}`
                                : ""}
                            </span>
                            <span className="text-slate-400">
                              {message.createdAt ? new Date(message.createdAt).toLocaleString(locale) : "—"}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-200 break-words whitespace-pre-wrap">
                            {message.body}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={fbNotes[fb.id] ?? ""}
                    placeholder={tc("feedbackNotePlaceholder")}
                    onChange={(e) =>
                      setFbNotes((prev) => ({ ...prev, [fb.id]: e.target.value }))
                    }
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 text-sm text-white"
                  />
                  {fb.question ? (
                    <GalaxyButton
                      variant="secondary"
                      onClick={() => {
                        setTplCode(fb.question!.templateCode);
                        setSeed(fb.question!.seed);
                        setTab("generator");
                      }}
                    >
                      {tc("feedbackOpenQuestionBtn")}
                    </GalaxyButton>
                  ) : null}
                  {fb.status !== "IN_REVIEW" ? (
                    <GalaxyButton
                      variant="secondary"
                      onClick={() =>
                        triageMut.mutate({
                          gen: currentSessionGeneration(),
                          startScope: scope,
                          id: fb.id,
                          status: "IN_REVIEW",
                          note: fbNotes[fb.id],
                        })
                      }
                      disabled={triageMut.isPending}
                    >
                      {tc("feedbackInReviewBtn")}
                    </GalaxyButton>
                  ) : null}
                  {fb.status !== "RESOLVED" ? (
                    <GalaxyButton
                      onClick={() =>
                        triageMut.mutate({
                          gen: currentSessionGeneration(),
                          startScope: scope,
                          id: fb.id,
                          status: "RESOLVED",
                          note: fbNotes[fb.id],
                        })
                      }
                      disabled={triageMut.isPending}
                    >
                      {t("admin.resolveBtn")}
                    </GalaxyButton>
                  ) : (
                    <GalaxyButton
                      variant="secondary"
                      onClick={() =>
                        triageMut.mutate({
                          gen: currentSessionGeneration(),
                          startScope: scope,
                          id: fb.id,
                          status: "OPEN",
                          note: fbNotes[fb.id],
                        })
                      }
                      disabled={triageMut.isPending}
                    >
                      {tc("feedbackReopenBtn")}
                    </GalaxyButton>
                  )}
                </div>

                <div className="space-y-2 border-t border-indigo-400/15 pt-3">
                  <label className="block text-xs font-bold text-slate-300">
                    {tc("feedbackReplyPlaceholder")}
                    <textarea
                      rows={2}
                      value={fbReplies[fb.id] ?? ""}
                      placeholder={tc("feedbackReplyPlaceholder")}
                      disabled={
                        supportReplyMut.isPending && supportReplyMut.variables?.id === fb.id
                      }
                      onChange={(e) =>
                        setFbReplies((prev) => ({ ...prev, [fb.id]: e.target.value }))
                      }
                      className="mt-1 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] p-3 text-sm text-white disabled:opacity-60"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <GalaxyButton
                      variant="secondary"
                      onClick={() =>
                        supportReplyMut.mutate({
                          gen: currentSessionGeneration(),
                          startScope: scope,
                          id: fb.id,
                          visibility: "INTERNAL_NOTE",
                          body: (fbReplies[fb.id] ?? "").trim(),
                        })
                      }
                      disabled={
                        supportReplyMut.isPending || (fbReplies[fb.id] ?? "").trim() === ""
                      }
                    >
                      {tc("feedbackInternalNoteBtn")}
                    </GalaxyButton>
                    <GalaxyButton
                      variant="primary"
                      onClick={() =>
                        supportReplyMut.mutate({
                          gen: currentSessionGeneration(),
                          startScope: scope,
                          id: fb.id,
                          visibility: "PUBLIC_REPLY",
                          body: (fbReplies[fb.id] ?? "").trim(),
                        })
                      }
                      disabled={
                        supportReplyMut.isPending || (fbReplies[fb.id] ?? "").trim() === ""
                      }
                    >
                      {tc("feedbackPublicReplyBtn")}
                    </GalaxyButton>
                  </div>
                </div>
              </GalaxyCard>
            ))}
          </div>
        </div>
      ) : null}

      {tab === "audit" ? (
        <GalaxyCard className="space-y-3 overflow-x-auto">
          <p className="text-xs font-semibold text-emerald-200">{tc("auditDurableNote")}</p>
          {(overview?.auditLogs ?? []).length === 0 ? (
            <p className="text-sm text-slate-400">{tc("auditEmpty")}</p>
          ) : (
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-indigo-400/20 uppercase text-slate-400">
                  <th className="py-2 pr-3">{tc("auditColTime")}</th>
                  <th className="py-2 pr-3">{t("admin.auditColAction")}</th>
                  <th className="py-2 pr-3">{t("admin.auditColActor")}</th>
                  <th className="py-2 pr-3">{tc("auditColTarget")}</th>
                  <th className="py-2">{t("admin.auditColSummary")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-indigo-400/10">
                {(overview?.auditLogs ?? []).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-3 font-mono text-slate-400 whitespace-nowrap">
                      {log.recordedAt ? new Date(log.recordedAt).toLocaleString(locale) : "—"}
                    </td>
                    <td className="py-2 pr-3 font-bold text-cyan-300 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2 pr-3 text-slate-300">
                      {log.actorId}
                      {log.actorRole ? ` (${log.actorRole})` : ""}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-400">
                      {log.targetType}:{log.targetId}
                    </td>
                    <td className="py-2 text-white">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </GalaxyCard>
      ) : null}

      {tab === "schools" && isAdmin ? (
        <AdminSchoolsOnboarding onProvisionedCredential={enqueueProvisionedCredential} />
      ) : null}

      {isAdmin && !sessionExpired ? (
        <StaffCredentialModal
          credModal={provisionedCredQueue[0] ?? null}
          onClose={handleCloseCredentialModal}
        />
      ) : null}
    </div>
  );
}
