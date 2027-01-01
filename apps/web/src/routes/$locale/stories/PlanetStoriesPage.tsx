import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { BookOpen, ChevronLeft, ChevronRight, Lock, Volume2, VolumeX } from "lucide-react";
import type { Locale } from "@planetlogi/i18n";
import { ApiError, type StoryChapterViewer, type PlanetWorld } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { endSpeechTurn, takeSpeechTurn } from "../../../components/speechTurn";
import {
  isNeuralTtsReady,
  playAudioUrl,
  prefetchTts,
  speakWebSpeech,
  stopSharedAudio,
  unlockSharedAudio,
  warmTtsCapability,
} from "../../../components/ttsAudio";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { apiClient, useAuthStore } from "../../../store/authStore";

export function PlanetStoriesPage({ locale }: { locale: Locale }) {
  const { t } = useTranslation("stories");
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const [selectedGrade, setSelectedGrade] = useState<number>(user?.grade ?? 1);
  const [chapterCode, setChapterCode] = useState<string | null>(null);
  const [pendingChapter, setPendingChapter] = useState<PlanetWorld["chapters"][number] | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [ttsLocale, setTtsLocale] = useState<Locale | null>(null);
  const ttsEnabled = ttsLocale === locale;
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const speechGenRef = useRef(0);
  const unlockEpoch = useRef(0);
  const openEpoch = useRef(0);

  const stopNarration = useCallback(() => {
    speechGenRef.current += 1;
    stopSharedAudio();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const readPage = useCallback(
    (text: string | undefined, nextText?: string) => {
      if (!text || typeof window === "undefined") return;
      unlockSharedAudio();
      takeSpeechTurn(stopNarration);
      stopNarration();
      const gen = speechGenRef.current;
      if (isNeuralTtsReady()) {
        if (nextText) void prefetchTts(nextText, locale);
        void prefetchTts(text, locale).then((url) => {
          if (speechGenRef.current !== gen) return;
          if (url) {
            playAudioUrl(url, {
              onError: () => {
                if (speechGenRef.current !== gen) return;
                speakWebSpeech(text, locale, { rate: 0.95 });
              },
            });
          } else {
            speakWebSpeech(text, locale, { rate: 0.95 });
          }
        });
        return;
      }
      speakWebSpeech(text, locale, { rate: 0.95 });
    },
    [locale, stopNarration]
  );

  useEffect(() => {
    void warmTtsCapability();
    return () => {
      stopNarration();
      endSpeechTurn(stopNarration);
    };
  }, [stopNarration]);

  const planetsQuery = useQuery({
    queryKey: ["story-planets", locale],
    queryFn: () => apiClient.getStoryPlanets(locale),
  });

  const balanceQuery = useQuery({
    queryKey: ["story-balance", user?.id],
    queryFn: async () => {
      try { return (await apiClient.me()).user.astroCoins ?? 0; }
      catch (err) { if (err instanceof ApiError && err.status === 401) return (await apiClient.refresh()).user.astroCoins ?? 0; throw err; }
    },
    enabled: !!pendingChapter,
    staleTime: 0,
  });
  const chapterQuery = useQuery({
    queryKey: ["story-chapter", user?.id, chapterCode, locale],
    queryFn: () => apiClient.openStoryChapter(chapterCode!, locale),
    enabled: !!chapterCode,
    staleTime: Infinity,
  });
  const viewer: StoryChapterViewer | undefined = chapterQuery.data;
  useEffect(() => { stopNarration(); return () => { setTtsLocale(null); }; }, [locale, stopNarration]);

  const openMut = useMutation({
    mutationFn: ({ code, requestLocale }: { code: string; requestLocale: Locale; epoch: number }) => apiClient.openStoryChapter(code, requestLocale),
    onSuccess: (v, vars) => {
      if (vars.epoch !== openEpoch.current) return;
      qc.setQueryData(["story-chapter", user?.id, v.chapterCode, vars.requestLocale], v);
      setChapterCode(v.chapterCode);
      bookmarkMut.reset();
      setPageIdx(v.completed ? 0 : Math.max(0, (v.lastPageRead || 1) - 1));
      setErrorMsg(null);
    },
    onError: (_err, vars) => { if (vars.epoch === openEpoch.current) setErrorMsg(t("stories.openError")); },
  });

  const unlockMut = useMutation({
    mutationFn: ({ code, requestLocale }: { code: string; epoch: number; requestLocale: Locale }) => apiClient.unlockStoryChapter(code, requestLocale),
    onSuccess: (v, vars) => {
      if (vars.epoch !== unlockEpoch.current) { void qc.invalidateQueries({ queryKey: ["story-planets"] }); void qc.invalidateQueries({ queryKey: ["story-balance"] }); return; }
      openEpoch.current++;
      qc.setQueryData(["story-chapter", user?.id, v.chapterCode, vars.requestLocale], v);
      setChapterCode(v.chapterCode);
      openMut.reset();
      bookmarkMut.reset();
      setPendingChapter(null);
      setPageIdx(v.completed ? 0 : Math.max(0, (v.lastPageRead || 1) - 1));
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["story-planets"] });
      void qc.invalidateQueries({ queryKey: ["story-balance"] });
    },
    onError: async (err, vars) => {
      const result = await planetsQuery.refetch();
      if (vars.epoch !== unlockEpoch.current) { void qc.invalidateQueries({ queryKey: ["story-balance"] }); return; }
      const code = vars.code;
      if (result.data?.planets.some(p => p.chapters.some(c => c.code === code && c.unlocked))) {
        setPendingChapter(null);
        openMut.mutate({ code, requestLocale: locale, epoch: ++openEpoch.current });
        void balanceQuery.refetch();
        return;
      }
      setErrorMsg(err instanceof ApiError && err.status === 400 && err.message.toLowerCase().includes("insufficient") ? t("stories.insufficient") : t("stories.unlockFailed"));
      void balanceQuery.refetch();
    },
  });

  const bookmarkMut = useMutation({
    scope: { id: `story-bookmark-${user?.id}` },
    mutationFn: (vars: { code: string; page: number; final: boolean }) =>
      apiClient.bookmarkStoryPage(vars.code, vars.page),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["story-planets"] }); },
  });

  const finalSaveBlocked = !!bookmarkMut.variables?.final && (bookmarkMut.isPending || bookmarkMut.isError);

  function goToPage(nextIdx: number) {
    if (!viewer || finalSaveBlocked || pendingChapter) return;
    const bounded = Math.max(0, Math.min(viewer.pages.length - 1, nextIdx));
    setPageIdx(bounded);
    bookmarkMut.mutate({ code: viewer.chapterCode, page: bounded + 1, final: bounded === viewer.pages.length - 1 });
    if (ttsEnabled) {
      readPage(viewer.pages[bounded]?.text, viewer.pages[bounded + 1]?.text);
    }
  }

  function toggleTts() {
    if (!viewer) return;
    if (ttsEnabled) {
      setTtsLocale(null);
      stopNarration();
      return;
    }
    setTtsLocale(locale);
    readPage(viewer.pages[pageIdx]?.text, viewer.pages[pageIdx + 1]?.text);
  }

  // Keyboard navigation in storybook viewer
  useEffect(() => {
    if (!viewer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") goToPage(pageIdx + 1);
      if (e.key === "ArrowLeft") goToPage(pageIdx - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const unlockDialog = (
    <ConfirmDialog open={!!pendingChapter} title={t("stories.confirmTitle", { title: pendingChapter?.title, cost: pendingChapter?.unlockCostAc })}
        description={balanceQuery.isLoading ? t("stories.balanceLoading") : balanceQuery.isError ? t("stories.balanceError") : balanceQuery.data !== undefined && pendingChapter ? balanceQuery.data < pendingChapter.unlockCostAc ? t("stories.notEnough", { missing: pendingChapter.unlockCostAc - balanceQuery.data }) : t("stories.confirmBalance", { balance: balanceQuery.data, remaining: balanceQuery.data - pendingChapter.unlockCostAc }) : ""}
        confirmLabel={t("stories.confirmUnlock")} cancelLabel={t("stories.cancel")} confirmVariant="primary"
        confirmDisabled={unlockMut.isPending || balanceQuery.isFetching || balanceQuery.isError || balanceQuery.data === undefined || !pendingChapter || (balanceQuery.data < pendingChapter.unlockCostAc && !(unlockMut.isError && unlockMut.variables?.code === pendingChapter.code && !(unlockMut.error instanceof ApiError && unlockMut.error.status === 400 && unlockMut.error.message.toLowerCase().includes("insufficient"))))}
        onCancel={() => { unlockEpoch.current++; setPendingChapter(null); unlockMut.reset(); }} onConfirm={() => { if (pendingChapter) unlockMut.mutate({ code: pendingChapter.code, epoch: unlockEpoch.current, requestLocale: locale }); }}>
        {errorMsg && <p role="alert" className="text-rose-200">{errorMsg}</p>}
        {balanceQuery.isError && <GalaxyButton onClick={() => void balanceQuery.refetch()}>{t("stories.retry")}</GalaxyButton>}
      </ConfirmDialog>
  );

  // 20-Page Digital Storybook Viewer
  if (viewer) {
    const activePage = viewer.pages[pageIdx] ?? viewer.pages[0];
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">{viewer.planetName}</p>
            <h1 className="text-2xl font-extrabold text-white">{viewer.title}</h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTts}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold cursor-pointer ${
                ttsEnabled ? "bg-cyan-500 text-slate-950" : "bg-white/10 text-slate-200"
              }`}
            >
              {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              {ttsEnabled ? t("stories.ttsOn") : t("stories.ttsOff")}
            </button>
            <GalaxyButton
              variant="secondary"
              disabled={finalSaveBlocked}
              onClick={() => {
                stopNarration();
                setTtsLocale(null);
                openEpoch.current++; setChapterCode(null);
                openMut.reset();
                bookmarkMut.reset();
                void qc.invalidateQueries({ queryKey: ["story-planets"] });
              }}
            >
              {t("stories.backToWorlds")}
            </GalaxyButton>
          </div>
        </div>

        {/* Illustrated Scene + Dynamic Bilingual Overlay */}
        <GalaxyCard className="overflow-hidden p-0">
          <div
            data-theme-keep-dark=""
            className="relative flex min-h-72 flex-col justify-between p-6 sm:p-10"
            style={{
              background: `radial-gradient(circle at 25% 25%, ${viewer.accentColor}44, #0B1026 75%)`,
            }}
          >
            {/* Decorative cosmic vector art (text-free so i18n text overlays crisply) */}
            <svg
              viewBox="0 0 600 180"
              preserveAspectRatio="none"
              className="w-full h-40 opacity-90"
              aria-hidden="true"
            >
              <circle cx={90 + ((pageIdx * 23) % 420)} cy="65" r="34" fill={viewer.accentColor} fillOpacity="0.85" />
              <ellipse
                cx={90 + ((pageIdx * 23) % 420)}
                cy="65"
                rx="55"
                ry="12"
                fill="none"
                stroke="#FBBF24"
                strokeWidth="3"
              />
              <circle cx="520" cy="40" r="14" fill="#22D3EE" fillOpacity="0.7" />
              <path d="M0 165 Q150 120 300 155 T600 140 L600 180 L0 180 Z" fill="#131B3A" />
            </svg>

            <div className="mt-4 rounded-2xl border border-indigo-400/30 bg-[#0B1026]/85 p-5 backdrop-blur">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                {t("stories.pageOf", { current: pageIdx + 1, total: viewer.pages.length })}
              </p>
              <p className="mt-2 text-lg sm:text-xl font-semibold leading-relaxed text-white">
                {activePage?.text}
              </p>
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center justify-between border-t border-indigo-400/20 bg-[#131B3A] p-4">
            <GalaxyButton
              variant="secondary"
              disabled={pageIdx <= 0 || finalSaveBlocked}
              onClick={() => goToPage(pageIdx - 1)}
            >
              <ChevronLeft className="h-4 w-4 mr-1" />
              {t("stories.prevPage")}
            </GalaxyButton>
            <span className="text-sm font-bold text-slate-300 planetlogi-tabular">
              {pageIdx + 1} / {viewer.pages.length}
            </span>
            <GalaxyButton
              disabled={pageIdx >= viewer.pages.length - 1}
              onClick={() => goToPage(pageIdx + 1)}
            >
              {t("stories.nextPage")}
              <ChevronRight className="h-4 w-4 ml-1" />
            </GalaxyButton>
          </div>
        </GalaxyCard>

        {bookmarkMut.isError && <div role="alert" className="text-rose-200">{t("stories.bookmarkError")} <GalaxyButton onClick={() => bookmarkMut.mutate(bookmarkMut.variables!)}>{t("stories.retry")}</GalaxyButton></div>}
        {openMut.isError && <div role="alert" className="text-rose-200">{t("stories.openError")} <GalaxyButton onClick={() => openMut.mutate(openMut.variables!)}>{t("stories.retry")}</GalaxyButton></div>}
        {pageIdx === viewer.pages.length - 1 && (
          <GalaxyCard className="space-y-3">
            <h2 className="text-xl font-bold text-white">{t("stories.theEnd")}</h2>
            <div className="flex flex-wrap gap-2">
              {(() => {
                const chapters = planetsQuery.data?.planets.find(p => p.code === viewer.planetCode)?.chapters ?? [];
                const next = chapters[chapters.findIndex(c => c.code === viewer.chapterCode) + 1];
                return next && next.code !== viewer.chapterCode ? <GalaxyButton disabled={finalSaveBlocked} onClick={() => { stopNarration(); setTtsLocale(null); if (next.unlocked) openMut.mutate({ code: next.code, requestLocale: locale, epoch: ++openEpoch.current }); else { setErrorMsg(null); setPendingChapter(next); } }}>{next.unlocked ? t("stories.nextChapter") : t("stories.nextChapterCost", { cost: next.unlockCostAc })}</GalaxyButton> : null;
              })()}
              <GalaxyButton variant="secondary" disabled={finalSaveBlocked} onClick={() => goToPage(0)}>{t("stories.readAgain")}</GalaxyButton>
              <GalaxyButton variant="secondary" disabled={finalSaveBlocked} onClick={() => { stopNarration(); setTtsLocale(null); openEpoch.current++; setChapterCode(null); openMut.reset(); bookmarkMut.reset(); void qc.invalidateQueries({ queryKey: ["story-planets"] }); }}>{t("stories.backToWorlds")}</GalaxyButton>
            </div>
          </GalaxyCard>
        )}
        {/* Page Thumbnail Strip */}
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{t("stories.thumbnails")}</p>
          <div className="flex gap-2 overflow-x-auto pb-2">
            {viewer.pages.map((p, idx) => (
              <button
                key={p.page}
                type="button"
                disabled={finalSaveBlocked}
                onClick={() => goToPage(idx)}
                className={`min-h-11 min-w-11 shrink-0 rounded-xl text-xs font-extrabold cursor-pointer ${
                  idx === pageIdx
                    ? "bg-[#6366F1] text-white ring-2 ring-cyan-300"
                    : "bg-[#1E2A55] text-slate-300 hover:bg-[#2A3A73]"
                }`}
              >
                {p.page}
              </button>
            ))}
          </div>
        </div>
        {unlockDialog}
      </div>
    );
  }

  if (chapterCode) return <div className="space-y-3 text-white" role="status">{bookmarkMut.isError && finalSaveBlocked && <div role="alert">{t("stories.bookmarkError")} <GalaxyButton onClick={() => bookmarkMut.mutate(bookmarkMut.variables!)}>{t("stories.retry")}</GalaxyButton></div>}{chapterQuery.isError ? <>{t("stories.openError")} <GalaxyButton onClick={() => void chapterQuery.refetch()}>{t("stories.retry")}</GalaxyButton></> : t("stories.loading")} <GalaxyButton variant="secondary" disabled={finalSaveBlocked} onClick={() => { openEpoch.current++; openMut.reset(); setChapterCode(null); }}>{t("stories.backToWorlds")}</GalaxyButton></div>;

  // Planet Selector & Chapter Timeline
  const planets = planetsQuery.data?.planets ?? [];
  const activePlanet = planets.find((p) => p.grade === selectedGrade) ?? planets[0];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-white">{t("stories.title")}</h1>
        <p className="mt-1 text-sm text-slate-300">{t("stories.subtitle")}</p>
      </div>

      {/* 6 Grade Planets Selector */}
      <div className="flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5, 6].map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setSelectedGrade(g)}
            className={`min-h-11 rounded-xl px-4 text-sm font-bold cursor-pointer ${
              selectedGrade === g
                ? "bg-[#6366F1] text-white shadow shadow-indigo-500/30"
                : "bg-[#1E2A55] text-slate-200 hover:bg-[#2A3A73]"
            }`}
          >
            🪐 {t("stories.gradeWorld", { grade: g })}
          </button>
        ))}
      </div>

      {errorMsg ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-200">
          {errorMsg}
        </div>
      ) : null}

      {planetsQuery.isError && <div role="alert" className="text-rose-200">{t("stories.listError")} <GalaxyButton onClick={() => void planetsQuery.refetch()}>{t("stories.retry")}</GalaxyButton></div>}
      {planetsQuery.isLoading && <p className="text-white">{t("stories.loading")}</p>}
      {openMut.isError && <GalaxyButton onClick={() => openMut.mutate(openMut.variables!)}>{t("stories.retry")}</GalaxyButton>}
      {activePlanet ? (
        <GalaxyCard className="space-y-4">
          <div className="flex items-center gap-3">
            <span
              className="h-10 w-10 rounded-full shadow-lg"
              style={{ backgroundColor: activePlanet.accentColor }}
            />
            <div>
              <h2 className="text-2xl font-extrabold text-white">{activePlanet.name}</h2>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {t("stories.chapterTimeline")}
              </p>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {activePlanet.chapters.map((ch) => (
              <div
                key={ch.code}
                className="flex flex-col justify-between rounded-2xl border border-indigo-400/25 bg-[#0B1026]/80 p-4 space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="rounded-lg bg-indigo-500/25 px-2.5 py-1 text-xs font-bold text-indigo-200">
                      #{ch.index}
                    </span>
                    {ch.unlockCostAc === 0 ? (
                      <span className="rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-bold text-emerald-300">
                        {t("stories.freeBadge")}
                      </span>
                    ) : ch.unlocked ? (
                      <span className="rounded-lg bg-cyan-500/20 px-2.5 py-1 text-xs font-bold text-cyan-200">
                        {t("stories.unlockedBadge")}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1 text-xs font-bold text-amber-200">
                        <Lock className="h-3 w-3" /> {ch.unlockCostAc} AC
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-white">{ch.title}</h3>
                </div>

                {ch.unlocked ? (
                  <GalaxyButton onClick={() => openMut.mutate({ code: ch.code, requestLocale: locale, epoch: ++openEpoch.current })} disabled={openMut.isPending}>
                    <BookOpen className="h-4 w-4 mr-1.5" />
                    {ch.completed ? `✓ ${t("stories.readAgain")}` : ch.lastPageRead > 1
                      ? t("stories.continuePage", { page: ch.lastPageRead, total: ch.pageCount })
                      : t("stories.readAction")}
                  </GalaxyButton>
                ) : (
                  <GalaxyButton
                    variant="secondary"
                    onClick={() => { setErrorMsg(null); setPendingChapter(ch); }}
                    disabled={unlockMut.isPending}
                  >
                    {t("stories.unlockAction", { cost: ch.unlockCostAc })}
                  </GalaxyButton>
                )}
              </div>
            ))}
          </div>
        </GalaxyCard>
      ) : null}
      {unlockDialog}
    </div>
  );
}
