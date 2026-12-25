import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Marks the history entry that the back button removes to close focus mode. */
const MARK = "movieFocus";
const onMark = () => Boolean((window.history.state as Record<string, unknown> | null)?.[MARK]);

/**
 * Lets a `<dialog>` that is part of the page fill the screen and come back, without remounting what is inside.
 * As a modal dialog it covers the site header, keeps the keyboard inside and closes with Escape.
 */
export function useFocusMode({
  onLeave,
  first,
  back,
}: {
  onLeave: () => void;
  /** Gets the keyboard focus when focus mode opens. */
  first: RefObject<HTMLElement | null>;
  /** Gets it after focus mode closes. */
  back: RefObject<HTMLElement | null>;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [focused, setFocused] = useState(false);
  const height = useRef(0);
  const after = useRef<(() => void) | null>(null);

  const enter = useCallback(() => {
    height.current = boxRef.current?.offsetHeight ?? 0;
    setFocused(true);
  }, []);

  /** `then` runs once the page is back in place, for example to scroll somewhere. */
  const leave = useCallback(
    (then?: () => void) => {
      if (!focused) {
        then?.();
        return;
      }
      after.current = then ?? after.current;
      onLeave();
      setFocused(false);
    },
    [focused, onLeave]
  );

  useLayoutEffect(() => {
    if (!focused) return;
    const box = boxRef.current;
    const dialog = dialogRef.current;
    const root = document.documentElement;
    const { overflow, overscrollBehavior } = root.style;
    const scrollY = window.scrollY;
    // Hold the place on the page, so it does not get shorter and jump.
    if (box) box.style.minHeight = `${height.current}px`;
    root.style.overflow = "hidden";
    root.style.overscrollBehavior = "none";
    if (dialog && !dialog.open) dialog.showModal?.();
    first.current?.focus({ preventScroll: true });

    // The phone's back button closes the movie, not the lesson. This goes around the router's own copy of
    // pushState, because the page stays the same.
    History.prototype.pushState.call(window.history, { ...window.history.state, [MARK]: true }, "");
    const onPop = () => {
      if (!onMark()) leave();
    };
    window.addEventListener("popstate", onPop);

    return () => {
      window.removeEventListener("popstate", onPop);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      if (dialog?.open) dialog.close();
      root.style.overflow = overflow;
      root.style.overscrollBehavior = overscrollBehavior;
      if (box) box.style.minHeight = "";
      window.scrollTo({ top: scrollY, behavior: "instant" });
      const then = after.current;
      after.current = null;
      const finish = () => {
        if (then) requestAnimationFrame(then);
        else back.current?.focus({ preventScroll: true });
      };
      if (onMark()) {
        window.addEventListener("popstate", finish, { once: true });
        window.history.back();
      } else queueMicrotask(finish);
    };
  }, [back, first, focused, leave]);

  return { boxRef, dialogRef, focused, enter, leave };
}
