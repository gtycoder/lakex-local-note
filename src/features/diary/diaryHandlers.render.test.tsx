// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 261231 D1：桌面「写今天 / 再写一篇」的 handler 语义（不是只靠静态护栏）：
 * - 写今天 = open 幂等：今天已有 → 直接打开（不调 IPC、不新建）；没有 → diary_open_date（默认 open），
 *   刷新树后按 diary 空间打开。
 * - 再写一篇 / 新建今天 = mode:"new"：走 diary_open_date(dateKey, "new")，刷新树后按 diary 空间打开。
 */
import { useDiarySpaceHandlers, type UseDiarySpaceHandlersOptions } from "../../hooks/useDiarySpaceHandlers";
import { formatDiaryDateKey } from "../../core/diary";
import type { TreeNode } from "../../lib/types";

const today = formatDiaryDateKey();
const todayYear = today.slice(0, 4);
const todayMonth = today.slice(5, 7);
const node = (patch: Partial<TreeNode> & Pick<TreeNode, "id" | "parentId" | "nodeType" | "title">): TreeNode => ({
  workspaceId: "ws", noteFileId: null, sortOrder: 0,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", isConflict: false,
  ...patch,
});
function tree(withToday: boolean): TreeNode[] {
  const nodes: TreeNode[] = [
    node({ id: "nb-diary", parentId: null, nodeType: "notebook", title: "日记", space: "diary" }),
    node({ id: "y-now", parentId: "nb-diary", nodeType: "group", title: todayYear }),
    node({ id: "m-now", parentId: "y-now", nodeType: "group", title: todayMonth }),
  ];
  if (withToday) nodes.push(node({ id: "e-today", parentId: "m-now", nodeType: "note", title: today, noteFileId: "note-today" }));
  return nodes;
}

let current: ReturnType<typeof useDiarySpaceHandlers> | null = null;
function Harness({ options }: { options: UseDiarySpaceHandlersOptions }) {
  current = useDiarySpaceHandlers(options);
  return null;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  current = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (window as unknown as { lakeNative?: unknown }).lakeNative;
  vi.unstubAllGlobals();
});

function mount(overrides: { treeNodes: TreeNode[]; native?: Partial<NonNullable<UseDiarySpaceHandlersOptions["native"]>> }) {
  const openNote = vi.fn();
  const refreshTree = vi.fn(async () => undefined);
  const showNotice = vi.fn();
  const setError = vi.fn();
  const diaryOpenDate = vi.fn(async (_dateKey: string, mode?: "open" | "new") => ({ noteId: "note-created", created: mode === "new", notebookId: "nb-diary", duplicates: [] }));
  const options: UseDiarySpaceHandlersOptions = {
    treeNodes: overrides.treeNodes,
    openNote,
    refreshTree,
    showNotice,
    setError,
    sidebarRequestDelete: vi.fn(),
    sidebarOpenSearch: vi.fn(),
    native: {
      diaryOpenDate,
      diaryToQuickNote: vi.fn(),
      renameTreeNode: vi.fn(),
      setNodeIcon: vi.fn(),
      moveTreeNode: vi.fn(),
      ...overrides.native,
    } as UseDiarySpaceHandlersOptions["native"],
  };
  act(() => root.render(createElement(Harness, { options })));
  return { openNote, refreshTree, showNotice, setError, diaryOpenDate };
}

describe("D1 写今天（open 幂等）/ 新建今天（new）的 handler", () => {
  it("今天已有 ⇒ 写今天直接按日记空间打开（不调 IPC、不新建、不刷新树）", async () => {
    const { openNote, refreshTree, diaryOpenDate } = mount({ treeNodes: tree(true) });
    await act(async () => { await current!.handleDiaryWriteToday(today); });
    expect(openNote).toHaveBeenCalledWith("note-today", "", false, "diary");
    expect(diaryOpenDate).not.toHaveBeenCalled();
    expect(refreshTree).not.toHaveBeenCalled();
  });

  it("今天没写 ⇒ 写今天走 diary_open_date（默认 open），刷新树后按日记空间打开", async () => {
    const bridge = vi.fn(async () => ({ noteId: "note-opened", created: true, notebookId: "nb-diary", duplicates: [] }));
    (window as unknown as { lakeNative?: unknown }).lakeNative = { diaryOpenDate: bridge };
    const { openNote, refreshTree, diaryOpenDate } = mount({ treeNodes: tree(false) });
    await act(async () => { await current!.handleDiaryWriteToday(today); });
    expect(bridge).toHaveBeenCalledWith(today);
    expect(diaryOpenDate).not.toHaveBeenCalled();
    expect(refreshTree).toHaveBeenCalledTimes(1);
    expect(openNote).toHaveBeenCalledWith("note-opened", "", false, "diary");
  });

  it('新建今天 / 再写一篇 ⇒ diary_open_date(dateKey, "new")，刷新树后按日记空间打开', async () => {
    const { openNote, refreshTree, diaryOpenDate } = mount({ treeNodes: tree(true) });
    await act(async () => { await current!.handleDiaryCreateEntry(today); });
    expect(diaryOpenDate).toHaveBeenCalledWith(today, "new");
    expect(refreshTree).toHaveBeenCalledTimes(1);
    expect(openNote).toHaveBeenCalledWith("note-created", "", false, "diary");
  });
});
