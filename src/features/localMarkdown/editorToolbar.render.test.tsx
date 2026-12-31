// @vitest-environment jsdom
/**
 * 本地 Markdown 工具栏（261229 Lakex 对齐）：命令 / 状态 / 格式刷 / 清除格式 / 真实渲染。
 * 用真实 Crepe 编辑器验证 Markdown 落盘；工具栏 DOM 验证顺序、Lakex 类与图标 sprite。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Crepe, type CrepeConfig } from "@milkdown/crepe";
import { editorViewCtx, type Editor } from "@milkdown/kit/core";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { QUICK_TEXT_COLORS } from "../../core/colorPalette";
import { calloutBlock } from "./calloutBlock";
import {
  LOCAL_MD_HIGHLIGHT_COLORS,
  LOCAL_MD_TEXT_COLORS,
  applyCalloutType,
  applyFormatPainterFormat,
  applyTextColorAtSelection,
  applyFontSizeAtSelection,
  captureFormatPainterFormat,
  readLocalMdToolbarState,
  runLocalMdCommand,
  setHeadingAtSelection,
  setHighlightAtSelection,
} from "./editorToolbar";
import { LocalMarkdownFloatingToolbar, LocalMarkdownTopBar } from "./LocalMarkdownToolbar";
import { ensureLocalMdLakexIconSprite } from "./lakexToolbarIcons";
import { LOCAL_MD_INSERT_RECENT_STORAGE_KEY } from "./insertMenuData";
import { inlineFormatMarks } from "./inlineFormatMarks";
import { obsidianSyntax } from "./obsidianSyntax";

const ALL_FEATURES_OFF = {
  [Crepe.Feature.CodeMirror]: false,
  [Crepe.Feature.ListItem]: false,
  [Crepe.Feature.LinkTooltip]: false,
  [Crepe.Feature.Cursor]: false,
  [Crepe.Feature.ImageBlock]: false,
  [Crepe.Feature.BlockEdit]: false,
  [Crepe.Feature.Toolbar]: false,
  [Crepe.Feature.Placeholder]: false,
  [Crepe.Feature.Table]: false,
  [Crepe.Feature.Latex]: false,
  [Crepe.Feature.TopBar]: false,
  [Crepe.Feature.AI]: false,
  [Crepe.Feature.Mdx]: false,
  [Crepe.Feature.Frontmatter]: false,
  [Crepe.Feature.Mermaid]: false,
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  if (!document.elementFromPoint) document.elementFromPoint = () => null;
  Object.defineProperty(Element.prototype, "getClientRects", { configurable: true, value: () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) });
  Object.defineProperty(Element.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) }) });
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, value: () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) }) });
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: () => {} });
});

afterEach(() => {
  document.body.innerHTML = "";
  window.localStorage.removeItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY);
  window.localStorage.removeItem("lake.bitable.recent-colors.local-markdown-text-color");
});

interface WithEditorOptions { features?: CrepeConfig["features"] }

async function withCrepe<T>(
  markdown: string,
  fn: (crepe: Crepe, view: EditorView, root: HTMLElement) => T | Promise<T>,
  options: WithEditorOptions = {},
): Promise<T> {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource: false,
    features: options.features ?? ALL_FEATURES_OFF,
  });
  crepe.editor.use([...obsidianSyntax, ...inlineFormatMarks, ...calloutBlock]);
  await crepe.create();
  try {
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    return await fn(crepe, view, root);
  } finally {
    await crepe.destroy();
    root.remove();
  }
}

function rangeOf(view: EditorView, needle: string): { from: number; to: number } {
  let from = -1;
  view.state.doc.descendants((node, pos) => {
    if (from >= 0) return false;
    if (node.isText && node.text && node.text.includes(needle)) from = pos + node.text.indexOf(needle);
    return true;
  });
  if (from < 0) throw new Error("needle not found: " + needle);
  return { from, to: from + needle.length };
}

function select(view: EditorView, needle: string): void {
  const { from, to } = rangeOf(view, needle);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
}

function action<T>(crepe: Crepe, fn: (ctx: never) => T): T {
  return crepe.editor.action((ctx) => fn(ctx as never));
}

describe("工具栏命令与状态", () => {
  it("色板常量：字色 = Lakex 统一字色快捷行，高亮 = Obsidian 原生六色", () => {
    expect(LOCAL_MD_TEXT_COLORS.map((item) => item.color)).toEqual([...QUICK_TEXT_COLORS]);
    expect(LOCAL_MD_TEXT_COLORS.map((item) => item.label)).toEqual(["灰色", "红色", "琥珀色", "绿色", "蓝色"]);
    expect(LOCAL_MD_HIGHLIGHT_COLORS.map((item) => item.id)).toEqual(["red", "orange", "yellow", "green", "blue", "purple"]);
    expect(LOCAL_MD_HIGHLIGHT_COLORS.map((item) => item.emoji)).toEqual(["🔴", "🟠", "🟡", "🟢", "🔵", "🟣"]);
  });

  it("行内格式：下划线 / 上下标 / 行内代码 / 清除格式；clearFormat 只清行内，保留标题", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      select(view, "world");
      runLocalMdCommand(crepe.editor.ctx, "underline");
      expect(crepe.getMarkdown().trim()).toBe("hello <u>world</u>");
      select(view, "world");
      runLocalMdCommand(crepe.editor.ctx, "superscript");
      expect(crepe.getMarkdown().trim()).toBe("hello <u><sup>world</sup></u>");
      select(view, "world");
      runLocalMdCommand(crepe.editor.ctx, "subscript");
      expect(crepe.getMarkdown().trim()).toBe("hello <u><sub>world</sub></u>");
      select(view, "world");
      runLocalMdCommand(crepe.editor.ctx, "clearFormat");
      expect(crepe.getMarkdown().trim()).toBe("hello world");
    });
  });

  it("行内代码与样式状态；标题/列表/引用/分割线/代码块/公式/表格命令可执行", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      const ctx = crepe.editor.ctx;
      select(view, "world");
      runLocalMdCommand(ctx, "inlineCode");
      expect(crepe.getMarkdown().trim()).toBe("hello `world`");
      select(view, "world");
      runLocalMdCommand(ctx, "clearFormat");
      action(crepe, (c) => setHeadingAtSelection(c, 2));
      expect(crepe.getMarkdown().trim()).toBe("## hello world");
      expect(action(crepe, (c) => readLocalMdToolbarState(c).headingLevel)).toBe(2);
      action(crepe, (c) => setHeadingAtSelection(c, null));
      expect(crepe.getMarkdown().trim()).toBe("hello world");
      runLocalMdCommand(ctx, "unorderedList");
      expect(crepe.getMarkdown()).toMatch(/[-*] hello world/);
      runLocalMdCommand(ctx, "unorderedList");
      runLocalMdCommand(ctx, "taskList");
      expect(crepe.getMarkdown()).toContain("[ ]");
      runLocalMdCommand(ctx, "taskList");
      runLocalMdCommand(ctx, "quote");
      expect(crepe.getMarkdown()).toContain("> hello world");
      runLocalMdCommand(ctx, "quote");
      runLocalMdCommand(ctx, "hr");
      expect(crepe.getMarkdown()).toMatch(/---|\*\*\*/);
    });
  });

  it("文字颜色：选色写入 <span style=color>，可清除；高亮写 Obsidian 六色", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      select(view, "world");
      action(crepe, (c) => { applyTextColorAtSelection(c, "#ff4d4f"); });
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="color:#ff4d4f">world</span>');
      select(view, "world");
      expect(action(crepe, (c) => readLocalMdToolbarState(c).textColor)).toBe("#ff4d4f");
      action(crepe, (c) => { applyTextColorAtSelection(c, "#096dd9"); });
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="color:#096dd9">world</span>');
      select(view, "world");
      action(crepe, (c) => { applyTextColorAtSelection(c, null); });
      expect(crepe.getMarkdown().trim()).toBe("hello world");
      select(view, "world");
      action(crepe, (c) => { setHighlightAtSelection(c, "blue"); });
      expect(crepe.getMarkdown().trim()).toBe("hello ==🔵world==");
      select(view, "world");
      action(crepe, (c) => { setHighlightAtSelection(c, "clear"); });
      expect(crepe.getMarkdown().trim()).toBe("hello world");
    });
  });

  it("字号：Lakex 12–48px 档位写入 <span style=font-size>，默认 15px 清除；可与文字色/粗体共存；清除格式一并清掉", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      select(view, "world");
      action(crepe, (c) => { applyFontSizeAtSelection(c, 22); });
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="font-size:22px">world</span>');
      select(view, "world");
      expect(action(crepe, (c) => readLocalMdToolbarState(c).fontSize)).toBe(22);
      // 文字色 + 字号：颜色在外、字号在内（Obsidian 可识别的嵌套 span style）。
      action(crepe, (c) => { applyTextColorAtSelection(c, "#ff4d4f"); });
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="color:#ff4d4f"><span style="font-size:22px">world</span></span>');
      select(view, "world");
      runLocalMdCommand(crepe.editor.ctx, "bold");
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="color:#ff4d4f"><span style="font-size:22px">**world**</span></span>');
      // 默认 15px 等价于清除行内字号，保留颜色与粗体。
      select(view, "world");
      action(crepe, (c) => { applyFontSizeAtSelection(c, 15); });
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="color:#ff4d4f">**world**</span>');
      select(view, "world");
      expect(action(crepe, (c) => readLocalMdToolbarState(c).fontSize)).toBeNull();
      // 非法字号拒绝，不改文档。
      expect(action(crepe, (c) => applyFontSizeAtSelection(c, 200))).toBe(false);
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="color:#ff4d4f">**world**</span>');
      // 清除格式把字号/颜色/粗体全部清掉。
      select(view, "world");
      action(crepe, (c) => { applyFontSizeAtSelection(c, 32); });
      select(view, "world");
      runLocalMdCommand(crepe.editor.ctx, "clearFormat");
      expect(crepe.getMarkdown().trim()).toBe("hello world");
    });
  });

  it("高亮块：插入 Callout、改类型、移除；表格/代码块/公式块可插入", async () => {
    await withCrepe("第一段\n\n第二段", async (crepe, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, view.state.doc.content.size - 1)));
      action(crepe, (c) => { applyCalloutType(c, "warning"); });
      let md = crepe.getMarkdown();
      expect(md).toContain("> [!warning]");
      expect(md).toContain("第一段");
      expect(md).toContain("第二段");
      select(view, "第一段");
      action(crepe, (c) => { applyCalloutType(c, "tip"); });
      md = crepe.getMarkdown();
      expect(md).toContain("> [!tip]");
      expect(md).not.toContain("[!warning]");
      select(view, "第一段");
      action(crepe, (c) => { applyCalloutType(c, null); });
      expect(crepe.getMarkdown()).not.toContain("[!");
      expect(crepe.getMarkdown()).toContain("第一段");
    });
    await withCrepe("hello", async (crepe, view) => {
      const ctx = crepe.editor.ctx;
      select(view, "hello");
      runLocalMdCommand(ctx, "table");
      expect(crepe.getMarkdown()).toContain("|");
      expect(crepe.getMarkdown()).toContain("| :- |");
    });
    await withCrepe("hello", async (crepe, view) => {
      const ctx = crepe.editor.ctx;
      select(view, "hello");
      runLocalMdCommand(ctx, "codeBlock");
      expect(crepe.getMarkdown()).toContain("```");
    });
  });

  it("格式刷：记录加粗+字色+字号，应用到下一段选区；可复制段落样式（标题）", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      const ctx = crepe.editor.ctx;
      select(view, "hello");
      runLocalMdCommand(ctx, "bold");
      select(view, "hello");
      action(crepe, (c) => { applyTextColorAtSelection(c, "#ff4d4f"); });
      select(view, "hello");
      action(crepe, (c) => { applyFontSizeAtSelection(c, 22); });
      select(view, "hello");
      const format = action(crepe, (c) => captureFormatPainterFormat(c));
      expect(format.marks.length).toBeGreaterThanOrEqual(3);
      select(view, "world");
      action(crepe, (c) => { applyFormatPainterFormat(c, format); });
      const md = crepe.getMarkdown().trim();
      expect(md).toContain("**hello**");
      expect(md).toContain("**world**");
      expect(md).toContain("color:#ff4d4f");
      expect(md.match(/font-size:22px/g)?.length).toBe(2);
    });
    await withCrepe("# Title\n\nbody", async (crepe, view) => {
      select(view, "Title");
      const format = action(crepe, (c) => captureFormatPainterFormat(c));
      select(view, "body");
      action(crepe, (c) => { applyFormatPainterFormat(c, format); });
      expect(crepe.getMarkdown()).toContain("# body");
    });
  });

  it("状态读取：列表/引用/链接/高亮/Callout；frontmatter 内禁用行内与块级操作", async () => {
    await withCrepe("- item", async (crepe, view) => {
      select(view, "item");
      const state = action(crepe, (c) => readLocalMdToolbarState(c));
      expect(state.unorderedList).toBe(true);
    });
    await withCrepe(
      "---\ntitle: 测试\n---\n\n正文",
      async (crepe, view) => {
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0)));
        const state = action(crepe, (c) => readLocalMdToolbarState(c));
        expect(state.inFrontmatter).toBe(true);
        expect(state.touchesFrontmatter).toBe(true);
      },
      { features: { ...ALL_FEATURES_OFF, [Crepe.Feature.Frontmatter]: true } },
    );
  });
});

