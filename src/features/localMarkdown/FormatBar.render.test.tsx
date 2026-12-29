// @vitest-environment jsdom
/** 本地 Markdown 工具栏：选中态回显（aria-pressed / is-active）。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FormatBar } from "./FormatBar";
import { EMPTY_INLINE_FORMAT_STATE, type InlineFormatState } from "./inlineFormatState";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

function render(state: InlineFormatState): void {
  act(() => { root.render(<FormatBar state={state} onFormat={() => {}} />); });
}

function button(label: string): HTMLButtonElement {
  const el = document.querySelector<HTMLButtonElement>('.mdstudio-format-bar button[aria-label="' + label + '"]');
  expect(el, label).not.toBeNull();
  return el!;
}

describe("本地 Markdown 工具栏选中态", () => {
  it("加粗/斜体/下划线/上下标/行内代码/高亮/文字颜色按状态回显", () => {
    render({ ...EMPTY_INLINE_FORMAT_STATE, bold: true, underline: true, superscript: true, hasTextColor: true, textColor: "#ff4d4f" });
    expect(button("加粗（Ctrl/⌘+B）").getAttribute("aria-pressed")).toBe("true");
    expect(button("加粗（Ctrl/⌘+B）").classList.contains("is-active")).toBe(true);
    expect(button("斜体（Ctrl/⌘+I）").getAttribute("aria-pressed")).toBe("false");
    expect(button("斜体（Ctrl/⌘+I）").classList.contains("is-active")).toBe(false);
    expect(button("下划线").getAttribute("aria-pressed")).toBe("true");
    expect(button("上标").getAttribute("aria-pressed")).toBe("true");
    expect(button("下标").getAttribute("aria-pressed")).toBe("false");
    expect(button("行内代码（Ctrl/⌘+E）").getAttribute("aria-pressed")).toBe("false");
    expect(button("文字颜色").classList.contains("is-active")).toBe(true);
    expect(button("高亮（Obsidian == 语法，可选六色）").classList.contains("is-active")).toBe(false);
    render({ ...EMPTY_INLINE_FORMAT_STATE, highlight: true, italic: true });
    expect(button("高亮（Obsidian == 语法，可选六色）").classList.contains("is-active")).toBe(true);
    expect(button("斜体（Ctrl/⌘+I）").getAttribute("aria-pressed")).toBe("true");
    expect(button("加粗（Ctrl/⌘+B）").getAttribute("aria-pressed")).toBe("false");
    expect(button("文字颜色").classList.contains("is-active")).toBe(false);
  });
});
