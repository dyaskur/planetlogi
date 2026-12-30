import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CalendarClock, Lock, Minus, Orbit, Sparkles, Star } from "lucide-react";
import { formatMonthYear, formatNumber, type Locale } from "@planetlogi/i18n";
import type { DailyBadgeCard } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient, useAccountScope } from "../../../store/authStore";

const TIER_CODES = ["TIER_0", "TIER_1", "TIER_2", "TIER_3", "TIER_4"] as const;

function tierTranslationKey(tierCode: string | undefined, tier: number): string {
  if (tierCode) return tierCode;
  return TIER_CODES[tier] ?? "TIER_0";
}

function tierClasses(tier: number): string {
  switch (tier) {
    case 4:
      return "border-cyan-300/60 bg-gradient-to-br from-fuchsia-600/35 via-indigo-600/35 to-cyan-500/35 shadow-lg shadow-cyan-500/20";
    case 3:
      return "border-amber-300/60 bg-gradient-to-br from-amber-500/30 to-yellow-700/30";
    case 2:
      return "border-slate-300/50 bg-gradient-to-br from-slate-400/25 to-slate-700/35";
    case 1:
      return "border-orange-400/50 bg-gradient-to-br from-orange-600/25 to-amber-900/35";
    default:
      return "border-indigo-400/20 bg-[#0B1026]/80 opacity-85";
  }
}

const TILE_CLASS =
  "min-h-40 rounded-2xl border p-3.5 transition-all duration-200 flex flex-col justify-between";
const PRESSABLE_CLASS =
  "hover:-translate-y-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]";

// The server decides each day's state in the student's timezone. This tile only
// draws it. While an older API without `state` is still running, a locked card
// falls through to a plain lock instead of a wrong "missed" text or a price.
function BadgeTile({
  card,
  locale,
  flipped,
  onFlip,
  onRecover,
}: {
  card: DailyBadgeCard;
  locale: Locale;
  flipped: boolean;
  onFlip: () => void;
  onRecover: () => void;
}) {
  const { t } = useTranslation("stories");
  const earned = card.tier > 0;

  let icon = <Lock className="h-4 w-4 text-slate-400" />;
  let body: ReactNode = null;
  if (earned) {
    icon = (
      <span className="flex items-center gap-0.5 text-amber-300">
        {Array.from({ length: card.tier }).map((_, i) => (
          <Star key={i} className="h-3.5 w-3.5 fill-amber-300" />
        ))}
      </span>
    );
    body = flipped ? (
      <div className="my-auto space-y-1">
        <p className="text-xs font-bold text-cyan-200">{card.triviaTitle}</p>
        <p className="text-xs leading-snug text-slate-100">{card.triviaFact}</p>
      </div>
    ) : (
      <div className="my-auto text-center space-y-1">
        <Sparkles className="mx-auto h-6 w-6 text-amber-200" />
        <p className="text-xs font-extrabold text-white">
          {t(`badges.tiers.${tierTranslationKey(card.tierCode, card.tier)}`)}
        </p>
        <p className="text-[11px] text-slate-300">{t("badges.flipHint")}</p>
      </div>
    );
  } else if (card.state === "RECOVERABLE" || card.state === "EXPIRED") {
    body = (
      <div className="my-auto text-center space-y-1.5">
        <p className="text-xs font-semibold text-slate-400">{t("badges.locked")}</p>
        {card.state === "RECOVERABLE" ? (
          <span className="inline-block rounded-lg bg-amber-500/20 px-2 py-1 text-[11px] font-bold text-amber-200">
            {t("badges.recoverAction", { cost: card.recoverCostAc })}
          </span>
        ) : null}
      </div>
    );
  } else if (card.state === "TODAY") {
    icon = <Orbit className="h-4 w-4 text-cyan-300" />;
    body = (
      <div className="my-auto text-center space-y-1.5">
        <p className="text-xs font-semibold text-slate-100">{t("badges.today")}</p>
        <span className="inline-block rounded-lg bg-cyan-500/20 px-2 py-1 text-[11px] font-bold text-cyan-200">
          {t("badges.todayAction")}
        </span>
      </div>
    );
  } else if (card.state === "NOT_STARTED") {
    icon = <Minus className="h-4 w-4 text-slate-400" />;
    body = (
      <p className="my-auto text-center text-xs font-semibold text-slate-300">
        {t("badges.notStarted")}
      </p>
    );
  } else if (card.state === "UPCOMING") {
    icon = <CalendarClock className="h-4 w-4 text-slate-400" />;
    body = (
      <p className="my-auto text-center text-xs font-semibold text-slate-300">
        {t("badges.upcoming")}
      </p>
    );
  }

  const content = (
    <>
      <div className="flex items-center justify-between">
        <span className="text-xs font-extrabold text-white planetlogi-tabular">
          #{card.dayOfMonth}
        </span>
        {icon}
      </div>
      {body}
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-300/80">
        {card.category}
      </p>
    </>
  );

  if (!earned && card.state === "TODAY") {
    return (
      <Link
        to="/$locale/daily-orbit"
        params={{ locale }}
        data-badge-date={card.date}
        className={`${TILE_CLASS} ${PRESSABLE_CLASS} border-cyan-300/60 bg-[#0B1026]/80`}
      >
        {content}
      </Link>
    );
  }

  const onPress = earned ? onFlip : card.state === "RECOVERABLE" ? onRecover : null;
  if (!onPress) {
    return (
      <div
        data-badge-date={card.date}
        className={`${TILE_CLASS} ${
          card.state === "UPCOMING" || card.state === "NOT_STARTED"
            ? "border-indigo-400/20 bg-[#0B1026]/80 opacity-60"
            : tierClasses(card.tier)
        }`}
      >
        {content}
      </div>
    );
  }
  return (
    <div
      data-badge-date={card.date}
      onClick={onPress}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPress();
        }
      }}
      className={`${TILE_CLASS} ${PRESSABLE_CLASS} ${tierClasses(card.tier)}`}
    >
      {content}
    </div>
  );
}

