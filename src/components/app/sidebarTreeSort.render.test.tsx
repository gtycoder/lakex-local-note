// @vitest-environment jsdom
/** K6 目录树纯视图排序：右键「排序方式」→ 重排、提示行、恢复手动；不写数据层；非手动时拖拽停用（源码护栏）。 */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TreeNode } from "../../lib/types";

const mocks = vi.hoisted(() => ({ batchNotes: vi.fn(), duplicateNotes: vi.fn(), listQuickNoteTags: vi.fn(), createQuickNoteTag: vi.fn(), exportNotesBatch: vi.fn(), openExportDir: vi.fn(), pickExportDir: vi.fn() }));
vi.mock("../../lib/native", () => ({ native: mocks }));
vi.mock("../ui/Overlay", () => ({
  Menu: ({ children }: { children: ReactNode }) => createElement("div", { role: "menu" }, children),
  Popover: ({ children }: { children: ReactNode }) => children,
  Dialog: ({ open, children }: { open?: boolean; children: ReactNode }) => open === false ? null : createElement("div", { role: "dialog" }, children),
  NativeDialog: ({ open, children }: { open?: boolean; children: ReactNode }) => open === false ? null : createElement("div", { role: "dialog" }, children),
  Submenu: ({ label, children }: { label?: ReactNode; children: ReactNode }) => createElement("div", { "data-submenu": "1" }, createElement("div", { "data-submenu-label": "1" }, label), children),
}));

import { Sidebar } from "./Sidebar";
import { TREE_SORT_KEY } from "../../features/sidebar/treeSort";

type Props = Parameters<typeof Sidebar>[0];
const node = (id: string, parentId: string | null, title: string, sortOrder: number, updatedAt: string, nodeType: TreeNode["nodeType"] = "note"): TreeNode => ({
  id, workspaceId: "default", parentId, nodeType, title,
  noteFileId: nodeType === "note" ? id : null, sortOrder, createdAt: "t", updatedAt, isConflict: false,
});
const NODES = [
  node("nb", null, "笔记本", 0, "2026-01-01T00:00:00Z", "notebook"),
  node("yi", "nb", "乙", 0, "2026-01-01T00:00:00Z"),
  node("jia", "nb", "甲", 1, "2026-03-01T00:00:00Z"),
  node("bing", "nb", "丙", 2, "2026-02-01T00:00:00Z"),
];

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
    onRefreshTree: vi.fn(async () => {}), onSelect: vi.fn(), onCreate: vi.fn(), onRename: vi.fn(),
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
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const row = (id: string) => document.body.querySelector<HTMLElement>('[data-tree-node-id="' + id + '"]')!;
const rightClick = (id: string) => act(() => { row(id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })); });
const menuButtons = () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="menu"] button')];
const clickMenu = (text: string) => {
  const button = menuButtons().find((item) => (item.textContent ?? "").trim() === text);
  if (!button) throw new Error("找不到菜单项：" + text + "；现有：" + menuButtons().map((item) => item.textContent).join("|"));
  act(() => { button.click(); });
};
const childOrder = () => [...document.querySelectorAll<HTMLElement>(".tree-list [data-tree-node-id]")].map((el) => el.dataset.treeNodeId).filter((id) => id !== "nb");

describe("K6 目录树纯视图排序（渲染）", () => {
  it("右键排序方式：按名称/按最近更新重排，提示行可见，恢复手动还原；不写数据层", () => {
    expect(childOrder()).toEqual(["yi", "jia", "bing"]);
    expect(document.querySelector(".tree-sort-hint")).toBeNull();

    rightClick("jia");
    expect(menuButtons().map((item) => item.textContent).join("|")).toContain("手动排序");
    clickMenu("按名称");
    expect(childOrder()).toEqual(["bing", "jia", "yi"]);
    expect(document.querySelector(".tree-sort-hint")?.textContent).toContain("按名称排序（仅本视图，拖拽已停用）");
    expect(localStorage.getItem(TREE_SORT_KEY)).toBe("name");
    expect(props.onMoveNode).not.toHaveBeenCalled();
    // 只读视图：节点 sortOrder 未被改写。
    expect(NODES.find((n) => n.id === "yi")?.sortOrder).toBe(0);

    act(() => { [...document.querySelectorAll<HTMLButtonElement>(".tree-sort-hint button")].find((b) => b.textContent === "恢复手动")!.click(); });
    expect(childOrder()).toEqual(["yi", "jia", "bing"]);
    expect(document.querySelector(".tree-sort-hint")).toBeNull();
    expect(localStorage.getItem(TREE_SORT_KEY)).toBe("manual");

    rightClick("jia");
    clickMenu("按最近更新");
    expect(childOrder()).toEqual(["jia", "bing", "yi"]);
    expect(document.querySelector(".tree-sort-hint")?.textContent).toContain("按最近更新排序");
    expect(localStorage.getItem(TREE_SORT_KEY)).toBe("updated");
  });

  it("非手动排序时拖拽被禁用（源码护栏：不进入 beginTreeDrag）", () => {
    const src = readFileSync("src/components/app/Sidebar.tsx", "utf8");
    expect(src).toContain("const beginTreeDragOrBlock = useCallback");
    expect(src).toContain('if (sortMode !== "manual") return;');
    expect(src).toContain("onPointerDown: beginTreeDragOrBlock");
  });
});
