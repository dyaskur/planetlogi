// @vitest-environment jsdom

import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useParams,
} from "@tanstack/react-router";
import { ApiError, type FeedbackTicket, type HelpFeedbackReceipt } from "@planetlogi/api-client";
import { normalizeLocale, resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HelpPage } from "./HelpPage";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const hydrate = vi.fn();
  const state = {
    user: null as { id: string; role: string; displayName: string } | null,
    hydrated: true,
    hydrationError: false,
    hydrate,
  };
  return {
    createCmsFeedback: vi.fn(),
    submitHelpFeedback: vi.fn(),
    hydrate,
    listeners,
    state,
    setAuthState(patch: Partial<Pick<typeof state, "user" | "hydrated" | "hydrationError">>) {
      Object.assign(state, patch);
      for (const listener of listeners) listener();
    },
  };
});

vi.mock("../../../store/authStore", () => ({
  apiClient: {
    createCmsFeedback: mocks.createCmsFeedback,
    submitHelpFeedback: mocks.submitHelpFeedback,
  },
  useAuthStore: (selector: (s: typeof mocks.state) => unknown) =>
    useSyncExternalStore(
      (onChange) => {
        mocks.listeners.add(onChange);
        return () => mocks.listeners.delete(onChange);
      },
      () => selector(mocks.state)
    ),
}));

