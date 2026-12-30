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
} from "@tanstack/react-router";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogin, mockGetLiveFeed, mockNavigateToAdminPortal, mockSetUser } = vi.hoisted(() => ({
  mockLogin: vi.fn(),
  mockGetLiveFeed: vi.fn(async () => ({ items: [] })),
  mockNavigateToAdminPortal: vi.fn(),
  mockSetUser: vi.fn(),
}));

vi.mock("../../../../config/adminUrl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../config/adminUrl")>();
  return {
    ...actual,
    navigateToAdminPortal: mockNavigateToAdminPortal,
  };
});

vi.mock("../../../../i18n/init", () => ({
  setAppLocale: vi.fn(async () => {}),
}));

vi.mock("../../../../store/authStore", () => ({
  apiClient: {
    login: mockLogin,
    getLiveFeed: mockGetLiveFeed,
  },
  useAuthStore: (selector: (s: { setUser: typeof mockSetUser }) => unknown) =>
    selector({ setUser: mockSetUser }),
}));

vi.mock("../../../../store/signOutMarker", () => ({ followUser: () => {}, openedBeforeSignOut: () => false, recordSignOut: () => {}, startVisit: () => {} }));

import { LoginPage } from "./LoginPage";

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("LoginPage password clearing and replace handoff", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function renderLogin() {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: "en",
      fallbackLng: "en",
      ns: ["auth", "common"],
      defaultNS: "common",
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const rootRoute = createRootRoute({ component: Outlet });
    const loginRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/$locale/login",
      component: () => <LoginPage locale="en" />,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([loginRoute]),
      history: createMemoryHistory({ initialEntries: ["/en/login"] }),
    });
    await router.load();
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <I18nextProvider i18n={i18n}>
            <RouterProvider router={router} />
          </I18nextProvider>
        </QueryClientProvider>
      );
    });
  }

  for (const revealBeforeSubmit of [false, true]) {
    it(`synchronously wipes DOM password and hides value before replace handoff (revealed=${revealBeforeSubmit})`, async () => {
      await renderLogin();
      const idInput = container.querySelector<HTMLInputElement>("#loginId")!;
      const pwInput = container.querySelector<HTMLInputElement>("#password")!;
      const form = container.querySelector("form")!;

      let observedBeforeNav: { value: string; type: string } | null = null;
      mockLogin.mockResolvedValue({
        user: {
          id: "adm-1",
          role: "ADMIN",
          displayName: "Admin",
          preferredLocale: "en",
          timezone: "Asia/Jakarta",
        },
      });
      mockNavigateToAdminPortal.mockImplementation(() => {
        observedBeforeNav = { value: pwInput.value, type: pwInput.type };
        return true;
      });

      await act(async () => {
        setInputValue(idInput, "admin@planetlogi.local");
        setInputValue(pwInput, "SecretStaffPass!1");
      });
      if (revealBeforeSubmit) {
        const showBtn = Array.from(container.querySelectorAll("button")).find((b) =>
          b.textContent?.includes(resources.en.auth.showPassword)
        )!;
        await act(async () => {
          showBtn.click();
        });
        expect(pwInput.type).toBe("text");
      }

      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 0));
      });

      expect(mockNavigateToAdminPortal).toHaveBeenCalledExactlyOnceWith("en", { replace: true });
      expect(observedBeforeNav).toEqual({ value: "", type: "password" });
    });
  }

  it("clears typed and revealed password on pagehide and persisted pageshow", async () => {
    await renderLogin();
    const pwInput = container.querySelector<HTMLInputElement>("#password")!;
    const showBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(resources.en.auth.showPassword)
    )!;

    await act(async () => {
      setInputValue(pwInput, "TempPass!1");
      showBtn.click();
    });
    expect(pwInput.value).toBe("TempPass!1");
    expect(pwInput.type).toBe("text");

    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(pwInput.value).toBe("");
    expect(pwInput.type).toBe("password");

    await act(async () => {
      setInputValue(pwInput, "TempPass!2");
      showBtn.click();
    });
    expect(pwInput.value).toBe("TempPass!2");
    expect(pwInput.type).toBe("text");

    await act(async () => {
      const event = new Event("pageshow");
      Object.defineProperty(event, "persisted", { value: true });
      window.dispatchEvent(event);
    });
    expect(pwInput.value).toBe("");
    expect(pwInput.type).toBe("password");
  });
});
