// @vitest-environment jsdom
/**
 * 261213 文档标题（正文开头）行为护栏：
 *  ① 默认展示标题（h1 内 input），Enter / 失焦提交（trim），空值/未变不提交；
 *  ② Esc 放弃且不改标题；外部改名（目录树/同步）在未聚焦时同步到输入框；
 *  ③ 只读态（锁定 / 回收站 / 日记日期）只展示、无输入框；
 *  ④ 接线棘轮：EditorTab ← MultiTabEditor ← DesktopLibrary ← App 都透传 title / onRenameTitle。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentTitle } from "./DocumentTitle";

let host: HTMLDivElement;
let root: Root;
const onCommit = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  onCommit.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

function render(node: React.ReactNode): void {
  act(() => root.render(node));
}
const input = () => host.querySelector<HTMLInputElement>("input")!;
const typeInto = (value: string) => {
  const el = input();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const press = (key: string) => act(() => { input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });

describe("文档标题（正文开头）", () => {
  it("默认展示标题；Enter 提交去空格后的值", () => {
    render(<DocumentTitle title="旧标题" onCommit={onCommit} />);
    expect(host.querySelector("h1.doc-title")).not.toBeNull();
    expect(input().value).toBe("旧标题");
    act(() => input().focus());
    typeInto("  新标题  ");
    press("Enter");
    expect(onCommit).toHaveBeenCalledWith("新标题");
    expect(input().value).toBe("新标题");
  });

  it("Enter 提交后调用 onEnter（交还正文第一行）；Esc 不调用", () => {
    const onEnter = vi.fn();
    render(<DocumentTitle title="旧标题" onCommit={onCommit} onEnter={onEnter} />);
    act(() => input().focus());
    press("Enter");
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(input());
    press("Escape");
    expect(onEnter).toHaveBeenCalledTimes(1);
  });

  it("失焦提交；没改 / 只改空格不提交", () => {
    render(<DocumentTitle title="旧标题" onCommit={onCommit} />);
    act(() => input().focus());
    typeInto("改名");
    act(() => input().blur());
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("改名");

    onCommit.mockReset();
    render(<DocumentTitle title="改名" onCommit={onCommit} />);
    act(() => input().focus());
    typeInto("  改名  ");
    act(() => input().blur());
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("空值回退原标题、不提交", () => {
    render(<DocumentTitle title="原标题" onCommit={onCommit} />);
    act(() => input().focus());
    typeInto("   ");
    act(() => input().blur());
    expect(onCommit).not.toHaveBeenCalled();
    expect(input().value).toBe("原标题");
  });
});

describe("文档标题（放弃 / 只读 / 外部同步）", () => {
  it("Esc 放弃：不提交并回退显示原标题", () => {
    render(<DocumentTitle title="原标题" onCommit={onCommit} />);
    act(() => input().focus());
    typeInto("改一半");
    press("Escape");
    expect(onCommit).not.toHaveBeenCalled();
    expect(input().value).toBe("原标题");
  });

  it("最长长度受 MAX_TITLE_LENGTH 约束；输入法合成期的 Enter/Esc 不提交/不放弃", () => {
    render(<DocumentTitle title="原标题" onCommit={onCommit} />);
    expect(input().maxLength).toBe(500);
    act(() => input().focus());
    typeInto("候选词");
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true });
    Object.defineProperty(enter, "isComposing", { value: true });
    act(() => { input().dispatchEvent(enter); });
    expect(onCommit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input());
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true });
    Object.defineProperty(esc, "isComposing", { value: true });
    act(() => { input().dispatchEvent(esc); });
    expect(input().value).toBe("候选词");
  });

  it("上层拒绝改名（返回 false）时回退显示当前标题", async () => {
    onCommit.mockResolvedValue(false);
    render(<DocumentTitle title="原标题" onCommit={onCommit} />);
    act(() => input().focus());
    typeInto("会被拒绝的名字");
    await act(async () => { input().blur(); await Promise.resolve(); });
    expect(onCommit).toHaveBeenCalledWith("会被拒绝的名字");
    expect(input().value).toBe("原标题");
  });
  it("无自定义图标时显示默认文件图标，可点开设置（261214）", () => {
    render(<DocumentTitle title="标题" onCommit={onCommit} onChangeIcon={vi.fn()} />);
    const button = host.querySelector<HTMLButtonElement>("button.doc-title__icon")!;
    expect(button).toBeTruthy();
    expect(button.getAttribute("aria-label")).toBe("设置图标");
    expect(button.querySelector("svg")).toBeTruthy();
    expect(host.querySelector(".node-icon-glyph__emoji")).toBeNull();
  });

  it("已设置表情时图标位显示该表情，标题仍可编辑（261214）", () => {
    render(<DocumentTitle title="标题" onCommit={onCommit} icon="📝" onChangeIcon={vi.fn()} />);
    const button = host.querySelector("button.doc-title__icon")!;
    expect(button.textContent).toBe("📝");
    expect(input().value).toBe("标题");
  });

  it("只读态图标退成静态图形、不可点（261214）", () => {
    render(<DocumentTitle title="2026-12-14" readOnly icon="📝" onChangeIcon={vi.fn()} />);
    expect(host.querySelector("button.doc-title__icon")).toBeNull();
    expect(host.querySelector(".doc-title__icon--static")?.textContent).toBe("📝");
  });

  it("只读态（锁定 / 回收站 / 日记日期）只展示、无输入框", () => {
    render(<DocumentTitle title="2026-12-13" readOnly onCommit={onCommit} />);
    expect(host.querySelector("h1.doc-title--readonly")?.textContent).toBe("2026-12-13");
    expect(host.querySelector("input")).toBeNull();
  });

  it("外部改名在未聚焦时同步；聚焦编辑中不被覆盖", () => {
    render(<DocumentTitle title="旧标题" onCommit={onCommit} />);
    render(<DocumentTitle title="目录树改名" onCommit={onCommit} />);
    expect(input().value).toBe("目录树改名");

    act(() => input().focus());
    typeInto("正在输入");
    render(<DocumentTitle title="同步改名" onCommit={onCommit} />);
    expect(input().value).toBe("正在输入");
  });
});

describe("文档标题接线棘轮", () => {
  const read = (rel: string) => readFileSync(path.join(process.cwd(), "src", rel), "utf8");

  it("EditorTab 渲染标题；MultiTabEditor/DesktopLibrary/App 透传 title 与 onRenameTitle", () => {
    const editorTab = read("features/editor/EditorTab.tsx");
    expect(editorTab).toContain("<DocumentTitle");
    expect(editorTab).toContain("title={title}");
    expect(editorTab).toContain("readOnly={locked || titleReadOnly}");
    expect(editorTab).toContain("icon={icon}");
    expect(editorTab).toContain("onChangeIcon={onChangeIcon}");
    const multi = read("features/editor/MultiTabEditor.tsx");
    expect(multi).toContain("title={tab.title}");
    expect(multi).toContain("icon={tab.icon ?? null}");
    expect(multi).toContain("onChangeIcon={onChangeIcon ?");
    expect(multi).toContain('titleReadOnly={tab.space === "diary"}');
    expect(multi).toContain("onRenameTitle={onRenameTitle ?");
    const library = read("desktop/DesktopLibrary.tsx");
    expect(library).toContain("onRenameTitle: (noteId: string, title: string) => void");
    expect(library).toContain("onRenameTitle={onRenameTitle}");
    expect(library).toContain("onChangeIcon={onChangeIcon}");
    const app = read("App.tsx");
    expect(app).toContain("onChangeIcon={(noteId, icon) => {");
    expect(app).toContain("void setNodeIcon(node, icon)");
    expect(app).toContain("onRenameTitle={(noteId, title) => {");
    expect(app).toContain("sidebarTreeNodes.find((item) => item.noteFileId === noteId)");
    expect(app).toContain("return renameTreeNode(node.id, title)");
    expect(app).toContain("目录树尚未刷新，请稍后重试");
  });

  it("锁定态标题也走 Viewer 滚动内容 portal（不固定在 main 上/下）", () => {
    const editorTab = read("features/editor/EditorTab.tsx");
    expect(editorTab).toContain("title !== undefined && docTitleHost");
    expect(editorTab).not.toContain("{title !== undefined && locked && (");
    expect(read("features/editor/docTitleHost.ts")).toContain('".ne-viewer .ne-viewer-body"');
  });
});
