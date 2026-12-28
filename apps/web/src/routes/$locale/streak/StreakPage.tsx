import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Bell, ChevronLeft, ChevronRight, Circle, Flame, Shield, Snowflake } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import type { StreakCalendarDay } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient, useAuthStore } from "../../../store/authStore";

const PET_EMOJIS = ["🥚", "✨", "🐣", "🦊", "🔥🦅"] as const;
const FALLBACK_TIME_ZONE = "Asia/Jakarta";

const STATUS_LABEL_KEYS: Record<StreakCalendarDay["status"], string> = {
  COMPLETED: "streak.statusCompleted",
  FROZEN: "streak.statusFrozen",
  MISSED: "streak.statusMissed",
};

const STATUS_CELL_STYLES: Record<StreakCalendarDay["status"], string> = {
  COMPLETED: "border-orange-400/50 bg-orange-500/15",
  FROZEN: "border-cyan-400/50 bg-cyan-500/15",
  MISSED: "border-slate-500/40 bg-slate-800/60",
};

function resolveTimeZone(timeZone?: string): string {
  if (!timeZone) return FALLBACK_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format();
    return timeZone;
  } catch {
    return FALLBACK_TIME_ZONE;
  }
}

function toLocalDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: "year" | "month" | "day") =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function parseMonthKey(monthKey: string): { year: number; monthIndex: number } {
  const [yearPart, monthPart] = monthKey.split("-");
  const year = Number(yearPart);
  const month = Number(monthPart);
  return {
    year,
    monthIndex: Math.min(11, Math.max(0, (Number.isFinite(month) ? month : 1) - 1)),
  };
}

function formatMonthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

function shiftMonth(monthKey: string, delta: number): string {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const shifted = new Date(Date.UTC(year, monthIndex + delta, 1));
  return formatMonthKey(shifted.getUTCFullYear(), shifted.getUTCMonth());
}

interface CalendarCell {
  date: string | null;
  day: number | null;
}

function buildCalendarCells(monthKey: string): CalendarCell[] {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const leadingEmpty = (firstWeekday + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const totalCells = Math.ceil((leadingEmpty + daysInMonth) / 7) * 7;
  const month = formatMonthKey(year, monthIndex);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < leadingEmpty; i += 1) {
    cells.push({ date: null, day: null });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ date: `${month}-${String(day).padStart(2, "0")}`, day });
  }
  while (cells.length < totalCells) {
    cells.push({ date: null, day: null });
  }
  return cells;
}

function weekdayHeadings(intlLocale: string): string[] {
  const formatter = new Intl.DateTimeFormat(intlLocale, { weekday: "short", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, index) =>
    formatter.format(new Date(Date.UTC(2024, 0, 1 + index)))
  );
}

function DayStatusIcon({ status }: { status: StreakCalendarDay["status"] }) {
  if (status === "COMPLETED") {
    return <Flame className="h-3.5 w-3.5 text-orange-300 sm:h-4 sm:w-4" aria-hidden="true" />;
  }
  if (status === "FROZEN") {
    return <Snowflake className="h-3.5 w-3.5 text-cyan-300 sm:h-4 sm:w-4" aria-hidden="true" />;
  }
  return <Circle className="h-3.5 w-3.5 text-slate-400 sm:h-4 sm:w-4" aria-hidden="true" />;
}

