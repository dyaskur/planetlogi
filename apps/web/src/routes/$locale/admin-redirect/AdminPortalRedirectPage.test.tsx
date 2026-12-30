// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminPortalRedirectPage } from "./AdminPortalRedirectPage";

describe("AdminPortalRedirectPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    Reflect.deleteProperty(window.navigator, "onLine");
    vi.restoreAllMocks();
  });

  async function renderRedirect(
    locale: Locale,
    props: {
      redirectTo?: (url: string) => void;
      adminUrlOverride?: string | null;
      isOfflineOverride?: boolean;
    }
  ) {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({
      resources: structuredClone(resources),
      lng: locale,
      fallbackLng: "en",
      ns: ["common"],
      defaultNS: "common",
    });

    const rootRoute = createRootRoute({ component: Outlet });
    const localeRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/$locale",
      component: () => <div>home</div>,
    });
    const adminRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/$locale/admin",
      component: () => <AdminPortalRedirectPage locale={locale} {...props} />,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([localeRoute, adminRoute]),
      history: createMemoryHistory({ initialEntries: [`/${locale}/admin`] }),
    });
    await router.load();

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>
      );
    });
  }

  for (const locale of ["en", "id"] as const) {
    it(`redirects online visitors to the configured locale-only admin portal (${locale})`, async () => {
      const redirectTo = vi.fn();
      const target = `https://admin.planetlogi.yaskur.net/${locale}`;
      await renderRedirect(locale, {
        adminUrlOverride: target,
        isOfflineOverride: false,
        redirectTo,
      });

      expect(redirectTo).toHaveBeenCalledExactlyOnceWith(target);
      expect(container.querySelector("h1")?.textContent).toBe(
        resources[locale].common.adminRedirect.title
      );
      const link = container.querySelector<HTMLAnchorElement>(`a[href="${target}"]`);
      expect(link).not.toBeNull();
      expect(link?.textContent).toContain(resources[locale].common.adminRedirect.openButton);
      expect(container.querySelector(`a[href="/${locale}"]`)).not.toBeNull();
    });

    it(`keeps installed PWAs on an offline transition screen without auto-redirecting (${locale})`, async () => {
      const redirectTo = vi.fn();
      const target = `https://admin.planetlogi.yaskur.net/${locale}`;
      await renderRedirect(locale, {
        adminUrlOverride: target,
        isOfflineOverride: true,
        redirectTo,
      });

      expect(redirectTo).not.toHaveBeenCalled();
      expect(container.textContent).toContain(resources[locale].common.adminRedirect.offlineNotice);
      expect(container.querySelector(`a[href="${target}"]`)).not.toBeNull();
    });
    it(`shows an alert and does not redirect when the admin URL is unavailable (${locale})`, async () => {
      const redirectTo = vi.fn();
      await renderRedirect(locale, {
        adminUrlOverride: null,
        isOfflineOverride: false,
        redirectTo,
      });

      expect(redirectTo).not.toHaveBeenCalled();
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        resources[locale].common.adminRedirect.unavailable
      );
      expect(container.querySelectorAll("a[href^='http']")).toHaveLength(0);
    });

    it(`redirects automatically when browser reconnects from offline (${locale})`, async () => {
      let online = false;
      Object.defineProperty(window.navigator, "onLine", {
        configurable: true,
        get: () => online,
      });
      const redirectTo = vi.fn();
      const target = `https://admin.planetlogi.yaskur.net/${locale}`;
      await renderRedirect(locale, {
        adminUrlOverride: target,
        redirectTo,
      });

      expect(redirectTo).not.toHaveBeenCalled();
      expect(container.textContent).toContain(resources[locale].common.adminRedirect.offlineNotice);

      online = true;
      await act(async () => {
        window.dispatchEvent(new Event("online"));
      });

      expect(redirectTo).toHaveBeenCalledExactlyOnceWith(target);
      expect(container.textContent).not.toContain(
        resources[locale].common.adminRedirect.offlineNotice
      );
    });

    it(`removes online and offline listeners on unmount (${locale})`, async () => {
      Object.defineProperty(window.navigator, "onLine", {
        configurable: true,
        get: () => false,
      });
      const removeSpy = vi.spyOn(window, "removeEventListener");
      const redirectTo = vi.fn();
      const target = `https://admin.planetlogi.yaskur.net/${locale}`;
      await renderRedirect(locale, {
        adminUrlOverride: target,
        redirectTo,
      });

      await act(async () => {
        root.unmount();
      });
      root = createRoot(container);

      const removedEvents = removeSpy.mock.calls.map(([eventName]) => eventName);
      expect(removedEvents).toContain("online");
      expect(removedEvents).toContain("offline");

      await act(async () => {
        window.dispatchEvent(new Event("online"));
      });
      expect(redirectTo).not.toHaveBeenCalled();
    });
  }
});
