// @vitest-environment jsdom
/**
 * 知识库空间头（261231 用户二改）：
 *  · 标题沿用统一 SpaceHeader（图标 + 知识库）；
 *  · 目录动作恢复「原来的按钮样式」：固定目录 / 刷新目录 / 全部收起 / 定位到当前文档 + 新建，
 *    直接平铺在空间头右侧，不收进「更多」菜单。
 */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TreeNode } from "../../lib/types";

vi.mock("../../lib/native", () => ({ native: { batchNotes: vi.fn(), duplicateNotes: vi.fn(), listQuickNoteTags: vi.fn(async () => []), createQuickNoteTag: vi.fn(), exportNotesBatch: vi.fn(), openExportDir: vi.fn(), pickExportDir: vi.fn() } }));
vi.mock("../ui/Overlay", () => ({
  Menu: ({ children }: { children: ReactNode }) => createElement("div", { role: "menu" }, children),
  Popover: ({ children }: { children: ReactNode }) => children,
  Dialog: ({ open, children }: { open?: boolean; children: ReactNode }) => (open === false ? null : createElement("div", { role: "dialog" }, children)),
  NativeDialog: ({ open, children }: { open?: boolean; children: ReactNode }) => (open === false ? null : createElement("div", { role: "dialog" }, children)),
  Submenu: ({ children }: { children: ReactNode }) => children,
}));

import { Sidebar } from "./Sidebar";

type Props = Parameters<typeof Sidebar>[0];
const node = (id: string, nodeType: TreeNode["nodeType"], parentId: string | null = null, extra: Partial<TreeNode> = {}): TreeNode => ({
  id, workspaceId: "default", parentId, nodeType, title: id,
  noteFileId: nodeType === "note" ? id : null, sortOrder: 0, createdAt: "t", updatedAt: "t", isConflict: false, ...extra,
} as TreeNode);
const NODES = [
  node("nb", "notebook"),
  node("n1", "note", "nb"),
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
    nodes: NODES, activeId: "n1", mode: "docked", width: 260, minWidth: 160, maxWidth: 400,
    docked: true, onToggleDock: vi.fn(),
    lockedNoteIds: new Set<string>(), revealNodeId: null, pendingRenameId: null,
    onSelect: vi.fn(), onRefreshTree: vi.fn(async () => {}), onCreate: vi.fn(async () => "nb-new"),
    onRename: vi.fn(), onMoveNode: vi.fn(), onRequestDelete: vi.fn(), onCopyMarkdown: vi.fn(),
    onExportAs: vi.fn(), onCopyPaths: vi.fn(), onSetIcon: vi.fn(), onShowInfo: vi.fn(), onOpenHistory: vi.fn(),
    onToggleLockNote: vi.fn(), onRevealConsumed: vi.fn(), onPendingRenameConsumed: vi.fn(),
    onPreviewEnter: vi.fn(), onPreviewLeave: vi.fn(), onResizeActiveChange: vi.fn(),
    onWidthChange: vi.fn(), onWidthCommit: vi.fn(), onTagsChanged: vi.fn(),
  } as unknown as Props;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const render = () => act(() => root.render(createElement(Sidebar, props)));

describe("知识库空间头动作（261231 二改）", () => {
  it("固定 / 刷新 / 全部收起 / 定位 + 新建直接平铺，不再有更多菜单", async () => {
    await render();
    const labels = [...document.querySelectorAll<HTMLButtonElement>(".sidebar .space-head__actions > button")].map((button) => button.getAttribute("aria-label"));
    expect(labels).toEqual(["取消固定目录", "刷新目录", "全部收起", "定位到当前文档"]);
    expect(document.querySelector(".sidebar .space-head__actions .create-btn")).not.toBeNull();
    expect(document.querySelector("[aria-label=\"更多目录操作\"]")).toBeNull();
    expect(document.querySelector(".sidebar .space-head .space-title__name")?.textContent).toBe("知识库");
    act(() => { document.querySelector<HTMLButtonElement>(".sidebar [aria-label=\"取消固定目录\"]")!.click(); });
    expect(props.onToggleDock).toHaveBeenCalledTimes(1);
    await act(async () => {
      document.querySelector<HTMLButtonElement>(".sidebar [aria-label=\"刷新目录\"]")!.click();
      await Promise.resolve();
    });
    expect(props.onRefreshTree).toHaveBeenCalledTimes(1);
  });
});
