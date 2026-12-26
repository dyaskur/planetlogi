// @vitest-environment jsdom

import { act } from "react";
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
import { ApiError, type FeedbackTicket } from "@planetlogi/api-client";
import { normalizeLocale, resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HelpPage } from "./HelpPage";

const mocks = vi.hoisted(() => ({
  createCmsFeedback: vi.fn(),
  authState: {
    user: null as { id: string; role: string; displayName: string } | null,
    hydrated: true,
  },
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: {
    createCmsFeedback: mocks.createCmsFeedback,
  },
  useAuthStore: (selector: (s: typeof mocks.authState) => unknown) => selector(mocks.authState),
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
    mocks.authState.user = null;
    mocks.authState.hydrated = true;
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
    return { router };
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

  it("renders grouped Student, Parent, and Teacher FAQs with accurate rules in EN and ID", async () => {
    await renderHelp("en");
    expect(container.textContent).toContain("Student");
    expect(container.textContent).toContain("Parent");
    expect(container.textContent).toContain("Teacher");
    expect(container.textContent).toContain("06:00 – 22:00");
    expect(container.querySelector('[data-testid="help-privacy-notice"]')?.textContent).toContain(
      "do not include student full names"
    );

    // Expand SP/AC and Brain Galaxy FAQs to verify rule copy
    const spBtn = container.querySelector<HTMLButtonElement>("#faq-question-spAcRewards")!;
    const bgBtn = container.querySelector<HTMLButtonElement>("#faq-question-brainGalaxyCap")!;
    await act(async () => {
      spBtn.click();
      bgBtn.click();
    });
    expect(container.textContent).toContain("17 SP");
    expect(container.textContent).toContain("+5 AC");
    expect(container.textContent).toContain("25 minutes per day");
    expect(container.textContent).toContain("08:00 – 20:00");
    expect(container.textContent).toContain("08:00 – 18:00");

    // Re-render in Indonesian
    await renderHelp("id");
    expect(container.textContent).toContain("Pusat Bantuan PlanetLogi");
    expect(container.textContent).toContain("Siswa");
    expect(container.textContent).toContain("Orang Tua");
    expect(container.textContent).toContain("Guru");
    expect(container.querySelector('[data-testid="help-privacy-notice"]')?.textContent).toContain(
      "Jangan masukkan nama lengkap siswa"
    );
  });

  it("supports category tab keyboard navigation and instant keyword search with toggleable results", async () => {
    await renderHelp("en");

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
    expect(container.querySelector("#help-group-heading-teacher")).not.toBeNull();
    expect(container.querySelector("#help-group-heading-student")).toBeNull();

    // Return to All via Home key
    await act(async () => {
      teacherTab.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(allTab.getAttribute("aria-selected")).toBe("true");

    // Search "print" -> matches parent & teacher printing FAQs plus CSV login slips, and auto-expands
    const search = container.querySelector<HTMLInputElement>("#help-search")!;
    await act(async () => {
      setInputValue(search, "print");
    });
    expect(container.textContent).toContain("3 questions found");
    expect(container.querySelector("#faq-question-teacherCsvSlips")).not.toBeNull();
    const parentPrintBtn = container.querySelector<HTMLButtonElement>(
      "#faq-question-parentPrintQuizzes"
    )!;
    expect(parentPrintBtn.getAttribute("aria-expanded")).toBe("true");

    // Clicking an expanded search result collapses it properly
    await act(async () => {
      parentPrintBtn.click();
    });
    expect(parentPrintBtn.getAttribute("aria-expanded")).toBe("false");

    // Unmatched search shows empty state & clear button resets search and tab
    await act(async () => {
      setInputValue(search, "zzzz-no-match");
    });
    expect(container.textContent).toContain("No matching questions found");
    const clearBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Clear search & show all")
    )!;
    await act(async () => {
      clearBtn.click();
    });
    expect(search.value).toBe("");
    expect(container.textContent).toContain("15 questions found");
  });

  it("enforces honest authorization UI states for hydrating, guest, and non-staff roles", async () => {
    mocks.authState.hydrated = false;
    await renderHelp("en");
    expect(container.textContent).toContain("Checking account access...");
    expect(container.querySelector('[data-testid="help-feedback-submit"]')).toBeNull();

    mocks.authState.hydrated = true;
    mocks.authState.user = null;
    await renderHelp("en");
    const guestBox = container.querySelector('[data-testid="help-feedback-guest"]');
    expect(guestBox).not.toBeNull();
    expect(guestBox?.querySelector('a[href="/en/login"]')).not.toBeNull();

    for (const role of ["STUDENT", "PARENT", "TEACHER", "SCHOOL_ADMIN"]) {
      mocks.authState.user = { id: `u-${role}`, role, displayName: role };
      await renderHelp("en");
      const restricted = container.querySelector('[data-testid="help-feedback-restricted"]');
      expect(restricted).not.toBeNull();
      expect(restricted?.textContent).toContain(role);
      expect(container.querySelector('[data-testid="help-feedback-submit"]')).toBeNull();
    }
    expect(mocks.createCmsFeedback).not.toHaveBeenCalled();
  });

  it("validates message, creates a trackable ticket using default or custom code, and guards double-submit", async () => {
    mocks.authState.user = { id: "ed-1", role: "CONTENT_EDITOR", displayName: "Editor" };
    const inflight = deferred<FeedbackTicket>();
    mocks.createCmsFeedback.mockReturnValueOnce(inflight.promise);

    await renderHelp("en");

    // Empty message rejected locally
    const submitBtn = container.querySelector<HTMLButtonElement>('[data-testid="help-feedback-submit"]')!;
    const form = submitBtn.closest("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(container.textContent).toContain("Please enter a brief description before submitting.");
    expect(mocks.createCmsFeedback).not.toHaveBeenCalled();

    // Select printing topic, leave custom code blank -> uses help-printing
    const category = container.querySelector<HTMLSelectElement>("#help-feedback-category")!;
    const message = container.querySelector<HTMLTextAreaElement>("#help-feedback-message")!;
    await act(async () => {
      setInputValue(category, "printing");
      setInputValue(message, "A4 page header clipped on tablet.");
    });

    // Double submit synchronously -> only one request fired
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(mocks.createCmsFeedback).toHaveBeenCalledTimes(1);
    expect(mocks.createCmsFeedback).toHaveBeenCalledWith({
      questionCode: "help-printing",
      locale: "en",
      message: "A4 page header clipped on tablet.",
    });
    expect(submitBtn.disabled).toBe(true);

    // Resolve ticket creation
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
    expect(success).not.toBeNull();
    expect(success.textContent).toContain("fb-42");
    expect(success.textContent).toContain("Open");
    expect(success.querySelector('a[href="/en/admin"]')).not.toBeNull();

    // Switching account resets confirmation state
    mocks.authState.user = { id: "admin-2", role: "ADMIN", displayName: "Admin" };
    await renderHelp("id");
    expect(container.querySelector('[data-testid="help-feedback-success"]')).toBeNull();
    expect(container.querySelector('[data-testid="help-feedback-submit"]')).not.toBeNull();
  });

  it("maps 401/403/400/500 errors cleanly while preserving the typed draft", async () => {
    mocks.authState.user = { id: "admin-1", role: "ADMIN", displayName: "Admin" };
    await renderHelp("en");

    const codeInput = container.querySelector<HTMLInputElement>("#help-feedback-code")!;
    const message = container.querySelector<HTMLTextAreaElement>("#help-feedback-message")!;
    const submitBtn = container.querySelector<HTMLButtonElement>('[data-testid="help-feedback-submit"]')!;
    const form = submitBtn.closest("form")!;

    await act(async () => {
      setInputValue(codeInput, "g3-fr-01");
      setInputValue(message, "Typo in Indonesian fraction label.");
    });

    const cases: Array<[unknown, string]> = [
      [new ApiError(401, "Unauthorized"), "session has expired"],
      [new ApiError(403, "Forbidden"), "does not have permission"],
      [new ApiError(400, "Bad Request"), "check the code, language, and message"],
      [new ApiError(503, "Unavailable"), "Your text has been kept"],
    ];

    for (const [err, expectedSnippet] of cases) {
      mocks.createCmsFeedback.mockRejectedValueOnce(err);
      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      const alert = container.querySelector('[data-testid="help-feedback-error"]');
      expect(alert?.textContent).toContain(expectedSnippet);
      expect(codeInput.value).toBe("g3-fr-01");
      expect(message.value).toBe("Typo in Indonesian fraction label.");
    }
  });
});
