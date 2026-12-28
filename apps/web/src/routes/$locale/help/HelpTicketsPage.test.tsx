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
import {
  ApiError,
  type HelpTicketDetailDTO,
  type HelpTicketSummaryDTO,
} from "@planetlogi/api-client";
import { normalizeLocale, resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HelpTicketsPage } from "./HelpTicketsPage";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const hydrate = vi.fn();
  const state = {
    user: { id: "stu-1", role: "STUDENT", displayName: "Raka" } as {
      id: string;
      role: string;
      displayName: string;
    } | null,
    hydrated: true,
    hydrationError: false,
    hydrate,
  };
  return {
    getHelpTickets: vi.fn(),
    getHelpTicket: vi.fn(),
    replyHelpTicket: vi.fn(),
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
    getHelpTickets: mocks.getHelpTickets,
    getHelpTicket: mocks.getHelpTicket,
    replyHelpTicket: mocks.replyHelpTicket,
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

const summary: HelpTicketSummaryDTO = {
  id: "fb-100",
  status: "IN_REVIEW",
  category: "PRINTING",
  locale: "en",
  priority: "NORMAL",
  message: "A4 page header clipped on tablet.",
  createdAt: "2026-12-27T10:00:00Z",
  updatedAt: "2026-12-27T11:00:00Z",
  replyCount: 1,
};

const detail: HelpTicketDetailDTO = {
  ...summary,
  messages: [
    {
      id: "m-1",
      visibility: "PUBLIC_REPLY",
      authorId: "",
      authorRole: "SUPPORT",
      body: "We are checking this on tablets now.",
      createdAt: "2026-12-27T11:00:00Z",
    },
    {
      id: "m-internal",
      visibility: "INTERNAL_NOTE",
      authorId: "admin-1",
      authorRole: "ADMIN",
      body: "Internal secret never shown to student",
      createdAt: "2026-12-27T11:05:00Z",
    },
  ],
};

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

function setInputValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

interface Host {
  container: HTMLDivElement;
  root: Root;
  queryClient: QueryClient;
}

const hosts: Host[] = [];

function createHost(): Host {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const host = { container, root, queryClient };
  hosts.push(host);
  return host;
}

async function renderTickets(locale: Locale): Promise<Host> {
  const host = createHost();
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
    component: () => <div>help-center-page</div>,
  });
  const ticketsRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: "/help/tickets",
    component: function TicketsRouteView() {
      const params = useParams({ strict: false });
      return <HelpTicketsPage locale={normalizeLocale((params as { locale?: string }).locale)} />;
    },
  });
  const loginRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: "/login",
    component: () => <div>login-page</div>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([helpRoute, ticketsRoute, loginRoute])]),
    history: createMemoryHistory({ initialEntries: [`/${locale}/help/tickets`] }),
  });
  await router.load();
  await act(async () => {
    host.root.render(
      <QueryClientProvider client={host.queryClient}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>
      </QueryClientProvider>
    );
  });
  return host;
}

