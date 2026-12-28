import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Printer } from "lucide-react";
import type { InputPart, RenderedQuestion } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n";
import { DiagramRenderer } from "../../../components/question-player/DiagramRenderer";
import { apiClient, useAccountScope } from "../../../store/authStore";

const WORKSHEET_BLANK = "______________";
const MCQ_BLANK = "______";

function isMcqQuestion(question: RenderedQuestion | undefined): boolean {
  return question?.inputType === "mcq" || Boolean(question?.options && question.options.length > 0);
}

function formatLocalizedAnswer(value: string, locale: Locale): string {
  const trimmed = value.trim();
  const match = /^(-?\d+)([.,])(\d+)$/.exec(trimmed);
  if (!match) return trimmed;
  return `${match[1]}${locale === "id" ? "," : "."}${match[3]}`;
}

function formatPartAnswer(part: InputPart, raw: string, locale: Locale): string {
  return [part.prefix, formatLocalizedAnswer(raw, locale), part.suffix]
    .filter((piece): piece is string => Boolean(piece && piece.trim().length > 0))
    .join(" ");
}

function formatKeyAnswer(
  question: RenderedQuestion | undefined,
  answers: Record<string, string> | undefined,
  locale: Locale,
  fallbackLabel: string
): string {
  const record = answers ?? {};
  if (isMcqQuestion(question)) {
    const choice = (record.choice ?? "").trim();
    const option = question?.options?.find((opt) => opt.key === choice);
    if (option) return `${option.key}. ${option.label}`;
    if (choice) return choice;
  }

  const parts: InputPart[] =
    question?.parts && question.parts.length > 0 ? question.parts : [{ key: "answer" }];
  const singlePart = parts.length === 1;
  const matched = parts.flatMap((part) => {
    const raw = record[part.key];
    if (raw === undefined) return [];
    const value = formatPartAnswer(part, raw, locale);
    if (singlePart) return [value];
    return [`${part.label?.trim() || fallbackLabel}: ${value}`];
  });
  if (matched.length > 0) return matched.join(" · ");

  const remaining = Object.values(record)
    .map((value) => formatLocalizedAnswer(value, locale))
    .filter((value) => value.length > 0);
  return remaining.length > 0 ? remaining.join(" · ") : "—";
}