/* -------------------------------------------------------------------------- */
/* 真实渲染：顺序 / Lakex 类 / 图标 / + 面板                                      */
/* -------------------------------------------------------------------------- */

function renderTopBar(editor: Editor, version = 0, onPickImages?: () => void) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const hostRef = { current: null as HTMLDivElement | null };
  const root = createRoot(host);
  const render = (v: number) => act(() => { root.render(<LocalMarkdownTopBar editor={editor} version={v} hostRef={hostRef} onPickImages={onPickImages} />); });
  render(version);
  return { host, root, hostRef, render };
}

describe("Lakex 风格顶部工具栏", () => {
  it("按 Lakex 顺序渲染：+ | 撤销 重做 格式刷 清除格式 | 正文 加粗 斜体 删除线 下划线 更多样式 | 颜色 | 列表 | 待办 链接 引用 分割线", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      const { host, root, render } = renderTopBar(crepe.editor);
      const toolbar = host.querySelector(".ne-ui-toolbar")!;
      expect(toolbar).not.toBeNull();
      const content = toolbar.querySelector(".ne-ui-toolbar-content")!;
      const order = [...content.children].map((el) => {
        if (el.classList.contains("ne-ui-divider")) return "|";
        const btn = el.matches("button") ? el : el.querySelector("button");
        if (btn?.classList.contains("ne-ui-toolbar-card-select-button")) return "+";
        if (el.classList.contains("ne-ui-toolbar-color-button")) return "color:" + (el.classList.contains("ne-ui-toolbar-bg-color") ? "bg" : "text");
        return btn?.getAttribute("aria-label") || btn?.querySelector(".ne-ui-toolbar-select-value")?.textContent || el.className;
      });
      expect(order).toEqual([
        "+", "|", "撤销", "重做", "格式刷", "清除格式", "|",
        "正文与标题", "字号", "加粗", "斜体", "删除线", "下划线", "更多文本样式", "|",
        "color:text", "color:bg", "|",
        "无序列表", "有序列表", "|",
        "待办列表", "链接", "引用", "分割线",
      ]);
      // Lakex 图标：使用 .ne-icon + #md-icon-* sprite 引用；无旧 Crepe top-bar。
      expect(host.querySelector("[aria-label='加粗'] use")?.getAttribute("xlink:href")).toBe("#md-icon-bold");
      expect(host.querySelector("[aria-label='撤销'] use")?.getAttribute("xlink:href")).toBe("#md-icon-undo");
      expect(host.querySelector("[aria-label='下划线'] use")?.getAttribute("xlink:href")).toBe("#md-icon-underline");
      expect(document.querySelector(".milkdown-top-bar")).toBeNull();
      expect(document.getElementById("md-lakex-toolbar-icon-sprite")).not.toBeNull();
      // 点击加粗后写回 Markdown，重渲染后带 Lakex checked 态。
      select(view, "world");
      act(() => { (host.querySelector("[aria-label='加粗']") as HTMLButtonElement).click(); });
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      expect(crepe.getMarkdown().trim()).toBe("hello **world**");
      render(1);
      expect(host.querySelector("[aria-label='加粗']")?.classList.contains("checked")).toBe(true);
      expect(host.querySelector("[aria-label='撤销']")?.hasAttribute("disabled")).toBe(false);
      act(() => root.unmount());
    });
  });

  it("+ 面板：Lakex 搜索卡片（基础/布局和样式/程序员，仅 Markdown 7 项）、自动聚焦、搜索 Enter 插入与高亮块子面板真实写回", async () => {
    await withCrepe("hello", async (crepe, view) => {
      select(view, "hello");
      const { host, root } = renderTopBar(crepe.editor);
      const insert = host.querySelector<HTMLButtonElement>("[data-testid='md-toolbar-insert']")!;
      await act(async () => { insert.click(); await new Promise((r) => setTimeout(r, 0)); });
      const menu = document.querySelector<HTMLElement>(".mdstudio-insert-menu");
      expect(menu).not.toBeNull();
      expect(menu!.querySelector(".mdstudio-insert-quick")).toBeNull();
      expect([...menu!.querySelectorAll(".ne-ui-card-menu-group-title")].map((el) => el.textContent)).toEqual(["基础", "布局和样式", "程序员"]);
      expect([...menu!.querySelectorAll<HTMLElement>(".ne-menu-item-container[data-insert-key]")].map((el) => el.dataset.insertKey)).toEqual(["image", "table", "quote", "hr", "callout", "codeBlock", "mathBlock"]);
      // 浮层定位完成后才聚焦（visibility:hidden 占位帧的 focus 会被忽略）。
      expect(document.activeElement).toBe(menu!.querySelector(".mdstudio-insert-search__input"));
      expect(menu!.querySelector("[data-insert-key='callout'] use")?.getAttribute("xlink:href")).toBe("#md-icon-高亮块-light");
      // 顶部不再单独出现图片/表格/代码块/公式/高亮块按钮。
      const topLabels = [...host.querySelectorAll<HTMLButtonElement>(".ne-ui-toolbar-content button")].map((b) => b.getAttribute("aria-label") || b.textContent?.trim());
      for (const label of ["图片", "表格", "代码块", "公式", "高亮块"]) {
        expect(topLabels.filter((x) => x === label)).toEqual([]);
      }
      // 搜索「fgx」→ 选中分割线 → Enter 插入，面板关闭并写入 Markdown。
      const input = menu!.querySelector<HTMLInputElement>(".mdstudio-insert-search__input")!;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "fgx");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect([...document.querySelectorAll<HTMLElement>(".mdstudio-insert-menu [data-insert-key]")].map((el) => el.dataset.insertKey)).toEqual(["hr"]);
      await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
      // Crepe / remark 把分割线序列化为 ***（Obsidian 两种写法都识别）。
      expect(crepe.getMarkdown().trim()).toBe("***");
      expect(document.querySelector(".mdstudio-insert-menu")).toBeNull();
      // 再次打开：最近使用出现「分割线」。
      await act(async () => { insert.click(); await new Promise((r) => setTimeout(r, 0)); });
      const recent = document.querySelector("[data-insert-group='recent']");
      expect(recent?.textContent).toContain("最近使用");
      expect(recent?.textContent).toContain("分割线");
      act(() => root.unmount());
    });

    // 高亮块二级：点击高亮块 → 13 种类型 → 点击提示 → 写回 [!tip]。
    await withCrepe("第一段", async (crepe, view) => {
      select(view, "第一段");
      const { host, root } = renderTopBar(crepe.editor);
      const insert = host.querySelector<HTMLButtonElement>("[data-testid='md-toolbar-insert']")!;
      await act(async () => { insert.click(); await new Promise((r) => setTimeout(r, 0)); });
      await act(async () => { document.querySelector<HTMLButtonElement>(".mdstudio-insert-menu [data-insert-key='callout']")!.click(); });
      expect(document.querySelector(".mdstudio-insert-menu")?.getAttribute("data-insert-view")).toBe("callout");
      expect(document.querySelectorAll(".mdstudio-insert-callout-row").length).toBe(13);
      await act(async () => { document.querySelector<HTMLButtonElement>(".mdstudio-insert-callout-row[data-callout-id='tip']")!.click(); });
      expect(crepe.getMarkdown()).toContain("> [!tip]");
      expect(document.querySelector(".mdstudio-insert-menu")).toBeNull();
      act(() => root.unmount());
    });
  });

  it("+ 面板「图片」picker-first：点击只回调 onPickImages 并关面板，不插入空图片占位（261231 第四轮）", async () => {
    await withCrepe("", async (crepe) => {
      const onPickImages = vi.fn();
      const { host, root } = renderTopBar(crepe.editor, 0, onPickImages);
      const insert = host.querySelector<HTMLButtonElement>("[data-testid='md-toolbar-insert']")!;
      await act(async () => { insert.click(); await new Promise((r) => setTimeout(r, 0)); });
      await act(async () => { document.querySelector<HTMLButtonElement>(".mdstudio-insert-menu [data-insert-key='image']")!.click(); });
      expect(onPickImages).toHaveBeenCalledTimes(1);
      expect(document.querySelector(".mdstudio-insert-menu")).toBeNull();
      // 不再走 runLocalMdCommand('image') 插入空 image-block 占位。
      expect(document.querySelector(".milkdown-image-block")).toBeNull();
      expect(crepe.getMarkdown()).not.toContain("![1.00]()");
      expect(crepe.getMarkdown().trim()).toBe("");
      act(() => root.unmount());
    });
  });

  it("字号下拉：位于 正文/标题 与 加粗 之间；Lakex 12–48px 档位；选择写入 span font-size，默认 15px 清除", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      select(view, "world");
      const { host, root, render } = renderTopBar(crepe.editor);
      const button = () => host.querySelector<HTMLButtonElement>('[aria-label="字号"]')!;
      const menuLabels = () => [...document.querySelectorAll(".mdstudio-toolbar-menu__item .mdstudio-toolbar-menu__label")].map((el) => el.textContent);
      const selectedLabels = () => [...document.querySelectorAll(".mdstudio-toolbar-menu__item.ant-dropdown-menu-item-selected .mdstudio-toolbar-menu__label")].map((el) => el.textContent);
      const clickOption = async (label: string) => {
        const option = [...document.querySelectorAll<HTMLElement>(".mdstudio-toolbar-menu__item")].find((el) => el.textContent?.trim() === label);
        expect(option).toBeTruthy();
        await act(async () => { option!.click(); });
      };
      expect(button().querySelector(".ne-ui-toolbar-select-value")?.textContent).toBe("15px");
      await act(async () => { button().click(); });
      expect(menuLabels()).toEqual(["12px", "13px", "14px", "15px", "16px", "19px", "22px", "24px", "29px", "32px", "40px", "48px"]);
      expect(selectedLabels()).toEqual(["15px"]);
      await clickOption("22px");
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="font-size:22px">world</span>');
      expect(document.querySelector(".mdstudio-toolbar-menu")).toBeNull();
      // 工具栏回显当前字号；再次选择默认 15px 清除行内字号。
      select(view, "world");
      render(1);
      expect(button().querySelector(".ne-ui-toolbar-select-value")?.textContent).toBe("22px");
      await act(async () => { button().click(); });
      expect(selectedLabels()).toEqual(["22px"]);
      await clickOption("15px");
      expect(crepe.getMarkdown().trim()).toBe("hello world");
      select(view, "world");
      render(2);
      expect(button().querySelector(".ne-ui-toolbar-select-value")?.textContent).toBe("15px");
      act(() => root.unmount());
    });
  });

  it("颜色反显：文字色/高亮图标跟随当前生效色，色板选中项有对勾，打开时整组垫底", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      select(view, "world");
      const { host, root, render } = renderTopBar(crepe.editor);
      const toolbar = () => host.querySelector(".mdstudio-lakex-toolbar")!;
      const textGlyph = () => toolbar().querySelector("[data-color-glyph='text']")!;
      const bgGlyph = () => toolbar().querySelector("[data-color-glyph='bg']")!;
      // 默认：A 下划线为上次字色（红），高亮条为上次高亮（黄）；原静态图标固定红/黄的问题已修。
      expect(textGlyph().querySelector(".mdstudio-color-glyph__tone")?.getAttribute("fill")?.toLowerCase()).toBe("#ff4d4f");
      expect(bgGlyph().getAttribute("data-highlight")).toBe("yellow");

      // 应用蓝色字色 + 蓝色高亮后，图标反显对应颜色（不是固定红/黄）。
      action(crepe, (c) => { applyTextColorAtSelection(c, "#096dd9"); });
      select(view, "world");
      action(crepe, (c) => { setHighlightAtSelection(c, "blue"); });
      select(view, "world");
      render(1);
      expect(textGlyph().querySelector(".mdstudio-color-glyph__tone")?.getAttribute("fill")).toBe("#096dd9");
      expect(bgGlyph().getAttribute("data-highlight")).toBe("blue");

      // 文字颜色色板：蓝色选中并显示对勾，默认行不选中。
      await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="选择文字颜色"]')!.click(); });
      const textPalette = document.querySelector<HTMLElement>(".bt-color-palette")!;
      const textActive = textPalette.querySelector<HTMLButtonElement>(".bt-color-row .bt-color-swatch.is-selected")!;
      expect(textActive.getAttribute("aria-label")).toBe("颜色 #096DD9");
      expect(textActive.querySelector("svg")).not.toBeNull();
      expect(textPalette.querySelector(".bt-color-clear .bt-color-swatch.is-selected")).toBeNull();
      expect(textPalette.querySelectorAll(".bt-color-row").length).toBe(7);
      expect(host.querySelector(".mdstudio-lakex-toolbar .ne-ui-toolbar-color.ne-ui-dropdown-open")).not.toBeNull();

      // 背景/高亮色板：蓝色高亮选中并显示对勾；色块与实际高亮底色同源（不再用 emoji）。
      await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="选择高亮"]')!.click(); });
      const bgPalette = document.querySelector<HTMLElement>('.mdstudio-color-palette[aria-label="背景颜色"]')!;
      const bgActive = bgPalette.querySelector<HTMLButtonElement>(".mdstudio-color-swatch-btn[aria-pressed='true']")!;
      expect(bgActive.getAttribute("aria-label")).toBe("蓝色高亮");
      expect(bgActive.querySelector(".mdstudio-color-highlight-check")).not.toBeNull();
      expect(bgActive.querySelector(".mdstudio-color-option__swatch--highlight-blue")).not.toBeNull();
      expect(bgActive.textContent).toBe("");
      expect(bgPalette.querySelector(".mdstudio-color-row[aria-pressed='true']")).toBeNull();
      act(() => root.unmount());
    });
  });

  it("文字色全色板：70 色 + 自定义 + 最近使用；选非快捷色写入 span color", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      select(view, "world");
      const { host, root } = renderTopBar(crepe.editor);
      await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="选择文字颜色"]')!.click(); });
      const palette = document.querySelector<HTMLElement>(".bt-color-palette")!;
      expect(palette.querySelectorAll(".bt-color-row").length).toBe(7);
      expect(palette.querySelectorAll('button[aria-label^="颜色 "]').length).toBe(70);
      expect(palette.querySelector('input[type="color"]')).not.toBeNull();
      expect(palette.textContent).toContain("最近使用自定义颜色");
      await act(async () => { palette.querySelector<HTMLButtonElement>('button[aria-label="颜色 #722ED1"]')!.click(); });
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="color:#722ed1">world</span>');
      expect(window.localStorage.getItem("lake.bitable.recent-colors.local-markdown-text-color") ?? "").toContain("#722ed1");
      act(() => root.unmount());
    });
  });

  it("颜色反显：未设置颜色时色板默认项选中并显示对勾", async () => {
    await withCrepe("hello", async (crepe) => {
      const { host, root } = renderTopBar(crepe.editor);
      await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="选择文字颜色"]')!.click(); });
      const textPalette = document.querySelector<HTMLElement>(".bt-color-palette")!;
      const defaultRow = textPalette.querySelector<HTMLButtonElement>(".bt-color-clear")!;
      expect(defaultRow.textContent).toContain("默认颜色");
      expect(defaultRow.querySelector(".bt-color-swatch.is-selected")).not.toBeNull();
      expect(textPalette.querySelectorAll(".bt-color-row .bt-color-swatch.is-selected").length).toBe(0);
      act(() => root.unmount());
    });
  });

  it("高亮色板对齐实际底色：六色为色块（无 emoji）；默认高亮反显 default", async () => {
    await withCrepe("hello", async (crepe, view) => {
      select(view, "hello");
      const { host, root, render } = renderTopBar(crepe.editor);
      const bgGlyph = () => host.querySelector(".mdstudio-lakex-toolbar [data-color-glyph='bg']")!;
      const palette = () => document.querySelector<HTMLElement>('.mdstudio-color-palette[aria-label="背景颜色"]')!;
      await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="选择高亮"]')!.click(); });
      const swatches = [...palette().querySelectorAll<HTMLElement>(".mdstudio-color-swatch-btn")];
      expect(swatches.map((b) => b.getAttribute("aria-label"))).toEqual(["红色高亮", "橙色高亮", "黄色高亮", "绿色高亮", "蓝色高亮", "紫色高亮"]);
      expect(swatches.every((b) => b.textContent === "" && b.querySelector("[class*='mdstudio-color-option__swatch--highlight-']"))).toBe(true);
      expect(palette().querySelectorAll(".mdstudio-color-emoji-swatch").length).toBe(0);
      // 关闭色板，应用默认高亮（==hello==），反显回退到实际默认高亮底色。
      await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="选择高亮"]')!.click(); });
      action(crepe, (c) => { setHighlightAtSelection(c, "default"); });
      select(view, "hello");
      render(1);
      expect(bgGlyph().getAttribute("data-highlight")).toBe("default");
      await act(async () => { host.querySelector<HTMLButtonElement>('[aria-label="选择高亮"]')!.click(); });
      const defaultRow = palette().querySelector<HTMLButtonElement>(".mdstudio-color-row[aria-pressed='true']")!;
      expect(defaultRow.textContent).toContain("默认高亮");
      expect(defaultRow.querySelector(".mdstudio-color-option__swatch--highlight-default")).not.toBeNull();
      expect(defaultRow.querySelector(".mdstudio-color-highlight-check")).not.toBeNull();
      expect(palette().querySelectorAll(".mdstudio-color-swatch-btn[aria-pressed='true']").length).toBe(0);
      act(() => root.unmount());
    });
  });

  it("更多文本样式：上标/下标/行内代码收进 Lakex mixedTextStyle 下拉", async () => {
    await withCrepe("hello", async (crepe) => {
      const { host, root } = renderTopBar(crepe.editor);
      const more = host.querySelector<HTMLButtonElement>('[aria-label="更多文本样式"]')!;
      await act(async () => { more.click(); });
      const items = [...document.querySelectorAll(".mdstudio-toolbar-menu__item .mdstudio-toolbar-menu__label")].map((el) => el.textContent);
      expect(items).toEqual(["上标", "下标", "行内代码"]);
      act(() => root.unmount());
    });
  });
});

