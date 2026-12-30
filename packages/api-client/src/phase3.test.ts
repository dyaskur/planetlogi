import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./index";

const base = "https://planetlogi.example.test";
const client = createApiClient(`${base}/`);

afterEach(() => vi.unstubAllGlobals());

describe("Phase 3 API client", () => {
  it.each([
    {
      name: "bookmark a chapter whose code needs escaping",
      call: () => client.bookmarkStoryPage("planet/chapter #1", 20),
      path: "/api/v1/stories/chapters/planet%2Fchapter%20%231/bookmark",
      method: "PATCH",
      body: { page: 20 },
    },
    {
      name: "submit normalized Super Sight coordinates, including zero",
      call: () => client.tapSuperSight("sight-1", 0, 0.75, "id"),
      path: "/api/v1/super-nova/super-sight/tap?locale=id",
      method: "POST",
      body: { sessionId: "sight-1", x: 0, y: 0.75 },
    },
    {
      name: "finish a Super Sight round",
      call: () => client.finishSuperSight("sight-1", "id"),
      path: "/api/v1/super-nova/super-sight/finish?locale=id",
      method: "POST",
      body: { sessionId: "sight-1" },
    },
    {
      name: "submit indexed duel answers without changing their values",
      call: () => client.submitDuel("duel/01", { 0: { answer: "0" }, 4: { answer: "1,5" } }, "id"),
      path: "/api/v1/duels/duel%2F01/submit?locale=id",
      method: "POST",
      body: { answers: { 0: { answer: "0" }, 4: { answer: "1,5" } } },
    },
    {
      name: "recover a badge by calendar date",
      call: () => client.recoverDailyBadge("2026-11-30", "id"),
      path: "/api/v1/badges/recover?locale=id",
      method: "POST",
      body: { date: "2026-11-30" },
    },
    {
      name: "send a final Brain Galaxy heartbeat with the server session id",
      call: () =>
        client.sendBrainGalaxyHeartbeat({
          gameId: "rule-switcher",
          elapsedSec: 0,
          sessionId: "sess/1",
          final: true,
        }),
      path: "/api/v1/brain-galaxy/heartbeat",
      method: "POST",
      body: { gameId: "rule-switcher", elapsedSec: 0, sessionId: "sess/1", final: true },
    },
    {
      name: "start a practice session with the active curriculum and difficulty",
      call: () => client.startPracticeSession("num-add-within-20", "id", "easy", "KURIKULUM_MERDEKA"),
      path: "/api/v1/training/sessions?locale=id",
      method: "POST",
      body: {
        skillCode: "num-add-within-20",
        difficulty: "easy",
        curriculum: "KURIKULUM_MERDEKA",
      },
    },
    {
      name: "omit the curriculum when starting practice without a selected track",
      call: () => client.startPracticeSession("num-add-within-20", "en"),
      path: "/api/v1/training/sessions?locale=en",
      method: "POST",
      body: { skillCode: "num-add-within-20" },
    },
    {
      name: "submit a Brain Galaxy score proof with a session id and move transcript",
      call: () =>
        client.submitBrainGalaxyScore("rule/switcher", {
          sessionId: "sess-1",
          moves: [{ kind: "flex_answer", round: 0, accept: true }],
        }),
      path: "/api/v1/brain-galaxy/games/rule%2Fswitcher/score",
      method: "POST",
      body: {
        sessionId: "sess-1",
        moves: [{ kind: "flex_answer", round: 0, accept: true }],
      },
    },
  ])("$name", async ({ call, path, method, body }) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
    vi.stubGlobal("fetch", fetchMock);

    await call();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, request] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${base}${path}`);
    expect(request).toMatchObject({ method, credentials: "include" });
    expect(JSON.parse(String(request?.body))).toEqual(body);
  });

  it("lets an AstroQuiz save outlive the page, so a reload cannot cancel it", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
    vi.stubGlobal("fetch", fetchMock);

    await client.saveAstroQuizPaper("G1/HOTS 01", 75, { 1: { answer: "15" } }, "id");

    const [url, request] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${base}/api/v1/astro-quiz/papers/G1%2FHOTS%2001/save?locale=id`);
    expect(request).toMatchObject({ method: "POST", credentials: "include", keepalive: true });
    expect(JSON.parse(String(request?.body))).toEqual({
      elapsedSec: 75,
      drafts: { 1: { answer: "15" } },
    });
  });

  it("requests localized story chapters and grade-filtered showcase entries", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(Response.json({})));
    vi.stubGlobal("fetch", fetchMock);

    await client.openStoryChapter("terra_pebble-ch0", "id");
    await client.getGalaxyShowcase(2);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      `${base}/api/v1/stories/chapters/terra_pebble-ch0?locale=id`
    );
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ credentials: "include" });
    expect(fetchMock.mock.calls[1]![0]).toBe(`${base}/api/v1/showcase?grade=2`);
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ credentials: "include" });
  });

  it("propagates insufficient funds when a story unlock is denied", async () => {
    const detail = "insufficient Astro Coins (20 AC required)";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ detail }, { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    const unlock = client.unlockStoryChapter("terra_pebble-ch1", "en");
    await expect(unlock).rejects.toBeInstanceOf(ApiError);
    await expect(unlock).rejects.toMatchObject({ status: 400, detail });
    expect(fetchMock).toHaveBeenCalledWith(
      `${base}/api/v1/stories/chapters/terra_pebble-ch1/unlock?locale=en`,
      expect.objectContaining({ method: "POST", credentials: "include" })
    );
  });

  it("exits a Brain Galaxy session with keepalive and no JSON body", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
    vi.stubGlobal("fetch", fetchMock);

    await client.exitBrainGalaxySession("sess/1", { keepalive: true });

    const [url, request] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${base}/api/v1/brain-galaxy/sessions/sess%2F1/exit`);
    expect(request).toMatchObject({ method: "POST", credentials: "include", keepalive: true });
    expect(request?.body).toBeUndefined();
  });

  it("saves a CMS draft without server-owned fields", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    await client.saveCmsQuestion({
      id: "q1", status: "PUBLISHED", updatedAt: "2026-01-01T00:00:00Z",
      code: "q", grade: 3, skillCode: "s", difficulty: 2,
      stemEn: "one", stemId: "satu", hintEn: "", hintId: "",
      correctAnswer: "1", solutionStepEn: "", solutionStepId: "",
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
    expect(body).toMatchObject({ id: "q1", stemEn: "one", stemId: "satu" });
    expect(body).not.toHaveProperty("status");
    expect(body).not.toHaveProperty("updatedAt");
  });
});

describe("transient refresh failures", () => {
  it("propagates a 503 refresh failure instead of the original 401 without expiring the session", async () => {
    const expired = vi.fn();
    let epoch = 1;
    const api = createApiClient(base, {
      captureSessionToken: () => epoch,
      onSessionRefreshed: () => {
        epoch++;
      },
      onSessionExpired: expired,
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ detail: "token expired" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ detail: "refresh unavailable" }, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.submitHelpFeedback({ locale: "en", message: "Help report" })).rejects.toMatchObject({
      status: 503,
      detail: "refresh unavailable",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(expired).not.toHaveBeenCalled();
    expect(epoch).toBe(1);
  });

  it("propagates a network refresh error instead of the original 401 without expiring the session", async () => {
    const expired = vi.fn();
    let epoch = 1;
    const api = createApiClient(base, {
      captureSessionToken: () => epoch,
      onSessionRefreshed: () => {
        epoch++;
      },
      onSessionExpired: expired,
    });
    const networkError = new TypeError("Failed to fetch");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ detail: "token expired" }, { status: 401 }))
      .mockRejectedValueOnce(networkError);
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.createCmsFeedback({ questionCode: "help-center", locale: "en", message: "Help report" })).rejects.toBe(
      networkError
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(expired).not.toHaveBeenCalled();
    expect(epoch).toBe(1);
  });
});

describe("CMS authenticated writes", () => {
  it.each([
    ["same account", 200, "A", 200, 3, 0],
    ["account changed", 200, "B", 200, 2, 0],
    ["refresh denied", 403, "A", 401, 3, 1],
    ["transient failure", 503, "A", 200, 2, 0],
    ["retry denied", 200, "A", 401, 3, 1],
  ] as const)("%s", async (_, refreshStatus, id, retryStatus, calls, expiryCount) => {
    let epoch = 1;
    const expired = vi.fn();
    const cms = createApiClient(base, {
      captureSessionToken: () => epoch,
      onSessionRefreshed: (user) => {
        if (user.id !== "A") epoch++;
      },
      onSessionExpired: expired,
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({}, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ user: { id } }, { status: refreshStatus }))
      .mockResolvedValueOnce(Response.json({ id: "q" }, { status: retryStatus }));
    vi.stubGlobal("fetch", fetchMock);
    const write = cms.submitCmsForReview("q");
    if (calls === 3 && retryStatus === 200) {
      await expect(write).resolves.toEqual({ id: "q" });
    } else {
      await expect(write).rejects.toBeInstanceOf(ApiError);
    }
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    expect(expired).toHaveBeenCalledTimes(expiryCount);
  });
});

describe("CSV download session binding", () => {
  it("rejects a download when the session changes during fetch", async () => {
    let epoch = 1;
    const api = createApiClient(base, { captureSessionToken: () => epoch });
    const fetchMock = vi.fn(async () => {
      epoch = 2;
      return new Response("Date,Student\r\n", {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="planetlogi-student-progress-all-en.csv"',
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      api.downloadStudentReportCsv({ curriculum: "ALL", grade: 0, locale: "en" })
    ).rejects.toMatchObject({ status: 401, message: "Session changed during download" });
  });

  it("rejects a download when the session changes during blob read", async () => {
    let epoch = 1;
    const api = createApiClient(base, { captureSessionToken: () => epoch });
    const csvResponse = new Response("Date,Student\r\n", {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="planetlogi-student-progress-all-en.csv"',
      },
    });
    vi.spyOn(csvResponse, "blob").mockImplementation(async () => {
      epoch = 3;
      return new Blob(["Date,Student\r\n"], { type: "text/csv" });
    });
    const fetchMock = vi.fn(async () => csvResponse);
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      api.downloadStudentReportCsv({ curriculum: "ALL", grade: 0, locale: "en" })
    ).rejects.toMatchObject({ status: 401, message: "Session changed during download" });
  });
});
