import { useEffect, useId, useRef, type ReactNode } from "react";
import { GalaxyCard, galaxyButtonClass, type GalaxyButtonVariant } from "@planetlogi/ui";

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel: ReactNode;
  cancelLabel: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
  confirmVariant?: GalaxyButtonVariant;
  cancelVariant?: GalaxyButtonVariant;
  confirmDisabled?: boolean;
  initialFocus?: "cancel" | "confirm";
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  confirmVariant = "danger",
  cancelVariant = "secondary",
  confirmDisabled = false,
  initialFocus = "cancel",
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  // Remember the control that opened the dialog and give focus back on close.
  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    openerRef.current =
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement
        ? active
        : null;
    return () => {
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener && opener.isConnected) opener.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const getFocusable = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

    const preferred =
      initialFocus === "confirm" && !confirmDisabled ? confirmRef.current : cancelRef.current;
    (preferred ?? getFocusable()[0] ?? dialog).focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancelRef.current();
        return;
      }
      if (e.key === "Tab" && dialog) {
        const items = getFocusable();
        if (items.length === 0) {
          e.preventDefault();
          dialog.focus();
          return;
        }
        const first = items[0]!;
        const last = items[items.length - 1]!;
        if (e.shiftKey) {
          if (document.activeElement === first || !dialog.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, initialFocus, confirmDisabled]);

  if (!open) return null;

  const hasDescription =
    description !== undefined && description !== null && description !== "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hasDescription ? descriptionId : undefined}
        tabIndex={-1}
        className="w-full max-w-md focus:outline-none"
      >
        <GalaxyCard className="w-full space-y-4">
          <div className="space-y-2">
            <h2 id={titleId} className="text-lg font-extrabold text-white">
              {title}
            </h2>
            {hasDescription ? (
              <div id={descriptionId} className="text-sm text-slate-300">
                {description}
              </div>
            ) : null}
          </div>
          {children}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              ref={cancelRef}
              type="button"
              className={galaxyButtonClass(cancelVariant, "md")}
              onClick={onCancel}
            >
              {cancelLabel}
            </button>
            <button
              ref={confirmRef}
              type="button"
              disabled={confirmDisabled}
              className={galaxyButtonClass(confirmVariant, "md")}
              onClick={onConfirm}
            >
              {confirmLabel}
            </button>
          </div>
        </GalaxyCard>
      </div>
    </div>
  );
}
