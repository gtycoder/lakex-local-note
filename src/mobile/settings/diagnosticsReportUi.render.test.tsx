// @vitest-environment jsdom
/** 设置 → 数据诊断：「复制诊断报告」生成隐私安全的结构化 JSON（复用按钮原语/toast/剪贴板）。 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSyncDiagnostics: vi.fn(),
  showToast: vi.fn(),
  writeText: vi.fn(),
}));
vi.mock("../bridge", () => ({ bridge: { getSyncDiagnostics: mocks.getSyncDiagnostics } }));
vi.mock("../ui/toastBus", () => ({ showToast: mocks.showToast }));

import { DataDiagnosticsSection } from "./BasicSettingsSections";

const appInfo = { name: "LakexLocalNote", version: "2.1.13", build: "213", protocolVersion: "4", platform: "android" };
const diag = { noteCount: 4, folderCount: 2, quickNoteCount: 3, resourceCount: 5, orphanCount: 1, gcPendingCount: 0, snapshotCount: 2, dbBytes: 2048 };

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem("lakex-local-notes-mobile.crashLog", JSON.stringify([{
    at: "2026-12-27T09:00:00.000Z",
    scope: "promise",
    message: "boom token=abc123 /Users/alice/secret.lake 私密正文",
    stack: "Error at /Users/alice/app.js:1:1",
  }]));
  localStorage.setItem("lakex-local-notes-mobile.diaryWarnings", JSON.stringify([{
    at: "2026-12-27T09:01:00.000Z",
    code: "multiple-notebooks",
    message: "伪造",
  }]));
  mocks.getSyncDiagnostics.mockResolvedValue([{
    at: "2026-12-27T09:50:00.000Z", ok: false, durationMs: 800, generation: 3, published: false,
    uploaded: 1, downloaded: 0, deleted: 0, conflicts: 0, warningCount: 1,
    warnings: ["原文含 标题"], failed: [{ kind: "asset_missing", message: "标题", title: "标题", filename: "a.png" }],
    phases: [], requests: { total: 4, get: 2, put: 1, list: 1, del: 0 },
    retries: { publish: 0, lockBusy: 1, cloudRace: 0 },
    skipped: [{ reason: "asset_missing", count: 1 }],
    error: { code: "network", errorClass: "retryable", message: "私密正文" },
  }]);
  mocks.writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: mocks.writeText } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("DataDiagnosticsSection 诊断报告", () => {
  it("点击「复制诊断报告」写入可解析 JSON（含同步重试/跳过、崩溃/日记告警，且脱敏）", async () => {
    await act(async () => {
      root.render(<DataDiagnosticsSection appInfo={appInfo} diag={diag} />);
    });
    const buttons = [...host.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.map((button) => button.textContent?.trim())).toContain("复制诊断信息");
    const reportButton = buttons.find((button) => button.textContent?.trim() === "复制诊断报告")!;
    expect(reportButton.className).toContain("mb-btn");
    await act(async () => {
      reportButton.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mocks.showToast).toHaveBeenCalledWith("诊断报告已复制");
    expect(mocks.getSyncDiagnostics).toHaveBeenCalled();
    const raw = mocks.writeText.mock.calls[0]?.[0] as string;
    expect(typeof raw).toBe("string");
    const report = JSON.parse(raw);
    expect(report.kind).toBe("lakex-local-note-mobile-diagnostics");
    expect(report.app).toMatchObject({ name: "LakexLocalNote", version: "2.1.13", build: "213", platform: "android" });
    expect(report.data).toEqual(diag);
    expect(report.crashes).toHaveLength(1);
    expect(report.crashes[0]).toMatchObject({ scope: "promise", messageClass: "unknown", hasStack: true });
    expect(report.crashes[0]).not.toHaveProperty("message");
    expect(report.diaryWarnings[0]).toMatchObject({ code: "multiple-notebooks", message: "存在多个 space='diary' 的笔记本：取第一个为准（不自动修复）" });
    expect(report.sync.recentRounds[0]).toMatchObject({ ok: false, requests: { total: 4 }, retries: { lockBusy: 1 }, skipped: [{ reason: "asset_missing", count: 1 }] });
    for (const forbidden of ["abc123", "alice", "boom", "私密正文", "标题", "a.png", "原文含"]) {
      expect(raw, forbidden).not.toContain(forbidden);
    }
  });
});
