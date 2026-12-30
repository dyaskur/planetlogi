import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Lock, X } from "lucide-react";
import { create } from "zustand";
import { ApiError } from "@planetlogi/api-client";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { apiClient, useAuthStore } from "../../store/authStore";

interface ParentReauthModalState {
  open: boolean;
  userId: string | null;
  openModal: (userId?: string | null) => void;
  closeModal: () => void;
}

export const useParentReauthModalStore = create<ParentReauthModalState>((set) => ({
  open: false,
  userId: null,
  openModal: (userId) =>
    set({
      open: true,
      userId: userId ?? useAuthStore.getState().user?.id ?? null,
    }),
  closeModal: () => set({ open: false, userId: null }),
}));

if (typeof useAuthStore.subscribe === "function") {
  useAuthStore.subscribe((state, prevState) => {
    const modal = useParentReauthModalStore.getState();
    if (!modal.open) return;
    if (
      state.sessionExpired ||
      !state.user ||
      state.user.role !== "PARENT" ||
      state.user.id !== prevState.user?.id ||
      (modal.userId !== null && state.user.id !== modal.userId)
    ) {
      modal.closeModal();
    }
  });
}

export function openParentReauthModal(): void {
  useParentReauthModalStore.getState().openModal();
}

export function closeParentReauthModal(): void {
  useParentReauthModalStore.getState().closeModal();
}

export function ParentReauthModal() {
  const open = useParentReauthModalStore((s) => s.open);
  const modalUserId = useParentReauthModalStore((s) => s.userId);
  const closeModal = useParentReauthModalStore((s) => s.closeModal);
  const user = useAuthStore((s) => s.user);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);

  const isVisible =
    open &&
    !sessionExpired &&
    user !== null &&
    user.role === "PARENT" &&
    (modalUserId === null || modalUserId === user.id);

  if (!isVisible || !user) {
    return null;
  }

  return <ParentReauthModalDialog key={user.id} closeModal={closeModal} />;
}

function ParentReauthModalDialog({ closeModal }: { closeModal: () => void }) {
  const { t } = useTranslation(["portals", "auth", "common"]);

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const clearPasswordField = useCallback((sync = false) => {
    if (passwordInputRef.current) {
      passwordInputRef.current.value = "";
      passwordInputRef.current.type = "password";
    }
    if (sync) {
      flushSync(() => {
        setPassword("");
        setShowPassword(false);
      });
    } else {
      setPassword("");
      setShowPassword(false);
    }
  }, []);

  useEffect(() => {
    const input = passwordInputRef.current;
    const onPageHide = () => clearPasswordField();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) clearPasswordField();
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      if (input) {
        input.value = "";
        input.type = "password";
      }
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [clearPasswordField]);

  // Focus the password on open, keep Tab inside the dialog, and give focus back on close.
  useEffect(() => {
    const opener = document.activeElement;
    passwordInputRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
        return;
      }
      if (e.key !== "Tab") return;
      const items = dialog.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])");
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active) || active === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [closeModal]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    const requestUserId = useAuthStore.getState().user?.id ?? null;
    try {
      const res = await apiClient.reauthenticateParent(password);
      clearPasswordField(true);
      const current = useAuthStore.getState().user;
      if ((current?.id ?? null) !== requestUserId) {
        return;
      }
      if (current) {
        useAuthStore.setState({
          user: {
            ...current,
            sessionLocked: false,
            reauthExpiresAt: res.reauthExpiresAt,
          },
        });
      }
      closeModal();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.sessionExpired) {
          clearPasswordField(true);
          closeModal();
          return;
        }
        if (err.status === 429) {
          setErrorMsg(t("portals:parentLock.errorRateLimited"));
        } else if (err.status === 401) {
          setErrorMsg(t("portals:parentLock.errorInvalidPassword"));
        } else {
          setErrorMsg(t("portals:parentLock.errorGeneric"));
        }
      } else {
        setErrorMsg(t("portals:parentLock.errorGeneric"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleClose() {
    clearPasswordField(true);
    setErrorMsg(null);
    closeModal();
  }

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="parent-reauth-modal-title"
    >
      <GalaxyCard className="w-full max-w-md space-y-4 border-amber-400/35 p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2
              id="parent-reauth-modal-title"
              className="flex items-center gap-2 text-lg font-extrabold text-white"
            >
              <Lock className="h-5 w-5 text-amber-300" aria-hidden="true" />
              <span>{t("portals:parentLock.title")}</span>
            </h2>
            <p className="text-xs text-slate-300">{t("portals:parentLock.reauthNotice")}</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t("common:common.close")}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="parent-reauth-password"
              className="block text-sm font-semibold text-slate-200"
            >
              {t("portals:parentLock.passwordLabel")}
            </label>
            <div className="relative mt-1.5">
              <input
                ref={passwordInputRef}
                id="parent-reauth-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("portals:parentLock.passwordPlaceholder")}
                className="min-h-12 w-full rounded-xl border border-indigo-400/30 bg-[#0B1026] pl-4 pr-24 text-base text-white placeholder:text-slate-500 focus:border-[#22D3EE] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-cyan-300 hover:bg-white/10 cursor-pointer"
              >
                {showPassword ? (
                  <>
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                    <span>{t("auth:hidePassword")}</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    <span>{t("auth:showPassword")}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {errorMsg ? (
            <p
              role="alert"
              className="rounded-xl border border-red-400/40 bg-red-500/15 px-3.5 py-2.5 text-sm text-red-200"
            >
              {errorMsg}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <GalaxyButton type="button" variant="secondary" onClick={handleClose}>
              {t("common:common.close")}
            </GalaxyButton>
            <GalaxyButton type="submit" disabled={submitting} className="min-h-11">
              {submitting
                ? t("portals:parentLock.unlocking")
                : t("portals:parentLock.unlockSubmit")}
            </GalaxyButton>
          </div>
        </form>
      </GalaxyCard>
    </div>
  );
}
