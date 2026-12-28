import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import { ApiError, type Mistake } from "@planetlogi/api-client";
import { GalaxyCard } from "@planetlogi/ui";
import { QuestionPlayer } from "../../../components/question-player/QuestionPlayer";
import { apiClient, useAccountScope } from "../../../store/authStore";
import { buildAcademySearch } from "./practiceContext";

const control = "inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-cyan-300/40 px-4 py-2 text-sm font-bold text-cyan-100 hover:bg-cyan-900 aria-pressed:bg-cyan-300 aria-pressed:text-slate-950 disabled:opacity-50";
const primary = "min-h-12 min-w-12 rounded-xl bg-amber-300 px-4 py-2 font-bold text-slate-950 disabled:opacity-50";
const limit = 10;

export function MistakeBank({ locale }: { locale: Locale }) {
  const { t } = useTranslation("training");
  const account = useAccountScope();
  const [status, setStatus] = useState<Mistake["status"]>("open");
  const [page, setPage] = useState(1);
  const [queue, setQueue] = useState<Mistake[]>([]);
  const [show, setShow] = useState(false);
  const current = queue[0];
  const bank = useQuery({
    queryKey: ["mistakes", account, locale, status, page],
    queryFn: () => apiClient.getMistakes(locale, { status, page, limit }),
    retry: false,
    gcTime: 0,
  });
  const all = useMutation({
    mutationFn: async () => {
      // Snapshot before grading changes the sort order and open count.
      const items = new Map<string, Mistake>();
      let after: string | undefined;
      for (;;) {
        const batch = await apiClient.getMistakes(locale, { status: "open", after, limit: 50 });
        for (const item of batch.items) items.set(item.id, item);
        if (batch.items.length < 50) break;
        after = batch.items.at(-1)?.id;
        if (!after) break;
      }
      return Array.from(items.values());
    },
    onSuccess: (items) => {
      setPage(1);
      setQueue(items);
      if (!items.length) void bank.refetch();
    },
  });
  const retry = useMutation({
    mutationFn: ({ item, answers }: { item: Mistake; answers: Record<string, string> }) =>
      apiClient.retryMistake(item.id, item.revision, answers, locale),
    onError: (error, { item }) => {
      if (error instanceof ApiError && error.status === 409) {
        setQueue((items) => items.filter((entry) => entry.id !== item.id));
        setShow(false);
      }
    },
    onSettled: () => { void bank.refetch(); },
  });
  function advance(rest: Mistake[]) {
    setQueue(rest);
    setShow(false);
    retry.reset();
    if (!rest.length) setPage(1);
  }
  function lesson(item: Mistake) {
    return item.lesson && (
      <Link className={control} to="/$locale/academy" params={{ locale }}
        search={buildAcademySearch({
          grade: item.question.grade, curriculum: item.question.curriculumCode,
          skill: item.question.skillCode, lesson: item.lesson,
        })}>
        {t("mistakes.lesson")}
      </Link>
    );
  }

  if (current) {
    const feedback = retry.data;
    return (
      <div className="space-y-4">
        <GalaxyCard className="flex flex-wrap items-center gap-3">
          <button className={control} disabled={retry.isPending} onClick={() => advance([])}>
            {t("mistakes.back")}
          </button>
          <span className="rounded-full bg-indigo-800 px-3 py-1 font-bold text-white">{current.question.skillName}</span>
          <span role="status" className="text-cyan-100">
            {feedback?.status === "mastered" ? t("mistakes.mastered") :
              t("mistakes.streak", { streak: feedback?.streak ?? current.streak })}
          </span>
          {feedback && (
            <button className={control} aria-expanded={show} onClick={() => setShow(!show)}>
              {t(show ? "mistakes.hide" : "mistakes.show")}
            </button>
          )}
          {lesson(current)}
          {retry.isError && <p role="alert">{t("mistakes.error")}</p>}
        </GalaxyCard>
        <QuestionPlayer key={current.id} mode="GALAXY_TRAINING" locale={locale}
          question={current.question} locked={!!feedback} submitting={retry.isPending}
          isCorrect={feedback?.result.isCorrect ?? null}
          submittedAnswer={retry.variables?.answers}
          workedSolution={show ? feedback?.result.workedSolution : null}
          onSubmit={(answers) => retry.mutate({ item: current, answers })}
          onNext={() => advance(queue.slice(1))}
        />
      </div>
    );
  }

  return (
    <GalaxyCard className="space-y-4 text-white">
      <h2 className="text-xl font-extrabold">{t("mistakes.title")}</h2>
      <p>{t("mistakes.rule")}</p>
      <div className="flex flex-wrap gap-2">
        {(["open", "mastered"] as const).map((tab) => (
          <button key={tab} className={control} aria-pressed={status === tab} disabled={all.isPending}
            onClick={() => { setStatus(tab); setPage(1); all.reset(); }}>
            {t(`mistakes.${tab}`)} {status === tab && bank.data && `(${bank.data.total})`}
          </button>
        ))}
        {status === "open" && !!bank.data?.total && (
          <button className={primary} disabled={all.isPending} onClick={() => all.mutate()}>
            {t("mistakes.all")}
          </button>
        )}
      </div>
      {(bank.isPending || all.isPending) && <p role="status">{t("mistakes.loading")}</p>}
      {(bank.isError || all.isError) && <p role="alert">{t("mistakes.error")}</p>}
      {bank.data?.items.length === 0 && <p>{t("mistakes.empty")}</p>}
      {bank.data?.items.map((item) => (
        <article key={item.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-950/50 p-4">
          <div className="min-w-0 flex-1 basis-60 space-y-2 break-words">
            <span className="inline-block rounded-xl bg-indigo-800 px-3 py-1 font-bold">{item.question.skillName}</span>
            <p>{item.question.stem}</p>
            <p className="text-sm text-cyan-100">
              {t(`mistakes.${item.source}`)} · {t("mistakes.wrong", { count: item.wrongCount })}
              {status === "open" && " · " + t("mistakes.streak", { streak: item.streak })}
            </p>
          </div>
          {lesson(item)}
          {status === "open" && (
            <button className={primary} disabled={all.isPending} onClick={() => setQueue([item])}>
              {t("mistakes.retry")}
            </button>
          )}
        </article>
      ))}
      <div className="flex flex-wrap gap-2">
        {page > 1 && <button className={control} onClick={() => setPage(page - 1)}>{t("mistakes.previous")}</button>}
        {page * limit < (bank.data?.total ?? 0) && (
          <button className={control} onClick={() => setPage(page + 1)}>{t("mistakes.next")}</button>
        )}
      </div>
    </GalaxyCard>
  );
}
