// @vitest-environment jsdom
/** 本地 Markdown 工作区（261228）：首开加载多目录/历史打开、笔记本式目录树、打开文件、脏状态关闭确认、保存。 */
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
  localMdGetDroppedFilePath: vi.fn(),
  localMdRegisterDroppedFiles: vi.fn(),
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
const editor = vi.hoisted(() => ({
  content: "",
  props: null as null | Record<string, unknown>,
  activeOrder: 0,
  jumpCalls: [] as Array<{ order: number; line: number }>,
}));
vi.mock("./LocalMarkdownEditor", async () => {
  const React = await import("react");
  const Comp = React.forwardRef(function MockEditor(props: Record<string, unknown>, ref: React.Ref<unknown>) {
    editor.props = props;
    React.useEffect(() => { editor.content = String(props.initialContent ?? ""); }, [props.initialContent]);
    React.useImperativeHandle(ref, () => ({
      getContent: () => editor.content,
      setContent: (markdown: string) => { editor.content = markdown; },
      focus: () => undefined,
      getActiveHeadingOrder: () => editor.activeOrder,
      jumpToHeading: (order: number, line: number) => { editor.jumpCalls.push({ order, line }); },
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
  h.localMdGetDroppedFilePath.mockImplementation((file: File & { testPath?: string }) => file.testPath ?? "");
  h.localMdRegisterDroppedFiles.mockImplementation(async (paths: string[]) => {
    const added = paths.map((filePath, index) => ({ id: "drop" + index, name: filePath.split("/").pop() ?? filePath, path: filePath, addedAt: 1000 + index }));
    return { state: { directories: [DIRECTORY], tempFiles: [...added, TEMP] }, added };
  });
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
  editor.content = ""; editor.props = null; editor.activeOrder = 0; editor.jumpCalls = [];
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
const toolbarButton = (label: string) => document.querySelector<HTMLButtonElement>(`.mdstudio-sidebar .space-head [aria-label="${label}"]`)!;
const openAction = (label: string) => document.querySelector<HTMLButtonElement>(`.mdstudio-sidebar .space-head [aria-label="${label}"]`)!;
const headerActionLabels = () => [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-sidebar .space-head .space-head__actions button")].map((button) => button.getAttribute("aria-label"));
const dropFile = (name: string, testPath: string, type = "") => {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "testPath", { value: testPath });
  return file;
};
const fireDrag = async (target: EventTarget, type: string, files: File[], types: string[] = ["Files"]) => {
  const event = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
  const dataTransfer = {
    files,
    items: files.map((file) => ({ kind: "file", type: file.type, getAsFile: () => file })),
    types,
    dropEffect: "none",
  };
  Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
  await act(async () => { target.dispatchEvent(event); });
  await flush(20);
  return { event, dataTransfer };
};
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

const findBar = () => document.querySelector<HTMLElement>(".mdstudio-findbar");
const findInput = () => document.querySelector<HTMLInputElement>(".mdstudio-findbar input");
const outlineRows = () => [...document.querySelectorAll<HTMLElement>(".mdstudio-outline .outline-item")];
const outlineTexts = () => outlineRows().map((row) => row.querySelector(".outline-item__text")?.textContent ?? "");
const statusBar = () => document.querySelector<HTMLElement>(".mdstudio-statusbar");
const pressKey = async (target: EventTarget, key: string, init: KeyboardEventInit = {}) => {
  await act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })); });
  await flush(20);
};
const openWithContent = async (content: string, name = "a.md") => {
  h.localMdReadFile.mockImplementation(async (target: { kind: string; relPath?: string; tempFileId?: string }) => ({
    ...fileContent(target),
    name: target.kind === "directory" ? target.relPath ?? name : target.tempFileId ?? name,
    content,
  }));
  await render();
  await act(async () => { fileRow(name).click(); });
  await flush(30);
};

describe("LocalMarkdownWorkspace（261228 / 261229 多目录 + 笔记本式侧栏）", () => {
  it("首开读状态：目录根按笔记本样式、历史打开为独立分组样式（图标 / 字号与目录区分），后者置底", async () => {
    await render();
    expect(document.querySelector("section.mdstudio-space[data-mdstudio-space=active]")).not.toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(h.localMdGetState).toHaveBeenCalledTimes(1);
    expect(h.localMdListDirectory).toHaveBeenCalledTimes(1);
    expect(h.localMdListDirectory).toHaveBeenCalledWith("dir1");
    expect(document.body.textContent).toContain("a.md");
    expect(document.body.textContent).toContain("loose.md");
    expect(document.body.textContent).toContain("选择或新建一个 Markdown 文件");
    // 本地侧栏复用文档目录栏的工具栏 / 目录树行；261231 第四轮追加：历史打开不是目录 / 笔记本，
    // 根 = type-group + mdstudio-history-row（非 type-notebook），History 图标；文件 = FileClock + 独立样式。
    // 261231 第四轮：顶栏名「本地」（侧栏外仍叫「本地文件」）；「不同步」chip 保留并缩小；5 个动作常驻。
    expect(document.querySelector(".mdstudio-sidebar .space-head .space-title__name")?.textContent).toBe("本地");
    expect(document.querySelector(".mdstudio-sidebar .space-head .space-title__name")?.getAttribute("title")).toBe("本地");
    expect(document.querySelector(".mdstudio-sidebar .space-head .space-title__chip")?.textContent).toBe("不同步");
    expect(headerActionLabels()).toEqual(["隐藏附件目录", "刷新目录", "全部收起", "打开目录", "打开文件"]);
    expect(document.querySelector(".mdstudio-open-actions")).toBeNull();
    expect(document.querySelector(".mdstudio-quickopen-trigger")).toBeNull();
    const dirRow = document.querySelector<HTMLElement>(".mdstudio-dir-row")!;
    const tempRowEl = document.querySelector<HTMLElement>(".mdstudio-temp-row")!;
    expect(dirRow.classList.contains("note-row")).toBe(true);
    expect(dirRow.classList.contains("tree-row")).toBe(true);
    expect(dirRow.classList.contains("type-notebook")).toBe(true);
    expect(tempRowEl.classList.contains("note-row")).toBe(true);
    expect(tempRowEl.classList.contains("type-group")).toBe(true);
    expect(tempRowEl.classList.contains("mdstudio-history-row")).toBe(true);
    expect(tempRowEl.classList.contains("type-notebook")).toBe(false);
    expect(dirRow.querySelector(".tree-row-icon svg")?.getAttribute("class")).toContain("lucide-folder");
    expect(tempRowEl.querySelector(".tree-row-icon svg")?.getAttribute("class")).toContain("lucide-history");
    const dirFileRow = document.querySelector<HTMLElement>(".mdstudio-tree-file:not(.mdstudio-history-file)")!;
    const historyFileRow = document.querySelector<HTMLElement>(".mdstudio-history-file")!;
    expect(dirFileRow.querySelector(".tree-row-icon svg")?.getAttribute("class")).toContain("lucide-file-text");
    expect(historyFileRow.querySelector(".tree-row-icon svg")?.getAttribute("class")).toContain("lucide-file-clock");
    // 说明文字「只登记引用…」已按用户第四轮追加移除；空态操作提示仍在。
    expect(document.body.textContent).not.toContain("只登记引用");
    expect(dirRow.querySelector(".tree-chevron")).not.toBeNull();
    expect(dirRow.querySelector(".tree-row-icon")).not.toBeNull();
    expect(dirRow.querySelector(".note-row-copy strong")?.textContent).toBe("vault");
    expect(document.querySelector(".tree-children .mdstudio-tree-file")).not.toBeNull();
    // 历史打开默认置底：排在目录根之后（F9 更名）。
    expect(rootNames()).toEqual(["vault", "历史打开"]);
    expect(dirRow.compareDocumentPosition(tempRowEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector(".mdstudio-sidebar-actions")).toBeNull();
  });

  it("历史打开根默认且一直存在、固定置底：没有目录和记录时也显示（0 项 + 添加提示）", async () => {
    h.localMdGetState.mockResolvedValue({ directories: [], tempFiles: [] });
    await render();
    expect(h.localMdListDirectory).not.toHaveBeenCalled();
    // 进入空间不自动拉起目录选择框。
    expect(h.localMdOpenDirectoryDialog).not.toHaveBeenCalled();
    expect(rootNames()).toEqual(["历史打开"]);
    const tempRoot = document.querySelector<HTMLElement>(".mdstudio-temp-row")!;
    expect(tempRoot.classList.contains("note-row")).toBe(true);
    expect(tempRoot.classList.contains("type-group")).toBe(true);
    expect(tempRoot.classList.contains("mdstudio-history-row")).toBe(true);
    expect(tempRoot.classList.contains("type-notebook")).toBe(false);
    expect(tempRoot.querySelector(".tree-row-icon svg")?.getAttribute("class")).toContain("lucide-history");
    expect(tempRoot.getAttribute("aria-expanded")).toBe("true");
    expect(tempRoot.textContent).toContain("历史打开0");
    expect(document.body.textContent).toContain("点击顶栏打开文件，或将 .md 文件拖进来");
    expect(document.querySelector(".mdstudio-tree-list > .empty-list")).toBeNull();
    // 空态也无体部打开按钮 / 快速打开；顶栏 5 个动作常驻（含「本地」+ 缩小「不同步」）。
    expect(headerActionLabels()).toEqual(["隐藏附件目录", "刷新目录", "全部收起", "打开目录", "打开文件"]);
    expect(document.querySelector(".mdstudio-open-actions")).toBeNull();
    expect(document.querySelector(".mdstudio-quickopen-trigger")).toBeNull();
    expect(document.querySelector(".mdstudio-center-actions")).toBeNull();
    expect(byText(".mdstudio-center button", "打开本地目录")).toBeUndefined();
    expect(byText(".mdstudio-center button", "打开 Markdown 文件")).toBeUndefined();
    expect(document.querySelector(".mdstudio-sidebar .space-head .space-title__name")?.textContent).toBe("本地");
    expect(document.querySelector(".mdstudio-sidebar .space-head .space-title__chip")?.textContent).toBe("不同步");
    // 打开记录后仍只有这一个置底根；清理记录后也仍保留。
    h.localMdOpenTempFilesDialog.mockResolvedValue({
      state: { directories: [], tempFiles: [TEMP] },
      added: [TEMP],
    });
    h.localMdReadFile.mockResolvedValue(fileContent({ kind: "temp", tempFileId: "tmp1" }));
    await act(async () => { openAction("打开文件").click(); });
    await flush(30);
    expect(rootNames()).toEqual(["历史打开"]);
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

  it("历史打开可以移除记录但不删文件", async () => {
    await render();
    await act(async () => { tempRow("loose.md").click(); });
    await flush(20);
    expect(h.localMdReadFile).toHaveBeenCalledWith({ kind: "temp", tempFileId: "tmp1" });
    const remove = document.querySelector<HTMLButtonElement>('[aria-label="移除历史打开记录 loose.md"]')!;
    await act(async () => { remove.click(); });
    await flush(20);
    expect(h.localMdRemoveTempFile).toHaveBeenCalledWith("tmp1");
    expect(document.querySelector(".mdstudio-temp-file")).toBeNull();
    // F6：记录失效后最近打开保留但置灰（不再属于任何已登记根），点击可重新选择。
    const stale = document.querySelector<HTMLButtonElement>(".mdstudio-recent__row");
    expect(stale?.getAttribute("aria-label")).toBe("重新选择 文件 loose.md");
    expect(stale?.textContent).toContain("目录或记录已失效，点击重新选择");
  });

  it("状态读取失败显示错误而不是假空态", async () => {
    h.localMdGetState.mockRejectedValue(new Error("state unreadable"));
    await render();
    expect(document.body.textContent).toContain("读取本地 Markdown 状态失败");
    expect(document.body.textContent).toContain("state unreadable");
    expect(document.body.textContent).not.toContain("选择或新建一个 Markdown 文件");
  });

  it("多标签：目录文件与历史打开同时打开，切换标签不丢其它标签", async () => {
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
    const create = document.querySelector<HTMLButtonElement>('[aria-label="在「vault」中新建 Markdown 文件"]')!;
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

  it("目录行可折叠/展开，全部收起生效；历史打开区可折叠", async () => {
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
    // 历史打开区可单独展开。
    const tempRoot = document.querySelector<HTMLElement>(".mdstudio-temp-row")!;
    await act(async () => { tempRoot.click(); });
    await flush();
    expect(document.body.textContent).toContain("loose.md");
  });

  it("多目录：多个目录各为一个笔记本根，历史打开置底；树与标签按目录隔离，移除目录只移除该目录", async () => {
    h.localMdGetState.mockResolvedValue({ directories: [DIRECTORY, DIRECTORY2], tempFiles: [TEMP] });
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    h.localMdCloseDirectory.mockResolvedValue({ directories: [DIRECTORY2], tempFiles: [TEMP] });
    await render();
    expect(h.localMdListDirectory).toHaveBeenCalledWith("dir1");
    expect(h.localMdListDirectory).toHaveBeenCalledWith("dir2");
    expect(rootNames()).toEqual(["vault", "notes", "历史打开"]);
    expect(document.body.textContent).toContain("a.md");
    expect(document.body.textContent).toContain("b.md");

    await act(async () => { fileRow("b.md").click(); });
    await flush(20);
    expect(h.localMdReadFile).toHaveBeenCalledWith({ kind: "directory", directoryId: "dir2", relPath: "b.md" });
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    expect(tabLabels()).toEqual(["b.md", "a.md"]);

    // 移除 vault：当前活动文件保存后关闭其标签，切到 notes 的 b.md；notes 与历史打开保留。
    const remove = document.querySelector<HTMLButtonElement>('[aria-label="移除目录 vault"]')!;
    await act(async () => { remove.click(); });
    await flush(30);
    expect(h.localMdCloseDirectory).toHaveBeenCalledWith("dir1");
    expect(rootNames()).toEqual(["notes", "历史打开"]);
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
    expect(rootNames()).toEqual(["vault", "notes", "历史打开"]);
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

    // 再开一个历史打开文件，用与文档区共用的右键菜单「关闭其他」：当前右键的标签保留并激活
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

  it("编辑/源码图标切换保留未保存草稿，重新挂载不丢编辑；顶栏不再有保存按钮", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    // 顶栏操作区：编辑（所见即所得）/ 源码（代码）/ 大纲 / 专注 / 更多选项；保存按钮已移除（自动保存 + ⌘S）。
    expect(byText(".mdstudio-topbar-actions button", "保存")).toBeUndefined();
    const reading = document.querySelector<HTMLButtonElement>('[aria-label="编辑"]')!;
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
    expect(document.querySelector<HTMLButtonElement>('[aria-label="编辑"]')!.getAttribute("aria-pressed")).toBe("false");
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="编辑"]')!.click(); });
    await flush(30);
    expect(editor.props?.sourceMode).toBe(false);
    expect(document.querySelector("[data-testid=md-editor]")?.textContent).toBe("draft before switch");
    expect(document.querySelector<HTMLButtonElement>('[aria-label="编辑"]')!.getAttribute("aria-pressed")).toBe("true");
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

  it("代码块复制成功给出轻提示（Lakex viewer 同口径；不改复制内容）", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    await act(async () => { (editor.props!.onCopyCode as (code: string) => void)("console.log(1)"); });
    expect(document.querySelector(".mdstudio-banner[role=status]")?.textContent).toContain("已复制代码");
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

  it("更多选项：将文件移动到…列出其它文件夹并迁移活动目标；历史打开不提供相对路径与移动", async () => {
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

    // 历史打开：不提供「将文件移动到…」，复制路径只有绝对路径。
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

  it("F1 顶栏路径按钮：点击在文件列表定位；历史打开显示根名；tooltip 给完整路径", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    let pathButton = document.querySelector<HTMLButtonElement>(".mdstudio-filepath")!;
    expect(pathButton).not.toBeNull();
    expect(pathButton.textContent).toBe("vault");
    expect(pathButton.getAttribute("aria-label")).toContain("/tmp/vault/a.md");
    // tooltip 给完整路径（Tooltip 聚焦 300ms 后显示；不再用原生 title）。
    await act(async () => { pathButton.focus(); });
    await flush(340);
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("/tmp/vault/a.md");
    await act(async () => { pathButton.blur(); });
    // 收起目录根后点路径 → 展开祖先并滚动到活动行。
    await act(async () => { document.querySelector<HTMLElement>(".mdstudio-dir-row")!.click(); });
    await flush();
    expect(document.querySelector('[data-mdstudio-file-key="dir:dir1:a.md"]')).toBeNull();
    (Element.prototype.scrollIntoView as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => { pathButton.click(); });
    await flush(120);
    const row = document.querySelector<HTMLElement>('[data-mdstudio-file-key="dir:dir1:a.md"]')!;
    expect(row).not.toBeNull();
    expect(row.classList.contains("active")).toBe(true);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    // 历史打开：显示对应根名。
    await act(async () => { tempRow("loose.md").click(); });
    await flush(20);
    pathButton = document.querySelector<HTMLButtonElement>(".mdstudio-filepath")!;
    expect(pathButton.textContent).toBe("历史打开");
    expect(pathButton.getAttribute("aria-label")).toContain("/tmp/loose.md");
  });

  it("F2 编辑 / 源码命名与状态栏提示同步（渲染态 tooltip 写明可编辑）", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    const edit = document.querySelector<HTMLButtonElement>('[aria-label="编辑"]')!;
    expect(edit).not.toBeNull();
    expect(document.querySelector('[aria-label="阅读"]')).toBeNull();
    expect(edit.getAttribute("aria-pressed")).toBe("true");
    expect(statusBar()?.textContent).toContain("所见即所得编辑，可切换源码");
    await act(async () => { edit.focus(); });
    await flush(340);
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain("所见即所得，可编辑");
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="源码"]')!.click(); });
    await flush(30);
    expect(editor.props?.sourceMode).toBe(true);
    expect(statusBar()?.textContent).toContain("源码模式，直接编辑 Markdown 原文");
  });

  it("F3 文内查找：⌘F 打开共用查找条，输入 / 计数 / 上下 / Enter / Esc，切模式保留查询（不做替换）", async () => {
    await openWithContent("hello world hello", "a.md");
    await pressKey(window, "f", { metaKey: true });
    expect(findBar()).not.toBeNull();
    expect(findBar()!.getAttribute("role")).toBe("search");
    expect(findBar()!.textContent).not.toContain("替换");
    expect(document.activeElement).toBe(findInput());
    await setInputValue(findInput()!, "hello");
    await flush(30);
    expect(editor.props?.findQuery).toBe("hello");
    // 编辑器报告命中数（真实渲染态 / 源码态由 decoration 实现；此处验证查找条与工作区接线）。
    await act(async () => { (editor.props!.onFindMatches as (report: { count: number; truncated: boolean }) => void)({ count: 3, truncated: false }); });
    expect(document.querySelector("[data-find-count]")?.textContent).toBe("1/3");
    await pressKey(findInput()!, "Enter");
    expect(document.querySelector("[data-find-count]")?.textContent).toBe("2/3");
    await pressKey(findInput()!, "Enter", { shiftKey: true });
    expect(document.querySelector("[data-find-count]")?.textContent).toBe("1/3");
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="下一个匹配"]')!.click(); });
    await flush(10);
    expect(document.querySelector("[data-find-count]")?.textContent).toBe("2/3");
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="上一个匹配"]')!.click(); });
    await flush(10);
    expect(document.querySelector("[data-find-count]")?.textContent).toBe("1/3");
    // 切到源码态：查询保留并重新定位；查找条保持。
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="源码"]')!.click(); });
    await flush(30);
    expect(editor.props?.sourceMode).toBe(true);
    expect(editor.props?.findQuery).toBe("hello");
    expect(findBar()).not.toBeNull();
    await pressKey(findInput()!, "Escape");
    expect(findBar()).toBeNull();
    expect(editor.props?.findQuery).toBe("");
    // 再次 ⌘F 重新打开，保留上次查询并聚焦输入框。
    await pressKey(window, "f", { metaKey: true });
    expect(findBar()).not.toBeNull();
    expect(findInput()?.value).toBe("hello");
    expect(document.activeElement).toBe(findInput());
  });

  it("F4 大纲：标题列表 / 当前高亮 / 点击跳转 / 折叠 / 筛选 / 顶栏停靠 / 随正文更新", async () => {
    await openWithContent("# 标题一\n\n正文\n\n## 小节\n\n### 细节\n\n# 标题二\n");
    expect(outlineTexts()).toEqual(["标题一", "小节", "细节", "标题二"]);
    expect(outlineRows().map((row) => row.querySelector(".outline-item__level")?.textContent)).toEqual(["H1", "H2", "H3", "H1"]);
    // 当前高亮：渲染态/源码态统一由编辑器句柄返回标题序号（mock 默认 0）。
    await flush(120);
    expect(outlineRows()[0].classList.contains("outline-item--selected")).toBe(true);
    // 点击第二项 → 跳转（源码态用 Markdown 行号 5）；当前高亮切换。
    await act(async () => { outlineRows()[1].click(); });
    await flush(20);
    expect(editor.jumpCalls).toEqual([{ order: 1, line: 5 }]);
    expect(outlineRows()[1].classList.contains("outline-item--selected")).toBe(true);
    // 折叠父级：后代隐藏；展开全部恢复。
    await act(async () => { outlineRows()[0].querySelector<HTMLButtonElement>(".outline-item__fold")!.click(); });
    await flush(10);
    expect(outlineTexts()).toEqual(["标题一", "标题二"]);
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="展开全部大纲"]')!.click(); });
    await flush(10);
    expect(outlineTexts()).toEqual(["标题一", "小节", "细节", "标题二"]);
    // 筛选只保留命中项及祖先。
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="筛选大纲"]')!.click(); });
    await flush(10);
    const filterInput = document.querySelector<HTMLInputElement>(".mdstudio-outline .dock-filter-input")!;
    await setInputValue(filterInput, "细节");
    await flush(10);
    expect(outlineTexts()).toEqual(["标题一", "小节", "细节"]);
    await setInputValue(filterInput, "不存在");
    await flush(10);
    expect(document.querySelector(".mdstudio-outline .ln-empty")?.textContent).toBe("无匹配条目");
    await setInputValue(filterInput, "");
    await flush(10);
    // 滚动 → 当前标题按编辑器返回序号更新（mock activeOrder = 2）。
    editor.activeOrder = 2;
    await act(async () => { document.querySelector(".mdstudio-main")!.dispatchEvent(new Event("scroll")); });
    await flush(120);
    expect(outlineRows()[2].classList.contains("outline-item--selected")).toBe(true);
    // 顶栏入口：隐藏 / 显示大纲并记设备本地偏好。
    const outlineButton = () => document.querySelector<HTMLButtonElement>('.mdstudio-topbar-actions [aria-label="大纲"]')!;
    expect(outlineButton().getAttribute("aria-pressed")).toBe("true");
    await act(async () => { outlineButton().click(); });
    await flush(10);
    expect(document.querySelector(".mdstudio-outline")).toBeNull();
    expect(window.localStorage.getItem("lakex.localMarkdown.outlineOpen")).toBe("0");
    await act(async () => { outlineButton().click(); });
    await flush(10);
    expect(document.querySelector(".mdstudio-outline")).not.toBeNull();
    // 正文变更（onMarkdownChange，防抖 220ms）→ 大纲更新。
    await act(async () => { (editor.props!.onMarkdownChange as (markdown: string) => void)("# 新标题\n\n正文"); });
    await flush(320);
    expect(outlineTexts()).toEqual(["新标题"]);
  });

  it("F4 大纲空态：本文没有标题；无标题文档也提供顶栏开关", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(30);
    expect(outlineRows()).toHaveLength(0);
    expect(document.querySelector(".mdstudio-outline .ln-empty")?.textContent).toBe("本文没有标题");
    expect(document.querySelector('.mdstudio-topbar-actions [aria-label="大纲"]')).not.toBeNull();
  });



  it("F5 侧栏可拖宽：自己的宽度键 + 键盘 / 双击复位 + aria", async () => {
    window.localStorage.setItem("lakex.localMarkdown.sidebarWidth", "320");
    await render();
    const mdstudio = document.querySelector<HTMLElement>(".mdstudio")!;
    expect(mdstudio.style.getPropertyValue("--mdstudio-sidebar-width")).toBe("320px");
    const handle = document.querySelector<HTMLElement>('[role="separator"][aria-label="调整本地文件侧栏宽度"]')!;
    expect(handle).not.toBeNull();
    expect(handle.getAttribute("aria-valuenow")).toBe("320");
    await pressKey(handle, "ArrowRight");
    expect(mdstudio.style.getPropertyValue("--mdstudio-sidebar-width")).toBe("328px");
    expect(window.localStorage.getItem("lakex.localMarkdown.sidebarWidth")).toBe("328");
    expect(handle.getAttribute("aria-valuenow")).toBe("328");
    // 双击复位：回到默认 260 并删掉本机键。
    await act(async () => { handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); });
    await flush(10);
    expect(mdstudio.style.getPropertyValue("--mdstudio-sidebar-width")).toBe("260px");
    expect(window.localStorage.getItem("lakex.localMarkdown.sidebarWidth")).toBeNull();
    expect(handle.getAttribute("aria-valuenow")).toBe("260");
  });

  it("F6 最近打开：成功打开后记入空态；点击直接打开；清空记录", async () => {
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(30);
    const stored = JSON.parse(window.localStorage.getItem("lakex.localMarkdown.recent") ?? "[]");
    expect(stored).toEqual([expect.objectContaining({ kind: "file", path: "/tmp/vault/a.md", name: "a.md" })]);
    await act(async () => { tab("a.md").querySelector<HTMLElement>(".tab-close")!.click(); });
    await flush(30);
    expect(document.querySelector(".mdstudio-recent__title")?.textContent).toBe("最近打开");
    const row = document.querySelector<HTMLButtonElement>(".mdstudio-recent__row")!;
    expect(row.getAttribute("aria-label")).toBe("打开 文件 a.md");
    expect(row.textContent).toContain("a.md");
    expect(row.textContent).toContain("/tmp/vault/a.md");
    expect(document.querySelector(".mdstudio-recent__time")?.textContent).toBe("刚刚");
    await act(async () => { row.click(); });
    await flush(30);
    expect(h.localMdReadFile).toHaveBeenCalledTimes(2);
    expect(h.localMdReadFile).toHaveBeenLastCalledWith({ kind: "directory", directoryId: "dir1", relPath: "a.md" });
    expect(tabLabels()).toEqual(["a.md"]);
    await act(async () => { tab("a.md").querySelector<HTMLElement>(".tab-close")!.click(); });
    await flush(30);
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="清空最近记录"]')!.click(); });
    await flush(10);
    expect(document.querySelector(".mdstudio-recent")).toBeNull();
    expect(window.localStorage.getItem("lakex.localMarkdown.recent")).toBeNull();
  });

  it("F6 最近打开：打开目录也记入最近；有效目录项点击在文件列表定位", async () => {
    h.localMdOpenDirectoryDialog.mockResolvedValue({ state: { directories: [DIRECTORY, DIRECTORY2], tempFiles: [TEMP] }, directoryId: "dir2", tree: TREE2 });
    await render();
    await act(async () => { openAction("打开目录").click(); });
    await flush(30);
    const stored = JSON.parse(window.localStorage.getItem("lakex.localMarkdown.recent") ?? "[]");
    expect(stored[0]).toMatchObject({ kind: "directory", path: "/tmp/notes", name: "notes" });
    const row = document.querySelector<HTMLButtonElement>(".mdstudio-recent__row")!;
    expect(row.getAttribute("aria-label")).toBe("打开 目录 notes");
    (Element.prototype.scrollIntoView as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => { row.click(); });
    await flush(120);
    expect(document.querySelector('[data-mdstudio-root-key="root:dir2"]')).not.toBeNull();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("F6 最近打开：失效项置灰、点击重新走系统选择框、可移除 / 清空", async () => {
    const now = Date.now();
    window.localStorage.setItem("lakex.localMarkdown.recent", JSON.stringify([
      { kind: "directory", path: "/tmp/removed", name: "removed", openedAt: now - 60_000 },
      { kind: "file", path: "/tmp/vault/missing.md", name: "missing.md", openedAt: now - 120_000 },
    ]));
    await render();
    const rows = () => [...document.querySelectorAll<HTMLButtonElement>(".mdstudio-recent__row")];
    expect(rows().map((row) => row.getAttribute("aria-label"))).toEqual(["重新选择 目录 removed", "重新选择 文件 missing.md"]);
    expect(rows()[0].textContent).toContain("目录或记录已失效，点击重新选择");
    expect(rows()[1].textContent).toContain("文件已移动或删除，点击重新选择");
    expect(rows()[0].textContent).toContain("1 分钟前");
    await act(async () => { rows()[0].click(); });
    await flush(20);
    expect(h.localMdOpenDirectoryDialog).toHaveBeenCalledTimes(1);
    await act(async () => { rows()[1].click(); });
    await flush(20);
    expect(h.localMdOpenTempFilesDialog).toHaveBeenCalledTimes(1);
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="移除最近记录 missing.md"]')!.click(); });
    await flush(10);
    expect(rows().map((row) => row.getAttribute("aria-label"))).toEqual(["重新选择 目录 removed"]);
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="清空最近记录"]')!.click(); });
    await flush(10);
    expect(document.querySelector(".mdstudio-recent")).toBeNull();
  });

  it("F7 顶层新建 Markdown：空态入口 + 目录选择 + 存储位置预览（不新增更多菜单）", async () => {
    h.localMdGetState.mockResolvedValue({ directories: [DIRECTORY, DIRECTORY2], tempFiles: [] });
    h.localMdCreateFile.mockResolvedValue({ directoryId: "dir2", tree: [...TREE2, { name: "idea.md", relPath: "idea.md", type: "file" }], relPath: "idea.md", name: "idea.md" });
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    expect(document.querySelector('[aria-label="更多"]')).toBeNull();
    expect(headerActionLabels()).toEqual(["隐藏附件目录", "刷新目录", "全部收起", "打开目录", "打开文件"]);
    expect(document.querySelector(".mdstudio-open-actions")).toBeNull();
    expect(byText(".mdstudio-center button", "打开本地目录")).toBeUndefined();
    expect(byText(".mdstudio-center button", "打开 Markdown 文件")).toBeUndefined();
    const create = byText(".mdstudio-center-actions button", "新建 Markdown")!;
    expect(create).toBeTruthy();
    await act(async () => { create.click(); });
    await flush(20);
    const dialog = document.querySelector<HTMLElement>(".mdstudio-newfile-dialog")!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector("[data-newfile-preview]")?.textContent).toBe("将创建：/tmp/vault/未命名.md");
    const select = dialog.querySelector<HTMLSelectElement>("select")!;
    await act(async () => { select.value = "dir2"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    const nameInput = dialog.querySelector<HTMLInputElement>('input[aria-label="文件名"]')!;
    await setInputValue(nameInput, "idea");
    await flush(10);
    expect(dialog.querySelector("[data-newfile-preview]")?.textContent).toBe("将创建：/tmp/notes/idea.md");
    await act(async () => { byText(".mdstudio-newfile-dialog .ln-btn--primary", "创建并打开")!.click(); });
    await flush(50);
    expect(h.localMdCreateFile).toHaveBeenCalledWith("dir2", "", "idea");
    expect(tabLabels()).toEqual(["idea.md"]);
    expect(document.querySelector(".mdstudio-newfile-dialog")).toBeNull();
  });

  it("F8 快速打开已按用户第四轮反馈移除：无入口、无浮层、⌘P 不再被本地空间拦截", async () => {
    await render();
    expect(document.querySelector(".mdstudio-quickopen-trigger")).toBeNull();
    expect(document.querySelector(".mdstudio-quickopen")).toBeNull();
    const event = new KeyboardEvent("keydown", { key: "p", metaKey: true, bubbles: true, cancelable: true });
    await act(async () => { window.dispatchEvent(event); });
    await flush(20);
    expect(event.defaultPrevented).toBe(false);
    expect(document.querySelector(".mdstudio-quickopen")).toBeNull();
    expect(document.body.textContent).not.toContain("快速打开");
  });

  it("F9 历史打开 + assets 默认折叠 / 隐藏附件目录开关（设备本地，只隐藏不删）", async () => {
    const assetTree = [
      {
        name: "assets", relPath: "assets", type: "directory" as const, assetDir: true,
        children: [{ name: "a", relPath: "assets/a", type: "directory" as const, assetDir: true, children: [{ name: "pic.png", relPath: "assets/a/pic.png", type: "image" as const }] }],
      },
      { name: "a.md", relPath: "a.md", type: "file" as const },
    ];
    h.localMdListDirectory.mockResolvedValue(assetTree);
    await render();
    // 根目录默认展开，assets 附件目录默认折叠；图片不铺出来。
    expect(document.querySelectorAll<HTMLElement>(".mdstudio-tree-assets")).toHaveLength(1);
    expect(document.querySelector(".mdstudio-tree-asset")).toBeNull();
    // 261231 第四轮追加：历史打开说明文字已移除（A9 不再出现该说明）；空态操作提示另测。
    expect(document.body.textContent).not.toContain("只登记引用");
    expect(document.body.textContent).not.toContain("移除记录不会删除磁盘文件");
    const toggle = () => document.querySelector<HTMLButtonElement>('.mdstudio-sidebar .space-head [aria-label$="附件目录"]')!;
    expect(toggle().getAttribute("aria-label")).toBe("隐藏附件目录");
    await act(async () => { toggle().click(); });
    await flush(10);
    expect(document.querySelectorAll<HTMLElement>(".mdstudio-tree-assets")).toHaveLength(0);
    expect(window.localStorage.getItem("lakex.localMarkdown.hideAssetDirs")).toBe("1");
    expect(toggle().getAttribute("aria-label")).toBe("显示附件目录");
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    await act(async () => { toggle().click(); });
    await flush(10);
    expect(document.querySelectorAll<HTMLElement>(".mdstudio-tree-assets")).toHaveLength(1);
    expect(window.localStorage.getItem("lakex.localMarkdown.hideAssetDirs")).toBe("0");
  });

  it("F10 状态栏：只读编码 / 行尾 / 阅读时长，保留字数 / 字符 / 行", async () => {
    h.localMdReadFile.mockResolvedValue({ name: "a.md", content: "# 标题\n\n你好 world", mtimeMs: 1, size: 5, sha256: "sha1", eol: "crlf", bom: true });
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(30);
    const bar = statusBar()!;
    expect(bar.textContent).toContain("UTF-8 BOM");
    expect(bar.textContent).toContain("CRLF");
    expect(bar.textContent).toMatch(/约 \d+ 分钟/);
    expect(bar.textContent).toContain("字");
    expect(bar.textContent).toContain("字符");
    expect(bar.textContent).toContain("行");
    expect(bar.textContent).toContain("所见即所得编辑，可切换源码");
    // 只读元信息，没有编码 / 行尾切换控件。
    expect(bar.querySelector("select")).toBeNull();
    expect(bar.querySelector("button")).toBeNull();
    // 切源码后提示同步。
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="源码"]')!.click(); });
    await flush(30);
    expect(statusBar()!.textContent).toContain("源码模式，直接编辑 Markdown 原文");
  });

  it("F11 写作专注：隐藏侧栏 / 页签条 / 大纲 / 状态栏，保留正文与退出；Esc 与快捷键退出恢复", async () => {
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(30);
    const space = () => document.querySelector<HTMLElement>(".mdstudio-space")!;
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="专注写作"]')!.click(); });
    await flush(20);
    expect(space().getAttribute("data-mdstudio-focus")).toBe("true");
    expect(document.querySelector(".tab-items")).toBeNull();
    expect(document.querySelector(".mdstudio-outline")).toBeNull();
    expect(document.querySelector("[data-testid=md-editor]")).not.toBeNull();
    expect(document.querySelector('[aria-label="退出专注"]')).not.toBeNull();
    await pressKey(window, "Escape");
    expect(space().getAttribute("data-mdstudio-focus")).toBeNull();
    expect(document.querySelector(".tab-items")).not.toBeNull();
    expect(tabLabels()).toEqual(["a.md"]);
    expect(document.querySelector(".mdstudio-outline")).not.toBeNull();
    // 快捷键 ⌘⇧Enter 切换（本地空间内壳层快捷键已挂起）。
    await pressKey(window, "Enter", { metaKey: true, shiftKey: true });
    expect(space().getAttribute("data-mdstudio-focus")).toBe("true");
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="退出专注"]')!.click(); });
    await flush(20);
    expect(space().getAttribute("data-mdstudio-focus")).toBeNull();
    expect(document.querySelector(".tab-items")).not.toBeNull();
  });



  it("261231 第四轮：拖入 .md / .markdown 多文件登记为历史打开、展开根并激活第一个", async () => {
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    // 先收起历史打开根，验证 drop 后重新展开并可见。
    await act(async () => { document.querySelector<HTMLElement>(".mdstudio-temp-row")!.click(); });
    await flush();
    expect(document.querySelector<HTMLElement>(".mdstudio-temp-row")!.getAttribute("aria-expanded")).toBe("false");
    const root = document.querySelector<HTMLElement>(".mdstudio-space")!;
    const files = [dropFile("drop-a.md", "/tmp/drop-a.md", "text/markdown"), dropFile("drop-b.markdown", "/tmp/drop-b.markdown")];
    const over = await fireDrag(root, "dragover", files);
    expect(over.event.defaultPrevented).toBe(true);
    expect(document.querySelector(".mdstudio-drop-overlay")?.textContent).toContain("松开以打开 Markdown 文件");
    const drop = await fireDrag(root, "drop", files);
    await flush(80);
    expect(drop.event.defaultPrevented).toBe(true);
    expect(document.querySelector(".mdstudio-drop-overlay")).toBeNull();
    expect(h.localMdGetDroppedFilePath).toHaveBeenCalledTimes(2);
    expect(h.localMdRegisterDroppedFiles).toHaveBeenCalledWith(["/tmp/drop-a.md", "/tmp/drop-b.markdown"]);
    expect(tabLabels()).toEqual(["drop-a.md", "drop-b.markdown"]);
    expect(tab("drop-a.md").getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector<HTMLElement>(".mdstudio-temp-row")!.getAttribute("aria-expanded")).toBe("true");
    const histories = [...document.querySelectorAll<HTMLElement>(".mdstudio-temp-file")].map((el) => el.textContent?.trim());
    expect(histories).toEqual(expect.arrayContaining(["drop-a.md", "drop-b.markdown"]));
  });

  it("261231 第四轮：拖入非 md 不调用 IPC、不当作 md 打开，仅轻提示且阻止导航", async () => {
    await render();
    const root = document.querySelector<HTMLElement>(".mdstudio-space")!;
    const txt = [dropFile("note.txt", "/tmp/note.txt", "text/plain")];
    const over = await fireDrag(root, "dragover", txt);
    expect(over.event.defaultPrevented).toBe(true);
    expect(document.querySelector(".mdstudio-drop-overlay")?.textContent).toContain("仅支持拖入 .md / .markdown 文件");
    const drop = await fireDrag(root, "drop", txt);
    await flush(20);
    expect(drop.event.defaultPrevented).toBe(true);
    expect(h.localMdRegisterDroppedFiles).not.toHaveBeenCalled();
    expect(h.localMdGetDroppedFilePath).not.toHaveBeenCalled();
    expect(document.querySelector(".mdstudio-drop-overlay")).toBeNull();
    expect(document.querySelector(".mdstudio-banner--error")).toBeNull();
    expect(document.querySelector(".mdstudio-banner[role=status]")?.textContent).toContain("仅支持拖入 .md / .markdown 文件");
    expect(tabLabels()).toEqual([]);
  });

  it("261231 第四轮：不破坏编辑器事件；md 丢在编辑区也能打开；非文件拖拽完全放行", async () => {
    await openWithContent("hello");
    const editorEl = document.querySelector<HTMLElement>("[data-testid=md-editor]")!;
    const childEvents: string[] = [];
    const childHandler = (event: Event) => { childEvents.push(event.type); event.preventDefault(); };
    editorEl.addEventListener("dragover", childHandler);
    editorEl.addEventListener("drop", childHandler);
    const image = [dropFile("photo.png", "/tmp/photo.png", "image/png")];
    const overImage = await fireDrag(editorEl, "dragover", image);
    expect(childEvents).toEqual(["dragover"]);
    expect(overImage.event.defaultPrevented).toBe(true);
    expect(document.querySelector(".mdstudio-drop-overlay")).toBeNull();
    const dropImage = await fireDrag(editorEl, "drop", image);
    await flush(20);
    expect(childEvents).toEqual(["dragover", "drop"]);
    expect(dropImage.event.defaultPrevented).toBe(true);
    expect(h.localMdRegisterDroppedFiles).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("仅支持拖入");
    editorEl.removeEventListener("dragover", childHandler);
    editorEl.removeEventListener("drop", childHandler);
    // 非文件拖拽（编辑器内文本 / 图片拖动）不拦截、不提示、不调 IPC。
    const nonFile = await fireDrag(editorEl, "dragover", [], ["text/plain"]);
    expect(nonFile.event.defaultPrevented).toBe(false);
    expect(document.querySelector(".mdstudio-drop-overlay")).toBeNull();
    // .md 丢在编辑区：即使子层已 preventDefault，也由工作区根接管登记并打开。
    const editorChild = (event: Event) => event.preventDefault();
    editorEl.addEventListener("dragover", editorChild);
    editorEl.addEventListener("drop", editorChild);
    const md = [dropFile("on-editor.md", "/tmp/on-editor.md", "text/markdown")];
    await fireDrag(editorEl, "dragover", md);
    const dropMd = await fireDrag(editorEl, "drop", md);
    await flush(80);
    expect(dropMd.event.defaultPrevented).toBe(true);
    expect(h.localMdRegisterDroppedFiles).toHaveBeenCalledWith(["/tmp/on-editor.md"]);
    expect(tabLabels()).toContain("on-editor.md");
    editorEl.removeEventListener("dragover", editorChild);
    editorEl.removeEventListener("drop", editorChild);
  });

  it("261231 第四轮：拖入 md 复用保存闸（先保存；冲突不登记；成功后登记并激活）", async () => {
    h.localMdReadFile.mockImplementation(async (target) => fileContent(target as never));
    await render();
    await act(async () => { fileRow("a.md").click(); });
    await flush(20);
    editor.content = "dirty drop";
    act(() => { (editor.props!.onDocChange as () => void)(); });
    h.localMdWriteFile.mockResolvedValueOnce({ ok: false, reason: "conflict", mtimeMs: 9, size: 9, sha256: "disk-new" });
    const root = document.querySelector<HTMLElement>(".mdstudio-space")!;
    await fireDrag(root, "drop", [dropFile("blocked.md", "/tmp/blocked.md", "text/markdown")]);
    await flush(50);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(1);
    expect(h.localMdRegisterDroppedFiles).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("磁盘上的文件已被其他程序修改");
    h.localMdWriteFile.mockResolvedValue({ ok: true, mtimeMs: 2, size: 13, sha256: "sha2" });
    await fireDrag(root, "drop", [dropFile("allowed.md", "/tmp/allowed.md", "text/markdown")]);
    await flush(80);
    expect(h.localMdWriteFile).toHaveBeenCalledTimes(2);
    expect(h.localMdRegisterDroppedFiles).toHaveBeenCalledWith(["/tmp/allowed.md"]);
    expect(tabLabels()).toContain("allowed.md");
  });

  it("261231 第四轮：拖入 md 但取不到路径时轻提示，不调用登记 IPC", async () => {
    await render();
    h.localMdGetDroppedFilePath.mockReturnValue("");
    const root = document.querySelector<HTMLElement>(".mdstudio-space")!;
    await fireDrag(root, "drop", [dropFile("no-path.md", "", "text/markdown")]);
    await flush(20);
    expect(h.localMdRegisterDroppedFiles).not.toHaveBeenCalled();
    expect(document.querySelector(".mdstudio-banner[role=status]")?.textContent).toContain("无法读取拖入文件的路径");
    expect(document.querySelector(".mdstudio-banner--error")).toBeNull();
  });

});
