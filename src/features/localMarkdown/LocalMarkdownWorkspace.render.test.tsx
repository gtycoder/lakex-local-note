// @vitest-environment jsdom
/** 本地 Markdown 工作区（261228）：首开加载多目录/临时文件、笔记本式目录树、打开文件、脏状态关闭确认、保存。 */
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
  localMdImportAsset: vi.fn(),
  localMdImportRemoteAsset: vi.fn(),
  localMdCloseDirectory: vi.fn(),
  localMdRenameFile: vi.fn(),
  localMdMoveFile: vi.fn(),
  localMdDeleteFile: vi.fn(),
  localMdOpenExternal: vi.fn(),
  localMdRevealInFolder: vi.fn(),
}));
vi.mock("../../lib/native", () => ({ native: h }));
const promptState = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
const editor = vi.hoisted(() => ({ content: "", props: null as null | Record<string, unknown> }));
vi.mock("./LocalMarkdownEditor", async () => {
  const React = await import("react");
  const Comp = React.forwardRef(function MockEditor(props: Record<string, unknown>, ref: React.Ref<unknown>) {
    editor.props = props;
    React.useEffect(() => { editor.content = String(props.initialContent ?? ""); }, [props.initialContent]);
    React.useImperativeHandle(ref, () => ({
      getContent: () => editor.content,
      setContent: (markdown: string) => { editor.content = markdown; },
      focus: () => undefined,
    }));
    return React.createElement("div", { "data-testid": "md-editor" }, String(props.initialContent ?? ""));
  });
  return { LocalMarkdownEditor: Comp };
});
vi.mock("../../components/app/NamePromptDialog", async () => {
  const React = await import("react");
  function MockNamePrompt(props: { initialValue?: string; title?: string; error?: string | null; onSubmit?: (name: string) => void }) {
    promptState.props = props as unknown as Record<string, unknown>;
    const [value, setValue] = React.useState(String(props.initialValue ?? ""));
    React.useEffect(() => { setValue(String(props.initialValue ?? "")); }, [props.initialValue]);
    return (
      <div data-testid="name-prompt">
        <input data-testid="name-prompt-input" value={value} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setValue(event.target.value)} />
        <button data-testid="name-prompt-submit" onClick={() => props.onSubmit?.("new.md")}>提交名称</button>
        <button data-testid="name-prompt-submit-value" onClick={() => props.onSubmit?.(value)}>按输入提交</button>
        {props.error ? <span data-testid="name-prompt-error" role="alert">{props.error}</span> : null}
      </div>
    );
  }
  return { NamePromptDialog: MockNamePrompt };
});

import LocalMarkdownWorkspace from "./LocalMarkdownWorkspace";

const DIRECTORY = { id: "dir1", name: "vault", path: "/tmp/vault", addedAt: 1 };
const DIRECTORY2 = { id: "dir2", name: "notes", path: "/tmp/notes", addedAt: 3 };
const TEMP = { id: "tmp1", name: "loose.md", path: "/tmp/loose.md", addedAt: 2 };
const TREE = [
  { name: "sub", relPath: "sub", type: "directory" as const, children: [{ name: "deep.md", relPath: "sub/deep.md", type: "file" as const }] },
  { name: "a.md", relPath: "a.md", type: "file" as const },
];
const TREE2 = [
  { name: "b.md", relPath: "b.md", type: "file" as const },
];

