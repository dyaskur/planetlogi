import { ApiError, type BrainGalaxyHeartbeat, type BrainGalaxyHub, type MiniGameZone } from "@planetlogi/api-client";
import type { BrainGameMove } from "@planetlogi/brain-games";
import { apiClient, useAuthStore } from "../../../store/authStore";

export interface ActiveSessionSummaryDTO {
  sessionId: string;
  gameId: string;
  sessionDate: string;
  seed: number;
  startedAt: string;
  lastSeenAt: string;
  windowEndAt: string;
}

export interface ExtendedBrainGalaxyHub extends BrainGalaxyHub {
  windowStart?: string;
  windowEnd?: string;
  idleTimeoutSec?: number;
  activeSession?: ActiveSessionSummaryDTO | null;
}

export interface ExtendedHeartbeatResult extends BrainGalaxyHeartbeat {
  sessionId?: string;
  sessionDate?: string;
  sessionClosed?: boolean;
  closeReason?: string;
  currentLocalDate?: string;
  currentIsOpen?: boolean;
  currentUsedSec?: number;
  currentRemainingSec?: number;
  currentLockedByTimer?: boolean;
}

export interface ExtendedEnterResponse {
  zone: MiniGameZone;
  heartbeat: ExtendedHeartbeatResult;
  sessionId?: string;
  sessionDate?: string;
  seed?: number;
  idleTimeoutSec?: number;
  windowEndAt?: string;
}

export interface ScoreSubmitResponse {
  gameId: string;
  score: number;
  bestScore: number;
  isNewRecord: boolean;
  remainingSec: number;
}

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  (typeof window !== "undefined" ? "" : "http://localhost:8080");

async function parseError(res: Response, sessionExpired = false): Promise<ApiError> {
  let detail: string | undefined;
  try {
    const body = (await res.json()) as { detail?: string; title?: string };
    detail = body.detail ?? body.title;
  } catch {
    // ignore non-json errors
  }
  return new ApiError(res.status, detail ?? `HTTP ${res.status}`, detail, sessionExpired);
}

async function authorizedPost<T>(
  path: string,
  body: unknown,
  opts?: { keepalive?: boolean; allowRefresh?: boolean }
): Promise<T> {
  const cleanBase = API_BASE.replace(/\/$/, "");
  const allowRefresh = opts?.allowRefresh ?? true;
  const res = await fetch(`${cleanBase}${path}`, {
    method: "POST",
    credentials: "include",
    keepalive: opts?.keepalive,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    if (res.status === 401 && allowRefresh && useAuthStore.getState().user !== null) {
      try {
        await apiClient.refresh();
        return authorizedPost<T>(path, body, { ...opts, allowRefresh: false });
      } catch (refreshErr) {
        if (refreshErr instanceof ApiError && (refreshErr.status === 401 || refreshErr.status === 403)) {
          useAuthStore.getState().markSessionExpired();
          throw await parseError(res, true);
        }
        throw refreshErr;
      }
    }
    throw await parseError(res, false);
  }
  return (await res.json()) as T;
}

export function fetchBrainGalaxyHub(locale: string): Promise<ExtendedBrainGalaxyHub> {
  return apiClient.getBrainGalaxyHub(locale) as Promise<ExtendedBrainGalaxyHub>;
}

export function enterBrainGalaxySession(gameId: string, locale: string): Promise<ExtendedEnterResponse> {
  return apiClient.enterBrainGalaxyGame(gameId, locale) as Promise<ExtendedEnterResponse>;
}

export function sendSessionHeartbeat(params: {
  gameId: string;
  elapsedSec: number;
  sessionId?: string;
  final?: boolean;
}): Promise<ExtendedHeartbeatResult> {
  // Preserve legacy payload shape when the server/mock did not issue a sessionId.
  if (!params.sessionId) {
    return apiClient.sendBrainGalaxyHeartbeat(params.gameId, params.elapsedSec) as Promise<ExtendedHeartbeatResult>;
  }
  return authorizedPost<ExtendedHeartbeatResult>("/api/v1/brain-galaxy/heartbeat", {
    gameId: params.gameId,
    elapsedSec: 0,
    sessionId: params.sessionId,
    ...(params.final ? { final: true } : {}),
  });
}

export function exitBrainGalaxySession(
  sessionId: string,
  keepalive = false
): Promise<ExtendedHeartbeatResult> {
  return authorizedPost<ExtendedHeartbeatResult>(
    `/api/v1/brain-galaxy/sessions/${encodeURIComponent(sessionId)}/exit`,
    {},
    { keepalive }
  );
}

export function submitSessionScore(params: {
  gameId: string;
  score: number;
  sessionId?: string;
  moves: BrainGameMove[];
}): Promise<ScoreSubmitResponse> {
  // Preserve legacy payload shape when the server/mock did not issue a sessionId.
  if (!params.sessionId) {
    return apiClient.submitBrainGalaxyScore(params.gameId, params.score);
  }
  return authorizedPost<ScoreSubmitResponse>(
    `/api/v1/brain-galaxy/games/${encodeURIComponent(params.gameId)}/score`,
    {
      sessionId: params.sessionId,
      moves: params.moves,
    }
  );
}
