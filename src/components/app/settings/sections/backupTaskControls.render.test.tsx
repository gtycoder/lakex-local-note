// @vitest-environment jsdom
/** 备份 / 便携包导出的最小取消与进度控件（只验证 DOM 状态 → 回调接线，不触碰设置元数据）。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupSection } from "./BackupSection";
import type { SettingsPanelContext } from "../useSettingsPanelScope";

vi.mock("../../../../lib/native", () => ({ native: {} }));

const baseCtx = (over: Partial<Record<string, unknown>> = {}) => ({
  backup: { busy: false, message: null, error: null },
  hist: { busy: false },
  histCfg: null,
  histText: null,
  lastCleanup: null,
  stats: null,
  runCleanup: vi.fn(),
  saveHistCfg: vi.fn(),
  backupCfg: { enabled: true, intervalDays: 1, keepCount: 7, maxTotalBytes: 300 * 1024 * 1024 },
  backupResult: null,
  backupText: null,
  backupUsageBusy: false,
  backupUsageInfo: { tone: "ok", countText: "共 0 份", sizeText: "", limitText: null, newestText: null, note: null },
  backupCancelRequested: false,
  backupProgressText: null,
  cancelBackupNow: vi.fn(async () => {}),
  cloudOffline: false,
  loadBackupUsage: vi.fn(),
  loadPortableStatus: vi.fn(),
  portable: { busy: false, message: null, error: null },
  portableCancelRequested: false,
  portableProgress: null,
  portableProgressText: null,
  portableStatusText: "尚未导出",
  cancelPortableExport: vi.fn(async () => {}),
  revealFolder: vi.fn(),
  runBackup: vi.fn(),
  runBackupNow: vi.fn(),
  runCloudRestore: vi.fn(),
  runPortableExport: vi.fn(),
  runPortableImport: vi.fn(),
  runRestoreFromBackup: vi.fn(),
  runRestoreFromBackupDir: vi.fn(),
  saveBackupCfg: vi.fn(),
  ...over,
}) as unknown as SettingsPanelContext;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("CSS", { supports: () => false });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const renderSection = (ctx: SettingsPanelContext) => act(() => root.render(createElement(BackupSection, { c: ctx })));
const button = (text: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.textContent ?? "").trim() === text);
const click = async (btn: HTMLButtonElement) => { await act(async () => { btn.click(); }); };

describe("备份与恢复 · 长任务取消控件", () => {
  it("数据库备份进行中：显示进度、「取消备份」并调用 cancelBackupNow；请求取消后置灰", async () => {
    const cancelBackupNow = vi.fn(async () => {});
    const ctx = baseCtx({
      backup: { busy: true, message: null, error: null },
      backupProgressText: "备份小记库快照",
      backupCancelRequested: false,
      cancelBackupNow,
    });
    renderSection(ctx);
    expect(host.textContent).toContain("备份小记库快照");
    expect(host.querySelector('[role="status"]')!.textContent).toBe("备份小记库快照");
    const cancel = button("取消备份")!;
    expect(cancel).toBeTruthy();
    await click(cancel);
    expect(cancelBackupNow).toHaveBeenCalledTimes(1);

    renderSection(baseCtx({
      backup: { busy: true, message: null, error: null },
      backupProgressText: "备份小记库快照",
      backupCancelRequested: true,
      cancelBackupNow,
    }));
    expect(button("正在取消…")!.disabled).toBe(true);
  });

  it("便携包导出进行中：显示进度与「取消导出」，点击调用 cancelPortableExport", async () => {
    const cancelPortableExport = vi.fn(async () => {});
    renderSection(baseCtx({
      portable: { busy: true, message: null, error: null },
      portableProgress: { phase: "write", filesDone: 2, filesTotal: 10, bytesWritten: 2048 },
      portableProgressText: "生成便携包，已处理 2.0 KB（2/10）",
      portableCancelRequested: false,
      cancelPortableExport,
    }));
    expect(host.textContent).toContain("生成便携包，已处理 2.0 KB（2/10）");
    const cancel = button("取消导出")!;
    expect(cancel).toBeTruthy();
    await click(cancel);
    expect(cancelPortableExport).toHaveBeenCalledTimes(1);

    renderSection(baseCtx({
      portable: { busy: true, message: null, error: null },
      portableProgressText: "生成便携包，已处理 2.0 KB（2/10）",
      portableCancelRequested: true,
      cancelPortableExport,
    }));
    expect(button("正在取消…")!.disabled).toBe(true);
  });

  it("空闲时不渲染取消按钮", () => {
    renderSection(baseCtx());
    expect(button("取消备份")).toBeUndefined();
    expect(button("取消导出")).toBeUndefined();
  });

  it("便携包导出失败/取消结果有用户可见文案（error / message）", () => {
    renderSection(baseCtx({ portable: { busy: false, message: null, error: "导出失败：磁盘已满" } }));
    expect(host.textContent).toContain("导出失败：磁盘已满");
    renderSection(baseCtx({ portable: { busy: false, message: "已取消导出便携包（未留下半成品）", error: null } }));
    expect(host.textContent).toContain("已取消导出便携包（未留下半成品）");
  });
});
