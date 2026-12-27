// @vitest-environment jsdom
/** 总回收站「云端已删除 · 仅本地」徽标（261026）：远端 v3 彻底删除后本机仅保留副本，徽标可见且仍可恢复。 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listTrashTree = vi.fn();
const listQuickNoteTrash = vi.fn();
const restoreTreeItem = vi.fn(async (_id: string, _kind: string) => ({ parentTitle: "", fellBack: false }));
const restoreQuickNote = vi.fn(async (_id: string) => undefined);
const emptyTrash = vi.fn(async (_scope: string, _ids: string[]) => ({ purged: 1, skipped: 0, failed: 0, noteIds: [] }));
vi.mock("../ui/ConfirmDialog", () => ({ confirmMobile: async () => true }));
vi.mock("../bridge", () => ({
  bridge: {
    listTrashTree: () => listTrashTree(),
    getTrashRetention: async () => ({ days: 60, shared: true, pending: false }),
    saveTrashRetention: async (days: number) => ({ days, shared: true, pending: true }),
    listQuickNoteTrash: () => listQuickNoteTrash(),
    restoreTreeItem: (id: string, kind: string) => restoreTreeItem(id, kind),
    restoreQuickNote: (id: string) => restoreQuickNote(id),
    emptyTrash: (scope: string, ids: string[]) => emptyTrash(scope, ids),
    purgeTreeItem: () => Promise.resolve({ purged: true, noteIds: [] }),
    purgeQuickNote: () => Promise.resolve(),
  },
}));

import { TrashList } from "./TrashList";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  listTrashTree.mockResolvedValue([]);
  listQuickNoteTrash.mockResolvedValue([]);
  emptyTrash.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = async (onPreview: (id: string, kind: "note" | "quick") => void = () => undefined) => {
  await act(async () => {
    root.render(createElement(TrashList, { onChanged: async () => undefined, onPreview }));
  });
  // 组件在 useEffect 里异步 load：等一轮微任务后再断言
  await act(async () => { await Promise.resolve(); });
};

const rows = () => [...host.querySelectorAll<HTMLElement>(".mobile-doc-row")];
const badgeCount = () => host.querySelectorAll(".mobile-trash-cloud").length;
const button = (text: string) => [...host.querySelectorAll("button")].find((el) => (el.textContent || "").startsWith(text))!;
const click = async (element: HTMLElement) => { await act(async () => { element.click(); }); };

describe("移动端总回收站 · 云端已删除徽标", () => {
  it("空回收站使用 EmptyState 说明当前页签为空", async () => {
    await render();
    expect(host.querySelector(".mobile-trash-empty")).toBeNull();
    expect(host.querySelector(".mb-empty")?.textContent).toContain("文档回收站为空");
  });

  it("笔记/小记的 cloudDeleted 行显示「云端已删除（仅本地）」，普通回收站行不显示", async () => {
    const ts = "2026-10-25T00:00:00.000Z";
    listTrashTree.mockResolvedValue([
      { id: "n1", title: "云端已删文档", kind: "note", parentId: null, deletedAt: ts, cloudDeleted: true },
      { id: "n2", title: "普通回收站文档", kind: "note", parentId: null, deletedAt: ts, cloudDeleted: false },
    ]);
    listQuickNoteTrash.mockResolvedValue([
      { id: "q1", createdAt: ts, updatedAt: ts, deletedAt: ts, previewText: "云端已删小记", cloudDeleted: true },
    ]);
    await render();
    expect(rows()).toHaveLength(2);
    expect(badgeCount()).toBe(1);
    expect(rows()[0].textContent).toContain("云端已删文档");
    await click(button("小记"));
    expect(rows()).toHaveLength(1);
    expect(badgeCount()).toBe(1);
    expect(rows()[0].textContent).toContain("云端已删小记");
  });

  it("261217 用户点单：云端已删除（仅本地）徽标三类页签都要有（含日记）", async () => {
    const ts = "2026-10-25T00:00:00.000Z";
    listTrashTree.mockResolvedValue([
      { id: "d1", title: "云端已删日记", kind: "note", parentId: null, deletedAt: ts, cloudDeleted: true, fromDiary: true },
      { id: "n1", title: "普通日记", kind: "note", parentId: null, deletedAt: ts, cloudDeleted: false, fromDiary: true },
    ]);
    await render();
    await click(button("日记"));
    expect(rows()).toHaveLength(2);
    expect(badgeCount()).toBe(1);
    expect(rows()[0].textContent).toContain("云端已删日记");
  });

  it("261124 小记预览：笔记行与小记行都可点进预览（分别回传 note / quick），文件夹行不可点", async () => {
    const ts = "2026-11-24T00:00:00.000Z";
    const onPreview = vi.fn();
    listTrashTree.mockResolvedValue([
      { id: "n1", title: "文档", kind: "note", parentId: null, deletedAt: ts, cloudDeleted: false },
      { id: "f1", title: "文件夹", kind: "folder", parentId: null, deletedAt: ts, cloudDeleted: false },
    ]);
    listQuickNoteTrash.mockResolvedValue([
      { id: "q1", createdAt: ts, updatedAt: ts, deletedAt: ts, previewText: "小记预览文字", cloudDeleted: false },
    ]);
    await render(onPreview);
    expect(rows()).toHaveLength(2);
    await click(button("文档"));
    await click(rows()[0].querySelector<HTMLButtonElement>(".mobile-trash-preview")!);
    expect(onPreview).toHaveBeenCalledWith("n1", "note");
    expect(rows()[1].querySelector(".mobile-trash-preview")).toBeNull();
    await click(button("小记"));
    await click(button("小记预览文字"));
    expect(onPreview).toHaveBeenCalledWith("q1", "quick");
  });

  it("带徽标的行仍可恢复（不限制恢复）", async () => {
    listTrashTree.mockResolvedValue([
      { id: "n1", title: "云端已删文档", kind: "note", parentId: null, deletedAt: "2026-10-25T00:00:00.000Z", cloudDeleted: true },
    ]);
    await render();
    const restoreBtn = rows()[0].querySelector<HTMLButtonElement>('button[title="恢复"]');
    expect(restoreBtn).not.toBeNull();
    await act(async () => { restoreBtn!.click(); await Promise.resolve(); });
    expect(restoreTreeItem).toHaveBeenCalledWith("n1", "note");
  });
});

it("展示知识库、分组和文档的完整树，只清空当前标签页", async () => {
  const deletedAt = "2026-12-16T00:00:00.000Z";
  listTrashTree.mockResolvedValue([
    { id: "n", title: "嵌套文档", parentId: "g", kind: "note", deletedAt, cloudDeleted: false },
    { id: "nb", title: "知识库", parentId: null, kind: "folder", nodeType: "notebook", deletedAt, cloudDeleted: false },
    { id: "g", title: "分组", parentId: "nb", kind: "folder", nodeType: "group", deletedAt, cloudDeleted: false },
    { id: "diary", title: "今天的日记", parentId: null, kind: "note", fromDiary: true, deletedAt, cloudDeleted: false },
  ]);
  listQuickNoteTrash.mockResolvedValue([{ id: "q", deletedAt, previewText: "一条小记", cloudDeleted: false }]);
  await render();
  expect(rows().map((row) => row.querySelector(".mobile-trash-title")?.textContent)).toEqual(["知识库", "分组", "嵌套文档"]);
  expect([...host.querySelectorAll("[role=tab]")].map((el) => el.textContent?.replace(/\s+/g, ""))).toEqual(["文档3", "小记1", "日记1"]);
  expect(host.querySelector("[data-set-id=\"trash-retention-days\"]")).toBeNull();

  expect(host.querySelectorAll(".mobile-trash-children")).toHaveLength(2);
  const collapse = host.querySelector<HTMLButtonElement>('button[aria-label="折叠"]')!;
  await click(collapse);
  expect(rows()).toHaveLength(1);
  await click(button("清空"));
  expect(emptyTrash).toHaveBeenLastCalledWith("docs", ["n", "nb", "g"]);
  await click(button("小记"));
  await click(button("清空"));
  expect(emptyTrash).toHaveBeenLastCalledWith("quick", ["q"]);
  await click(button("日记"));
  await click(button("清空"));
  expect(emptyTrash).toHaveBeenLastCalledWith("diary", ["diary"]);
});
