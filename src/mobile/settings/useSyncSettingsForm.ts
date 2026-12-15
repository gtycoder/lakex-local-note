import { useCallback, useEffect, useState } from "react";
import type { SyncSettings, SyncWarning } from "../../lib/types";
import { bridge } from "../bridge";
import { writeSyncSettings } from "../sync/syncSettingsStore";
import { describeSyncBreakdown, describeSyncStatus, readSyncStatus, subscribeSyncStatus, type MobileSyncStatus } from "../sync/syncStatusStore";
import { describeSyncProgress, readSyncProgress, subscribeSyncProgress, type SyncProgressSnapshot } from "../sync/syncProgressStore";
import type { S3v3DiagnosticReport } from "../../core/s3v3Report";

const DEFAULT_SYNC_SETTINGS: SyncSettings = { enabled: true, autoMode: "manual", autoIntervalMinutes: 15 };

/** 设置页同步状态：配置草稿、上次同步可观测性（手动同步入口/首次相遇弹窗已上收到右上角 manualSync）。 */
export function useSyncSettingsForm(open: boolean) {
  const [syncSettings, setSyncSettings] = useState<SyncSettings | null>(null);
  // task-67：跳过项摘要随「上次同步」落盘 ⇒ 冷启动/重启先显示上次留下的摘要（最多 20 条）。
  const [warnings, setWarnings] = useState<SyncWarning[]>(() => readSyncStatus()?.warnings ?? []);
  const [lastSync, setLastSync] = useState<MobileSyncStatus | null>(() => readSyncStatus());
  const [syncProgress, setSyncProgress] = useState<SyncProgressSnapshot | null>(() => readSyncProgress());
  // SD-13：最近 3 轮同步诊断（bridge 在每轮同步结束写入 device_state）。
  const [syncReports, setSyncReports] = useState<S3v3DiagnosticReport[]>([]);
  /** 同步记录账本（261105 P1 第 4 项）：未读条数 = 设置页「上次同步」下方入口的角标。 */
  const [conflictUnacked, setConflictUnacked] = useState(0);

  const reloadSyncReports = useCallback(async () => {
    try { setSyncReports(await bridge.getSyncDiagnostics()); } catch { setSyncReports([]); }
  }, []);

  /** 只读未读数（账本在主库，设备本地；查询失败不打扰用户，入口不显示即可）。 */
  const reloadConflicts = useCallback(async () => {
    try { setConflictUnacked((await bridge.listSyncConflicts()).unacked); } catch { setConflictUnacked(0); }
  }, []);

  useEffect(() => {
    if (!open) return;
    void reloadSyncReports();
    void reloadConflicts();
  }, [open, reloadSyncReports, reloadConflicts]);

  useEffect(() => {
    if (!open) return;
    setSyncSettings(bridge.getSyncSettings());
  }, [open]);

  // 自动同步也会产生记录 ⇒ 每轮结束（状态写入）后刷新未读数（一次小查询，不阻塞界面）。
  useEffect(() => subscribeSyncStatus(() => {
    void reloadConflicts();
    const status = readSyncStatus();
    setLastSync(status);
    // task-67：自动同步/本轮落盘的跳过项摘要同步到 UI（重启后也从这里恢复）。
    if (status?.warnings) setWarnings(status.warnings);
  }), [reloadConflicts]);
  useEffect(() => subscribeSyncProgress(() => setSyncProgress(readSyncProgress())), []);

  const updateSyncSettings = useCallback((patch: Partial<SyncSettings>) => {
    setSyncSettings((current) => {
      const next = { ...(current ?? DEFAULT_SYNC_SETTINGS), ...patch };
      writeSyncSettings(next);
      return next;
    });
  }, []);

  return {
    syncSettings,
    updateSyncSettings,
    syncProgressText: describeSyncProgress(syncProgress),
    warnings,
    /** 完整列表算出的分组计数（列表被截断到 20 条时摘要行仍如实）。 */
    warningSummary: lastSync?.warningSummary ?? null,
    supersededNotes: lastSync?.supersededNotes ?? [],
    lastSync,
    lastSyncText: lastSync ? describeSyncStatus(lastSync) : "本机还没有同步记录",
    lastSyncBreakdown: lastSync ? describeSyncBreakdown(lastSync) : null,
    syncReports,
    reloadSyncReports,
    conflictUnacked,
    reloadConflicts,
  };
}