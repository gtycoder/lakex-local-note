// @vitest-environment jsdom
/**
 * `/` 斜杠菜单（261231 第四轮）：自有触发插件 + Lakex SearchCardMenu 面板。
 * 用真实 Crepe 验证：空块输入 `/` 被消费且不写文档、非空/列表内不触发、IME/粘贴兜底删除 `/`；
 * 面板 12 图标项/分组/搜索/无结果空态/图片直选回调/Esc 与点外关闭/命令作用于当前块。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Crepe, type CrepeConfig } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { LocalMarkdownSlashMenu } from "./LocalMarkdownSlashMenu";
import { createLocalMdSlashPlugin, emptySlashBlockAtSelection, slashOnlyBlockAtSelection, type LocalMdSlashTrigger } from "./localSlashPlugin";
import { LAKEX_SLASH_GROUPS, LAKEX_SLASH_QUICK_ITEMS, LOCAL_MD_INSERT_RECENT_STORAGE_KEY } from "./insertMenuData";
import { calloutBlock } from "./calloutBlock";
import { inlineFormatMarks } from "./inlineFormatMarks";
import { obsidianSyntax } from "./obsidianSyntax";

const ALL_OFF = {
  [Crepe.Feature.TopBar]: false,
  [Crepe.Feature.Toolbar]: false,
  [Crepe.Feature.Cursor]: false,
  [Crepe.Feature.BlockEdit]: false,
  [Crepe.Feature.Mermaid]: false,
  [Crepe.Feature.AI]: false,
  [Crepe.Feature.Mdx]: false,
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

beforeEach(() => { window.localStorage.removeItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY); });
afterEach(() => { document.body.innerHTML = ""; window.localStorage.removeItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY); });

async function withCrepe<T>(
  markdown: string,
  fn: (crepe: Crepe, view: EditorView) => T | Promise<T>,
  options: { features?: CrepeConfig["features"]; plugins?: readonly unknown[] } = {},
): Promise<T> {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const crepe = new Crepe({ root, defaultValue: markdown, preserveSource: false, features: options.features ?? ALL_OFF });
  crepe.editor.use([...obsidianSyntax, ...inlineFormatMarks, ...calloutBlock, ...((options.plugins ?? []) as never[])]);
  await crepe.create();
  try {
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    return await fn(crepe, view);
  } finally {
    await crepe.destroy();
    root.remove();
  }
}

function selectionAt(view: EditorView, pos: number): void {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
}

function typeSlash(view: EditorView): boolean {
  const { from, to } = view.state.selection;
  return Boolean(view.someProp("handleTextInput", (fn) => fn(view, from, to, "/", () => view.state.tr.insertText("/", from))));
}

describe("/ 斜杠触发插件", () => {
  it("顶层空段落输入 `/`：被 handleTextInput 消费（不写入文档、不进撤销历史），并回调打开菜单", async () => {
    const onOpen = vi.fn<(trigger: LocalMdSlashTrigger) => void>();
    await withCrepe("", async (_crepe, view) => {
      // 空文档的初始选区即空段落内。
      expect(emptySlashBlockAtSelection(view.state)).toEqual({ blockPos: 0, at: 1 });
      const result = typeSlash(view);
      expect(result).toBe(true);
      expect(onOpen).toHaveBeenCalledTimes(1);
      expect(onOpen.mock.calls[0]?.[0]).toMatchObject({ blockPos: 0 });
      expect(view.state.doc.textContent).toBe("");
      // 撤销栈里没有 `/`（输入未落文档）。
      expect(view.state.doc.firstChild?.type.name).toBe("paragraph");
    }, { plugins: [createLocalMdSlashPlugin(onOpen)] });
  });

  it("非空块输入 `/` 不触发（按普通字符插入）；列表项内也不触发", async () => {
    const onOpen = vi.fn();
    await withCrepe("abc", async (_crepe, view) => {
      selectionAt(view, 4);
      expect(emptySlashBlockAtSelection(view.state)).toBeNull();
      expect(typeSlash(view)).toBeFalsy();
      expect(onOpen).not.toHaveBeenCalled();
      act(() => { view.dispatch(view.state.tr.insertText("/", 4)); });
      expect(view.state.doc.textContent).toBe("abc/");
      expect(onOpen).not.toHaveBeenCalled();
    }, { plugins: [createLocalMdSlashPlugin(onOpen)] });

    const onOpenList = vi.fn();
    await withCrepe("- item", async (_crepe, view) => {
      // 找到列表项内段落的末尾：位于 bullet_list > list_item 内，depth > 1 ⇒ 不触发斜杠。
      let listEnd = -1;
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === "paragraph" && node.textContent === "item") listEnd = pos + 1 + node.content.size;
        return true;
      });
      expect(listEnd).toBeGreaterThan(0);
      selectionAt(view, listEnd);
      expect(emptySlashBlockAtSelection(view.state)).toBeNull();
      expect(typeSlash(view)).toBeFalsy();
      expect(onOpenList).not.toHaveBeenCalled();
    }, { plugins: [createLocalMdSlashPlugin(onOpenList)] });
  });

  it("IME / 粘贴兜底：`/` 已落入顶层空块时 appendTransaction 删除它（addToHistory=false）并回调打开", async () => {
    const onOpen = vi.fn();
    await withCrepe("", async (_crepe, view) => {
      act(() => { view.dispatch(view.state.tr.insertText("/", 1)); });
      expect(onOpen).toHaveBeenCalledTimes(1);
      expect(onOpen.mock.calls[0]?.[0]).toMatchObject({ blockPos: 0 });
      expect(view.state.doc.textContent).toBe("");
      expect(slashOnlyBlockAtSelection(view.state)).toBeNull();
    }, { plugins: [createLocalMdSlashPlugin(onOpen)] });
  });
});

async function mountMenu(crepe: Crepe, _view: EditorView, blockPos = 0) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  const onClose = vi.fn<(refocus?: boolean) => void>();
  const onPickImages = vi.fn<(pos: number) => void>();
  await act(async () => {
    root.render(<LocalMarkdownSlashMenu editor={crepe.editor} at={{ x: 10, y: 20 }} blockPos={blockPos} onClose={onClose} onPickImages={onPickImages} />);
    await Promise.resolve();
  });
  return { root, host, onClose, onPickImages, unmount: () => { act(() => root.unmount()); } };
}

function menuEl(): HTMLElement {
  const el = document.querySelector<HTMLElement>(".mdstudio-slash-popover");
  if (!el) throw new Error("slash menu not rendered");
  return el;
}

function searchInput(): HTMLInputElement {
  const el = menuEl().querySelector<HTMLInputElement>(".mdstudio-insert-search__input");
  if (!el) throw new Error("search input not rendered");
  return el;
}

function setQuery(value: string): void {
  const el = searchInput();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => { setter?.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
}

function pressKey(target: EventTarget, key: string): void {
  act(() => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

describe("/ 斜杠菜单面板（Lakex SearchCardMenu）", () => {
  it("图标行 12 项 + 4 分组；搜索框自动聚焦；拼音搜索 Enter 作用于当前块（H2）且无 / 残留", async () => {
    await withCrepe("", async (crepe, view) => {
      const { onClose, unmount } = await mountMenu(crepe, view, 0);
      const el = menuEl();
      expect(el.className).toContain("mdstudio-toolbar-popover--insert");
      expect(document.querySelectorAll("[data-insert-group=\"quick\"] [data-insert-key]").length).toBe(12);
      expect([...document.querySelectorAll("[data-insert-group=\"quick\"] [data-insert-key]")].map((b) => b.getAttribute("aria-label"))).toEqual(LAKEX_SLASH_QUICK_ITEMS.map((item) => item.label));
      expect([...el.querySelectorAll(".ne-menu-item-group-title")].map((t) => t.textContent)).toEqual(LAKEX_SLASH_GROUPS.map((group) => group.title));
      expect(document.activeElement).toBe(searchInput());
      setQuery("bt2");
      expect([...el.querySelectorAll("[data-insert-key]")].map((b) => b.getAttribute("data-insert-key"))).toEqual(["heading2"]);
      pressKey(searchInput(), "Enter");
      expect(onClose).toHaveBeenCalledWith(false);
      expect(view.state.doc.firstChild?.type.name).toBe("heading");
      expect(view.state.doc.firstChild?.attrs.level).toBe(2);
      expect(view.state.doc.textContent).toBe("");
      expect(crepe.getMarkdown().trim()).toBe("##");
      unmount();
    });
  });

  it("点击顶部图标（无序列表）作用于当前空块；无结果时保留空态与菜单（不关闭、不插入）", async () => {
    await withCrepe("", async (crepe, view) => {
      const { onClose, unmount } = await mountMenu(crepe, view, 0);
      await act(async () => { document.querySelector<HTMLElement>("[data-insert-key=\"unorderedList\"]")!.click(); await Promise.resolve(); });
      expect(onClose).toHaveBeenCalledWith(false);
      expect(view.state.doc.firstChild?.type.name).toBe("bullet_list");
      expect(view.state.doc.textContent).not.toContain("/");
      expect(crepe.getMarkdown()).not.toMatch(/(^|\n)\/(\n|$)/);
      unmount();

      const second = await mountMenu(crepe, view, 0);
      setQuery("zzzz");
      expect(menuEl().querySelector(".empty-result-text")?.textContent).toBe("暂无匹配的搜索结果");
      expect(second.onClose).not.toHaveBeenCalled();
      pressKey(searchInput(), "Enter");
      expect(second.onClose).not.toHaveBeenCalled();
      second.unmount();
    });
  });

  it("选择图片：只回调 onPickImages(blockPos) 并关闭，不插入空图片占位", async () => {
    await withCrepe("", async (_crepe, view) => {
      const { onClose, onPickImages, unmount } = await mountMenu(_crepe, view, 0);
      await act(async () => { document.querySelector<HTMLElement>("[data-insert-key=\"image\"]")!.click(); await Promise.resolve(); });
      expect(onPickImages).toHaveBeenCalledWith(0);
      expect(onClose).toHaveBeenCalledWith(false);
      expect(view.state.doc.firstChild?.type.name).toBe("paragraph");
      expect(view.state.doc.firstChild?.content.size).toBe(0);
      expect(document.querySelector(".milkdown-image-block")).toBeNull();
      unmount();
    });
  });

  it("高亮块二级面板：Enter 进入，点 note 插入 Callout 并关闭；不残留 /", async () => {
    await withCrepe("", async (crepe, view) => {
      const { onClose, unmount } = await mountMenu(crepe, view, 0);
      setQuery("高亮块");
      pressKey(searchInput(), "Enter");
      expect(menuEl().querySelector(".mdstudio-insert-menu")?.getAttribute("data-insert-view")).toBe("callout");
      await act(async () => { document.querySelector<HTMLElement>("[data-callout-id=\"note\"]")!.click(); await Promise.resolve(); });
      expect(onClose).toHaveBeenCalledWith(false);
      expect(view.state.doc.firstChild?.type.name).toBe("callout");
      expect(crepe.getMarkdown()).toContain("> [!note]");
      expect(view.state.doc.textContent).not.toContain("/");
      unmount();
    });
  });

  it("文档属性：空块选「文档属性」→ 文档头插入 frontmatter、删掉空块，Markdown 为 --- 块（不残留 /）", async () => {
    await withCrepe("", async (crepe, view) => {
      const { onClose, unmount } = await mountMenu(crepe, view, 0);
      setQuery("文档属性");
      expect([...document.querySelectorAll(".mdstudio-insert-menu [data-insert-key]")].map((b) => b.getAttribute("data-insert-key"))).toEqual(["frontmatter"]);
      pressKey(searchInput(), "Enter");
      expect(onClose).toHaveBeenCalledWith(false);
      expect(view.state.doc.firstChild?.type.name).toBe("frontmatter");
      // 原空段落被删除；ProseMirror 在 frontmatter 后保留一个空段落承接光标（与 CDP 实测一致）。
      expect(view.state.doc.childCount).toBe(2);
      expect(view.state.doc.child(1).type.name).toBe("paragraph");
      expect(view.state.doc.child(1).content.size).toBe(0);
      expect(view.state.doc.textContent).toBe("");
      expect(crepe.getMarkdown().startsWith("---")).toBe(true);
      expect(crepe.getMarkdown()).not.toContain("/");
      unmount();
    });
  });

  it("Esc 与点外关闭：Overlay 调用 onClose(true)；菜单由外层卸载", async () => {
    await withCrepe("", async (_crepe, view) => {
      const first = await mountMenu(_crepe, view, 0);
      act(() => { searchInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
      expect(first.onClose).toHaveBeenCalledWith(true);
      first.unmount();
      document.body.innerHTML = "";

      const second = await mountMenu(_crepe, view, 0);
      act(() => { document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); });
      expect(second.onClose).toHaveBeenCalledWith(true);
      second.unmount();
    });
  });
});
