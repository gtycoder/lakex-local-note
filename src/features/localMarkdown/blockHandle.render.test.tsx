// @vitest-environment jsdom
/**
 * 块菜单（LocalMarkdownBlockMenu）渲染与点击测试（261229）：
 * 转化为网格 / 在下方添加 / 创建副本 / 删除 / 空块 + / 高亮块二级面板 / Esc 关闭。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Crepe, type CrepeConfig } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { calloutBlock } from "./calloutBlock";
import { inlineFormatMarks } from "./inlineFormatMarks";
import { obsidianSyntax } from "./obsidianSyntax";
import { LocalMarkdownBlockMenu, type BlockMenuCloseReason } from "./LocalMarkdownBlockHandle";
import type { LocalMdImageInsertTarget } from "./localImageInsert";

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

afterEach(() => { document.body.innerHTML = ""; });

function topBlocks(view: EditorView): { pos: number; node: ProseNode }[] {
  const out: { pos: number; node: ProseNode }[] = [];
  view.state.doc.forEach((node, pos) => out.push({ pos, node }));
  return out;
}

async function withCrepe<T>(markdown: string, fn: (crepe: Crepe, view: EditorView) => T | Promise<T>, options: { features?: CrepeConfig["features"] } = {}): Promise<T> {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const crepe = new Crepe({ root, defaultValue: markdown, preserveSource: false, features: options.features ?? ALL_OFF });
  crepe.editor.use([...obsidianSyntax, ...inlineFormatMarks, ...calloutBlock]);
  await crepe.create();
  try {
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    return await fn(crepe, view);
  } finally {
    await crepe.destroy();
    root.remove();
  }
}

function mountMenu(crepe: Crepe, view: EditorView, initialView: "block" | "insert", blockIndex = 0, options: { onPickImages?: (target: LocalMdImageInsertTarget) => void } = {}) {
  const block = topBlocks(view)[blockIndex];
  const host = document.createElement("div");
  document.body.appendChild(host);
  const anchor = document.createElement("button");
  anchor.type = "button";
  anchor.textContent = "handle";
  document.body.appendChild(anchor);
  const root: Root = createRoot(host);
  const closes: BlockMenuCloseReason[] = [];
  act(() => {
    root.render(
      <LocalMarkdownBlockMenu
        ctx={crepe.editor.ctx}
        blockPos={block.pos}
        blockNode={block.node}
        anchor={anchor}
        initialView={initialView}
        onPickImages={options.onPickImages}
        onClose={(reason) => closes.push(reason)}
      />,
    );
  });
  return { root, closes, block, unmount: () => { act(() => root.unmount()); anchor.remove(); } };
}

function menu(): HTMLElement {
  const el = document.body.querySelector<HTMLElement>(".mdstudio-block-menu");
  if (!el) throw new Error("block menu not rendered");
  return el;
}

function click(el: Element): void {
  act(() => { (el as HTMLElement).click(); });
}

describe("块菜单渲染与动作", () => {
  it("图片 picker-first：空块 + 替换、在下方添加插到块后；只回调 onPickImages，不先插空图片块（261231 第四轮）", async () => {
    // 空块 +（initialView=insert）：图片 = replace 当前空块。
    await withCrepe("", async (crepe, view) => {
      const onPickImages = vi.fn();
      const { closes, unmount } = mountMenu(crepe, view, "insert", 0, { onPickImages });
      click(document.querySelector<HTMLButtonElement>(".mdstudio-block-menu button[aria-label='图片']")!);
      expect(onPickImages).toHaveBeenCalledWith({ mode: "replace", pos: 0 });
      expect(closes).toEqual(["action"]);
      expect(view.state.doc.firstChild?.type.name).toBe("paragraph");
      expect(view.state.doc.firstChild?.content.size).toBe(0);
      expect(document.querySelector(".milkdown-image-block")).toBeNull();
      unmount();
    });
    // 非空块 → 在下方添加 → 图片 = below 当前块；正文保持不动。
    await withCrepe("hello", async (crepe, view) => {
      const onPickImages = vi.fn();
      const { closes, unmount } = mountMenu(crepe, view, "block", 0, { onPickImages });
      click([...document.querySelectorAll<HTMLButtonElement>(".mdstudio-block-menu .mdstudio-toolbar-menu__item")].find((b) => (b.textContent || "").includes("在下方添加"))!);
      click(document.querySelector<HTMLButtonElement>(".mdstudio-block-menu button[aria-label='图片']")!);
      expect(onPickImages).toHaveBeenCalledWith({ mode: "below", pos: 0 });
      expect(closes).toEqual(["action"]);
      expect(view.state.doc.firstChild?.textContent).toBe("hello");
      expect(view.state.doc.childCount).toBe(1);
      unmount();
    });
  });

  it("普通块：转化为 12 项（当前项 selected）+ 在下方添加/创建副本/删除", async () => {
    await withCrepe("hello", async (crepe, view) => {
      const { unmount } = mountMenu(crepe, view, "block");
      const root = menu();
      expect(root.getAttribute("role")).toBe("menu");
      expect(root.getAttribute("aria-label")).toBe("块操作");
      expect(root.querySelector(".mdstudio-block-menu__heading")?.textContent).toBe("转换为");
      const turns = [...root.querySelectorAll<HTMLButtonElement>(".mdstudio-block-turn__btn")];
      expect(turns.map((b) => b.getAttribute("aria-label"))).toEqual([
        "正文", "标题1", "标题2", "标题3", "标题4", "标题5", "标题6",
        "有序列表", "无序列表", "待办列表", "代码块", "引用",
      ]);
      expect(turns.find((b) => b.classList.contains("is-active"))?.getAttribute("aria-label")).toBe("正文");
      expect(turns.filter((b) => b.getAttribute("role") === "menuitemradio").length).toBe(12);
      expect([...root.querySelectorAll(".mdstudio-block-menu__row")].map((b) => b.textContent?.trim())).toEqual([
        "在下方添加", "创建副本", "删除",
      ]);
      unmount();
    });
  });

  it("点击标题2：单事务转化为 H2，onClose('action')", async () => {
    await withCrepe("hello", async (crepe, view) => {
      const { unmount, closes } = mountMenu(crepe, view, "block");
      click(menu().querySelector<HTMLButtonElement>('.mdstudio-block-turn__btn[aria-label="标题2"]')!);
      expect(crepe.getMarkdown().trim()).toBe("## hello");
      expect(closes).toEqual(["action"]);
      unmount();
    });
  });

  it("点击待办列表：无序列表转待办；active 状态随块类型读取", async () => {
    await withCrepe("- a\n- b", async (crepe, view) => {
      const { unmount, closes } = mountMenu(crepe, view, "block");
      const root = menu();
      expect(root.querySelector('.mdstudio-block-turn__btn[aria-label="无序列表"]')?.classList.contains("is-active")).toBe(true);
      click(root.querySelector<HTMLButtonElement>('.mdstudio-block-turn__btn[aria-label="待办列表"]')!);
      expect(crepe.getMarkdown()).toMatch(/\[ \] a/);
      expect(crepe.getMarkdown()).toMatch(/\[ \] b/);
      expect(closes).toEqual(["action"]);
      unmount();
    });
  });

  it("创建副本与删除：动作落到当前块，onClose('action')", async () => {
    await withCrepe("hello", async (crepe, view) => {
      const first = mountMenu(crepe, view, "block");
      click(menu().querySelectorAll<HTMLButtonElement>(".mdstudio-block-menu__row")[1]!);
      expect(topBlocks(view)).toHaveLength(2);
      expect(first.closes).toEqual(["action"]);
      act(() => first.root.unmount());
      first.unmount();
    });
    await withCrepe("hello", async (crepe, view) => {
      const { unmount, closes } = mountMenu(crepe, view, "block");
      click(menu().querySelectorAll<HTMLButtonElement>(".mdstudio-block-menu__row")[2]!);
      expect(topBlocks(view)).toHaveLength(1);
      expect(topBlocks(view)[0].node.content.size).toBe(0);
      expect(crepe.getMarkdown().trim()).toBe("");
      expect(closes).toEqual(["action"]);
      unmount();
    });
  });

  it("在下方添加：进入插入面板，点标题3 在块后插入空标题", async () => {
    await withCrepe("hello", async (crepe, view) => {
      const { unmount, closes } = mountMenu(crepe, view, "block");
      click([...menu().querySelectorAll<HTMLButtonElement>(".mdstudio-block-menu__row")].find((b) => b.textContent?.includes("在下方添加"))!);
      const root = menu();
      expect(root.querySelector(".mdstudio-insert-back")?.textContent).toBe("← 在下方添加");
      expect([...root.querySelectorAll(".mdstudio-block-insert-quick .mdstudio-insert-quick__btn")].map((b) => b.getAttribute("aria-label"))).toEqual([
        "正文", "标题1", "标题2", "标题3", "标题4", "标题5", "标题6", "无序列表", "有序列表", "待办列表",
      ]);
      expect([...root.querySelectorAll(".ne-ui-card-menu-group-title")].map((e) => e.textContent)).toEqual(["基础", "布局", "编程"]);
      click(root.querySelector<HTMLButtonElement>('.mdstudio-block-insert-quick .mdstudio-insert-quick__btn[aria-label="标题3"]')!);
      const blocks = topBlocks(view);
      expect(blocks.map((b) => b.node.type.name)).toEqual(["paragraph", "heading"]);
      expect(blocks[1].node.attrs.level).toBe(3);
      expect(closes).toEqual(["action"]);
      unmount();
    });
  });

  it("高亮块二级面板：选择「提示」在下方插入 tip Callout", async () => {
    await withCrepe("hello", async (crepe, view) => {
      const { unmount, closes } = mountMenu(crepe, view, "block");
      click([...menu().querySelectorAll<HTMLButtonElement>(".mdstudio-block-menu__row")].find((b) => b.textContent?.includes("在下方添加"))!);
      click(menu().querySelector<HTMLButtonElement>('.mdstudio-insert-item[aria-label="高亮块"]')!);
      expect(menu().querySelector(".mdstudio-insert-back")?.textContent).toBe("← 高亮块");
      const rows = [...menu().querySelectorAll<HTMLButtonElement>(".mdstudio-insert-row")];
      expect(rows.slice(0, 6).map((b) => b.textContent?.trim())).toEqual(["笔记", "摘要", "信息", "待办", "提示", "成功"]);
      click(rows.find((b) => b.textContent?.trim() === "提示")!);
      expect(crepe.getMarkdown()).toContain("> [!tip]");
      expect(closes).toEqual(["action"]);
      unmount();
    });
  });

  it("空行 +：直接打开插入面板并替换空段落（无返回按钮、无空行残留）", async () => {
    await withCrepe("", async (crepe, view) => {
      const { unmount, closes } = mountMenu(crepe, view, "insert");
      const root = menu();
      expect(root.classList.contains("mdstudio-block-menu--insert")).toBe(true);
      expect(root.querySelector(".mdstudio-block-menu__heading")?.textContent).toBe("插入块");
      expect(root.querySelector(".mdstudio-insert-back")).toBeNull();
      click(root.querySelector<HTMLButtonElement>('.mdstudio-block-insert-quick .mdstudio-insert-quick__btn[aria-label="标题3"]')!);
      const blocks = topBlocks(view);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].node.type.name).toBe("heading");
      expect(blocks[0].node.attrs.level).toBe(3);
      expect(closes).toEqual(["action"]);
      unmount();
    });
  });

  it("Esc 关闭菜单：onClose('dismiss')", async () => {
    await withCrepe("hello", async (crepe, view) => {
      const { unmount, closes } = mountMenu(crepe, view, "block");
      expect(menu()).not.toBeNull();
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
      });
      expect(closes).toEqual(["dismiss"]);
      unmount();
    });
  });
});
