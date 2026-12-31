// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { resources } from "@planetlogi/i18n";
import type { DailyBadgeCard } from "@planetlogi/api-client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AchievementBadgesPage } from "./AchievementBadgesPage";

const apiClientMock = vi.hoisted(() => ({
  getDailyBadgesCalendar: vi.fn(),
  recoverDailyBadge: vi.fn(),
  me: vi.fn(),
}));

vi.mock("../../../store/authStore", () => ({
  apiClient: apiClientMock,
  useAccountScope: () => "stu-1",
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
    ...rest
  }: {
    to: string;
    params: { locale: string };
    children: ReactNode;
  }) => (
    <a href={to.replace("$locale", params.locale)} {...rest}>
      {children}
    </a>
  ),
}));

type Locale = "en" | "id";

function cardFor(date: string, state: DailyBadgeCard["state"], tier = 0): DailyBadgeCard {
  return {
    date,
    dayOfMonth: Number(date.slice(8)),
    tier,
    tierCode: `TIER_${tier}`,
    tierName: "server fallback name",
    state,
    category: "SPACE",
    triviaTitle: `Title ${date}`,
    triviaFact: `Fact ${date}`,
    recoverCostAc: 20,
  };
}

const EARNED = "2026-12-24";
const RECOVERABLE = "2026-12-25";
const EXPIRED = "2026-10-31";
const TODAY = "2026-12-28";
const UPCOMING = "2026-12-29";
const NOT_STARTED = "2026-12-01";

const cards = [
  cardFor(EARNED, "EARNED", 2),
  cardFor(RECOVERABLE, "RECOVERABLE"),
  cardFor(EXPIRED, "EXPIRED"),
  cardFor(TODAY, "TODAY"),
  cardFor(UPCOMING, "UPCOMING"),
  cardFor(NOT_STARTED, "NOT_STARTED"),
];

const mounted: Array<{ unmount: () => void }> = [];

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function mountPage(locale: Locale) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources: structuredClone(resources),
    lng: locale,
    fallbackLng: "en",
    ns: ["stories"],
    defaultNS: "stories",
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <AchievementBadgesPage locale={locale} />
        </I18nextProvider>
      </QueryClientProvider>
    );
  });
  mounted.push({
    unmount: () => {
      root.unmount();
      container.remove();
      client.clear();
    },
  });
  await settle();
  const tile = (date: string) => {
    const el = container.querySelector<HTMLElement>(`[data-badge-date="${date}"]`);
    if (!el) throw new Error(`card not found: ${date}`);
    return el;
  };
  const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]');
  return { container, tile, dialog, t: i18n.getFixedT(locale, "stories") };
}

async function press(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  await settle();
}

function confirmButton(dialog: HTMLElement, label: string) {
  const button = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === label);
  if (!button) throw new Error(`button not found: ${label}`);
  return button;
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  apiClientMock.getDailyBadgesCalendar.mockResolvedValue({ cards });
  apiClientMock.me.mockResolvedValue({ user: { id: "stu-1", astroCoins: 1250 } });
});

afterEach(async () => {
  while (mounted.length > 0) {
    const entry = mounted.pop()!;
    await act(async () => entry.unmount());
  }
});

