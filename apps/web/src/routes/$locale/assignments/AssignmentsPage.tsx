import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ApiError } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";
import {
  CurrencyPill,
  GalaxyButton,
  GalaxyCard,
  ProficiencyPill,
  galaxyButtonClass,
} from "@planetlogi/ui";
import { QuestionPlayer } from "../../../components/question-player/QuestionPlayer";
import { apiClient, useAccountScope, useAuthStore } from "../../../store/authStore";

export function AssignmentsPage({
  locale,
  portalMode = "all",
  initialOpenBuilder = false,
  initialSkillCode,
  initialChildId,
}: {
  locale: Locale;
  portalMode?: "all" | "student" | "parent";
  initialOpenBuilder?: boolean;
  initialSkillCode?: string;
  initialChildId?: string;
}) {
  const { t } = useTranslation(["portals", "common"]);
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const account = useAccountScope();

  const [statusTab, setStatusTab] = useState<"ALL" | "INCOMPLETE" | "COMPLETE">("ALL");
  const [assignedBy, setAssignedBy] = useState("ALL");
  const [showBuilder, setShowBuilder] = useState(initialOpenBuilder);

  // Parent Custom Builder state
  const [customTitle, setCustomTitle] = useState("");
  const [dueDate, setDueDate] = useState("2026-12-05");
  const [templateSelection, setTemplateSelection] = useState<{
    skillKey: string | undefined;
    edited: boolean;
    templates: string[];
  }>({ skillKey: initialSkillCode, edited: false, templates: [] });
  const [builderToast, setBuilderToast] = useState<string | null>(null);
  const [builderError, setBuilderError] = useState<string | null>(null);
  const requestIdRef = useRef<string | null>(null);
  const requestSignatureRef = useRef<string | null>(null);
  const [actionError, setActionError] = useState<{
    assignmentId: string;
    message: string;
    conflict: boolean;
  } | null>(null);

  // Active assignment solver state
  const [activeId, setActiveId] = useState<string | null>(null);
  const [qIdx, setQIdx] = useState(1);

  // Every linked child is selectable; the builder never targets a demo ID.
  const childrenQuery = useQuery({
    queryKey: ["profile-children", account],
    queryFn: () => apiClient.getProfileChildren(),
  });
  const children = childrenQuery.data?.children ?? [];
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);
  const hasMissingInitialChild =
    Boolean(initialChildId) &&
    selectedChildId === null &&
    (children.length > 0 || childrenQuery.isSuccess) &&
    !children.some((child) => child.studentId === initialChildId);
  const linkedChild =
    initialChildId && selectedChildId === null
      ? children.find((child) => child.studentId === initialChildId)
      : children.find((child) => child.studentId === selectedChildId) ?? children[0];
  const grade = linkedChild?.grade ?? user?.grade ?? 1;
  const isParent = user?.role === "PARENT";

  const listQuery = useQuery({
    queryKey: ["assignments", account, statusTab, assignedBy],
    queryFn: () => apiClient.getAssignments(statusTab, assignedBy, 0),
  });

  const skillsQuery = useQuery({
    queryKey: ["training-skills", account, "ALL", grade, locale, linkedChild?.studentId],
    queryFn: () => apiClient.getSkills("ALL", grade, locale, linkedChild!.studentId),
    enabled: showBuilder && Boolean(linkedChild?.studentId),
  });

  const matchedInitialTemplate = initialSkillCode
    ? (skillsQuery.data?.skills ?? []).find(
        (sk) => sk.code === initialSkillCode || sk.templateCode === initialSkillCode
      )?.templateCode ?? null
    : null;
  const selectedTemplates =
    templateSelection.skillKey === initialSkillCode && templateSelection.edited
      ? templateSelection.templates
      : matchedInitialTemplate
        ? [matchedInitialTemplate]
        : [];

  const detailQuery = useQuery({
    queryKey: ["assignment-detail", account, activeId, locale],
    queryFn: () => apiClient.getAssignmentDetail(activeId!, locale),
    enabled: Boolean(activeId),
  });

  const createMutation = useMutation({
    mutationFn: () => {
      if (!linkedChild?.studentId) {
        throw new Error("no linked child");
      }
      const payload = {
        studentId: linkedChild.studentId,
        title: customTitle.trim() || t("portals:assignments.defaultTitle"),
        dueDate,
        templateCodes: selectedTemplates,
      };
      const signature = JSON.stringify(payload);
      if (requestSignatureRef.current !== signature) {
        requestSignatureRef.current = signature;
        requestIdRef.current = crypto.randomUUID();
      }
      return apiClient.createCustomAssignment({
        ...payload,
        requestId: requestIdRef.current ?? undefined,
      });
    },
    onSuccess: () => {
      setBuilderToast(t("portals:assignments.createdSuccess"));
      setBuilderError(null);
      requestIdRef.current = null;
      requestSignatureRef.current = null;
      setCustomTitle("");
      setTemplateSelection({ skillKey: initialSkillCode, edited: true, templates: [] });
      void queryClient.invalidateQueries({ queryKey: ["assignments", account] });
    },
    onError: () => {
      setBuilderToast(null);
      setBuilderError(t("portals:assignments.createError"));
    },
  });

  const submitMutation = useMutation({
    mutationFn: (vars: {
      account: string;
      assignmentId: string;
      locale: string;
      questionIndex: number;
      answers: Record<string, string>;
    }) => apiClient.submitAssignmentQuestion(vars.assignmentId, vars.questionIndex, vars.answers, vars.locale),
    onSuccess: (data, vars) => {
      // Write under the request's own identity so a late response never lands elsewhere.
      queryClient.setQueryData(["assignment-detail", vars.account, vars.assignmentId, vars.locale], data.assignment);
      void queryClient.invalidateQueries({ queryKey: ["assignments", vars.account] });
      void queryClient.invalidateQueries({ queryKey: ["shell-notifications"] });
      setActionError(null);
    },
    onError: (err, vars) => {
      if (err instanceof ApiError && err.status === 409) {
        if (account === vars.account) {
          setActiveId((current) => (current === vars.assignmentId ? null : current));
          setActionError({
            assignmentId: vars.assignmentId,
            message: t("portals:assignments.assignmentChanged"),
            conflict: true,
          });
        }
        void queryClient.invalidateQueries({ queryKey: ["assignments", vars.account] });
        return;
      }
      setActionError({
        assignmentId: vars.assignmentId,
        message: t("portals:assignments.submitError"),
        conflict: false,
      });
    },
  });

  if (activeId && detailQuery.isError) {
    return (
      <GalaxyCard className="space-y-3 text-center">
        <p role="alert" className="text-sm font-bold text-red-300">
          {t("portals:assignments.loadError")}
        </p>
        <GalaxyButton variant="secondary" onClick={() => setActiveId(null)}>
          {t("portals:assignments.back")}
        </GalaxyButton>
      </GalaxyCard>
    );
  }

  if (activeId && !detailQuery.data) {
    return (
      <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
    );
  }

  if (activeId && detailQuery.data) {
    const detail = detailQuery.data;
    const activeQ = detail.questions[qIdx - 1] ?? detail.questions[0]!;
    return (
      <div className="space-y-4">
        <GalaxyCard className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-cyan-300">
              {detail.summary.assignedByName} • {detail.summary.completedCount}/
              {detail.summary.questionCount}
            </p>
            <h1 className="text-xl font-extrabold text-white">{detail.summary.title}</h1>
          </div>
          <GalaxyButton variant="secondary" onClick={() => setActiveId(null)}>
            ← {t("portals:assignments.back")}
          </GalaxyButton>
        </GalaxyCard>

        <QuestionPlayer
          mode="GALAXY_TRAINING"
          locale={locale}
          question={activeQ.question}
          locked={activeQ.isCorrect !== undefined}
          isCorrect={activeQ.isCorrect ?? null}
          submittedAnswer={activeQ.submittedAnswer}
          workedSolution={activeQ.workedSolution ?? null}
          submitting={submitMutation.isPending}
          onSubmit={async (answers) => {
            await submitMutation.mutateAsync({
              account,
              assignmentId: activeId,
              locale,
              questionIndex: activeQ.index,
              answers,
            });
          }}
          onNext={
            activeQ.index < detail.questions.length ? () => setQIdx(activeQ.index + 1) : undefined
          }
        />

        {actionError?.assignmentId === activeId ? (
          <p role="alert" className="text-sm font-bold text-red-300">
            {actionError.message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {actionError?.conflict ? (
        <p role="alert" className="text-sm font-bold text-red-300">
          {actionError.message}
        </p>
      ) : null}
      <GalaxyCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-white">📋 {t("portals:assignments.title")}</h1>
            <p className="text-sm text-slate-300">{t("portals:assignments.subtitle")}</p>
          </div>
          {isParent ? (
            <GalaxyButton variant="gold" onClick={() => setShowBuilder((v) => !v)}>
              {t("portals:assignments.createCustomBtn")}
            </GalaxyButton>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1.5">
            {(
              [
                ["ALL", t("portals:assignments.tabAll")],
                ["INCOMPLETE", t("portals:assignments.tabIncomplete")],
                ["COMPLETE", t("portals:assignments.tabComplete")],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusTab(k)}
                className={`min-h-11 rounded-xl px-3.5 text-xs font-bold cursor-pointer ${
                  statusTab === k ? "bg-[#6366F1] text-white" : "bg-[#1E2A55] text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={assignedBy}
            onChange={(e) => setAssignedBy(e.target.value)}
            aria-label={t("portals:assignments.assignedByFilter")}
            className="min-h-11 rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-xs font-semibold text-white"
          >
            <option value="ALL">{t("portals:assignments.assignedByAll")}</option>
            <option value="SYSTEM">{t("portals:assignments.assignedBySystem")}</option>
            <option value="PARENT">{t("portals:assignments.assignedByParent")}</option>
            <option value="TEACHER">{t("portals:assignments.assignedByTeacher")}</option>
          </select>
        </div>
      </GalaxyCard>

      {/* Parent Personalised Assignment Builder */}
      {isParent && showBuilder ? (
        <GalaxyCard className="border-amber-400/40 space-y-4">
          <div>
            <h2 className="text-lg font-extrabold text-[#FBBF24]">
              {t("portals:assignments.builderTitle")}
            </h2>
            <p className="text-xs text-slate-300">{t("portals:assignments.builderSubtitle")}</p>
            {linkedChild ? (
              <p className="text-xs font-bold text-cyan-200">
                {t("portals:assignments.assigningTo", {
                  name: linkedChild.firstName,
                  grade: linkedChild.grade,
                })}
              </p>
            ) : hasMissingInitialChild ? (
              <p role="alert" className="text-xs font-bold text-amber-200">
                {t("portals:assignments.requestedChildUnavailable")}
              </p>
            ) : childrenQuery.isError ? (
              <p role="alert" className="text-xs font-bold text-red-300">
                {t("portals:assignments.childLoadError")}
              </p>
            ) : null}
          </div>

          {children.length > 1 || hasMissingInitialChild ? (
            <div>
              <label className="block text-xs font-bold text-slate-200">
                {t("portals:assignments.childLabel")}
              </label>
              <select
                value={linkedChild?.studentId ?? ""}
                onChange={(e) => {
                  setSelectedChildId(e.target.value || null);
                  setTemplateSelection({ skillKey: initialSkillCode, edited: true, templates: [] });
                }}
                className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white sm:w-80"
              >
                {hasMissingInitialChild ? (
                  <option value="">{t("portals:assignments.selectChildPlaceholder")}</option>
                ) : null}
                {children.map((child) => (
                  <option key={child.studentId} value={child.studentId}>
                    {t("portals:assignments.childOption", {
                      name: child.firstName,
                      grade: child.grade,
                    })}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-200">
                {t("portals:assignments.titleLabel")}
              </label>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={t("portals:assignments.titlePlaceholder")}
                className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-200">
                {t("portals:assignments.dueDateLabel")}
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(skillsQuery.data?.skills ?? []).map((sk) => {
              const checked = selectedTemplates.includes(sk.templateCode);
              return (
                <label
                  key={sk.code}
                  className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/75 px-3 py-2 text-xs text-white cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setTemplateSelection({
                          skillKey: initialSkillCode,
                          edited: true,
                          templates: checked
                            ? selectedTemplates.filter((c) => c !== sk.templateCode)
                            : [...selectedTemplates, sk.templateCode],
                        })
                      }
                    />
                    <span className="font-semibold">{sk.name}</span>
                  </span>
                  <ProficiencyPill
                    tier={sk.proficiencyTier}
                    label={t(`common:proficiency.${sk.proficiencyTier.toLowerCase()}`)}
                    pct={sk.proficiencyPct}
                  />
                </label>
              );
            })}
          </div>

          {builderToast ? <p className="text-sm font-bold text-emerald-300">✓ {builderToast}</p> : null}
          {builderError ? (
            <p role="alert" className="text-sm font-bold text-red-300">
              {builderError}
            </p>
          ) : null}

          <GalaxyButton
            variant="gold"
            disabled={
              selectedTemplates.length === 0 ||
              !linkedChild?.studentId ||
              createMutation.isPending
            }
            onClick={() => createMutation.mutate()}
          >
            {t("portals:assignments.assignNow")} ({selectedTemplates.length})
          </GalaxyButton>
        </GalaxyCard>
      ) : null}

      {/* Student Assignment Cards */}
      {listQuery.isError ? (
        <GalaxyCard className="space-y-3 text-center">
          <p role="alert" className="text-sm font-bold text-red-300">
            {t("portals:assignments.loadError")}
          </p>
          <GalaxyButton variant="secondary" onClick={() => void listQuery.refetch()}>
            {t("common:common.retry")}
          </GalaxyButton>
        </GalaxyCard>
      ) : listQuery.isPending ? (
        <GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>
      ) : null}

      {listQuery.isSuccess && (listQuery.data?.assignments ?? []).length === 0 ? (
        <GalaxyCard className="space-y-4 text-center">
          {statusTab !== "ALL" || assignedBy !== "ALL" ? (
            <>
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold text-white">
                  {t("portals:assignments.emptyFilteredTitle")}
                </h2>
                <p className="text-sm text-slate-300">
                  {t("portals:assignments.emptyFilteredBody")}
                </p>
              </div>
              <GalaxyButton
                variant="secondary"
                onClick={() => {
                  setStatusTab("ALL");
                  setAssignedBy("ALL");
                }}
              >
                {t("portals:assignments.clearFilters")}
              </GalaxyButton>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold text-white">
                  {t("portals:assignments.emptyTitle")}
                </h2>
                <p className="text-sm text-slate-300">{t("portals:assignments.emptyBody")}</p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {portalMode === "parent" ? (
                  <>
                    {!childrenQuery.isError && children.length > 0 ? (
                      <GalaxyButton onClick={() => setShowBuilder(true)}>
                        {t("portals:assignments.createCustomBtn")}
                      </GalaxyButton>
                    ) : null}
                    <Link
                      to="/$locale/parent"
                      params={{ locale }}
                      className={galaxyButtonClass("secondary", "md")}
                    >
                      {t("portals:profile.openParentPortal")}
                    </Link>
                  </>
                ) : (
                  <>
                    <Link
                      to="/$locale/training"
                      params={{ locale }}
                      className={galaxyButtonClass("primary", "md")}
                    >
                      {t("portals:assignments.emptyTrainingCta")}
                    </Link>
                    <Link
                      to="/$locale/daily-orbit"
                      params={{ locale }}
                      className={galaxyButtonClass("secondary", "md")}
                    >
                      {t("portals:assignments.emptyDailyOrbitCta")}
                    </Link>
                  </>
                )}
              </div>
            </>
          )}
        </GalaxyCard>
      ) : null}

      <div className="space-y-3">
        {(listQuery.data?.assignments ?? []).map((item) => (
          <GalaxyCard key={item.id} className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold text-white">{item.title}</h2>
                <span className="rounded-lg bg-indigo-500/30 px-2 py-0.5 text-[11px] font-bold text-indigo-200">
                  {item.assignedByName}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                {t("portals:assignments.dueLabel", { date: item.dueDate })} • {item.completedCount}/
                {t("portals:assignments.questionShort", { count: item.questionCount })} •{" "}
                {t(`portals:assignments.statuses.${item.status}`)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <CurrencyPill kind="AC" value={`+${item.rewardAc}`} label="AC" />
              <GalaxyButton
                onClick={() => {
                  setActiveId(item.id);
                  setQIdx(1);
                  setActionError(null);
                }}
              >
                {t("portals:assignments.open")} →
              </GalaxyButton>
            </div>
          </GalaxyCard>
        ))}
      </div>
    </div>
  );
}
