import { Component, lazy, Suspense, useState, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import type LessonMoviePlayer from "./LessonMoviePlayer";

const loadPlayer = () => lazy(() => import("./LessonMoviePlayer"));

/** Shows `fallback` when the movie fails to download or crashes. */
class MovieBoundary extends Component<
  { fallback: ReactNode; children: ReactNode; onError?: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError?.();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Downloads the movie when a lesson needs it. A failure stays inside this slot, so the exercises keep working. */
export function LessonMovieSlot({
  onFailureChange,
  ...props
}: ComponentProps<typeof LessonMoviePlayer> & {
  onFailureChange?: (failed: boolean) => void;
}) {
  const { t } = useTranslation(["academy", "common"]);
  // A failed import stays failed, so trying again needs a new one.
  const [{ Player, attempt }, setLoad] = useState(() => ({ Player: loadPlayer(), attempt: 0 }));
  return (
    <MovieBoundary
      key={attempt}
      onError={() => onFailureChange?.(true)}
      fallback={
        <GalaxyCard className="space-y-3 text-center">
          <p role="alert" className="text-sm font-bold text-red-300">
            {t("academy:movie.loadError")}
          </p>
          <GalaxyButton
            variant="secondary"
            onClick={() => {
              onFailureChange?.(false);
              setLoad({ Player: loadPlayer(), attempt: attempt + 1 });
            }}
          >
            {t("common:common.retry")}
          </GalaxyButton>
        </GalaxyCard>
      }
    >
      <Suspense fallback={<GalaxyCard className="text-center text-slate-300">{t("common:common.loading")}</GalaxyCard>}>
        <Player {...props} />
      </Suspense>
    </MovieBoundary>
  );
}
