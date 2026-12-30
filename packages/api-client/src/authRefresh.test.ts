import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, type Principal } from "./index";

const userA: Principal = {
  id: "user-a",
  role: "STUDENT",
  displayName: "A",
  grade: 3,
  preferredLocale: "en",
  timezone: "UTC",
};

const userB: Principal = {
  id: "user-b",
  role: "ADMIN",
  displayName: "B",
  preferredLocale: "en",
  timezone: "UTC",
};

describe("createApiClient per-instance refresh isolation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("isolates refresh locks and AbortControllers across independent client instances", async () => {
    let signalA: AbortSignal | undefined;
    let signalB: AbortSignal | undefined;
    let resolveRefreshA!: (res: Response) => void;
    let resolveRefreshB!: (res: Response) => void;
    let streakCallsB = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://web.test/api/v1/auth/refresh") {
        signalA = init?.signal as AbortSignal | undefined;
        return new Promise<Response>((resolve) => {
          resolveRefreshA = resolve;
        });
      }
      if (url === "https://admin.test/api/v1/auth/refresh") {
        signalB = init?.signal as AbortSignal | undefined;
        return new Promise<Response>((resolve) => {
          resolveRefreshB = resolve;
        });
      }
      if (url === "https://web.test/api/v1/auth/logout") {
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }
      if (url === "https://admin.test/api/v1/streak/status") {
        streakCallsB += 1;
        return streakCallsB === 1
          ? Promise.resolve(new Response(JSON.stringify({ detail: "expired" }), { status: 401 }))
          : Promise.resolve(new Response(JSON.stringify({ currentStreak: 9 }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ detail: "expired" }), { status: 401 }));
    });

    const webRefreshed = vi.fn();
    const adminRefreshed = vi.fn();
    const webClient = createApiClient("https://web.test", { onSessionRefreshed: webRefreshed });
    const adminClient = createApiClient("https://admin.test", {
      onSessionRefreshed: adminRefreshed,
    });

    const webReq = webClient.getStreakStatus().catch((e) => e);
    const adminReq = adminClient.getStreakStatus();

    await vi.waitFor(() => {
      expect(signalA).toBeDefined();
      expect(signalB).toBeDefined();
    });

    await webClient.logout();
    expect(signalA?.aborted).toBe(true);
    expect(signalB?.aborted).toBe(false);

    resolveRefreshA(new Response(JSON.stringify({ user: userA }), { status: 200 }));
    resolveRefreshB(new Response(JSON.stringify({ user: userB }), { status: 200 }));

    const webErr = await webReq;
    const adminRes = await adminReq;
    expect(webErr).toBeInstanceOf(ApiError);
    expect((webErr as ApiError).sessionExpired).toBe(false);
    expect(webRefreshed).not.toHaveBeenCalled();
    expect(adminRes.currentStreak).toBe(9);
    expect(adminRefreshed).toHaveBeenCalledWith(userB, undefined);
  });

  it("rejects downloadCsv when session epoch changes after headers or during blob read", async () => {
    let token = 1;
    let blobReadStarted = false;
    const client = createApiClient("https://reports.test", {
      captureSessionToken: () => token,
    });

    // Change epoch right after headers arrive.
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => {
      token = 2;
      return new Response("col\nval\n", {
        status: 200,
        headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="report.csv"' },
      });
    });

    await expect(client.downloadClassReportCsv("cls-1", "en")).rejects.toMatchObject({
      status: 401,
    });

    // Change epoch while reading the blob body.
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => {
      return {
        ok: true,
        status: 200,
        headers: new Headers({
          "Content-Type": "text/csv",
          "Content-Disposition": 'attachment; filename="report.csv"',
        }),
        blob: async () => {
          blobReadStarted = true;
          token = 3;
          return new Blob(["col\nval\n"], { type: "text/csv" });
        },
      } as unknown as Response;
    });

    await expect(client.downloadClassReportCsv("cls-1", "en")).rejects.toMatchObject({
      status: 401,
    });
    expect(blobReadStarted).toBe(true);
  });

  it("suppresses refresh when canRefresh returns false and keeps sessionExpired false on 503", async () => {
    let refreshCalls = 0;
    const expiredSpy = vi.fn();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls += 1;
        return new Response(JSON.stringify({ detail: "db down" }), { status: 503 });
      }
      return new Response(JSON.stringify({ detail: "expired" }), { status: 401 });
    });

    const blockedClient = createApiClient("", {
      canRefresh: () => false,
      onSessionExpired: expiredSpy,
    });
    await expect(blockedClient.getStreakStatus()).rejects.toMatchObject({
      status: 401,
      sessionExpired: false,
    });
    expect(refreshCalls).toBe(0);
    expect(expiredSpy).not.toHaveBeenCalled();

    const transientClient = createApiClient("", {
      canRefresh: () => true,
      onSessionExpired: expiredSpy,
    });
    await expect(transientClient.getStreakStatus()).rejects.toMatchObject({
      status: 503,
      sessionExpired: false,
    });
    expect(refreshCalls).toBe(1);
    expect(expiredSpy).not.toHaveBeenCalled();
  });

  it("renews without the lock when another tab never releases it", async () => {
    vi.stubGlobal("navigator", {
      locks: {
        request: async (_: string, options: LockOptions, task: (lock: null) => unknown) => {
          if (options.ifAvailable) return task(null);
          throw new DOMException("Waited too long", "TimeoutError");
        },
      },
    });
    const paths: string[] = [];
    const replies: Response[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      paths.push(String(input));
      const reply =
        paths.length < 3
          ? new Response("{}", { status: 401 })
          : new Response(JSON.stringify({ user: userA, currentStreak: 4 }), { status: 200 });
      replies.push(reply);
      return reply;
    });

    expect((await createApiClient("").getStreakStatus()).currentStreak).toBe(4);
    expect(paths).toEqual([
      "/api/v1/streak/status",
      "/api/v1/auth/me",
      "/api/v1/auth/refresh",
      "/api/v1/streak/status",
    ]);
    // An unread reply keeps the browser's request open.
    expect(replies[1]?.bodyUsed).toBe(true);
    vi.unstubAllGlobals();
  });

  it("doesn't end the session when the check after a refused renewal fails", async () => {
    vi.stubGlobal("navigator", {});
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      new Response("{}", { status: String(input).endsWith("/auth/me") ? 503 : 401 })
    );
    const onSessionExpired = vi.fn();

    await expect(createApiClient("", { onSessionExpired }).getStreakStatus()).rejects.toMatchObject({
      status: 503,
      sessionExpired: false,
    });
    expect(onSessionExpired).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("doesn't take a renewal that stalls halfway for a sign-out", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", {});
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
      const body = new ReadableStream({
        start: (stream) => init?.signal?.addEventListener("abort", () => stream.error(init.signal?.reason)),
      });
      return new Response(body, { status: 503 });
    });

    const renewal = createApiClient("").refresh().catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await renewal).toMatchObject({ name: "AbortError" });
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("gives up on a renewal that never gets an answer, and tries again on the next request", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", {});
    let connected = false;
    let renewed = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (!String(input).endsWith("/auth/refresh")) {
        return new Response(JSON.stringify({ currentStreak: 4 }), { status: renewed ? 200 : 401 });
      }
      if (!connected) {
        return new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        });
      }
      renewed = true;
      return new Response(JSON.stringify({ user: userA }), { status: 200 });
    });
    const onSessionExpired = vi.fn();
    const client = createApiClient("", { onSessionExpired });

    const first = client.getStreakStatus().catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await first).toMatchObject({ name: "AbortError" });
    expect(onSessionExpired).not.toHaveBeenCalled();

    connected = true;
    expect((await client.getStreakStatus()).currentStreak).toBe(4);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
