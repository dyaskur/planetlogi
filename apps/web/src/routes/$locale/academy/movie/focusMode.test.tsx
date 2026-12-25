// @vitest-environment jsdom

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startMovie } from "./movieTestKit";

const ROCK = "Masukkan satu batu ke kantong";
let movie: Awaited<ReturnType<typeof startMovie>>;
const proto = HTMLDialogElement.prototype;
const { showModal, close } = proto;

beforeEach(() => {
  // jsdom does not lay out dialogs, so only the open state matters here.
  proto.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  proto.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  });
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(async () => {
  await movie.stop();
  await settle();
  Object.assign(proto, { showModal, close });
});

/** The browser goes back in history a moment later. */
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 30))));
const dialog = () => movie.container.querySelector("dialog")!;
const goOn = () => [...movie.container.querySelectorAll("button")].find((b) => b.textContent!.includes("Lanjutkan"));

describe("focus mode", () => {
  it("fills the screen on Play and locks the page behind it", async () => {
    movie = await startMovie("g1-wn-l2", "id");
    expect(dialog().open).toBe(true);
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.activeElement).toBe(movie.find("Jeda"));
    expect(goOn()).toBeUndefined();
  });

  it("closes with the button, pauses, and keeps the progress", async () => {
    movie = await startMovie("g1-wn-l2", "id");
    // The class that keeps the closed dialog on the page has no styles in jsdom, which hides it instead.
    dialog().style.display = "block";
    const entries = window.history.length;
    await movie.run(120);
    for (let i = 0; i < 9; i++) await movie.press(ROCK);
    await movie.press("Tutup film");
    await settle();
    expect(dialog().open).toBe(false);
    expect(document.documentElement.style.overflow).toBe("");
    expect(movie.find("Putar")).toBeDefined();
    expect(document.activeElement).toBe(goOn());
    expect(window.history.state?.movieFocus).toBeUndefined();

    // Nothing in the picture reacts while it is a part of the page.
    expect(movie.find(ROCK)!.closest("[inert]")).not.toBeNull();
    await act(async () => goOn()!.click());
    expect(dialog().open).toBe(true);
    expect(movie.find(ROCK)!.closest("[inert]")).toBeNull();
    await movie.press(ROCK);
    await movie.run(1);
    expect(movie.subtitle()).toBe("Hebat! Kantong kedua sudah penuh!");
    expect(window.history.length).toBe(entries);
  });

  it("closes with the back button and with Escape", async () => {
    movie = await startMovie("g1-wn-l2", "id");
    const url = window.location.href;
    window.history.back();
    await settle();
    expect(dialog().open).toBe(false);
    expect(window.location.href).toBe(url);

    await act(async () => goOn()!.click());
    const escape = new Event("cancel", { cancelable: true });
    await act(async () => void dialog().dispatchEvent(escape));
    await settle();
    expect(dialog().open).toBe(false);
    expect(window.history.state?.movieFocus).toBeUndefined();
  });

  it("closes with one press of the back button after the forward button was used", async () => {
    movie = await startMovie("g1-wn-l2", "id");
    window.history.back();
    await settle();
    window.history.forward();
    await settle();
    expect(window.history.state?.movieFocus).toBe(true);
    await act(async () => goOn()!.click());
    window.history.back();
    await settle();
    expect(dialog().open).toBe(false);
    expect(window.history.state?.movieFocus).toBeUndefined();
  });

  it("goes to the exercises after it closes", async () => {
    const onFinish = vi.fn(() => expect(dialog().open).toBe(false));
    movie = await startMovie("g1-wn-l2", "id", onFinish);
    await movie.run(120);
    for (let i = 0; i < 10; i++) await movie.press(ROCK);
    await movie.run(60);
    await movie.press("24");
    await movie.run(60);
    for (let i = 0; i < 3; i++) await movie.press("Masukkan satu kantong berisi 10 ke roket");
    for (let i = 0; i < 5; i++) await movie.press("Masukkan satu batu ke roket");
    await movie.press("Luncurkan!");
    await movie.run(60);
    await movie.press("Lanjut ke latihan");
    await settle();
    await movie.run(0.2);
    expect(onFinish).toHaveBeenCalledTimes(1);

    // It also works from the page, after closing on the last scene.
    await movie.press("Lanjut ke latihan");
    expect(onFinish).toHaveBeenCalledTimes(2);
  });
});
