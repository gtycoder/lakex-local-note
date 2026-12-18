// @vitest-environment jsdom
/**
 * useAutoSync 启动调度护栏（261218）：
 *  · 就绪（ready）后**下一帧**即触发「开启应用」对齐，不再 requestIdleCallback 空等；
 *  · capture 会话仍跳过；manual 仍不自动出网；断点续传仍优先（manual 也续）；
 *  · interval 档与 onOpenClose 档共用这次「开启应用」触发（shouldSyncOnOpenClose）。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  syncNow: vi.fn(),
  ensureSearchIndex: vi.fn(),
  getLocalTrashRetention: vi.fn(),
  listTrashTree: vi.fn(),
  purgeTreeItem: vi.fn(),
  getHistorySettings: vi.fn(),
  cleanupHistory: vi.fn(),
  readSyncSettings: vi.fn(),
  subscribeSyncSettings: vi.fn(),
  whenQuickNoteLaunchResolved: vi.fn(),
  reportNativeActionError: vi.fn(),
  hasInterruptedSync: vi.fn(),
  ensureDb: vi.fn(),
  readSyncStatus: vi.fn(),
  subscribeSyncStatus: vi.fn(),
  dismissNoteTabs: vi.fn(),
  runScheduledHistoryCleanup: vi.fn(),
  runScheduledTrashPurge: vi.fn(),
  addAppListener: vi.fn(),
  removeAppListener: vi.fn(),
}));

vi.mock("../bridge", () => ({
  bridge: {
    syncNow: m.syncNow,
    ensureSearchIndex: m.ensureSearchIndex,
    getLocalTrashRetention: m.getLocalTrashRetention,
    listTrashTree: m.listTrashTree,
    purgeTreeItem: m.purgeTreeItem,
    getHistorySettings: m.getHistorySettings,
    cleanupHistory: m.cleanupHistory,
  },
}));
vi.mock("../sync/syncSettingsStore", () => ({
  readSyncSettings: m.readSyncSettings,
  subscribeSyncSettings: m.subscribeSyncSettings,
}));
vi.mock("../native/quickNoteShortcut", () => ({ whenQuickNoteLaunchResolved: m.whenQuickNoteLaunchResolved }));
vi.mock("../../lib/nativeErrors", () => ({ reportNativeActionError: m.reportNativeActionError }));
vi.mock("../sync/syncResumeMarker", () => ({ hasInterruptedSync: m.hasInterruptedSync }));
vi.mock("../bridge/context", () => ({ ensureDb: m.ensureDb }));
vi.mock("../sync/syncStatusStore", () => ({
  readSyncStatus: m.readSyncStatus,
  subscribeSyncStatus: m.subscribeSyncStatus,
}));
vi.mock("../notebook/tabDismissal", () => ({ dismissNoteTabs: m.dismissNoteTabs }));
vi.mock("../sync/historyCleanupScheduler", () => ({ runScheduledHistoryCleanup: m.runScheduledHistoryCleanup }));
vi.mock("../sync/trashAutoPurge", () => ({ runScheduledTrashPurge: m.runScheduledTrashPurge }));
vi.mock("@capacitor/app", () => ({ App: { addListener: m.addAppListener } }));

import { useAutoSync } from "./useAutoSync";

let root: Root;
let host: HTMLDivElement;
let frames: FrameRequestCallback[];
let idleSpy: ReturnType<typeof vi.fn>;
let mounted = true;

function Harness({ ready }: { ready: boolean }) {
  useAutoSync(ready);
  return null;
}

function renderReady(ready: boolean) {
  act(() => root.render(createElement(Harness, { ready })));
}

/** 触发已排队的 rAF 回调，并把随后的 microtask 链跑完。 */
async function flushFrame() {
  const queued = frames.splice(0);
  await act(async () => {
    for (const cb of queued) cb(0);
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  mounted = true;
  frames = [];
  vi.stubGlobal("requestAnimationFrame", vi.fn((cb: FrameRequestCallback) => { frames.push(cb); return frames.length; }));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  idleSpy = vi.fn(() => 1);
  vi.stubGlobal("requestIdleCallback", idleSpy);
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  m.readSyncSettings.mockReturnValue({ enabled: true, autoMode: "onOpenClose", autoIntervalMinutes: 15 });
  m.subscribeSyncSettings.mockReturnValue(() => undefined);
  m.subscribeSyncStatus.mockReturnValue(() => undefined);
  m.readSyncStatus.mockReturnValue(null);
  m.whenQuickNoteLaunchResolved.mockResolvedValue(false);
  m.hasInterruptedSync.mockResolvedValue(false);
  m.ensureDb.mockResolvedValue({});
  m.syncNow.mockResolvedValue({ message: "ok", quickNotes: null });
  m.ensureSearchIndex.mockResolvedValue(undefined);
  m.getLocalTrashRetention.mockResolvedValue({ days: 0 });
  m.listTrashTree.mockResolvedValue([]);
  m.purgeTreeItem.mockResolvedValue(true);
  m.getHistorySettings.mockResolvedValue({});
  m.cleanupHistory.mockResolvedValue(undefined);
  m.runScheduledHistoryCleanup.mockResolvedValue(undefined);
  m.runScheduledTrashPurge.mockResolvedValue({ purged: 0, failed: 0, skipped: false });
  m.addAppListener.mockResolvedValue({ remove: m.removeAppListener });
});

afterEach(() => {
  if (mounted) act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("useAutoSync 冷启动就绪触发（261218）", () => {
  it("ready 后下一帧即触发；不再走 requestIdleCallback", async () => {
    renderReady(false);
    expect(frames).toHaveLength(0);
    renderReady(true);
    expect(frames).toHaveLength(1);
    expect(m.syncNow).not.toHaveBeenCalled();
    await flushFrame();
    expect(m.syncNow).toHaveBeenCalledTimes(1);
    expect(m.whenQuickNoteLaunchResolved).toHaveBeenCalled();
    expect(idleSpy).not.toHaveBeenCalled();
  });

  it("rAF 不回调时 500ms 兜底触发一次；之后回调也不会重复", async () => {
    renderReady(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(499); });
    expect(m.syncNow).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(m.syncNow).toHaveBeenCalledTimes(1);
    await flushFrame(); // 已取消的 frame 迟到也不得再发
    expect(m.syncNow).toHaveBeenCalledTimes(1);
  });

  it("无 requestAnimationFrame 时回落 setTimeout(0)", async () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    renderReady(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(m.syncNow).toHaveBeenCalledTimes(1);
  });

  it("ready 前不排帧；卸载取消待发帧", async () => {
    renderReady(false);
    expect(frames).toHaveLength(0);
    renderReady(true);
    expect(frames).toHaveLength(1);
    act(() => { root.unmount(); });
    mounted = false;
    const queued = frames.splice(0);
    await act(async () => { for (const cb of queued) cb(0); });
    expect(m.syncNow).not.toHaveBeenCalled();
  });

  it("capture 会话仍跳过自动同步", async () => {
    m.whenQuickNoteLaunchResolved.mockResolvedValue(true);
    renderReady(true);
    await flushFrame();
    expect(m.syncNow).not.toHaveBeenCalled();
    expect(m.hasInterruptedSync).not.toHaveBeenCalled();
  });

  it("manual 档不自动出网；有断点续传时仍无条件续（优先于档位）", async () => {
    m.readSyncSettings.mockReturnValue({ enabled: true, autoMode: "manual", autoIntervalMinutes: 15 });
    renderReady(true);
    await flushFrame();
    expect(m.syncNow).not.toHaveBeenCalled();
    expect(m.hasInterruptedSync).toHaveBeenCalledTimes(1);

    m.hasInterruptedSync.mockResolvedValue(true);
    renderReady(false);
    await flushFrame();
    renderReady(true);
    await flushFrame();
    expect(m.syncNow).toHaveBeenCalledTimes(1);
  });

  it("interval 档也共用 ready 这一帧的「开启应用」触发", async () => {
    m.readSyncSettings.mockReturnValue({ enabled: true, autoMode: "interval", autoIntervalMinutes: 15 });
    renderReady(true);
    await flushFrame();
    expect(m.syncNow).toHaveBeenCalledTimes(1);
  });
});