function makeI18n(locale: Locale) {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    lng: locale,
    fallbackLng: "en",
    resources: resources as unknown as Record<string, Record<string, Record<string, unknown>>>,
    ns: ["common", "portals"],
    defaultNS: "portals",
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
  return instance;
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("HelpPage", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITE_ADMIN_URL", "");
    mocks.listeners.clear();
    mocks.state.user = null;
    mocks.state.hydrated = true;
    mocks.state.hydrationError = false;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
    vi.unstubAllEnvs();
  });

  async function renderHelp(locale: Locale = "en") {
    const i18n = makeI18n(locale);
    const rootRoute = createRootRoute({ component: Outlet });
    const localeRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/$locale",
      component: Outlet,
    });
    const helpRoute = createRoute({
      getParentRoute: () => localeRoute,
      path: "/help",
      component: function HelpRouteView() {
        const params = useParams({ strict: false });
        return <HelpPage locale={normalizeLocale((params as { locale?: string }).locale)} />;
      },
    });
    const loginRoute = createRoute({
      getParentRoute: () => localeRoute,
      path: "/login",
      component: () => <div>login-page</div>,
    });
    const adminRoute = createRoute({
      getParentRoute: () => localeRoute,
      path: "/admin",
      component: () => <div>admin-cms-page</div>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([localeRoute.addChildren([helpRoute, loginRoute, adminRoute])]),
      history: createMemoryHistory({ initialEntries: [`/${locale}/help`] }),
    });
    await router.load();
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <I18nextProvider i18n={i18n}>
            <RouterProvider router={router} />
          </I18nextProvider>
        </QueryClientProvider>
      );
    });
    return { router, i18n };
  }

  it("keeps EN and ID help keys aligned and preserves legacy q1..q3 keys", () => {
    expect(Object.keys(resources.en.portals.help).sort()).toEqual(
      Object.keys(resources.id.portals.help).sort()
    );
    expect(Object.keys(resources.en.portals.help.items).sort()).toEqual(
      Object.keys(resources.id.portals.help.items).sort()
    );
    expect(Object.keys(resources.en.portals.help.items).length).toBe(15);
    expect(resources.en.portals.help.q1.length).toBeGreaterThan(0);
    expect(resources.id.portals.help.a3.length).toBeGreaterThan(0);
  });

  it("renders accurate grouped Student, Parent, and Teacher FAQs in EN and ID", async () => {
    await renderHelp("en");
    expect(container.textContent).toContain("Student");
    expect(container.textContent).toContain("Parent");
    expect(container.textContent).toContain("Teacher");
    expect(container.textContent).toContain("06:00 – 22:00");

    const spBtn = container.querySelector<HTMLButtonElement>("#faq-question-spAcRewards")!;
    const bgBtn = container.querySelector<HTMLButtonElement>("#faq-question-brainGalaxyCap")!;
    const ppBtn = container.querySelector<HTMLButtonElement>("#faq-question-parentPrintQuizzes")!;
    const trBtn = container.querySelector<HTMLButtonElement>("#faq-question-teacherRollover")!;
    await act(async () => {
      spBtn.click();
      bgBtn.click();
      ppBtn.click();
      trBtn.click();
    });
    expect(container.textContent).toContain("17 SP");
    expect(container.textContent).toContain("+5 AC");
    expect(container.textContent).toContain("25 minutes per day");
    expect(container.textContent).toContain("08:00 – 20:00");
    expect(container.textContent).toContain("08:00 – 18:00");
    expect(container.textContent).not.toContain("narrow the window in Family Settings");
    expect(container.textContent).toContain("School Admin or platform Admin");
    expect(container.textContent).toContain("Print A4");

    await renderHelp("id");
    const bgId = container.querySelector<HTMLButtonElement>("#faq-question-brainGalaxyCap")!;
    const tpId = container.querySelector<HTMLButtonElement>("#faq-question-teacherPrintQuizzes")!;
    const trId = container.querySelector<HTMLButtonElement>("#faq-question-teacherRollover")!;
    await act(async () => {
      bgId.click();
      tpId.click();
      trId.click();
    });
    expect(container.textContent).not.toContain("mempersempit jam buka");
    expect(container.textContent).toContain("Admin Sekolah atau Admin platform");
    expect(container.textContent).toContain("Cetak A4");
    expect(container.textContent).toContain("kotak Nilai");
  });

  it("avoids dangling aria-controls on collapsed FAQs, supports keyboard tabs/search, and restores focus on clear", async () => {
    await renderHelp("en");

    // Collapsed FAQ must not reference an unmounted panel ID
    const collapsedBtn = container.querySelector<HTMLButtonElement>("#faq-question-spAcRewards")!;
    expect(collapsedBtn.getAttribute("aria-expanded")).toBe("false");
    expect(collapsedBtn.getAttribute("aria-controls")).toBeNull();

    // Expanded FAQ references an existing DOM element
    const openBtn = container.querySelector<HTMLButtonElement>("#faq-question-dailyOrbitHours")!;
    const controlledId = openBtn.getAttribute("aria-controls");
    expect(controlledId).toBe("faq-answer-dailyOrbitHours");
    expect(document.getElementById(controlledId!)).not.toBeNull();

    const allTab = container.querySelector<HTMLButtonElement>("#help-tab-all")!;
    const studentTab = container.querySelector<HTMLButtonElement>("#help-tab-student")!;
    const teacherTab = container.querySelector<HTMLButtonElement>("#help-tab-teacher")!;

    await act(async () => {
      allTab.focus();
      allTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(studentTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(studentTab);

    await act(async () => {
      studentTab.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(teacherTab.getAttribute("aria-selected")).toBe("true");

    await act(async () => {
      teacherTab.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(allTab.getAttribute("aria-selected")).toBe("true");

    // Search "print" -> matches 3 FAQs and auto-expands
    const search = container.querySelector<HTMLInputElement>("#help-search")!;
    await act(async () => {
      setInputValue(search, "print");
    });
    expect(container.textContent).toContain("3 questions found");
    expect(container.querySelector("#faq-question-teacherCsvSlips")).not.toBeNull();

    // Clear Search X button clears query and returns focus to #help-search
    const clearX = container.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]')!;
    await act(async () => {
      clearX.click();
    });
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(search);

    // Search unmatched -> empty state Clear filters restores query, tab, and focus
    await act(async () => {
      setInputValue(search, "zzzz-no-match");
    });
    expect(container.textContent).toContain("No matching questions found");
    const clearFilters = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Clear search & show all")
    )!;
    await act(async () => {
      clearFilters.click();
    });
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(search);
    expect(container.textContent).toContain("15 questions found");
  });

  it("shows loading, hydration-error retry, and guest sign-in prompt without calling feedback APIs", async () => {
    mocks.state.hydrated = false;
    mocks.state.hydrationError = false;
    await renderHelp("en");
    expect(container.textContent).toContain("Checking account access...");

    await act(async () => {
      mocks.setAuthState({ hydrationError: true });
    });
    const errorBox = container.querySelector('[data-testid="help-feedback-session-error"]');
    expect(errorBox).not.toBeNull();
    expect(errorBox?.querySelector('[role="alert"]')?.textContent).toContain(
      resources.en.common.sessionError
    );
    const retryBtn = errorBox?.querySelector("button") as HTMLButtonElement;
    await act(async () => {
      retryBtn.click();
    });
    expect(mocks.hydrate).toHaveBeenCalledTimes(1);

    await act(async () => {
      mocks.setAuthState({ hydrated: true, hydrationError: false, user: null });
    });
    const guestBox = container.querySelector('[data-testid="help-feedback-guest"]');
    expect(guestBox).not.toBeNull();
    expect(guestBox?.querySelector('a[href="/en/login"]')).not.toBeNull();
    expect(mocks.submitHelpFeedback).not.toHaveBeenCalled();
    expect(mocks.createCmsFeedback).not.toHaveBeenCalled();
  });

  it("allows signed-in non-staff roles to submit minimal feedback with locale override, focus handling, and no admin link", async () => {
    for (const role of ["STUDENT", "PARENT", "TEACHER", "SCHOOL_ADMIN"]) {
      vi.clearAllMocks();
      const inflight = deferred<HelpFeedbackReceipt>();
      mocks.submitHelpFeedback.mockReturnValueOnce(inflight.promise);
      mocks.state.user = { id: `u-${role}`, role, displayName: role };

      await renderHelp("id");

      expect(container.querySelector("#help-feedback-code")).toBeNull();
      expect(container.querySelector("#help-feedback-category")).toBeNull();

      const localeSelect = container.querySelector<HTMLSelectElement>("#help-feedback-locale")!;
      const message = container.querySelector<HTMLTextAreaElement>("#help-feedback-message")!;
      expect(message.getAttribute("autocomplete")).toBe("off");
      const options = Array.from(localeSelect.options).map((o) => o.textContent);
      expect(options).toEqual([resources.id.common.language.en, resources.id.common.language.id]);

      const submitBtn = container.querySelector<HTMLButtonElement>('[data-testid="help-feedback-submit"]')!;
      const form = submitBtn.closest("form")!;

      // Empty/whitespace message triggers validation, moves focus, and blocks API call
      await act(async () => {
        setInputValue(message, "   ");
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      expect(container.querySelector("#help-feedback-validation")).not.toBeNull();
      expect(document.activeElement).toBe(message);
      expect(mocks.submitHelpFeedback).not.toHaveBeenCalled();

      // Switch locale override from id -> en and submit with double-submit guard
      await act(async () => {
        setInputValue(localeSelect, "en");
        setInputValue(message, "Audio stalled on lesson slide.");
      });
      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      expect(mocks.submitHelpFeedback).toHaveBeenCalledTimes(1);
      expect(mocks.createCmsFeedback).not.toHaveBeenCalled();
      expect(mocks.submitHelpFeedback).toHaveBeenCalledWith({
        locale: "en",
        message: "Audio stalled on lesson slide.",
      });

      await act(async () => {
        inflight.resolve({ id: `fb-${role}`, status: "OPEN" });
      });

      const success = container.querySelector<HTMLDivElement>('[data-testid="help-feedback-success"]')!;
      expect(document.activeElement).toBe(success);
      expect(success.textContent).toContain(`fb-${role}`);
      expect(success.querySelector('a[href="/id/admin"]')).toBeNull();
      expect(success.querySelector('a[href="http://127.0.0.1:5174/id"]')).toBeNull();

      // Clicking "Submit another ticket" focuses #help-feedback-message
      const anotherBtn = success.querySelector("button") as HTMLButtonElement;
      await act(async () => {
        anotherBtn.click();
      });
      expect(document.activeElement).toBe(container.querySelector("#help-feedback-message"));
    }
  });

  it("preserves staff workflow and resets confirmation on live reactive account switch (without remounting router)", async () => {
    mocks.state.user = { id: "ed-1", role: "CONTENT_EDITOR", displayName: "Editor" };
    const inflight = deferred<FeedbackTicket>();
    mocks.createCmsFeedback.mockReturnValueOnce(inflight.promise);

    await renderHelp("en");

    const codeInput = container.querySelector<HTMLInputElement>("#help-feedback-code")!;
    expect(codeInput.getAttribute("maxlength")).toBe("64");
    expect(codeInput.getAttribute("autocomplete")).toBe("off");

    const category = container.querySelector<HTMLSelectElement>("#help-feedback-category")!;
    const message = container.querySelector<HTMLTextAreaElement>("#help-feedback-message")!;
    const submitBtn = container.querySelector<HTMLButtonElement>('[data-testid="help-feedback-submit"]')!;
    const form = submitBtn.closest("form")!;

    await act(async () => {
      setInputValue(category, "printing");
      setInputValue(message, "A4 page header clipped on tablet.");
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(mocks.createCmsFeedback).toHaveBeenCalledWith({
      questionCode: "help-printing",
      locale: "en",
      message: "A4 page header clipped on tablet.",
    });

    await act(async () => {
      inflight.resolve({
        id: "fb-42",
        questionCode: "help-printing",
        locale: "en",
        message: "A4 page header clipped on tablet.",
        status: "OPEN",
        createdAt: "2026-12-26T22:00:00Z",
      });
    });

    const success = container.querySelector('[data-testid="help-feedback-success"]')!;
    expect(success.querySelector('a[href="http://127.0.0.1:5174/en"]')).not.toBeNull();

    // Update the reactive auth store on the SAME mounted router/tree!
    await act(async () => {
      mocks.setAuthState({ user: { id: "admin-2", role: "ADMIN", displayName: "Admin" } });
    });
    expect(container.querySelector('[data-testid="help-feedback-success"]')).toBeNull();
    expect(container.querySelector('[data-testid="help-feedback-submit"]')).not.toBeNull();
  });

  it("maps 401/403/400/429/503 errors cleanly, preserves draft, and clears alert on edit", async () => {
    mocks.state.user = { id: "stu-1", role: "STUDENT", displayName: "Raka" };
    await renderHelp("en");

    const message = container.querySelector<HTMLTextAreaElement>("#help-feedback-message")!;
    const submitBtn = container.querySelector<HTMLButtonElement>('[data-testid="help-feedback-submit"]')!;
    const form = submitBtn.closest("form")!;

    await act(async () => {
      setInputValue(message, "Typo in Indonesian fraction label.");
    });

    const cases: Array<[unknown, string]> = [
      [new ApiError(401, "Unauthorized"), "session has expired"],
      [new ApiError(403, "Forbidden"), "does not have permission"],
      [new ApiError(400, "Bad Request"), "check your language and message"],
      [new ApiError(429, "Too Many Requests"), "sent several tickets recently"],
      [new ApiError(503, "Unavailable"), "Your text has been kept"],
    ];

    for (const [err, expectedSnippet] of cases) {
      mocks.submitHelpFeedback.mockRejectedValueOnce(err);
      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      const alert = container.querySelector('[data-testid="help-feedback-error"]');
      expect(alert?.textContent).toContain(expectedSnippet);
      expect(message.value).toBe("Typo in Indonesian fraction label.");
    }

    // Editing the message clears the stale error banner
    await act(async () => {
      setInputValue(message, "Typo in Indonesian fraction label (updated).");
    });
    expect(container.querySelector('[data-testid="help-feedback-error"]')).toBeNull();
  });

  it("translates validation errors live when switching EN to ID while mounted", async () => {
    mocks.state.user = { id: "stu-validate-i18n", role: "STUDENT", displayName: "Raka" };
    const { i18n } = await renderHelp("en");

    const submitBtn = container.querySelector<HTMLButtonElement>('[data-testid="help-feedback-submit"]')!;
    const form = submitBtn.closest("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    const validation = container.querySelector("#help-feedback-validation")!;
    expect(validation.textContent).toBe(
      resources.en.portals.help.feedback.validationMessageRequired
    );

    await act(async () => {
      await i18n.changeLanguage("id");
    });
    expect(validation.textContent).toBe(
      resources.id.portals.help.feedback.validationMessageRequired
    );
    expect(validation.textContent).not.toBe(
      resources.en.portals.help.feedback.validationMessageRequired
    );
  });

  it("counts Unicode code points, clamps without splitting surrogate pairs, and accepts 501 emoji", async () => {
    mocks.state.user = { id: "stu-emoji", role: "STUDENT", displayName: "Raka" };
    mocks.submitHelpFeedback.mockResolvedValueOnce({ id: "fb-emoji", status: "OPEN" });
    await renderHelp("en");

    const message = container.querySelector<HTMLTextAreaElement>("#help-feedback-message")!;
    expect(message.getAttribute("maxlength")).toBeNull();

    const emoji501 = "😀".repeat(501);
    const emoji1001 = "😀".repeat(1001);
    await act(async () => {
      setInputValue(message, emoji501);
    });
    expect(message.value).toBe(emoji501);
    expect(Array.from(message.value).length).toBe(501);

    await act(async () => {
      setInputValue(message, emoji1001);
    });
    expect(Array.from(message.value).length).toBe(1000);
    expect(message.value).toBe("😀".repeat(1000));
    expect(message.value.endsWith("😀")).toBe(true);

    await act(async () => {
      setInputValue(message, emoji501);
      const form = message.closest("form")!;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(mocks.submitHelpFeedback).toHaveBeenCalledTimes(1);
    expect(mocks.submitHelpFeedback).toHaveBeenCalledWith({
      locale: "en",
      message: emoji501,
    });
  });

  it("clears conflicting search state before revealing and scrolling to a topic hash", async () => {
    await renderHelp("en");
    const search = container.querySelector<HTMLInputElement>("#help-search")!;
    await act(async () => {
      setInputValue(search, "print");
    });
    expect(search.value).toBe("print");
    expect(container.querySelector("#brainGalaxyCap")).toBeNull();

    await act(async () => {
      window.location.hash = "#brainGalaxyCap";
      window.dispatchEvent(new Event("hashchange"));
    });
    await act(async () => {
      await vi.waitFor(() => expect(container.querySelector("#brainGalaxyCap")).not.toBeNull());
    });
    expect(search.value).toBe("");
    expect(
      container.querySelector<HTMLButtonElement>("#faq-question-brainGalaxyCap")?.getAttribute("aria-expanded")
    ).toBe("true");
    window.history.replaceState(null, "", "/en/help");
  });

  it("refreshes ticket caches after submitting feedback for users and staff", async () => {
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    mocks.state.user = { id: "stu-cache", role: "STUDENT", displayName: "Raka" };
    mocks.submitHelpFeedback.mockResolvedValueOnce({ id: "fb-cache-student", status: "OPEN" });
    await renderHelp("en");

    const message = container.querySelector<HTMLTextAreaElement>("#help-feedback-message")!;
    await act(async () => {
      setInputValue(message, "Refresh my tickets list");
      message.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await vi.waitFor(() => expect(mocks.submitHelpFeedback).toHaveBeenCalledTimes(1));
    });
    await act(async () => {
      await vi.waitFor(() =>
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["help-tickets"] })
      );
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ["admin-support-tickets"] });

    invalidateSpy.mockClear();
    mocks.state.user = { id: "ed-cache", role: "CONTENT_EDITOR", displayName: "Editor" };
    mocks.createCmsFeedback.mockResolvedValueOnce({
      id: "fb-cache-staff",
      questionCode: "help-general",
      locale: "en",
      message: "Staff cache refresh",
      status: "OPEN",
      createdAt: "2026-12-28T00:00:00Z",
    } as never);
    await act(async () => {
      mocks.setAuthState({ user: { id: "ed-cache", role: "CONTENT_EDITOR", displayName: "Editor" } });
    });
    const staffMessage = container.querySelector<HTMLTextAreaElement>("#help-feedback-message")!;
    await act(async () => {
      setInputValue(staffMessage, "Staff cache refresh");
      staffMessage.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await vi.waitFor(() =>
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin-support-tickets"] })
      );
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["help-tickets"] });
    invalidateSpy.mockRestore();
  });

  it("clears search state for group hashes and handles help-prefixed group hashes", async () => {
    await renderHelp("en");
    const search = container.querySelector<HTMLInputElement>("#help-search")!;
    await act(async () => {
      setInputValue(search, "print");
    });
    expect(search.value).toBe("print");

    await act(async () => {
      window.location.hash = "#help-parent";
      window.dispatchEvent(new Event("hashchange"));
    });
    await act(async () => {
      await vi.waitFor(() => expect(search.value).toBe(""));
    });
    expect(container.querySelector<HTMLButtonElement>("#help-tab-parent")?.getAttribute("aria-selected")).toBe("true");

    await act(async () => {
      setInputValue(search, "print");
    });
    await act(async () => {
      window.location.hash = "#student";
      window.dispatchEvent(new Event("hashchange"));
    });
    await act(async () => {
      await vi.waitFor(() => expect(search.value).toBe(""));
    });
    expect(container.querySelector<HTMLButtonElement>("#help-tab-student")?.getAttribute("aria-selected")).toBe("true");
    window.history.replaceState(null, "", "/en/help");
  });

  it("links to the ticket tracker and exposes stable category and topic anchors", async () => {
    await renderHelp("en");
    const trackLink = container.querySelector<HTMLAnchorElement>('[data-testid="help-track-tickets-link"]');
    expect(trackLink?.getAttribute("href")).toBe("/en/help/tickets");
    for (const anchor of ["student", "parent", "teacher", "feedback", "dailyOrbitHours", "brainGalaxyCap"]) {
      expect(document.getElementById(anchor), anchor).not.toBeNull();
    }
  });
});
