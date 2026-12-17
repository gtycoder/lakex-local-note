import { describe, expect, it } from "vitest";
import { buildSyncProgressView, buildSyncStatusModel } from "./syncStatusModel";

const base = { phase: "idle" as const, message: "仅本地保存", lastSyncedAt: null, pendingChanges: 0 };

describe("buildSyncStatusModel", () => {
  it("261204 标签变动计入待同步（pendingTotal 含 tags、状态翻待同步）", () => {
    const base = { phase: "idle" as const, message: "", lastSyncedAt: "2026-11-24T00:00:00.000Z", pendingChanges: 0 };
    expect(buildSyncStatusModel({ sync: base, pendingDocuments: 0, pendingTags: 2, cloudEnabled: true })).toMatchObject({ pendingTotal: 2, statusClass: "pending", statusLabel: "待同步", pendingDirection: "upload" });
    expect(buildSyncStatusModel({ sync: base, pendingDocuments: 1, pendingFolders: 1, pendingQuickNotes: 1, pendingTags: 1, cloudEnabled: true }).pendingTotal).toBe(4);
  });
  it("defaults to local saved and exposes pending counts", () => {
    expect(buildSyncStatusModel({ sync: base, pendingDocuments: 0, cloudEnabled: true })).toMatchObject({ statusLabel: "仅本地保存", statusClass: "local", pendingTotal: 0 });
    expect(buildSyncStatusModel({ sync: base, pendingDocuments: 2, pendingFolders: 1, pendingQuickNotes: 1, cloudEnabled: true })).toMatchObject({ statusLabel: "待同步", statusClass: "pending", pendingTotal: 4 });
  });

  it("preserves syncing, error, and conflict snapshot semantics", () => {
    expect(buildSyncStatusModel({ sync: { ...base, phase: "syncing" }, pendingDocuments: 0, cloudEnabled: true })).toMatchObject({ statusLabel: "同步中", statusClass: "syncing" });
    expect(buildSyncStatusModel({ sync: { ...base, phase: "error" }, pendingDocuments: 0, cloudEnabled: true })).toMatchObject({ statusLabel: "同步失败", statusClass: "error" });
    expect(buildSyncStatusModel({ sync: base, pendingDocuments: 0, cloudEnabled: true, conflictSnapshotCount: 1 })).toMatchObject({ hasConflictSnapshot: true, accessibleLabel: expect.stringContaining("历史快照") });
  });

  it("261217 远端有变更（remoteAhead）⇒ pending 色但文案是「有云端变更」；本地待同步优先", () => {
    const synced = { ...base, phase: "success" as const, lastSyncedAt: "2026-08-31T10:00:00Z", message: "同步完成" };
    expect(buildSyncStatusModel({ sync: { ...synced, remoteAhead: true }, pendingDocuments: 0, cloudEnabled: true }))
      .toMatchObject({ statusClass: "pending", statusLabel: "有云端变更", remoteAhead: true, pendingDirection: "download" });
    expect(buildSyncStatusModel({ sync: { ...synced, remoteAhead: true }, pendingDocuments: 1, cloudEnabled: true }))
      .toMatchObject({ statusClass: "pending", statusLabel: "待同步", remoteAhead: false, pendingDirection: "upload" });
    expect(buildSyncStatusModel({ sync: synced, pendingDocuments: 0, cloudEnabled: true }))
      .toMatchObject({ statusClass: "synced", statusLabel: "已同步", remoteAhead: false, pendingDirection: null });
  });

  it("shows combined cloud-check after sync completes (aligned with SiYuan)", () => {
    expect(buildSyncStatusModel({ sync: { ...base, phase: "success", lastSyncedAt: "2026-08-31T10:00:00Z", message: "同步完成" }, pendingDocuments: 0, cloudEnabled: true })).toMatchObject({ statusLabel: "已同步", statusClass: "synced" });
  });
});

describe("buildSyncProgressView（桌面浮层本轮实时进度）", () => {
  it("下载阶段保留阶段计数、去掉内部版本前缀并计算百分比", () => {
    expect(buildSyncProgressView({ phase: "download", message: "v3：下载附件 89/400", current: 89, total: 400 })).toEqual({
      label: "下载附件 89/400",
      percent: 22,
    });
  });

  it("主循环无总数时用资源子进度；连接阶段无总数为不确定进度条", () => {
    expect(buildSyncProgressView({
      phase: "download", message: "v4：应用远端变更 3/4", current: 3, total: 4, assetCurrent: 1, assetTotal: 2,
    })?.percent).toBe(75);
    expect(buildSyncProgressView({ phase: "connect", message: "v3：连接 S3..." })).toEqual({
      label: "连接 S3...",
      percent: null,
    });
    expect(buildSyncProgressView({ phase: "upload", message: "v3：上传变更 1/3", current: 1, total: 3 })).toEqual({
      label: "上传变更 1/3",
      percent: 33,
    });
  });

  it("没有 message 时回落到阶段标签；完成/失败/无进度不显示", () => {
    expect(buildSyncProgressView({ phase: "download", message: "", current: 1, total: 2 })).toEqual({
      label: "下载远端变更",
      percent: 50,
    });
    expect(buildSyncProgressView({ phase: "done", message: "同步完成" })).toBeNull();
    expect(buildSyncProgressView({ phase: "download", message: "同步失败", error: "boom" })).toBeNull();
    expect(buildSyncProgressView(null)).toBeNull();
  });
});