function RecoverDialog({
  card,
  locale,
  pending,
  onCancel,
  onConfirm,
}: {
  card: DailyBadgeCard;
  locale: Locale;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation("stories");
  const scope = useAccountScope();
  // Read the wallet again on every open: the stored user can be older than the
  // child's last purchase. If the read fails, the server still checks the balance.
  const walletQuery = useQuery({
    queryKey: ["profile-wallet", scope],
    queryFn: async () => (await apiClient.me()).user.astroCoins ?? 0,
    staleTime: 0,
    gcTime: 0,
  });
  const balance = walletQuery.data;
  const tooLow = balance !== undefined && balance < card.recoverCostAc;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="badge-recover-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <GalaxyCard className="max-w-md w-full space-y-4">
        <h2 id="badge-recover-title" className="text-xl font-extrabold text-white">
          {t("badges.recoverConfirmTitle")}
        </h2>
        <p className="text-sm text-slate-300">
          {t("badges.recoverConfirmBody", { date: card.date })}
        </p>
        <div aria-live="polite" className="space-y-1 text-sm font-semibold">
          <p className="text-cyan-200">
            {balance !== undefined
              ? t("badges.balance", { balance: formatNumber(balance, locale) })
              : walletQuery.isError
                ? t("badges.balanceError")
                : t("badges.balanceLoading")}
          </p>
          {tooLow ? (
            <p className="text-amber-200">
              {t("badges.notEnough", { cost: card.recoverCostAc })}
            </p>
          ) : null}
        </div>
        <div className="flex justify-end gap-2">
          <GalaxyButton variant="secondary" onClick={onCancel}>
            {t("badges.cancel")}
          </GalaxyButton>
          <GalaxyButton
            onClick={onConfirm}
            disabled={pending || walletQuery.isPending || tooLow}
          >
            {t("badges.recoverConfirm")}
          </GalaxyButton>
        </div>
      </GalaxyCard>
    </div>
  );
}

