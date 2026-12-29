// @vitest-environment jsdom
/**
 * 本地 Markdown 工具栏扩展（editorToolbar.ts）行为测试（261229）：
 * 用真实 Crepe/Milkdown 实例验证 TopBar 配置、历史命令、行内格式、六色高亮、Callout 选择器，
 * 以及 TopBar 真实渲染后的按钮/下拉交互（与生产同一套 buildTopBar）。
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Crepe, type CrepeConfig } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { QUICK_TEXT_COLORS } from "../../core/colorPalette";
import { calloutBlock } from "./calloutBlock";
import {
  LOCAL_MD_HIGHLIGHT_COLORS,
  LOCAL_MD_TEXT_COLORS,
  LOCAL_MD_TOOLBAR_ICONS,
  buildLocalMarkdownToolbar,
  buildLocalMarkdownTopBar,
} from "./editorToolbar";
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

const EDITOR_FEATURES = {
  [Crepe.Feature.TopBar]: true,
  [Crepe.Feature.Cursor]: false,
  [Crepe.Feature.Mermaid]: false,
  [Crepe.Feature.AI]: false,
  [Crepe.Feature.Mdx]: false,
};

beforeAll(() => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  if (!document.elementFromPoint) document.elementFromPoint = () => null;
  Object.defineProperty(Element.prototype, "getClientRects", { configurable: true, value: () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) });
  Object.defineProperty(Element.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) }) });
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: () => {} });
});

afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

/* -------------------------------------------------------------------------- */
/* 测试辅助：模拟 Crepe GroupBuilder（只用 getGroup / addItem）                     */
/* -------------------------------------------------------------------------- */

interface FakeItem { key: string; icon: string; label?: string; active: (ctx: never) => boolean; disabled?: (ctx: never) => boolean; onRun?: (ctx: never) => void; selector?: { activeLabel: (ctx: never) => string; options: { label: string; onSelect: (ctx: never) => void }[] } }
interface FakeGroup { key: string; label: string; items: FakeItem[] }

class FakeGroupBuilder {
  readonly groups = new Map<string, FakeGroup>();
  constructor(seed: readonly string[]) { for (const key of seed) this.addGroup(key, key); }
  addGroup(key: string, label: string) {
    const group: FakeGroup = { key, label, items: [] };
    this.groups.set(key, group);
    return this.api(key);
  }
  getGroup(key: string) {
    if (!this.groups.has(key)) throw new Error("missing group: " + key);
    return this.api(key);
  }
  private api(key: string) {
    const builder = this;
    return {
      group: builder.groups.get(key)!,
      addItem(itemKey: string, item: Omit<FakeItem, "key">) {
        builder.groups.get(key)!.items.push({ ...item, key: itemKey } as FakeItem);
        return this;
      },
      clear() { builder.groups.get(key)!.items = []; return this; },
    };
  }
  build() { return [...this.groups.values()]; }
}

const TOPBAR_GROUPS = ["heading", "formatting", "list", "insert", "block", "more"] as const;
const TOOLBAR_GROUPS = ["formatting", "function"] as const;

function topBarItems(): FakeGroupBuilder {
  const builder = new FakeGroupBuilder(TOPBAR_GROUPS);
  buildLocalMarkdownTopBar(builder as never);
  return builder;
}

function toolbarItems(): FakeGroupBuilder {
  const builder = new FakeGroupBuilder(TOOLBAR_GROUPS);
  buildLocalMarkdownToolbar(builder as never);
  return builder;
}

function itemOf(builder: FakeGroupBuilder, groupKey: string, key: string): FakeItem {
  const item = builder.groups.get(groupKey)!.items.find((entry) => entry.key === key);
  if (!item) throw new Error("missing item: " + groupKey + "/" + key);
  return item;
}

interface WithEditorOptions {
  features?: CrepeConfig["features"];
  featureConfigs?: CrepeConfig["featureConfigs"];
}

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
    featureConfigs: options.featureConfigs,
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

