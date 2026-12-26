// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DiagramRenderer } from "./DiagramRenderer";

describe("DiagramRenderer", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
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
});
