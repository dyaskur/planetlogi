import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Clock, PlayCircle, RefreshCw, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient, useAccountScope } from "../../../store/authStore";
import { buildAcademySearch } from "./practiceContext";

export function ReviewQueueCard({
  locale,
  onPractice,
  practicePending = false,
}: {
  locale: Locale;
  onPractice: (skillCode: string) => void;
  practicePending?: boolean;
}) {
  const { t } = useTranslation(["training", "common"]);
  const account = useAccountScope();
  const queueQuery = useQuery({
    queryKey: ["training-review-queue", account, locale],
    queryFn: () => apiClient.getReviewQueue(locale),
    retry: false,
  });
  const queue = queueQuery.data;

  return (
    <GalaxyCard className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-[#22D3EE]" aria-hidden="true" />
          <h2
            id="training-review-queue-heading"
            className="text-sm font-extrabold uppercase tracking-wider text-slate-200"
          >
            {t("training:reviewQueue.title")}
          </h2>
        </div>
        {queue && queue.dueCount > 0 ? (
          <span className="rounded-full bg-indigo-500/20 px-3 py-1 text-xs font-bold text-cyan-200 planetlogi-tabular">
            {t("training:reviewQueue.dueCount", { count: queue.dueCount })}
          </span>
        ) : null}
      </div>

      {queueQuery.isPending ? (
        <div className="h-14 animate-pulse rounded-xl bg-[#1E2A55]/60" />
      ) : queueQuery.isError ? (
        <div className="space-y-2.5 rounded-xl border border-red-400/30 bg-red-500/10 p-3">
          <p role="alert" className="text-xs font-bold text-red-200">
            {t("training:reviewQueue.loadError")}
          </p>
          <GalaxyButton
            variant="secondary"
            className="min-h-11 min-w-11"
            disabled={queueQuery.isFetching}
            onClick={() => {
              void queueQuery.refetch();
            }}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>{t("common:common.retry")}</span>
          </GalaxyButton>
        </div>
      ) : !queue || queue.skills.length === 0 ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/50 px-3 py-2.5 text-xs font-semibold text-slate-300"
        >
          <Sparkles className="h-4 w-4 text-cyan-300" aria-hidden="true" />
          <span>{t("training:reviewQueue.empty")}</span>
        </p>
      ) : (
        <ul className="space-y-2" aria-labelledby="training-review-queue-heading">
          {queue.skills.map((item) => (
            <li
              key={item.skillCode}
              data-review-skill={item.skillCode}
              className="flex flex-col gap-2.5 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/70 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold text-white">{item.skillName}</p>
                <p className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-300">
                  <span>{t("training:gradeSelector", { grade: item.grade })}</span>
                  <span aria-hidden="true">•</span>
                  <span>
                    {item.overdueDays > 0
                      ? t("training:reviewQueue.overdue", { count: item.overdueDays })
                      : t("training:reviewQueue.dueToday")}
                  </span>
                  {item.openMistakeRefs.length > 0 ? (
                    <>
                      <span aria-hidden="true">•</span>
                      <span className="text-amber-200">
                        {t("training:reviewQueue.openMistakes", {
                          count: item.openMistakeRefs.length,
                        })}
                      </span>
                    </>
                  ) : null}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {item.lessonCode ? (
                  <Link
                    to="/$locale/academy"
                    params={{ locale }}
                    search={buildAcademySearch({
                      grade: item.grade,
                      lesson: item.lessonCode,
                      skill: item.skillCode,
                    })}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-cyan-400/40 bg-[#0B1026]/80 px-3 text-xs font-bold text-cyan-200 hover:bg-cyan-500/15"
                  >
                    <PlayCircle className="h-4 w-4" aria-hidden="true" />
                    <span>{t("training:tutorialBtn")}</span>
                  </Link>
                ) : null}
                <GalaxyButton
                  className="min-h-11 min-w-11"
                  disabled={practicePending}
                  onClick={() => onPractice(item.skillCode)}
                >
                  {t("training:practiceBtn")}
                </GalaxyButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </GalaxyCard>
  );
}
