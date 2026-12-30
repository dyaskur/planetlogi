import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Target } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatDateRange, formatDayMonth, type Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient, useAccountScope } from "../../../store/authStore";

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

export function WeeklyGoalCard({
  locale,
  compact = false,
}: {
  locale: Locale;
  compact?: boolean;
}) {
  const { t } = useTranslation("dashboard");
  const account = useAccountScope();
  const queryClient = useQueryClient();

  const goalQuery = useQuery({
    queryKey: ["weekly-goal", account],
    queryFn: () => apiClient.getWeeklyGoal(),
    retry: false,
  });

  const [editing, setEditing] = useState(false);
  const [goalType, setGoalType] = useState<"QUESTIONS" | "ACTIVE_DAYS">("QUESTIONS");
  const [targetInput, setTargetInput] = useState("30");
  const [validationError, setValidationError] = useState<string | null>(null);

  const updateMutation = useMutation({
    mutationFn: (vars: { goalType: "QUESTIONS" | "ACTIVE_DAYS"; targetValue: number }) =>
      apiClient.updateWeeklyGoal(vars),
    onSuccess: (updated) => {
      queryClient.setQueryData(["weekly-goal", account], updated);
      setEditing(false);
      setValidationError(null);
    },
    onError: () => {
      setValidationError(t("weeklyGoal.saveError"));
    },
  });

  function openEditor() {
    if (goalQuery.data) {
      setGoalType(goalQuery.data.goalType);
      setTargetInput(String(goalQuery.data.targetValue));
    }
    setValidationError(null);
    setEditing(true);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Number.parseInt(targetInput, 10);
    if (goalType === "QUESTIONS") {
      if (!Number.isInteger(parsed) || parsed < 5 || parsed > 500) {
        setValidationError(t("weeklyGoal.validationQuestions"));
        return;
      }
    } else if (!Number.isInteger(parsed) || parsed < 1 || parsed > 7) {
      setValidationError(t("weeklyGoal.validationDays"));
      return;
    }
    setValidationError(null);
    updateMutation.mutate({ goalType, targetValue: parsed });
  }

  const goal = goalQuery.data;

  return (
    <GalaxyCard className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Target className="h-5 w-5 text-[#22D3EE]" aria-hidden="true" />
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-200">
            {t("weeklyGoal.title")}
          </h2>
        </div>
        {goal && !editing ? (
          <button
            type="button"
            onClick={openEditor}
            className="min-h-11 rounded-xl border border-indigo-400/30 bg-[#1E2A55] px-3 text-xs font-bold text-cyan-200 hover:bg-[#2A3A73] cursor-pointer"
          >
            {t("weeklyGoal.editBtn")}
          </button>
        ) : null}
      </div>

      {goalQuery.isPending ? (
        <div className="h-16 animate-pulse rounded-xl bg-[#1E2A55]/60" />
      ) : goalQuery.isError || !goal ? (
        <p className="text-xs text-slate-400">{t("weeklyGoal.loadError")}</p>
      ) : editing ? (
        <form onSubmit={handleSave} className="space-y-3">
          <div className="space-y-1.5">
            <span className="block text-xs font-bold text-slate-300">
              {t("weeklyGoal.goalTypeLabel")}
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(["QUESTIONS", "ACTIVE_DAYS"] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => {
                    setGoalType(type);
                    setTargetInput(type === "QUESTIONS" ? "30" : "5");
                    setValidationError(null);
                  }}
                  className={`min-h-11 rounded-xl border px-2 text-xs font-bold cursor-pointer ${
                    goalType === type
                      ? "border-[#22D3EE] bg-[#6366F1]/30 text-white"
                      : "border-indigo-400/20 bg-[#0B1026] text-slate-300"
                  }`}
                >
                  {type === "QUESTIONS"
                    ? t("weeklyGoal.typeQuestions")
                    : t("weeklyGoal.typeActiveDays")}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1 text-xs font-bold text-slate-300">
            <span>{t("weeklyGoal.targetLabel")}</span>
            <input
              type="number"
              min={goalType === "QUESTIONS" ? 5 : 1}
              max={goalType === "QUESTIONS" ? 500 : 7}
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] px-3 text-sm font-bold text-white focus:border-[#22D3EE] focus:outline-none"
            />
          </label>

          {validationError ? (
            <p role="alert" className="text-xs font-bold text-red-300">
              {validationError}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <GalaxyButton type="submit" className="min-h-11" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? t("weeklyGoal.savingBtn") : t("weeklyGoal.saveBtn")}
            </GalaxyButton>
            <GalaxyButton
              type="button"
              variant="secondary"
              className="min-h-11"
              onClick={() => {
                setEditing(false);
                setValidationError(null);
              }}
            >
              {t("weeklyGoal.cancelBtn")}
            </GalaxyButton>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-extrabold text-white planetlogi-tabular">
              {goal.goalType === "QUESTIONS"
                ? t("weeklyGoal.progressQuestions", {
                    current: goal.currentValue,
                    target: goal.targetValue,
                  })
                : t("weeklyGoal.progressDays", {
                    current: goal.currentValue,
                    target: goal.targetValue,
                  })}
            </span>
            {goal.isCompleted ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-bold text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {t("weeklyGoal.completedBadge")}
              </span>
            ) : (
              <span className="font-bold text-cyan-200 planetlogi-tabular">
                {goal.progressPct}%
              </span>
            )}
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#0B1026]">
            <div
              className={`h-full rounded-full transition-all ${
                goal.isCompleted
                  ? "bg-emerald-400"
                  : "bg-gradient-to-r from-[#22D3EE] to-[#6366F1]"
              }`}
              style={{ width: `${Math.min(100, Math.max(0, goal.progressPct))}%` }}
            />
          </div>

          {!compact ? (
            <>
              <div className="grid grid-cols-7 gap-1 pt-0.5">
                {goal.days.map((day, idx) => (
                  <div
                    key={day.date}
                    title={`${formatDayMonth(day.date, locale)}: ${day.questionsSolved}`}
                    className={`flex h-9 flex-col items-center justify-center rounded-lg border text-[10px] font-bold planetlogi-tabular ${
                      day.active
                        ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
                        : "border-indigo-400/15 bg-[#0B1026]/60 text-slate-400"
                    }`}
                  >
                    <span>{t(`weeklyGoal.dayNames.${DAY_KEYS[idx]!}`)}</span>
                    <span>{day.questionsSolved}</span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-300 planetlogi-tabular">
                <span>{t("weeklyGoal.sourceDailyOrbit", { count: goal.dailyOrbitQuestions })}</span>
                <span>{t("weeklyGoal.sourceTraining", { count: goal.trainingQuestions })}</span>
                <span>{t("weeklyGoal.sourceSpeedDrill", { count: goal.speedDrillQuestions })}</span>
              </div>

              <p className="text-[11px] text-slate-400">{t("weeklyGoal.countsNote")}</p>
              <p className="text-[11px] text-slate-400">
                {formatDateRange(goal.weekStartDate, goal.weekEndDate, locale)}
              </p>

              <Link
                to="/$locale/training"
                params={{ locale }}
                className="inline-flex min-h-11 items-center text-xs font-bold text-cyan-300 hover:underline"
              >
                {t("weeklyGoal.practiceLink")} →
              </Link>
            </>
          ) : (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-300 planetlogi-tabular">
              <span>{t("weeklyGoal.sourceDailyOrbit", { count: goal.dailyOrbitQuestions })}</span>
              <span>{t("weeklyGoal.sourceTraining", { count: goal.trainingQuestions })}</span>
              <span>{t("weeklyGoal.sourceSpeedDrill", { count: goal.speedDrillQuestions })}</span>
            </div>
          )}
        </div>
      )}
    </GalaxyCard>
  );
}
