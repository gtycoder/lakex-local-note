// @vitest-environment jsdom
/**
 * `+` 插入面板（Lakex SearchCardMenu 同构，261229）：搜索 / 最近使用 / 分组卡片 / 高亮块二级视图 / 键盘导航。
 * 用真实组件 + jsdom 验证 DOM 类名（Lakex .ne-menu-*）与交互；实际写入 Markdown 由 editorToolbar.render 用例覆盖。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CALLOUT_TYPES } from "./calloutBlock";
import { LocalMarkdownInsertPanel, type LocalMarkdownInsertPanelProps } from "./LocalMarkdownInsertPanel";
import {
  LAKEX_INSERT_ITEM_BY_KEY,
  LAKEX_SLASH_GROUPS,
  LAKEX_SLASH_ITEM_BY_KEY,
  LAKEX_SLASH_QUICK_ITEMS,
  LOCAL_MD_INSERT_RECENT_STORAGE_KEY,
  searchLakexSlashItems,
} from "./insertMenuData";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => { window.localStorage.removeItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY); });
afterEach(() => { document.body.innerHTML = ""; window.localStorage.removeItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY); });

type PanelOverrides = Partial<Omit<LocalMarkdownInsertPanelProps, "onInsert" | "onSelectCallout" | "onRemoveCallout">>;

function mountPanel(overrides: PanelOverrides = {}) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const onInsert = vi.fn();
  const onSelectCallout = vi.fn();
  const onRemoveCallout = vi.fn();
  const render = (next: PanelOverrides = overrides) => {
    act(() => {
      root.render(
        <LocalMarkdownInsertPanel
          {...next}
          onInsert={onInsert}
          onSelectCallout={onSelectCallout}
          onRemoveCallout={onRemoveCallout}
        />,
      );
    });
  };
  render();
  return { host, root, render, onInsert, onSelectCallout, onRemoveCallout };
}

function input(host: HTMLElement): HTMLInputElement {
  const el = host.querySelector<HTMLInputElement>(".mdstudio-insert-search__input");
  if (!el) throw new Error("search input not rendered");
  return el;
}

function setQuery(host: HTMLElement, value: string): void {
  const el = input(host);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function pressKey(target: Element, key: string): void {
  act(() => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

function click(selector: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) throw new Error("missing: " + selector);
  act(() => { el.click(); });
}

function itemKeys(scope: ParentNode = document): string[] {
  return [...scope.querySelectorAll<HTMLElement>(".mdstudio-insert-menu .ne-menu-item-container[data-insert-key]")].map((el) => el.dataset.insertKey ?? "");
}

describe("Lakex 风格 + 插入面板", () => {
  it("搜索框自动聚焦；只渲染 Markdown 支持的 7 项（基础两列 / 布局和样式 / 程序员），无快捷图标行与 Lakex 私有卡片", () => {
    const { host, root } = mountPanel();
    const search = input(host);
    expect(document.activeElement).toBe(search);
    expect(search.placeholder).toBe("请输入搜索内容");
    expect(host.querySelector(".mdstudio-insert-menu")?.classList.contains("ne-ui-search-card-menu")).toBe(true);
    expect(host.querySelectorAll(".mdstudio-insert-quick").length).toBe(0);
    expect(host.querySelector(".mdstudio-insert-search__icon use")?.getAttribute("xlink:href")).toBe("#md-icon-search");

    const groups = [...host.querySelectorAll<HTMLElement>(".ne-menu-item-group")].map((group) => ({
      title: group.querySelector(".ne-ui-card-menu-group-title")?.textContent,
      className: group.className,
      keys: [...group.querySelectorAll<HTMLElement>("[data-insert-key]")].map((el) => el.dataset.insertKey),
    }));
    expect(groups).toEqual([
      { title: "基础", className: "ne-menu-item-group two-column", keys: ["image", "table"] },
      { title: "布局和样式", className: "ne-menu-item-group normal", keys: ["quote", "hr", "callout"] },
      { title: "程序员", className: "ne-menu-item-group normal", keys: ["codeBlock", "mathBlock"] },
    ]);
    expect(host.querySelector("[data-insert-group=\"recent\"]")).toBeNull();
    expect(itemKeys(host)).toEqual(["image", "table", "quote", "hr", "callout", "codeBlock", "mathBlock"]);

    const text = host.textContent ?? "";
    for (const expected of ["图片", "从本机选择图片或粘贴截图", "![]()", "表格", "插入可直接编辑的表格", "引用", "插入引用格式", "分割线", "高亮块", "用彩色背景来高亮提示", "代码块", "支持多种语言和主题切换", "公式", "支持 LaTeX 语法"]) {
      expect(text).toContain(expected);
    }
    for (const banned of ["正文", "标题1", "无序列表", "待办列表", "行内代码", "画板", "流程图", "思维导图", "数据表", "日历", "附件", "分栏", "折叠块"]) {
      expect(text).not.toContain(banned);
    }

    const iconHref = (key: string) => host.querySelector(`[data-insert-key="${key}"] use`)?.getAttribute("xlink:href");
    expect(iconHref("image")).toBe("#md-icon-图片-light");
    expect(iconHref("table")).toBe("#md-icon-表格-light");
    expect(iconHref("quote")).toBe("#md-icon-引用-light");
    expect(iconHref("hr")).toBe("#md-icon-分割线-light");
    expect(iconHref("callout")).toBe("#md-icon-高亮块-light");
    expect(iconHref("codeBlock")).toBe("#md-icon-代码块-light");
    expect(iconHref("mathBlock")).toBe("#md-icon-公式-light");
    // 只有高亮块有「二级面板」箭头；其余条目不显示箭头。
    expect(host.querySelector("[data-insert-key=\"callout\"] .ne-menu-item-container-right")).not.toBeNull();
    expect(host.querySelector("[data-insert-key=\"quote\"] .ne-menu-item-container-right")).toBeNull();
    act(() => { root.unmount(); });
  });

  it("搜索：中文 / 拼音 / Lakex 助记 / 斜杠；显示搜索结果与描述；无结果空态；清空恢复分组", () => {
    const { host, root, onInsert } = mountPanel();
    setQuery(host, "bg");
    const menu = host.querySelector(".mdstudio-insert-menu")!;
    expect(menu.classList.contains("show-selected")).toBe(true);
    expect([...host.querySelectorAll(".ne-ui-card-menu-group-title")].map((el) => el.textContent)).toEqual(["搜索结果"]);
    expect(itemKeys(host)).toEqual(["table"]);
    expect(host.querySelector(".ne-menu-item-group")?.className).toBe("ne-menu-item-group normal");
    expect(host.querySelector("[data-insert-key=\"table\"] .ne-menu-item-container-describe")?.textContent).toBe("插入可直接编辑的表格");
    expect(host.querySelector("[data-insert-key=\"table\"]")?.classList.contains("selected")).toBe(true);
    expect(host.querySelector("[data-insert-key=\"table\"] .ne-menu-item-container-key")?.textContent).toBe("| --- |");

    setQuery(host, "/glk");
    expect(itemKeys(host)).toEqual(["callout"]);
    setQuery(host, "fgx");
    expect(itemKeys(host)).toEqual(["hr"]);
    // 搜索结果默认选中第一项：Enter 直接插入并把该项记入最近使用。
    pressKey(input(host), "Enter");
    expect(onInsert).toHaveBeenCalledTimes(1);
    expect(onInsert.mock.calls[0]?.[0]).toMatchObject({ key: "hr", label: "分割线", command: "hr" });
    expect(JSON.parse(window.localStorage.getItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY) ?? "[]")).toEqual(["hr"]);

    setQuery(host, "zzzz");
    expect(host.querySelector(".ne-ui-card-search-empty")?.textContent).toBe("暂无匹配的搜索结果");
    expect(host.querySelector(".mdstudio-insert-menu")?.classList.contains("empty")).toBe(true);
    expect(host.querySelectorAll(".ne-menu-item-group").length).toBe(0);
    setQuery(host, "");
    expect([...host.querySelectorAll(".ne-ui-card-menu-group-title")].map((el) => el.textContent)).toEqual(["最近使用", "基础", "布局和样式", "程序员"]);
    act(() => { root.unmount(); });
  });

  it("键盘：↑↓ 移动选中项、Enter 插入；最近使用按最近顺序显示（最多 3 个 chip）", () => {
    const { host, root, onInsert } = mountPanel();
    pressKey(input(host), "ArrowDown");
    expect(host.querySelector(".mdstudio-insert-menu")?.classList.contains("show-selected")).toBe(true);
    expect(host.querySelector(".mdstudio-insert-menu .selected")?.getAttribute("data-insert-key")).toBe("image");
    pressKey(input(host), "ArrowDown");
    expect(host.querySelector(".mdstudio-insert-menu .selected")?.getAttribute("data-insert-key")).toBe("table");
    pressKey(input(host), "ArrowUp");
    expect(host.querySelector(".mdstudio-insert-menu .selected")?.getAttribute("data-insert-key")).toBe("image");
    pressKey(input(host), "ArrowUp");
    expect(host.querySelector(".mdstudio-insert-menu .selected")?.getAttribute("data-insert-key")).toBe("mathBlock");
    pressKey(input(host), "ArrowDown");
    pressKey(input(host), "Enter");
    expect(onInsert).toHaveBeenCalledTimes(1);
    expect(onInsert.mock.calls[0]?.[0]).toMatchObject({ key: "image", label: "图片", command: "image" });
    expect(JSON.parse(window.localStorage.getItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY) ?? "[]")).toEqual(["image"]);
    act(() => { root.unmount(); });

    // 超过 3 项的存储只读前 3 项；chip 按最近顺序排列。
    window.localStorage.setItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY, JSON.stringify(["hr", "quote", "image", "table"]));
    const second = mountPanel();
    const recentGroup = second.host.querySelector("[data-insert-group=\"recent\"]")!;
    expect(recentGroup.querySelector(".ne-ui-card-menu-group-title")?.textContent).toBe("最近使用");
    expect(recentGroup.classList.contains("label")).toBe(true);
    expect([...recentGroup.querySelectorAll<HTMLElement>(".mdstudio-insert-recent")].map((el) => el.dataset.insertKey)).toEqual(["hr", "quote", "image"]);
    expect([...recentGroup.querySelectorAll(".ne-menu-item-container-title")].map((el) => el.textContent)).toEqual(["分割线", "引用", "图片"]);
    click("[data-insert-group=\"recent\"] [data-insert-key=\"hr\"]");
    expect(second.onInsert).toHaveBeenCalledTimes(1);
    expect(second.onInsert.mock.calls[0]?.[0]).toMatchObject({ key: "hr", label: "分割线" });
    expect(JSON.parse(window.localStorage.getItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY) ?? "[]")).toEqual(["hr", "quote", "image"]);
    act(() => { second.root.unmount(); });
  });

  it("高亮块二级面板：13 种类型 + 当前类型/移除；选择后回调；返回/Esc 回搜索根；最近使用只在选类型后记录", () => {
    window.localStorage.setItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY, JSON.stringify(["callout"]));
    const { host, root, render, onInsert, onSelectCallout, onRemoveCallout } = mountPanel({ activeCalloutType: "warning", calloutLabel: "警告" });
    const recentChip = host.querySelector<HTMLElement>("[data-insert-group=\"recent\"] [data-insert-key=\"callout\"]")!;
    expect(recentChip.textContent).toBe("高亮块");
    act(() => { recentChip.click(); });
    expect(host.querySelector(".mdstudio-insert-menu")?.getAttribute("data-insert-view")).toBe("callout");
    expect(host.querySelector(".mdstudio-insert-search")).toBeNull();
    expect(onSelectCallout).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(host.querySelector(".mdstudio-insert-backbtn"));
    const rows = [...host.querySelectorAll<HTMLElement>(".mdstudio-insert-callout-row")];
    expect(rows.map((row) => row.dataset.calloutId)).toEqual(CALLOUT_TYPES.map((type) => type.id));
    expect(host.querySelectorAll(".mdstudio-insert-callout-check").length).toBe(1);
    expect(rows[0]?.querySelector(".mdstudio-insert-callout-check")).toBeNull();
    expect(host.querySelector("[data-callout-id=\"warning\"] .mdstudio-insert-callout-check")).not.toBeNull();
    expect(host.querySelector("[data-callout-id=\"warning\"]")?.classList.contains("is-active")).toBe(true);
    expect(host.querySelector("[data-callout-id=\"warning\"]")?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector(".mdstudio-insert-callout-row")?.querySelector(".ne-menu-item-container-key")?.textContent).toBe("[!note]");
    expect(host.querySelector(".mdstudio-insert-remove")?.textContent).toBe("移除高亮块");

    click("[data-callout-id=\"tip\"]");
    expect(onSelectCallout).toHaveBeenCalledWith("tip");
    expect(onInsert).not.toHaveBeenCalled();
    expect(JSON.parse(window.localStorage.getItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY) ?? "[]")).toEqual(["callout"]);

    click(".mdstudio-insert-remove");
    expect(onRemoveCallout).toHaveBeenCalledTimes(1);

    // 返回根面板：搜索框恢复焦点。
    click(".mdstudio-insert-backbtn");
    expect(host.querySelector(".mdstudio-insert-menu")?.getAttribute("data-insert-view")).toBe("root");
    expect(document.activeElement).toBe(input(host));

    // Esc 在二级面板返回搜索根（由 document capture 先于 Overlay 截获；根面板的 Esc 交给 Overlay 关闭）。
    click("[data-insert-group=\"base\"] [data-insert-key=\"image\"]");
    expect(onInsert).toHaveBeenCalledTimes(1);
    click("[data-insert-key=\"callout\"]");
    expect(host.querySelector(".mdstudio-insert-menu")?.getAttribute("data-insert-view")).toBe("callout");
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(host.querySelector(".mdstudio-insert-menu")?.getAttribute("data-insert-view")).toBe("root");
    expect(document.activeElement).toBe(input(host));

    // 当前选区不在 Callout 内：无「移除高亮块」，也无需高亮任何类型。
    render({ activeCalloutType: null, calloutLabel: null });
    click("[data-insert-key=\"callout\"]");
    expect(host.querySelector(".mdstudio-insert-remove")).toBeNull();
    expect(host.querySelector(".mdstudio-insert-callout-row.is-active")).toBeNull();
    act(() => { root.unmount(); });
  });

  it("frontmatter 禁用：全部条目禁用，点击/Enter 都不触发插入", () => {
    const { host, root, onInsert, onSelectCallout } = mountPanel({ disabled: true });
    const buttons = [...host.querySelectorAll<HTMLButtonElement>(".ne-menu-item-container")];
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.every((button) => button.disabled)).toBe(true);
    expect(buttons.every((button) => button.classList.contains("disabled"))).toBe(true);
    pressKey(input(host), "ArrowDown");
    pressKey(input(host), "Enter");
    click("[data-insert-key=\"image\"]");
    expect(onInsert).not.toHaveBeenCalled();
    setQuery(host, "高亮块");
    click("[data-insert-key=\"callout\"]");
    expect(host.querySelector(".mdstudio-insert-menu")?.getAttribute("data-insert-view")).toBe("root");
    expect(onSelectCallout).not.toHaveBeenCalled();
    act(() => { root.unmount(); });
  });
});

describe("Lakex 风格 / 斜杠面板（261231 第四轮，同一组件）", () => {
  const slashOverrides: PanelOverrides = {
    groups: LAKEX_SLASH_GROUPS,
    quickIcons: LAKEX_SLASH_QUICK_ITEMS,
    searchItems: searchLakexSlashItems,
    recentCatalog: LAKEX_SLASH_ITEM_BY_KEY,
    initialActiveIndex: 0,
  };

  it("顶部 12 个 Lakex 图标快捷项（title/aria 对齐 Lakex）+ 分组；初始选中第一项（正文）", () => {
    const { host, root, onInsert } = mountPanel(slashOverrides);
    const quick = [...host.querySelectorAll<HTMLButtonElement>("[data-insert-group=\"quick\"] [data-insert-key]")];
    expect(quick.map((el) => el.getAttribute("data-insert-key"))).toEqual(LAKEX_SLASH_QUICK_ITEMS.map((item) => item.key));
    expect(quick.map((el) => el.getAttribute("aria-label"))).toEqual(LAKEX_SLASH_QUICK_ITEMS.map((item) => item.label));
    expect(quick.map((el) => el.getAttribute("title"))).toEqual(LAKEX_SLASH_QUICK_ITEMS.map((item) => item.label));
    expect(quick[0].classList.contains("selected")).toBe(true);
    expect(quick[0].querySelector("use")?.getAttribute("xlink:href")).toBe("#md-icon-editor-paragraph");
    expect(quick[11].querySelector("use")?.getAttribute("xlink:href")).toBe("#md-icon-editor-inlinecode");
    // 分组：基础 / 布局和样式 / 程序员 / 文档；全部条目键 = 12 图标 + 8 分组项（顺序稳定、无重复）。
    const groupTitles = [...host.querySelectorAll(".ne-menu-item-group-title")].map((el) => el.textContent);
    expect(groupTitles).toEqual(["基础", "布局和样式", "程序员", "文档"]);
    const allKeys = itemKeys();
    expect(allKeys).toEqual([...LAKEX_SLASH_QUICK_ITEMS.map((item) => item.key), ...LAKEX_SLASH_GROUPS.flatMap((group) => group.items.map((item) => item.key))]);
    // 共享的图片/表格等仍是 + 面板同款彩色 -light 图标。
    expect(host.querySelector("[data-insert-key=\"image\"] use")?.getAttribute("xlink:href")).toBe("#md-icon-图片-light");
    expect(host.querySelector("[data-insert-key=\"frontmatter\"] use")?.getAttribute("xlink:href")).toBe("#md-icon-editor-card");
    // 点击图标项：回调收到完整 item；remember 记录到共享最近使用。
    click("[data-insert-group=\"quick\"] [data-insert-key=\"heading2\"]");
    expect(onInsert).toHaveBeenCalledTimes(1);
    expect(onInsert.mock.calls[0]?.[0]).toMatchObject({ key: "heading2", label: "标题2", command: "heading2" });
    expect(JSON.parse(window.localStorage.getItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY) ?? "[]")).toEqual(["heading2"]);
    setQuery(host, "");
    expect([...host.querySelectorAll("[data-insert-group=\"recent\"] [data-insert-key]")].map((el) => el.getAttribute("data-insert-key"))).toEqual(["heading2"]);
    act(() => { root.unmount(); });
  });

  it("搜索：拼音/中文命中图标项与分组；无结果保留与 + 面板同一空态（不关闭、Enter/点击不插入）", () => {
    const { host, root, onInsert } = mountPanel(slashOverrides);
    setQuery(host, "wxlb");
    expect(itemKeys()).toEqual(["unorderedList"]);
    expect(host.querySelector(".ne-menu-item-container.selected")?.getAttribute("data-insert-key")).toBe("unorderedList");
    setQuery(host, "文档属性");
    expect(itemKeys()).toEqual(["frontmatter"]);
    setQuery(host, "zzzz");
    expect(itemKeys()).toEqual([]);
    expect(host.querySelector(".mdstudio-insert-menu .empty-result-text")?.textContent).toBe("暂无匹配的搜索结果");
    expect(host.querySelector(".mdstudio-insert-menu")?.classList.contains("empty")).toBe(true);
    // 图标行/分组在搜索时隐藏，空态下也不会误触发插入。
    expect(host.querySelector("[data-insert-group=\"quick\"]")).toBeNull();
    pressKey(input(host), "Enter");
    expect(onInsert).not.toHaveBeenCalled();
    setQuery(host, "");
    expect(itemKeys()).toContain("heading2");
    act(() => { root.unmount(); });
  });

  it("最近使用与 + 面板共用存储：slash 专属项只在斜杠菜单出现，+ 面板按自己的目录过滤", () => {
    window.localStorage.setItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY, JSON.stringify(["heading2", "image", "frontmatter"]));
    const slash = mountPanel(slashOverrides);
    expect([...slash.host.querySelectorAll("[data-insert-group=\"recent\"] [data-insert-key]")].map((el) => el.getAttribute("data-insert-key"))).toEqual(["heading2", "image", "frontmatter"]);
    act(() => { slash.root.unmount(); });
    document.body.innerHTML = "";
    window.localStorage.setItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY, JSON.stringify(["heading2", "image", "frontmatter"]));
    const plus = mountPanel();
    // + 面板只认识自己的 7 项：heading2 / frontmatter 被过滤掉，只剩 image。
    expect([...plus.host.querySelectorAll("[data-insert-group=\"recent\"] [data-insert-key]")].map((el) => el.getAttribute("data-insert-key"))).toEqual(["image"]);
    expect(Object.keys(LAKEX_INSERT_ITEM_BY_KEY)).toEqual(["image", "table", "quote", "hr", "callout", "codeBlock", "mathBlock"]);
    act(() => { plus.root.unmount(); });
  });
});
