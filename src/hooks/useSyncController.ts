import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { native } from "../lib/native";
import { getNativeErrorCode, getNativeErrorMessage, getNativeSyncErrorInfo } from "../lib/nativeErrors";
import type { SettingsCategory } from "../components/app/SettingsPanel";
import type { SyncToastData } from "../components/app/SyncToast";
import type { ConflictSnapshotNotice, SyncStatus } from "../lib/types";
import type { NoticeState } from "../desktop/desktopTypes";
import { canTouchNetwork, cloudStateHint, cloudStateOf } from "../core/cloudState.js";
import { parseEncounterFacts, type FirstEncounterChoice } from "../core/firstEncounter.js";
import { askFirstEncounter } from "../lib/firstEncounterAsk";
import {
  SYNC_EPOCH_MISMATCH_ACTION_LABEL, SYNC_EPOCH_MISMATCH_MESSAGE, SYNC_EPOCH_MISMATCH_TITLE,
  SYNC_RETRYABLE_TITLE, SYNC_RETRY_DELAY_MS, SYNC_RETRY_SUCCEEDED_MESSAGE,
  retryableRetryMessage, retryableStatusMessage,
} from "../lib/syncFailureText";

interface SyncControllerInput {
  setSync: Dispatch<SetStateAction<SyncStatus>>;
  setCloudConfigured: Dispatch<SetStateAction<boolean>>;
  setCloudEnabled: Dispatch<SetStateAction<boolean>>;
  setSyncToast: Dispatch<SetStateAction<SyncToastData | null>>;
  setConflictSnapshotNotice: Dispatch<SetStateAction<ConflictSnapshotNotice[]>>;
  setSettingsCategory: Dispatch<SetStateAction<SettingsCategory>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  showSyncToast: (data: SyncToastData) => void;
  /** 手动同步完成且存在被覆盖留档时，发即时状态栏提示（与自动同步路径同一函数）。 */
  showNoticeWithAction: (text: string, action: NoticeState["action"]) => void;
  setHistoryNoteId: Dispatch<SetStateAction<string | null>>;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>;
  /** 261224：手动同步提示里的「查看历史」也要按空间路由（小记冲突 → 小记历史面板）。 */
  openQuickNoteHistory?: (noteId: string) => void;
}