function select(view: EditorView, needle: string): void {
  const at = view.state.doc.textContent.indexOf(needle);
  if (at < 0) throw new Error("needle not found: " + needle);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1 + at, 1 + at + needle.length)));
}

function action<T>(crepe: Crepe, fn: (ctx: never) => T): T {
  return crepe.editor.action((ctx) => fn(ctx as never));
}

function selectOption(item: FakeItem, label: string) {
  const option = item.selector?.options.find((entry) => entry.label === label);
  if (!option) throw new Error("missing option: " + label + " in " + item.key);
  return option;
}

/* -------------------------------------------------------------------------- */
/* 配置结构 / 色板                                                              */
/* -------------------------------------------------------------------------- */

describe("工具栏扩展：配置结构与色板", () => {
  it("字色取自 Lakex 统一字色快捷行，高亮为 Obsidian 原生六色", () => {
    expect(LOCAL_MD_TEXT_COLORS.map((item) => item.color)).toEqual([...QUICK_TEXT_COLORS]);
    expect(LOCAL_MD_TEXT_COLORS.map((item) => item.label)).toEqual(["灰色", "红色", "琥珀色", "绿色", "蓝色"]);
    expect(LOCAL_MD_HIGHLIGHT_COLORS.map((item) => item.id)).toEqual(["red", "orange", "yellow", "green", "blue", "purple"]);
    expect(LOCAL_MD_HIGHLIGHT_COLORS.map((item) => item.label)).toEqual(["红色高亮", "橙色高亮", "黄色高亮", "绿色高亮", "蓝色高亮", "紫色高亮"]);
    expect(LOCAL_MD_HIGHLIGHT_COLORS.map((item) => item.emoji)).toEqual(["🔴", "🟠", "🟡", "🟢", "🔵", "🟣"]);
    for (const icon of Object.values(LOCAL_MD_TOOLBAR_ICONS)) expect(icon).toContain("stroke-width=\"1.75\"");
  });

  it("TopBar 追加：撤销重做、下划线/上下标/文字颜色/高亮、高亮块；浮栏追加下划线与高亮", () => {
    const top = topBarItems();
    expect(top.groups.get("heading")!.items.map((i) => i.key)).toEqual(["undo", "redo"]);
    expect(top.groups.get("formatting")!.items.map((i) => i.key)).toEqual([
      "underline", "superscript", "subscript", "text-color", "highlight",
    ]);
    expect(top.groups.get("insert")!.items.map((i) => i.key)).toEqual(["callout"]);
    const textColor = itemOf(top, "formatting", "text-color");
    expect(textColor.selector!.options.map((o) => o.label)).toEqual(["默认颜色", "灰色", "红色", "琥珀色", "绿色", "蓝色"]);
    const highlight = itemOf(top, "formatting", "highlight");
    expect(highlight.selector!.options.map((o) => o.label)).toEqual([
      "默认高亮", "红色高亮", "橙色高亮", "黄色高亮", "绿色高亮", "蓝色高亮", "紫色高亮", "清除高亮",
    ]);
    const callout = itemOf(top, "insert", "callout");
    expect(callout.selector!.options.map((o) => o.label)).toContain("笔记");
    expect(callout.selector!.options.map((o) => o.label)).toContain("警告");
    expect(callout.selector!.options.map((o) => o.label)).toContain("移除高亮块");
    const toolbar = toolbarItems();
    expect(toolbar.groups.get("formatting")!.items.map((i) => i.key)).toEqual(["underline", "highlight"]);
  });
});

/* -------------------------------------------------------------------------- */
/* 命令行为（真实 Milkdown 编辑器）                                              */
/* -------------------------------------------------------------------------- */

