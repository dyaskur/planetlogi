import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  Ticket,
} from "lucide-react";
import {
  ApiError,
  type HelpTicketDetailDTO,
  type HelpTicketSummaryDTO,
} from "@planetlogi/api-client";
import { normalizeLocale, type Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, galaxyButtonClass } from "@planetlogi/ui";
import { apiClient, useAuthStore } from "../../../store/authStore";

const MAX_REPLY_LENGTH = 1000;

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function clampToCodePoints(value: string, max: number): string {
  return Array.from(value).slice(0, max).join("");
}

function formatTicketDate(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "RESOLVED":
      return "border-emerald-400/35 bg-emerald-500/15 text-emerald-200";
    case "IN_REVIEW":
      return "border-cyan-400/35 bg-cyan-500/15 text-cyan-200";
    default:
      return "border-amber-400/35 bg-amber-500/15 text-amber-200";
  }
}

function listErrorKey(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "help.tickets.errors.unauthorized";
    if (err.status === 403) return "help.tickets.errors.forbidden";
    if (err.status === 404) return "help.tickets.errors.notFound";
    if (err.status === 400 || err.status === 422) return "help.tickets.errors.badRequest";
  }
  return "help.tickets.errors.generic";
}

function detailErrorKey(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "help.tickets.errors.unauthorized";
    if (err.status === 403) return "help.tickets.errors.forbidden";
    if (err.status === 404) return "help.tickets.errors.notFound";
  }
  return "help.tickets.detailError";
}

function replyErrorKey(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "help.tickets.replyErrors.unauthorized";
    if (err.status === 403) return "help.tickets.replyErrors.forbidden";
    if (err.status === 404) return "help.tickets.replyErrors.notFound";
    if (err.status === 429) return "help.tickets.replyErrors.tooMany";
    if (err.status === 400 || err.status === 422) return "help.tickets.replyErrors.badRequest";
  }
  return "help.tickets.replyErrors.generic";
}

export interface HelpTicketsPageProps {
  locale?: Locale;
}

export function HelpTicketsPage({ locale }: HelpTicketsPageProps = {}) {
  const user = useAuthStore((s) => s.user);
  return <HelpTicketsAccountView key={user?.id ?? "guest"} locale={locale} />;
}

