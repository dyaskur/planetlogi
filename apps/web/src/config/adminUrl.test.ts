// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEV_DEFAULT_ADMIN_ORIGIN,
  buildAdminPortalUrl,
  navigateToAdminPortal,
  parseAdminOrigin,
  resolveAdminOrigin,
} from "./adminUrl";

describe("adminUrl", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates strict raw HTTPS origins and rejects malformed or loopback HTTP in prod", () => {
    expect(parseAdminOrigin("https://admin.planetlogi.yaskur.net")).toBe(
      "https://admin.planetlogi.yaskur.net"
    );
    expect(parseAdminOrigin("https://admin.planetlogi.yaskur.net/")).toBe(
      "https://admin.planetlogi.yaskur.net"
    );
    expect(parseAdminOrigin("https://admin.planetlogi.yaskur.net:443")).toBe(
      "https://admin.planetlogi.yaskur.net"
    );
    expect(parseAdminOrigin("http://127.0.0.1:5174", { allowLoopbackHttp: false })).toBeNull();
    expect(parseAdminOrigin("http://127.0.0.1:5174", { allowLoopbackHttp: true })).toBe(
      "http://127.0.0.1:5174"
    );
    expect(parseAdminOrigin("http://[::1]:5174", { allowLoopbackHttp: true })).toBe(
      "http://[::1]:5174"
    );
    expect(parseAdminOrigin("http://evil.example:5174", { allowLoopbackHttp: true })).toBeNull();

    for (const bad of [
      "",
      " https://admin.planetlogi.yaskur.net",
      "https://admin.planetlogi.yaskur.net\r\n",
      "\thttps://admin.planetlogi.yaskur.net",
      "https:admin.planetlogi.yaskur.net",
      "https://admin.planetlogi.yaskur.net/en",
      "https://admin.planetlogi.yaskur.net?token=abc",
      "https://admin.planetlogi.yaskur.net#hash",
      "https://user:pass@admin.planetlogi.yaskur.net",
      "https://admin.planetlogi.yaskur.net.",
      "https://192.0.2.1.:443",
      "https://admin..planetlogi.yaskur.net",
      "https://.admin.planetlogi.yaskur.net",
      "https://admin.planetlogi.yaskur.net:0443",
      "https://admin.planetlogi.yaskur.net:0",
      "https://admin.planetlogi.yaskur.net\u3002",
    ]) {
      expect(parseAdminOrigin(bad, { allowLoopbackHttp: false }), bad).toBeNull();
      expect(parseAdminOrigin(bad, { allowLoopbackHttp: true }), `dev ${bad}`).toBeNull();
    }
  });

  it("uses dev default when unset in dev, fails closed in prod, and prevents self-origin loops", () => {
    expect(
      resolveAdminOrigin({ rawEnv: undefined, isDev: true, currentOrigin: "http://localhost:5173" })
    ).toBe(DEV_DEFAULT_ADMIN_ORIGIN);
    expect(
      resolveAdminOrigin({ rawEnv: "", isDev: true, currentOrigin: "http://localhost:5173" })
    ).toBe(DEV_DEFAULT_ADMIN_ORIGIN);
    expect(
      resolveAdminOrigin({ rawEnv: undefined, isDev: false, currentOrigin: "https://planetlogi.yaskur.net" })
    ).toBeNull();
    expect(
      resolveAdminOrigin({ rawEnv: "   ", isDev: true, currentOrigin: "http://localhost:5173" })
    ).toBeNull();
    expect(
      resolveAdminOrigin({
        rawEnv: "https://planetlogi.yaskur.net",
        isDev: false,
        currentOrigin: "https://planetlogi.yaskur.net",
      })
    ).toBeNull();
    expect(
      resolveAdminOrigin({
        rawEnv: "https://admin.planetlogi.yaskur.net",
        isDev: false,
        currentOrigin: "https://planetlogi.yaskur.net",
      })
    ).toBe("https://admin.planetlogi.yaskur.net");
  });

  it("builds locale-only URLs without tokens or query params and navigates safely", () => {
    expect(
      buildAdminPortalUrl("en", {
        rawEnv: "https://admin.planetlogi.yaskur.net",
        isDev: false,
        currentOrigin: "https://planetlogi.yaskur.net",
      })
    ).toBe("https://admin.planetlogi.yaskur.net/en");
    expect(
      buildAdminPortalUrl("id", {
        rawEnv: "https://admin.planetlogi.yaskur.net",
        isDev: false,
        currentOrigin: "https://planetlogi.yaskur.net",
      })
    ).toBe("https://admin.planetlogi.yaskur.net/id");
    expect(
      buildAdminPortalUrl("fr" as "en", {
        rawEnv: "https://admin.planetlogi.yaskur.net",
        isDev: false,
        currentOrigin: "https://planetlogi.yaskur.net",
      })
    ).toBe("https://admin.planetlogi.yaskur.net/en");

    const customNav = vi.fn();
    expect(
      navigateToAdminPortal("id", {
        rawEnv: "https://admin.planetlogi.yaskur.net",
        isDev: false,
        currentOrigin: "https://planetlogi.yaskur.net",
        navigate: customNav,
      })
    ).toBe(true);
    expect(customNav).toHaveBeenCalledExactlyOnceWith("https://admin.planetlogi.yaskur.net/id");

    expect(
      navigateToAdminPortal("en", {
        rawEnv: undefined,
        isDev: false,
        currentOrigin: "https://planetlogi.yaskur.net",
        navigate: customNav,
      })
    ).toBe(false);
    expect(customNav).toHaveBeenCalledTimes(1);
  });
});
