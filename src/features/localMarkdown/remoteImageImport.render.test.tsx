// @vitest-environment jsdom
/**
 * 本地 Markdown 远程图片自动落地插件（261230）：真实 Crepe + jsdom 渲染护栏。
 * 验证挂载含远程图片的 Markdown 后异步替换节点 src、失败保留远程地址并只提示一次、
 * 替换不进撤销历史（addToHistory=false），以及 ImageBlock 特性开启时的 image-block 节点路径。
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Crepe, type CrepeConfig } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import { undo, undoDepth } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { calloutBlock } from "./calloutBlock";
import { inlineFormatMarks } from "./inlineFormatMarks";
import { obsidianSyntax } from "./obsidianSyntax";
import { createRemoteImageImportPlugin, createRemoteImageRetryGate } from "./remoteImageImport";

type ImportRemote = (url: string, alt?: string) => Promise<string>;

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
  vi.restoreAllMocks();
});

interface WithEditorOptions { features?: CrepeConfig["features"]; preserveSource?: boolean }

type RemoteImagePlugin = ReturnType<typeof createRemoteImageImportPlugin>;

async function withCrepe<T>(
  markdown: string,
  plugin: RemoteImagePlugin,
  fn: (crepe: Crepe, view: EditorView, root: HTMLElement) => T | Promise<T>,
  options: WithEditorOptions = {},
): Promise<T> {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource: options.preserveSource ?? false,
    features: options.features ?? ALL_FEATURES_OFF,
  });
  crepe.editor.use([...obsidianSyntax, ...inlineFormatMarks, ...calloutBlock, plugin]);
  await crepe.create();
  try {
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    return await fn(crepe, view, root);
  } finally {
    await crepe.destroy();
    root.remove();
  }
}

interface ImageNodeAttrs {
  type: string;
  src: string;
  alt: string;
  title?: string;
  caption?: string;
}

function collectImageNodes(doc: ProseNode): ImageNodeAttrs[] {
  const images: ImageNodeAttrs[] = [];
  doc.descendants((node) => {
    if (!["image", "image-block", "image-inline"].includes(node.type.name)) return true;
    images.push({
      type: node.type.name,
      src: String(node.attrs.src ?? ""),
      alt: typeof node.attrs.alt === "string" ? node.attrs.alt : "",
      ...(typeof node.attrs.title === "string" ? { title: node.attrs.title } : {}),
      ...(typeof node.attrs.caption === "string" ? { caption: node.attrs.caption } : {}),
    });
    return true;
  });
  return images;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("远程图片自动落地插件", () => {
  it("挂载含远程图片的 Markdown：下载完成后节点 src 替换为本地相对路径，Markdown 不再含远程 URL", async () => {
    const pending = deferred<string>();
    const importRemote = vi.fn<ImportRemote>(() => pending.promise);
    const onError = vi.fn<(message: string) => void>();
    let currentView: EditorView | null = null;
    let srcAtOnReplaced: string[] = [];
    const onReplaced = vi.fn(() => {
      srcAtOnReplaced = currentView ? collectImageNodes(currentView.state.doc).map((image) => image.src) : [];
    });
    const plugin = createRemoteImageImportPlugin({ importRemote, onError, onReplaced });
    await withCrepe("![示意图](https://example.com/a.png)", plugin, async (crepe, view) => {
      currentView = view;
      await vi.waitFor(() => expect(importRemote).toHaveBeenCalledTimes(1));
      expect(importRemote).toHaveBeenCalledWith("https://example.com/a.png", "示意图");
      // 下载进行中：节点仍保留远程地址，不提前改写。
      expect(collectImageNodes(view.state.doc).map((image) => image.src)).toEqual(["https://example.com/a.png"]);
      expect(onReplaced).not.toHaveBeenCalled();
      pending.resolve("assets/note/示意图.png");
      await vi.waitFor(() => expect(onReplaced).toHaveBeenCalledTimes(1));
      await vi.waitFor(() => {
        expect(collectImageNodes(view.state.doc).map((image) => image.src)).toEqual(["assets/note/示意图.png"]);
      });
      // onReplaced 在 dispatch 之后调用：回调触发时文档里的 src 已是相对路径。
      expect(srcAtOnReplaced).toEqual(["assets/note/示意图.png"]);
      expect(collectImageNodes(view.state.doc)[0]).toMatchObject({ type: "image", src: "assets/note/示意图.png", alt: "示意图" });
      expect(onError).not.toHaveBeenCalled();
      const markdown = crepe.getMarkdown();
      expect(markdown).toContain("![示意图](assets/note/示意图.png)");
      expect(markdown).not.toContain("https://example.com/a.png");
      expect(markdown).not.toContain("http");
      expect(onReplaced).toHaveBeenCalledTimes(1);
    }, { preserveSource: true });
  });

  it("同一 URL 多个图片节点：只下载一次并批量替换，保留各自 alt/title", async () => {
    const importRemote = vi.fn<ImportRemote>(async () => "assets/note/示意图.png");
    let currentView: EditorView | null = null;
    let srcAtOnReplaced: string[] = [];
    const onReplaced = vi.fn(() => {
      srcAtOnReplaced = currentView ? collectImageNodes(currentView.state.doc).map((image) => image.src) : [];
    });
    const plugin = createRemoteImageImportPlugin({ importRemote, onReplaced });
    await withCrepe('![示意图](https://example.com/a.png "标题")\n\n![第二张](https://example.com/a.png)', plugin, async (crepe, view) => {
      currentView = view;
      await vi.waitFor(() => {
        expect(collectImageNodes(view.state.doc).every((image) => image.src === "assets/note/示意图.png")).toBe(true);
      });
      await vi.waitFor(() => expect(onReplaced).toHaveBeenCalledTimes(1));
      expect(srcAtOnReplaced).toEqual(["assets/note/示意图.png", "assets/note/示意图.png"]);
      expect(importRemote).toHaveBeenCalledTimes(1);
      expect(importRemote).toHaveBeenCalledWith("https://example.com/a.png", "示意图");
      expect(collectImageNodes(view.state.doc).map((image) => ({ alt: image.alt, title: image.title }))).toEqual([
        { alt: "示意图", title: "标题" },
        { alt: "第二张", title: "" },
      ]);
      const markdown = crepe.getMarkdown();
      expect(markdown).toContain('![示意图](assets/note/示意图.png "标题")');
      expect(markdown).toContain("![第二张](assets/note/示意图.png)");
      expect(markdown).not.toContain("https://example.com/a.png");
      expect(onReplaced).toHaveBeenCalledTimes(1);
    });
  });

  it("文档变化新增远程图片（粘贴/插入）时触发下载并替换", async () => {
    const pending = deferred<string>();
    const importRemote = vi.fn<ImportRemote>(() => pending.promise);
    const onReplaced = vi.fn<() => void>();
    const plugin = createRemoteImageImportPlugin({ importRemote, onReplaced });
    await withCrepe("开头", plugin, async (crepe, view) => {
      const image = view.state.schema.nodes.image.create({ src: "https://example.com/pasted.png", alt: "粘贴图", title: "" });
      const paragraph = view.state.schema.nodes.paragraph.create(null, image);
      view.dispatch(view.state.tr.insert(view.state.doc.content.size, paragraph));
      await vi.waitFor(() => expect(importRemote).toHaveBeenCalledTimes(1));
      expect(importRemote).toHaveBeenCalledWith("https://example.com/pasted.png", "粘贴图");
      pending.resolve("assets/note/pasted.png");
      await vi.waitFor(() => {
        expect(collectImageNodes(view.state.doc).map((item) => item.src)).toEqual(["assets/note/pasted.png"]);
      });
      await vi.waitFor(() => expect(onReplaced).toHaveBeenCalledTimes(1));
      const markdown = crepe.getMarkdown();
      expect(markdown).toContain("开头");
      expect(markdown).toContain("![粘贴图](assets/note/pasted.png)");
      expect(markdown).not.toContain("https://example.com/pasted.png");
    });
  });

  it("失败：保留远程 src、onError 只提示一次；文档变化再扫描时冷却闸拦截，不重复下载", async () => {
    const gate = createRemoteImageRetryGate(60_000);
    const canAttempt = vi.spyOn(gate, "canAttempt");
    const importRemote = vi.fn<ImportRemote>(async () => {
      throw new Error("HTTP 404");
    });
    const onError = vi.fn<(message: string) => void>();
    const onReplaced = vi.fn<() => void>();
    const plugin = createRemoteImageImportPlugin({ importRemote, onError, onReplaced, gate });
    await withCrepe("![缺图](https://example.com/missing.png)", plugin, async (crepe, view) => {
      await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(onError).toHaveBeenCalledWith("网络图片下载失败：HTTP 404");
      expect(onReplaced).not.toHaveBeenCalled();
      expect(importRemote).toHaveBeenCalledTimes(1);
      expect(collectImageNodes(view.state.doc).map((image) => image.src)).toEqual(["https://example.com/missing.png"]);
      expect(crepe.getMarkdown()).toContain("![缺图](https://example.com/missing.png)");
      // 触发一次文档变化（模拟继续编辑）：再次扫描命中冷却闸，不重复下载、不重复提示。
      canAttempt.mockClear();
      view.dispatch(view.state.tr.insertText("继续写", 1));
      await vi.waitFor(() => expect(canAttempt).toHaveBeenCalled());
      expect(importRemote).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onReplaced).not.toHaveBeenCalled();
      expect(collectImageNodes(view.state.doc).map((image) => image.src)).toEqual(["https://example.com/missing.png"]);
    });
  });

  it.each([
    ["空字符串", ""],
    ["返回远程地址", "https://cdn.example.com/other.png"],
  ])("无效返回值（%s）：保留远程 src、提示未返回本地附件路径并进入冷却", async (_label, returned) => {
    const gate = createRemoteImageRetryGate(60_000);
    const importRemote = vi.fn<ImportRemote>(async () => returned);
    const onError = vi.fn<(message: string) => void>();
    const onReplaced = vi.fn<() => void>();
    const plugin = createRemoteImageImportPlugin({ importRemote, onError, onReplaced, gate });
    await withCrepe("![示意图](https://example.com/a.png)", plugin, async (_crepe, view) => {
      await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(onError).toHaveBeenCalledWith("网络图片下载失败：未返回本地附件路径");
      expect(onReplaced).not.toHaveBeenCalled();
      expect(importRemote).toHaveBeenCalledTimes(1);
      expect(collectImageNodes(view.state.doc).map((image) => image.src)).toEqual(["https://example.com/a.png"]);
      expect(gate.canAttempt("https://example.com/a.png")).toBe(false);
    });
  });

  it("替换不进入撤销历史（addToHistory=false）：撤销用户编辑不会恢复远程 URL", async () => {
    const pending = deferred<string>();
    const importRemote = vi.fn<ImportRemote>(() => pending.promise);
    const plugin = createRemoteImageImportPlugin({ importRemote });
    await withCrepe("![示意图](https://example.com/a.png)", plugin, async (crepe, view) => {
      await vi.waitFor(() => expect(importRemote).toHaveBeenCalledTimes(1));
      // 下载完成前用户继续输入（可撤销编辑）；插件完成时重新扫描当前位置再替换。
      view.dispatch(view.state.tr.insertText("前 ", 1));
      pending.resolve("assets/note/示意图.png");
      await vi.waitFor(() => {
        expect(collectImageNodes(view.state.doc).map((image) => image.src)).toEqual(["assets/note/示意图.png"]);
      });
      expect(view.state.doc.textContent).toBe("前 ");
      expect(undoDepth(view.state)).toBeGreaterThan(0);
      undo(view.state, view.dispatch);
      // 撤销只撤回文字输入；图片相对路径仍在，不会恢复远程 URL。
      expect(view.state.doc.textContent).toBe("");
      expect(collectImageNodes(view.state.doc).map((image) => image.src)).toEqual(["assets/note/示意图.png"]);
      const markdown = crepe.getMarkdown();
      expect(markdown).toContain("![示意图](assets/note/示意图.png)");
      expect(markdown).not.toContain("https://example.com/a.png");
      expect(importRemote).toHaveBeenCalledTimes(1);
    });
  });

  it("ImageBlock 特性开启：image-block 节点 src 替换为相对路径，保留 alt 与 caption", async () => {
    const importRemote = vi.fn<ImportRemote>(async () => "assets/note/示意图.png");
    const plugin = createRemoteImageImportPlugin({ importRemote });
    await withCrepe(
      '![示意图](https://example.com/a.png "标题")',
      plugin,
      async (crepe, view) => {
        await vi.waitFor(() => {
          expect(collectImageNodes(view.state.doc).map((image) => image.src)).toEqual(["assets/note/示意图.png"]);
        });
        expect(collectImageNodes(view.state.doc)[0]).toMatchObject({
          type: "image-block",
          src: "assets/note/示意图.png",
          alt: "示意图",
          caption: "标题",
        });
        expect(importRemote).toHaveBeenCalledWith("https://example.com/a.png", "示意图");
        const markdown = crepe.getMarkdown();
        expect(markdown).toContain("assets/note/示意图.png");
        expect(markdown).not.toContain("https://example.com/a.png");
      },
      { features: { ...ALL_FEATURES_OFF, [Crepe.Feature.ImageBlock]: true }, preserveSource: true },
    );
  });

  it("编辑器销毁后下载完成：不再 dispatch，也不调用 onReplaced", async () => {
    const pending = deferred<string>();
    const importRemote = vi.fn<ImportRemote>(() => pending.promise);
    const onReplaced = vi.fn<() => void>();
    const plugin = createRemoteImageImportPlugin({ importRemote, onReplaced });
    await withCrepe("![示意图](https://example.com/a.png)", plugin, async () => {
      await vi.waitFor(() => expect(importRemote).toHaveBeenCalledTimes(1));
      // 不在此处 resolve：退出 withCrepe 时编辑器会销毁。
    });
    pending.resolve("assets/note/示意图.png");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(onReplaced).not.toHaveBeenCalled();
  });
});
