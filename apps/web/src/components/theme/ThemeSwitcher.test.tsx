// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import i18n from "../../i18n/init";
import { apiClient, useAuthStore } from "../../store/authStore";
import { resetThemeSyncForTests } from "../../store/themeStore";
import { ThemeSwitcher } from "./ThemeSwitcher";

let container: HTMLDivElement;
let root: Root;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(async () => {
  window.localStorage.clear();
  await i18n.changeLanguage("en");
  resetThemeSyncForTests();
  useAuthStore.setState({ user: null, hydrated: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

describe("ThemeSwitcher", () => {
  it("opens popover and switches between cosmic dark and bright pastel themes", async () => {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ThemeSwitcher variant="popover" />
        </I18nextProvider>
      );
    });

    const trigger = container.querySelector("button[aria-expanded]");
    expect(trigger).not.toBeNull();
    expect(document.documentElement.dataset.theme).toBe("twilight");

    await act(async () => {
      trigger!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const buttons = Array.from(container.querySelectorAll("button[role='radio']"));
    expect(buttons).toHaveLength(6);
    expect(container.querySelectorAll("[role='radiogroup']")).toHaveLength(1);
    expect(buttons.filter((b) => b.getAttribute("tabindex") === "0")).toHaveLength(1);

    // ArrowDown moves selection across the single logical radio group without closing the popover.
    await act(async () => {
      buttons[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(document.documentElement.dataset.theme).toBe("berry");

    const cloudSkyBtn = buttons.find((b) => b.textContent?.includes("Cloud Sky"));
    expect(cloudSkyBtn).toBeDefined();

    await act(async () => {
      cloudSkyBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(document.documentElement.dataset.theme).toBe("cloud-sky");
    expect(document.documentElement.dataset.themeMode).toBe("light");
    expect(window.localStorage.getItem("planetlogi:theme:v1")).toBe("cloud-sky");
  });

  it("persists theme to the backend when a signed-in student selects Cotton Candy", async () => {
    const spy = vi
      .spyOn(apiClient, "updatePreferredTheme")
      .mockResolvedValue({ preferredTheme: "cotton-candy" });

    useAuthStore.setState({
      user: {
        id: "stu-1",
        role: "STUDENT",
        displayName: "Nadia",
        grade: 3,
        preferredLocale: "id",
        preferredTheme: "twilight",
        timezone: "Asia/Jakarta",
      },
      hydrated: true,
    });

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ThemeSwitcher variant="grid" />
        </I18nextProvider>
      );
    });

    const cottonCandyBtn = Array.from(container.querySelectorAll("button[role='radio']")).find(
      (b) => b.textContent?.includes("Cotton Candy")
    );
    expect(cottonCandyBtn).toBeDefined();

    await act(async () => {
      cottonCandyBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(spy).toHaveBeenCalledWith("cotton-candy");
    expect(document.documentElement.dataset.theme).toBe("cotton-candy");
    expect(document.documentElement.dataset.themeMode).toBe("light");
    expect(useAuthStore.getState().user?.preferredTheme).toBe("cotton-candy");
  });

  it("keeps grid radios focusable for arrow navigation while a theme save is in flight and exposes group labels", async () => {
    vi.spyOn(apiClient, "updatePreferredTheme").mockImplementation(
      () => new Promise(() => {})
    );
    useAuthStore.setState({
      user: {
        id: "stu-2",
        role: "STUDENT",
        displayName: "Bima",
        grade: 4,
        preferredLocale: "en",
        preferredTheme: "twilight",
        timezone: "Asia/Jakarta",
      },
      hydrated: true,
    });

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ThemeSwitcher variant="grid" />
        </I18nextProvider>
      );
    });

    const groups = container.querySelectorAll("[role='group'][aria-labelledby]");
    expect(groups).toHaveLength(2);

    const radios = Array.from(container.querySelectorAll<HTMLButtonElement>("button[role='radio']"));
    radios[0]!.focus();

    await act(async () => {
      radios[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(document.documentElement.dataset.theme).toBe("berry");
    expect(radios[1]!.disabled).toBe(false);
    expect(document.activeElement).toBe(radios[1]);

    await act(async () => {
      radios[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(document.documentElement.dataset.theme).toBe("aurora");
    expect(document.activeElement).toBe(radios[2]);
  });
});
