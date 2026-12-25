// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { LessonMovieSlot } from "./LessonMovieSlot";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.doUnmock("./LessonMoviePlayer");
  vi.restoreAllMocks();
});

it("keeps the exercises when the movie cannot load, and can try again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.doMock("./LessonMoviePlayer", () => {
    throw new Error("offline");
  });
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ resources, lng: "id", ns: ["academy", "common"], defaultNS: "academy" });
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <LessonMovieSlot lessonCode="g1-wn-l2" locale="id" title="Film" />
        <p>Latihan</p>
      </I18nextProvider>
    );
  });
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(container.querySelector("[role=alert]")?.textContent).toContain("Filmnya gagal dimuat");
  });
  expect(container.textContent).toContain("Latihan");

  vi.doMock("./LessonMoviePlayer", () => ({ default: () => <p>Film siap</p> }));
  await act(async () => container.querySelector("button")!.click());
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(container.textContent).toContain("Film siap");
  });
  expect(container.querySelector("[role=alert]")).toBeNull();
  await act(async () => root.unmount());
});