describe("HelpTicketsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listeners.clear();
    mocks.state.user = { id: "stu-1", role: "STUDENT", displayName: "Raka" };
    mocks.state.hydrated = true;
    mocks.state.hydrationError = false;
    mocks.getHelpTickets.mockResolvedValue({ tickets: [summary] });
    mocks.getHelpTicket.mockResolvedValue(detail);
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    while (hosts.length > 0) {
      const host = hosts.pop()!;
      await act(async () => {
        host.root.unmount();
      });
      host.container.remove();
      host.queryClient.clear();
    }
    vi.unstubAllGlobals();
  });

  it("renders localized ticket list and public thread in EN and ID without internal notes", async () => {
    for (const locale of ["en", "id"] as const) {
      const host = await renderTickets(locale);
      const copy = resources[locale].portals.help.tickets;
      await act(async () => {
        await vi.waitFor(() => expect(host.container.textContent).toContain("fb-100"));
      });
      expect(host.container.textContent).toContain(copy.title);
      expect(host.container.textContent).toContain(copy.statuses.IN_REVIEW);
      expect(host.container.textContent).toContain(copy.categories.PRINTING);
      expect(host.container.textContent).toContain("A4 page header clipped on tablet.");
      await act(async () => {
        await vi.waitFor(() =>
          expect(host.container.textContent).toContain("We are checking this on tablets now.")
        );
      });
      expect(host.container.textContent).toContain(copy.authorSupport);
      expect(host.container.textContent).not.toContain("Internal secret never shown to student");
      expect(host.container.querySelector(`a[href="/${locale}/help"]`)).toBeTruthy();

      await act(async () => {
        host.root.unmount();
      });
      host.container.remove();
      host.queryClient.clear();
      hosts.splice(hosts.indexOf(host), 1);
    }
  });

  it("sends a reply and preserves the draft with localized error handling on failure", async () => {
    const { container } = await renderTickets("en");
    await act(async () => {
      await vi.waitFor(() =>
        expect(container.textContent).toContain("We are checking this on tablets now.")
      );
    });

    const textarea = container.querySelector<HTMLTextAreaElement>("#help-ticket-reply")!;
    const form = textarea.closest("form")!;
    await act(async () => {
      setInputValue(textarea, "Any update for parents?");
    });

    mocks.replyHelpTicket.mockRejectedValueOnce(new ApiError(401, "Unauthorized"));
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    const alert = await vi.waitFor(() => {
      const el = container.querySelector('[data-testid="help-ticket-reply-error"]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.textContent).toContain("session has expired");
    expect(textarea.value).toBe("Any update for parents?");

    const updated: HelpTicketDetailDTO = {
      ...detail,
      messages: [
        ...detail.messages,
        {
          id: "m-2",
          visibility: "PUBLIC_REPLY",
          authorId: "stu-1",
          authorRole: "STUDENT",
          body: "Any update for parents?",
          createdAt: "2026-12-27T12:00:00Z",
        },
      ],
    };
    mocks.replyHelpTicket.mockResolvedValueOnce(updated);
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await vi.waitFor(() => expect(mocks.replyHelpTicket).toHaveBeenCalledTimes(2));
    });
    expect(mocks.replyHelpTicket).toHaveBeenLastCalledWith("fb-100", {
      message: "Any update for parents?",
      reopen: true,
    });
    await act(async () => {
      await vi.waitFor(() =>
        expect(container.querySelector('[data-testid="help-ticket-reply-success"]')).toBeTruthy()
      );
    });
    expect(textarea.value).toBe("");
    expect(container.textContent).toContain("Any update for parents?");
  });

  it("shows a reopen option for resolved tickets and sends reopen with the reply", async () => {
    const resolved: HelpTicketDetailDTO = {
      ...detail,
      status: "RESOLVED",
      messages: detail.messages.slice(0, 1),
    };
    mocks.getHelpTickets.mockResolvedValue({
      tickets: [{ ...summary, status: "RESOLVED", replyCount: 1 }],
    });
    mocks.getHelpTicket.mockResolvedValue(resolved);
    const reopened: HelpTicketDetailDTO = {
      ...resolved,
      status: "OPEN",
      messages: [
        ...resolved.messages,
        {
          id: "m-reopen",
          visibility: "PUBLIC_REPLY",
          authorId: "stu-1",
          authorRole: "STUDENT",
          body: "It happened again today.",
          createdAt: "2026-12-27T12:30:00Z",
        },
      ],
    };
    mocks.replyHelpTicket.mockResolvedValueOnce(reopened);
    const { container } = await renderTickets("en");
    await act(async () => {
      await vi.waitFor(() => expect(container.querySelector("#help-ticket-reply")).toBeTruthy());
    });
    expect(container.textContent).toContain(
      resources.en.portals.help.tickets.reopenLabel
    );
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox.checked).toBe(true);
    const textarea = container.querySelector<HTMLTextAreaElement>("#help-ticket-reply")!;
    await act(async () => {
      setInputValue(textarea, "It happened again today.");
    });
    await act(async () => {
      textarea.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await vi.waitFor(() =>
        expect(mocks.replyHelpTicket).toHaveBeenCalledWith("fb-100", {
          message: "It happened again today.",
          reopen: true,
        })
      );
    });
    await act(async () => {
      await vi.waitFor(() =>
        expect(container.textContent).toContain(resources.en.portals.help.tickets.statuses.OPEN)
      );
    });
  });
});
