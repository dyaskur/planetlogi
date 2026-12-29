import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  ChevronUp,
  HelpCircle,
  MessageSquare,
  MessageSquarePlus,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { ApiError } from "@planetlogi/api-client";
import { normalizeLocale, type Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { buildAdminPortalUrl } from "../../../config/adminUrl";
import { apiClient, useAuthStore } from "../../../store/authStore";

type FaqGroup = "student" | "parent" | "teacher";
type FaqCategoryTab = "all" | FaqGroup;

type FaqItemKey =
  | "dailyOrbitHours"
  | "spAcRewards"
  | "changeQuestion"
  | "cryoShields"
  | "starDuelsEnergy"
  | "videoPlayback"
  | "brainGalaxyCap"
  | "languageSwitch"
  | "parentOtp"
  | "parentPrintQuizzes"
  | "parentPrivacy"
  | "teacherPrintQuizzes"
  | "teacherCsvSlips"
  | "teacherAssignments"
  | "teacherRollover";

interface FaqItemDef {
  id: FaqItemKey;
  group: FaqGroup;
}

const FAQ_GROUPS: readonly FaqGroup[] = ["student", "parent", "teacher"];
const FAQ_TABS: readonly FaqCategoryTab[] = ["all", "student", "parent", "teacher"];

const FAQ_ITEMS: readonly FaqItemDef[] = [
  { id: "dailyOrbitHours", group: "student" },
  { id: "spAcRewards", group: "student" },
  { id: "changeQuestion", group: "student" },
  { id: "cryoShields", group: "student" },
  { id: "starDuelsEnergy", group: "student" },
  { id: "videoPlayback", group: "student" },
  { id: "brainGalaxyCap", group: "parent" },
  { id: "languageSwitch", group: "parent" },
  { id: "parentOtp", group: "parent" },
  { id: "parentPrintQuizzes", group: "parent" },
  { id: "parentPrivacy", group: "parent" },
  { id: "teacherPrintQuizzes", group: "teacher" },
  { id: "teacherCsvSlips", group: "teacher" },
  { id: "teacherAssignments", group: "teacher" },
  { id: "teacherRollover", group: "teacher" },
];

type FeedbackCategoryKey =
  | "general"
  | "question"
  | "videoAudio"
  | "printing"
  | "accountSettings"
  | "other";

const FEEDBACK_CATEGORIES: readonly { key: FeedbackCategoryKey; defaultCode: string }[] = [
  { key: "general", defaultCode: "help-general" },
  { key: "question", defaultCode: "help-question" },
  { key: "videoAudio", defaultCode: "help-video-audio" },
  { key: "printing", defaultCode: "help-printing" },
  { key: "accountSettings", defaultCode: "help-account-settings" },
  { key: "other", defaultCode: "help-other" },
];

const MAX_FEEDBACK_LENGTH = 1000;
const MAX_CODE_LENGTH = 64;

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function clampToCodePoints(value: string, max: number): string {
  return Array.from(value).slice(0, max).join("");
}

interface ValidationError {
  key: string;
  values?: Record<string, number>;
}

interface CreatedTicketSummary {
  id: string;
  status: string;
  questionCode?: string;
}

function matchesQuery(haystack: string, rawQuery: string): boolean {
  const tokens = rawQuery
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;
  const lower = haystack.toLowerCase();
  return tokens.every((token) => lower.includes(token));
}

function getFeedbackErrorKey(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "help.feedback.errors.unauthorized";
    if (err.status === 403) return "help.feedback.errors.forbidden";
    if (err.status === 429) return "help.feedback.errors.tooMany";
    if (err.status === 400 || err.status === 422) return "help.feedback.errors.badRequest";
  }
  return "help.feedback.errors.generic";
}

interface FeedbackSectionProps {
  locale: Locale;
  isStaff: boolean;
}