export function AchievementBadgesPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation("stories");
  const qc = useQueryClient();
  const [month, setMonth] = useState("");
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [recoverDate, setRecoverDate] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const calendarQuery = useQuery({
    queryKey: ["daily-badges", month, locale],
    queryFn: () => apiClient.getDailyBadgesCalendar(month, locale),
  });

  const recoverMut = useMutation({
    mutationFn: (date: string) => apiClient.recoverDailyBadge(date, locale),
    onSuccess: () => {
      setRecoverDate(null);
      setToast(t("badges.recoveredToast"));
      void qc.invalidateQueries({ queryKey: ["daily-badges"] });
    },
    onError: () => {
      setRecoverDate(null);
      setToast(t("badges.recoverError"));
      // The server refused, so the day's state on screen may be out of date.
      void qc.invalidateQueries({ queryKey: ["daily-badges"] });
    },
  });

  const cards = calendarQuery.data?.cards ?? [];
  const recoverCard = cards.find((c) => c.date === recoverDate && c.state === "RECOVERABLE");
  const currentUtcMonth = new Date().toISOString().slice(0, 7);
  const [initialServerMonth, setInitialServerMonth] = useState<string | null>(null);
  const serverMonth = !month ? cards[0]?.date.slice(0, 7) ?? null : null;
  if (serverMonth && initialServerMonth !== serverMonth) {
    setInitialServerMonth(serverMonth);
  }
  const activeMonth = month || cards[0]?.date.slice(0, 7) || currentUtcMonth;
  const anchorMonth = initialServerMonth && initialServerMonth > currentUtcMonth ? initialServerMonth : currentUtcMonth;
  const monthOptions = (() => {
    const match = /^(\d{4})-(\d{2})$/.exec(anchorMonth);
    const now = new Date();
    const baseYear = match ? Number(match[1]) : now.getUTCFullYear();
    const baseMonthIndex = match ? Number(match[2]) - 1 : now.getUTCMonth();
    const options: string[] = [];
    for (let i = 0; i < 24; i++) {
      const d = new Date(Date.UTC(baseYear, baseMonthIndex - i, 1));
      options.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
    }
    if (!options.includes(activeMonth)) {
      options.push(activeMonth);
    }
    return options;
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-white">{t("badges.title")}</h1>
          <p className="mt-1 text-sm text-slate-300">{t("badges.subtitle")}</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <span>{t("badges.monthLabel")}</span>
          <select
            value={activeMonth}
            onChange={(e) => setMonth(e.target.value)}
            className="min-h-11 rounded-xl border border-indigo-400/35 bg-[#131B3A] px-3 text-white"
          >
            {monthOptions.map((key) => (
              <option key={key} value={key}>
                {formatMonthYear(key, locale)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {toast ? (
        <div className="rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-4 py-2.5 text-sm font-semibold text-cyan-200">
          {toast}
        </div>
      ) : null}

      {calendarQuery.isError ? (
        <GalaxyCard className="space-y-4">
          <p role="alert" className="text-sm font-semibold text-rose-200">
            {t("badges.loadError")}
          </p>
          <GalaxyButton onClick={() => void calendarQuery.refetch()}>
            {t("badges.retry")}
          </GalaxyButton>
        </GalaxyCard>
      ) : calendarQuery.isPending ? (
        <p role="status" className="text-sm text-slate-300">
          {t("badges.loading")}
        </p>
      ) : (
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {cards.map((card) => (
          <BadgeTile
            key={card.date}
            card={card}
            locale={locale}
            flipped={Boolean(flipped[card.date])}
            onFlip={() => setFlipped((f) => ({ ...f, [card.date]: !f[card.date] }))}
            onRecover={() => setRecoverDate(card.date)}
          />
        ))}
      </div>
      )}

      {recoverCard ? (
        <RecoverDialog
          card={recoverCard}
          locale={locale}
          pending={recoverMut.isPending}
          onCancel={() => setRecoverDate(null)}
          onConfirm={() => recoverMut.mutate(recoverCard.date)}
        />
      ) : null}
    </div>
  );
}
