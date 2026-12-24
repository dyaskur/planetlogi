// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DiagramRenderer } from "./DiagramRenderer";

describe("DiagramRenderer number_line", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  function render(end?: string | number) {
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
    const { root, svg } = render("?");
    expect(svg?.getAttribute("aria-label")).toBe("Number line from 7 jumping 8 to ?");
    expect(svg?.textContent).toContain("?");
    expect(svg?.textContent).not.toContain("15");
    act(() => root.unmount());
  });

  it("renders '?' and does not compute start+jump when end is omitted", () => {
    const { root, svg } = render();
    expect(svg?.getAttribute("aria-label")).toBe("Number line from 7 jumping 8 to ?");
    expect(svg?.textContent).toContain("?");
    expect(svg?.textContent).not.toContain("15");
    act(() => root.unmount());
  });

  it("renders the resolved endpoint when explicitly provided for worked solutions", () => {
    const { root, svg } = render(15);
    expect(svg?.getAttribute("aria-label")).toBe("Number line from 7 jumping 8 to 15");
    expect(svg?.textContent).toContain("15");
    act(() => root.unmount());
  });
});