function HelpFeedbackForm({ locale, isStaff }: FeedbackSectionProps) {
  const { t } = useTranslation(["portals", "common"]);
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<FeedbackCategoryKey>("general");
  const [customCode, setCustomCode] = useState("");
  const [localeOverride, setLocaleOverride] = useState<"en" | "id" | null>(null);
  const [message, setMessage] = useState("");
  const [validationError, setValidationError] = useState<ValidationError | null>(null);
  const [submitErrorKey, setSubmitErrorKey] = useState<string | null>(null);
  const [createdTicket, setCreatedTicket] = useState<CreatedTicketSummary | null>(null);

  const submitInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const messageInputRef = useRef<HTMLTextAreaElement | null>(null);
  const successRef = useRef<HTMLDivElement | null>(null);
  const shouldFocusMessageRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (createdTicket) {
      successRef.current?.focus();
    } else if (shouldFocusMessageRef.current) {
      shouldFocusMessageRef.current = false;
      messageInputRef.current?.focus();
    }
  }, [createdTicket]);

  const selectedLocale: "en" | "id" = localeOverride ?? locale;
  const defaultCode =
    FEEDBACK_CATEGORIES.find((c) => c.key === category)?.defaultCode ?? "help-general";
  const effectiveCode = customCode.trim() || defaultCode;

  const createTicketMutation = useMutation({
    mutationFn: async (payload: { locale: "en" | "id"; message: string; questionCode?: string }) => {
      if (isStaff && payload.questionCode) {
        const ticket = await apiClient.createCmsFeedback({
          questionCode: payload.questionCode,
          locale: payload.locale,
          message: payload.message,
        });
        return { id: ticket.id, status: ticket.status, questionCode: ticket.questionCode };
      }
      const receipt = await apiClient.submitHelpFeedback({
        locale: payload.locale,
        message: payload.message,
      });
      return { id: receipt.id, status: receipt.status };
    },
    onSuccess: (summary) => {
      void queryClient.invalidateQueries({ queryKey: ["help-tickets"] });
      if (isStaff) {
        void queryClient.invalidateQueries({ queryKey: ["admin-cms-overview"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-support-tickets"] });
      }
      if (!mountedRef.current) return;
      setCreatedTicket(summary);
      setCustomCode("");
      setMessage("");
      setValidationError(null);
      setSubmitErrorKey(null);
    },
    onError: (err) => {
      if (!mountedRef.current) return;
      setSubmitErrorKey(getFeedbackErrorKey(err));
    },
    onSettled: () => {
      submitInFlightRef.current = false;
    },
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitInFlightRef.current || createTicketMutation.isPending) return;

    const trimmedMessage = message.trim();
    if (codePointLength(trimmedMessage) === 0) {
      setSubmitErrorKey(null);
      setValidationError({ key: "help.feedback.validationMessageRequired" });
      messageInputRef.current?.focus();
      return;
    }
    if (codePointLength(trimmedMessage) > MAX_FEEDBACK_LENGTH) {
      setSubmitErrorKey(null);
      setValidationError({
        key: "help.feedback.validationMessageTooLong",
        values: { max: MAX_FEEDBACK_LENGTH },
      });
      messageInputRef.current?.focus();
      return;
    }

    setValidationError(null);
    setSubmitErrorKey(null);
    submitInFlightRef.current = true;
    createTicketMutation.mutate({
      locale: selectedLocale,
      message: trimmedMessage,
      questionCode: isStaff ? effectiveCode : undefined,
    });
  }

  if (createdTicket) {
    const statusLabel = t(`help.feedback.statusLabels.${createdTicket.status}`, {
      defaultValue: createdTicket.status,
    });
    return (
      <div
        ref={successRef}
        tabIndex={-1}
        role="status"
        data-testid="help-feedback-success"
        className="space-y-4 rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
      >
        <div className="space-y-1">
          <h3 className="text-base font-extrabold text-emerald-200">
            {t("help.feedback.successTitle")}
          </h3>
          <p className="break-words text-sm text-emerald-100/90">
            {isStaff && createdTicket.questionCode
              ? t("help.feedback.successBody", {
                  id: createdTicket.id,
                  status: statusLabel,
                  code: createdTicket.questionCode,
                })
              : t("help.feedback.successBodyReceipt", {
                  id: createdTicket.id,
                  status: statusLabel,
                })}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {isStaff ? (
            (() => {
              const adminPortalUrl = buildAdminPortalUrl(locale);
              return adminPortalUrl ? (
                <a href={adminPortalUrl} className={galaxyButtonClass("primary")}>
                  {t("help.feedback.openAdminCms")}
                </a>
              ) : (
                <Link
                  to="/$locale/admin"
                  params={{ locale }}
                  className={galaxyButtonClass("primary")}
                >
                  {t("help.feedback.openAdminCms")}
                </Link>
              );
            })()
          ) : null}
          <GalaxyButton
            variant="secondary"
            onClick={() => {
              shouldFocusMessageRef.current = true;
              setCreatedTicket(null);
              setSubmitErrorKey(null);
              setValidationError(null);
            }}
          >
            {t("help.feedback.sendAnother")}
          </GalaxyButton>
        </div>
      </div>
    );
  }

  const isSubmitting = createTicketMutation.isPending;

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {isStaff ? (
        <>
          <p className="text-xs font-semibold text-cyan-200/90">{t("help.feedback.staffFieldsHint")}</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label
                htmlFor="help-feedback-category"
                className="block text-sm font-semibold text-slate-200"
              >
                {t("help.feedback.categoryLabel")}
              </label>
              <div className="relative flex items-center">
                <select
                  id="help-feedback-category"
                  value={category}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setCategory(e.target.value as FeedbackCategoryKey);
                    if (submitErrorKey) setSubmitErrorKey(null);
                  }}
                  className="h-11 w-full appearance-none rounded-xl border border-indigo-400/35 bg-[#0B1026] pl-3 pr-10 py-2 text-sm text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:opacity-60"
                >
                  {FEEDBACK_CATEGORIES.map((cat) => (
                    <option key={cat.key} value={cat.key}>
                      {t(`help.feedback.categories.${cat.key}`)}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <label
                htmlFor="help-feedback-locale"
                className="block text-sm font-semibold text-slate-200"
              >
                {t("help.feedback.localeLabel")}
              </label>
              <div className="relative flex items-center">
                <select
                  id="help-feedback-locale"
                  value={selectedLocale}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setLocaleOverride(e.target.value === "id" ? "id" : "en");
                    if (submitErrorKey) setSubmitErrorKey(null);
                  }}
                  className="h-11 w-full appearance-none rounded-xl border border-indigo-400/35 bg-[#0B1026] pl-3 pr-10 py-2 text-sm text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:opacity-60"
                >
                  <option value="en">{t("common:language.en")}</option>
                  <option value="id">{t("common:language.id")}</option>
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
              </div>
            </div>
          </div>

          <div className="min-w-0 space-y-1.5">
            <label
              htmlFor="help-feedback-code"
              className="block text-sm font-semibold text-slate-200"
            >
              {t("help.feedback.questionCodeLabel")}
            </label>
            <input
              id="help-feedback-code"
              type="text"
              maxLength={MAX_CODE_LENGTH}
              autoComplete="off"
              value={customCode}
              disabled={isSubmitting}
              onChange={(e) => {
                setCustomCode(e.target.value);
                if (submitErrorKey) setSubmitErrorKey(null);
              }}
              placeholder={t("help.feedback.questionCodePlaceholder")}
              aria-describedby="help-feedback-code-hint"
              className="min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 py-2 text-sm text-white placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:opacity-60"
            />
            <p id="help-feedback-code-hint" className="text-xs text-slate-400 break-words">
              {t("help.feedback.questionCodeHint", { code: defaultCode })}
            </p>
          </div>
        </>
      ) : (
        <div className="min-w-0 space-y-1.5">
          <label
            htmlFor="help-feedback-locale"
            className="block text-sm font-semibold text-slate-200"
          >
            {t("help.feedback.localeLabel")}
          </label>
          <div className="relative flex max-w-xs items-center">
            <select
              id="help-feedback-locale"
              value={selectedLocale}
              disabled={isSubmitting}
              onChange={(e) => {
                setLocaleOverride(e.target.value === "id" ? "id" : "en");
                if (submitErrorKey) setSubmitErrorKey(null);
              }}
              className="h-11 w-full appearance-none rounded-xl border border-indigo-400/35 bg-[#0B1026] pl-3 pr-10 py-2 text-sm text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:opacity-60"
            >
              <option value="en">{t("common:language.en")}</option>
              <option value="id">{t("common:language.id")}</option>
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-3 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
          </div>
        </div>
      )}

      <div className="min-w-0 space-y-1.5">
        <label
          htmlFor="help-feedback-message"
          className="block text-sm font-semibold text-slate-200"
        >
          {t("help.feedback.messageLabel")}
        </label>
        <textarea
          ref={messageInputRef}
          id="help-feedback-message"
          rows={4}
          autoComplete="off"
          value={message}
          disabled={isSubmitting}
          onChange={(e) => {
            setMessage(clampToCodePoints(e.target.value, MAX_FEEDBACK_LENGTH));
            if (validationError) setValidationError(null);
            if (submitErrorKey) setSubmitErrorKey(null);
          }}
          placeholder={t("help.feedback.messagePlaceholder")}
          aria-invalid={validationError ? true : undefined}
          aria-describedby={validationError ? "help-feedback-validation" : undefined}
          className="min-h-28 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 py-2.5 text-sm text-white placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:opacity-60"
        />
        {validationError ? (
          <p id="help-feedback-validation" role="alert" className="text-sm font-semibold text-rose-300">
            {validationError.values
              ? t(validationError.key, validationError.values)
              : t(validationError.key)}
          </p>
        ) : null}
      </div>

      {submitErrorKey ? (
        <p
          role="alert"
          data-testid="help-feedback-error"
          className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2.5 text-sm font-semibold text-rose-200"
        >
          {t(submitErrorKey)}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <GalaxyButton
          type="submit"
          variant="primary"
          disabled={isSubmitting}
          data-testid="help-feedback-submit"
        >
          {isSubmitting ? t("help.feedback.submittingBtn") : t("help.feedback.submitBtn")}
        </GalaxyButton>
      </div>
    </form>
  );
}

export interface HelpPageProps {
  locale?: Locale;
}

export function HelpPage({ locale }: HelpPageProps = {}) {
  const { t, i18n } = useTranslation(["portals", "common"]);
  const activeLocale = locale ?? normalizeLocale(i18n.language);
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const hydrationError = useAuthStore((s) => s.hydrationError);
  const hydrate = useAuthStore((s) => s.hydrate);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<FaqCategoryTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState<Set<FaqItemKey>>(
    () => new Set<FaqItemKey>(["dailyOrbitHours"])
  );
  const [collapsedInSearch, setCollapsedInSearch] = useState<Set<FaqItemKey>>(() => new Set());

  useEffect(() => {
    let scrollTimer: number | undefined;
    function clearSearchState() {
      setSearchQuery("");
      setCollapsedInSearch(new Set());
    }
    function applyHash() {
      if (scrollTimer !== undefined) {
        window.clearTimeout(scrollTimer);
        scrollTimer = undefined;
      }
      const raw = window.location.hash.replace(/^#/, "");
      if (!raw || raw === "feedback") return;
      if (raw === "all" || raw === "topics" || raw === "faq") {
        setActiveTab("all");
        return;
      }
      const group = FAQ_GROUPS.find(
        (candidate) => candidate === raw || `help-${candidate}` === raw
      );
      if (group) {
        clearSearchState();
        setActiveTab(group);
        return;
      }
      const item = FAQ_ITEMS.find(
        (candidate) => candidate.id === raw || `faq-${candidate.id}` === raw
      );
      if (item) {
        clearSearchState();
        setActiveTab(item.group);
        setExpandedIds((prev) => new Set(prev).add(item.id));
        scrollTimer = window.setTimeout(() => {
          scrollTimer = undefined;
          const target = document.getElementById(item.id);
          if (target && typeof target.scrollIntoView === "function") {
            target.scrollIntoView({ block: "start" });
          }
        }, 0);
      }
    }
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => {
      window.removeEventListener("hashchange", applyHash);
      if (scrollTimer !== undefined) {
        window.clearTimeout(scrollTimer);
      }
    };
  }, []);

  const tabRefs = useRef<Record<FaqCategoryTab, HTMLButtonElement | null>>({
    all: null,
    student: null,
    parent: null,
    teacher: null,
  });

  const localizedItems = useMemo(
    () =>
      FAQ_ITEMS.map((item) => {
        const question = t(`help.items.${item.id}.q`);
        const answer = t(`help.items.${item.id}.a`);
        const keywords = t(`help.items.${item.id}.keywords`);
        return {
          ...item,
          question,
          answer,
          searchText: `${question} ${answer} ${keywords}`,
        };
      }),
    [t]
  );

  const matchedBySearch = useMemo(
    () => localizedItems.filter((item) => matchesQuery(item.searchText, searchQuery)),
    [localizedItems, searchQuery]
  );

  const countsByTab = useMemo(() => {
    const counts: Record<FaqCategoryTab, number> = {
      all: matchedBySearch.length,
      student: 0,
      parent: 0,
      teacher: 0,
    };
    for (const item of matchedBySearch) {
      counts[item.group] += 1;
    }
    return counts;
  }, [matchedBySearch]);

  const visibleGroups = useMemo(() => {
    const targetGroups = activeTab === "all" ? FAQ_GROUPS : [activeTab];
    return targetGroups
      .map((group) => ({
        group,
        items: matchedBySearch.filter((item) => item.group === group),
      }))
      .filter((entry) => entry.items.length > 0);
  }, [activeTab, matchedBySearch]);

  const visibleCount = countsByTab[activeTab];
  const hasSearch = searchQuery.trim().length > 0;

  function toggleFaq(id: FaqItemKey) {
    if (hasSearch) {
      setCollapsedInSearch((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      });
      return;
    }
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function updateSearch(value: string) {
    setSearchQuery(value);
    setCollapsedInSearch(new Set());
  }

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % FAQ_TABS.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + FAQ_TABS.length) % FAQ_TABS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = FAQ_TABS.length - 1;
    }
    if (nextIndex === null) return;
    e.preventDefault();
    const nextTab = FAQ_TABS[nextIndex]!;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  }

  const isStaff = user?.role === "ADMIN" || user?.role === "CONTENT_EDITOR";

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 pb-8">
      {/* Header & quick jump to feedback */}
      <GalaxyCard className="space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white break-words">
              <HelpCircle className="h-6 w-6 shrink-0 text-cyan-300" aria-hidden="true" />
              <span>{t("help.title")}</span>
            </h1>
            <p className="text-sm text-slate-300 break-words">{t("help.subtitle")}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Link className="inline-flex min-h-11 items-center font-bold text-cyan-300 hover:underline" to="/$locale/whats-new" params={{ locale: activeLocale }}>{t("common:nav.whatsNew")}</Link>
              <Link
                className="inline-flex min-h-11 items-center gap-1.5 font-bold text-cyan-300 hover:underline"
                to="/$locale/help/tickets"
                params={{ locale: activeLocale }}
                data-testid="help-track-tickets-link"
              >
                <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("help.trackTickets")}</span>
              </Link>
            </div>
          </div>
          <a
            href="#feedback"
            className={galaxyButtonClass("secondary", "md", "shrink-0 sm:whitespace-nowrap text-center")}
          >
            <MessageSquarePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("help.jumpToFeedback")}</span>
          </a>
        </div>

        {/* Search */}
        <div className="space-y-2">
          <label htmlFor="help-search" className="sr-only">
            {t("help.searchLabel")}
          </label>
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              id="help-search"
              type="search"
              value={searchQuery}
              onChange={(e) => updateSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && searchQuery) {
                  updateSearch("");
                }
              }}
              placeholder={t("help.searchPlaceholder")}
              className="min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] pl-10 pr-12 text-sm text-white placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label={t("help.clearSearch")}
                onClick={() => {
                  updateSearch("");
                  searchInputRef.current?.focus();
                }}
                className="absolute right-0.5 flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <p aria-live="polite" className="text-xs font-semibold text-cyan-200">
            {t("help.resultsCount", { count: visibleCount })}
          </p>
        </div>

        {/* Category Tabs */}
        <div
          role="tablist"
          aria-label={t("help.tabsLabel")}
          className="flex flex-wrap gap-2"
        >
          {FAQ_TABS.map((tab, idx) => {
            const selected = activeTab === tab;
            return (
              <button
                key={tab}
                ref={(el) => {
                  tabRefs.current[tab] = el;
                }}
                id={`help-tab-${tab}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="help-faq-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] cursor-pointer ${
                  selected
                    ? "border-cyan-300/70 bg-cyan-400/20 text-cyan-100"
                    : "border-indigo-400/25 bg-[#0B1026]/80 text-slate-200 hover:bg-white/10"
                }`}
              >
                <span>{t(`help.categories.${tab}`)}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    selected ? "bg-cyan-300/25 text-cyan-50" : "bg-white/10 text-slate-300"
                  }`}
                >
                  {countsByTab[tab]}
                </span>
              </button>
            );
          })}
        </div>
      </GalaxyCard>

      {/* FAQ Panel */}
      <div
        id="help-faq-panel"
        role="tabpanel"
        aria-labelledby={`help-tab-${activeTab}`}
        className="space-y-6"
      >
        {visibleGroups.length === 0 ? (
          <GalaxyCard className="space-y-3 text-center">
            <h2 className="text-lg font-extrabold text-white">{t("help.noResultsTitle")}</h2>
            <p className="text-sm text-slate-300">{t("help.noResultsBody")}</p>
            <div className="flex flex-wrap justify-center gap-3 pt-1">
              <GalaxyButton
                variant="secondary"
                onClick={() => {
                  updateSearch("");
                  setActiveTab("all");
                  searchInputRef.current?.focus();
                }}
              >
                {t("help.clearFilters")}
              </GalaxyButton>
              <a href="#feedback" className={galaxyButtonClass("primary")}>
                {t("help.jumpToFeedback")}
              </a>
            </div>
          </GalaxyCard>
        ) : (
          visibleGroups.map(({ group, items }) => (
            <section
              key={group}
              id={group}
              aria-labelledby={`help-group-heading-${group}`}
              className="scroll-mt-24 space-y-3"
            >
              <span id={`help-${group}`} className="sr-only" aria-hidden="true" />
              <div className="px-1">
                <h2
                  id={`help-group-heading-${group}`}
                  className="text-lg font-extrabold text-cyan-200"
                >
                  {t(`help.categories.${group}`)}
                </h2>
                <p className="text-sm text-slate-300">
                  {t(`help.groupDescriptions.${group}`)}
                </p>
              </div>
              <div className="space-y-2.5">
                {items.map((item) => {
                  const isOpen = hasSearch
                    ? !collapsedInSearch.has(item.id)
                    : expandedIds.has(item.id);
                  const panelId = `faq-answer-${item.id}`;
                  const buttonId = `faq-question-${item.id}`;
                  return (
                    <GalaxyCard key={item.id} id={item.id} className="scroll-mt-24 p-0">
                      <span id={`faq-${item.id}`} className="sr-only" aria-hidden="true" />
                      <h3>
                        <button
                          id={buttonId}
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={isOpen ? panelId : undefined}
                          onClick={() => toggleFaq(item.id)}
                          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-5 py-3.5 text-left text-sm font-bold text-white transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] sm:text-base cursor-pointer"
                        >
                          <span className="min-w-0 break-words">{item.question}</span>
                          {isOpen ? (
                            <ChevronUp
                              className="h-5 w-5 shrink-0 text-cyan-300"
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronDown
                              className="h-5 w-5 shrink-0 text-slate-400"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      </h3>
                      {isOpen ? (
                        <div
                          id={panelId}
                          role="region"
                          aria-labelledby={buttonId}
                          className="border-t border-indigo-400/15 px-5 py-3.5 text-sm leading-relaxed text-slate-200 break-words"
                        >
                          {item.answer}
                        </div>
                      ) : null}
                    </GalaxyCard>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {/* Feedback / Report a Problem Section */}
      <section
        id="feedback"
        tabIndex={-1}
        aria-labelledby="help-feedback-heading"
        className="scroll-mt-24 focus:outline-none"
      >
        <GalaxyCard className="space-y-4">
          <div className="space-y-1">
            <h2
              id="help-feedback-heading"
              className="flex items-center gap-2 text-xl font-extrabold text-white break-words"
            >
              <MessageSquarePlus className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
              <span>{t("help.feedback.title")}</span>
            </h2>
            <p className="text-sm text-slate-300 break-words">{t("help.feedback.subtitle")}</p>
          </div>

          <div
            data-testid="help-privacy-notice"
            className="flex items-start gap-2.5 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-3 text-sm text-amber-100"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <p className="min-w-0 break-words">{t("help.feedback.privacyNotice")}</p>
          </div>

          {!hydrated && hydrationError ? (
            <div
              data-testid="help-feedback-session-error"
              className="space-y-3 rounded-xl border border-rose-400/40 bg-rose-500/10 p-4"
            >
              <p role="alert" className="text-sm font-semibold text-rose-200">
                {t("common:sessionError")}
              </p>
              <GalaxyButton variant="secondary" onClick={() => void hydrate()}>
                {t("common:sessionRetry")}
              </GalaxyButton>
            </div>
          ) : !hydrated ? (
            <p className="text-sm text-slate-300">{t("help.feedback.loadingSession")}</p>
          ) : !user ? (
            <div
              data-testid="help-feedback-guest"
              className="space-y-3 rounded-xl border border-indigo-400/25 bg-[#0B1026]/80 p-4"
            >
              <p className="text-sm text-slate-200">{t("help.feedback.signInRequired")}</p>
              <Link
                to="/$locale/login"
                params={{ locale: activeLocale }}
                className={galaxyButtonClass("primary")}
              >
                {t("help.feedback.signInAction")}
              </Link>
            </div>
          ) : (
            <HelpFeedbackForm key={user.id} locale={activeLocale} isStaff={isStaff} />
          )}
        </GalaxyCard>
      </section>
    </div>
  );
}