describe("工具栏扩展：真实编辑器命令", () => {
  it("下划线 / 上标 / 下标：空选区与选区均可切换，落盘为 <u>/<sup>/<sub>", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      const top = topBarItems();
      select(view, "world");
      action(crepe, (ctx) => itemOf(top, "formatting", "underline").onRun!(ctx));
      expect(crepe.getMarkdown().trim()).toBe("hello <u>world</u>");
      expect(action(crepe, (ctx) => itemOf(top, "formatting", "underline").active(ctx))).toBe(true);
      action(crepe, (ctx) => itemOf(top, "formatting", "superscript").onRun!(ctx));
      // mark 优先级：下划线(40) 在 上标(45) 外层，输出 <u><sup>…</sup></u>。
      expect(crepe.getMarkdown().trim()).toBe("hello <u><sup>world</sup></u>");
      action(crepe, (ctx) => itemOf(top, "formatting", "superscript").onRun!(ctx));
      action(crepe, (ctx) => itemOf(top, "formatting", "subscript").onRun!(ctx));
      expect(crepe.getMarkdown().trim()).toBe("hello <u><sub>world</sub></u>");
    });
  });

  it("文字颜色：选色写入 <span style=color>，再次选色替换，默认颜色清除", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      const top = topBarItems();
      const item = itemOf(top, "formatting", "text-color");
      select(view, "world");
      action(crepe, (ctx) => selectOption(item, "红色").onSelect(ctx));
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="color:#ff4d4f">world</span>');
      expect(action(crepe, (ctx) => item.selector!.activeLabel(ctx))).toBe("红色");
      expect(action(crepe, (ctx) => item.active(ctx))).toBe(true);
      action(crepe, (ctx) => selectOption(item, "蓝色").onSelect(ctx));
      expect(crepe.getMarkdown().trim()).toBe('hello <span style="color:#096dd9">world</span>');
      action(crepe, (ctx) => selectOption(item, "默认颜色").onSelect(ctx));
      expect(crepe.getMarkdown().trim()).toBe("hello world");
      expect(action(crepe, (ctx) => item.selector!.activeLabel(ctx))).toBe("文字颜色");
    });
  });

  it("高亮：默认高亮 / 六色高亮 / 清除，落盘为 Obsidian ==…== 语法", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      const top = topBarItems();
      const item = itemOf(top, "formatting", "highlight");
      select(view, "world");
      action(crepe, (ctx) => selectOption(item, "蓝色高亮").onSelect(ctx));
      expect(crepe.getMarkdown().trim()).toBe("hello ==🔵world==");
      expect(action(crepe, (ctx) => item.selector!.activeLabel(ctx))).toBe("蓝色高亮");
      action(crepe, (ctx) => selectOption(item, "默认高亮").onSelect(ctx));
      expect(crepe.getMarkdown().trim()).toBe("hello ==world==");
      expect(action(crepe, (ctx) => item.selector!.activeLabel(ctx))).toBe("高亮");
      action(crepe, (ctx) => selectOption(item, "清除高亮").onSelect(ctx));
      expect(crepe.getMarkdown().trim()).toBe("hello world");
      expect(action(crepe, (ctx) => item.active(ctx))).toBe(false);
    });
  });

  it("高亮块：把所选块包成 Callout、改类型、移除；普通引用不受影响", async () => {
    await withCrepe("第一段\n\n第二段", async (crepe, view) => {
      const top = topBarItems();
      const item = itemOf(top, "insert", "callout");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, view.state.doc.content.size - 1)));
      expect(action(crepe, (ctx) => item.selector!.activeLabel(ctx))).toBe("高亮块");
      action(crepe, (ctx) => selectOption(item, "警告").onSelect(ctx));
      let md = crepe.getMarkdown();
      expect(md).toContain("> [!warning]");
      expect(md).toContain("第一段");
      expect(md).toContain("第二段");
      expect(action(crepe, (ctx) => item.selector!.activeLabel(ctx))).toBe("警告高亮块");
      action(crepe, (ctx) => selectOption(item, "提示").onSelect(ctx));
      md = crepe.getMarkdown();
      expect(md).toContain("> [!tip]");
      expect(md).not.toContain("[!warning]");
      action(crepe, (ctx) => selectOption(item, "移除高亮块").onSelect(ctx));
      md = crepe.getMarkdown();
      expect(md).not.toContain("[!");
      expect(md).toContain("第一段");
      expect(md).toContain("第二段");
    });
  });

  it("撤销 / 重做：按钮可用性跟随历史栈，执行后文档回退与重放", async () => {
    await withCrepe("hello world", async (crepe, view) => {
      const top = topBarItems();
      const undo = itemOf(top, "heading", "undo");
      const redo = itemOf(top, "heading", "redo");
      expect(action(crepe, (ctx) => undo.disabled!(ctx))).toBe(true);
      expect(action(crepe, (ctx) => redo.disabled!(ctx))).toBe(true);
      select(view, "world");
      action(crepe, (ctx) => itemOf(top, "formatting", "underline").onRun!(ctx));
      expect(action(crepe, (ctx) => undo.disabled!(ctx))).toBe(false);
      action(crepe, (ctx) => undo.onRun!(ctx));
      expect(crepe.getMarkdown().trim()).toBe("hello world");
      expect(action(crepe, (ctx) => redo.disabled!(ctx))).toBe(false);
      action(crepe, (ctx) => redo.onRun!(ctx));
      expect(crepe.getMarkdown().trim()).toBe("hello <u>world</u>");
    });
  });

  it("前端属性/frontmatter 内禁用行内格式与高亮块，避免改写 YAML", async () => {
    await withCrepe(
      "---\ntitle: 测试\n---\n\n正文",
      async (crepe, view) => {
        const top = topBarItems();
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0)));
        expect(action(crepe, (ctx) => itemOf(top, "formatting", "underline").disabled!(ctx))).toBe(true);
        expect(action(crepe, (ctx) => itemOf(top, "formatting", "text-color").disabled!(ctx))).toBe(true);
        expect(action(crepe, (ctx) => itemOf(top, "formatting", "highlight").disabled!(ctx))).toBe(true);
        expect(action(crepe, (ctx) => itemOf(top, "insert", "callout").disabled!(ctx))).toBe(true);
      },
      { features: { ...ALL_FEATURES_OFF, [Crepe.Feature.Frontmatter]: true } },
    );
  });
});

