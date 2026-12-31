import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  ApiError,
  type QuestionReportMode,
  type QuestionReportReason,
  type RenderedQuestion,
} from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient } from "../../store/authStore";

const REASONS: readonly QuestionReportReason[] = ["WRONG_ANSWER", "UNCLEAR", "PICTURE", "SOUND"];
const MAX_MESSAGE_LENGTH = 1000;

/**
 * Assignment seeds are 64-bit, so `question.seed` can already be rounded by JSON parsing.
 * The question id ends with the exact seed; use it when both agree.
 */
export function exactSeed(question: Pick<RenderedQuestion, "id" | "seed">): string {
  const tail = /-(-?\d+)$/.exec(question.id)?.[1];
  return tail !== undefined && Number(tail) === question.seed ? tail : String(question.seed);
}

function errorKey(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "unauthorized";
    if (err.status === 403) return "forbidden";
    if (err.status === 429) return "tooMany";
  }
  return "generic";
}

export interface QuestionReportDialogProps {
  question: RenderedQuestion;
  mode: QuestionReportMode;
  open: boolean;
  onClose: () => void;
}

/** Stays mounted while closed so an unsent report survives closing the dialog. */
export function QuestionReportDialog({ question, mode, open, onClose }: QuestionReportDialogProps) {
  const { t } = useTranslation("player");
  const id = useId();
  const [reason, setReason] = useState<QuestionReportReason | null>(null);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"editing" | "sending" | "sent">("editing");
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const sentRef = useRef<HTMLParagraphElement | null>(null);

  const sent = status === "sent";
  const sending = status === "sending";

  useEffect(() => {
    if (!open) return;
    (sent ? sentRef : titleRef).current?.focus();
  }, [open, sent]);

  if (!open) return null;

  function close() {
    if (sent) setStatus("editing");
    onClose();
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (inFlightRef.current) return;
    const text = message.trim();
    if (!reason && !text) {
      setError("empty");
      return;
    }
    inFlightRef.current = true;
    setError(null);
    setStatus("sending");
    try {
      await apiClient.reportQuestion({
        locale: question.locale === "id" ? "id" : "en",
        mode,
        templateCode: question.templateCode,
        seed: exactSeed(question),
        ...(reason ? { reason } : {}),
        ...(text ? { message: text } : {}),
      });
      setReason(null);
      setMessage("");
      setStatus("sent");
    } catch (err) {
      setError(errorKey(err));
      setStatus("editing");
    } finally {
      inFlightRef.current = false;
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <GalaxyCard className="max-h-full max-w-md w-full space-y-4 overflow-y-auto">
        <h3
          ref={titleRef}
          id={`${id}-title`}
          tabIndex={-1}
          className="text-lg font-extrabold text-white focus:outline-none"
        >
          {t("feedbackModal.title")}
        </h3>
        {sent ? (
          <>
            <p
              ref={sentRef}
              role="status"
              tabIndex={-1}
              className="text-sm text-emerald-300 focus:outline-none"
            >
              {t("feedbackModal.sent")}
            </p>
            <div className="flex justify-end">
              <GalaxyButton onClick={close}>{t("feedbackModal.close")}</GalaxyButton>
            </div>
          </>
        ) : (
          <form onSubmit={send} className="space-y-4" noValidate>
            <fieldset disabled={sending} className="space-y-2">
              <legend className="text-sm font-semibold text-slate-200">
                {t("feedbackModal.reasonLabel")}
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {REASONS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={reason === key}
                    onClick={() => {
                      setReason(reason === key ? null : key);
                      setError(null);
                    }}
                    className={`min-h-12 rounded-xl border px-3 py-2 text-sm font-bold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:opacity-60 ${
                      reason === key
                        ? "border-cyan-300 bg-cyan-400/20 text-cyan-100"
                        : "border-indigo-400/35 bg-[#0B1026] text-slate-200 hover:bg-white/10"
                    }`}
                  >
                    {t(`feedbackModal.reasons.${key}`)}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-message`}
                className="block text-sm font-semibold text-slate-200"
              >
                {t("feedbackModal.messageLabel")}
              </label>
              <textarea
                id={`${id}-message`}
                rows={3}
                maxLength={MAX_MESSAGE_LENGTH}
                autoComplete="off"
                disabled={sending}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setError(null);
                }}
                placeholder={t("feedbackModal.placeholder")}
                aria-describedby={`${id}-privacy`}
                className="w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] p-3 text-sm text-white placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:opacity-60"
              />
              <p id={`${id}-privacy`} className="text-xs text-slate-300">
                {t("feedbackModal.privacy")}
              </p>
            </div>
            <p className="break-all text-xs text-slate-300">
              {t("feedbackModal.codeLabel")}: <span className="font-mono">{question.id}</span>
            </p>
            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2.5 text-sm font-semibold text-rose-200"
              >
                {t(`feedbackModal.errors.${error}`)}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <GalaxyButton variant="secondary" onClick={close}>
                {t("cancel")}
              </GalaxyButton>
              <GalaxyButton type="submit" disabled={sending}>
                {sending ? t("feedbackModal.sending") : t("feedbackModal.send")}
              </GalaxyButton>
            </div>
          </form>
        )}
      </GalaxyCard>
    </div>
  );
}
