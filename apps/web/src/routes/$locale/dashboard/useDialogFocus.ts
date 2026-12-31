import { useEffect, useRef, type RefObject } from "react";
import { useAuthStore } from "../../../store/authStore";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps the keyboard inside an open dialog and gives the focus back when it closes.
 * It pauses while the session-expired dialog is on top.
 */
export function useDialogFocus({
  open,
  dialogRef,
  onEscape,
  focusFirst = false,
  content,
  focusAfterClose,
}: {
  open: boolean;
  dialogRef: RefObject<HTMLElement | null>;
  onEscape: () => void;
  /** Start on the first control. By default the dialog itself gets the focus, so a text field doesn't open the keyboard of a tablet. */
  focusFirst?: boolean;
  /** What the dialog shows. The focus starts again when it changes, because the pressed button is gone. */
  content?: string;
  /** Gets the focus when the control that opened the dialog no longer exists. */
  focusAfterClose?: () => HTMLElement | null;
}) {
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onEscapeRef = useRef(onEscape);
  const focusAfterCloseRef = useRef(focusAfterClose);
  useEffect(() => {
    onEscapeRef.current = onEscape;
    focusAfterCloseRef.current = focusAfterClose;
  });

  useEffect(() => {
    if (!open) return;
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      const active = document.activeElement;
      openerRef.current =
        !useAuthStore.getState().sessionExpired &&
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        !dialogRef.current?.contains(active) &&
        !active.closest('[role="dialog"]')
          ? active
          : null;
    }
    return () => {
      wasOpenRef.current = false;
      const opener = openerRef.current;
      openerRef.current = null;
      if (useAuthStore.getState().sessionExpired || !opener) return;
      (opener.isConnected ? opener : focusAfterCloseRef.current?.())?.focus();
    };
  }, [open, dialogRef]);

  useEffect(() => {
    if (!open || sessionExpired) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const getFocusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
    ((focusFirst ? getFocusable()[0] : null) ?? dialog).focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onEscapeRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialog) return;
      const items = getFocusable();
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      const outside = active === dialog || !dialog.contains(active);
      if (e.shiftKey && (active === first || outside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || outside)) {
        e.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, sessionExpired, dialogRef, focusFirst, content]);
}
