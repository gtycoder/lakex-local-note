// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 261208 用户报障：S3 同步收到新标签后，标签空间（标签页）不自动刷新。
 * 根因：标签空间数据（useTagSpaceData）只在挂载时读一次，而标签页 keep-alive；同步完成也没有
 * 任何一处调 tagSpace.reload()。修法 = sync-progress 的唯一 owner（useSyncProgress）在 done 分支刷新它。
 */
const h = vi.hoisted(() => ({
  isDesktop: vi.fn(() => true),
  onSyncProgress: vi.fn(() => () => {}),
  getSyncStatus: vi.fn(async () => ({ lastSyncedAt: null, lastResult: null })),
  getSyncSettings: vi.fn(async () => ({ enabled: true })),
  listNoteSummaries: vi.fn(async () => []),
  listTreeNodes: vi.fn(async () => []),
  getNoteDigest: vi.fn(async () => null),
  readNote: vi.fn(async () => null),
}));
vi.mock("../lib/native", () => ({ isDesktop: h.isDesktop, native: h }));

import { useSyncProgress } from "./useSyncProgress";
import type { OpenTab } from "../desktop/desktopTypes";
import type { SyncStatus } from "../lib/types";

let emit: ((progress: never) => void) | null = null;
const refreshQuickNotes = vi.fn();
const openQuickHistory = vi.fn();
const quickNotesRef = { current: { refresh: refreshQuickNotes, openHistory: openQuickHistory } as never };
const openTabsRef: { current: OpenTab[] } = { current: [] };

