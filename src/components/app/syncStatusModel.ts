import type { SyncProgress, SyncStatus } from "../../lib/types";

export interface SyncStatusModelInput {
  sync: SyncStatus;
  pendingDocuments: number;
  pendingFolders?: number;
  pendingQuickNotes?: number;
  /** 261204：标签变动（目录增删改名 + 打标）也进待同步。 */
  pendingTags?: number;
  cloudEnabled: boolean;
  conflictSnapshotCount?: number;
}

export interface SyncStatusModel {
  pendingTotal: number;
  statusLabel: string;
  statusClass: "local" | "pending" | "syncing" | "synced" | "error" | "disabled";
  accessibleLabel: string;
  hasConflictSnapshot: boolean;
  /** 261217：仅因远端有变更而进入 pending（顶栏用下载图标、文案「有云端变更」）。 */
  remoteAhead: boolean;
  /** 261217：待同步方向 —— upload=待上传（黄）、download=待下载（蓝）；非 pending 为 null。 */
  pendingDirection: "upload" | "download" | null;
}

/** 同步进行中的实时进度文案（浮层显示；B' 分类合计仍是上一轮完成后的结果）。 */
export interface SyncProgressView {
  label: string;
  /** 可计算时给 0–100；无总数（连接/阶段切换）时 null，用不确定进度条。 */
  percent: number | null;
}

const PHASE_FALLBACK_LABEL: Record<SyncProgress["phase"], string> = {
  connect: "连接 S3",
  download: "下载远端变更",
  upload: "上传本地变更",
  manifest: "提交云端索引",
  "quick-notes": "同步小记",
  done: "同步完成",
};

function percentOf(done: number | undefined, total: number | undefined): number | null {
  if (done === undefined || total === undefined || !Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

/**
 * 桌面同步实时进度（261215）：主进程的 SyncProgress.message 已带阶段与计数（「v3：下载正文 12/113」），
 * 去掉内部版本前缀后直接展示；百分比优先用主循环计数，其次资源子进度。
 */
export function buildSyncProgressView(progress: SyncProgress | null | undefined): SyncProgressView | null {
  if (!progress || progress.error || progress.phase === "done") return null;
  const clean = progress.message.replace(/^v\d+：/, "").trim();
  return {
    label: clean || PHASE_FALLBACK_LABEL[progress.phase] || "同步中…",
    percent: percentOf(progress.current, progress.total) ?? percentOf(progress.assetCurrent, progress.assetTotal),
  };
}

export function buildSyncStatusModel(input: SyncStatusModelInput): SyncStatusModel {
  const pendingTotal = Math.max(0, input.pendingDocuments + (input.pendingFolders ?? 0) + (input.pendingQuickNotes ?? 0) + (input.pendingTags ?? 0));
  let statusClass: SyncStatusModel["statusClass"] = "local";
  let statusLabel = "仅本地保存";
  if (!input.cloudEnabled) {
    statusClass = "disabled";
    statusLabel = "云同步未配置";
  } else if (input.sync.phase === "syncing") {
    statusClass = "syncing";
    statusLabel = "同步中";
  } else if (input.sync.phase === "error") {
    statusClass = "error";
    statusLabel = "同步失败";
  } else if (pendingTotal > 0 || input.sync.pendingChanges > 0) {
    statusClass = "pending";
    statusLabel = "待同步";
  } else if (input.sync.remoteAhead) {
    // 261217：远端 pointer 比本地 baseline 新（手机改了、还没拉）⇒ 同样用 pending 色，但文案说明是云端有新变更。
    statusClass = "pending";
    statusLabel = "有云端变更";
  } else if (input.sync.lastSyncedAt) {
    // 对齐思源：同步完成后按钮为"云+对钩"组合图标（默认色、不变绿），仅文字标注"已同步"
    statusClass = "synced";
    statusLabel = "已同步";
  }
  const accessibleLabel = `${statusLabel}${input.conflictSnapshotCount ? `，${input.conflictSnapshotCount} 个历史快照提醒` : ""}`;
  const remoteAhead = Boolean(input.sync.remoteAhead) && pendingTotal === 0 && input.sync.pendingChanges <= 0;
  const pendingDirection: SyncStatusModel["pendingDirection"] = statusClass === "pending" ? (remoteAhead ? "download" : "upload") : null;
  return { pendingTotal, statusLabel, statusClass, accessibleLabel, hasConflictSnapshot: Boolean(input.conflictSnapshotCount), remoteAhead, pendingDirection };
}