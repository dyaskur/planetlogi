// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { resources } from "@planetlogi/i18n";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DiagramRenderer } from "./DiagramRenderer";

async function makePlayerI18n(locale: "en" | "id") {
  const i18n = createInstance();
  await i18n.init({
    resources,
    lng: locale,
    fallbackLng: "en",
    ns: ["player"],
    defaultNS: "player",
    interpolation: { escapeValue: false },
  });
  return i18n;
}

function parseArcPath(d: string) {
  const numbers = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  expect(numbers).toHaveLength(9);
  const [startX, startY, rx, ry, rotation, largeArc, sweep, endX, endY] = numbers;
  return {
    startX: startX!,
    startY: startY!,
    rx: rx!,
    ry: ry!,
    rotation: rotation!,
    largeArc: largeArc!,
    sweep: sweep!,
    endX: endX!,
    endY: endY!,
  };
}

function segmentIntersectsBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - minX, maxX - x1, y1 - minY, maxY - y1];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 4; i += 1) {
    const pi = p[i]!;
    const qi = q[i]!;
    if (pi === 0) {
      if (qi < 0) return false;
    } else {
      const r = qi / pi;
      if (pi < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

describe("DiagramRenderer", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it.each([
    { first: 2 / 5, labels: ["6 u", "9 u"], answer: "150" },
    { first: 2 / 5, labels: ["2 u", "36"], answer: "60" },
    { first: 3 / 7, labels: ["3 u", "32"], answer: "56" },
  ])("draws the full unknown total for $labels", ({ first, labels, answer }) => {
    const root = createRoot(container);
    const bars = [
      { label: "A", value: labels[0], relativeWidth: first },
      { label: "B", value: labels[1], relativeWidth: 1 - first },
      { label: "Total", value: "?", whole: true },
    ];
    act(() => {
      root.render(<DiagramRenderer diagram={{ type: "bar_model", params: { bars } }} />);
    });
    const model = container.querySelector('[role="img"]')!;
    const widths = Array.from(model.querySelectorAll<HTMLElement>("[style]"), el => parseFloat(el.style.width));
    expect(widths).toHaveLength(3);
    expect(widths[2]).toBe(100);
    expect(widths[0]! + widths[1]!).toBeCloseTo(widths[2]!);
    expect(widths[0]! / widths[2]!).toBeCloseTo(first);
    expect(model.textContent).toContain("?");
    expect(model.textContent).not.toContain(answer);
    expect(model.getAttribute("aria-label")).not.toContain(answer);
    act(() => root.unmount());
  });

  it.each([
    { total: 185, given: 96, hidden: 89 },
    { total: 80, given: null, hidden: 40 },
  ])("fills a printed total of $total without announcing unknowns", ({ total, given, hidden }) => {
    const root = createRoot(container);
    const bars = [
      given === null ? { label: "2A", value: "?", remainingShare: true }
        : { label: "Alya", value: String(given), relativeWidth: given / total },
      { label: "B", value: "?", remainingShare: true },
      { label: "Total", value: String(total), whole: true },
    ];
    act(() => {
      root.render(<DiagramRenderer diagram={{ type: "bar_model", params: { bars } }} />);
    });
    const model = container.querySelector('[role="img"]')!;
    const widths = Array.from(model.querySelectorAll<HTMLElement>("[style]"), el => parseFloat(el.style.width));
    expect(widths).toHaveLength(3);
    expect(widths[0]! + widths[1]!).toBeCloseTo(widths[2]!);
    expect(widths[1]! * total / 100).toBeCloseTo(hidden);
    expect(model.getAttribute("aria-label")).not.toContain(String(hidden));
    expect(model.textContent).not.toContain(String(hidden));
    act(() => root.unmount());
  });

  it.each(["en", "id"] as const)("describes two equal wholes without ranking them in %s", async (locale) => {
    const i18n = await makePlayerI18n(locale);
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer diagram={{ type: "fraction_compare", params: { fractions: [[2, 5], [3, 8]] } }} />
        </I18nextProvider>
      );
    });
    const image = container.querySelector('[role="img"]')!;
    expect(image.querySelectorAll("rect")).toHaveLength(13);
    expect(image.getAttribute("aria-label")).toBe(locale === "en"
      ? "Fraction bar: 2 of 5 equal parts are shaded. Fraction bar: 3 of 8 equal parts are shaded"
      : "Batang pecahan: 2 dari 5 bagian sama besar diarsir. Batang pecahan: 3 dari 8 bagian sama besar diarsir");
    act(() => root.unmount());
  });

  it.each(["en", "id"] as const)("lets students count individual objects in %s", async (locale) => {
    const i18n = await makePlayerI18n(locale);
    const root = createRoot(container);
    for (const params of [{ objects: ["star", "star", "star"] }, { icon: "star", count: 3 }]) {
      act(() => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <DiagramRenderer diagram={{ type: "object_count", params }} />
          </I18nextProvider>
        );
      });
      const group = container.querySelector('[role="group"]')!;
      expect(group.getAttribute("aria-label")).toBe(locale === "en" ? "Objects to count" : "Benda untuk dihitung");
      const items = group.querySelectorAll('[role="img"]');
      expect(items).toHaveLength(3);
      items.forEach(item => expect(item.getAttribute("aria-label")).toBe(locale === "en" ? "Cosmic object" : "Benda kosmik"));
    }
    act(() => root.unmount());
  });

  function renderNumberLine(end?: string | number) {
    const root = createRoot(container);
    const params: Record<string, unknown> = { start: 7, jump: 8 };
    if (end !== undefined) {
      params.end = end;
    }
    act(() => {
      root.render(<DiagramRenderer diagram={{ type: "number_line", params }} />);
    });
    return { root, svg: container.querySelector("svg") };
  }

  async function renderClassifyAngle(label: string, locale: "en" | "id" = "en") {
    const i18n = await makePlayerI18n(locale);
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer
            diagram={{ type: "angle_figure", params: { kind: "classify", angles: [label] } }}
          />
        </I18nextProvider>
      );
    });
    return { root, svg: container.querySelector("svg") };
  }

  function expectClassifyLabelClear(svg: Element | null) {
    const width = 280;
    const height = 155;
    const labelEl = svg?.querySelector("text");
    expect(labelEl).not.toBeNull();
    expect(labelEl?.getAttribute("dominant-baseline")).toBe("middle");
    const text = labelEl?.textContent ?? "";
    const labelHalfWidth = Math.max(16, Math.ceil(text.length * 4.5));
    const labelHalfHeight = 8;
    const labelX = Number(labelEl?.getAttribute("x"));
    const labelY = Number(labelEl?.getAttribute("y"));
    const minX = labelX - labelHalfWidth;
    const maxX = labelX + labelHalfWidth;
    const minY = labelY - labelHalfHeight;
    const maxY = labelY + labelHalfHeight;
    expect(minX).toBeGreaterThanOrEqual(4);
    expect(maxX).toBeLessThanOrEqual(276);
    expect(minY).toBeGreaterThanOrEqual(8);
    expect(maxY).toBeLessThanOrEqual(146);
    expect(minX).toBeGreaterThan(0);
    expect(maxX).toBeLessThan(width);
    expect(minY).toBeGreaterThan(0);
    expect(maxY).toBeLessThan(height);
    for (const line of Array.from(svg?.querySelectorAll("line") ?? [])) {
      const intersects = segmentIntersectsBox(
        Number(line.getAttribute("x1")),
        Number(line.getAttribute("y1")),
        Number(line.getAttribute("x2")),
        Number(line.getAttribute("y2")),
        minX,
        minY,
        maxX,
        maxY
      );
      expect(intersects).toBe(false);
    }
    const square = svg?.querySelector("rect");
    if (square) {
      const rx = Number(square.getAttribute("x"));
      const ry = Number(square.getAttribute("y"));
      const rw = Number(square.getAttribute("width"));
      const rh = Number(square.getAttribute("height"));
      const overlaps = maxX > rx && minX < rx + rw && maxY > ry && minY < ry + rh;
      expect(overlaps).toBe(false);
    }
    return { text, labelX, labelY };
  }

  it("renders '?' and does not leak sum when end is '?'", () => {
    const { root, svg } = renderNumberLine("?");
    expect(svg?.getAttribute("aria-label")).toBe("Number line from 7 jumping 8 to ?");
    expect(svg?.textContent).toContain("?");
    expect(svg?.textContent).not.toContain("15");
    act(() => root.unmount());
  });

  it("renders '?' and does not compute start+jump when end is omitted", () => {
    const { root, svg } = renderNumberLine();
    expect(svg?.getAttribute("aria-label")).toBe("Number line from 7 jumping 8 to ?");
    expect(svg?.textContent).toContain("?");
    expect(svg?.textContent).not.toContain("15");
    act(() => root.unmount());
  });

  it("renders the resolved endpoint when explicitly provided for worked solutions", () => {
    const { root, svg } = renderNumberLine(15);
    expect(svg?.getAttribute("aria-label")).toBe("Number line from 7 jumping 8 to 15");
    expect(svg?.textContent).toContain("15");
    act(() => root.unmount());
  });

  it("draws bar models to scale from one shared starting line", () => {
    const root = createRoot(container);
    const bars = [
      { label: "🔴", units: 45, value: "45" },
      { label: "🔵", units: 30, value: "30" },
      { label: "🟡", units: 25, value: "?" },
      { label: "Total", units: 100, value: "100" },
    ];
    act(() => {
      root.render(<DiagramRenderer diagram={{ type: "bar_model", params: { bars } }} />);
    });
    const drawn = Array.from(container.querySelectorAll<HTMLElement>('[style*="width"]'));
    const widths = drawn.map((el) => parseFloat(el.style.width));
    expect(widths).toEqual([45, 30, 25, 100]);
    expect(widths[0]! + widths[1]! + widths[2]!).toBe(widths[3]!);
    for (const el of drawn) {
      // The label keeps its width and the bar is measured against the track.
      expect(el.parentElement?.className).toContain("flex-1");
      expect(el.parentElement?.previousElementSibling?.className).toContain("shrink-0");
    }
    act(() => root.unmount());
  });

  it("keeps narrow bar model ratios proportional and rectangle labels clear of the frame", () => {
    const root = createRoot(container);
    act(() => {
      root.render(
        <DiagramRenderer
          diagram={{
            type: "bar_model",
            params: { bars: [{ label: "A", units: 1, value: "?" }, { label: "B", units: 8, value: "?" }] },
          }}
        />
      );
    });
    const bar = container.querySelector<HTMLElement>('[style*="width"]');
    expect(bar?.className).toContain("min-w-6");
    expect(bar?.className).not.toContain("min-w-8");

    act(() => {
      root.render(<DiagramRenderer diagram={{ type: "rectangle_grid", params: { length: 15, width: 10, unit: "cm" } }} />);
    });
    const rect = container.querySelector("rect");
    const side = Array.from(container.querySelectorAll("text")).find((el) => el.textContent === "10 cm");
    const rectRight = Number(rect?.getAttribute("x")) + Number(rect?.getAttribute("width"));
    expect(side?.getAttribute("text-anchor")).toBe("start");
    expect(Number(side?.getAttribute("x"))).toBeGreaterThanOrEqual(rectRight + 8);
    act(() => root.unmount());
  });

  it("renders all new elementary SVG diagrams with accessible labels and no leaked unknowns", () => {
    const cases: Array<{ type: string; params: Record<string, unknown>; expectedText: string; forbidden?: string }> = [
      { type: "object_count", params: { icon: "star", count: 5 }, expectedText: "★" },
      { type: "object_count", params: { icon: "star", count: 6, groups: 2, perGroup: 3 }, expectedText: "★" },
      { type: "clock", params: { hour: 3, minute: 30 }, expectedText: "12" },
      { type: "shape_figure", params: { shape: "hexagon", label: "6 sides" }, expectedText: "6 sides" },
      { type: "pictograph", params: { rows: [{ label: "Blue", count: 3 }], scale: 2, unit: "★" }, expectedText: "★ = 2" },
      { type: "bar_chart", params: { bars: [{ label: "A", value: 20 }, { label: "B", value: 35 }], yLabel: "SP" }, expectedText: "35" },
      { type: "angle_figure", params: { kind: "straight_line", angles: ["65°", "?"] }, expectedText: "?", forbidden: "115" },
      { type: "circle_figure", params: { mode: "semicircle", diameterLabel: "14 cm" }, expectedText: "14 cm" },
      { type: "pie_chart", params: { slices: [{ label: "Math", pct: 40 }, { label: "Art", pct: 60 }] }, expectedText: "Math: 40%" },
    ];

    for (const tc of cases) {
      const root = createRoot(container);
      act(() => {
        root.render(<DiagramRenderer diagram={{ type: tc.type, params: tc.params }} />);
      });
      expect(container.querySelector('[role="img"]')).not.toBeNull();
      expect(container.textContent).toContain(tc.expectedText);
      if (tc.forbidden) {
        expect(container.textContent).not.toContain(tc.forbidden);
      }
      act(() => root.unmount());
    }
  });

  it("gives screen readers the visual data without stating the answer", () => {
    const root = createRoot(container);

    // Counting/grouping data is what a sighted student reads off the picture.
    act(() => {
      root.render(<DiagramRenderer diagram={{ type: "object_count", params: { icon: "star", count: 7 } }} />);
    });
    expect(container.querySelectorAll('[role="group"] [role="img"]')).toHaveLength(7);

    act(() => {
      root.render(
        <DiagramRenderer diagram={{ type: "object_count", params: { icon: "star", groups: 3, perGroup: 4 } }} />
      );
    });
    const groupsLabel = container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
    expect(groupsLabel).toContain("3 equal groups");
    expect(groupsLabel).toContain("4 objects in each group");
    expect(groupsLabel).not.toContain("12");

    // Hand positions, not the time: telling it stays the student's job.
    act(() => {
      root.render(<DiagramRenderer diagram={{ type: "clock", params: { hour: 4, minute: 30 } }} />);
    });
    const clockLabel = container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
    expect(clockLabel).toContain("short hand is about halfway between 4 and 5");
    expect(clockLabel).toContain("long hand points at 6");
    expect(clockLabel).not.toContain("4:30");

    act(() => {
      root.render(
        <DiagramRenderer
          diagram={{
            type: "bar_model",
            params: {
              bars: [
                { label: "Rina", units: 4, value: "29" },
                { label: "Budi", units: 6, value: "?" },
              ],
            },
          }}
        />
      );
    });
    const modelLabel = container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
    expect(modelLabel).toContain("Rina: 29, 4 units long");
    expect(modelLabel).toContain("Budi: ?");
    expect(modelLabel).not.toContain("6 units");

    act(() => {
      root.render(<DiagramRenderer diagram={{ type: "shape_figure", params: { shape: "hexagon" } }} />);
    });
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")?.toLowerCase()).not.toContain("hexagon");
    const polyPoints = container.querySelector("polygon")?.getAttribute("points") ?? "";
    expect(polyPoints).toBe("164,75 137,121.8 83,121.8 56,75 83,28.2 137,28.2");

    act(() => {
      root.render(<DiagramRenderer diagram={{ type: "fraction_bar", params: { numerator: 3, denominator: 5 } }} />);
    });
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toContain("3 of 5 equal parts are shaded");

    act(() => {
      root.render(
        <DiagramRenderer
          diagram={{ type: "pictograph", params: { rows: [{ label: "Blue", count: 3 }, { label: "Red", count: 5 }], scale: 2, unit: "★" } }}
        />
      );
    });
    const picLabel = container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
    expect(picLabel).toContain("Blue: 3 ★");
    expect(picLabel).toContain("Red: 5 ★");
    expect(picLabel).toContain("2");

    act(() => {
      root.render(
        <DiagramRenderer
          diagram={{
            type: "pictograph",
            params: {
              rows: [
                { label: "Monday", count: 4 },
                { label: "Tuesday", count: 0, missing: true },
              ],
              scale: 2,
              unit: "🐚",
            },
          }}
        />
      );
    });
    const missingPicLabel = container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
    expect(missingPicLabel).toContain("Monday: 4 🐚");
    expect(missingPicLabel).toContain("Tuesday: ?");
    expect(missingPicLabel).not.toContain("Tuesday: 0");
    expect(container.textContent).toContain("?");

    act(() => {
      root.render(
        <DiagramRenderer
          diagram={{ type: "bar_chart", params: { bars: [{ label: "A", value: 20 }, { label: "B", value: 35 }], yLabel: "SP" } }}
        />
      );
    });
    const barLabel = container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
    expect(barLabel).toContain("A: 20");
    expect(barLabel).toContain("B: 35");
    expect(barLabel).not.toContain("55");

    act(() => root.unmount());
  });

  it.each([
    { orientation: "horizontal", locale: "id", dimension: "width", axisLabel: "horizontal, skala sumbu 5" },
    { orientation: "vertical", locale: "en", dimension: "height", axisLabel: "vertical bar chart, axis in steps of 5" },
  ] as const)("draws a $orientation scaled axis with accessible data", async ({ orientation, locale, dimension, axisLabel }) => {
    const i18n = await makePlayerI18n(locale);
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer
            diagram={{
              type: "bar_chart",
              params: { orientation, tickStep: 5, bars: [{ label: "A", value: 15 }, { label: "B", value: 10 }, { label: "C", value: 7 }] },
            }}
          />
        </I18nextProvider>
      );
    });
    const svg = container.querySelector("svg");
    expect(Array.from(svg?.querySelectorAll("text") ?? [], (node) => node.textContent))
      .toEqual(["0", "5", "10", "15", "A", "B", "C"]);
    const bars = Array.from(svg?.querySelectorAll("rect") ?? [], (bar) => Number(bar.getAttribute(dimension)));
    expect(bars[1]! / bars[0]!).toBeCloseTo(2 / 3);
    const label = svg?.getAttribute("aria-label")?.toLowerCase();
    expect(label).toContain(axisLabel);
    expect(label).toContain("a, b, c");
    expect(label).not.toContain("a: 15");
    expect(label).not.toContain("b: 10");
    expect(label).not.toContain("c: 7");
    expect(label).not.toContain("32");
    act(() => root.unmount());
  });

  it("does not reveal scaled bar values or their difference in the aria-label", async () => {
    const i18n = await makePlayerI18n("en");
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer
            diagram={{
              type: "bar_chart",
              params: {
                orientation: "horizontal",
                tickStep: 2,
                tickCount: 6,
                bars: [{ label: "A", value: 12 }, { label: "B", value: 8 }],
              },
            }}
          />
        </I18nextProvider>
      );
    });
    const svg = container.querySelector("svg");
    expect(Array.from(svg?.querySelectorAll("text") ?? [], (node) => node.textContent))
      .toEqual(["0", "2", "4", "6", "8", "10", "12", "A", "B"]);
    const label = svg?.getAttribute("aria-label") ?? "";
    expect(label).toContain("steps of 2");
    expect(label).toContain("A, B");
    expect(label).not.toContain("12");
    expect(label).not.toContain("8");
    expect(label).not.toContain("4");
    act(() => root.unmount());
  });

  it.each(["horizontal", "vertical"] as const)("draws and names an empty category in a %s chart", async (orientation) => {
    const i18n = await makePlayerI18n("id");
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer
            diagram={{
              type: "bar_chart",
              params: { orientation, tickStep: 5, bars: [{ label: "A", value: 15 }, { label: "B", value: 10 }, { label: "C", value: 0 }] },
            }}
          />
        </I18nextProvider>
      );
    });
    const zero = container.querySelectorAll('[data-testid="zero-bar"]');
    expect(zero).toHaveLength(1);
    expect(zero[0]?.textContent).toBe("0");
    expect(zero[0]?.querySelector("line")).not.toBeNull();
    expect(container.querySelector("svg")?.getAttribute("aria-label")).toContain("A, B, C (0)");
    act(() => root.unmount());
  });

  it("draws and describes both parts of a pie chart with a table", async () => {
    const i18n = await makePlayerI18n("id");
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer
            diagram={{
              type: "pie_with_table",
              params: {
                pieTitle: "Sekolah X",
                slices: [{ label: "A", pct: 25 }, { label: "B", pct: 75 }],
                tableTitle: "Sekolah Y",
                columns: ["Kategori", "Siswa"],
                rows: [["A", "12"], ["B", "9"]],
              },
            }}
          />
        </I18nextProvider>
      );
    });
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Diagram lingkaran persentase: A 25%, B 75%");
    expect(container.querySelector("figcaption")?.textContent).toBe("Sekolah X");
    const table = container.querySelector('[data-testid="diagram-data-table"]');
    expect(table?.getAttribute("aria-label")).toBe("Tabel data Sekolah Y dengan kolom Kategori, Siswa");
    expect(Array.from(table?.querySelectorAll("tbody tr") ?? [], (row) => row.textContent)).toEqual(["A12", "B9"]);
    act(() => root.unmount());
  });

  it("positions angle classify ray accurately and localizes Indonesian labels", async () => {
    const i18n = await makePlayerI18n("id");
    const root = createRoot(container);

    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer diagram={{ type: "angle_figure", params: { kind: "classify", angles: ["120°"] } }} />
        </I18nextProvider>
      );
    });
    const lines = container.querySelectorAll("line");
    const x2 = Number(lines[1]?.getAttribute("x2"));
    expect(x2).toBeLessThan(140);
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toContain("Diagram sudut");

    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer diagram={{ type: "clock", params: { hour: 3, minute: 0 } }} />
        </I18nextProvider>
      );
    });
    const idClockLabel = container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
    expect(idClockLabel).toContain("jarum pendek tepat menunjuk angka 3");
    expect(idClockLabel).toContain("jarum panjang menunjuk angka 12");
    act(() => root.unmount());
  });

  it("renders composite_rect l_shape and t_step polygons without leaking hidden edges or area", async () => {
    const i18n = await makePlayerI18n("id");
    const root = createRoot(container);

    act(() => {
      root.render(
        <DiagramRenderer
          diagram={{
            type: "composite_rect",
            params: { shape: "l_shape", leftH: 10, topW: 4, stepW: 7, rightH: 5, unit: "m" },
          }}
        />
      );
    });
    const lSvg = container.querySelector("svg");
    expect(lSvg?.querySelector("polygon")).not.toBeNull();
    expect(lSvg?.textContent).toContain("10 m");
    expect(lSvg?.textContent).toContain("4 m");
    expect(lSvg?.textContent).toContain("7 m");
    expect(lSvg?.textContent).toContain("5 m");
    expect(lSvg?.textContent).not.toContain("11 m");
    expect(lSvg?.textContent).not.toContain("75");
    expect(lSvg?.getAttribute("aria-label")).not.toContain("75");

    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer
            diagram={{
              type: "composite_rect",
              params: { shape: "t_step", leftStep: 5, topW: 4, rightStep: 5, topH: 4, baseH: 8, unit: "m" },
            }}
          />
        </I18nextProvider>
      );
    });
    const tSvg = container.querySelector("svg");
    expect(tSvg?.querySelector("polygon")).not.toBeNull();
    expect(tSvg?.textContent).toContain("5 m");
    expect(tSvg?.textContent).toContain("4 m");
    expect(tSvg?.textContent).toContain("8 m");
    expect(tSvg?.textContent).not.toContain("14 m");
    expect(tSvg?.textContent).not.toContain("128");
    expect(tSvg?.getAttribute("aria-label")).toContain("Bangun gabungan");
    expect(tSvg?.getAttribute("aria-label")).not.toContain("128");

    act(() => root.unmount());
  });

  it("renders Grade 6 composite, net, quadrilateral, and coordinate diagrams without answer leaks", async () => {
    const i18n = await makePlayerI18n("id");
    const root = createRoot(container);

    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer diagram={{ type: "composite_circle", params: { variant: "rugby_ball", sideLabel: "14 cm" } }} />
        </I18nextProvider>
      );
    });
    expect(container.textContent).toContain("14 cm");
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toContain("Bangun gabungan lingkaran");

    act(() => {
      root.render(
        <DiagramRenderer diagram={{ type: "cube_net", params: { layout: "cross_141", labels: ["A", "B", "C", "D", "E", "F"] } }} />
      );
    });
    expect(container.querySelectorAll("rect")).toHaveLength(6);
    expect(container.textContent).toContain("F");

    act(() => {
      root.render(
        <DiagramRenderer diagram={{ type: "quad_angle_figure", params: { shape: "trapezium", angles: ["", "", "65°", "?"] } }} />
      );
    });
    expect(container.textContent).toContain("65°");
    expect(container.textContent).toContain("?");
    expect(container.textContent).not.toContain("115");

    act(() => {
      root.render(
        <DiagramRenderer diagram={{ type: "coord_grid", params: { maxX: 6, maxY: 6, points: [{ label: "P", x: 4, y: 2 }] } }} />
      );
    });
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toContain("P");
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).not.toContain("4");
    expect(container.textContent).toContain("P");
    expect(container.textContent).not.toContain("(4, 2)");
    act(() => root.unmount());
  });


  it("renders pie_chart valueLabel entries in degrees and fractions without appending %", async () => {
    const i18n = await makePlayerI18n("en");
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer
            diagram={{
              type: "pie_chart",
              params: {
                slices: [
                  { label: "Bus", pct: 25, valueLabel: "90°" },
                  { label: "Walk", pct: 25, valueLabel: "1/4" },
                  { label: "Bike", pct: 50, valueLabel: "?" },
                ],
              },
            }}
          />
        </I18nextProvider>
      );
    });
    expect(container.textContent).toContain("Bus: 90°");
    expect(container.textContent).toContain("Walk: 1/4");
    expect(container.textContent).toContain("Bike: ?");
    expect(container.textContent).not.toContain("%");
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toContain("Bus 90°");
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).not.toContain("%");
    act(() => root.unmount());
  });

  it("renders a non-empty localized aria-label for every diagram type in en and id", async () => {
    const cases: Array<{ type: string; params: Record<string, unknown> }> = [
      { type: "number_line", params: { start: 7, jump: 8, end: "?" } },
      { type: "bar_model", params: { bars: [{ label: "A", units: 3, value: "?" }] } },
      { type: "fraction_bar", params: { numerator: 3, denominator: 5 } },
      { type: "rectangle_grid", params: { length: 6, width: 4, unit: "cm" } },
      { type: "object_count", params: { icon: "star", count: 5 } },
      { type: "object_count", params: { icon: "star", groups: 2, perGroup: 3 } },
      { type: "clock", params: { hour: 7, minute: 30 } },
      { type: "shape_figure", params: { shape: "hexagon", label: "6 sides" } },
      { type: "pictograph", params: { rows: [{ label: "Blue", count: 3 }], scale: 2, unit: "★" } },
      { type: "bar_chart", params: { bars: [{ label: "A", value: 20 }], yLabel: "SP" } },
      { type: "angle_figure", params: { kind: "straight_line", angles: ["65°", "?"] } },
      { type: "circle_figure", params: { mode: "semicircle", diameterLabel: "14 cm" } },
      { type: "pie_chart", params: { slices: [{ label: "Math", pct: 40 }, { label: "Art", pct: 60 }] } },
      { type: "composite_rect", params: { shape: "l_shape", leftH: 10, topW: 4, stepW: 7, rightH: 5, unit: "m" } },
      { type: "composite_circle", params: { variant: "rugby_ball", sideLabel: "14 cm" } },
      { type: "cube_net", params: { layout: "cross_141", labels: ["A", "B", "C", "D", "E", "F"] } },
      { type: "quad_angle_figure", params: { shape: "trapezium", angles: ["", "", "65°", "?"] } },
      { type: "coord_grid", params: { maxX: 6, maxY: 6, points: [{ label: "P", x: 4, y: 2 }] } },
    ];

    for (const locale of ["en", "id"] as const) {
      const i18n = await makePlayerI18n(locale);
      for (const tc of cases) {
        const root = createRoot(container);
        act(() => {
          root.render(
            <I18nextProvider i18n={i18n}>
              <DiagramRenderer diagram={{ type: tc.type, params: tc.params }} />
            </I18nextProvider>
          );
        });
        const label = container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
        expect(label.trim().length, `${locale} ${tc.type}`).toBeGreaterThan(3);
        expect(label, `${locale} ${tc.type}`).not.toContain("diagram.");
        expect(label, `${locale} ${tc.type}`).not.toContain("{{");
        act(() => root.unmount());
      }
    }
  });

  it("renders equilateral_triangle with equal side lengths without altering triangle", async () => {
    const i18n = await makePlayerI18n("en");
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer diagram={{ type: "shape_figure", params: { shape: "equilateral_triangle" } }} />
        </I18nextProvider>
      );
    });
    const eqPoints = (container.querySelector("polygon")?.getAttribute("points") ?? "")
      .trim()
      .split(/\s+/)
      .map((pair) => pair.split(",").map(Number) as [number, number]);
    expect(eqPoints).toHaveLength(3);
    const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const s1 = dist(eqPoints[0]!, eqPoints[1]!);
    const s2 = dist(eqPoints[1]!, eqPoints[2]!);
    const s3 = dist(eqPoints[2]!, eqPoints[0]!);
    expect(Math.abs(s1 - s2)).toBeLessThan(0.1);
    expect(Math.abs(s2 - s3)).toBeLessThan(0.1);
    expect(Math.abs(s3 - s1)).toBeLessThan(0.1);

    // Ensure existing `triangle` shape remains untouched.
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer diagram={{ type: "shape_figure", params: { shape: "triangle" } }} />
        </I18nextProvider>
      );
    });
    expect(container.querySelector("polygon")?.getAttribute("points")).toBe("110,18 40,126 180,126");
    act(() => root.unmount());
  });

  it.each([35, 74, 90, 105, 117, 159])(
    "draws a classify angle of %i° to scale inside the view box",
    async (degrees) => {
      const i18n = await makePlayerI18n("en");
      const root = createRoot(container);
      act(() => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <DiagramRenderer
              diagram={{ type: "angle_figure", params: { kind: "classify", angles: [`${degrees}°`] } }}
            />
          </I18nextProvider>
        );
      });
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      const lines = Array.from(svg?.querySelectorAll("line") ?? []);
      expect(lines).toHaveLength(2);
      const base = lines[0]!;
      const ray = lines[1]!;
      const vx = Number(base.getAttribute("x1"));
      const vy = Number(base.getAttribute("y1"));
      expect(Number(base.getAttribute("x2"))).toBeCloseTo(vx + 100, 5);
      expect(Number(base.getAttribute("y2"))).toBeCloseTo(vy, 5);
      const dx = Number(ray.getAttribute("x2")) - vx;
      const dy = vy - Number(ray.getAttribute("y2"));
      const drawnDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      expect(Math.abs(drawnDeg - degrees)).toBeLessThanOrEqual(1);

      const rects = Array.from(svg?.querySelectorAll("rect") ?? []);
      const arcs = Array.from(svg?.querySelectorAll("path") ?? []);
      if (degrees === 90) {
        expect(rects).toHaveLength(1);
        expect(arcs).toHaveLength(0);
      } else {
        expect(rects).toHaveLength(0);
        expect(arcs).toHaveLength(1);
      }

      const [, , width, height] = (svg?.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);
      expect(width).toBe(280);
      expect(height).toBe(155);
      const inside = (x: number, y: number) =>
        x >= 0 && x <= width! && y >= 0 && y <= height!;
      for (const line of lines) {
        expect(inside(Number(line.getAttribute("x1")), Number(line.getAttribute("y1")))).toBe(true);
        expect(inside(Number(line.getAttribute("x2")), Number(line.getAttribute("y2")))).toBe(true);
      }
      for (const rect of rects) {
        const x = Number(rect.getAttribute("x"));
        const y = Number(rect.getAttribute("y"));
        const w = Number(rect.getAttribute("width"));
        const h = Number(rect.getAttribute("height"));
        expect(inside(x, y)).toBe(true);
        expect(inside(x + w, y + h)).toBe(true);
      }
      const texts = Array.from(svg?.querySelectorAll("text") ?? []);
      expect(texts).toHaveLength(1);
      for (const text of texts) {
        const x = Number(text.getAttribute("x"));
        const y = Number(text.getAttribute("y"));
        expect(inside(x, y)).toBe(true);
        expect(x - 20).toBeGreaterThanOrEqual(0);
        expect(x + 20).toBeLessThanOrEqual(width!);
        expect(y - 14).toBeGreaterThanOrEqual(0);
      }
      for (const arc of arcs) {
        const numbers = (arc.getAttribute("d") ?? "").match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
        expect(numbers.length).toBeGreaterThan(0);
        for (const n of numbers) {
          expect(n).toBeGreaterThanOrEqual(0);
          expect(n).toBeLessThanOrEqual(width!);
        }
      }
      for (const circle of Array.from(svg?.querySelectorAll("circle") ?? [])) {
        const cx = Number(circle.getAttribute("cx"));
        const cy = Number(circle.getAttribute("cy"));
        const r = Number(circle.getAttribute("r"));
        expect(inside(cx - r, cy - r)).toBe(true);
        expect(inside(cx + r, cy + r)).toBe(true);
      }
      act(() => root.unmount());
    }
  );

  it("falls back to a not-to-scale schematic when the classify angle is unreadable", async () => {
    const i18n = await makePlayerI18n("en");
    const root = createRoot(container);
    act(() => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <DiagramRenderer diagram={{ type: "angle_figure", params: { kind: "classify", angles: ["?"] } }} />
        </I18nextProvider>
      );
    });
    const svg = container.querySelector("svg");
    expect(svg?.textContent).toContain("Not drawn to scale");
    expect(svg?.textContent).toContain("?");
    expect(svg?.querySelectorAll("rect")).toHaveLength(0);
    expect(svg?.querySelectorAll("path")).toHaveLength(1);
    const label = svg?.getAttribute("aria-label")?.toLowerCase() ?? "";
    expect(label).not.toMatch(/acute|right|obtuse|lancip|siku-siku|tumpul/);
    act(() => root.unmount());
  });

  it.each(["straight_line", "right_angle", "triangle", "point_360"] as const)(
    "marks the %s schematic as not drawn to scale in en and id",
    async (kind) => {
      const cases = [
        { locale: "en" as const, note: "Not drawn to scale" },
        { locale: "id" as const, note: "Gambar tidak sesuai skala" },
      ];
      for (const { locale, note } of cases) {
        const i18n = await makePlayerI18n(locale);
        const root = createRoot(container);
        act(() => {
          root.render(
            <I18nextProvider i18n={i18n}>
              <DiagramRenderer diagram={{ type: "angle_figure", params: { kind, angles: ["65°", "?"] } }} />
            </I18nextProvider>
          );
        });
        expect(container.querySelector("svg")?.textContent).toContain(note);
        act(() => root.unmount());
      }
    }
  );

  it("labels angle diagrams accessibly in en and id without leaking kind names or answer types", async () => {
    const kinds = ["classify", "straight_line", "right_angle", "triangle", "point_360"] as const;
    for (const kind of kinds) {
      const angleCases: Array<Array<string>> =
        kind === "classify" ? [["35°"], ["90°"], ["117°"], ["159°"]] : [["65°", "?"]];
      let enLabel = "";
      let idLabel = "";
      for (const angles of angleCases) {
        for (const locale of ["en", "id"] as const) {
          const i18n = await makePlayerI18n(locale);
          const root = createRoot(container);
          act(() => {
            root.render(
              <I18nextProvider i18n={i18n}>
                <DiagramRenderer diagram={{ type: "angle_figure", params: { kind, angles } }} />
              </I18nextProvider>
            );
          });
          const label = container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
          expect(label.trim().length).toBeGreaterThan(3);
          expect(label).not.toMatch(/classify|straight_line|right_angle|point_360|triangle/i);
          expect(label).not.toMatch(/acute|obtuse|right angle|lancip|siku-siku|tumpul/i);
          expect(label).not.toContain("diagram.");
          if (locale === "en") {
            enLabel = label;
          } else {
            idLabel = label;
          }
          act(() => root.unmount());
        }
      }
      expect(enLabel).toContain("Angle diagram");
      expect(idLabel).toContain("Diagram sudut");
      expect(enLabel).not.toBe(idLabel);
    }
  });

  it.each([
    "0.0001°",
    "0.5°",
    "1°",
    "15°",
    "15.5°",
    "29.5°",
    "35.125°",
    "45.1234°",
    "89.9995°",
    "90.0005°",
    "179°",
    "179.5°",
    "179.9999°",
  ])(
    "draws the boundary valid classify angle %s to scale without a not-to-scale note",
    async (label) => {
      const { root, svg } = await renderClassifyAngle(label);
      expect(svg?.textContent).not.toContain("Not drawn to scale");
      const lines = Array.from(svg?.querySelectorAll("line") ?? []);
      expect(lines).toHaveLength(2);
      const base = lines[0]!;
      const ray = lines[1]!;
      const vx = Number(base.getAttribute("x1"));
      const vy = Number(base.getAttribute("y1"));
      const dx = Number(ray.getAttribute("x2")) - vx;
      const dy = vy - Number(ray.getAttribute("y2"));
      const drawnDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      expect(drawnDeg).toBeCloseTo(Number.parseFloat(label), 5);
      act(() => root.unmount());
    }
  );

  it.each(["0°", "180°", "-5°", "?"])(
    "falls back with a not-to-scale note for invalid classify angle %s",
    async (label) => {
      const { root, svg } = await renderClassifyAngle(label);
      expect(svg?.textContent).toContain("Not drawn to scale");
      expect(svg?.textContent).toContain("?");
      act(() => root.unmount());
    }
  );

  it("falls back safely for an overlong decimal label", async () => {
    const label = "0.0000000000000000000001°";
    const { root, svg } = await renderClassifyAngle(label);
    expect(svg?.textContent).toContain("Not drawn to scale");
    expect(svg?.textContent).not.toContain(label);
    const { text } = expectClassifyLabelClear(svg);
    expect(text).toBe("?");
    act(() => root.unmount());
  });

  it("normalizes whitespace between the angle number and degree symbol", async () => {
    const cases = [
      { label: `1${" ".repeat(300)}°`, expected: "1°" },
      { label: "90 °", expected: "90°" },
    ];
    for (const { label, expected } of cases) {
      const { root, svg } = await renderClassifyAngle(label);
      expect(svg?.getAttribute("viewBox")).toBe("0 0 280 155");
      const { text } = expectClassifyLabelClear(svg);
      expect(text).toBe(expected);
      act(() => root.unmount());
    }
  });

  it("draws a square only for exact 90° and an arc for near-90° angles", async () => {
    const cases = [
      { label: "89.9995°", square: false },
      { label: "90°", square: true },
      { label: "90.0005°", square: false },
    ];
    for (const { label, square } of cases) {
      const { root, svg } = await renderClassifyAngle(label);
      expect(svg?.querySelectorAll("rect")).toHaveLength(square ? 1 : 0);
      expect(svg?.querySelectorAll("path")).toHaveLength(square ? 0 : 1);
      act(() => root.unmount());
    }
  });

  it.each([
    "0.5°",
    "1°",
    "15°",
    "25°",
    "30°",
    "35°",
    "74°",
    "89.9995°",
    "90.0005°",
    "105°",
    "117°",
    "159°",
    "179°",
    "179.5°",
  ])("draws the arc path from the base ray to the labelled ray for %s", async (label) => {
    const { root, svg } = await renderClassifyAngle(label);
    const arcs = Array.from(svg?.querySelectorAll("path") ?? []);
    expect(arcs).toHaveLength(1);
    const arc = parseArcPath(arcs[0]!.getAttribute("d") ?? "");
    const vx = 140;
    const vy = 120;
    const theta = (Number.parseFloat(label) * Math.PI) / 180;
    expect(arc.startX).toBeCloseTo(vx + 28, 5);
    expect(arc.startY).toBeCloseTo(vy, 5);
    expect(arc.rx).toBe(28);
    expect(arc.ry).toBe(28);
    expect(arc.rotation).toBe(0);
    expect(arc.largeArc).toBe(0);
    expect(arc.sweep).toBe(0);
    expect(Math.abs(arc.endX - (vx + 28 * Math.cos(theta)))).toBeLessThanOrEqual(0.1);
    expect(Math.abs(arc.endY - (vy - 28 * Math.sin(theta)))).toBeLessThanOrEqual(0.1);
    act(() => root.unmount());
  });

  it.each([
    "0.0001°",
    "0.5°",
    "1°",
    "15°",
    "15.5°",
    "29.5°",
    "35°",
    "35.125°",
    "45.1234°",
    "74°",
    "89.9995°",
    "90°",
    "90.0005°",
    "105°",
    "117°",
    "159°",
    "179°",
    "179.9999°",
  ])("keeps the classify label inside the view box and clear of rays at %s", async (label) => {
    const { root, svg } = await renderClassifyAngle(label);
    expectClassifyLabelClear(svg);
    act(() => root.unmount());
  });

  it("renders data_table with accessible headers, bilingual aria-label, and responsive overflow wrapper", async () => {
    for (const locale of ["en", "id"] as const) {
      const i18n = await makePlayerI18n(locale);
      const root = createRoot(container);
      const title = locale === "en" ? "Meteor Sightings" : "Pengamatan Meteor";
      const columns = locale === "en" ? ["Day", "Clear", "Cloudy"] : ["Hari", "Cerah", "Berawan"];
      const rows = [
        [locale === "en" ? "Mon" : "Sen", 8, 4],
        [locale === "en" ? "Tue" : "Sel", 12, 6],
      ];
      act(() => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <DiagramRenderer
              diagram={{
                type: "data_table",
                params: { title, columns, rows },
              }}
            />
          </I18nextProvider>
        );
      });
      const table = container.querySelector('[data-testid="diagram-data-table"]');
      expect(table).not.toBeNull();
      expect(table?.parentElement?.className).toContain("overflow-x-auto");
      const aria = table?.getAttribute("aria-label") ?? "";
      expect(aria).toContain(title);
      expect(aria).toContain(columns[0]!);
      expect(table?.querySelectorAll("thead th")).toHaveLength(3);
      expect(table?.querySelectorAll("tbody tr")).toHaveLength(2);
      expect(table?.querySelectorAll('tbody th[scope="row"]')).toHaveLength(2);
      act(() => root.unmount());
    }
  });

  it("renders line_graph with axis scale, legend, plotted values in aria-label, and hidden visual point text by default", async () => {
    const points = [
      { label: "P1", value: 8 },
      { label: "P2", value: 12 },
      { label: "P3", value: 10 },
      { label: "P4", value: 16 },
    ];
    for (const locale of ["en", "id"] as const) {
      const i18n = await makePlayerI18n(locale);
      const root = createRoot(container);
      const title = locale === "en" ? "Solar Output" : "Output Surya";
      const legend = locale === "en" ? "Rover Battery" : "Baterai Rover";
      act(() => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <DiagramRenderer
              diagram={{
                type: "line_graph",
                params: {
                  title,
                  xLabel: locale === "en" ? "Point" : "Titik",
                  yLabel: "kWh",
                  points,
                  tickStep: 2,
                  tickCount: 9,
                  legend,
                },
              }}
            />
          </I18nextProvider>
        );
      });
      const svg = container.querySelector('[data-testid="diagram-line-graph"]');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute("role")).toBe("img");
      expect(svg?.getAttribute("viewBox")).toBe("0 0 360 214");
      const aria = svg?.getAttribute("aria-label") ?? "";
      expect(aria).toContain(title);
      expect(aria).toContain("P1: 8, P2: 12, P3: 10, P4: 16");
      expect(aria).toContain("2");
      const polyline = svg?.querySelector("polyline");
      expect(polyline).not.toBeNull();
      const circles = Array.from(svg?.querySelectorAll("circle") ?? []);
      expect(circles).toHaveLength(4);
      // Higher value has smaller SVG y coordinate (P4=16 is highest, P1=8 is lowest).
      const ys = circles.map((c) => Number(c.getAttribute("cy")));
      expect(ys[3]!).toBeLessThan(ys[1]!);
      expect(ys[1]!).toBeLessThan(ys[2]!);
      expect(ys[2]!).toBeLessThan(ys[0]!);
      // Legend renders in both locales.
      expect(container.textContent).toContain(legend);
      // No point-value labels printed directly on circles when showValues is false/omitted:
      // only 10 tick labels (0..18 step 2) + 4 x-axis labels + 2 axis titles = 16 text elements.
      expect(svg?.querySelectorAll("text")).toHaveLength(16);
      act(() => root.unmount());
    }
  });
});
