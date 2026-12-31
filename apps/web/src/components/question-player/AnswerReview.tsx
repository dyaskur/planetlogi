import { useState } from "react";
import { CheckCircle2, Circle, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { QuestionReview } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";
import { answerText, formatAnswerForLocale } from "./answerText";
import { DiagramRenderer } from "./DiagramRenderer";
import { QuestionStem } from "./QuestionStem";

const rank = (item: QuestionReview) => (item.isCorrect ? 2 : item.answered ? 0 : 1);

/**
 * The questions of a finished game with the child's answers and the right ones.
 * Wrong answers come first, then the questions left open, then the right ones.
 */
export function AnswerReview({ items, locale }: { items: QuestionReview[]; locale: Locale }) {
  const { t } = useTranslation("player");
  const sorted = [...items].sort((a, b) => rank(a) - rank(b) || a.index - b.index);
  return (
    <section className="space-y-3 text-left">
      <h3 className="text-lg font-extrabold text-white">{t("reviewTitle")}</h3>
      {items.some((item) => rank(item) === 0) ? (
        <p className="text-sm text-cyan-100">{t("reviewBank")}</p>
      ) : null}
      <ol className="space-y-3">
        {sorted.map((item) => (
          <ReviewItem key={item.index} item={item} locale={locale} />
        ))}
      </ol>
    </section>
  );
}

function ReviewItem({ item, locale }: { item: QuestionReview; locale: Locale }) {
  const { t } = useTranslation("player");
  const [open, setOpen] = useState(false);
  const text = (answers?: Record<string, string>) =>
    answerText(item.question, answers, {
      formatValue: (value) => formatAnswerForLocale(value, locale),
    });
  const [Icon, tone, label] = item.isCorrect
    ? ([CheckCircle2, "text-emerald-300", "reviewCorrect"] as const)
    : item.answered
      ? ([XCircle, "text-amber-300", "reviewWrong"] as const)
      : ([Circle, "text-slate-300", "reviewUnanswered"] as const);
  const submitted = text(item.submittedAnswer);
  const steps = item.workedSolution.steps ?? [];
  return (
    <li className="space-y-2 rounded-xl border border-indigo-400/20 bg-[#1E2A55]/60 p-3.5">
      <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
        <span className="text-cyan-200">{t("reviewQuestion", { index: item.index })}</span>
        <span className={`inline-flex items-center gap-1 ${tone}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
          {t(label)}
        </span>
      </p>
      <QuestionStem question={item.question} className="break-words font-semibold text-white" />
      <dl className="space-y-1 text-sm text-slate-200">
        {!item.isCorrect && submitted ? (
          <div>
            <dt className="inline font-bold">{t("yourAnswer")}: </dt>
            <dd className="inline">{submitted}</dd>
          </div>
        ) : null}
        <div>
          <dt className="inline font-bold">{t("correctAnswer")}: </dt>
          <dd className="inline">{text(item.workedSolution.correctAnswers)}</dd>
        </div>
      </dl>
      {steps.length > 0 ? (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-cyan-300/40 px-4 text-sm font-bold text-cyan-100 hover:bg-white/10"
          >
            {t(open ? "reviewHide" : "reviewShow")}
            <span className="sr-only">: {t("reviewQuestion", { index: item.index })}</span>
          </button>
          {open ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-200">
              {steps.map((step, idx) => (
                <li key={idx} className="space-y-2">
                  <span>{step.text}</span>
                  {step.diagram ? <DiagramRenderer diagram={step.diagram} /> : null}
                </li>
              ))}
            </ol>
          ) : null}
        </>
      ) : null}
    </li>
  );
}
