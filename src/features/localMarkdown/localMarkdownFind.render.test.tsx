// @vitest-environment jsdom
/** 文内查找真实编辑器集成（F3）：ProseMirror 插件 decoration（渲染态）+ CodeMirror StateField（源码态）。 */
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Crepe, type CrepeConfig } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import { createLocalMdFindPlugin, readLocalMdFind, updateLocalMdFind } from "./proseFind";
import { SourceMarkdownEditor, type SourceMarkdownEditorHandle } from "./SourceMarkdownEditor";
import type { FindMatchReport } from "./find";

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

describe("渲染态（ProseMirror）文内查找", () => {
  it("decoration 高亮全部命中与当前命中；文档变更重算；清空查询移除高亮", async () => {
    const markdown = "# 标题\n\nhello world hello";
    const root = document.createElement("div");
    document.body.appendChild(root);
    const crepe = new Crepe({ root, defaultValue: markdown, features: ALL_OFF as CrepeConfig["features"] });
    crepe.editor.use([createLocalMdFindPlugin({ query: "", activeIndex: 0 })]);
    await crepe.create();
    try {
      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
      const first = updateLocalMdFind(view, { query: "hello", activeIndex: 1 });
      expect(first?.matches).toHaveLength(2);
      expect(first?.activeIndex).toBe(1);
      expect(view.dom.querySelectorAll(".mdstudio-find-match")).toHaveLength(2);
      expect(view.dom.querySelectorAll(".mdstudio-find-match--current")).toHaveLength(1);
      // 切换当前命中（不改正文）。
      const second = updateLocalMdFind(view, { query: "hello", activeIndex: 0 });
      expect(second?.activeIndex).toBe(0);
      expect(view.dom.querySelectorAll(".mdstudio-find-match--current")).toHaveLength(1);
      // 正文变更 → 自动重算（文档开头再插入一个 hello）。
      view.dispatch(view.state.tr.insertText("hello ", 1));
      const after = readLocalMdFind(view.state);
      expect(after?.matches.length).toBe(3);
      expect(after?.query).toBe("hello");
      // 空查询清空 decoration。
      updateLocalMdFind(view, { query: "", activeIndex: 0 });
      expect(view.dom.querySelectorAll(".mdstudio-find-match")).toHaveLength(0);
      expect(readLocalMdFind(view.state)?.matches).toEqual([]);
    } finally {
      await crepe.destroy();
      root.remove();
    }
  });
});

describe("源码态（CodeMirror）文内查找", () => {
  it("StateField decoration 高亮命中并回传计数；切换当前命中 / 清空", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const ref = createRef<SourceMarkdownEditorHandle>();
    const reports: FindMatchReport[] = [];
    const render = async (findQuery: string, findActiveIndex: number) => {
      await act(async () => {
        root.render(
          <SourceMarkdownEditor
            ref={ref}
            initialContent={"# 标题\n\nhello world hello"}
            onSaveRequest={() => undefined}
            onToggleSourceMode={() => undefined}
            findQuery={findQuery}
            findActiveIndex={findActiveIndex}
            onFindMatches={(report) => reports.push(report)}
          />,
        );
      });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    };
    try {
      await render("hello", 1);
      expect(document.querySelectorAll(".mdstudio-find-match")).toHaveLength(2);
      expect(document.querySelectorAll(".mdstudio-find-match--current")).toHaveLength(1);
      expect(reports.at(-1)).toEqual({ count: 2, truncated: false });
      await render("hello", 0);
      expect(document.querySelector(".mdstudio-find-match--current")?.textContent).toBe("hello");
      expect(ref.current?.getContent()).toContain("hello world hello");
      await render("", 0);
      expect(document.querySelectorAll(".mdstudio-find-match")).toHaveLength(0);
      expect(reports.at(-1)).toEqual({ count: 0, truncated: false });
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
