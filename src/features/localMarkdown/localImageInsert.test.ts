// @vitest-environment jsdom
/**
 * 本地 Markdown 图片直选（261231 第四轮）：
 * - pickLocalMarkdownImageFiles：隐藏 input[type=file accept=image/* multiple]，change / cancel 均 resolve；
 * - insertImageBlocks：多张 image-block 单事务插入（空块替换 / 非空块或指定块后插入 / 补空段落承接光标）；
 * - pickAndInsertLocalImages：取消无变化、失败不插空占位、部分失败保留成功项、按选择顺序导入。
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Crepe } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { insertImageBlocks, pickAndInsertLocalImages, pickLocalMarkdownImageFiles, resolveImageInsertTarget } from "./localImageInsert";

const ALL_OFF = {
  [Crepe.Feature.TopBar]: false,
  [Crepe.Feature.Toolbar]: false,
  [Crepe.Feature.Cursor]: false,
  [Crepe.Feature.BlockEdit]: false,
  [Crepe.Feature.Mermaid]: false,
  [Crepe.Feature.AI]: false,
  [Crepe.Feature.Mdx]: false,
  [Crepe.Feature.ImageBlock]: true,
};

beforeAll(() => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  if (!document.elementFromPoint) document.elementFromPoint = () => null;
  Object.defineProperty(Element.prototype, "getClientRects", { configurable: true, value: () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) });
  Object.defineProperty(Element.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) }) });
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, value: () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) }) });
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: () => {} });
});

afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); });

async function withCrepe<T>(markdown: string, fn: (crepe: Crepe, view: EditorView, ctx: Crepe["editor"]["ctx"]) => T | Promise<T>): Promise<T> {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const crepe = new Crepe({ root, defaultValue: markdown, preserveSource: false, features: ALL_OFF });
  await crepe.create();
  try {
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    return await fn(crepe, view, crepe.editor.ctx);
  } finally {
    await crepe.destroy();
    root.remove();
  }
}

function imageNode(node: ProseNode): string {
  return node.type.name + ":" + String(node.attrs.src ?? "");
}

function topNodes(view: EditorView): ProseNode[] {
  const out: ProseNode[] = [];
  view.state.doc.forEach((node) => out.push(node));
  return out;
}

describe("pickLocalMarkdownImageFiles（隐藏 file input）", () => {
  it("accept=image/*、multiple；选中多文件 resolve 文件列表并移除 input", async () => {
    const files = [new File(["a"], "a.png", { type: "image/png" }), new File(["b"], "b.png", { type: "image/png" })];
    let captured: HTMLInputElement | null = null;
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
      captured = this;
      expect(this.type).toBe("file");
      expect(this.accept).toBe("image/*");
      expect(this.multiple).toBe(true);
      expect(this.style.display).toBe("none");
      Object.defineProperty(this, "files", { configurable: true, value: files });
      this.dispatchEvent(new Event("change"));
    });
    const result = await pickLocalMarkdownImageFiles();
    expect(result.map((file) => file.name)).toEqual(["a.png", "b.png"]);
    expect(captured).not.toBeNull();
    expect(document.querySelectorAll("input[type=file]").length).toBe(0);
  });

  it("取消（cancel 事件）resolve 空数组且不留 input", async () => {
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
      this.dispatchEvent(new Event("cancel"));
    });
    await expect(pickLocalMarkdownImageFiles()).resolves.toEqual([]);
    expect(document.querySelectorAll("input[type=file]").length).toBe(0);
  });
});

describe("insertImageBlocks（多张 image-block 单事务插入）", () => {
  it("空块 auto：多张按顺序替换空段落，并在末尾补空段落承接光标", async () => {
    await withCrepe("", async (crepe, view, ctx) => {
      expect(insertImageBlocks(ctx, ["assets/n/a.png", "assets/n/b.png"], { mode: "auto" })).toBe(true);
      expect(topNodes(view).map(imageNode)).toEqual(["image-block:assets/n/a.png", "image-block:assets/n/b.png", "paragraph:"]);
      expect(view.state.selection.$from.parent.type.name).toBe("paragraph");
      const md = crepe.getMarkdown();
      expect(md).toContain("![1.00](assets/n/a.png)");
      expect(md).toContain("![1.00](assets/n/b.png)");
      expect(md.indexOf("assets/n/a.png")).toBeLessThan(md.indexOf("assets/n/b.png"));
      expect(md).not.toContain("![1.00]()");
    });
  });

  it("非空块 auto：不覆盖原内容，图片插到当前块之后（后续文字块保留）", async () => {
    await withCrepe("hello", async (crepe, view, ctx) => {
      expect(insertImageBlocks(ctx, ["assets/n/a.png"], { mode: "auto" })).toBe(true);
      expect(topNodes(view).map((node) => node.type.name)).toEqual(["paragraph", "image-block", "paragraph"]);
      expect(view.state.doc.child(0).textContent).toBe("hello");
      expect(view.state.doc.child(1).attrs.src).toBe("assets/n/a.png");
      expect(view.state.selection.$from.parent.type.name).toBe("paragraph");
      expect(crepe.getMarkdown()).toMatch(/hello\n\n!\[1\.00\]\(assets\/n\/a\.png\)/);
    });
  });

  it("显式 target：replace 指定空块 / below 指定非空块；stale replace 非空块时退化为插到后面（不覆盖正文）", async () => {
    await withCrepe("one\n\ntwo", async (_crepe, view, ctx) => {
      // 第二个顶层块是空？one/two 都非空；在末尾追加空块后 replace。
      const end = view.state.doc.content.size;
      view.dispatch(view.state.tr.insert(end, view.state.schema.nodes.paragraph.create()));
      const blocks: { pos: number; node: ProseNode }[] = [];
      view.state.doc.forEach((node, pos) => blocks.push({ pos, node }));
      const empty = blocks[blocks.length - 1];
      expect(empty.node.type.name).toBe("paragraph");
      const target = { mode: "replace" as const, pos: empty.pos };
      expect(resolveImageInsertTarget(view.state, target)?.mode).toBe("replace");
      expect(insertImageBlocks(ctx, ["assets/n/a.png"], target)).toBe(true);
      expect(topNodes(view).map((n) => n.type.name)).toEqual(["paragraph", "paragraph", "image-block", "paragraph"]);
      expect(view.state.doc.firstChild?.textContent).toBe("one");

      // stale replace：目标块其实是非空正文 → 不替换正文，图片插到它后面。
      expect(insertImageBlocks(ctx, ["assets/n/b.png"], { mode: "replace", pos: 0 })).toBe(true);
      expect(topNodes(view).map((node) => node.type.name)).toEqual(["paragraph", "image-block", "paragraph", "image-block", "paragraph"]);
      expect(view.state.doc.child(0).textContent).toBe("one");
      expect(view.state.doc.child(1).attrs.src).toBe("assets/n/b.png");
      expect(view.state.doc.child(2).textContent).toBe("two");
      expect(view.state.doc.child(3).attrs.src).toBe("assets/n/a.png");
    });
  });
});

describe("pickAndInsertLocalImages（选择 → importImage → 插入）", () => {
  const file = (name: string) => new File(["x"], name, { type: "image/png" });

  it("多选：按选择顺序逐个 importImage，再一次性插入；无空占位", async () => {
    await withCrepe("", async (crepe, view, ctx) => {
      const pickFiles = vi.fn(async () => [file("a.png"), file("b.png")]);
      const importImage = vi.fn(async (f: File) => `assets/n/${f.name}`);
      const result = await pickAndInsertLocalImages({ ctx, importImage, pickFiles });
      expect(result).toEqual({ inserted: 2, failed: 0, cancelled: false });
      expect(importImage.mock.calls.map((call) => call[0].name)).toEqual(["a.png", "b.png"]);
      expect(topNodes(view).map(imageNode)).toEqual(["image-block:assets/n/a.png", "image-block:assets/n/b.png", "paragraph:"]);
      expect(crepe.getMarkdown()).toContain("![1.00](assets/n/a.png)");
      expect(document.querySelector(".milkdown-image-block.selected .image-edit")).toBeNull();
    });
  });

  it("取消：不调用 importImage、不改文档、不插入空图片占位", async () => {
    await withCrepe("", async (crepe, view, ctx) => {
      const importImage = vi.fn(async () => "assets/n/x.png");
      const before = crepe.getMarkdown();
      const result = await pickAndInsertLocalImages({ ctx, importImage, pickFiles: async () => [] });
      expect(result).toEqual({ inserted: 0, failed: 0, cancelled: true });
      expect(importImage).not.toHaveBeenCalled();
      expect(crepe.getMarkdown()).toBe(before);
      expect(topNodes(view).map(imageNode)).toEqual(["paragraph:"]);
    });
  });

  it("全部失败：错误上抛给 onError、不插入任何节点（不再留空占位）", async () => {
    await withCrepe("", async (crepe, view, ctx) => {
      const onError = vi.fn<(message: string) => void>();
      const importImage = vi.fn(async () => { throw new Error("图片格式不支持"); });
      const result = await pickAndInsertLocalImages({ ctx, importImage, pickFiles: async () => [file("bad.png"), file("bad2.png")], onError });
      expect(result).toEqual({ inserted: 0, failed: 2, cancelled: false });
      expect(onError).toHaveBeenCalledTimes(2);
      expect(onError.mock.calls[0]?.[0]).toContain("插入图片失败");
      expect(topNodes(view).map(imageNode)).toEqual(["paragraph:"]);
      expect(crepe.getMarkdown()).toBe("");
    });
  });

  it("部分失败：保留成功图片、报告 failed 数；替换目标来自 slash/块菜单（replace）", async () => {
    await withCrepe("", async (crepe, view, ctx) => {
      const onError = vi.fn<(message: string) => void>();
      const importImage = vi.fn(async (f: File) => { if (f.name.includes("bad")) throw new Error("坏图"); return `assets/n/${f.name}`; });
      const result = await pickAndInsertLocalImages({
        ctx, importImage, target: { mode: "replace", pos: 0 },
        pickFiles: async () => [file("ok.png"), file("bad.png")], onError,
      });
      expect(result).toEqual({ inserted: 1, failed: 1, cancelled: false });
      expect(onError).toHaveBeenCalledTimes(1);
      expect(topNodes(view).map(imageNode)).toEqual(["image-block:assets/n/ok.png", "paragraph:"]);
      expect(crepe.getMarkdown()).not.toContain("bad.png");
    });
  });
});