function Harness({ reloadTagSpace, setSync, showNoticeWithAction, setTrashOpen, setConflictSnapshotNotice, setOpenTabs }: { reloadTagSpace?: () => void | Promise<void>; setSync?: (updater: (current: SyncStatus) => SyncStatus) => void; showNoticeWithAction?: (text: string, action: unknown) => void; setTrashOpen?: (open: boolean) => void; setConflictSnapshotNotice?: (updater: unknown) => void; setOpenTabs?: (updater: unknown) => void }) {
  const noop = () => undefined;
  useSyncProgress({
    setSync: (setSync ?? noop) as never,
    setCloudEnabled: noop as never,
    setNotes: noop as never,
    setTreeNodes: noop as never,
    setOpenTabs: (setOpenTabs ?? noop) as never,
    setConflictSnapshotNotice: (setConflictSnapshotNotice ?? noop) as never,
    setHistoryNoteId: noop as never,
    setHistoryOpen: noop as never,
    setNotice: noop as never,
    setTrashOpen: (setTrashOpen ?? noop) as never,
    showNoticeWithAction: (showNoticeWithAction ?? noop) as never,
    showNotice: noop as never,
    openSyncSettings: noop,
    quickNotesRef,
    openTabsRef,
    reloadTagSpace,
  });
  return null;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  emit = null;
  h.onSyncProgress.mockReset();
  h.onSyncProgress.mockImplementation(((cb: (progress: never) => void) => {
    emit = cb;
    return () => {};
  }) as never);
  h.getNoteDigest.mockReset().mockResolvedValue(null);
  h.readNote.mockReset().mockResolvedValue(null);
  refreshQuickNotes.mockReset();
  openQuickHistory.mockReset();
  openTabsRef.current = [];
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  emit = null;
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
/** 任意非 done 阶段（真实枚举里叫 connect/download/upload/...；这里只验证「不是 done」这条判据）。 */
const inFlight = { phase: "syncing", message: "同步中..." } as never;
const done = { phase: "done", message: "同步完成" } as never;

describe("useSyncProgress 同步完成后刷新标签空间（261208）", () => {
  it("done 且无错误 ⇒ reloadTagSpace 恰好 1 次（小记列表照旧刷新）", async () => {
    const reloadTagSpace = vi.fn();
    act(() => root.render(createElement(Harness, { reloadTagSpace })));
    await act(async () => { emit!(done); await tick(); await tick(); });
    expect(reloadTagSpace).toHaveBeenCalledTimes(1);
    expect(refreshQuickNotes).toHaveBeenCalledTimes(1);
  });

  it("同步进行中（非 done）⇒ 0 次", async () => {
    const reloadTagSpace = vi.fn();
    act(() => root.render(createElement(Harness, { reloadTagSpace })));
    await act(async () => { emit!(inFlight); await tick(); });
    expect(reloadTagSpace).not.toHaveBeenCalled();
  });

  it("done 但带 error（失败分支）⇒ 0 次", async () => {
    const reloadTagSpace = vi.fn();
    act(() => root.render(createElement(Harness, { reloadTagSpace })));
    await act(async () => { emit!({ phase: "done", message: "同步失败", error: "boom" } as never); await tick(); await tick(); });
    expect(reloadTagSpace).not.toHaveBeenCalled();
  });

  it("宿主换了回调 ⇒ 用的是最新的那个（订阅 deps 为空，靠 ref 保鲜）", async () => {
    const stale = vi.fn();
    const latest = vi.fn();
    act(() => root.render(createElement(Harness, { reloadTagSpace: stale })));
    act(() => root.render(createElement(Harness, { reloadTagSpace: latest })));
    await act(async () => { emit!(done); await tick(); await tick(); });
    expect(stale).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it("宿主没传 reloadTagSpace（可选）⇒ done 不抛错", async () => {
    act(() => root.render(createElement(Harness)));
    await act(async () => { emit!(done); await tick(); await tick(); });
    expect(refreshQuickNotes).toHaveBeenCalledTimes(1);
  });

  it("同步进行中把实时进度写入状态，done 时清空", async () => {
    const setSync = vi.fn();
    act(() => root.render(createElement(Harness, { setSync })));
    const live = { phase: "download", message: "v3：下载附件 1/2", current: 1, total: 2 } as never;
    await act(async () => { emit!(live); await tick(); });
    const update = setSync.mock.calls.at(-1)?.[0] as ((current: SyncStatus) => SyncStatus) | undefined;
    expect(update?.({ phase: "idle", message: "", lastSyncedAt: null, pendingChanges: 0 })).toMatchObject({ phase: "syncing", progress: live });
    setSync.mockReset();
    await act(async () => { emit!(done); await tick(); await tick(); });
    const doneUpdate = setSync.mock.calls.at(-1)?.[0] as ((current: SyncStatus) => SyncStatus) | undefined;
    expect(doneUpdate?.({ phase: "syncing", message: "", lastSyncedAt: null, pendingChanges: 0, progress: live as never })).toMatchObject({ phase: "success", progress: null });
  });
});

describe("261217 冲突提示：说明哪一版、几时更新，被覆盖版本进了历史快照，请用户确认", () => {
  it("小记冲突 ⇒ 提示含本地版本时间 / 已存历史快照 / 远端版本时间 / 请确认，动作为查看历史", async () => {
    const showNoticeWithAction = vi.fn();
    const setTrashOpen = vi.fn();
    act(() => root.render(createElement(Harness, { showNoticeWithAction, setTrashOpen })));
    await act(async () => {
      emit!({
        phase: "done", message: "同步完成",
        supersededNotes: [{ id: "q1", title: "小记", space: "quickNotes", localUpdatedAt: "2026-12-17T01:30:00.000Z", remoteUpdatedAt: "2026-12-17T01:20:00.000Z" }],
      } as never);
      await tick(); await tick();
    });
    expect(showNoticeWithAction).toHaveBeenCalled();
    const [text, action] = showNoticeWithAction.mock.calls.at(-1) as [string, { label: string; onClick: () => void }];
    expect(text).toContain("小记冲突 1 条");
    expect(text).toContain("本地版本");
    expect(text).toContain("已存历史快照");
    expect(text).toContain("保留远端版本");
    expect(text).toContain("请确认");
    expect(action.label).toBe("查看历史");
    action.onClick();
    expect(openQuickHistory).toHaveBeenCalledWith("q1");
  });

  it("supersededNotes 的 space 保留到 conflictSnapshotNotice（App 才能按空间路由查看历史）", async () => {
    const setConflictSnapshotNotice = vi.fn();
    act(() => root.render(createElement(Harness, { setConflictSnapshotNotice })));
    await act(async () => {
      emit!({
        phase: "done", message: "同步完成",
        supersededNotes: [
          { id: "n1", title: "文档", space: "lake" },
          { id: "q1", title: "小记", space: "quickNotes" },
        ],
      } as never);
      await tick(); await tick();
    });
    const updater = setConflictSnapshotNotice.mock.calls.map(([arg]) => arg).find((arg) => typeof arg === "function") as ((prev: unknown[]) => unknown[]);
    expect(updater([])).toEqual([
      { noteId: "n1", title: "文档", space: "lake" },
      { noteId: "q1", title: "小记", space: "quickNotes" },
    ]);
  });

  it("superseded 文档 reload 后 baseHash 跟着新正文走（否则下次保存把恢复版当外部改动/静默覆盖）", async () => {
    const setOpenTabs = vi.fn();
    openTabsRef.current = [{ noteId: "n1", title: "旧", content: "旧的本地正文", dirty: true, lastAccessedAt: 1 }];
    h.getNoteDigest.mockResolvedValue({ id: "n1", title: "远端", updatedAt: "2026-12-24T00:00:00.000Z", deleted: false } as never);
    h.readNote.mockResolvedValue({ id: "n1", title: "远端", content: "远端正文", contentHash: "hash-remote" } as never);
    act(() => root.render(createElement(Harness, { setOpenTabs })));
    await act(async () => {
      emit!({ phase: "done", message: "同步完成", supersededNotes: [{ id: "n1", title: "远端", space: "lake" }] } as never);
      for (let i = 0; i < 6; i += 1) await tick();
    });
    let tabs = openTabsRef.current;
    for (const [updater] of setOpenTabs.mock.calls) if (typeof updater === "function") tabs = updater(tabs);
    expect(tabs[0].content).toBe("远端正文");
    expect(tabs[0].baseHash).toBe("hash-remote");
  });
});
