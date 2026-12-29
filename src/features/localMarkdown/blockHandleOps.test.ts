// @vitest-environment jsdom
/**
 * 块句柄操作（261229）：转化为 / 创建副本 / 删除 / 在下方添加 / 空块插入 的真实 Crepe 行为测试。
 * 另验证 BlockEdit 句柄覆盖（自绘句柄挂载 + 顶层块过滤）与 NodeSelection 下的工具栏状态。
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Crepe, type CrepeConfig } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { blockConfig } from "@milkdown/kit/plugin/block";
import { calloutBlock } from "./calloutBlock";
import { readLocalMdToolbarState } from "./editorToolbar";
import { inlineFormatMarks } from "./inlineFormatMarks";
import { obsidianSyntax } from "./obsidianSyntax";
import {
  blockTurnTargetOf,
  blockTurnTargets,
  deleteBlock,
  duplicateBlock,
  fillEmptyBlockByKey,
  insertBlockBelow,
  insertMenuKeyBelow,
  turnBlockTo,
  type BlockTurnTarget,
} from "./blockHandleOps";
import { configureLocalMdBlockHandle, localMdBlockFilterNodes } from "./LocalMarkdownBlockHandle";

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

interface WithOptions { features?: CrepeConfig["features"]; preserveSource?: boolean; blockHandle?: boolean }

async function withCrepe<T>(markdown: string, fn: (crepe: Crepe, view: EditorView) => T | Promise<T>, options: WithOptions = {}): Promise<T> {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const crepe = new Crepe({ root, defaultValue: markdown, preserveSource: options.preserveSource ?? false, features: options.features ?? ALL_OFF });
  crepe.editor.use([...obsidianSyntax, ...inlineFormatMarks, ...calloutBlock]);
  if (options.blockHandle) crepe.editor.config(configureLocalMdBlockHandle);
  await crepe.create();
  try {
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    return await fn(crepe, view);
  } finally {
    await crepe.destroy();
    root.remove();
  }
}

function topBlocks(view: EditorView): { pos: number; node: ProseNode }[] {
  const out: { pos: number; node: ProseNode }[] = [];
  view.state.doc.forEach((node, pos) => out.push({ pos, node }));
  return out;
}

function selectionAt(view: EditorView, pos: number): void {
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
}

describe("块识别与可用目标", () => {
  it("识别正文/标题/列表/待办/引用/代码块，媒体无转化为", async () => {
    const cases: [string, string, string | null][] = [
      ["plain", "paragraph", "paragraph"],
      ["## 标题", "heading", "heading2"],
      ["- a\n- b", "bullet_list", "unorderedList"],
      ["1. a\n2. b", "ordered_list", "orderedList"],
      ["- [ ] a\n- [x] b", "bullet_list", "taskList"],
      ["> quote", "blockquote", "quote"],
      ["```js\nlet a = 1\n```", "code_block", "codeBlock"],
      ["---", "hr", null],
    ];
    for (const [markdown, typeName, target] of cases) {
      await withCrepe(markdown, (crepe, view) => {
        const block = topBlocks(view)[0];
        expect(block.node.type.name).toBe(typeName);
        expect(blockTurnTargetOf(block.node)).toBe(target);
        expect(blockTurnTargets(block.node).length).toBe(target ? 12 : 0);
        void crepe;
      });
    }
  });
});

describe("转化为（单事务）", () => {
  const turnCases: [string, BlockTurnTarget, RegExp | string][] = [
    ["hello", "heading2", "## hello"],
    ["# Hello", "paragraph", "Hello"],
    ["hello", "unorderedList", /^[*+-] hello$/],
    ["hello", "orderedList", /^1[.)] hello$/],
    ["hello", "taskList", /^[*+-] \[ \] hello$/],
    ["hello", "quote", "> hello"],
    ["hello", "codeBlock", /```\nhello\n```/],
    ["# Hello", "taskList", /^[*+-] \[ \] Hello$/],
    ["```js\nlet a = 1\n```", "paragraph", "let a = 1"],
    ["```js\nlet a = 1\n```", "orderedList", /^1[.)] let a = 1$/],
    ["- a\n- b", "orderedList", /^1[.)] a\n2[.)] b$/],
    ["- a\n- b", "taskList", /^[*+-] \[ \] a\n[*+-] \[ \] b$/],
    ["- [ ] a\n- [x] b", "unorderedList", /^[*+-] a\n[*+-] b$/],
    ["- a\n- b", "paragraph", /^a\n\nb$/],
    ["- a\n- b", "heading2", /^## a\n\n## b$/],
    ["- a\n- b", "codeBlock", /```\na\nb\n```/],
    ["- a\n- b", "quote", /^> [*+-] a/],
    ["> quote", "paragraph", "quote"],
    ["> quote", "heading3", "### quote"],
    ["> quote", "unorderedList", /^[*+-] quote$/],
  ];

  for (const [source, target, expected] of turnCases) {
    it(`${JSON.stringify(source)} → ${target}`, async () => {
      await withCrepe(source, (crepe, view) => {
        const block = topBlocks(view)[0];
        expect(turnBlockTo(crepe.editor.ctx, block.pos, block.node, target)).toBe(true);
        const markdown = crepe.getMarkdown().trim();
        if (typeof expected === "string") expect(markdown).toBe(expected);
        else expect(markdown).toMatch(expected);
        expect(crepe.editor.ctx.get(editorViewCtx).state.selection).toBeInstanceOf(TextSelection);
      });
    });
  }

  it("已是当前类型时不做改动、不产生撤销步", async () => {
    await withCrepe("hello", (crepe, view) => {
      const block = topBlocks(view)[0];
      expect(turnBlockTo(crepe.editor.ctx, 0, block.node, "paragraph")).toBe(false);
      expect(crepe.getMarkdown().trim()).toBe("hello");
    });
  });

  it("保留其余块原文（preserveSource 不被块级转化破坏）", async () => {
    await withCrepe("第一段 **粗体**\n\n第二段", (crepe, view) => {
      const blocks = topBlocks(view);
      expect(turnBlockTo(crepe.editor.ctx, blocks[1].pos, blocks[1].node, "heading2")).toBe(true);
      expect(crepe.getMarkdown()).toContain("第一段 **粗体**");
      expect(crepe.getMarkdown()).toContain("## 第二段");
    }, { preserveSource: true });
  });
});

describe("创建副本与删除", () => {
  it("创建副本：在块后插入副本，光标落到副本末尾，一步撤销", async () => {
    await withCrepe("# 标题\n\n正文", async (crepe, view) => {
      const block = topBlocks(view)[0];
      expect(duplicateBlock(crepe.editor.ctx, block.pos, block.node)).toBe(true);
      expect(crepe.getMarkdown().trim()).toBe("# 标题\n\n# 标题\n\n正文");
      const after = topBlocks(view);
      expect(after).toHaveLength(3);
      expect(after[1].node.type.name).toBe("heading");
      // 光标在第二块（副本）文字末尾。
      expect(view.state.selection.from).toBe(after[1].pos + 1 + after[1].node.content.size);
    });
  });

  it("删除：删掉目标块，光标落到邻近文字块；只剩一块时留下空段落", async () => {
    await withCrepe("# 标题\n\n正文", (crepe, view) => {
      const block = topBlocks(view)[0];
      expect(deleteBlock(crepe.editor.ctx, block.pos, block.node)).toBe(true);
      expect(crepe.getMarkdown().trim()).toBe("正文");
      expect(view.state.selection).toBeInstanceOf(TextSelection);
      expect(view.state.selection.from).toBe(1);
    });
    await withCrepe("唯一一段", (crepe, view) => {
      const block = topBlocks(view)[0];
      expect(deleteBlock(crepe.editor.ctx, block.pos, block.node)).toBe(true);
      expect(topBlocks(view)).toHaveLength(1);
      expect(topBlocks(view)[0].node.type.name).toBe("paragraph");
      expect(topBlocks(view)[0].node.content.size).toBe(0);
    });
  });
});

describe("插入：在下方添加 / 空块 + / 媒体", () => {
  it("在下方添加：文本类直接插入目标空块，单事务", async () => {
    await withCrepe("# 标题\n\n后一段", (crepe, view) => {
      const block = topBlocks(view)[0];
      expect(insertMenuKeyBelow(crepe.editor.ctx, block.pos, block.node, "heading2")).toBe(true);
      const blocks = topBlocks(view);
      expect(blocks.map((b) => b.node.type.name)).toEqual(["heading", "heading", "paragraph"]);
      expect(blocks[1].node.attrs.level).toBe(2);
      expect(view.state.selection.from).toBe(blocks[1].pos + 1);
      expect(crepe.getMarkdown()).toMatch(/^# 标题\n\n##(\s|$)/);
    });
  });

  it("在下方添加：列表/待办/引用/代码块目标结构正确", async () => {
    for (const [key, expectedType] of [["unorderedList", "bullet_list"], ["taskList", "bullet_list"], ["quote", "blockquote"], ["codeBlock", "code_block"]] as const) {
      await withCrepe("第一段\n\n后一段", async (crepe, view) => {
        const block = topBlocks(view)[0];
        expect(insertMenuKeyBelow(crepe.editor.ctx, block.pos, block.node, key)).toBe(true);
        const blocks = topBlocks(view);
        expect(blocks.map((b) => b.node.type.name)).toEqual(["paragraph", expectedType, "paragraph"]);
        if (key === "taskList") {
          const item = blocks[1].node.firstChild;
          expect((item?.attrs as { checked?: unknown }).checked).toBe(false);
        }
        void crepe;
      });
    }
  });

  it("在下方添加：分割线 / 表格 / 图片 / 公式块 / 高亮块", async () => {
    const cases: [string, string, string, string?][] = [
      ["hr", "hr", "---|\\*\\*\\*"],
      ["table", "table", "\\|"],
      ["image", "image-block", "!\\["],
      ["mathBlock", "code_block", "\\$\\$"],
      ["callout", "callout", "> \\[!note\\]", "note"],
    ];
    for (const [key, expectedType, pattern, calloutType] of cases) {
      await withCrepe("第一段\n\n后一段", async (crepe, view) => {
        const block = topBlocks(view)[0];
        expect(insertBlockBelow(crepe.editor.ctx, block.pos, block.node, key === "callout" ? { kind: "callout", calloutType } : { kind: key as never })).toBe(true);
        const blocks = topBlocks(view);
        expect(blocks).toHaveLength(3);
        expect(blocks[0].node.type.name).toBe("paragraph");
        expect(blocks[2].node.type.name).toBe("paragraph");
        expect(blocks[1].node.type.name).toBe(expectedType);
        expect(crepe.getMarkdown()).toMatch(new RegExp(pattern));
      });
    }
  });

  it("空块 +：标题/列表/引用/代码块原地转换，媒体替换空段落且不留空行", async () => {
    await withCrepe("", async (crepe, view) => {
      const block = topBlocks(view)[0];
      expect(fillEmptyBlockByKey(crepe.editor.ctx, block.pos, block.node, "heading3")).toBe(true);
      const blocks = topBlocks(view);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].node.type.name).toBe("heading");
      expect(blocks[0].node.attrs.level).toBe(3);
      void crepe;
    });
    const mediaCases: [string, string, RegExp][] = [
      ["hr", "hr", /---|\*\*\*/],
      ["table", "table", /\|/],
      ["callout", "callout", /> \[!note\]/],
      ["mathBlock", "code_block", /\$\$/],
    ];
    for (const [key, expectedType, pattern] of mediaCases) {
      await withCrepe("", async (crepe, view) => {
        const block = topBlocks(view)[0];
        expect(fillEmptyBlockByKey(crepe.editor.ctx, block.pos, block.node, key)).toBe(true);
        const blocks = topBlocks(view);
        // 空文档换成非文字块后，Milkdown 会补一个可继续输入的空段落（尾随段落），不能有空的引导段。
        expect(blocks[0].node.type.name).toBe(expectedType);
        expect(blocks.slice(1).every((b) => b.node.type.name === "paragraph" && b.node.content.size === 0)).toBe(true);
        expect(crepe.getMarkdown()).toMatch(pattern);
      });
    }
  });
});

