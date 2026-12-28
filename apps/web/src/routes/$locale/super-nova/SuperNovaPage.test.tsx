// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError, type SuperNovaHubSummary, type SuperSightSession } from "@planetlogi/api-client";
import { apiClient } from "../../../store/authStore";
import { SuperNovaPage } from "./SuperNovaPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function renderPage(): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root!.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <SuperNovaPage locale="en" />
        </QueryClientProvider>
      </I18nextProvider>
    );
  });
  return container;
}

function findButton(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(text)
  );
}

it("does not show misleading points after a hit in Super Sight practice mode", async () => {
  vi.spyOn(apiClient, "getSuperNovaHub").mockResolvedValue({
    isOpen: true,
    weeklyDiamondScore: 0,
    history: [],
  } as SuperNovaHubSummary);
  const start = vi.spyOn(apiClient, "startSuperSight").mockResolvedValue({
    sessionId: "sight-1",
    puzzleId: "p1",
    title: "Cosmic Observatory",
    foundCount: 0,
    wrongCount: 0,
    maxWrong: 5,
    score: 0,
    completed: false,
    foundPoints: [],
    timeLimitSec: 300,
  } as SuperSightSession);
  vi.spyOn(apiClient, "tapSuperSight").mockResolvedValue({
    hit: true,
    session: {
      sessionId: "sight-1",
      puzzleId: "p1",
      title: "Cosmic Observatory",
      foundCount: 1,
      wrongCount: 0,
      maxWrong: 5,
      score: 10,
      completed: true,
      foundPoints: [{ id: 1, x: 0.18, y: 0.25, radius: 0.08, found: true }],
      timeLimitSec: 300,
    } as SuperSightSession,
  });

  const container = await renderPage();
  await vi.waitFor(() => expect(findButton(container, resources.en.stories.superNova.practiceMode)).toBeTruthy());

  await act(async () => {
    findButton(container, resources.en.stories.superNova.practiceMode)!.click();
  });
  await act(async () => {
    findButton(container, resources.en.stories.superNova.sightStart)!.click();
  });

  await vi.waitFor(() => expect(start).toHaveBeenCalledWith(true, "en"));
  await vi.waitFor(() => expect(container.querySelector('rect[role="button"]')).toBeTruthy());

  await act(async () => {
    container
      .querySelector('rect[role="button"]')!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.sightHitPractice)
  );
  expect(container.textContent).toContain(
    resources.en.stories.superNova.sightPracticeScore.replace("{{score}}", "10")
  );
  expect(container.textContent).not.toContain("+10 S");
});

it("disables challenge starts when closed and lets students switch to Practice Mode", async () => {
  vi.spyOn(apiClient, "getSuperNovaHub").mockResolvedValue({
    isOpen: false,
    windowNotice: "closed on Sunday",
    weeklyDiamondScore: 0,
    history: [],
  } as SuperNovaHubSummary);

  const container = await renderPage();
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.switchToPractice)
  );

  expect(findButton(container, resources.en.stories.superNova.sightStart)!.disabled).toBe(true);
  expect(findButton(container, resources.en.stories.superNova.warpStart)!.disabled).toBe(true);

  await act(async () => {
    findButton(container, resources.en.stories.superNova.switchToPractice)!.click();
  });

  expect(findButton(container, resources.en.stories.superNova.sightStart)!.disabled).toBe(false);
  expect(findButton(container, resources.en.stories.superNova.warpStart)!.disabled).toBe(false);
});

it("shows 403, 409, and network error messages when challenge starts fail", async () => {
  vi.spyOn(apiClient, "getSuperNovaHub").mockResolvedValue({
    isOpen: true,
    weeklyDiamondScore: 0,
    history: [],
  } as SuperNovaHubSummary);
  const sightSpy = vi.spyOn(apiClient, "startSuperSight");
  const warpSpy = vi.spyOn(apiClient, "startSuperWarp");

  const container = await renderPage();
  await vi.waitFor(() =>
    expect(findButton(container, resources.en.stories.superNova.sightStart)).toBeTruthy()
  );

  sightSpy.mockRejectedValueOnce(new ApiError(403, "closed"));
  await act(async () => {
    findButton(container, resources.en.stories.superNova.sightStart)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.closedError)
  );

  warpSpy.mockRejectedValueOnce(new ApiError(409, "already done"));
  await act(async () => {
    findButton(container, resources.en.stories.superNova.warpStart)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.alreadyDoneError)
  );

  warpSpy.mockRejectedValueOnce(new Error("offline"));
  await act(async () => {
    findButton(container, resources.en.stories.superNova.warpStart)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.stories.superNova.startError)
  );
});
