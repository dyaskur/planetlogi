import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources, type Locale } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { vi } from "vitest";
import type { MovieLesson } from "./lessonMovies";
import LessonMoviePlayer from "./LessonMoviePlayer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Fills in the real text of the app. */
export const text = (locale: Locale, key: string, values: Record<string, unknown> = {}) => {
  const found = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], resources[locale].academy.movie);
  return String(found).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name]));
};

/** Renders a movie with a clock the test controls, and starts it. */
export async function startMovie(lessonCode: MovieLesson, locale: Locale, onFinish: () => void = () => {}) {
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal("cancelAnimationFrame", () => {
    frames = [];
  });
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ resources, lng: locale, ns: ["academy"], defaultNS: "academy", interpolation: { escapeValue: false } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <LessonMoviePlayer lessonCode={lessonCode} locale={locale} title="Movie" onFinish={onFinish} />
      </I18nextProvider>
    );
  });

  const find = (name: string) =>
    [...container.querySelectorAll<HTMLElement>("button,[role=button],[role=slider]")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent) === name
    );
  const get = (name: string) => {
    const target = find(name);
    if (!target) throw new Error(`No control called ${name}`);
    return target;
  };
  const startPicture = container.querySelector("svg[role=group]")?.cloneNode(true) as Element;
  await act(async () => container.querySelector<HTMLElement>("button")!.click());

  return {
    container,
    /** The scene behind the start button. */
    startPicture,
    find,
    subtitle: () => container.querySelector("p[aria-live]")!.textContent!,
    /** Lets the movie play for some seconds. */
    run: async (seconds: number) => {
      await act(async () => {
        for (let i = 0; i < seconds * 10 && frames.length > 0; i++) {
          const batch = frames;
          frames = [];
          now += 100;
          batch.forEach((f) => f(now));
        }
      });
    },
    seek: async (seconds: number) => {
      const bar = container.querySelector<HTMLInputElement>("input[type=range]")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bar, String(seconds));
        bar.dispatchEvent(new Event("input", { bubbles: true }));
      });
    },
    press: async (name: string) => {
      await act(async () => {
        get(name).dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    },
    keys: async (name: string, ...pressed: string[]) => {
      for (const key of pressed) {
        await act(async () => {
          get(name).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
        });
      }
    },
    stop: async () => {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
      container.remove();
    },
  };
}
