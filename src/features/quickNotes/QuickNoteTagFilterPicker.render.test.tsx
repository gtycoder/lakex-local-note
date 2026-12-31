// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickNoteTagFilterPicker } from "./QuickNoteTagFilterPicker";
import type { QuickNoteTagSummary } from "../../core/quickNoteTags";

const tags: QuickNoteTagSummary[] = [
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

function render(value: Parameters<typeof QuickNoteTagFilterPicker>[0]["value"] = { kind: "all" }, onSelect = vi.fn(), onClose = vi.fn()) {
  act(() => root.render(createElement(QuickNoteTagFilterPicker, { anchor, tags, untaggedCount: 2, value, onSelect, onClose })));
  return { onSelect, onClose };
}
const options = (): HTMLButtonElement[] => [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-tag-filter-picker .quick-note-tag-picker__list button")];
const optionByText = (text: string): HTMLButtonElement | undefined => options().find((button) => (button.textContent ?? "").includes(text));

describe("QuickNoteTagFilterPicker（Q7 可搜索单选标签选择器）", () => {
  it("复用 QuickNoteTagPicker 视觉：单选 listbox（无 aria-multiselectable）、全部 / 无标签 / 标签 + 计数，当前条件有勾选", () => {
    render({ kind: "tag", id: "t_0000000000000001" });
    const wrapper = document.body.querySelector(".quick-note-tag-picker.quick-note-tag-filter-picker")!;
    expect(wrapper).not.toBeNull();
    const list = document.body.querySelector(".quick-note-tag-filter-picker .quick-note-tag-picker__list")!;
    expect(list.getAttribute("role")).toBe("listbox");
    expect(list.getAttribute("aria-multiselectable")).toBeNull();
    expect(options().map((button) => (button.textContent ?? "").replace(/\s+/g, ""))).toEqual(["全部", "无标签2", "灵感3", "项目1"]);
    const selected = optionByText("灵感")!;
    expect(selected.getAttribute("aria-selected")).toBe("true");
    expect(selected.className).toContain("is-selected");
    // 无新建入口（只切换筛选）
    expect(document.body.querySelector(".quick-note-tag-filter-picker")!.textContent).not.toContain("创建标签");
  });

  it("搜索按名称过滤、可清除后恢复；无匹配给空态", () => {
    render();
    const input = document.body.querySelector<HTMLInputElement>(".quick-note-tag-filter-picker input")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "项目");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(options().map((button) => button.textContent)).toEqual(["项目1"]);
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "不存在");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(options()).toHaveLength(0);
    expect(document.body.querySelector(".quick-note-tag-picker__empty")!.textContent).toBe("没有匹配的标签");
  });

  it("单选：点标签 / 无标签 / 全部各自回调并关闭；不触发取消", () => {
    const { onSelect, onClose } = render();
    act(() => optionByText("项目")!.click());
    expect(onSelect).toHaveBeenLastCalledWith({ kind: "tag", id: "t_0000000000000002" });
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => optionByText("无标签")!.click());
    expect(onSelect).toHaveBeenLastCalledWith({ kind: "untagged" });
    act(() => optionByText("全部")!.click());
    expect(onSelect).toHaveBeenLastCalledWith({ kind: "all" });
  });
});