describe("Lakex 风格浮动工具栏", () => {
  it("图标 sprite 含「更多/字号」新符号；旧 sprite 缺符号时自愈重注（避免空白按钮）", () => {
    document.getElementById("md-lakex-toolbar-icon-sprite")?.remove();
    ensureLocalMdLakexIconSprite();
    expect(document.querySelector("#md-icon-more-horizontal")).not.toBeNull();
    expect(document.querySelector("#md-icon-editor-fontsize")).not.toBeNull();
    // 模拟 HMR 前注入的旧 sprite：缺新符号 → 再调用必须重建，而不是直接 return。
    document.getElementById("md-lakex-toolbar-icon-sprite")!.innerHTML = '<svg><symbol id="md-icon-t-moremark"></symbol></svg>';
    ensureLocalMdLakexIconSprite();
    expect(document.querySelector("#md-icon-more-horizontal")).not.toBeNull();
    expect(document.querySelector("#md-icon-editor-fontsize")).not.toBeNull();
  });

  it("空选区不渲染；有选区时按 Lakex 浮栏顺序渲染", async () => {
    await withCrepe("hello world", async (crepe, view, editorRoot) => {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const hostRef = { current: editorRoot as HTMLDivElement | null };
      // 宿主在 jsdom 里默认是 0 矩形；浮栏定位会按编辑区夹取并隐藏滚出视口的选区，这里给一个可见矩形。
      Object.defineProperty(editorRoot, "getBoundingClientRect", { configurable: true, value: () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, x: 0, y: 0, toJSON: () => ({}) }) });
      const root = createRoot(host);
      const render = (v: number) => act(() => { root.render(<LocalMarkdownFloatingToolbar editor={crepe.editor} version={v} hostRef={hostRef} />); });
      render(0);
      expect(host.querySelector(".mdstudio-float-toolbar")).toBeNull();
      // jsdom 的 Selection/Range 不含 getBoundingClientRect，这里 stub 出有效矩形。
      const range = document.createRange();
      range.selectNodeContents(view.dom);
      Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ left: 100, top: 120, right: 180, bottom: 140, width: 80, height: 20, x: 100, y: 120, toJSON: () => ({}) }) });
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      render(1);
      const bar = host.querySelector(".mdstudio-float-toolbar");
      expect(bar).not.toBeNull();
      const labels = [...bar!.querySelectorAll<HTMLButtonElement>("button")].map((b) => b.getAttribute("aria-label"));
      expect(labels).toEqual(["清除格式", "正文/标题", "加粗", "斜体", "删除线", "下划线", "文字颜色", "选择文字颜色", "高亮", "选择高亮", "列表", "更多"]);
      act(() => root.unmount());
    });
  });

  it("拖选过程中不显示浮栏：pointerdown 期间隐藏，松开指针才出现（Lakex 同口径）", async () => {
    await withCrepe("hello world", async (crepe, view, editorRoot) => {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const hostRef = { current: editorRoot as HTMLDivElement | null };
      Object.defineProperty(editorRoot, "getBoundingClientRect", { configurable: true, value: () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, x: 0, y: 0, toJSON: () => ({}) }) });
      const root = createRoot(host);
      const render = (v: number) => act(() => { root.render(<LocalMarkdownFloatingToolbar editor={crepe.editor} version={v} hostRef={hostRef} />); });
      const range = document.createRange();
      range.selectNodeContents(view.dom);
      Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ left: 100, top: 120, right: 180, bottom: 140, width: 80, height: 20, x: 100, y: 120, toJSON: () => ({}) }) });
      render(0);
      // 指针按下开始拖选：即使此刻选区已非空（版本也推进），浮栏也不能提前出现。
      await act(async () => { editorRoot.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); });
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      render(1);
      expect(host.querySelector(".mdstudio-float-toolbar")).toBeNull();
      // 松开：endPress 触发重算，浮栏才出现。
      await act(async () => { document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true })); });
      expect(host.querySelector(".mdstudio-float-toolbar")).not.toBeNull();
      act(() => root.unmount());
    });
  });
  it("浮栏字号：收在「更多」里，当前值可见；选择 Lakex 档位写入 Markdown 并回显", async () => {
    await withCrepe("hello world", async (crepe, view, editorRoot) => {
      select(view, "world");
      const host = document.createElement("div");
      document.body.appendChild(host);
      const hostRef = { current: editorRoot as HTMLDivElement | null };
      Object.defineProperty(editorRoot, "getBoundingClientRect", { configurable: true, value: () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, x: 0, y: 0, toJSON: () => ({}) }) });
      const root = createRoot(host);
      const render = (v: number) => act(() => { root.render(<LocalMarkdownFloatingToolbar editor={crepe.editor} version={v} hostRef={hostRef} />); });
      const range = document.createRange();
      range.selectNodeContents(view.dom);
      Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ left: 100, top: 120, right: 180, bottom: 140, width: 80, height: 20, x: 100, y: 120, toJSON: () => ({}) }) });
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      render(0);
      const more = () => host.querySelector<HTMLButtonElement>('.mdstudio-float-toolbar [aria-label="更多"]')!;
      const sizeRow = () => document.querySelector<HTMLElement>('.mdstudio-toolbar-menu__item--sub[aria-label="字号"]')!;
      await act(async () => { more().click(); });
      expect(sizeRow().querySelector(".mdstudio-toolbar-menu__value")?.textContent).toBe("15px");
      await act(async () => { sizeRow().click(); });
      const option = [...document.querySelectorAll<HTMLElement>(".mdstudio-toolbar-menu__item")].find((el) => el.textContent?.trim() === "32px");
      expect(option).toBeTruthy();
      await act(async () => { option!.click(); });
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="font-size:32px">world</span>');
      select(view, "world");
      render(1);
      await act(async () => { more().click(); });
      expect(sizeRow().querySelector(".mdstudio-toolbar-menu__value")?.textContent).toBe("32px");
      act(() => root.unmount());
    });
  });

  it("浮栏菜单结构：正文/标题独立、列表三合一（无序第一位）、更多收字号/上下标/行内代码/引用/链接", async () => {
    await withCrepe("hello world", async (crepe, view, editorRoot) => {
      select(view, "world");
      const host = document.createElement("div");
      document.body.appendChild(host);
      const hostRef = { current: editorRoot as HTMLDivElement | null };
      Object.defineProperty(editorRoot, "getBoundingClientRect", { configurable: true, value: () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, x: 0, y: 0, toJSON: () => ({}) }) });
      const root = createRoot(host);
      const render = (v: number) => act(() => { root.render(<LocalMarkdownFloatingToolbar editor={crepe.editor} version={v} hostRef={hostRef} />); });
      const range = document.createRange();
      range.selectNodeContents(view.dom);
      Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ left: 100, top: 120, right: 180, bottom: 140, width: 80, height: 20, x: 100, y: 120, toJSON: () => ({}) }) });
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      render(0);
      const bar = () => host.querySelector(".mdstudio-float-toolbar")!;
      // 图标必须真正解析到 sprite 里的新符号（否则 HMR 旧 sprite 会让「更多」变成空白方块）。
      expect(bar().querySelector('.ne-icon[data-name="more-horizontal"]')?.innerHTML).toContain("#md-icon-more-horizontal");
      expect(document.querySelector("#md-icon-more-horizontal")).not.toBeNull();
      const menuLabels = (menu: string) => [...document.querySelectorAll<HTMLElement>(`.mdstudio-toolbar-menu[aria-label="${menu}"] .mdstudio-toolbar-menu__label`)].map((el) => el.textContent);
      // 正文/标题：独立下拉（7 项，与固定栏同序）
      await act(async () => { bar().querySelector<HTMLButtonElement>('[aria-label="正文/标题"]')!.click(); });
      expect(menuLabels("正文/标题")).toEqual(["正文", "标题1", "标题2", "标题3", "标题4", "标题5", "标题6"]);
      // 列表：三合一，无序第一位
      await act(async () => { bar().querySelector<HTMLButtonElement>('[aria-label="列表"]')!.click(); });
      expect(menuLabels("列表")).toEqual(["无序列表", "有序列表", "待办列表"]);
      // 更多：字号行（当前值）+ 上标/下标/行内代码 + 引用/链接
      await act(async () => { bar().querySelector<HTMLButtonElement>('[aria-label="更多"]')!.click(); });
      expect(menuLabels("更多")).toEqual(["字号", "上标", "下标", "行内代码", "引用", "链接"]);
      expect(document.querySelector('.mdstudio-toolbar-menu__item--sub[aria-label="字号"] .mdstudio-toolbar-menu__value')?.textContent).toBe("15px");
      expect(document.querySelector('.mdstudio-toolbar-menu__item--sub .ne-icon')?.innerHTML).toContain("#md-icon-editor-fontsize");
      // 上标走现有行内命令并关闭菜单
      const sup = [...document.querySelectorAll<HTMLElement>('.mdstudio-toolbar-menu[aria-label="更多"] .mdstudio-toolbar-menu__item')].find((el) => el.textContent?.includes("上标"))!;
      await act(async () => { sup.click(); });
      expect(crepe.getMarkdown().trim()).toBe("hello <sup>world</sup>");
      act(() => root.unmount());
    });
  });
  it("浮栏颜色反显：A 下划线 / 高亮条跟随当前生效色；打开时整组垫底，色板选中当前色", async () => {
    await withCrepe("hello world", async (crepe, view, editorRoot) => {
      select(view, "world");
      action(crepe, (c) => { applyTextColorAtSelection(c, "#096dd9"); });
      select(view, "world");
      action(crepe, (c) => { setHighlightAtSelection(c, "blue"); });
      select(view, "world");
      const host = document.createElement("div");
      document.body.appendChild(host);
      const hostRef = { current: editorRoot as HTMLDivElement | null };
      Object.defineProperty(editorRoot, "getBoundingClientRect", { configurable: true, value: () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, x: 0, y: 0, toJSON: () => ({}) }) });
      const root = createRoot(host);
      const render = (v: number) => act(() => { root.render(<LocalMarkdownFloatingToolbar editor={crepe.editor} version={v} hostRef={hostRef} />); });
      const range = document.createRange();
      range.selectNodeContents(view.dom);
      Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ left: 100, top: 120, right: 180, bottom: 140, width: 80, height: 20, x: 100, y: 120, toJSON: () => ({}) }) });
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      render(0);
      const bar = () => host.querySelector(".mdstudio-float-toolbar")!;
      expect(bar().querySelector("[data-color-glyph='text'] .mdstudio-color-glyph__tone")?.getAttribute("fill")).toBe("#096dd9");
      expect(bar().querySelector("[data-color-glyph='bg']")?.getAttribute("data-highlight")).toBe("blue");
      await act(async () => { bar().querySelector<HTMLButtonElement>('[aria-label="选择文字颜色"]')!.click(); });
      expect(bar().querySelector(".mdstudio-color-split--float.ne-ui-dropdown-open")).not.toBeNull();
      const textPalette = document.querySelector<HTMLElement>(".bt-color-palette")!;
      expect(textPalette.querySelector(".bt-color-row .bt-color-swatch.is-selected")?.getAttribute("aria-label")).toBe("颜色 #096DD9");
      await act(async () => { bar().querySelector<HTMLButtonElement>('[aria-label="选择高亮"]')!.click(); });
      const bgPalette = document.querySelector<HTMLElement>('.mdstudio-color-palette[aria-label="背景颜色"]')!;
      expect(bgPalette.querySelector(".mdstudio-color-swatch-btn[aria-pressed='true']")?.getAttribute("aria-label")).toBe("蓝色高亮");
      expect(bgPalette.querySelector(".mdstudio-color-swatch-btn[aria-pressed='true'] .mdstudio-color-option__swatch--highlight-blue")).not.toBeNull();
      act(() => root.unmount());
    });
  });
});
