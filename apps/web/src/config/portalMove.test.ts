import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildMovedUrl, movedLoginUrl } from "./portalMove";

const LEARN = "https://learn.planetlogi.example";
const PARENT = "https://parent.planetlogi.example";
const TEACHER = "https://teacher.planetlogi.example";

describe("buildMovedUrl", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_STUDENT_URL", LEARN);
    vi.stubEnv("VITE_PARENT_URL", PARENT);
    vi.stubEnv("VITE_TEACHER_URL", TEACHER);
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["/en/dashboard", "", `${LEARN}/en/dashboard`],
    ["/id/training", "?curriculum=ALL&grade=3&token=secret&next=//evil.example", `${LEARN}/id/training?curriculum=ALL&grade=3`],
    ["/id/astro-quiz/print/ABC-12", "", `${LEARN}/id/astro-quiz/print/ABC-12`],
    ["/en/report", "", `${LEARN}/en/report`],
    ["/en/parent/assignments/new", "?skill=frac.1&childId=c1", `${PARENT}/en/parent/assignments/new?skill=frac.1&childId=c1`],
    ["/en/profile-settings/subscription", "", `${PARENT}/en/profile-settings/subscription`],
    ["/en/report/print", "?childId=c1&grade=2", `${PARENT}/en/report/print?grade=2&childId=c1`],
    ["/id/teacher/classes/abc/report/print", "", `${TEACHER}/id/teacher/classes/abc/report/print`],
  ])("moves %s%s", (path, search, expected) => {
    expect(buildMovedUrl(path, search)).toBe(expected);
  });

  it.each([
    "/en", "/en/login", "/en/landing", "/en/pricing", "/en/help", "/en/leaderboard",
    "/en/assignments", "/en/profile-settings", "/en/report/print", "/en/admin", "/fr/dashboard",
    "/en/training/..", "/en/training/%2e%2e", "/en//evil.example",
  ])("keeps %s here", (path) => {
    expect(buildMovedUrl(path, "")).toBeNull();
  });

  it("keeps everything here until that portal's address is set", () => {
    vi.stubEnv("VITE_STUDENT_URL", "");
    expect(buildMovedUrl("/en/dashboard", "")).toBeNull();
    expect(movedLoginUrl("student", "en")).toBeNull();
    expect(movedLoginUrl("parent", "id")).toBe(`${PARENT}/id/login`);
  });
});