export function StreakPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation("daily-orbit");
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const timeZone = resolveTimeZone(user?.timezone);
  const todayDate = toLocalDateKey(new Date(), timeZone);
  const [monthKey, setMonthKey] = useState(() => toLocalDateKey(new Date(), timeZone).slice(0, 7));

  const statusQuery = useQuery({
    queryKey: ["streak-status"],
    queryFn: () => apiClient.getStreakStatus(),
  });

  const calQuery = useQuery({
    queryKey: ["streak-calendar", monthKey],
    queryFn: () => apiClient.getStreakCalendar(monthKey),
  });

  const reminderMutation = useMutation({
    mutationFn: (enabled: boolean) => apiClient.setStreakReminder(enabled, "19:00"),
    onSuccess: (next) => {
      queryClient.setQueryData(["streak-status"], next);
    },
  });

  const status = statusQuery.data;
  if (statusQuery.isError || !status) {
    return (
      <GalaxyCard className="mx-auto max-w-xl space-y-4 text-center">
        {statusQuery.isError ? (
          <>
            <p role="alert" className="text-sm font-semibold text-rose-200">
              {t("streak.loadError")}
            </p>
            <GalaxyButton onClick={() => void statusQuery.refetch()}>
              {t("streak.retry")}
            </GalaxyButton>
          </>
        ) : (
          <p role="status" className="text-sm font-semibold text-slate-300">
            {t("streak.loading")}
          </p>
        )}
      </GalaxyCard>
    );
  }
  const intlLocale = locale === "id" ? "id-ID" : "en-US";
  const { year, monthIndex } = parseMonthKey(monthKey);
  const monthTitle = new Intl.DateTimeFormat(intlLocale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthIndex, 1)));
  const weekdays = weekdayHeadings(intlLocale);
  const calendarCells = buildCalendarCells(monthKey);
  const fullDateFormatter = new Intl.DateTimeFormat(intlLocale, {
    dateStyle: "full",
    timeZone: "UTC",
  });
  const monthDays = (calQuery.data?.days ?? []).filter((day) =>
    day.date.startsWith(`${monthKey}-`)
  );
  const daysByDate = new Map(monthDays.map((day) => [day.date, day.status]));

  const petEmoji = PET_EMOJIS[Math.min(4, Math.max(0, status.novaPetStage - 1))];
  const pct = Math.min(
    100,
    Math.round((status.todayCorrectCount / Math.max(1, status.dailyMilestoneTarget)) * 100)
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Nova Pet Growth Tracker */}
        <GalaxyCard className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-extrabold text-white">{t("streak.title")}</h1>
              <p className="mt-1 text-sm text-slate-300">{t("streak.subtitle")}</p>
            </div>
            <span className="text-5xl" aria-hidden="true">
              {petEmoji}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/20 border border-orange-400/40 px-4 py-1.5 text-base font-extrabold text-orange-300">
              <Flame className="h-5 w-5 text-[#F97316]" aria-hidden="true" />
              {t("streak.currentDays", { count: status.currentStreak })}
            </span>
            <span className="text-xs font-semibold text-slate-300">
              {t("streak.longestDays", { count: status.longestStreak })}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold text-cyan-200">
              <span>
                {t("streak.todayProgress", {
                  current: status.todayCorrectCount,
                  target: status.dailyMilestoneTarget,
                })}
              </span>
              <span>{t("streak.petStage", { stage: status.novaPetStage })}</span>
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-[#0B1026]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#F97316] to-[#FBBF24] transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          <GalaxyButton
            variant={status.reminderEnabled ? "secondary" : "primary"}
            onClick={() => reminderMutation.mutate(!status.reminderEnabled)}
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            <span>
              {status.reminderEnabled
                ? t("streak.reminderOn", { time: status.reminderTimeLocal ?? "19:00" })
                : t("streak.reminderOff")}
            </span>
          </GalaxyButton>
        </GalaxyCard>

        {/* Cryo Shields Panel */}
        <GalaxyCard className="space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="h-6 w-6 text-[#22D3EE]" aria-hidden="true" />
            <h2 className="text-xl font-extrabold text-white">{t("streak.cryoTitle")}</h2>
          </div>
          <p className="text-sm text-slate-300">{t("streak.cryoDesc")}</p>
          <div className="flex items-center gap-3 pt-2">
            {[1, 2, 3].map((slot) => {
              const filled = slot <= status.cryoShields;
              return (
                <div
                  key={slot}
                  className={`flex h-20 flex-1 flex-col items-center justify-center rounded-2xl border-2 text-2xl ${
                    filled
                      ? "border-[#22D3EE] bg-cyan-400/15 text-cyan-200"
                      : "border-slate-700 bg-[#0B1026] text-slate-600"
                  }`}
                >
                  <span aria-hidden="true">❄️</span>
                  <span className="mt-1 text-[11px] font-bold uppercase">
                    {filled ? t("streak.shieldActive") : t("streak.shieldEmpty")}
                  </span>
                </div>
              );
            })}
          </div>
        </GalaxyCard>
      </div>

      {/* Monthly Orbit Calendar */}
      <GalaxyCard className="space-y-4">
        <h2 className="text-lg font-extrabold text-white">{t("streak.calendarTitle")}</h2>
        {calQuery.isError ? (
          <div role="alert" className="space-y-3">
            <p className="text-sm font-semibold text-rose-200">{t("streak.calendarError")}</p>
            <GalaxyButton onClick={() => void calQuery.refetch()}>{t("streak.retry")}</GalaxyButton>
          </div>
        ) : calQuery.isPending ? (
          <p role="status" className="text-sm text-slate-300">
            {t("streak.calendarLoading")}
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label={t("streak.previousMonth")}
                onClick={() => setMonthKey((current) => shiftMonth(current, -1))}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-indigo-300/25 bg-[#1E2A55] text-slate-100 cursor-pointer hover:bg-[#2A3A73] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <h3
                className="text-center text-base font-extrabold text-white sm:text-lg"
                aria-live="polite"
              >
                {monthTitle}
              </h3>
              <button
                type="button"
                aria-label={t("streak.nextMonth")}
                onClick={() => setMonthKey((current) => shiftMonth(current, 1))}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-indigo-300/25 bg-[#1E2A55] text-slate-100 cursor-pointer hover:bg-[#2A3A73] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {daysByDate.size === 0 ? (
              <p role="status" className="text-sm text-slate-300">
                {t("streak.calendarEmpty")}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <div
                className="grid grid-cols-7 gap-1 sm:gap-1.5"
                data-calendar-weekdays
              >
                {weekdays.map((weekday) => (
              <div
                key={weekday}
                className="text-center text-[10px] font-bold uppercase tracking-wide text-cyan-200 sm:text-xs"
              >
                {weekday}
              </div>
            ))}
          </div>
          <div
            className="grid grid-cols-7 gap-1 sm:gap-1.5"
            data-calendar-grid
            role="list"
            aria-label={monthTitle}
          >
            {calendarCells.map((cell, index) => {
              if (!cell.date || cell.day === null) {
                return (
                  <div
                    key={`empty-${index}`}
                    data-empty="true"
                    aria-hidden="true"
                    className="min-h-14 rounded-xl border border-transparent sm:min-h-16"
                  />
                );
              }
              const dayStatus = daysByDate.get(cell.date);
              const isToday = cell.date === todayDate;
              const dateLabel = fullDateFormatter.format(new Date(`${cell.date}T00:00:00Z`));
              const statusText = dayStatus ? t(STATUS_LABEL_KEYS[dayStatus]) : "";
              const ariaLabel = [dateLabel, isToday ? t("streak.today") : "", statusText]
                .filter(Boolean)
                .join(", ");
              return (
                <div
                  key={cell.date}
                  role="listitem"
                  data-date={cell.date}
                  aria-label={ariaLabel}
                  aria-current={isToday ? "date" : undefined}
                  className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border p-1 text-center sm:min-h-16 ${
                    isToday
                      ? "ring-2 ring-amber-300 ring-offset-2 ring-offset-[#131B3A]"
                      : ""
                  } ${
                    dayStatus
                      ? STATUS_CELL_STYLES[dayStatus]
                      : "border-indigo-400/15 bg-[#1E2A55]/60"
                  }`}
                >
                  <span
                    className={`text-xs font-bold sm:text-sm ${
                      isToday
                        ? "text-amber-200"
                        : dayStatus
                          ? "text-white"
                          : "text-slate-300"
                    }`}
                  >
                    {cell.day}
                  </span>
                  {dayStatus ? <DayStatusIcon status={dayStatus} /> : null}
                  {dayStatus ? <span className="sr-only">{statusText}</span> : null}
                  {isToday ? <span className="sr-only">{t("streak.today")}</span> : null}
                  {isToday ? (
                    <span className="h-1 w-1 rounded-full bg-amber-300" aria-hidden="true" />
                  ) : null}
                </div>
              );
            })}
          </div>
            </div>
          </>
        )}
      </GalaxyCard>
    </div>
  );
}