/** Owns the user-triggered sync feedback loop; App keeps only its state ownership. */
export function useSyncController({
  setSync,
  setCloudConfigured,
  setCloudEnabled,
  setSyncToast,
  setConflictSnapshotNotice,
  setSettingsCategory,
  setSettingsOpen,
  showSyncToast,
  showNoticeWithAction,
  setHistoryNoteId,
  setHistoryOpen,
  openQuickNoteHistory,
}: SyncControllerInput): (choice?: FirstEncounterChoice) => Promise<void> {
  // P2-6：12s 冲突提醒定时器句柄——重复触发清旧、卸载清尾
  const conflictTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (conflictTimerRef.current !== null) window.clearTimeout(conflictTimerRef.current);
  }, []);
  return useCallback(async (choice?: FirstEncounterChoice) => {
    const openSettings = () => { setSettingsCategory("sync"); setSettingsOpen(true); };
    // 261215 用户：悬停浮层只保留上次结果；点击开始同步后要有本轮实时进度窗（SyncToast 常驻 busy），
    // 成功后收掉不额外打扰；失败与未配置仍需用户介入时才弹对应 toast。
    // 261107：不再临时订阅 sync-progress。进度/分类/完成刷新由常驻的 useSyncProgress 单一 owner 处理，
    // 手动同步这里只 await 结果；否则同一事件会被两套逻辑同时处理（重复刷新/双提示/错误路径分叉）。
    try {
      const settings = await native.getS3Settings();
      setCloudConfigured(Boolean(settings));
      // 单一判据（core/cloudState）：没配置 / 关了云同步 ⇒ **一个请求都不发**
      //（用户 261006：关闭云同步 = 当作纯离线本地空间；手动点同步也一样）。
      const cfg = await native.getSyncSettings();
      setCloudEnabled(cfg.enabled);
      const state = cloudStateOf(Boolean(settings), cfg);
      if (state === "offline") {
        setSync((current) => ({ ...current, phase: "idle", message: "云同步已关闭", progress: null }));
        showSyncToast({ kind: "unavailable", title: "云同步已关闭", message: cloudStateHint("offline") ?? "当前按纯本地空间工作，不会联网。", onConfigure: openSettings });
        return;
      }
      if (!canTouchNetwork(state)) {
        setSync((current) => ({ ...current, phase: "idle", message: "尚未配置云同步", progress: null }));
        showSyncToast({ kind: "unavailable", title: "尚未配置云同步", message: "请先配置 S3，完成后即可开始同步。", onConfigure: openSettings });
        return;
      }
      // 261215：手动点击后弹出本轮进度窗；进度数据由 useSyncProgress 写入 SyncStatus.progress，
      // DesktopOverlays 在渲染 SyncToast 时注入，避免再订阅一套 sync-progress。
      showSyncToast({ kind: "busy", title: "正在同步", message: "正在同步本地与云端…", progress: null });
      // 261028 P1：可重试失败（典型 = 另一台设备持有发布锁）自动再跑一次；
      // autoRetried 是**本次调用内**的局部标志（只有一次重试，不会递归/无限重试）。
      let autoRetried = false;
      for (;;) {
        try {
          // 自动重试只使用主进程已经受理的同目标续传选择。
          const result = await native.syncNow(autoRetried ? undefined : choice);
          const quickFailed = Boolean(result.quickNotes?.error);
          const resultMessage = quickFailed
            ? "同步完成：Lake 已完成；小记同步失败"
            : `同步完成：Lake 上传 ${result.uploaded}，下载 ${result.downloaded}${result.quickNotes ? `；小记 上传 ${result.quickNotes.uploaded}，下载 ${result.quickNotes.downloaded}` : ""}`;
          setSync((current) => ({ ...current, phase: quickFailed ? "error" : "success", message: result.autoMerged ? resultMessage + `，已自动合并 ${result.autoMerged} 条` : resultMessage, lastSyncedAt: result.completedAt, pendingChanges: 0, progress: null, remoteAhead: false }));
          // 手动同步先收掉本轮 busy 进度窗；重试成功由下方短结果 toast 替换（普通成功不额外弹结果）。
          setSyncToast((current) => (current?.kind === "busy" ? null : current));
          // 重试成功：把「正在重试」的常驻 busy toast 换成短提示（普通成功仍不打扰）。
          // 小记同步失败时状态已置 error，不再报「已成功」，避免自相矛盾。
          if (autoRetried) {
            showSyncToast(quickFailed
              ? { kind: "unavailable", title: "同步完成，小记同步失败", message: resultMessage }
              : { kind: "ok", title: "同步完成", message: SYNC_RETRY_SUCCEEDED_MESSAGE });
          }
          if (result.supersededNotes.length > 0) {
            setConflictSnapshotNotice(result.supersededNotes.map((item) => ({ noteId: item.id, title: item.title, ...(item.space ? { space: item.space } : {}) })));
            // 手动同步与自动同步（useSyncProgress）对齐：完成即提示，可点“查看历史”直达该快照。
            const lakeConflicts = result.supersededNotes.filter((item) => item.space !== "quickNotes");
            const quickConflicts = result.supersededNotes.filter((item) => item.space === "quickNotes");
            const firstLake = lakeConflicts[0];
            const firstQuick = quickConflicts[0];
            showNoticeWithAction(`远端修改已覆盖本地 ${result.supersededNotes.length} 篇（已存历史）`, {
              label: "查看历史",
              onClick: firstLake
                ? () => { setHistoryNoteId(firstLake.id); setHistoryOpen(true); }
                : firstQuick && openQuickNoteHistory
                  ? () => { openQuickNoteHistory(firstQuick.id); }
                  : () => { setHistoryNoteId(result.supersededNotes[0]!.id); setHistoryOpen(true); },
            });
            if (conflictTimerRef.current !== null) window.clearTimeout(conflictTimerRef.current);
            conflictTimerRef.current = window.setTimeout(() => {
              conflictTimerRef.current = null;
              setConflictSnapshotNotice([]);
            }, 12000);
          }
          return;
        } catch (error) {
          // 任一步失败先收掉本轮 busy 进度窗；后续需要提示的分支会立刻替换成对应 toast。
          setSyncToast((current) => (current?.kind === "busy" ? null : current));
          // V5 Phase 3：CANCELLED（用户取消同步）不弹 toast，仅归位 idle 状态
          if (getNativeErrorCode(error) === "CANCELLED") {
            setSync((current) => ({ ...current, phase: "idle", message: "同步已取消", progress: null }));
            return;
          }
          if (getNativeErrorCode(error) === "NOT_CONFIGURED") {
            setSync((current) => ({ ...current, phase: "idle", message: "尚未配置云同步", progress: null }));
            showSyncToast({ kind: "unavailable", title: "尚未配置云同步", message: "请先配置 S3，完成后即可开始同步。", onConfigure: openSettings });
            return;
          }
          const detail = getNativeErrorMessage(error).trim();
          const syncError = getNativeSyncErrorInfo(error);
          // 可重试（锁被另一台设备占用等）：不当硬失败；等 2.5s 再跑一次（仅一次）。
          if (syncError?.className === "retryable" && !autoRetried) {
            autoRetried = true;
            setSync((current) => ({ ...current, phase: "syncing", message: retryableStatusMessage(syncError.code), progress: null }));
            // busy 常驻（不自动消失）：重试结束会被下面的 ok/error 覆盖，避免 2.5s 空档像「卡住」。
            showSyncToast({ kind: "busy", title: SYNC_RETRYABLE_TITLE, message: retryableRetryMessage(syncError.code, detail) });
            await new Promise<void>((resolve) => { window.setTimeout(resolve, SYNC_RETRY_DELAY_MS); });
            continue;
          }
          // 「云端首次相遇」（SYNC-PROTOCOL §21）：无共同历史 + 双非空 ⇒ 弹窗询问合并方式。
          // 只有手动同步路径走本 hook ⇒ 「手动弹窗、后台只挂状态」红线由结构保证（自动同步走 useSyncProgress）。
          if (syncError?.code === "first-encounter-decision-required") {
            const encounterFacts = parseEncounterFacts(detail);
            setSync((current) => ({ ...current, phase: "idle", message: "首次同步：请选择合并方式", progress: null }));
            if (encounterFacts) askFirstEncounter(encounterFacts);
            return;
          }
          // epoch 不一致：本机与云端不是同一套数据，必须人工处理 ⇒ 直接给「从云端恢复」的指路入口。
          if (syncError?.className === "action-required" && syncError.code === "epoch-mismatch") {
            setSync((current) => ({ ...current, phase: "error", message: SYNC_EPOCH_MISMATCH_MESSAGE, progress: null }));
            showSyncToast({ kind: "error", title: SYNC_EPOCH_MISMATCH_TITLE, message: SYNC_EPOCH_MISMATCH_MESSAGE, action: { label: SYNC_EPOCH_MISMATCH_ACTION_LABEL, onClick: openSettings } });
            return;
          }
          // 真实原因必须可见（审计 260918 F2/D1）：留档失败、清单不可读等同样走这条路径，
          // 统一成"检查网络或 S3 配置"会把用户引向错误方向（自动同步路径本就广播真实 error 文案）。
          const errorMessage = detail ? `同步失败：${detail}` : "同步失败，请检查网络或 S3 配置";
          setSync((current) => ({ ...current, phase: "error", message: errorMessage, progress: null }));
          showSyncToast({ kind: "error", title: "同步失败", message: errorMessage });
          return;
        }
      }
    } finally {
      // 进度订阅归 useSyncProgress（常驻）；这里无事可退订。
    }
  }, [setSync, setCloudConfigured, setSyncToast, setConflictSnapshotNotice, setSettingsCategory, setSettingsOpen, showSyncToast, showNoticeWithAction, setHistoryNoteId, setHistoryOpen, openQuickNoteHistory]);
}