describe.each(["en", "id"] as const)("AchievementBadgesPage day states (%s)", (locale) => {
  const missed = locale === "id" ? "Hari Terlewat" : "Missed Day";

  it("offers recovery only on a recoverable day", async () => {
    const { tile, dialog, t } = await mountPage(locale);
    const card = tile(RECOVERABLE);
    expect(card.textContent).toContain(missed);
    expect(card.textContent).toContain("20 AC");
    expect(card.getAttribute("role")).toBe("button");
    await press(card);
    expect(dialog()?.textContent).toContain(t("badges.recoverConfirmTitle"));
  });

  it("shows an expired day as missed, without a price or a press", async () => {
    const { tile, dialog } = await mountPage(locale);
    const card = tile(EXPIRED);
    expect(card.textContent).toContain(missed);
    expect(card.textContent).not.toMatch(/\d+ AC/);
    expect(card.getAttribute("role")).toBeNull();
    expect(card.getAttribute("tabindex")).toBeNull();
    await press(card);
    expect(dialog()).toBeNull();
  });

  it("links today to Daily Orbit, never as missed or for a price", async () => {
    const { tile, t } = await mountPage(locale);
    const card = tile(TODAY);
    expect(card.textContent).toContain(t("badges.today"));
    expect(card.textContent).not.toContain(missed);
    expect(card.textContent).not.toMatch(/\d+ AC/);
    expect(card.tagName).toBe("A");
    expect(card.getAttribute("href")).toBe(`/${locale}/daily-orbit`);
  });

  it("shows a coming day as coming soon and does nothing on press", async () => {
    const { tile, dialog } = await mountPage(locale);
    const card = tile(UPCOMING);
    expect(card.textContent).toContain(locale === "id" ? "Segera hadir" : "Coming soon");
    expect(card.textContent).not.toContain(missed);
    expect(card.textContent).not.toMatch(/\d+ AC/);
    expect(card.getAttribute("role")).toBeNull();
    await press(card);
    expect(dialog()).toBeNull();
  });

  it("shows a day before the first one as neutral, without a price or a press", async () => {
    const { tile, dialog } = await mountPage(locale);
    const card = tile(NOT_STARTED);
    expect(card.textContent).toContain(locale === "id" ? "Sebelum kamu bergabung" : "Before you joined");
    expect(card.textContent).not.toContain(missed);
    expect(card.textContent).not.toMatch(/\d+ AC/);
    expect(card.getAttribute("role")).toBeNull();
    await press(card);
    expect(dialog()).toBeNull();
  });

  it("still flips an earned card", async () => {
    const { tile, t } = await mountPage(locale);
    expect(tile(EARNED).textContent).toContain(t("badges.flipHint"));
    expect(tile(EARNED).textContent).toContain(locale === "id" ? "Perak" : "Silver");
    await press(tile(EARNED));
    expect(tile(EARNED).textContent).toContain(`Fact ${EARNED}`);
  });

  it("shows the balance and recovers the card", async () => {
    apiClientMock.recoverDailyBadge.mockResolvedValue(cardFor(RECOVERABLE, "EARNED", 1));
    const { container, tile, dialog, t } = await mountPage(locale);
    await press(tile(RECOVERABLE));
    expect(dialog()?.textContent).toContain(locale === "id" ? "1.250 AC" : "1,250 AC");
    const confirm = confirmButton(dialog()!, t("badges.recoverConfirm"));
    expect(confirm.disabled).toBe(false);
    await press(confirm);
    expect(apiClientMock.recoverDailyBadge).toHaveBeenCalledWith(RECOVERABLE, locale);
    expect(dialog()).toBeNull();
    expect(container.textContent).toContain(t("badges.recoveredToast"));
  });

  it("blocks the button when the balance is too low", async () => {
    apiClientMock.me.mockResolvedValue({ user: { id: "stu-1", astroCoins: 19 } });
    const { tile, dialog, t } = await mountPage(locale);
    await press(tile(RECOVERABLE));
    expect(dialog()?.textContent).toContain(t("badges.balance", { balance: 19 }));
    expect(dialog()?.textContent).toContain(t("badges.notEnough", { cost: 20 }));
    const confirm = confirmButton(dialog()!, t("badges.recoverConfirm"));
    expect(confirm.disabled).toBe(true);
    await press(confirm);
    expect(apiClientMock.recoverDailyBadge).not.toHaveBeenCalled();
  });
});

describe("AchievementBadgesPage edge cases", () => {
  it("allows exactly enough coins", async () => {
    apiClientMock.me.mockResolvedValue({ user: { id: "stu-1", astroCoins: 20 } });
    const { tile, dialog, t } = await mountPage("id");
    await press(tile(RECOVERABLE));
    expect(confirmButton(dialog()!, t("badges.recoverConfirm")).disabled).toBe(false);
  });

  it("lets the server decide when the balance cannot be read", async () => {
    apiClientMock.me.mockRejectedValue(new Error("offline"));
    const { tile, dialog, t } = await mountPage("id");
    await press(tile(RECOVERABLE));
    expect(dialog()?.textContent).toContain(t("badges.balanceError"));
    expect(confirmButton(dialog()!, t("badges.recoverConfirm")).disabled).toBe(false);
  });

  it("reloads the calendar when the server refuses the recovery", async () => {
    apiClientMock.recoverDailyBadge.mockRejectedValue(new Error("refused"));
    const { container, tile, dialog, t } = await mountPage("id");
    await press(tile(RECOVERABLE));
    await press(confirmButton(dialog()!, t("badges.recoverConfirm")));
    expect(dialog()).toBeNull();
    expect(container.textContent).toContain(t("badges.recoverError"));
    expect(apiClientMock.getDailyBadgesCalendar).toHaveBeenCalledTimes(2);
  });

  it("shows a plain lock while an older API sends no state", async () => {
    const legacy = { ...cardFor(TODAY, "TODAY"), state: undefined } as unknown as DailyBadgeCard;
    apiClientMock.getDailyBadgesCalendar.mockResolvedValue({ cards: [legacy] });
    const { tile, dialog } = await mountPage("id");
    expect(tile(TODAY).textContent).not.toContain("Hari Terlewat");
    expect(tile(TODAY).textContent).not.toMatch(/\d+ AC/);
    await press(tile(TODAY));
    expect(dialog()).toBeNull();
  });
});
