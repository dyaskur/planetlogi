import {
  ApiError,
  type BrainGalaxyEnterResponse,
  type BrainGalaxyHeartbeat,
  type BrainGalaxyHub,
  type BrainGalaxyScoreResponse,
} from "@planetlogi/api-client";
import type { BrainGameMove } from "@planetlogi/brain-games";
import { apiClient } from "../../../store/authStore";

export async function fetchAstroCoinBalance(): Promise<number> {
  try {
    return (await apiClient.me()).user.astroCoins ?? 0;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      return (await apiClient.refresh()).user.astroCoins ?? 0;
    }
    throw err;
  }
}

export function fetchBrainGalaxyHub(locale: string): Promise<BrainGalaxyHub> {
  return apiClient.getBrainGalaxyHub(locale);
}

export function enterBrainGalaxySession(
  gameId: string,
  locale: string
): Promise<BrainGalaxyEnterResponse> {
  return apiClient.enterBrainGalaxyGame(gameId, locale);
}

export function sendSessionHeartbeat(params: {
  gameId: string;
  elapsedSec: number;
  sessionId?: string;
  final?: boolean;
}): Promise<BrainGalaxyHeartbeat> {
  // Preserve legacy payload shape when the server/mock did not issue a sessionId.
  if (!params.sessionId) {
    return apiClient.sendBrainGalaxyHeartbeat({
      gameId: params.gameId,
      elapsedSec: params.elapsedSec,
    });
  }
  return apiClient.sendBrainGalaxyHeartbeat({
    gameId: params.gameId,
    elapsedSec: 0,
    sessionId: params.sessionId,
    ...(params.final ? { final: true } : {}),
  });
}

export function exitBrainGalaxySession(
  sessionId: string,
  keepalive = false
): Promise<BrainGalaxyHeartbeat> {
  return apiClient.exitBrainGalaxySession(sessionId, { keepalive });
}

export function submitSessionScore(params: {
  gameId: string;
  score: number;
  sessionId?: string;
  moves: BrainGameMove[];
}): Promise<BrainGalaxyScoreResponse> {
  // Preserve legacy payload shape when the server/mock did not issue a sessionId.
  if (!params.sessionId) {
    return apiClient.submitBrainGalaxyScore(params.gameId, { score: params.score });
  }
  return apiClient.submitBrainGalaxyScore(params.gameId, {
    sessionId: params.sessionId,
    moves: params.moves,
  });
}