let host: HTMLDivElement;
let root: Root;
const flush = (ms = 10) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
let onDirtyChange: ReturnType<typeof vi.fn>;
let registerSaveBeforeQuit: ReturnType<typeof vi.fn>;
let saver: (() => Promise<boolean>) | null;
let clipboardWrite: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  // TabStrip（与文档区共用）在活动标签变化时滚动到可见；jsdom 没有该方法。
  Element.prototype.scrollIntoView = vi.fn();
  clipboardWrite = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: clipboardWrite } });
  window.localStorage.clear();
  for (const fn of Object.values(h)) fn.mockReset();
  h.localMdGetState.mockResolvedValue({ directories: [DIRECTORY], tempFiles: [TEMP] });
  h.localMdListDirectory.mockImplementation(async (directoryId: string) => {
    if (directoryId === DIRECTORY.id) return TREE;
    if (directoryId === DIRECTORY2.id) return TREE2;
    return [];
  });
  h.localMdReadFile.mockResolvedValue({ name: "a.md", content: "hello", mtimeMs: 1, size: 5, sha256: "sha1", eol: "lf", bom: false });
  h.localMdWriteFile.mockResolvedValue({ ok: true, mtimeMs: 2, size: 13, sha256: "sha2" });
  h.localMdReadAsset.mockResolvedValue({ dataUrl: null });
  h.localMdImportAsset.mockImplementation(async (target: { relPath?: string }, name: string) => {
    const stem = String(target.relPath ?? "note").replace(/\.(md|markdown)$/i, "").split("/").pop() || "note";
    return { relPath: `assets/${stem}/${name}`, name };
  });
  h.localMdImportRemoteAsset.mockImplementation(async (target: { relPath?: string }, url: string, name?: string) => {
    const stem = String(target.relPath ?? "note").replace(/\.(md|markdown)$/i, "").split("/").pop() || "note";
    let base = (name ?? "").trim();
    if (!base) {
      try { base = decodeURIComponent(new URL(url).pathname.split("/").pop() || "image").replace(/\.[a-zA-Z0-9]+$/, ""); } catch { base = "image"; }
    }
    base = base.replace(/[\\/:*?"<>|[\]()#%&\s]+/g, "-") || "image";
    const file = `${base}.png`;
    return { relPath: `assets/${stem}/${file}`, name: file };
  });
  h.localMdOpenDirectoryDialog.mockResolvedValue(null);
  h.localMdOpenTempFilesDialog.mockResolvedValue(null);
  h.localMdRemoveTempFile.mockResolvedValue({ directories: [DIRECTORY], tempFiles: [] });
  h.localMdCloseDirectory.mockResolvedValue({ directories: [DIRECTORY2], tempFiles: [TEMP] });
  h.localMdOpenExternal.mockResolvedValue({ ok: true });
  h.localMdRevealInFolder.mockResolvedValue({ ok: true });
  h.localMdRenameFile.mockImplementation(async (target: { kind: string; directoryId?: string; relPath?: string; tempFileId?: string }, name: string) => {
    if (target.kind === "temp") {
      const item = { ...TEMP, name, path: "/tmp/" + name };
      return { state: { directories: [DIRECTORY], tempFiles: [item] }, target: { kind: "temp", tempFileId: target.tempFileId }, name, absolutePath: "/tmp/" + name, changed: true };
    }
    const oldRel = String(target.relPath ?? "");
    const parent = oldRel.includes("/") ? oldRel.slice(0, oldRel.lastIndexOf("/") + 1) : "";
    const relPath = parent + name;
    return { state: { directories: [DIRECTORY], tempFiles: [TEMP] }, target: { kind: "directory", directoryId: target.directoryId, relPath }, name, absolutePath: "/tmp/vault/" + relPath, relPath, tree: TREE, changed: true };
  });
  h.localMdMoveFile.mockImplementation(async (target: { relPath?: string }, destDirectoryId: string, destParentRelPath: string) => {
    const baseName = String(target.relPath ?? "a.md").split("/").pop() ?? "a.md";
    const relPath = (destParentRelPath ? destParentRelPath + "/" : "") + baseName;
    return { state: { directories: [DIRECTORY], tempFiles: [TEMP] }, target: { kind: "directory", directoryId: destDirectoryId, relPath }, name: baseName, absolutePath: "/tmp/vault/" + relPath, relPath, tree: TREE, changed: true };
  });
  h.localMdDeleteFile.mockImplementation(async (target: { kind: string; directoryId?: string }) => {
    if (target.kind === "directory") return { state: { directories: [DIRECTORY], tempFiles: [TEMP] }, directoryId: target.directoryId, tree: TREE.filter((node) => node.relPath !== "a.md") };
    return { state: { directories: [DIRECTORY], tempFiles: [] } };
  });
  onDirtyChange = vi.fn();
  saver = null;
  registerSaveBeforeQuit = vi.fn((fn: (() => Promise<boolean>) | null) => { saver = fn; });
  editor.content = ""; editor.props = null;
  promptState.props = null;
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
const fileRow = (name: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(".mdstudio-tree-file")].find((el) => (el.textContent ?? "").trim() === name)!;
const tempRow = (name: string): HTMLElement => [...document.querySelectorAll<HTMLElement>(".mdstudio-temp-file")].find((el) => (el.textContent ?? "").trim() === name)!;
const rootNames = () => [...document.querySelectorAll<HTMLElement>(".mdstudio-tree-list > .tree-item > .note-row")].map((el) => (el.querySelector(".note-row-copy strong")?.textContent ?? "").replace(/\d+$/, ""));
const toolbarButton = (label: string) => document.querySelector<HTMLButtonElement>(`.mdstudio-sidebar .sidebar-toolbar-row [aria-label="${label}"]`)!;
const openAction = (text: string) => [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-open-actions button")].find((b) => (b.textContent ?? "").trim() === text)!;
const fileContent = (target: { kind: string; relPath?: string; tempFileId?: string }) => ({
  name: target.kind === "directory" ? target.relPath ?? "x.md" : target.tempFileId ?? "x.md",
  content: "content:" + (target.kind === "directory" ? target.relPath : target.tempFileId),
  mtimeMs: 1, size: 5, sha256: "sha:" + (target.kind === "directory" ? target.relPath : target.tempFileId), eol: "lf", bom: false,
});
const moreButton = () => document.querySelector<HTMLButtonElement>('[aria-label="更多选项"]');
const triggerSaveShortcut = () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true })); };
const fileMenuEl = () => document.querySelector<HTMLElement>(".mdstudio-file-menu");
const openMoreMenu = async () => { await act(async () => { moreButton()!.click(); }); await flush(20); };
const clickMenuItem = async (text: string, selector = ".mdstudio-file-menu button") => {
  const button = byText(selector, text);
  expect(button, "菜单项 " + text).toBeTruthy();
  await act(async () => { button!.click(); });
  await flush(20);
};
const setInputValue = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

