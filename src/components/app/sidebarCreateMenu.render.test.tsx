// @vitest-environment jsdom
/** K8：空间头＋菜单二选一（新建文档 / 新建笔记本）；新建文档复用 App 统一弹窗与当前活动文档父级规则。 */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TreeNode } from "../../lib/types";

vi.mock("../../lib/native", () => ({ native: { batchNotes: vi.fn(), duplicateNotes: vi.fn(), listQuickNoteTags: vi.fn(async () => []), createQuickNoteTag: vi.fn(), exportNotesBatch: vi.fn(), openExportDir: vi.fn(), pickExportDir: vi.fn() } }));
vi.mock("../ui/Overlay", () => ({
  Menu: ({ children }: { children: ReactNode }) => createElement("div", { role: "menu" }, children),
  Popover: ({ children }: { children: ReactNode }) => children,
  Dialog: ({ open, children }: { open?: boolean; children: ReactNode }) => open === false ? null : createElement("div", { role: "dialog" }, children),
  NativeDialog: ({ open, children }: { open?: boolean; children: ReactNode }) => open === false ? null : createElement("div", { role: "dialog" }, children),
  Submenu: ({ children }: { children: ReactNode }) => children,
}));

import { Sidebar } from "./Sidebar";

type Props = Parameters<typeof Sidebar>[0];
const node = (id: string, parentId: string | null, type: TreeNode["nodeType"]): TreeNode => ({
  id, parentId, workspaceId: "default", nodeType: type, title: id,
  noteFileId: type === "note" ? id : null, sortOrder: 0, createdAt: "t", updatedAt: "t", isConflict: false,
});
const NODES = [node("book", null, "notebook"), node("g1", "book", "group"), node("n1", "g1", "note")];

let host: HTMLDivElement;
let root: Root;
let props: Props;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  props = {
    nodes: NODES, activeId: null, mode: "docked", width: 240, minWidth: 160, maxWidth: 400,
    onRefreshTree: vi.fn(async () => {}), onSelect: vi.fn(), onCreate: vi.fn(async () => "new-node"), onRename: vi.fn(),
    onMoveNode: vi.fn(), onRequestDelete: vi.fn(), onCopyMarkdown: vi.fn(), onExportAs: vi.fn(),
    onCopyPaths: vi.fn(), onSetIcon: vi.fn(), onShowInfo: vi.fn(), onOpenHistory: vi.fn(),
    lockedNoteIds: new Set<string>(), onToggleLockNote: vi.fn(), revealNodeId: null, onRevealConsumed: vi.fn(),
    pendingRenameId: null, onPendingRenameConsumed: vi.fn(), onPreviewEnter: vi.fn(), onPreviewLeave: vi.fn(),
    onResizeActiveChange: vi.fn(), onWidthChange: vi.fn(), onWidthCommit: vi.fn(), onToggleDock: vi.fn(), docked: true,
  } as unknown as Props;
  act(() => { root.render(createElement(Sidebar, props)); });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const openCreateMenu = () => act(() => { document.querySelector<HTMLButtonElement>('button[aria-label="新建"]')!.click(); });
const menuItems = () => [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] button')].map((b) => (b.textContent ?? "").trim());
const clickMenu = (text: string) => {
  const button = [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] button')].find((b) => (b.textContent ?? "").trim() === text);
  if (!button) throw new Error("找不到菜单项：" + text);
  act(() => { button.click(); });
};
describe("K8 知识库 ＋ 菜单二选一", () => {
  it("菜单 = 新建文档（首项）/ 新建笔记本；新建文档走 onCreateDocument（App 统一弹窗 + 新建位置设置）", () => {
    const onCreateDocument = vi.fn();
    act(() => { root.render(createElement(Sidebar, { ...props, onCreateDocument })); });
    openCreateMenu();
    expect(menuItems()).toEqual(["新建文档", "新建笔记本"]);
    clickMenu("新建文档");
    expect(onCreateDocument).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("新建笔记本仍打开统一命名弹窗", () => {
    openCreateMenu();
    clickMenu("新建笔记本");
    expect(document.body.querySelector('input[aria-label="笔记本名称"]')).toBeTruthy();
  });

  it("无 App 回调时回落统一新建弹窗：父级 = 当前活动文档父级（分组 g1）", async () => {
    act(() => { root.render(createElement(Sidebar, { ...props, activeId: "n1" })); });
    openCreateMenu();
    clickMenu("新建文档");
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="文档名称"]')!;
    expect(input).toBeTruthy();
    expect(input.value).toBe("无标题文档");
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await Promise.resolve();
    });
    expect(props.onCreate).toHaveBeenCalledWith("note", "g1", "无标题文档");
    expect(props.onSelect).toHaveBeenCalledWith("new-node");
  });

  it("没有活动文档时弹窗父级为 null（主进程回落默认笔记本 / 未分类）", async () => {
    openCreateMenu();
    clickMenu("新建文档");
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="文档名称"]')!;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await Promise.resolve();
    });
    expect(props.onCreate).toHaveBeenCalledWith("note", null, "无标题文档");
  });
});