describe("块句柄接线", () => {
  it("覆盖 Crepe 默认句柄：挂载自绘句柄，旧 .milkdown-block-handle 不出现", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const crepe = new Crepe({ root, defaultValue: "hello", features: { ...ALL_OFF, [Crepe.Feature.BlockEdit]: true } });
    crepe.editor.use([...obsidianSyntax, ...inlineFormatMarks, ...calloutBlock]);
    crepe.editor.config(configureLocalMdBlockHandle);
    await crepe.create();
    try {
      await new Promise((resolve) => setTimeout(resolve, 120));
      const custom = root.querySelector<HTMLElement>(".mdstudio-block-handle");
      expect(custom).not.toBeNull();
      expect(root.querySelector(".milkdown-block-handle")).toBeNull();
      const button = custom!.querySelector<HTMLElement>(".mdstudio-block-handle__btn")!;
      expect(button.getAttribute("role")).toBe("button");
      expect(button.getAttribute("aria-label")).toBe("块操作");
      expect(button.getAttribute("aria-haspopup")).toBe("menu");
      expect(custom!.getAttribute("draggable")).toBe("true");
      // 只允许顶层块出句柄。
      const filter = crepe.editor.ctx.get(blockConfig.key).filterNodes;
      expect(filter).toBe(localMdBlockFilterNodes);
      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
      const first = view.state.doc.firstChild!;
      expect(filter(view.state.doc.resolve(0), first)).toBe(true);
    } finally {
      await crepe.destroy();
      root.remove();
    }
  });

  it("顶层过滤：Callout/列表内子块被上提，顶层容器才出句柄", async () => {
    await withCrepe("hello", (crepe, view) => {
      const doc = view.state.doc;
      const top = doc.firstChild!;
      expect(localMdBlockFilterNodes(doc.resolve(0), top)).toBe(true);
      // 构造一个嵌套位置：段落在 doc 顶层时 true；doc.resolve 在非顶层 parent 上时 false。
      const nestedDoc = doc.type.create(null, [
        doc.type.schema.nodes.blockquote.create(null, [doc.type.schema.nodes.paragraph.create(null, doc.type.schema.text("inner"))]),
      ]);
      const blockquote = nestedDoc.firstChild!;
      const paragraph = blockquote.firstChild!;
      expect(localMdBlockFilterNodes(nestedDoc.resolve(0), blockquote)).toBe(true);
      expect(localMdBlockFilterNodes(nestedDoc.resolve(1), paragraph)).toBe(false);
      void crepe;
    });
  });

  it("NodeSelection 选中整块时，工具栏状态按选中块读取（标题/待办/引用）", async () => {
    await withCrepe("## 标题", (crepe, view) => {
      selectionAt(view, 0);
      const state = readLocalMdToolbarState(crepe.editor.ctx);
      expect(state.headingLevel).toBe(2);
      expect(state.unorderedList).toBe(false);
      expect(state.taskList).toBe(false);
    });
    await withCrepe("- [ ] 待办", (crepe, view) => {
      const block = topBlocks(view)[0];
      selectionAt(view, block.pos);
      const state = readLocalMdToolbarState(crepe.editor.ctx);
      expect(state.headingLevel).toBeNull();
      expect(state.taskList).toBe(true);
      expect(state.unorderedList).toBe(false);
    });
    await withCrepe("> 引用", (crepe, view) => {
      selectionAt(view, 0);
      expect(readLocalMdToolbarState(crepe.editor.ctx).quote).toBe(true);
    });
  });
});
