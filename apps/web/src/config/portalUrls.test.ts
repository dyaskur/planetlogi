import { describe, expect, it } from "vitest";
import {
  buildCurrentStudentUrl,
  buildPortalUrl,
  resolveCurrentStudentOrigin,
  resolvePortalOrigin,
} from "./portalUrls";

describe("portalUrls", () => {
  it("resolves distinct loopback dev defaults when unset in dev", () => {
    expect(resolvePortalOrigin("public", { isDev: true, rawEnv: "", currentOrigin: "http://localhost:5173" })).toBe(
      "http://public.localhost:5175"
    );
    expect(resolvePortalOrigin("student", { isDev: true, rawEnv: "", currentOrigin: "http://localhost:5173" })).toBe(
      "http://learn.localhost:5176"
    );
    expect(resolvePortalOrigin("parent", { isDev: true, rawEnv: "", currentOrigin: "http://localhost:5173" })).toBe(
      "http://parent.localhost:5177"
    );
    expect(resolvePortalOrigin("teacher", { isDev: true, rawEnv: "", currentOrigin: "http://localhost:5173" })).toBe(
      "http://teacher.localhost:5178"
    );
    expect(resolvePortalOrigin("admin", { isDev: true, rawEnv: "", currentOrigin: "http://localhost:5173" })).toBe(
      "http://127.0.0.1:5174"
    );
    expect(resolvePortalOrigin("student", { isDev: true, rawEnv: "http://learn.localhost:5176" })).toBe(
      "http://learn.localhost:5176"
    );
    expect(resolvePortalOrigin("student", { isDev: true, rawEnv: "http://evil-localhost:5176" })).toBeNull();
    expect(resolvePortalOrigin("student", { isDev: false, rawEnv: "http://learn.localhost:5176" })).toBeNull();
    expect(
      buildPortalUrl("parent", "en", "register", {
        isDev: true,
        allowDevDefault: false,
        rawEnv: "",
        currentOrigin: "http://localhost:5173",
      })
    ).toBeNull();
    expect(
      buildPortalUrl("parent", "en", "register", {
        isDev: true,
        allowDevDefault: true,
        rawEnv: "",
        currentOrigin: "http://public.localhost:5175",
      })
    ).toBe("http://parent.localhost:5177/en/register");
  });

  it("fails closed in production when missing or malformed", () => {
    expect(resolvePortalOrigin("parent", { isDev: false, rawEnv: "" })).toBeNull();
    expect(resolvePortalOrigin("parent", { isDev: false, rawEnv: "http://parent.planetlogi.example" })).toBeNull();
    expect(resolvePortalOrigin("parent", { isDev: false, rawEnv: " https://parent.planetlogi.example" })).toBeNull();
    expect(resolvePortalOrigin("parent", { isDev: false, rawEnv: "https://parent.planetlogi.example." })).toBeNull();
    expect(resolvePortalOrigin("parent", { isDev: false, rawEnv: "https://parent.planetlogi.example/en" })).toBeNull();
    expect(resolvePortalOrigin("parent", { isDev: false, rawEnv: "https://parent.planetlogi.example?x=1" })).toBeNull();
    expect(resolvePortalOrigin("parent", { isDev: false, rawEnv: "https://user:pass@parent.planetlogi.example" })).toBeNull();
    expect(resolvePortalOrigin("parent", { isDev: false, rawEnv: "https://parent.planetlogi.example\n" })).toBeNull();
  });

  it("rejects self-origin loops", () => {
    expect(
      resolvePortalOrigin("parent", {
        isDev: false,
        rawEnv: "https://parent.planetlogi.example",
        currentOrigin: "https://parent.planetlogi.example",
      })
    ).toBeNull();
  });

  it("builds allowlisted locale-scoped portal URLs in both en and id", () => {
    expect(
      buildPortalUrl("parent", "en", "register", {
        isDev: false,
        rawEnv: "https://parent.planetlogi.example",
        currentOrigin: "https://planetlogi.example",
      })
    ).toBe("https://parent.planetlogi.example/en/register");
    expect(
      buildPortalUrl("student", "id", "home", {
        isDev: false,
        rawEnv: "https://learn.planetlogi.example/",
        currentOrigin: "https://planetlogi.example",
      })
    ).toBe("https://learn.planetlogi.example/id");
    expect(
      buildPortalUrl("teacher", "id", "login", {
        isDev: false,
        rawEnv: "https://teacher.planetlogi.example",
        currentOrigin: "https://planetlogi.example",
      })
    ).toBe("https://teacher.planetlogi.example/id/login");
    expect(
      buildPortalUrl("admin", "en", "home", {
        isDev: false,
        rawEnv: "https://admin.planetlogi.example",
        currentOrigin: "https://planetlogi.example",
      })
    ).toBe("https://admin.planetlogi.example/en");
  });

  it("resolves active student host across Phase 8 pilot and Phase 9 Learn cutover", () => {
    expect(
      buildCurrentStudentUrl("en", "login", {
        isDev: false,
        studentRawEnv: "",
        publicRawEnv: "https://planetlogi.yaskur.net",
        currentOrigin: "https://parent.planetlogi.yaskur.net",
      })
    ).toBe("https://planetlogi.yaskur.net/en/login");

    expect(
      buildCurrentStudentUrl("id", "login", {
        isDev: false,
        studentRawEnv: "https://learn.planetlogi.yaskur.net",
        publicRawEnv: "https://planetlogi.yaskur.net",
        currentOrigin: "https://parent.planetlogi.yaskur.net",
      })
    ).toBe("https://learn.planetlogi.yaskur.net/id/login");

    expect(
      resolveCurrentStudentOrigin({
        isDev: true,
        studentRawEnv: "",
        publicRawEnv: "",
        currentOrigin: "http://parent.localhost:5177",
      })
    ).toBe("http://localhost:5173");

    expect(
      resolveCurrentStudentOrigin({
        isDev: false,
        studentRawEnv: "https://parent.planetlogi.yaskur.net",
        publicRawEnv: "",
        currentOrigin: "https://parent.planetlogi.yaskur.net",
      })
    ).toBeNull();
  });
});
