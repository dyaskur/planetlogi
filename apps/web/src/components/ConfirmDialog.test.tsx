// @vitest-environment jsdom

import { useState } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open dialog
      </button>
      <ConfirmDialog
        open={open}
        title="Leave crew Comet Crew?"
        description="You will start a new crew of your own."
        cancelLabel="Keep crew"
        confirmLabel="Leave crew"
        onCancel={() => {
          onCancel();
          setOpen(false);
        }}
        onConfirm={() => {
          onConfirm();
          setOpen(false);
        }}
      >
        <button type="button" className="min-h-11">
          Question 3
        </button>
      </ConfirmDialog>
    </div>
  );
}

describe("ConfirmDialog", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function openDialog() {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    act(() => {
      root.render(<Harness onConfirm={onConfirm} onCancel={onCancel} />);
    });
    const trigger = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Open dialog"
    )!;
    trigger.focus();
    act(() => trigger.click());
    return { onConfirm, onCancel, trigger };
  }

  it("renders an accessible modal with focus on the safe choice and 44px buttons", () => {
    openDialog();
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const titleId = dialog.getAttribute("aria-labelledby")!;
    expect(container.querySelector(`#${titleId}`)?.textContent).toBe("Leave crew Comet Crew?");
    const descriptionId = dialog.getAttribute("aria-describedby")!;
    expect(container.querySelector(`#${descriptionId}`)?.textContent).toBe(
      "You will start a new crew of your own."
    );

    const cancel = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Keep crew"
    )!;
    const confirm = Array.from(dialog.querySelectorAll("button")).find(
      (button) => button.textContent === "Leave crew"
    )!;
    expect(document.activeElement).toBe(cancel);
    expect(cancel.className).toContain("min-h-11");
    expect(confirm.className).toContain("min-h-11");
  });

  it("traps Tab focus inside the dialog", () => {
    openDialog();
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    const buttons = Array.from(dialog.querySelectorAll("button"));
    const first = buttons[0]!;
    const last = buttons[buttons.length - 1]!;

    last.focus();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    });
    expect(document.activeElement).toBe(first);

    first.focus();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true })
      );
    });
    expect(document.activeElement).toBe(last);
  });

  it("closes on Escape without confirming and returns focus to the trigger", () => {
    const { onCancel, onConfirm, trigger } = openDialog();
    expect(document.activeElement).not.toBe(trigger);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("calls onConfirm and returns focus to the trigger after confirming", () => {
    const { onCancel, onConfirm, trigger } = openDialog();
    const confirm = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
    ).find((button) => button.textContent === "Leave crew")!;
    act(() => confirm.click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
