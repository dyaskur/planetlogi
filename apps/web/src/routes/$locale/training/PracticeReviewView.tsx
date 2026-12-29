import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bookmark, CheckCircle2, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import { GalaxyButton, GalaxyCard, StarRating } from "@planetlogi/ui";
import { answerText, formatAnswerForLocale } from "../../../components/question-player/answerText";
import { QuestionStem } from "../../../components/question-player/QuestionStem";
import { apiClient } from "../../../store/authStore";

export function PracticeReviewView({
  locale,
  sessionId,
  onBackToSkills,
  onResumeQuestion,
}: {
  locale: Locale;
  sessionId: string;
  onBackToSkills: () => void;
  onResumeQuestion?: (questionIndex: number) => void;
}) {
  const { t } = useTranslation(["training", "player", "common"]);
  const [filter, setFilter] = useState<"ALL" | "FLAGGED">("ALL");

  const reviewQuery = useQuery({
    queryKey: ["training-session-review", sessionId, locale],
    queryFn: () => apiClient.getPracticeReview(sessionId, locale),
  });

  if (reviewQuery.isPending) {
    return (
      <GalaxyCard className="p-6 text-center text-sm text-slate-300">
        {t("common:common.loading")}
      </GalaxyCard>
    );
  }

  if (reviewQuery.isError || !reviewQuery.data) {
    return (
      <GalaxyCard className="space-y-3 text-center">
        <p role="alert" className="text-sm font-bold text-red-300">
          {t("training:loadError")}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <GalaxyButton
            variant="secondary"
            className="min-h-11"
            onClick={() => void reviewQuery.refetch()}
          >
            {t("common:common.retry")}
          </GalaxyButton>
          <GalaxyButton className="min-h-11" onClick={onBackToSkills}>
            {t("training:backToSkills")}
          </GalaxyButton>
        </div>
      </GalaxyCard>
    );
  }

  const review = reviewQuery.data;
  const flaggedCount = review.bookmarkedIndexes.length;
  const items =
    filter === "FLAGGED" ? review.items.filter((item) => item.bookmarked) : review.items;

  return (
    <div className="space-y-4">
      <GalaxyCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase text-cyan-300">{review.skillName}</p>
            <h2 className="text-xl font-extrabold text-white">
              {t("training:bookmark.reviewTitle")}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <StarRating
              stars={review.starsEarned as 0 | 1 | 2 | 3}
              label={t("common:a11y.stars", { stars: review.starsEarned })}
            />
            <span className="rounded-full bg-indigo-500/25 px-3 py-1 text-xs font-bold text-cyan-200 planetlogi-tabular">
              {review.correct} / {review.totalQuestions}
            </span>
            <GalaxyButton variant="secondary" className="min-h-11" onClick={onBackToSkills}>
              {t("training:backToSkills")}
            </GalaxyButton>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setFilter("ALL")}
            className={`min-h-11 rounded-xl px-4 text-xs font-bold cursor-pointer ${
              filter === "ALL"
                ? "bg-[#22D3EE] text-slate-950"
                : "bg-[#1E2A55] text-slate-200 hover:bg-[#2A3A73]"
            }`}
          >
            {t("training:bookmark.filterAll", { count: review.items.length })}
          </button>
          <button
            type="button"
            onClick={() => setFilter("FLAGGED")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-xs font-bold cursor-pointer ${
              filter === "FLAGGED"
                ? "bg-amber-400 text-slate-950"
                : "bg-[#1E2A55] text-amber-200 hover:bg-[#2A3A73]"
            }`}
          >
            <Bookmark className="h-4 w-4" aria-hidden="true" />
            <span>{t("training:bookmark.filterFlagged", { count: flaggedCount })}</span>
          </button>
        </div>
      </GalaxyCard>

      {items.length === 0 ? (
        <GalaxyCard className="p-6 text-center text-sm text-slate-300">
          {t("training:bookmark.emptyFlagged")}
        </GalaxyCard>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <GalaxyCard key={item.questionIndex} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-[#0B1026] px-2.5 py-1 text-xs font-extrabold text-cyan-300 planetlogi-tabular">
                    Q{item.questionIndex}
                  </span>
                  {item.bookmarked ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-bold text-amber-200">
                      <Bookmark className="h-3.5 w-3.5 fill-amber-300" aria-hidden="true" />
                      {t("training:bookmark.flaggedBtn")}
                    </span>
                  ) : null}
                  {item.answered ? (
                    item.isCorrect === true ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-bold text-emerald-200">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("training:bookmark.correctBadge")}
                      </span>
                    ) : item.isCorrect === false ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-amber-200">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("training:bookmark.incorrectBadge")}
                      </span>
                    ) : null
                  ) : (
                    <span className="rounded-full bg-slate-600/40 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
                      {t("training:bookmark.unansweredLabel")}
                    </span>
                  )}
                </div>

                {!item.answered && onResumeQuestion ? (
                  <GalaxyButton
                    variant="secondary"
                    className="min-h-11"
                    onClick={() => onResumeQuestion(item.questionIndex - 1)}
                  >
                    {t("training:bookmark.resumeQuestionBtn")}
                  </GalaxyButton>
                ) : null}
              </div>

              <QuestionStem question={item.question} className="text-sm font-semibold text-white" />

              {item.answered ? (
                <div className="space-y-2 rounded-xl bg-[#0B1026]/70 p-3 text-xs text-slate-200">
                  {item.submittedAnswer ? (
                    <p className="text-sm font-semibold text-cyan-200">
                      {t("training:bookmark.yourAnswer", {
                        answer: answerText(item.question, item.submittedAnswer) || "—",
                      })}
                    </p>
                  ) : null}
                  {item.workedSolution ? (
                    <p className="text-sm font-semibold text-emerald-200">
                      {t("player:correctAnswer")}:{" "}
                      {answerText(item.question, item.workedSolution.correctAnswers, {
                        formatValue: (value) => formatAnswerForLocale(value, locale),
                      })}
                    </p>
                  ) : null}
                  {item.workedSolution?.steps?.length ? (
                    <ol className="list-decimal space-y-1 pl-4 text-slate-300">
                      {item.workedSolution.steps.map((step, i) => (
                        <li key={i}>{step.text}</li>
                      ))}
                    </ol>
                  ) : null}
                </div>
              ) : null}
            </GalaxyCard>
          ))}
        </div>
      )}
    </div>
  );
}
