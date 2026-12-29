// @vitest-environment jsdom
/** 本地 Markdown 工作区（261228）：首开加载目录/临时文件、打开文件、脏状态关闭确认、保存。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  localMdGetState: vi.fn(),
  localMdListDirectory: vi.fn(),
  localMdReadFile: vi.fn(),
  localMdWriteFile: vi.fn(),
  localMdOpenDirectoryDialog: vi.fn(),
  localMdOpenTempFilesDialog: vi.fn(),
  localMdCreateFile: vi.fn(),
  localMdRemoveTempFile: vi.fn(),
  localMdReadAsset: vi.fn(),
  localMdCloseDirectory: vi.fn(),
}));
vi.mock("../../lib/native", () => ({ native: h }));
const editor = vi.hoisted(() => ({ content: "", props: null as null | Record<string, unknown> }));
vi.mock("./LocalMarkdownEditor", async () => {
  const React = await import("react");
  const Comp = React.forwardRef(function MockEditor(props: Record<string, unknown>, ref: React.Ref<unknown>) {
    editor.props = props;
    React.useEffect(() => { editor.content = String(props.initialContent ?? ""); }, [props.initialContent]);
    React.useImperativeHandle(ref, () => ({
      getContent: () => editor.content,
      focus: () => undefined,
    }));
    return React.createElement("div", { "data-testid": "md-editor" }, String(props.initialContent ?? ""));
  });
  return { LocalMarkdownEditor: Comp };
});
vi.mock("../../components/app/NamePromptDialog", () => ({
  NamePromptDialog: ({ onSubmit }: { onSubmit?: (name: string) => void }) => (
    <button data-testid="name-prompt-submit" onClick={() => onSubmit?.("new.md")}>提交名称</button>
  ),
}));

import LocalMarkdownWorkspace from "./LocalMarkdownWorkspace";

const DIRECTORY = { id: "dir1", name: "vault", path: "/tmp/vault", addedAt: 1 };
const TEMP = { id: "tmp1", name: "loose.md", path: "/tmp/loose.md", addedAt: 2 };
const TREE = [
  { name: "sub", relPath: "sub", type: "directory" as const, children: [{ name: "deep.md", relPath: "sub/deep.md", type: "file" as const }] },
  { name: "a.md", relPath: "a.md", type: "file" as const },
];

let host: HTMLDivElement;
let root: Root;
const flush = (ms = 10) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const onClose = vi.fn();
let onDirtyChange: ReturnType<typeof vi.fn>;
let registerSaveBeforeQuit: ReturnType<typeof vi.fn>;
let saver: (() => Promise<boolean>) | null;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  // TabStrip（与文档区共用）在活动标签变化时滚动到可见；jsdom 没有该方法。
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  for (const fn of Object.values(h)) fn.mockReset();
  h.localMdGetState.mockResolvedValue({ directory: DIRECTORY, tempFiles: [TEMP] });
  h.localMdListDirectory.mockResolvedValue(TREE);
  h.localMdReadFile.mockResolvedValue({ name: "a.md", content: "hello", mtimeMs: 1, size: 5, sha256: "sha1", eol: "lf", bom: false });
  h.localMdWriteFile.mockResolvedValue({ ok: true, mtimeMs: 2, size: 13, sha256: "sha2" });
  h.localMdReadAsset.mockResolvedValue({ dataUrl: null });
  h.localMdRemoveTempFile.mockResolvedValue({ directory: DIRECTORY, tempFiles: [] });
  onClose.mockReset();
  onDirtyChange = vi.fn();
  saver = null;
  registerSaveBeforeQuit = vi.fn((fn: (() => Promise<boolean>) | null) => { saver = fn; });
  editor.content = ""; editor.props = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});
async function render(overrides: { visible?: boolean } = {}) {
  await act(async () => {
    root.render(
      <LocalMarkdownWorkspace
        onClose={onClose}
        onDirtyChange={onDirtyChange as unknown as (dirty: boolean) => void}
        registerSaveBeforeQuit={registerSaveBeforeQuit as unknown as (saver: (() => Promise<boolean>) | null) => void}
        {...overrides}
      />,
    );
  });
  await flush(30);
}
const byText = (selector: string, text: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll<HTMLButtonElement>(selector)].find((el) => (el.textContent ?? "").trim() === text);
const tabLabels = () => [...document.querySelectorAll<HTMLButtonElement>('.tab-items [role="tab"]')].map((el) => el.getAttribute("title"));
const tab = (title: string) => [...document.querySelectorAll<HTMLButtonElement>('.tab-items [role="tab"]')].find((el) => el.getAttribute("title") === title)!;
const fileContent = (target: { kind: string; relPath?: string; tempFileId?: string }) => ({
  name: target.kind === "directory" ? target.relPath ?? "x.md" : target.tempFileId ?? "x.md",
  content: "content:" + (target.kind === "directory" ? target.relPath : target.tempFileId),
  mtimeMs: 1, size: 5, sha256: "sha:" + (target.kind === "directory" ? target.relPath : target.tempFileId), eol: "lf", bom: false,
});

describe("LocalMarkdownWorkspace（261228）", () => {
  it("首开读状态：目录树与临时文件出现，空态提示选择文件", async () => {
    await render();
    expect(document.querySelector("section.mdstudio-space[data-mdstudio-space=active]")).not.toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(h.localMdGetState).toHaveBeenCalledTimes(1);
    expect(h.localMdListDirectory).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("a.md");
    expect(document.body.textContent).toContain("loose.md");
    expect(document.body.textContent).toContain("选择或新建一个 Markdown 文件");
    expect(document.querySelector(".mdstudio-format-bar")).toBeNull();
  });

  it("点击文件读取并进入编辑器；修改后关闭弹保存/不保存/取消，再点保存并关闭会写盘并关闭", async () => {
    await render();
    const file = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { file.click(); });
    await flush(20);
    expect(h.localMdReadFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" });
    expect(document.querySelector("[data-testid=md-editor]")?.textContent).toBe("hello");
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("已保存");

    editor.content = "changed";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("未保存");

    act(() => { document.querySelector<HTMLButtonElement>('[aria-label="关闭本地 Markdown"]')!.click(); });
    await flush();
    const dialog = document.querySelector(".mdstudio-unsaved-dialog");
    expect(dialog?.textContent).toContain("保存并关闭？");
    const buttons = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-unsaved-dialog button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["取消", "不保存并关闭", "保存并关闭"]);
    const cancel = buttons.find((b) => b.textContent === "取消")!;
    await act(async () => { cancel.click(); });
    await flush();
    expect(document.querySelector(".mdstudio-unsaved-dialog")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    act(() => { document.querySelector<HTMLButtonElement>('[aria-label="关闭本地 Markdown"]')!.click(); });
    await flush();
    const saveClose = byText(".mdstudio-unsaved-dialog button", "保存并关闭")!;
    await act(async () => { saveClose.click(); });
    await flush(30);
    expect(h.localMdWriteFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" }, "changed", "sha1");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("不保存并关闭不写盘；临时文件可以移除记录但不删文件", async () => {
    await render();
    const temp = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-temp-list .mdstudio-tree-file")][0];
    await act(async () => { temp.click(); });
    await flush(20);
    expect(h.localMdReadFile).toHaveBeenCalledWith({ kind: "temp", tempFileId: "tmp1" });
    const remove = document.querySelector<HTMLButtonElement>('[aria-label="移除临时记录 loose.md"]')!;
    await act(async () => { remove.click(); });
    await flush(20);
    expect(h.localMdRemoveTempFile).toHaveBeenCalledWith("tmp1");
    expect(document.body.textContent).not.toContain("loose.md");

    await render();
    const file = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { file.click(); });
    await flush(20);
    editor.content = "discard me";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    act(() => { document.querySelector<HTMLButtonElement>('[aria-label="关闭本地 Markdown"]')!.click(); });
    await flush();
    const discard = byText(".mdstudio-unsaved-dialog button", "不保存并关闭")!;
    await act(async () => { discard.click(); });
    await flush();
    expect(h.localMdWriteFile).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("状态读取失败显示错误而不是假空态", async () => {
    h.localMdGetState.mockRejectedValue(new Error("state unreadable"));
    await render();
    expect(document.body.textContent).toContain("读取本地 Markdown 状态失败");
    expect(document.body.textContent).toContain("state unreadable");
    expect(document.body.textContent).not.toContain("选择或新建一个 Markdown 文件");
  });

  it("多标签：目录文件与临时文件同时打开，切换标签不丢其它标签", async () => {
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    const dirFile = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { dirFile.click(); });
    await flush(20);
    const tempFile = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-temp-list .mdstudio-tree-file")][0];
    await act(async () => { tempFile.click(); });
    await flush(20);

    expect(tabLabels()).toEqual(["a.md", "loose.md"]);
    expect(tab("loose.md").getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector("[data-testid=md-editor]")?.textContent).toBe("content:tmp1");

    await act(async () => { tab("a.md").click(); });
    await flush(20);
    expect(tab("a.md").getAttribute("aria-selected")).toBe("true");
    expect(tab("loose.md").getAttribute("aria-selected")).toBe("false");
    expect(document.querySelector("[data-testid=md-editor]")?.textContent).toBe("content:a.md");
    // 再次点目录文件不重复开标签
    await act(async () => { dirFile.click(); });
    await flush(20);
    expect(tabLabels()).toEqual(["a.md", "loose.md"]);
  });

  it("打开文件支持一次选择多个 Markdown：批量进入标签并激活第一个", async () => {
    const second = { id: "tmp2", name: "second.md", path: "/tmp/second.md", addedAt: 3 };
    h.localMdGetState.mockResolvedValue({ directory: DIRECTORY, tempFiles: [] });
    h.localMdOpenTempFilesDialog.mockResolvedValue({ state: { directory: DIRECTORY, tempFiles: [TEMP, second] }, added: [TEMP, second] });
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    const openFiles = byText(".mdstudio-sidebar-actions button", "打开文件")!;
    await act(async () => { openFiles.click(); });
    await flush(30);
    expect(h.localMdOpenTempFilesDialog).toHaveBeenCalledTimes(1);
    expect(tabLabels()).toEqual(["loose.md", "second.md"]);
    expect(tab("loose.md").getAttribute("aria-selected")).toBe("true");
  });

  it("新建 Markdown 会追加新标签，已有标签保持打开", async () => {
    h.localMdCreateFile.mockResolvedValue({
      tree: [...TREE, { name: "new.md", relPath: "new.md", type: "file" }], relPath: "new.md", name: "new.md",
    });
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    const dirFile = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { dirFile.click(); });
    await flush(20);
    const create = byText(".mdstudio-sidebar-actions button", "新建")!;
    await act(async () => { create.click(); });
    await flush(10);
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-testid="name-prompt-submit"]')!.click(); });
    await flush(30);
    expect(h.localMdCreateFile).toHaveBeenCalledWith("dir1", "", "new.md");
    expect(tabLabels()).toEqual(["a.md", "new.md"]);
    expect(tab("new.md").getAttribute("aria-selected")).toBe("true");
  });

  it("关闭当前标签先保存未保存内容，再切到相邻标签；右键关闭其他只留当前", async () => {
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    const dirFile = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { dirFile.click(); });
    await flush(20);
    const tempFile = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-temp-list .mdstudio-tree-file")][0];
    await act(async () => { tempFile.click(); });
    await flush(20);

    editor.content = "changed loose";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await act(async () => { tab("loose.md").querySelector<HTMLElement>(".tab-close")!.click(); });
    await flush(30);
    expect(h.localMdWriteFile).toHaveBeenCalledWith({ kind: "temp", tempFileId: "tmp1" }, "changed loose", "sha:tmp1");
    expect(tabLabels()).toEqual(["a.md"]);
    expect(tab("a.md").getAttribute("aria-selected")).toBe("true");

    // 再开一个临时文件，用与文档区共用的右键菜单「关闭其他」：当前右键的标签保留并激活
    await act(async () => { tempFile.click(); });
    await flush(20);
    expect(tabLabels()).toEqual(["a.md", "loose.md"]);
    act(() => { tab("a.md").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 12 })); });
    await flush(20);
    const menu = [...document.querySelectorAll<HTMLElement>(".context-menu")].find((el) => el.textContent?.includes("关闭其他"))!;
    expect(menu.textContent).not.toContain("钉住");
    const closeOthers = [...menu.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "关闭其他")!;
    await act(async () => { closeOthers.click(); });
    await flush(30);
    expect(tabLabels()).toEqual(["a.md"]);
    expect(tab("a.md").getAttribute("aria-selected")).toBe("true");
  });

  it("嵌入空间页：隐藏时不响应 ⌘S，重新可见后才保存", async () => {
    await render({ visible: false });
    expect(document.querySelector("section.mdstudio-space[data-mdstudio-space=idle]")).not.toBeNull();
    const file = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { file.click(); });
    await flush(20);
    editor.content = "changed";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    const sendSave = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true }));
    act(() => { sendSave(); });
    await flush();
    expect(h.localMdWriteFile).not.toHaveBeenCalled();

    await act(async () => { root.render(<LocalMarkdownWorkspace onClose={onClose} visible />); });
    act(() => { sendSave(); });
    await flush();
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
  });

  it("渲染/源码切换保留未保存草稿，重新挂载不丢编辑", async () => {
    await render();
    const file = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { file.click(); });
    await flush(20);
    editor.content = "draft before switch";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await act(async () => { byText(".mdstudio-mode-switch button", "源码")!.click(); });
    await flush(30);
    expect(editor.props?.sourceMode).toBe(true);
    expect(editor.props?.initialContent).toBe("draft before switch");
    expect(document.querySelector("[data-testid=md-editor]")?.textContent).toBe("draft before switch");
    await act(async () => { byText(".mdstudio-mode-switch button", "渲染")!.click(); });
    await flush(30);
    expect(editor.props?.sourceMode).toBe(false);
    expect(document.querySelector("[data-testid=md-editor]")?.textContent).toBe("draft before switch");
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("未保存");
  });

  it("保存后晚到的 onDocChange（内容仍等于已保存内容）不会重新标脏；真正新编辑仍标脏", async () => {
    await render();
    const file = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { file.click(); });
    await flush(20);
    editor.content = "changed";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("未保存");

    await act(async () => { byText(".mdstudio-topbar-actions button", "保存")!.click(); });
    await flush(30);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("已保存");

    // 模拟 Crepe markdownUpdated 防抖晚到：编辑器内容没有再变。
    act(() => { (editor.props!.onDocChange as () => void)(); });
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("已保存");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    // 真正的新编辑仍然要标脏。
    editor.content = "changed again";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("未保存");
  });
  it("退出闸接线：脏状态上报；保存成功返回 true，外部冲突返回 false", async () => {
    await render();
    const file = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { file.click(); });
    await flush(20);
    expect(saver).not.toBeNull();
    editor.content = "changed before quit";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    let ok = false;
    await act(async () => { ok = await saver!(); });
    await flush(20);
    expect(ok).toBe(true);
    expect(h.localMdWriteFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" }, "changed before quit", "sha1");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    h.localMdWriteFile.mockResolvedValueOnce({ ok: false, reason: "conflict", mtimeMs: 9, size: 9, sha256: "disk-new" });
    editor.content = "changed again";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    let ok2 = true;
    await act(async () => { ok2 = await saver!(); });
    await flush(10);
    expect(ok2).toBe(false);
    expect(document.querySelector(".mdstudio-banner")?.textContent).toContain("磁盘上的文件已被其他程序修改");
  });

  it("保存失败（如文件被外部删除）可放弃修改并关闭标签，不卡死", async () => {
    h.localMdWriteFile.mockRejectedValueOnce(new Error("文件不存在或已被移动，无法保存"));
    await render();
    const file = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-tree-file")].find((b) => b.textContent === "a.md")!;
    await act(async () => { file.click(); });
    await flush(20);
    editor.content = "unsavable";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await act(async () => { byText(".mdstudio-topbar-actions button", "保存")!.click(); });
    await flush(30);
    expect(document.querySelector(".mdstudio-banner--error")?.textContent).toContain("保存失败：文件不存在或已被移动，无法保存");
    const discard = byText(".mdstudio-banner--error button", "放弃修改并关闭")!;
    expect(discard).toBeTruthy();
    await act(async () => { discard.click(); });
    await flush(30);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
    expect(tabLabels()).toEqual([]);
    expect(document.querySelector("[data-testid=md-editor]")).toBeNull();
  });
});
