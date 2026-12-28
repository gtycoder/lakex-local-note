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
      format: () => undefined,
      focus: () => undefined,
    }));
    return React.createElement("div", { "data-testid": "md-editor" }, String(props.initialContent ?? ""));
  });
  return { LocalMarkdownEditor: Comp };
});
vi.mock("./FormatBar", () => ({ FormatBar: () => <div data-testid="formatbar" /> }));
vi.mock("../../components/app/NamePromptDialog", () => ({ NamePromptDialog: () => null }));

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

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  window.localStorage.clear();
  for (const fn of Object.values(h)) fn.mockReset();
  h.localMdGetState.mockResolvedValue({ directory: DIRECTORY, tempFiles: [TEMP] });
  h.localMdListDirectory.mockResolvedValue(TREE);
  h.localMdReadFile.mockResolvedValue({ name: "a.md", content: "hello", mtimeMs: 1, size: 5, sha256: "sha1", eol: "lf", bom: false });
  h.localMdWriteFile.mockResolvedValue({ ok: true, mtimeMs: 2, size: 13, sha256: "sha2" });
  h.localMdReadAsset.mockResolvedValue({ dataUrl: null });
  h.localMdRemoveTempFile.mockResolvedValue({ directory: DIRECTORY, tempFiles: [] });
  onClose.mockReset();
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
async function render() {
  await act(async () => { root.render(<LocalMarkdownWorkspace onClose={onClose} />); });
  await flush(30);
}
const byText = (selector: string, text: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll<HTMLButtonElement>(selector)].find((el) => (el.textContent ?? "").trim() === text);

describe("LocalMarkdownWorkspace（261228）", () => {
  it("首开读状态：目录树与临时文件出现，空态提示选择文件", async () => {
    await render();
    expect(h.localMdGetState).toHaveBeenCalledTimes(1);
    expect(h.localMdListDirectory).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("a.md");
    expect(document.body.textContent).toContain("loose.md");
    expect(document.body.textContent).toContain("选择或新建一个 Markdown 文件");
    expect(document.querySelector("[data-testid=formatbar]")).toBeNull();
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
});