/* -------------------------------------------------------------------------- */
/* TopBar 实际渲染与点击（生产同一套 buildTopBar）                                */
/* -------------------------------------------------------------------------- */

function press(el: Element): void {
  el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
}

describe("工具栏扩展：TopBar 真实渲染与点击", () => {
  it("渲染新增按钮/下拉，点击下划线与蓝色高亮后写回 Markdown", async () => {
    await withCrepe(
      "hello world",
      async (crepe, view, root) => {
        for (const key of ["undo", "redo", "underline", "superscript", "subscript"]) {
          expect(root.querySelector('[data-top-bar-item="' + key + '"]')).not.toBeNull();
        }
        const labels = [...root.querySelectorAll(".top-bar-heading-label")].map((el) => el.textContent);
        expect(labels).toContain("文字颜色");
        expect(labels).toContain("高亮");
        expect(labels).toContain("高亮块");

        select(view, "world");
        press(root.querySelector('[data-top-bar-item="underline"]')!);
        expect(crepe.getMarkdown().trim()).toBe("hello <u>world</u>");

        const highlightSelector = [...root.querySelectorAll(".top-bar-heading-selector")].find((el) => el.textContent?.includes("高亮"))!;
        press(highlightSelector.querySelector(".top-bar-heading-button")!);
        await Promise.resolve();
        const option = [...root.querySelectorAll(".top-bar-heading-option")].find((el) => el.textContent === "蓝色高亮")!;
        press(option);
        await Promise.resolve();
        expect(crepe.getMarkdown().trim()).toBe("hello <u>==🔵world==</u>");
      },
      {
        features: EDITOR_FEATURES,
        featureConfigs: { [Crepe.Feature.TopBar]: { buildTopBar: buildLocalMarkdownTopBar } },
      },
    );
  });
});