export function AstroQuizPrintPage({
  locale,
  paperCode,
}: {
  locale: Locale;
  paperCode: string;
}) {
  const { t } = useTranslation(["astro-quiz", "common"]);
  const [showKey, setShowKey] = useState(false);
  const account = useAccountScope();

  const printQuery = useQuery({
    queryKey: ["astro-quiz-print", account, paperCode, locale],
    queryFn: () => apiClient.getPrintablePaper(paperCode, locale),
  });

  // Answer keys are a separate, submission-gated request so the worksheet
  // itself never receives them.
  const keyQuery = useQuery({
    queryKey: ["astro-quiz-print-key", account, paperCode, locale],
    queryFn: () => apiClient.getPrintablePaper(paperCode, locale, true),
    // Only ask when the server says the key is available (adult, or this paper submitted).
    enabled: showKey && Boolean(printQuery.data?.answerKeyAvailable),
    retry: false,
  });

  const paper = printQuery.data;
  if (printQuery.isError) {
    return (
      <p role="alert" className="p-8 text-center text-sm font-bold text-red-300">
        {t("astro-quiz:print.loadError")}
      </p>
    );
  }
  if (!paper) {
    return <p className="p-8 text-center text-slate-300">{t("common:common.loading")}</p>;
  }

  return (
    <div className="min-h-screen bg-white text-black p-6 sm:p-10 print:p-0">
      {/* Screen-only Print Toolbar */}
      <div className="mx-auto mb-6 flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100 p-3 print:hidden">
        {paper.answerKeyAvailable ? (
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={showKey}
              onChange={(e) => setShowKey(e.target.checked)}
            />
            <span>{t("astro-quiz:print.toggleAnswerKey")}</span>
          </label>
        ) : (
          <p className="text-xs text-slate-600">{t("astro-quiz:print.keyLocked")}</p>
        )}
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white hover:bg-indigo-700 cursor-pointer"
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          <span>{t("astro-quiz:print.printNow")}</span>
        </button>
      </div>

      {/* Crisp A4 Worksheet Surface */}
      <article className="mx-auto max-w-3xl space-y-6">
        <header className="border-b-2 border-black pb-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-widest">
                PlanetLogi • {paper.paperCode}
              </p>
              <h1 className="text-2xl font-extrabold">{paper.title}</h1>
            </div>
            <div className="border-2 border-black px-4 py-2 text-center">
              <p className="text-[11px] font-bold uppercase">{t("astro-quiz:print.scoreBox")}</p>
              <p className="text-lg font-extrabold">___ / {paper.questions.length}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 text-sm pt-1">
            <p>
              <strong>{t("astro-quiz:print.studentName")}:</strong> ____________________
            </p>
            <p>
              <strong>{t("astro-quiz:print.className")}:</strong> ____________
            </p>
            <p>
              <strong>{t("astro-quiz:print.date")}:</strong> ____________
            </p>
          </div>
        </header>

        <ol className="space-y-6">
          {paper.questions.map((q, idx) => {
            const mcq = isMcqQuestion(q);
            const parts: InputPart[] =
              q.parts && q.parts.length > 0 ? q.parts : [{ key: "answer" }];
            return (
              <li
                key={q.id}
                className="break-inside-avoid rounded-lg border border-slate-300 p-4 space-y-3"
              >
                <p className="text-base font-semibold leading-relaxed">
                  <span className="mr-2 font-extrabold">{idx + 1}.</span>
                  {q.stem}
                </p>
                {q.options && q.options.length > 0 ? (
                  <ul className="grid grid-cols-1 gap-1 pl-6 text-sm sm:grid-cols-2">
                    {q.options.map((opt) => (
                      <li key={opt.key}>
                        <strong>{opt.key}.</strong> {opt.label}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {q.diagram ? <DiagramRenderer diagram={q.diagram} /> : null}
                <div className="pt-2">
                  <p className="text-xs text-slate-500">{t("astro-quiz:print.workingSpace")}</p>
                  <div className="mt-2 h-20 border-b border-dashed border-slate-400" />
                </div>
                <div className="space-y-1">
                  {parts.map((part) => (
                    <p
                      key={part.key}
                      className="break-words text-right text-sm font-bold"
                    >
                      {part.label ?? t("astro-quiz:print.answer")}:{" "}
                      {part.prefix ? `${part.prefix} ` : ""}
                      {mcq ? MCQ_BLANK : WORKSHEET_BLANK}
                      {part.suffix ? ` ${part.suffix}` : ""}
                    </p>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>

        {showKey ? (
          <section className="break-before-page border-t-2 border-black pt-4 space-y-2">
            <h2 className="text-lg font-extrabold">
              {t("astro-quiz:print.answerKey")} ({paper.paperCode})
            </h2>
            {keyQuery.isError ? (
              <p role="alert" className="text-sm font-bold text-red-700">
                {t("astro-quiz:print.keyLocked")}
              </p>
            ) : keyQuery.isPending || !keyQuery.data ? (
              <p className="text-sm text-slate-600">{t("common:common.loading")}</p>
            ) : (
              <ol className="grid grid-cols-2 gap-2 text-sm">
                {paper.questions.map((question, idx) => (
                  <li key={idx} className="break-inside-avoid break-words">
                    <strong>{idx + 1}.</strong>{" "}
                    {formatKeyAnswer(
                      keyQuery.data.questions?.[idx] ?? question,
                      keyQuery.data.answerKeys?.[idx],
                      locale,
                      t("astro-quiz:print.answer")
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        ) : null}
      </article>
    </div>
  );
}
