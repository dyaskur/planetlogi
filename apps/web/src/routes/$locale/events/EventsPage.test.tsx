// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError, type EventsHub, type RenderedQuestion } from "@planetlogi/api-client";
import { apiClient } from "../../../store/authStore";
import { EventsPage } from "./EventsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function renderEvents(locale: "en" | "id" = "en"): Promise<HTMLElement> {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: locale,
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
          <EventsPage locale={locale} />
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

const baseHub: EventsHub = {
  sundayMeteorOpen: true,
  sundayWindowNotice: "Open every Sunday 06:00–22:00 local time.",
  creatorQuarter: "2026-Q4",
  creatorTheme: "Space fractions",
  creatorEntries: [],
};

it("shows closed state and disables start button when Sunday Meteor is closed", async () => {
  vi.spyOn(apiClient, "getEventsHub").mockResolvedValue({
    ...baseHub,
    sundayMeteorOpen: false,
  });

  const container = await renderEvents("id");
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.id.social.events.sundayClosed)
  );
  const btn = findButton(container, resources.id.social.events.sundayOpensAt);
  expect(btn).toBeTruthy();
  expect(btn!.disabled).toBe(true);
});

it("shows 403, 409, and generic error messages when starting Meteor fails", async () => {
  vi.spyOn(apiClient, "getEventsHub").mockResolvedValue(baseHub);
  const startSpy = vi.spyOn(apiClient, "startSundayMeteor");

  const container = await renderEvents("en");
  await vi.waitFor(() =>
    expect(findButton(container, resources.en.social.events.sundayStart)).toBeTruthy()
  );

  startSpy.mockRejectedValueOnce(new ApiError(403, "closed"));
  await act(async () => {
    findButton(container, resources.en.social.events.sundayStart)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.social.events.sundayClosedError)
  );

  startSpy.mockRejectedValueOnce(new ApiError(409, "already done"));
  await act(async () => {
    findButton(container, resources.en.social.events.sundayStart)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.social.events.sundayAlreadyDoneError)
  );

  startSpy.mockRejectedValueOnce(new Error("network down"));
  await act(async () => {
    findButton(container, resources.en.social.events.sundayStart)!.click();
  });
  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.social.events.sundayStartError)
  );
});

it("keeps meteor answers intact when submitting fails", async () => {
  vi.spyOn(apiClient, "getEventsHub").mockResolvedValue(baseHub);
  vi.spyOn(apiClient, "startSundayMeteor").mockResolvedValue({
    sessionId: "meteor-1",
    questions: [{ id: "q1", stem: "2 + 3 = ?" } as RenderedQuestion],
  });
  vi.spyOn(apiClient, "submitSundayMeteor").mockRejectedValue(new Error("network down"));

  const container = await renderEvents("en");
  await vi.waitFor(() =>
    expect(findButton(container, resources.en.social.events.sundayStart)).toBeTruthy()
  );

  await act(async () => {
    findButton(container, resources.en.social.events.sundayStart)!.click();
  });
  await vi.waitFor(() => expect(container.querySelector("input[type='text']")).toBeTruthy());

  const input = container.querySelector("input[type='text']") as HTMLInputElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, "5");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  await act(async () => {
    findButton(container, resources.en.social.events.sundaySubmit)!.click();
  });

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.social.events.sundaySubmitError)
  );
  expect((container.querySelector("input[type='text']") as HTMLInputElement).value).toBe("5");
});

it("shows error and keeps draft when creator submission fails", async () => {
  vi.spyOn(apiClient, "getEventsHub").mockResolvedValue(baseHub);
  vi.spyOn(apiClient, "submitCreatorChallenge").mockRejectedValue(new Error("server error"));

  const container = await renderEvents("en");
  await vi.waitFor(() =>
    expect(findButton(container, resources.en.social.events.creatorSubmit)).toBeTruthy()
  );

  const titleInput = container.querySelector("input[type='text']") as HTMLInputElement;
  const summaryInput = container.querySelector("textarea") as HTMLTextAreaElement;
  await act(async () => {
    const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const areaSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    inputSetter.call(titleInput, "Orbit Fractions");
    titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    areaSetter.call(summaryInput, "Share 3/4 of a moon pizza between astronauts.");
    summaryInput.dispatchEvent(new Event("input", { bubbles: true }));
  });

  await act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

  await vi.waitFor(() =>
    expect(container.textContent).toContain(resources.en.social.events.creatorSubmitError)
  );
  expect(titleInput.value).toBe("Orbit Fractions");
  expect(summaryInput.value).toContain("moon pizza");
});
