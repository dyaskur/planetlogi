import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  extractPathLocale,
  parseLocaleCookie,
  resolveInitialLocale,
} from "./config";

describe("locale config helpers", () => {
  it("extracts supported path locales only", () => {
    expect(extractPathLocale("/en/login")).toBe("en");
    expect(extractPathLocale("/id/dashboard")).toBe("id");
    expect(extractPathLocale("/ID/")).toBe("id");
    expect(extractPathLocale("/fr/login")).toBeNull();
    expect(extractPathLocale("/")).toBeNull();
    expect(extractPathLocale(null)).toBeNull();
  });

  it("parses locale cookies from raw header strings", () => {
    expect(parseLocaleCookie(`${LOCALE_COOKIE_NAME}=id; other=1`)).toBe("id");
    expect(parseLocaleCookie(`foo=bar; ${LOCALE_COOKIE_NAME}=en-US`)).toBe("en");
    expect(parseLocaleCookie(`foo=bar; ${LOCALE_COOKIE_NAME}=fr`)).toBe(DEFAULT_LOCALE);
    expect(parseLocaleCookie(`${LOCALE_COOKIE_NAME}=`)).toBeNull();
    expect(parseLocaleCookie("other=value")).toBeNull();
    expect(parseLocaleCookie(undefined)).toBeNull();
  });

  it("resolves initial locale with path > saved > cookie > browser > default precedence", () => {
    expect(
      resolveInitialLocale({
        pathname: "/id/admin",
        savedLocale: "en",
        cookieLocale: "en",
        browserLanguage: "en-US",
      })
    ).toBe("id");

    expect(
      resolveInitialLocale({
        pathname: "/admin",
        savedLocale: "id",
        cookieLocale: "en",
        browserLanguage: "en-US",
      })
    ).toBe("id");

    expect(
      resolveInitialLocale({
        pathname: "/",
        savedLocale: "fr",
        cookieLocale: "id",
        browserLanguage: "en-US",
      })
    ).toBe("id");

    expect(
      resolveInitialLocale({
        pathname: "/",
        savedLocale: null,
        cookieLocale: null,
        browserLanguage: "id-ID",
      })
    ).toBe("id");

    expect(resolveInitialLocale({})).toBe(DEFAULT_LOCALE);
  });
});
