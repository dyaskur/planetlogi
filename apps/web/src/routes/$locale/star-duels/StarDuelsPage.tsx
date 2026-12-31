import { useRef, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { BatteryCharging, History, Inbox, ShieldCheck, Swords, Users } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { ApiError, type DuelRecord, type OpponentProfile } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { AstroBuddyAvatar } from "../../../components/astro-buddy/AstroBuddyAvatar";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { AnswerFields } from "../../../components/question-player/AnswerFields";
import { AnswerReview } from "../../../components/question-player/AnswerReview";
import { QuestionStem } from "../../../components/question-player/QuestionStem";
import { apiClient, useAccountScope } from "../../../store/authStore";
import {
  clearDuelAnswers,
  isAnswered,
  loadDuelAnswers,
  saveDuelAnswers,
  type DuelAnswers,
} from "./duelAnswers";
import { parseStarDuelsSearch, type DuelTab } from "./duelTabs";

const OPPONENT_FILTERS = ["ALL", "CLASSMATE", "CREW"] as const;
type OpponentFilter = (typeof OPPONENT_FILTERS)[number];

/** What the student is asked to confirm, because it uses one energy cell. */
type PendingStart =
  | { kind: "start"; opponent: OpponentProfile | null }
  | { kind: "accept"; duel: DuelRecord };

function matchesFilter(opponent: OpponentProfile, filter: OpponentFilter): boolean {
  return (
    filter === "ALL" ||
    opponent.relation === filter ||
    (filter === "CREW" && opponent.crewmate === true)
  );
}

export function StarDuelsPage({ locale }: { locale: Locale }) {
  // Another child on the same device starts with an empty page.
  const account = useAccountScope();
  return <StarDuels key={account} account={account} locale={locale} />;
}

function StarDuels({ account, locale }: { account: string; locale: Locale }) {
  const { t } = useTranslation("social");
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { tab = "challenge" } = parseStarDuelsSearch(
    useSearch({ strict: false }) as Record<string, unknown>
  );

  const [filter, setFilter] = useState<OpponentFilter>("ALL");
  const [pendingStart, setPendingStart] = useState<PendingStart | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [activeDuel, setActiveDuel] = useState<DuelRecord | null>(null);
  const [answers, setAnswers] = useState<DuelAnswers>({});
  const [completedDuel, setCompletedDuel] = useState<DuelRecord | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const lobbyQuery = useQuery({
    queryKey: ["duels-lobby", account, locale],
    queryFn: () => apiClient.getDuelLobby(locale),
    retry: false,
  });

  function selectTab(next: DuelTab) {
    setErrMsg(null);
    void navigate({
      to: "/$locale/star-duels",
      params: { locale },
      search: next === "challenge" ? {} : { tab: next },
      replace: true,
    });
  }

  // Counts what was opened, so that a late review doesn't cover a duel opened since.
  const openedRef = useRef(0);

  function openDuel(duel: DuelRecord) {
    openedRef.current += 1;
    setErrMsg(null);
    setCompletedDuel(null);
    setAnswers(loadDuelAnswers(account, duel.id));
    setActiveDuel(duel);
  }

  function updateAnswer(duel: DuelRecord, idx: number, key: string, value: string) {
    const next = { ...answers, [idx]: { ...answers[idx], [key]: value } };
    setAnswers(next);
    saveDuelAnswers(account, duel.id, next);
  }

  function showStartError(error: Error) {
    const status = error instanceof ApiError ? error.status : undefined;
    const detail = error instanceof ApiError ? error.detail : undefined;
    setErrMsg(
      t(
        status === 429
          ? "duels.noEnergy"
          : status === 422 && detail === "no eligible opponent"
            ? "duels.noOpponent"
            : status === 422
              ? "duels.classmateLimit"
              : "duels.startError"
      )
    );
    void qc.invalidateQueries({ queryKey: ["duels-lobby"] });
  }

  const startMut = useMutation({
    mutationFn: (vars: { mode: "CLASSMATE" | "CREW" | "RANDOM"; opponentId?: string }) =>
      apiClient.startDuel(vars.mode, vars.opponentId, locale),
    onSuccess: (res) => {
      openDuel(res.duel);
      void qc.invalidateQueries({ queryKey: ["duels-lobby"] });
    },
    onError: showStartError,
  });

  const acceptMut = useMutation({
    mutationFn: (id: string) => apiClient.acceptDuel(id, locale),
    onSuccess: (duel) => {
      openDuel(duel);
      void qc.invalidateQueries({ queryKey: ["duels-lobby"] });
      void qc.invalidateQueries({ queryKey: ["shell-notifications"] });
    },
    onError: showStartError,
  });

  const submitMut = useMutation({
    mutationFn: (duel: DuelRecord) => {
      if (duel.rewardPending) return apiClient.submitDuel(duel.id, {}, locale);
      const payload: Record<number, Record<string, string>> = {};
      Object.entries(answers).forEach(([idx, fields]) => {
        const trimmed: Record<string, string> = {};
        Object.entries(fields).forEach(([key, val]) => {
          trimmed[key] = val.trim();
        });
        payload[Number(idx)] = trimmed;
      });
      return apiClient.submitDuel(duel.id, payload, locale);
    },
    onError: async () => {
      setErrMsg(t("duels.submitError"));
      await qc.invalidateQueries({ queryKey: ["duels-lobby"] });
    },
    onSuccess: (done, duel) => {
      clearDuelAnswers(account, duel.id);
      setErrMsg(null);
      setActiveDuel(null);
      setCompletedDuel(done);
      void qc.invalidateQueries({ queryKey: ["duels-lobby"] });
    },
  });

  const reviewMut = useMutation({
    mutationFn: (duel: DuelRecord) => apiClient.getDuelReview(duel.id, locale),
    onMutate: () => {
      setErrMsg(null);
      return openedRef.current;
    },
    onError: (_error, _duel, opened) => {
      if (opened === openedRef.current) setErrMsg(t("duels.reviewError"));
    },
    onSuccess: (review, duel, opened) => {
      if (opened !== openedRef.current) return;
      setCompletedDuel({ ...duel, reviewState: review.state, review: review.questions });
    },
  });

  function confirmStart() {
    if (!pendingStart) return;
    setPendingStart(null);
    setErrMsg(null);
    if (pendingStart.kind === "accept") {
      acceptMut.mutate(pendingStart.duel.id);
    } else {
      const { opponent } = pendingStart;
      startMut.mutate(
        opponent ? { mode: opponent.relation, opponentId: opponent.id } : { mode: "RANDOM" }
      );
    }
  }

  // Result Summary Screen
  if (completedDuel) {
    const resultMsg =
      completedDuel.outcome === "WIN"
        ? t("duels.resultWin", { sp: completedDuel.rewardSp })
        : completedDuel.outcome === "DRAW"
          ? t("duels.resultDraw", { sp: completedDuel.rewardSp })
          : t("duels.resultLoss", { sp: completedDuel.rewardSp });

    return (
      <div className="mx-auto max-w-xl">
        <GalaxyCard className="space-y-5 text-center py-8">
          <Swords className="mx-auto h-10 w-10 text-amber-300" />
          <h1 className="text-2xl font-extrabold text-white">{resultMsg}</h1>
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-2xl bg-indigo-500/20 p-4">
              <p className="text-xs font-bold text-slate-300">{t("duels.yourScore")}</p>
              <p className="text-3xl font-extrabold text-white planetlogi-tabular">
                {completedDuel.scoreUnavailable ? t("duels.scoreUnavailable") : `${completedDuel.playerScore} / 5`}
              </p>
            </div>
            <div className="rounded-2xl bg-cyan-500/20 p-4">
              <p className="text-xs font-bold text-slate-300">
                {t("duels.opponentScore", { name: completedDuel.opponent.maskedName })}
              </p>
              <p className="text-3xl font-extrabold text-white planetlogi-tabular">
                {completedDuel.opponentScore} / 5
              </p>
            </div>
          </div>
          <GalaxyButton onClick={() => setCompletedDuel(null)}>{t("duels.backToLobby")}</GalaxyButton>
          {completedDuel.reviewState === "WAITING" ? (
            <p className="text-sm text-cyan-100">
              {t("duels.reviewWaiting", { name: completedDuel.opponent.maskedName })}
            </p>
          ) : completedDuel.review?.length ? (
            <AnswerReview items={completedDuel.review} locale={locale} />
          ) : null}
        </GalaxyCard>
      </div>
    );
  }

  const pendingResult = activeDuel && lobbyQuery.data?.active?.find(
    (duel) => duel.id === activeDuel.id && duel.rewardPending
  );
  if (pendingResult) {
    return (
      <GalaxyCard className="space-y-4">
        {errMsg && <p role="alert">{errMsg}</p>}
        <GalaxyButton disabled={submitMut.isPending} onClick={() => submitMut.mutate(pendingResult)}>
          {t("duels.finishPending", { name: pendingResult.opponent.maskedName })}
        </GalaxyButton>
        <GalaxyButton variant="secondary" disabled={submitMut.isPending} onClick={() => setActiveDuel(null)}>
          {t("duels.backToLobby")}
        </GalaxyButton>
      </GalaxyCard>
    );
  }

  // Active 5-Question Duel Player
  if (activeDuel?.questions) {
    const total = activeDuel.questions.length;
    const answered = activeDuel.questions.filter((q, idx) => isAnswered(q, answers[idx])).length;
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
              {t("duels.vsLabel", { name: activeDuel.opponent.maskedName })}
            </p>
            <h1 className="text-2xl font-extrabold text-white">{t("duels.title")}</h1>
          </div>
          <GalaxyButton variant="secondary" disabled={submitMut.isPending} onClick={() => setActiveDuel(null)}>
            {t("duels.backToLobby")}
          </GalaxyButton>
        </div>

        <fieldset disabled={submitMut.isPending} className="min-w-0 space-y-3">
          {activeDuel.questions.map((q, idx) => (
            <GalaxyCard key={q.id} className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                {t("duels.questionProgress", { current: idx + 1, total: total })}
              </p>
              <QuestionStem question={q} className="text-base sm:text-lg font-bold text-white" />
              <AnswerFields
                question={q}
                idPrefix={`duel-ans-${idx}`}
                values={answers[idx] ?? {}}
                onChange={(key, value) => updateAnswer(activeDuel, idx, key, value)}
                labelFor={(part) =>
                  part.label
                    ? `${part.label} — ${t("duels.questionProgress", { current: idx + 1, total: total })}`
                    : t("duels.answerInput", { n: idx + 1 })
                }
              />
            </GalaxyCard>
          ))}
        </fieldset>

        {errMsg && <p role="alert" className="text-rose-200">{errMsg}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <GalaxyButton
            onClick={() => (answered < total ? setConfirmSubmit(true) : submitMut.mutate(activeDuel))}
            disabled={submitMut.isPending}
          >
            {t("duels.submitDuel")}
          </GalaxyButton>
          <p className="text-sm font-semibold text-slate-300 planetlogi-tabular">
            {t("duels.answeredCount", { answered, total })}
          </p>
        </div>
        <ConfirmDialog
          open={confirmSubmit}
          title={t("duels.confirmSubmitTitle")}
          description={t("duels.confirmSubmitBody", { empty: total - answered, total })}
          cancelLabel={t("duels.confirmSubmitBack")}
          confirmLabel={t("duels.confirmSubmitSend")}
          confirmVariant="primary"
          onCancel={() => setConfirmSubmit(false)}
          onConfirm={() => {
            setConfirmSubmit(false);
            submitMut.mutate(activeDuel);
          }}
        />
      </div>
    );
  }

  // Duel Lobby
  const lobby = lobbyQuery.data;
  if (lobbyQuery.isError) {
    return (
      <GalaxyCard className="space-y-4">
        <p role="alert">{t("duels.lobbyError")}</p>
        <GalaxyButton onClick={() => void lobbyQuery.refetch()}>{t("duels.retry")}</GalaxyButton>
      </GalaxyCard>
    );
  }
  if (!lobby) return <p role="status">{t("duels.loading")}</p>;
  const { energyLeft, energyMax } = lobby;
  const busy = startMut.isPending || acceptMut.isPending || submitMut.isPending;
  const opponents = lobby.opponents ?? [];
  const shownOpponents = opponents.filter((opp) => matchesFilter(opp, filter));
  // Id of the text on this page that says why a random duel can't start.
  const randomBlockedBy =
    energyLeft <= 0 ? "duels-no-energy" : opponents.length === 0 ? "duels-no-opponents" : undefined;
  const pendingName = (
    pendingStart?.kind === "accept" ? pendingStart.duel.opponent : pendingStart?.opponent
  )?.maskedName;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-white">{t("duels.title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("duels.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <GalaxyCard className="flex items-center gap-3 px-4 py-2.5 border-amber-400/35">
            <BatteryCharging className="h-6 w-6 text-amber-300" />
            <div>
              <p className="text-xs font-semibold text-slate-300">{t("duels.energyTitle")}</p>
              <div className="mt-1 flex items-center gap-1.5">
                {Array.from({ length: energyMax }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-3.5 w-7 rounded-full ${
                      i < energyLeft ? "bg-emerald-400 shadow shadow-emerald-400/60" : "bg-slate-700"
                    }`}
                  />
                ))}
                <span className="ml-1 text-xs font-bold text-white planetlogi-tabular">
                  {t("duels.energyLeft", { left: energyLeft, max: energyMax })}
                </span>
              </div>
            </div>
          </GalaxyCard>

          <Link
            to="/$locale/star-crew"
            params={{ locale }}
            className="flex min-h-11 items-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-4 text-sm font-bold text-cyan-200 hover:bg-cyan-500/25"
          >
            <Users className="h-4 w-4" /> {t("duels.manageCrew")}
          </Link>
        </div>
      </div>

      {errMsg ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-200">
          {errMsg}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {lobby.active?.map((duel) => (
          <GalaxyButton
            key={duel.id}
            disabled={busy}
            onClick={() => {
              setErrMsg(null);
              if (duel.rewardPending) submitMut.mutate(duel);
              else openDuel(duel);
            }}
          >
            {t(duel.rewardPending ? "duels.finishPending" : "duels.resume", { name: duel.opponent.maskedName })}
          </GalaxyButton>
        ))}
      </div>

      {/* Lobby Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "challenge", label: t("duels.tabs.challenge"), icon: Swords },
            { id: "incoming", label: t("duels.tabs.incoming", { count: lobby?.incoming.length ?? 0 }), icon: Inbox },
            { id: "history", label: t("duels.tabs.history"), icon: History },
            { id: "rules", label: t("duels.tabs.rules"), icon: ShieldCheck },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={tab === item.id}
              onClick={() => selectTab(item.id)}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold cursor-pointer ${
                tab === item.id ? "bg-[#6366F1] text-white" : "bg-[#1E2A55] text-slate-200"
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "challenge" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="group" aria-label={t("duels.filterLabel")} className="flex flex-wrap gap-2">
              {OPPONENT_FILTERS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={filter === option}
                  onClick={() => {
                    setErrMsg(null);
                    setFilter(option);
                  }}
                  className={`min-h-11 rounded-full border px-4 text-sm font-semibold cursor-pointer ${
                    filter === option
                      ? "border-cyan-300 bg-cyan-500/20 text-cyan-100"
                      : "border-indigo-400/25 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  {t(`duels.filters.${option}`)}
                </button>
              ))}
            </div>
            <GalaxyButton
              variant={randomBlockedBy ? "secondary" : "gold"}
              disabled={busy || randomBlockedBy !== undefined}
              aria-describedby={randomBlockedBy}
              onClick={() => setPendingStart({ kind: "start", opponent: null })}
            >
              {t("duels.randomDuel")}
            </GalaxyButton>
          </div>

          {energyLeft <= 0 ? (
            <p id="duels-no-energy" className="text-sm font-semibold text-amber-200">{t("duels.noEnergy")}</p>
          ) : null}

          {shownOpponents.length === 0 ? (
            <GalaxyCard className="space-y-3 py-8 text-center text-slate-300">
              <p id="duels-no-opponents">{t(`duels.noOpponents.${opponents.length === 0 ? "ALL" : filter}`)}</p>
              {filter === "CREW" ? (
                <Link
                  to="/$locale/star-crew"
                  params={{ locale }}
                  className="inline-flex min-h-11 items-center font-bold text-cyan-200 underline"
                >
                  {t("duels.manageCrew")}
                </Link>
              ) : null}
            </GalaxyCard>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shownOpponents.map((opp) => (
              <GalaxyCard key={opp.id} className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <AstroBuddyAvatar config={{ colorHex: opp.buddyColor, fullName: opp.buddyName }} size={56} />
                  <div>
                    <p className="font-bold text-white">{opp.maskedName}</p>
                    <p className="text-xs text-cyan-300">{opp.buddyName}</p>
                    <p className="text-xs text-slate-400">{opp.weeklySp} SP</p>
                  </div>
                </div>
                <GalaxyButton
                  disabled={energyLeft <= 0 || busy}
                  onClick={() => setPendingStart({ kind: "start", opponent: opp })}
                >
                  {t("duels.launchDuel")}
                </GalaxyButton>
              </GalaxyCard>
            ))}
          </div>
        </div>
      ) : null}

      {tab === "incoming" ? (
        <div className="space-y-3">
          {lobby?.incoming.length ? (
            lobby.incoming.map((inc) => (
              <GalaxyCard key={inc.id} className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-bold text-white">{inc.opponent.maskedName}</p>
                  <p className="text-xs text-slate-300">{inc.opponent.buddyName}</p>
                </div>
                <GalaxyButton
                  onClick={() => setPendingStart({ kind: "accept", duel: inc })}
                  disabled={energyLeft <= 0 || busy}
                >
                  {t("duels.acceptDuel")}
                </GalaxyButton>
              </GalaxyCard>
            ))
          ) : (
            <GalaxyCard className="py-8 text-center text-slate-300">{t("duels.noIncoming")}</GalaxyCard>
          )}
        </div>
      ) : null}

      {tab === "history" ? (
        <div className="space-y-3">
          {lobby?.history.length ? (
            lobby.history.map((h) => (
              <GalaxyCard key={h.id} className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-bold text-white">
                    {t("duels.vsLabel", { name: h.opponent.maskedName })} —{" "}
                    {t(`duels.outcome.${h.outcome}`)}
                  </p>
                  <p className="text-xs text-slate-300">
                    {h.scoreUnavailable ? t("duels.scoreUnavailable") : `${h.playerScore} - ${h.opponentScore}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {h.reviewState ? (
                    <GalaxyButton
                      variant="secondary"
                      disabled={reviewMut.isPending}
                      onClick={() => reviewMut.mutate(h)}
                    >
                      {t("duels.reviewOpen")}
                    </GalaxyButton>
                  ) : null}
                  <span className="rounded-lg bg-emerald-500/20 px-3 py-1 text-xs font-extrabold text-emerald-300">
                    +{h.rewardSp} SP
                  </span>
                </div>
              </GalaxyCard>
            ))
          ) : (
            <GalaxyCard className="py-8 text-center text-slate-300">{t("duels.noHistory")}</GalaxyCard>
          )}
        </div>
      ) : null}

      {tab === "rules" ? (
        <GalaxyCard className="space-y-2">
          {(lobby?.rules ?? []).map((rule, idx) => (
            <p key={idx} className="text-sm text-slate-200">
              • {rule}
            </p>
          ))}
        </GalaxyCard>
      ) : null}

      <ConfirmDialog
        open={pendingStart !== null}
        title={
          pendingName
            ? t("duels.confirmStartTitle", { name: pendingName })
            : t("duels.confirmRandomTitle")
        }
        description={t("duels.confirmStartBody", { left: energyLeft })}
        cancelLabel={t("duels.confirmStartBack")}
        confirmLabel={t("duels.confirmStartGo")}
        confirmVariant="primary"
        onCancel={() => setPendingStart(null)}
        onConfirm={confirmStart}
      />
    </div>
  );
}