describe("LocalMarkdownWorkspace（261228 / 261229 多目录 + 笔记本式侧栏）", () => {
  it("首开读状态：目录根与临时文件按笔记本样式出现，临时置底，空态提示选择文件", async () => {
    await render();
    expect(document.querySelector("section.mdstudio-space[data-mdstudio-space=active]")).not.toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(h.localMdGetState).toHaveBeenCalledTimes(1);
    expect(h.localMdListDirectory).toHaveBeenCalledTimes(1);
    expect(h.localMdListDirectory).toHaveBeenCalledWith("dir1");
    expect(document.body.textContent).toContain("a.md");
    expect(document.body.textContent).toContain("loose.md");
    expect(document.body.textContent).toContain("选择或新建一个 Markdown 文件");
    // 本地侧栏复用文档目录栏的工具栏与树行样式：目录根 / 临时根都是 type-notebook 笔记本行。
    expect(document.querySelector(".mdstudio-sidebar .sidebar-toolbar-row .sidebar-toolbar-title")?.textContent).toBe("本地文件（不同步）");
    const dirRow = document.querySelector<HTMLElement>(".mdstudio-dir-row")!;
    const tempRowEl = document.querySelector<HTMLElement>(".mdstudio-temp-row")!;
    expect(dirRow.classList.contains("note-row")).toBe(true);
    expect(dirRow.classList.contains("tree-row")).toBe(true);
    expect(dirRow.classList.contains("type-notebook")).toBe(true);
    expect(tempRowEl.classList.contains("note-row")).toBe(true);
    expect(tempRowEl.classList.contains("type-notebook")).toBe(true);
    expect(dirRow.querySelector(".tree-chevron")).not.toBeNull();
    expect(dirRow.querySelector(".tree-row-icon")).not.toBeNull();
    expect(dirRow.querySelector(".note-row-copy strong")?.textContent).toBe("vault");
    expect(document.querySelector(".tree-children .mdstudio-tree-file")).not.toBeNull();
    // 临时文件默认置底：排在目录根之后。
    expect(rootNames()).toEqual(["vault", "临时文件"]);
    expect(dirRow.compareDocumentPosition(tempRowEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector(".mdstudio-sidebar-actions")).toBeNull();
    expect([...document.querySelectorAll<HTMLButtonElement>(".mdstudio-open-actions button")].map((b) => (b.textContent ?? "").trim())).toEqual(["打开目录", "打开文件"]);
  });

  it("临时文件根默认且一直存在、固定置底：没有目录和临时文件时也显示（0 项 + 添加提示）", async () => {
    h.localMdGetState.mockResolvedValue({ directories: [], tempFiles: [] });
    await render();
    expect(h.localMdListDirectory).not.toHaveBeenCalled();
    // 进入空间不自动拉起目录选择框。
    expect(h.localMdOpenDirectoryDialog).not.toHaveBeenCalled();
    expect(rootNames()).toEqual(["临时文件"]);
    const tempRoot = document.querySelector<HTMLElement>(".mdstudio-temp-row")!;
    expect(tempRoot.classList.contains("note-row")).toBe(true);
    expect(tempRoot.classList.contains("type-notebook")).toBe(true);
    expect(tempRoot.getAttribute("aria-expanded")).toBe("true");
    expect(tempRoot.textContent).toContain("临时文件0");
    expect(document.body.textContent).toContain("通过「打开文件」添加");
    expect(document.querySelector(".mdstudio-tree-list > .empty-list")).toBeNull();
    // 打开临时文件后仍只有这一个置底根；清理记录后也仍保留。
    h.localMdOpenTempFilesDialog.mockResolvedValue({
      state: { directories: [], tempFiles: [TEMP] },
      added: [TEMP],
    });
    h.localMdReadFile.mockResolvedValue(fileContent({ kind: "temp", tempFileId: "tmp1" }));
    await act(async () => { openAction("打开文件").click(); });
    await flush(30);
    expect(rootNames()).toEqual(["临时文件"]);
    expect(document.querySelector(".mdstudio-temp-file")?.textContent?.trim()).toBe("loose.md");
  });

  it("点击文件读取并进入编辑器；修改后标记未保存；顶栏不再有退出空间的关闭叉号（关闭文件走标签条）", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    expect(h.localMdReadFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" });
    expect(document.querySelector("[data-testid=md-editor]")?.textContent).toBe("hello");
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("已保存");
    expect(document.querySelector('[aria-label="关闭本地 Markdown"]')).toBeNull();

    editor.content = "changed";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("未保存");
  });

  it("临时文件可以移除记录但不删文件", async () => {
    await render();
    await act(async () => { tempRow("loose.md").click(); });
    await flush(20);
    expect(h.localMdReadFile).toHaveBeenCalledWith({ kind: "temp", tempFileId: "tmp1" });
    const remove = document.querySelector<HTMLButtonElement>('[aria-label="移除临时记录 loose.md"]')!;
    await act(async () => { remove.click(); });
    await flush(20);
    expect(h.localMdRemoveTempFile).toHaveBeenCalledWith("tmp1");
    expect(document.body.textContent).not.toContain("loose.md");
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
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    await act(async () => { tempRow("loose.md").click(); });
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
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    expect(tabLabels()).toEqual(["a.md", "loose.md"]);
  });

  it("打开文件支持一次选择多个 Markdown：批量进入标签并激活第一个", async () => {
    const second = { id: "tmp2", name: "second.md", path: "/tmp/second.md", addedAt: 3 };
    h.localMdGetState.mockResolvedValue({ directories: [DIRECTORY], tempFiles: [] });
    h.localMdOpenTempFilesDialog.mockResolvedValue({ state: { directories: [DIRECTORY], tempFiles: [TEMP, second] }, added: [TEMP, second] });
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    const openFiles = openAction("打开文件");
    await act(async () => { openFiles.click(); });
    await flush(30);
    expect(h.localMdOpenTempFilesDialog).toHaveBeenCalledTimes(1);
    expect(tabLabels()).toEqual(["loose.md", "second.md"]);
    expect(tab("loose.md").getAttribute("aria-selected")).toBe("true");
  });

  it("新建 Markdown 会追加新标签，已有标签保持打开（入口在目录根的 + 动作）", async () => {
    h.localMdCreateFile.mockResolvedValue({
      directoryId: "dir1", tree: [...TREE, { name: "new.md", relPath: "new.md", type: "file" }], relPath: "new.md", name: "new.md",
    });
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    const create = document.querySelector<HTMLButtonElement>('[aria-label="在「vault」中新建 Markdown"]')!;
    await act(async () => { create.click(); });
    await flush(10);
    // 默认格式就是 .md：输入框默认值与占位符都不带后缀（提交时由主进程自动补 .md）。
    expect(promptState.props?.initialValue).toBe("未命名");
    expect(String(promptState.props?.placeholder ?? "")).not.toContain(".md");
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-testid="name-prompt-submit"]')!.click(); });
    await flush(30);
    expect(h.localMdCreateFile).toHaveBeenCalledWith("dir1", "", "new.md");
    expect(tabLabels()).toEqual(["a.md", "new.md"]);
    expect(tab("new.md").getAttribute("aria-selected")).toBe("true");
  });

  it("目录行可折叠/展开，全部收起生效；临时文件区可折叠", async () => {
    await render();
    expect(document.body.textContent).toContain("a.md");
    const dirRow = () => document.querySelector<HTMLElement>(".mdstudio-dir-row")!;
    await act(async () => { dirRow().click(); });
    await flush();
    expect(document.body.textContent).not.toContain("a.md");
    expect(dirRow().getAttribute("aria-expanded")).toBe("false");
    await act(async () => { dirRow().click(); });
    await flush();
    expect(document.body.textContent).toContain("a.md");
    // 嵌套子目录行同样可折叠。
    const folder = [...document.querySelectorAll<HTMLElement>(".mdstudio-tree-list .type-group")].find((el) => el.textContent?.trim() === "sub")!;
    expect(document.body.textContent).not.toContain("deep.md");
    await act(async () => { folder.click(); });
    await flush();
    expect(document.body.textContent).toContain("deep.md");
    await act(async () => { folder.click(); });
    await flush();
    expect(document.body.textContent).not.toContain("deep.md");
    await act(async () => { toolbarButton("全部收起").click(); });
    await flush();
    expect(document.body.textContent).not.toContain("a.md");
    expect(document.body.textContent).not.toContain("loose.md");
    // 临时文件区可单独展开。
    const tempRoot = document.querySelector<HTMLElement>(".mdstudio-temp-row")!;
    await act(async () => { tempRoot.click(); });
    await flush();
    expect(document.body.textContent).toContain("loose.md");
  });

  it("多目录：多个目录各为一个笔记本根，临时文件置底；树与标签按目录隔离，移除目录只移除该目录", async () => {
    h.localMdGetState.mockResolvedValue({ directories: [DIRECTORY, DIRECTORY2], tempFiles: [TEMP] });
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    h.localMdCloseDirectory.mockResolvedValue({ directories: [DIRECTORY2], tempFiles: [TEMP] });
    await render();
    expect(h.localMdListDirectory).toHaveBeenCalledWith("dir1");
    expect(h.localMdListDirectory).toHaveBeenCalledWith("dir2");
    expect(rootNames()).toEqual(["vault", "notes", "临时文件"]);
    expect(document.body.textContent).toContain("a.md");
    expect(document.body.textContent).toContain("b.md");

    await act(async () => { fileRow("b.md").click(); });
    await flush(20);
    expect(h.localMdReadFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir2", relPath: "b.md" });
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    expect(tabLabels()).toEqual(["b.md", "a.md"]);

    // 移除 vault：当前活动文件保存后关闭其标签，切到 notes 的 b.md；notes 与临时文件保留。
    const remove = document.querySelector<HTMLButtonElement>('[aria-label="移除目录 vault"]')!;
    await act(async () => { remove.click(); });
    await flush(30);
    expect(h.localMdCloseDirectory).toHaveBeenCalledWith("dir1");
    expect(rootNames()).toEqual(["notes", "临时文件"]);
    expect(tabLabels()).toEqual(["b.md"]);
    expect(tab("b.md").getAttribute("aria-selected")).toBe("true");
    expect(document.body.textContent).not.toContain("a.md");
    expect(document.body.textContent).toContain("loose.md");
  });

  it("打开目录对话框：新目录追加为新的笔记本根并展开，已有目录/标签保持打开", async () => {
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    h.localMdOpenDirectoryDialog.mockResolvedValue({
      state: { directories: [DIRECTORY, DIRECTORY2], tempFiles: [TEMP] },
      directoryId: "dir2",
      tree: TREE2,
    });
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    const openDir = openAction("打开目录");
    await act(async () => { openDir.click(); });
    await flush(30);
    expect(h.localMdOpenDirectoryDialog).toHaveBeenCalledTimes(1);
    expect(rootNames()).toEqual(["vault", "notes", "临时文件"]);
    expect(document.body.textContent).toContain("b.md");
    expect(tabLabels()).toEqual(["a.md"]);
    expect(tab("a.md").getAttribute("aria-selected")).toBe("true");
    expect(h.localMdListDirectory).toHaveBeenCalledTimes(1);
  });

  it("关闭当前标签先保存未保存内容，再切到相邻标签；右键关闭其他只留当前", async () => {
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    await act(async () => { tempRow("loose.md").click(); });
    await flush(20);

    editor.content = "changed loose";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await act(async () => { tab("loose.md").querySelector<HTMLElement>(".tab-close")!.click(); });
    await flush(30);
    expect(h.localMdWriteFile).toHaveBeenCalledWith({ kind: "temp", tempFileId: "tmp1" }, "changed loose", "sha:tmp1");
    expect(tabLabels()).toEqual(["a.md"]);
    expect(tab("a.md").getAttribute("aria-selected")).toBe("true");

    // 再开一个临时文件，用与文档区共用的右键菜单「关闭其他」：当前右键的标签保留并激活
    await act(async () => { tempRow("loose.md").click(); });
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
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = "changed";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    const sendSave = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true }));
    act(() => { sendSave(); });
    await flush();
    expect(h.localMdWriteFile).not.toHaveBeenCalled();

    await act(async () => { root.render(<LocalMarkdownWorkspace visible />); });
    act(() => { sendSave(); });
    await flush();
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
  });

  it("阅读/源码图标切换保留未保存草稿，重新挂载不丢编辑；顶栏不再有保存按钮", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    // 顶栏操作区：阅读（书本）/ 源码（代码）/ 更多选项三个图标钮；保存按钮已移除（自动保存 + ⌘S）。
    expect(byText(".mdstudio-topbar-actions button", "保存")).toBeUndefined();
    const reading = document.querySelector<HTMLButtonElement>('[aria-label="阅读"]')!;
    const source = document.querySelector<HTMLButtonElement>('[aria-label="源码"]')!;
    expect(reading).not.toBeNull();
    expect(source).not.toBeNull();
    expect(reading.getAttribute("aria-pressed")).toBe("true");
    expect(source.getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector(".mdstudio-file-menu")).toBeNull();
    editor.content = "draft before switch";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await act(async () => { source.click(); });
    await flush(30);
    expect(editor.props?.sourceMode).toBe(true);
    expect(editor.props?.initialContent).toBe("draft before switch");
    expect(document.querySelector("[data-testid=md-editor]")?.textContent).toBe("draft before switch");
    expect(document.querySelector<HTMLButtonElement>('[aria-label="源码"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector<HTMLButtonElement>('[aria-label="阅读"]')!.getAttribute("aria-pressed")).toBe("false");
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="阅读"]')!.click(); });
    await flush(30);
    expect(editor.props?.sourceMode).toBe(false);
    expect(document.querySelector("[data-testid=md-editor]")?.textContent).toBe("draft before switch");
    expect(document.querySelector<HTMLButtonElement>('[aria-label="阅读"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("未保存");
  });

  it("保存后晚到的 onDocChange（内容仍等于已保存内容）不会重新标脏；真正新编辑仍标脏", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = "changed";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("未保存");

    await act(async () => { triggerSaveShortcut(); });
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
    await act(async () => { fileRow("a.md").click(); });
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
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = "unsavable";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await act(async () => { triggerSaveShortcut(); });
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

  it("自动保存：停止编辑 1.2s 后防抖写盘，连续编辑合并保存最新内容", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = "auto one";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("未保存");
    await flush(500);
    editor.content = "auto two";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await flush(700);
    expect(h.localMdWriteFile).not.toHaveBeenCalled();
    await flush(700);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
    expect(h.localMdWriteFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" }, "auto two", "sha1");
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("已保存");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("自动保存：外部冲突时停下并显示冲突横幅，不自动覆盖；用户确认覆盖后才恢复", async () => {
    h.localMdWriteFile.mockResolvedValueOnce({ ok: false, reason: "conflict", mtimeMs: 9, size: 9, sha256: "disk-new" });
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = "conflict auto";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await flush(1300);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".mdstudio-banner")?.textContent).toContain("磁盘上的文件已被其他程序修改");
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("未保存");
    await flush(500);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
    await act(async () => { byText(".mdstudio-banner button", "覆盖磁盘版本")!.click(); });
    await flush(30);
    expect(h.localMdWriteFile).toHaveBeenLastCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" }, "conflict auto", "disk-new");
    expect(document.querySelector(".mdstudio-banner")).toBeNull();
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("已保存");
  });

  it("自动保存：输入法组合输入期间暂停，compositionend 后再落盘", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    const space = document.querySelector(".mdstudio-space")!;
    editor.content = "ime text";
    act(() => {
      space.dispatchEvent(new Event("compositionstart", { bubbles: true }));
      (editor.props!.onDocChange as () => void)();
    });
    await flush(1300);
    expect(h.localMdWriteFile).not.toHaveBeenCalled();
    act(() => { space.dispatchEvent(new Event("compositionend", { bubbles: true })); });
    await flush(1300);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
    expect(h.localMdWriteFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" }, "ime text", "sha1");
  });

  it("附件管理：保存前把内嵌 data:image 图片转存 assets/，正文写相对路径（同图去重），并把编辑器内容同步为相对路径", async () => {
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3rAAAAAElFTkSuQmCC";
    const dataUrl = "data:image/png;base64," + png;
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = `![a](${dataUrl})\n\n![b](${dataUrl})\n\n![](data:image/jpeg;base64,AAAA)`;
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await flush(1300);
    expect(h.localMdImportAsset).toHaveBeenCalledTimes(2);
    expect(h.localMdImportAsset).toHaveBeenCalledWith(
      { kind: "directory", directoryId: "dir1", relPath: "a.md" },
      "a.png",
      expect.any(ArrayBuffer),
    );
    expect(h.localMdImportAsset).toHaveBeenNthCalledWith(
      2,
      { kind: "directory", directoryId: "dir1", relPath: "a.md" },
      "image.jpg",
      expect.any(ArrayBuffer),
    );
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
    const written = h.localMdWriteFile.mock.calls[0][1] as string;
    expect(written).toBe("![a](assets/a/a.png)\n\n![b](assets/a/a.png)\n\n![](assets/a/image.jpg)");
    expect(written).not.toContain("data:image");
    expect(editor.content).toBe(written);
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("已保存");
  });

  it("附件目录：目录树展示 assets/<笔记名>/ 与图片（无新建 Markdown 按钮）；点击图片按相对路径读取并预览", async () => {
    const assetTree = [
      {
        name: "assets", relPath: "assets", type: "directory" as const, assetDir: true,
        children: [{
          name: "a", relPath: "assets/a", type: "directory" as const, assetDir: true,
          children: [{ name: "架构图.png", relPath: "assets/a/架构图.png", type: "image" as const }],
        }],
      },
      { name: "a.md", relPath: "a.md", type: "file" as const },
    ];
    h.localMdListDirectory.mockResolvedValue(assetTree);
    h.localMdReadAsset.mockResolvedValue({ dataUrl: "data:image/png;base64,AAAA" });
    await render();
    let assetsRows = document.querySelectorAll<HTMLElement>(".mdstudio-tree-assets");
    expect(assetsRows).toHaveLength(1);
    const assetsRow = assetsRows[0];
    expect(assetsRow).not.toBeNull();
    expect(assetsRow.querySelector(".tree-row-action")).toBeNull();
    await act(async () => { assetsRow.click(); });
    await flush(20);
    assetsRows = document.querySelectorAll<HTMLElement>(".mdstudio-tree-assets");
    expect(assetsRows).toHaveLength(2);
    expect(assetsRows[1].textContent).toContain("a");
    expect(assetsRows[1].querySelector(".tree-row-action")).toBeNull();
    await act(async () => { assetsRows[1].click(); });
    await flush(20);
    const imageRow = document.querySelector<HTMLElement>(".mdstudio-tree-asset")!;
    expect(imageRow.textContent).toContain("架构图.png");
    await act(async () => { imageRow.click(); });
    await flush(20);
    expect(h.localMdReadAsset).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "__asset_preview__.md" }, "assets/a/架构图.png");
    expect(document.querySelector(".mdstudio-asset-preview img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(document.querySelector(".mdstudio-asset-preview")?.textContent).toContain("架构图.png");
    await act(async () => { byText(".mdstudio-asset-preview button", "关闭")!.click(); });
    await flush(10);
    expect(document.querySelector(".mdstudio-asset-preview")).toBeNull();
  });

  it("远程图片：WYSIWYG 粘贴回调按当前文件落盘 assets/<笔记名>/ 并刷新目录树，失败提示透传到横幅", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    const importRemoteImage = editor.props!.importRemoteImage as (url: string, alt?: string) => Promise<string>;
    expect(typeof importRemoteImage).toBe("function");
    const before = h.localMdListDirectory.mock.calls.length;
    let relPath = "";
    await act(async () => { relPath = await importRemoteImage("https://example.com/a.png", "示意图"); });
    await flush(20);
    expect(relPath).toBe("assets/a/示意图.png");
    expect(h.localMdImportRemoteAsset).toHaveBeenCalledWith(
      { kind: "directory", directoryId: "dir1", relPath: "a.md" },
      "https://example.com/a.png",
      "示意图",
    );
    expect(h.localMdListDirectory.mock.calls.length).toBeGreaterThan(before);
    await act(async () => { (editor.props!.onRemoteImageError as (message: string) => void)("网络图片下载失败：HTTP 403"); });
    expect(document.body.textContent).toContain("网络图片下载失败：HTTP 403");
  });

  it("远程图片兜底：保存前下载 Markdown 里的远程图片并替换为相对路径（保留 alt/title，协议相对地址补 https）", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = '![示意图](https://example.com/a.png "标题")\n\n![](//cdn.example.com/pic.jpg)';
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await flush(1300);
    expect(h.localMdImportRemoteAsset).toHaveBeenCalledTimes(2);
    expect(h.localMdImportRemoteAsset).toHaveBeenNthCalledWith(
      1,
      { kind: "directory", directoryId: "dir1", relPath: "a.md" },
      "https://example.com/a.png",
      "示意图",
    );
    expect(h.localMdImportRemoteAsset).toHaveBeenNthCalledWith(
      2,
      { kind: "directory", directoryId: "dir1", relPath: "a.md" },
      "https://cdn.example.com/pic.jpg",
      undefined,
    );
    const written = h.localMdWriteFile.mock.calls[0][1] as string;
    expect(written).toBe('![示意图](assets/a/示意图.png "标题")\n\n![](assets/a/pic.png)');
    expect(written).not.toContain("http");
    expect(editor.content).toBe(written);
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("已保存");
  });

  it("远程图片失败：保留原远程链接、保存不失败并提示；冷却期内自动保存不重复重试", async () => {
    h.localMdImportRemoteAsset.mockRejectedValueOnce(new Error("下载失败: HTTP 404（该地址不可用，不再重试）"));
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = "![缺图](https://example.com/missing.png)";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await flush(1300);
    expect(h.localMdImportRemoteAsset).toHaveBeenCalledTimes(1);
    expect(h.localMdWriteFile.mock.calls[0][1]).toBe("![缺图](https://example.com/missing.png)");
    expect(document.body.textContent).toContain("网络图片下载失败，已保留原链接：下载失败: HTTP 404");
    expect(document.querySelector(".mdstudio-save-state")?.textContent).toBe("已保存");
    // 继续编辑触发第二次自动保存：失败地址仍在冷却期，不重复发起下载
    editor.content = "![缺图](https://example.com/missing.png)\n\n继续写";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await flush(1300);
    expect(h.localMdImportRemoteAsset).toHaveBeenCalledTimes(1);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(2);
    expect(h.localMdWriteFile.mock.calls[1][1]).toBe("![缺图](https://example.com/missing.png)\n\n继续写");
  });

  it("远程图片竞态：插件下载中自动保存不阻塞（保留远程链接），插件完成后再次保存写本地路径，只下载一次", async () => {
    let resolveImport: (value: { relPath: string; name: string }) => void = () => undefined;
    h.localMdImportRemoteAsset.mockImplementationOnce(() => new Promise((resolve) => { resolveImport = resolve; }));
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    const importRemoteImage = editor.props!.importRemoteImage as (url: string, alt?: string) => Promise<string>;
    editor.content = "![示意图](https://example.com/a.png)";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    let pluginPromise: Promise<string> = Promise.resolve("");
    await act(async () => { pluginPromise = importRemoteImage("https://example.com/a.png", "示意图"); });
    editor.content = "![示意图](https://example.com/a.png)\n\n继续写";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await flush(1300);
    expect(h.localMdImportRemoteAsset).toHaveBeenCalledTimes(1);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
    expect(h.localMdWriteFile.mock.calls[0][1]).toBe("![示意图](https://example.com/a.png)\n\n继续写");
    let relPath = "";
    await act(async () => {
      resolveImport({ relPath: "assets/a/示意图.png", name: "示意图.png" });
      relPath = await pluginPromise;
    });
    expect(relPath).toBe("assets/a/示意图.png");
    // 插件拿到相对路径后替换节点 src，触发新一轮自动保存
    editor.content = "![示意图](assets/a/示意图.png)\n\n继续写";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await flush(1300);
    expect(h.localMdImportRemoteAsset).toHaveBeenCalledTimes(1);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(2);
    expect(h.localMdWriteFile.mock.calls[1][1]).toBe("![示意图](assets/a/示意图.png)\n\n继续写");
  });

  it("更多选项：无文件时不显示菜按钮；菜单只列本地可做项；复制路径/系统打开/在文件夹中显示可用", async () => {
    await render();
    expect(moreButton()).toBeNull();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    await openMoreMenu();
    expect(fileMenuEl()).not.toBeNull();
    const revealLabel = /Mac|iPhone|iPad/.test(navigator.platform || "") ? "在访达中显示" : "在资源管理器中显示";
    const items = [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-file-menu .ln-menu__item")].map((el) => (el.textContent ?? "").trim());
    expect(items).toEqual(["复制路径", "在文件列表中显示当前文件", "使用默认应用打开", revealLabel, "重命名", "将文件移动到…", "删除文件"]);
    // 没有对应数据模型 / 后续再做的 Obsidian 项不出现。
    for (const skipped of ["收藏", "合并", "增加笔记属性", "版本历史", "导出为 PDF", "在笔记中查找"]) {
      expect(document.querySelector(".mdstudio-file-menu")?.textContent ?? "").not.toContain(skipped);
    }
    // 使用默认应用打开
    await clickMenuItem("使用默认应用打开");
    expect(h.localMdOpenExternal).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" });
    // 菜单关闭有 150ms 退场相位，等它卸载。
    await flush(180);
    expect(fileMenuEl()).toBeNull();
    // 在访达/资源管理器中显示
    await openMoreMenu();
    await clickMenuItem(revealLabel);
    expect(h.localMdRevealInFolder).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" });
    // 复制绝对路径
    await openMoreMenu();
    await clickMenuItem("复制路径");
    await flush(20);
    expect(document.querySelector(".context-menu-submenu")).not.toBeNull();
    await clickMenuItem("复制绝对路径", ".context-menu-submenu button");
    expect(clipboardWrite).toHaveBeenLastCalledWith("/tmp/vault/a.md");
    expect(document.body.textContent).toContain("已复制绝对路径");
    // 复制相对路径
    await openMoreMenu();
    await clickMenuItem("复制路径");
    await flush(20);
    await clickMenuItem("复制相对路径", ".context-menu-submenu button");
    expect(clipboardWrite).toHaveBeenLastCalledWith("a.md");
    expect(document.body.textContent).toContain("已复制相对路径");
  });

  it("更多选项：在文件列表中显示当前文件会展开目录根并滚动到活动行", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    await act(async () => { document.querySelector<HTMLElement>(".mdstudio-dir-row")!.click(); });
    await flush();
    expect(document.querySelector('[data-mdstudio-file-key="dir:dir1:a.md"]')).toBeNull();
    (Element.prototype.scrollIntoView as unknown as ReturnType<typeof vi.fn>).mockClear();
    await openMoreMenu();
    await clickMenuItem("在文件列表中显示当前文件");
    await flush(120);
    const row = document.querySelector<HTMLElement>('[data-mdstudio-file-key="dir:dir1:a.md"]');
    expect(row).not.toBeNull();
    expect(row!.classList.contains("active")).toBe(true);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("更多选项：重命名先保存再调用主进程，成功后更新标签与活动目标；同名错误留在弹窗内", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = "changed";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await openMoreMenu();
    await clickMenuItem("重命名");
    await flush(20);
    expect(promptState.props?.title).toBe("重命名文件");
    expect(promptState.props?.initialValue).toBe("a.md");
    expect(promptState.props?.submitText).toBe("重命名");
    const input = document.querySelector<HTMLInputElement>('[data-testid="name-prompt-input"]')!;
    await setInputValue(input, "renamed.md");
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-testid="name-prompt-submit-value"]')!.click(); });
    await flush(60);
    expect(h.localMdWriteFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" }, "changed", "sha1");
    expect(h.localMdRenameFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" }, "renamed.md");
    expect(tabLabels()).toEqual(["renamed.md"]);
    expect(tab("renamed.md").getAttribute("aria-selected")).toBe("true");
    expect(editor.content).toBe("changed");
    expect(document.body.textContent).toContain("已重命名为 renamed.md");
    // 活动目标切到新路径：再次保存写到新文件。
    editor.content = "changed again";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await act(async () => { triggerSaveShortcut(); });
    await flush(30);
    expect(h.localMdWriteFile).toHaveBeenLastCalledWith({ kind: "directory", directoryId: "dir1", relPath: "renamed.md" }, "changed again", "sha2");
    // 重名 / 非法名称：错误显示在弹窗内且弹窗不关闭。
    h.localMdRenameFile.mockRejectedValueOnce(new Error("同名文件已存在：b.md"));
    await openMoreMenu();
    await clickMenuItem("重命名");
    await flush(20);
    await act(async () => { document.querySelector<HTMLButtonElement>('[data-testid="name-prompt-submit-value"]')!.click(); });
    await flush(30);
    expect(document.querySelector('[data-testid="name-prompt-error"]')?.textContent).toBe("同名文件已存在：b.md");
  });

  it("更多选项：将文件移动到…列出其它文件夹并迁移活动目标；临时文件不提供相对路径与移动", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    await openMoreMenu();
    await clickMenuItem("将文件移动到…");
    await flush(20);
    const dest = byText(".context-menu-submenu button", "sub");
    expect(dest).toBeTruthy();
    const listCallsBefore = h.localMdListDirectory.mock.calls.length;
    await act(async () => { dest!.click(); });
    await flush(80);
    expect(h.localMdMoveFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" }, "dir1", "sub");
    expect(document.body.textContent).toContain("已移动到 sub/a.md");
    expect(h.localMdListDirectory.mock.calls.length).toBeGreaterThan(listCallsBefore);
    editor.content = "moved";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    await act(async () => { triggerSaveShortcut(); });
    await flush(30);
    expect(h.localMdWriteFile).toHaveBeenLastCalledWith({ kind: "directory", directoryId: "dir1", relPath: "sub/a.md" }, "moved", "sha1");

    // 临时文件：不提供「将文件移动到…」，复制路径只有绝对路径。
    await act(async () => { tempRow("loose.md").click(); });
    await flush(20);
    await openMoreMenu();
    expect(byText(".mdstudio-file-menu button", "将文件移动到…")).toBeUndefined();
    await clickMenuItem("复制路径");
    await flush(20);
    expect(byText(".context-menu-submenu button", "复制绝对路径")).toBeTruthy();
    expect(byText(".context-menu-submenu button", "复制相对路径")).toBeUndefined();
    await clickMenuItem("复制绝对路径", ".context-menu-submenu button");
    expect(clipboardWrite).toHaveBeenLastCalledWith("/tmp/loose.md");
  });

  it("更多选项：删除文件需确认并移到回收站，关闭标签后切到剩余标签；取消不删除", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    await act(async () => { tempRow("loose.md").click(); });
    await flush(20);
    await act(async () => { tab("a.md").click(); });
    await flush(20);
    // 取消：不调用删除 IPC。
    await openMoreMenu();
    await clickMenuItem("删除文件");
    await flush(20);
    const cancel = byText(".ln-dialog__actions button", "取消");
    expect(cancel).toBeTruthy();
    await act(async () => { cancel!.click(); });
    await flush(20);
    expect(h.localMdDeleteFile).not.toHaveBeenCalled();
    expect(tabLabels()).toEqual(["a.md", "loose.md"]);
    // 确认删除：主进程返回新树，活动文件回落到剩余标签。
    await openMoreMenu();
    await clickMenuItem("删除文件");
    await flush(20);
    const confirmButton = byText(".ln-dialog__actions button", "移到回收站");
    expect(confirmButton).toBeTruthy();
    await act(async () => { confirmButton!.click(); });
    await flush(80);
    expect(h.localMdDeleteFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" });
    expect(tabLabels()).toEqual(["loose.md"]);
    expect(tab("loose.md").getAttribute("aria-selected")).toBe("true");
    expect(document.body.textContent).toContain("已移到系统回收站");
  });
});
