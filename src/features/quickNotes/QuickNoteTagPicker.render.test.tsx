// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickNoteTagPicker } from "./QuickNoteTagPicker";
import type { QuickNoteTagSummary } from "../../core/quickNoteTags";

/**
 * 标签选择器（261224 多选改版）：多维表式 listbox —— 已选项不再 disabled，
 * 点击 = toggle（可选也可取消关联），面板保持打开；创建标签后也进入已选态。
 */
const options: QuickNoteTagSummary[] = [
  { id: "t_0000000000000001", name: "灵感", createdAt: "T", updatedAt: "T", count: 3 },
  { id: "t_0000000000000002", name: "项目", createdAt: "T", updatedAt: "T", count: 1 },
];

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let anchor: HTMLButtonElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement("div");
  document.body.append(host);
  anchor = document.createElement("button");
  document.body.append(anchor);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); anchor.remove(); vi.unstubAllGlobals(); });

function render(onToggle = vi.fn(), onCreate = vi.fn(async () => "t_0000000000000003"), onClose = vi.fn()) {
  act(() => root.render(createElement(QuickNoteTagPicker, { anchor, options, selected: ["t_0000000000000001"], onToggle, onCreate, onClose })));
  return { onToggle, onCreate, onClose };
}
const classesOf = (el: Element): string[] => (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
/** 类名只含 ln-*（状态类 is-* 不算视觉来源）。 */
const onlyPrimitive = (el: Element): boolean => classesOf(el).every((name) => name.startsWith("ln-") || name.startsWith("is-"));
const items = (): HTMLButtonElement[] => [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-tag-picker__list button.ln-menu__item")];

describe("QuickNoteTagPicker（261224 多选标签）", () => {
  it("候选行 = role=option + ln-menu__item；已选只标选中，不再 disabled", () => {
    render();
    const list = document.body.querySelector('.quick-note-tag-picker__list')!;
    expect(list.getAttribute("role")).toBe("listbox");
    expect(list.getAttribute("aria-multiselectable")).toBe("true");
    expect(items()).toHaveLength(2);
    for (const item of items()) {
      expect(onlyPrimitive(item)).toBe(true);
      expect(item.className).toContain("ln-menu__item");
      expect(item.getAttribute("role")).toBe("option");
    }
    const selected = items().find((b) => (b.textContent ?? "").includes("灵感"))!;
    expect(selected.disabled).toBe(false);
    expect(selected.getAttribute("aria-selected")).toBe("true");
    expect(selected.className).toContain("is-selected");
  });

  it("多选 toggle：点未选 = onToggle(id,true)；点已选 = onToggle(id,false)；都不关闭", () => {
    const { onToggle, onClose } = render();
    const item = items().find((b) => (b.textContent ?? "").includes("项目"))!;
    act(() => item.click());
    expect(onToggle).toHaveBeenCalledWith("t_0000000000000002", true);
    const selected = items().find((b) => (b.textContent ?? "").includes("灵感"))!;
    act(() => selected.click());
    expect(onToggle).toHaveBeenCalledWith("t_0000000000000001", false);
    expect(onClose).not.toHaveBeenCalled();
    expect(document.body.querySelector(".quick-note-tag-picker")).not.toBeNull();
  });

  it("输入新名字 ⇒ 创建行也是 ln-menu__item；点击调 onCreate 后自动勾选，仍不关闭", async () => {
    const { onCreate, onToggle, onClose } = render();
    const input = document.body.querySelector<HTMLInputElement>(".quick-note-tag-picker__input input")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "新标签");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const create = [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-tag-picker button.ln-menu__item")]
      .find((b) => (b.textContent ?? "").includes("创建标签"))!;
    expect(create).not.toBeNull();
    expect(create.className).toContain("ln-menu__item");
    expect(onlyPrimitive(create)).toBe(true);
    await act(async () => { create.click(); await Promise.resolve(); });
    expect(onCreate).toHaveBeenCalledWith("新标签");
    expect(onToggle).toHaveBeenCalledWith("t_0000000000000003", true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("已选行也显示关联数（不只显示勾）", () => {
    render();
    const selected = items().find((b) => (b.textContent ?? "").includes("灵感"))!;
    expect(selected.textContent).toContain("3");
  });
});
