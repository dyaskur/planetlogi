import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Flame, Sparkles } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { ApiError, type RenderedQuestion } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { AnswerFields } from "../../../components/question-player/AnswerFields";
import { QuestionStem } from "../../../components/question-player/QuestionStem";
import { apiClient } from "../../../store/authStore";

export function EventsPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation("social");
  const qc = useQueryClient();

  const [meteorSess, setMeteorSess] = useState<{ sessionId: string; questions: RenderedQuestion[] } | null>(null);
  const [meteorAnswers, setMeteorAnswers] = useState<Record<number, Record<string, string>>>({});
  const [meteorResult, setMeteorResult] = useState<{ correct: number; total: number; rewardSp: number } | null>(null);
  const [meteorError, setMeteorError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [creatorToast, setCreatorToast] = useState(false);
  const [creatorError, setCreatorError] = useState<string | null>(null);

  function meteorErrorMessage(err: unknown, fallbackKey: "events.sundayStartError" | "events.sundaySubmitError"): string {
    if (err instanceof ApiError) {
      if (err.status === 403) return t("events.sundayClosedError");
      if (err.status === 409) return t("events.sundayAlreadyDoneError");
    }
    return t(fallbackKey);
  }

  const hubQuery = useQuery({
    queryKey: ["events-hub", locale],
    queryFn: () => apiClient.getEventsHub(locale),
  });

  const startMeteorMut = useMutation({
    mutationFn: () => apiClient.startSundayMeteor(locale),
    onMutate: () => setMeteorError(null),
    onSuccess: (s) => {
      setMeteorSess(s);
      setMeteorAnswers({});
      setMeteorResult(null);
      setMeteorError(null);
    },
    onError: (err) => {
      setMeteorError(meteorErrorMessage(err, "events.sundayStartError"));
    },
  });

  const submitMeteorMut = useMutation({
    mutationFn: () => {
      const payload: Record<number, Record<string, string>> = {};
      Object.entries(meteorAnswers).forEach(([idx, fields]) => {
        payload[Number(idx)] = Object.fromEntries(
          Object.entries(fields).map(([key, value]) => [key, value.trim()])
        );
      });
      return apiClient.submitSundayMeteor(meteorSess!.sessionId, payload, locale);
    },
    onMutate: () => setMeteorError(null),
    onSuccess: (res) => {
      setMeteorSess(null);
      setMeteorResult(res);
      setMeteorError(null);
      void qc.invalidateQueries({ queryKey: ["shell-notifications"] });
    },
    onError: (err) => {
      setMeteorError(meteorErrorMessage(err, "events.sundaySubmitError"));
    },
  });

  const creatorMut = useMutation({
    mutationFn: () => apiClient.submitCreatorChallenge(title, summary, locale),
    onMutate: () => {
      setCreatorToast(false);
      setCreatorError(null);
    },
    onSuccess: () => {
      setTitle("");
      setSummary("");
      setCreatorToast(true);
      setCreatorError(null);
      void qc.invalidateQueries({ queryKey: ["events-hub"] });
    },
    onError: () => {
      setCreatorToast(false);
      setCreatorError(t("events.creatorSubmitError"));
    },
  });

  const hub = hubQuery.data;

  if (hubQuery.isError || !hub) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold text-white">{t("events.title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("events.subtitle")}</p>
        </div>
        <GalaxyCard className="space-y-4">
          {hubQuery.isError ? (
            <>
              <p role="alert" className="text-sm font-semibold text-rose-200">
                {t("events.loadError")}
              </p>
              <GalaxyButton onClick={() => void hubQuery.refetch()}>
                {t("events.retry")}
              </GalaxyButton>
            </>
          ) : (
            <p role="status" className="text-sm font-semibold text-slate-300">
              {t("events.loading")}
            </p>
          )}
        </GalaxyCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-white">{t("events.title")}</h1>
        <p className="mt-1 text-sm text-slate-300">{t("events.subtitle")}</p>
      </div>

      {/* Sunday Meteor Challenge */}
      <GalaxyCard className="space-y-4 border-orange-400/30">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-500/20 text-orange-300">
              <Flame className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-xl font-extrabold text-white">{t("events.sundayTitle")}</h2>
              <p className="text-xs text-slate-300">{hub.sundayWindowNotice}</p>
            </div>
          </div>
          <span
            className={`rounded-lg px-3 py-1 text-xs font-extrabold ${
              hub.sundayMeteorOpen
                ? "bg-orange-500/20 text-orange-200"
                : "bg-slate-700/60 text-slate-200"
            }`}
          >
            {hub.sundayMeteorOpen ? t("events.sundayOpen") : t("events.sundayClosed")}
          </span>
        </div>

        {meteorError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-400/40 bg-rose-500/10 p-3.5 text-sm font-semibold text-rose-200"
          >
            {meteorError}
          </div>
        ) : null}

        {meteorResult ? (
          <div className="rounded-xl bg-emerald-500/20 p-4 text-sm font-bold text-emerald-200">
            {t("events.sundayDone", {
              correct: meteorResult.correct,
              total: meteorResult.total,
              sp: meteorResult.rewardSp,
            })}
          </div>
        ) : null}

        {meteorSess ? (
          <div className="space-y-3">
            {meteorSess.questions.map((q, idx) => (
              <div key={q.id} className="rounded-xl bg-[#0B1026] p-3.5 space-y-2">
                <QuestionStem
                  question={q}
                  lead={`#${idx + 1}. `}
                  className="text-base font-bold text-white"
                />
                <AnswerFields
                  question={q}
                  idPrefix={`meteor-ans-${idx}`}
                  values={meteorAnswers[idx] ?? {}}
                  onChange={(key, value) =>
                    setMeteorAnswers((a) => ({ ...a, [idx]: { ...a[idx], [key]: value } }))
                  }
                  labelFor={(part) =>
                    part.label
                      ? `${part.label} — ${t("events.sundayAnswerInput", { n: idx + 1 })}`
                      : t("events.sundayAnswerInput", { n: idx + 1 })
                  }
                />
              </div>
            ))}
            <GalaxyButton onClick={() => submitMeteorMut.mutate()} disabled={submitMeteorMut.isPending}>
              {t("events.sundaySubmit")}
            </GalaxyButton>
          </div>
        ) : hub.sundayMeteorOpen ? (
          <GalaxyButton onClick={() => startMeteorMut.mutate()} disabled={startMeteorMut.isPending}>
            ☄️ {t("events.sundayStart")}
          </GalaxyButton>
        ) : (
          <GalaxyButton variant="secondary" disabled>
            {t("events.sundayOpensAt")}
          </GalaxyButton>
        )}
      </GalaxyCard>

      {/* Quarterly Creator Challenge */}
      <div className="grid gap-6 lg:grid-cols-2">
        <GalaxyCard className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-cyan-300" /> {t("events.creatorTitle")}
            </h2>
            <span className="rounded-lg bg-cyan-500/20 px-2.5 py-1 text-xs font-bold text-cyan-200">
              {t("events.creatorQuarter", { quarter: hub.creatorQuarter })}
            </span>
          </div>
          <p className="text-sm text-cyan-100">{hub.creatorTheme}</p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (title.trim().length >= 3 && summary.trim().length >= 10) {
                creatorMut.mutate();
              }
            }}
            className="space-y-3"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-slate-300">
              {t("events.creatorFormTitle")}
            </p>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("events.creatorTitlePlaceholder")}
              className="min-h-11 w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] px-3.5 text-sm text-white"
              required
              minLength={3}
            />
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t("events.creatorSummaryPlaceholder")}
              rows={3}
              className="w-full rounded-xl border border-indigo-400/35 bg-[#0B1026] p-3.5 text-sm text-white"
              required
              minLength={10}
            />
            <GalaxyButton type="submit" disabled={creatorMut.isPending}>
              {t("events.creatorSubmit")}
            </GalaxyButton>
            {creatorError ? (
              <p role="alert" className="text-sm font-semibold text-rose-200">
                {creatorError}
              </p>
            ) : null}
            {creatorToast ? (
              <p className="text-sm font-bold text-emerald-300">{t("events.creatorSubmitted")}</p>
            ) : null}
          </form>
        </GalaxyCard>

        <GalaxyCard className="space-y-3">
          <h2 className="text-xl font-extrabold text-white">{t("events.creatorGallery")}</h2>
          <div className="space-y-3">
            {(hub.creatorEntries ?? []).map((entry) => (
              <div
                key={entry.id}
                className="rounded-2xl border border-indigo-400/20 bg-[#0B1026]/80 p-4 space-y-1"
              >
                <div className="flex items-center justify-between">
                  <p className="font-bold text-white">{entry.title}</p>
                  <span className="text-xs font-semibold text-cyan-300">
                    {entry.authorMask} • G{entry.grade}
                  </span>
                </div>
                <p className="text-sm text-slate-300">{entry.summary}</p>
              </div>
            ))}
          </div>
        </GalaxyCard>
      </div>
    </div>
  );
}
