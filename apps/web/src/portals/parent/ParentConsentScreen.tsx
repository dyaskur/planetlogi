import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ShieldCheck } from "lucide-react";
import { ApiError } from "@planetlogi/api-client";
import type { Locale } from "@planetlogi/i18n/config";
import { GalaxyButton, GalaxyCard } from "@planetlogi/ui";
import { ConsentField } from "../../components/privacy/ConsentField";
import { PRIVACY_NOTICE_VERSION } from "../../config/privacyNotice";
import { apiClient, useAuthStore } from "../../store/authStore";
import { broadcastParentSignedOut, clearParentSensitiveDomAndCaches, lockParentNow } from "./parentLock";

/** Asks a parent once for consent to the current privacy notice. */
export function ParentConsentScreen({ locale, parentId }: { locale: Locale; parentId: string }) {
  const { t } = useTranslation("auth");
  const navigate = useNavigate();
  const logout = useAuthStore((s) => s.logout);
  const hydrate = useAuthStore((s) => s.hydrate);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!accepted) {
      setError(t("consent.required"));
      return;
    }
    setError(null);
    setBusy(true);
    // Another tab can sign out or switch accounts while the request runs.
    const sameParent = () => useAuthStore.getState().user?.id === parentId;
    try {
      await apiClient.acceptPrivacyNotice({ parentId, privacyNoticeVersion: PRIVACY_NOTICE_VERSION, locale });
      if (!sameParent()) return;
      await hydrate();
      // Still here means that the page could not check the account again.
      if (sameParent() && useAuthStore.getState().user?.privacyConsentRequired) setError(t("consent.gateError"));
    } catch (err) {
      if (!sameParent() || (err instanceof ApiError && err.sessionExpired)) return;
      if (err instanceof ApiError && err.status === 409) {
        setAccepted(false);
        setError(t("consent.accountChanged"));
        await hydrate(); // shows the page of the account that is signed in now
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        void lockParentNow("reauth", { notifyServer: false });
        return;
      }
      setError(t(err instanceof ApiError && err.status === 412 ? "consent.outdated" : "consent.gateError"));
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    const previousUserId = useAuthStore.getState().user?.id ?? null;
    setBusy(true);
    setError(null);
    clearParentSensitiveDomAndCaches();
    try {
      if (await logout()) {
        broadcastParentSignedOut(previousUserId);
        void navigate({ to: "/$locale/login", params: { locale } });
      } else {
        setError(t("errorLogoutFailed"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <GalaxyCard className="mx-auto my-8 max-w-xl space-y-4 p-6 sm:p-8">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white">
        <ShieldCheck className="h-6 w-6 shrink-0 text-emerald-300" aria-hidden="true" />
        <span>{t("consent.gateTitle")}</span>
      </h1>
      <p className="text-sm leading-relaxed text-slate-200">{t("consent.gateBody")}</p>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <ConsentField
          id="consent-gate"
          locale={locale}
          checked={accepted}
          onChange={setAccepted}
          scope="account"
        />
        {error ? (
          <p role="alert" className="rounded-xl border border-red-400/40 bg-red-500/15 px-3.5 py-2.5 text-sm text-red-200">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <GalaxyButton type="submit" disabled={busy}>
            {busy ? t("consent.gateSaving") : t("consent.gateSubmit")}
          </GalaxyButton>
          <GalaxyButton type="button" variant="secondary" disabled={busy} onClick={() => void handleSignOut()}>
            {t("consent.gateSignOut")}
          </GalaxyButton>
        </div>
      </form>
    </GalaxyCard>
  );
}
