// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 261215 用户：点击开始同步后要有本轮动态窗口（悬停只看上次结果）。
 * 锁定：手动同步进入主循环前先弹常驻 busy SyncToast；成功后把该 busy 收掉，不额外弹结果窗。
 */
const h = vi.hoisted(() => ({
  native: {
    getS3Settings: vi.fn(),
    getSyncSettings: vi.fn(),
    syncNow: vi.fn(),
  },
}));
vi.mock("../lib/native", () => ({ native: h.native }));

import { useSyncController } from "./useSyncController";

let runSync: (() => Promise<void>) | null = null;

interface HarnessProps {
  setSync: ReturnType<typeof vi.fn>;
  setSyncToast: ReturnType<typeof vi.fn>;
  showSyncToast: ReturnType<typeof vi.fn>;
}

function Harness({ setSync, setSyncToast, showSyncToast }: HarnessProps) {
  const noop = () => undefined;
  runSync = useSyncController({
    setSync: setSync as never,
    setCloudConfigured: noop as never,
    setCloudEnabled: noop as never,
    setSyncToast: setSyncToast as never,
    setConflictSnapshotNotice: noop as never,
    setSettingsCategory: noop as never,
    setSettingsOpen: noop as never,
    showSyncToast: showSyncToast as never,
    showNoticeWithAction: noop as never,
    setHistoryNoteId: noop as never,
    setHistoryOpen: noop as never,
  });
  return null;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  runSync = null;
  h.native.getS3Settings.mockReset().mockResolvedValue({ endpoint: "https://s3.example.test" });
  h.native.getSyncSettings.mockReset().mockResolvedValue({ enabled: true, autoMode: "manual" });
  h.native.syncNow.mockReset().mockResolvedValue({
    uploaded: 1,
    downloaded: 2,
    completedAt: "2026-12-15T08:00:00.000Z",
    quickNotes: { uploaded: 0, downloaded: 0, conflicts: 0, completedAt: "2026-12-15T08:00:00.000Z" },
    supersededNotes: [],
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("useSyncController 手动同步进度窗（261215）", () => {
  it("点击开始时显示 busy 进度窗，成功后只收掉不另弹结果窗", async () => {
    const setSync = vi.fn();
    const setSyncToast = vi.fn();
    const showSyncToast = vi.fn();
    act(() => root.render(createElement(Harness, { setSync, setSyncToast, showSyncToast })));
    expect(runSync).toBeTypeOf("function");

    await act(async () => { await runSync!(); });

    expect(h.native.syncNow).toHaveBeenCalledTimes(1);
    expect(showSyncToast).toHaveBeenCalledWith(expect.objectContaining({ kind: "busy", title: "正在同步" }));
    const clear = setSyncToast.mock.calls.map(([arg]) => arg).find((arg) => typeof arg === "function") as ((current: { kind: string } | null) => unknown) | undefined;
    expect(clear).toBeTypeOf("function");
    expect(clear!({ kind: "busy" })).toBeNull();
    expect(showSyncToast).toHaveBeenCalledTimes(1);
  });
});