function HelpTicketsAccountView({ locale }: HelpTicketsPageProps = {}) {
  const { t, i18n } = useTranslation(["portals", "common"]);
  const activeLocale = locale ?? normalizeLocale(i18n.language);
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const hydrationError = useAuthStore((s) => s.hydrationError);
  const hydrate = useAuthStore((s) => s.hydrate);
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [reopen, setReopen] = useState(true);
  const [validationErrorKey, setValidationErrorKey] = useState<string | null>(null);
  const [submitErrorKey, setSubmitErrorKey] = useState<string | null>(null);
  const [replySent, setReplySent] = useState(false);
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);
  const submitInFlightRef = useRef(false);
  const submitRequestIdRef = useRef(0);

  function localizedTicketMessage(message: string, reportReason?: string): string {
    const trimmed = message.trim();
    if (trimmed) return trimmed;
    if (reportReason) {
      return t(`help.tickets.reportReasons.${reportReason}`, { defaultValue: reportReason });
    }
    return t("help.tickets.messageUnavailable");
  }

  const userId = user?.id ?? "";
  const canLoad = Boolean(hydrated && user && userId);

  const ticketsQuery = useQuery({
    queryKey: ["help-tickets", userId, activeLocale],
    queryFn: () => apiClient.getHelpTickets(),
    enabled: canLoad,
  });
  const tickets = ticketsQuery.data?.tickets ?? [];
  const effectiveSelectedId =
    selectedId && tickets.some((ticket) => ticket.id === selectedId)
      ? selectedId
      : tickets[0]?.id ?? null;
  const effectiveSelectedIdRef = useRef<string | null>(effectiveSelectedId);
  useEffect(() => {
    effectiveSelectedIdRef.current = effectiveSelectedId;
  }, [effectiveSelectedId]);

  function selectTicket(id: string) {
    if (id === effectiveSelectedId) return;
    setSelectedId(id);
    setReplyText("");
    setReopen(true);
    setValidationErrorKey(null);
    setSubmitErrorKey(null);
    setReplySent(false);
  }

  const detailQuery = useQuery({
    queryKey: ["help-ticket-detail", userId, effectiveSelectedId, activeLocale],
    queryFn: () => apiClient.getHelpTicket(effectiveSelectedId!),
    enabled: canLoad && Boolean(effectiveSelectedId),
  });
  const detail = detailQuery.data;

  const replyMutation = useMutation({
    mutationFn: (payload: {
      requestId: number;
      ticketId: string;
      message: string;
      reopen: boolean;
      userId: string;
      locale: Locale;
    }) =>
      apiClient.replyHelpTicket(payload.ticketId, {
        message: payload.message,
        reopen: payload.reopen,
      }),
    onSuccess: (updated: HelpTicketDetailDTO, vars) => {
      if (useAuthStore.getState().user?.id !== vars.userId) return;
      queryClient.setQueryData(
        ["help-ticket-detail", vars.userId, updated.id, vars.locale],
        updated
      );
      void queryClient.invalidateQueries({ queryKey: ["help-tickets", vars.userId] });
      if (submitRequestIdRef.current !== vars.requestId) return;
      if (effectiveSelectedIdRef.current !== vars.ticketId) return;
      setReplyText("");
      setValidationErrorKey(null);
      setSubmitErrorKey(null);
      setReplySent(true);
    },
    onError: (err, vars) => {
      if (useAuthStore.getState().user?.id !== vars.userId) return;
      if (submitRequestIdRef.current !== vars.requestId) return;
      if (effectiveSelectedIdRef.current !== vars.ticketId) return;
      setReplySent(false);
      setSubmitErrorKey(replyErrorKey(err));
    },
    onSettled: (_data, _err, vars) => {
      if (vars && submitRequestIdRef.current === vars.requestId) {
        submitInFlightRef.current = false;
      }
    },
  });

  function handleReplySubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!effectiveSelectedId || submitInFlightRef.current || replyMutation.isPending) return;
    const trimmed = replyText.trim();
    if (codePointLength(trimmed) === 0) {
      setReplySent(false);
      setSubmitErrorKey(null);
      setValidationErrorKey("help.tickets.replyValidationRequired");
      replyInputRef.current?.focus();
      return;
    }
    if (codePointLength(trimmed) > MAX_REPLY_LENGTH) {
      setReplySent(false);
      setSubmitErrorKey(null);
      setValidationErrorKey("help.tickets.replyValidationTooLong");
      replyInputRef.current?.focus();
      return;
    }
    setValidationErrorKey(null);
    setSubmitErrorKey(null);
    setReplySent(false);
    submitInFlightRef.current = true;
    const requestId = submitRequestIdRef.current + 1;
    submitRequestIdRef.current = requestId;
    replyMutation.mutate({
      requestId,
      ticketId: effectiveSelectedId,
      message: trimmed,
      reopen,
      userId,
      locale: activeLocale,
    });
  }

  const selectedTicket = tickets.find((ticket) => ticket.id === effectiveSelectedId) ?? null;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-8">
      <GalaxyCard className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white break-words">
              <Ticket className="h-6 w-6 shrink-0 text-cyan-300" aria-hidden="true" />
              <span>{t("help.tickets.title")}</span>
            </h1>
            <p className="text-sm text-slate-300 break-words">{t("help.tickets.subtitle")}</p>
          </div>
          <Link
            to="/$locale/help"
            params={{ locale: activeLocale }}
            className={galaxyButtonClass("secondary", "md", "shrink-0 sm:whitespace-nowrap")}
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("help.tickets.backToHelp")}</span>
          </Link>
        </div>
        <div
          className="flex items-start gap-2.5 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-3 text-sm text-amber-100"
          data-testid="help-tickets-privacy-notice"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <p className="min-w-0 break-words">{t("help.feedback.privacyNotice")}</p>
        </div>
      </GalaxyCard>

      {!hydrated && hydrationError ? (
        <GalaxyCard className="space-y-3">
          <p role="alert" data-testid="help-tickets-session-error" className="text-sm font-semibold text-rose-200">
            {t("common:sessionError")}
          </p>
          <GalaxyButton variant="secondary" onClick={() => void hydrate()}>
            {t("common:sessionRetry")}
          </GalaxyButton>
        </GalaxyCard>
      ) : !hydrated ? (
        <GalaxyCard>
          <p className="text-sm text-slate-300">{t("help.tickets.loadingSession")}</p>
        </GalaxyCard>
      ) : !user ? (
        <GalaxyCard className="space-y-3" data-testid="help-tickets-guest">
          <p className="text-sm text-slate-200">{t("help.tickets.signInRequired")}</p>
          <Link
            to="/$locale/login"
            params={{ locale: activeLocale }}
            className={galaxyButtonClass("primary")}
          >
            {t("help.tickets.signInAction")}
          </Link>
        </GalaxyCard>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
          <section aria-label={t("help.tickets.listLabel")} className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-300">
                {t("help.tickets.listLabel")}
              </h2>
              <span className="text-xs font-semibold text-cyan-200">
                {t("help.tickets.ticketCount", { count: tickets.length })}
              </span>
            </div>

            {ticketsQuery.isLoading ? (
              <GalaxyCard>
                <p className="text-sm text-slate-300">{t("help.tickets.loadingList")}</p>
              </GalaxyCard>
            ) : null}

            {ticketsQuery.isError ? (
              <GalaxyCard className="space-y-3">
                <p role="alert" className="text-sm font-semibold text-rose-200">
                  {t("help.tickets.listError")}
                </p>
                <p className="text-xs text-slate-300">{t(listErrorKey(ticketsQuery.error))}</p>
                <GalaxyButton variant="secondary" onClick={() => void ticketsQuery.refetch()}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  {t("help.tickets.retry")}
                </GalaxyButton>
              </GalaxyCard>
            ) : null}

            {!ticketsQuery.isLoading && !ticketsQuery.isError && tickets.length === 0 ? (
              <GalaxyCard className="space-y-3">
                <h3 className="text-base font-extrabold text-white">{t("help.tickets.emptyTitle")}</h3>
                <p className="text-sm text-slate-300">{t("help.tickets.emptyBody")}</p>
                <Link
                  to="/$locale/help"
                  params={{ locale: activeLocale }}
                  hash="feedback"
                  className={galaxyButtonClass("primary")}
                >
                  {t("help.tickets.emptyAction")}
                </Link>
              </GalaxyCard>
            ) : null}

            <div className="space-y-2.5">
              {tickets.map((ticket: HelpTicketSummaryDTO) => {
                const selected = ticket.id === effectiveSelectedId;
                return (
                  <GalaxyCard
                    key={ticket.id}
                    className={`p-0 transition-colors ${selected ? "border-cyan-300/60" : ""}`}
                  >
                    <button
                      type="button"
                      onClick={() => selectTicket(ticket.id)}
                      aria-pressed={selected}
                      aria-label={t("help.tickets.selectTicket", { id: ticket.id })}
                      className="flex min-h-11 w-full flex-col gap-2 rounded-2xl px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-cyan-200">{ticket.id}</span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${statusBadgeClass(ticket.status)}`}
                        >
                          {t(`help.tickets.statuses.${ticket.status}`)}
                        </span>
                      </span>
                      <span className="text-xs font-semibold text-slate-300">
                        {t(`help.tickets.categories.${ticket.category}`)}
                      </span>
                      <span className="line-clamp-2 text-sm text-slate-200 break-words">
                        {localizedTicketMessage(ticket.message, ticket.reportReason)}
                      </span>
                      <span className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                        <span>{t("help.tickets.updatedLabel", { date: formatTicketDate(ticket.updatedAt, activeLocale) })}</span>
                        <span>{t("help.tickets.replyCount", { count: ticket.replyCount })}</span>
                      </span>
                    </button>
                  </GalaxyCard>
                );
              })}
            </div>
          </section>

          <section className="min-w-0" aria-live="polite">
            {!effectiveSelectedId ? null : detailQuery.isLoading ? (
              <GalaxyCard>
                <p className="text-sm text-slate-300">{t("help.tickets.loadingTicket")}</p>
              </GalaxyCard>
            ) : detailQuery.isError ? (
              <GalaxyCard className="space-y-3">
                <p role="alert" className="text-sm font-semibold text-rose-200">
                  {t("help.tickets.detailError")}
                </p>
                <p className="text-xs text-slate-300">{t(detailErrorKey(detailQuery.error))}</p>
                <GalaxyButton variant="secondary" onClick={() => void detailQuery.refetch()}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  {t("help.tickets.retry")}
                </GalaxyButton>
              </GalaxyCard>
            ) : detail ? (
              <GalaxyCard className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold text-white">
                      <span className="font-mono text-sm text-cyan-200">{detail.id}</span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusBadgeClass(detail.status)}`}
                      >
                        {t(`help.tickets.statuses.${detail.status}`)}
                      </span>
                    </h2>
                    <p className="text-xs font-semibold text-slate-300">
                      {t(`help.tickets.categories.${detail.category}`)} ·{" "}
                      {t("help.tickets.updatedLabel", { date: formatTicketDate(detail.updatedAt, activeLocale) })}
                    </p>
                  </div>
                  {selectedTicket ? (
                    <span className="text-xs text-slate-400">
                      {t("help.tickets.createdLabel", { date: formatTicketDate(selectedTicket.createdAt, activeLocale) })}
                    </span>
                  ) : null}
                </div>

                <div className="rounded-xl border border-indigo-400/25 bg-[#0B1026]/80 p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    {t("help.tickets.authorYou")}
                  </p>
                  <p className="mt-1.5 text-sm text-slate-100 break-words whitespace-pre-wrap">
                    {localizedTicketMessage(detail.message, detail.reportReason)}
                  </p>
                  <p className="mt-2 text-xs text-slate-400">{formatTicketDate(detail.createdAt, activeLocale)}</p>
                </div>

                <div className="space-y-2.5">
                  <h3 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-slate-300">
                    <MessageSquare className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
                    <span>{t("help.tickets.threadTitle")}</span>
                  </h3>
                  {detail.messages.filter((m) => m.visibility === "PUBLIC_REPLY").length === 0 ? (
                    <p className="text-sm text-slate-300">{t("help.tickets.noReplies")}</p>
                  ) : (
                    <ul className="space-y-2.5" data-testid="help-ticket-thread">
                      {detail.messages
                        .filter((m) => m.visibility === "PUBLIC_REPLY")
                        .map((message) => {
                          const isSupport = message.authorRole === "SUPPORT";
                          return (
                            <li
                              key={message.id}
                              className={`rounded-xl border px-3.5 py-3 ${
                                isSupport
                                  ? "border-cyan-400/30 bg-cyan-500/10"
                                  : "border-indigo-400/25 bg-white/5"
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-200">
                                  {isSupport ? t("help.tickets.authorSupport") : t("help.tickets.authorYou")}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  {formatTicketDate(message.createdAt, activeLocale)}
                                </span>
                              </div>
                              <p className="mt-1.5 text-sm text-slate-100 break-words whitespace-pre-wrap">
                                {message.body}
                              </p>
                            </li>
                          );
                        })}
                    </ul>
                  )}
                </div>

                <form onSubmit={handleReplySubmit} className="space-y-3 border-t border-indigo-400/20 pt-4" noValidate>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="help-ticket-reply"
                      className="block text-sm font-semibold text-slate-200"
                    >
                      {t("help.tickets.replyLabel")}
                    </label>
                    <textarea
                      ref={replyInputRef}
                      id="help-ticket-reply"
                      rows={4}
                      autoComplete="off"
                      value={replyText}
                      disabled={replyMutation.isPending}
                      onChange={(e) => {
                        setReplyText(clampToCodePoints(e.target.value, MAX_REPLY_LENGTH));
                        if (validationErrorKey) setValidationErrorKey(null);
                        if (submitErrorKey) setSubmitErrorKey(null);
                        if (replySent) setReplySent(false);
                      }}
                      placeholder={t("help.tickets.replyPlaceholder")}
                      aria-invalid={validationErrorKey ? true : undefined}
                      aria-describedby={validationErrorKey ? "help-ticket-reply-validation" : undefined}
                      className="min-h-28 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3 py-2.5 text-sm text-white placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:opacity-60"
                    />
                  </div>

                  {detail.status === "RESOLVED" ? (
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-100">
                      <input
                        type="checkbox"
                        checked={reopen}
                        onChange={(e) => setReopen(e.target.checked)}
                        className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-500"
                      />
                      <span className="min-w-0 space-y-0.5">
                        <span className="block font-bold">{t("help.tickets.reopenLabel")}</span>
                        <span className="block text-xs text-amber-200/90">{t("help.tickets.reopenHint")}</span>
                      </span>
                    </label>
                  ) : null}

                  {validationErrorKey ? (
                    <p
                      id="help-ticket-reply-validation"
                      role="alert"
                      className="text-sm font-semibold text-rose-300"
                    >
                      {validationErrorKey === "help.tickets.replyValidationTooLong"
                        ? t(validationErrorKey, { max: MAX_REPLY_LENGTH })
                        : t(validationErrorKey)}
                    </p>
                  ) : null}

                  {submitErrorKey ? (
                    <p
                      role="alert"
                      data-testid="help-ticket-reply-error"
                      className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2.5 text-sm font-semibold text-rose-200"
                    >
                      {t(submitErrorKey)}
                    </p>
                  ) : null}

                  {replySent ? (
                    <p
                      role="status"
                      data-testid="help-ticket-reply-success"
                      className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3 py-2.5 text-sm font-semibold text-emerald-200"
                    >
                      {t("help.tickets.replySuccess")}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-end gap-3">
                    <GalaxyButton
                      type="submit"
                      variant="primary"
                      disabled={replyMutation.isPending}
                      data-testid="help-ticket-reply-submit"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      {replyMutation.isPending
                        ? t("help.tickets.replySubmitting")
                        : t("help.tickets.replySubmit")}
                    </GalaxyButton>
                  </div>
                </form>
              </GalaxyCard>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
