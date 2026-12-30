import {
  accountScope,
  createAuthStore,
  isUnauthenticatedError,
  type AuthState,
} from "@planetlogi/auth";
import { queryClient } from "./queryClient";
import { followUser, recordSignOut } from "./signOutMarker";

const ISOLATED_PORTALS = new Set(["public", "student", "parent", "teacher"]);

// Default to same-origin relative URLs in the browser so Vite's /api proxy and
// reverse-proxied deployments keep HttpOnly SameSite=Lax cookies first-party
// across localhost, 127.0.0.1, *.localhost, and LAN tablet/mobile devices.
// Isolated portal builds always ignore shared VITE_API_BASE_URL (mirroring apps/admin)
// so exporting combined-web env vars cannot bypass each portal's /api/* edge proxy.
export function resolveWebApiBase(options?: {
  portal?: string;
  rawApiBaseUrl?: string;
  isBrowser?: boolean;
}): string {
  const portal = (
    options?.portal ??
    (import.meta.env.VITE_PORTAL as string | undefined) ??
    "all"
  )
    .trim()
    .toLowerCase();
  const isBrowser = options?.isBrowser ?? typeof window !== "undefined";
  const fallback = isBrowser ? "" : "http://localhost:8080";
  if (ISOLATED_PORTALS.has(portal)) {
    return fallback;
  }
  const raw =
    options && "rawApiBaseUrl" in options
      ? options.rawApiBaseUrl
      : (import.meta.env.VITE_API_BASE_URL as string | undefined);
  return raw || fallback;
}

const API_BASE = resolveWebApiBase();

// Billing, subscription, children, and portal queries hold one account's private data.
const ACCOUNT_SCOPED_QUERY_PREFIXES = [
  "billing",
  "invoice",
  "subscription",
  "profile",
  "parent",
  "assignments",
  "assignment-detail",
  "reports",
  "shell-notifications",
  "shell-bonus-gift",
  "teacher",
  "admin-",
  "customization-options",
  "astro-quiz-papers",
  "astro-quiz-attempt",
  "astro-quiz-print",
  "training-review-queue",
  "training-active-session",
  "mistakes",
  "galaxy-showcase",
  "duels-lobby",
  "star-crew",
  "lb-",
  "help-tickets",
  "help-ticket-detail",
];

function isAccountScopedQueryKey(key: readonly unknown[]): boolean {
  const root = key[0];
  if (typeof root !== "string") return false;
  return ACCOUNT_SCOPED_QUERY_PREFIXES.some(
    (prefix) => root === prefix || root.startsWith(`${prefix}-`) || (prefix.endsWith("-") && root.startsWith(prefix))
  );
}

// Cached queries hold one account's data. Drop unused queries and restart the ones still
// mounted so previous-account data is cleared immediately without leaving in-flight pages
// waiting on a removed query, and re-run them on every path that can change identity.
function resetAccountQueries() {
  queryClient.removeQueries({ type: "inactive" });
  void queryClient.resetQueries();
}

export interface WebSessionPolicy {
  portal: "all" | "public" | "student" | "parent" | "teacher";
  preserveObservedAssignmentDetailOnExpiry: boolean;
  clearAllQueriesOnExpiry: boolean;
}

const DEFAULT_SESSION_POLICY: WebSessionPolicy = {
  portal: "all",
  preserveObservedAssignmentDetailOnExpiry: true,
  clearAllQueriesOnExpiry: false,
};

let activeSessionPolicy: WebSessionPolicy = { ...DEFAULT_SESSION_POLICY };

export function configureWebSessionPolicy(policy: Partial<WebSessionPolicy>): void {
  activeSessionPolicy = {
    ...DEFAULT_SESSION_POLICY,
    ...policy,
  };
}

export function getWebSessionPolicy(): WebSessionPolicy {
  return { ...activeSessionPolicy };
}

// On confirmed session expiry, portals configured with clearAllQueriesOnExpiry drop all cached
// data immediately. Combined web and the student portal keep ONLY an actively observed
// assignment-detail query alive (issue #32) because AssignmentsPage keeps unsaved QuestionPlayer
// answers in local component state; logout and account switches always reset every query.
export function clearAccountScopedQueries() {
  if (activeSessionPolicy.clearAllQueriesOnExpiry) {
    queryClient.removeQueries();
    return;
  }
  queryClient.removeQueries({
    predicate: (query) => {
      if (!isAccountScopedQueryKey(query.queryKey)) return false;
      if (
        activeSessionPolicy.preserveObservedAssignmentDetailOnExpiry &&
        query.queryKey[0] === "assignment-detail" &&
        query.getObserversCount() > 0
      ) {
        return false;
      }
      return true;
    },
  });
}

const auth = createAuthStore({
  apiBaseUrl: API_BASE,
  onAccountChanged: () => resetAccountQueries(),
  onSessionExpired: () => clearAccountScopedQueries(),
  onLogout: () => {
    recordSignOut();
    resetAccountQueries();
  },
});

auth.useAuthStore.subscribe(({ user }) => followUser(user?.id));

export const {
  apiClient,
  useAuthStore,
  useAccountScope,
  currentSessionGeneration,
  resolveApiUrl,
} = auth;

export { accountScope, isUnauthenticatedError, type AuthState };
