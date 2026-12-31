// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 261231 D8：日记阅读排版 —— 主区顶部人话日期 + 阅读列宽/行高（只在 .diary-main 作用域）。
 * 存储契约不变：传给 EditorTab 的 title 仍是 YYYY-MM-DD、titleReadOnly 仍为 true、不提供改名入口。
 * 这里 mock 掉 lazy EditorTab（不拉内核进 jsdom），只验渲染层 props 与头部 DOM。
 */
const h = vi.hoisted(() => ({ mounts: [] as Array<{ noteId: string; title?: string; titleReadOnly?: boolean; readOnly?: boolean; pathTitle?: string | null }> }));

vi.mock("../editor/EditorTab", async () => {
  const { createElement: hce, useEffect } = await import("react");
  function MockEditorTab(props: { noteId: string; title?: string; titleReadOnly?: boolean; readOnly?: boolean; pathTitle?: string | null }) {
    useEffect(() => { h.mounts.push({ noteId: props.noteId, title: props.title, titleReadOnly: props.titleReadOnly, readOnly: props.readOnly, pathTitle: props.pathTitle }); }, []);
    return hce("div", { "data-mock-editor": props.noteId }, props.title ?? "");
  }
  return { EditorTab: MockEditorTab };
});

import { DiaryWorkspace, type DiaryWorkspaceProps } from "./DiaryWorkspace";
import { formatDiaryDateKey, formatDiaryHumanDate } from "../../core/diary";
import type { TreeNode } from "../../lib/types";

const today = formatDiaryDateKey();
const todayYear = today.slice(0, 4);
const todayMonth = today.slice(5, 7);
const node = (patch: Partial<TreeNode> & Pick<TreeNode, "id" | "parentId" | "nodeType" | "title">): TreeNode => ({
  workspaceId: "ws", noteFileId: null, sortOrder: 0,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", isConflict: false,
  ...patch,
});
function diaryTree(): TreeNode[] {
  return [
    node({ id: "nb-diary", parentId: null, nodeType: "notebook", title: "日记", space: "diary" }),
    node({ id: "y-now", parentId: "nb-diary", nodeType: "group", title: todayYear }),
    node({ id: "m-now", parentId: "y-now", nodeType: "group", title: todayMonth }),
    node({ id: "e-today", parentId: "m-now", nodeType: "note", title: today, noteFileId: "note-today" }),
  ];
}
function props(overrides: Partial<DiaryWorkspaceProps> = {}): DiaryWorkspaceProps {
  return {
    active: true,
    treeNodes: diaryTree(),
    activeNoteId: "note-today",
    tabs: [{ noteId: "note-today", title: today, content: "<p>今天</p>" }],
    lockedNoteIds: new Set<string>(),
    tocEnabled: true,
    outlineEnhance: false,
    editorPrefs: { fontSize: 14 },
    onConvertEntry: vi.fn(),
    onConvertToQuickNote: vi.fn(),
    onDeleteEntry: vi.fn(),
    onRenameNotebook: vi.fn(async () => undefined),
    onSetNotebookIcon: vi.fn(async () => undefined),
    onCreateEntry: vi.fn(),
    onOpenEntry: vi.fn(),
    onWriteToday: vi.fn(),
    onOpenSearch: vi.fn(),
    onContentChange: vi.fn(),
    onEditorReady: vi.fn(),
    onReloadNote: vi.fn(),
    ...overrides,
  };
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  h.mounts = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

async function render(overrides: Partial<DiaryWorkspaceProps> = {}) {
  const merged = props(overrides);
  act(() => root.render(createElement(DiaryWorkspace, merged)));
  await act(async () => { await flush(); await flush(); });
  return merged;
}

describe("日记阅读排版（D8）", () => {
  it("主区顶部显示人话日期（2026 年 12 月 31 日 周四）；EditorTab 仍收 YYYY-MM-DD 只读标题", async () => {
    await render();
    const head = document.body.querySelector<HTMLElement>(".diary-readhead");
    expect(head).toBeTruthy();
    const date = head!.querySelector<HTMLElement>(".diary-readhead__date");
    expect(date?.tagName).toBe("H2");
    expect(date?.textContent).toBe(formatDiaryHumanDate(today));
    expect(date?.textContent).not.toBe(today);
    expect(date?.textContent).not.toContain(today);
    // 存储契约：标题仍是日期键、只读、不开放改名
    expect(h.mounts).toHaveLength(1);
    expect(h.mounts[0]).toEqual({
      noteId: "note-today",
      title: today,
      titleReadOnly: true,
      readOnly: false,
      pathTitle: null,
    });
  });

  it("锁定/回收站入口只读：人话日期仍在，只读标志透传 EditorTab", async () => {
    await render({ lockedNoteIds: new Set(["note-today"]) });
    expect(document.body.querySelector(".diary-readhead__date")?.textContent).toBe(formatDiaryHumanDate(today));
    expect(h.mounts[0].readOnly).toBe(true);
    expect(h.mounts[0].title).toBe(today);
    expect(h.mounts[0].titleReadOnly).toBe(true);
  });

  it("异常标题（非日期键）不崩：人话日期回落显示原标题，EditorTab 仍收原标题", async () => {
    await render({ tabs: [{ noteId: "note-today", title: "手写标题", content: "<p>x</p>" }] });
    expect(document.body.querySelector(".diary-readhead__date")?.textContent).toBe("手写标题");
    expect(h.mounts[0].title).toBe("手写标题");
  });
});
