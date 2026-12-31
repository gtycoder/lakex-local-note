// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickNoteCard } from "./QuickNoteCard";
import type { QuickNoteDocument } from "../../core/sharedTypes";

/**
 * 小记卡片（261110 第二批）：勾选框 = ln-check、动作钮 = ln-iconbtn--compact（删除 = ln-iconbtn--danger）、
 * 卡片标签 = ln-chip。
 */
const item = {
  id: "q1", createdAt: "2026-11-10T10:00:00.000Z", updatedAt: "2026-11-10T10:00:00.000Z",
  previewText: "买牛奶", imageCount: 0, contentHash: "h", syncState: "synced", isConflict: false,
  content: { version: 2, text: "买牛奶", body: "买牛奶", images: [], tagIds: ["t1"], tags: ["灵感"] },
} as unknown as QuickNoteDocument;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const classesOf = (el: Element): string[] => (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
/** 类名只含 ln-*（状态类 is-* + 已登记的布局/测试钩子除外）。 */
const HOOKS = new Set(["quick-note-select"]);
const onlyPrimitive = (el: Element): boolean => classesOf(el).every((name) => name.startsWith("ln-") || name.startsWith("is-") || HOOKS.has(name));

function render(overrides: Partial<Parameters<typeof QuickNoteCard>[0]> = {}) {
  const props = {
    item, onNeedDetail: vi.fn(), revealed: false, deletePending: false, selecting: false, checked: false,
    pinned: false, onTogglePin: vi.fn(),
    onToggleSelect: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onConvert: vi.fn(), onHistory: vi.fn(), onCopyText: vi.fn(),
    onAddTag: vi.fn(), onFilterTag: vi.fn(), onToggleTask: vi.fn(),
    ...overrides,
  };
  act(() => root.render(createElement(QuickNoteCard, props)));
  return props;
}

describe("QuickNoteCard（261110 第二批）", () => {
  it("勾选框 = ln-check；卡片标签 = ln-chip（类名只含 ln-*）", () => {
    render();
    const check = document.body.querySelector<HTMLButtonElement>(".quick-note-select")!;
    expect(check.className).toContain("ln-check");
    const chips = [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-card-tags button")];
    expect(chips).toHaveLength(1);
    expect(chips[0]!.className).toContain("ln-chip");
    expect(chips[0]!.className).toContain("ln-chip--strong");
    expect(onlyPrimitive(chips[0]!)).toBe(true);
  });

  it("块视图右上角只剩 添加标签 / 编辑小记 / 更多小记操作，其余动作收进菜单", () => {
    const props = render();
    const actions = [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-card-actions button")];
    expect(actions.map((b) => b.getAttribute("aria-label"))).toEqual(["添加标签", "编辑小记", "更多小记操作"]);
    for (const btn of actions) {
      expect(onlyPrimitive(btn)).toBe(true);
      expect(btn.className).toContain("ln-iconbtn--compact");
    }
    act(() => actions[1]!.click());
    expect(props.onEdit).toHaveBeenCalledTimes(1);

    const openMenu = () => act(() => actions[2]!.click());
    const menuItems = () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    openMenu();
    expect(menuItems().map((b) => (b.textContent ?? "").trim())).toEqual(["置顶", "复制文本", "转为正式笔记", "历史版本", "删除小记"]);
    expect(menuItems()[4]!.className).toContain("ln-menu__item--danger");
    act(() => menuItems()[1]!.click());
    expect(props.onCopyText).toHaveBeenCalledTimes(1);

    openMenu(); act(() => menuItems()[2]!.click());
    expect(props.onConvert).toHaveBeenCalledTimes(1);

    openMenu(); act(() => menuItems()[3]!.click());
    expect(props.onHistory).toHaveBeenCalledTimes(1);

    openMenu(); act(() => menuItems()[4]!.click());
    expect(props.onDelete).toHaveBeenCalledTimes(1);
  });

  it("Q4 置顶：已置顶卡片常显 12px 图钉标记（不只在 hover），⋯ 首项为「取消置顶」并可切换", () => {
    const props = render({ pinned: true });
    const pin = document.body.querySelector<HTMLElement>(".quick-note-card-actions")!.closest("article")!.querySelector<HTMLElement>(".quick-note-pin")!;
    expect(pin).not.toBeNull();
    expect(pin.getAttribute("aria-label")).toBe("已置顶");
    expect(pin.querySelector("svg")?.getAttribute("width")).toBe("12");
    // 标记在 header 里、不在 hover 才显形的动作条内
    expect(pin.closest(".quick-note-card-actions")).toBeNull();
    const actions = [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-card-actions button")];
    act(() => actions[2]!.click());
    const first = document.body.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
    expect(first.textContent).toBe("取消置顶");
    act(() => first.click());
    expect(props.onTogglePin).toHaveBeenCalledTimes(1);
  });

  it("溢出菜单的删除在 deletePending 时禁用", () => {
    render({ deletePending: true });
    const actions = [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-card-actions button")];
    act(() => actions[2]!.click());
    const del = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => (b.textContent ?? "").includes("删除小记"));
    expect(del?.disabled).toBe(true);
  });

  it("已选态勾选框带 is-on 且只渲染 ln-*", () => {
    render({ checked: true });
    const check = document.body.querySelector<HTMLButtonElement>(".quick-note-select")!;
    expect(check.className).toContain("is-on");
    expect(onlyPrimitive(check)).toBe(true);
  });

  it("Q6b 正文命中摘要：bodySnippet 渲染在 header 下（含 <mark> 高亮），未命中不渲染", () => {
    const props = render({ bodySnippet: "记得买 <mark>牛奶</mark> 和面包" });
    const snippet = document.body.querySelector<HTMLElement>(".quick-note-card-snippet")!;
    expect(snippet).not.toBeNull();
    expect(snippet.innerHTML).toBe("记得买 <mark>牛奶</mark> 和面包");
    expect(snippet.querySelector("mark")?.textContent).toBe("牛奶");
    // 摘要是可解释信息，不在 hover 动作条里；卡片根仍只有一个 article
    expect(snippet.closest(".quick-note-card-actions")).toBeNull();
    expect(snippet.closest("article")).toBe(document.body.querySelector("article.quick-note-entry"));
    // 非正文命中（null）⇒ 不渲染空摘要
    act(() => root.render(createElement(QuickNoteCard, { ...props, bodySnippet: null })));
    expect(document.body.querySelector(".quick-note-card-snippet")).toBeNull();
  });
});
