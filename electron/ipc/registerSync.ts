import { app, BrowserWindow, dialog, type IpcMainInvokeEvent } from "electron";
import path from "node:path";
import type { QuickNotesStore } from "../quickNotes.js";
import { buildQuickNotesUnavailableReport, type QuickNotesAvailability } from "../quickNotesAvailability.js";
import type { Store } from "../store.js";
import { restoreMissingBodyFromCloud } from "../syncEngineController.js";
import { testConnection } from "../s3Store.js";
import type { SyncProgress } from "../syncTypes.js";
import { probeRemoteAhead, runV3DeepCleanup } from "../s3v3/desktopSync.js";
import type { S3v3DeepCleanupProgress } from "../../src/core/s3v3Engine.js";
import { throwIfTaskAborted } from "../../src/core/taskControl.js";
import { startTrackedTask } from "./taskRegistry.js";
import { readSyncErrorInfo } from "../s3v3/syncErrorInfo.js";
import { AppError } from "../../src/core/storeErrors.js";
import { canTouchNetwork, cloudStateHint, cloudStateOf } from "../../src/core/cloudState.js";
import { decodeS3ConfigTransfer, s3ConfigTransferFileName, summarizeS3Settings } from "../../src/core/s3ConfigTransfer.js";
import { readS3ConfigFile, writeS3ConfigFile } from "../s3ConfigTransferFile.js";
import { IpcInputError } from "../ipcLimits.js";
import { normalizeEndpoint, validateS3Settings, type S3Settings } from "../../src/core/syncUtils.js";
import { probeCloudTarget, sameSyncTargetKey, targetKeyOf, type FirstEncounterChoice } from "../../src/core/firstEncounter.js";
import { S3v3S3Remote } from "../s3v3/s3Remote.js";
import type { IpcRegistrar } from "./registrar.js";

const MAX_S3_STRING_LENGTH = 2048;
const MAX_S3_KEY_LENGTH = 512;

/** 261217：check_sync_remote 的 in-flight 去重（StrictMode 双挂 + focus 连发只发一个 pointer GET）。 */
let remoteProbeInFlight: ReturnType<typeof probeRemoteAhead> | null = null;

/**
 * W-14：S3 Secret 掩码。get_s3_settings 不再把解密后的明文 Secret 返回渲染层
 * （渲染层所有 console 输出会经 console-message 转发落盘）。设置面板显示掩码；
 * 保存时若 secretAccessKey 仍为掩码（或留空）则保留已存储密钥，否则按新值覆盖。
 * 掩码与裁决同源 = src/core/s3SecretPolicy.ts（M-10），此处只留导出供既有调用方使用。
 */
import { resolveSecretField, S3_SECRET_MASK } from "../../src/core/s3SecretPolicy.js";
export { S3_SECRET_MASK };

interface ValidatedS3Settings {
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

function assertS3Settings(settings: unknown): asserts settings is ValidatedS3Settings {
  if (!settings || typeof settings !== "object") throw new IpcInputError("S3 配置格式无效");
  const s = settings as Record<string, unknown>;
  for (const key of ["endpoint", "region", "bucket", "prefix", "accessKeyId", "secretAccessKey"] as const) {
    const v = s[key];
    if (typeof v !== "string" || v.length > (key === "endpoint" || key === "region" ? MAX_S3_STRING_LENGTH : MAX_S3_KEY_LENGTH)) {
      throw new IpcInputError(`S3 配置字段 ${key} 无效`);
    }
  }
  if (typeof s.forcePathStyle !== "boolean") throw new IpcInputError("S3 配置 forcePathStyle 无效");
  // SEC-02：保存前走与同步/测连通**同一套**校验（强制 https、非法 URL 拒绝）。
  // 否则恶意 endpoint 能先存进设置表，等下一次 sync_now 才生效——那时看着就是"同步成功"，
  // 而全库正文/附件已经上传到攻击者的桶。
  try {
    validateS3Settings(s as unknown as S3Settings);
  } catch (error) {
    throw new IpcInputError(error instanceof Error ? error.message : "S3 配置无效");
  }
}

/** endpoint 比较口径：与上传/下载同用 normalizeEndpoint（尾斜杠、缺协议不算变更）。 */
function sameS3Endpoint(a: string, b: string): boolean {
  return normalizeEndpoint(a) === normalizeEndpoint(b);
}

function clampNum(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.floor(value)))
    : fallback;
}

interface SyncIpcDeps {
  store: Store;
  quickNotes: QuickNotesStore;
  /** 小记库可用性（Batch3-A）：降级时在「同步诊断」里插一条可读告警；缺省 = 正常。 */
  quickNotesAvailability?(): QuickNotesAvailability;
  runFullSync(onProgress?: (progress: SyncProgress) => void, choice?: FirstEncounterChoice): Promise<unknown>;
  enqueueMaintenance<T>(task: () => Promise<T>): Promise<T>;
  broadcastSyncProgress(progress: SyncProgress): void;
  /** 深度清理进度广播（窗口 + Web SSE；缺省不广播）。 */
  broadcastDeepCleanupProgress?: (progress: S3v3DeepCleanupProgress) => void;
  restartGcTimers(): void;
  restartSyncTimers(): void;
}

export function registerSyncIpc(ipc: IpcRegistrar, deps: SyncIpcDeps): void {
  const { store, quickNotes, runFullSync, enqueueMaintenance, broadcastSyncProgress, restartGcTimers, restartSyncTimers } = deps;

  /** 联网入口的**统一判据**（core/cloudState）：没配置 S3 或关闭了云同步 ⇒ 一律不出网。
   *  用户 261006：「关闭云同步 = 当作完全没配置 / 离线本地空间」——所有联网 IPC 都先过这一关。 */
  const requireCloud = (): void => {
    const state = cloudStateOf(!!store.settingsRepository.getS3Settings(), store.settingsRepository.getSyncSettings());
    if (!canTouchNetwork(state)) throw new AppError("NotConfigured", cloudStateHint(state) ?? "云同步不可用");
  };

  ipc.handle("get_s3_settings", () => {
    const settings = store.settingsRepository.getS3Settings();
    if (!settings) return null;
    return { ...settings, secretAccessKey: S3_SECRET_MASK };
  });
  // 功能一（SYNC-PROTOCOL §21）：S3 配置探测三态（限配置前缀之下、只提示不提问）。
  // 由渲染层在「保存且 endpoint/region/bucket/prefix 变更」时调用（s3SettingsChanged 判定）。
  ipc.handle("s3_probe_target", async () => {
    const s = store.settingsRepository.getS3Settings();
    if (!s) return { kind: "empty", hint: null };
    try {
      const remote = new S3v3S3Remote({
        endpoint: s.endpoint, region: s.region, bucket: s.bucket,
        accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey,
        prefix: s.prefix, forcePathStyle: s.forcePathStyle,
      });
      return await probeCloudTarget(remote);
    } catch (e) {
      return { kind: "empty", hint: null, error: String((e as Error)?.message ?? e) };
    }
  });
  const saveTargetSettings = (next: ValidatedS3Settings, previous = store.settingsRepository.getS3Settings()) => {
    store.settingsRepository.saveS3Settings(next);
    if (!sameSyncTargetKey(targetKeyOf(previous), targetKeyOf(next))) store.syncState.clearFirstEncounterChoice();
  };
  ipc.handle("save_s3_settings", (settings: unknown) => {
    const raw = (settings ?? {}) as Record<string, unknown>;
    // M-10（裁决同源 core/s3SecretPolicy）：掩码/留空 = 用户未改密钥 → 保留存储中的原值（含未配置时保持空）。
    // 必须**先裁决再校验**：validateS3Settings 拒空值，裁决放校验后「留空沿用」永远走不到
    // （移动表单同口径：过桥前已裁决）。仅对字符串草稿裁决，类型错误原样交回校验拒绝。
    const prepared: Record<string, unknown> = typeof raw.secretAccessKey === "string"
      ? { ...raw, secretAccessKey: resolveSecretField(raw.secretAccessKey, store.settingsRepository.getS3Settings()?.secretAccessKey) }
      : raw;
    assertS3Settings(prepared);
    const next = { ...(prepared as Parameters<Store["settingsRepository"]["saveS3Settings"]>[0]) };
    const previous = store.settingsRepository.getS3Settings();
    saveTargetSettings(next, previous);
    // SEC-02：同步目标被改向时只记一条 warn（不弹窗打扰用户），事后能对账"什么时候传到哪儿去了"。
    if (previous && !sameS3Endpoint(previous.endpoint, next.endpoint)) {
      store.logScopes.s3.warn(`[s3] 同步目标 endpoint 已变更: ${previous.endpoint} -> ${next.endpoint}`);
    }
  });
  /**
   * S3 配置迁移（对应思源「导入 / 导出 S3 配置」）：
   * - **文件**是主路径：对话框、加密封装、解码都在主进程，渲染层拿不到明文 Secret（延续 W-14）。
   * - **粘贴迁移码**保留为备用（手机端「导出迁移码」→ 桌面粘贴导入）。
   */
  const s3TransferWindow = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  ipc.handle("export_s3_config_file", async () => {
    const settings = store.settingsRepository.getS3Settings();
    if (!settings) throw new AppError("NotConfigured", "本机还没有保存 S3 配置，请先填写并保存");
    const result = await dialog.showSaveDialog(s3TransferWindow(), {
      title: "导出 S3 配置",
      defaultPath: path.join(app.getPath("downloads"), s3ConfigTransferFileName()),
      filters: [{ name: "Lake S3 配置", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    await writeS3ConfigFile(result.filePath, settings);
    return { ok: true, path: result.filePath };
  });
  ipc.handle("import_s3_config_file", async () => {
    const result = await dialog.showOpenDialog(s3TransferWindow(), {
      title: "导入 S3 配置",
      properties: ["openFile"],
      filters: [{ name: "Lake S3 配置", extensions: ["json", "txt"] }],
    });
    if (result.canceled || result.filePaths.length === 0) return { ok: false, canceled: true };
    const settings = await readS3ConfigFile(result.filePaths[0]);
    saveTargetSettings(settings);
    return { ok: true, summary: summarizeS3Settings(settings) };
  });
  ipc.handle("import_s3_config", async (code: unknown) => {
    if (typeof code !== "string" || code.length > 16 * 1024) throw new IpcInputError("S3 迁移码格式无效");
    const settings = await decodeS3ConfigTransfer(code);
    saveTargetSettings(settings);
    return { summary: summarizeS3Settings(settings) };
  });
  ipc.handle("test_s3_connection", () => testConnection(store));
  ipc.handle("get_s3_gc_settings", () => store.settingsRepository.getS3GcSettings());
  ipc.handle("get_trash_reminder", () => store.trashRepository.listReminder(store.settingsRepository.getS3GcSettings().trashAutoPurgeDays));
  ipc.handle("run_data_health_check", () => store.runDataHealthCheck());
  /** 资源页「缺正文」→ 从云端拉回（显式动作；失败以 reason 回报，不抛）。
   *  **必须进维护域**：读清单 + 取对象都是出网往返，落地后还要改同步账本（v3 基线 / 归位记账）
   *  —— 与整轮同步/GC 并发会互踩同一篇的账本（AGENTS §4 互斥域 I3 / 单一队列），故走 enqueueMaintenance。 */
  ipc.handle("restore_missing_body_from_cloud", (id: string) =>
    enqueueMaintenance(() => restoreMissingBodyFromCloud(store, id)));
  ipc.handle("save_s3_gc_settings", (settings: unknown) => {
    if (!settings || typeof settings !== "object") throw new IpcInputError("云端回收配置格式无效");
    const s = settings as Record<string, unknown>;
    store.settingsRepository.saveS3GcSettings({
      gcRetentionDays: clampNum(s.gcRetentionDays, 7, 0, 3650),
      gcIntervalHours: clampNum(s.gcIntervalHours, 24, 0, 720),
      trashAutoPurgeDays: Math.round(clampNum(s.trashAutoPurgeDays, 0, 0, 3650)),
    });
    restartGcTimers();
  });
  ipc.handle("get_sync_settings", () => store.settingsRepository.getSyncSettings());
  ipc.handle("save_sync_settings", async (settings: unknown) => {
    if (!settings || typeof settings !== "object") throw new IpcInputError("同步配置格式无效");
    const raw = settings as Record<string, unknown>;
    if (typeof raw.enabled !== "boolean") throw new IpcInputError("同步开关格式无效");
    if (raw.autoMode !== "interval" && raw.autoMode !== "onOpenClose" && raw.autoMode !== "manual") {
      throw new IpcInputError("同步模式格式无效");
    }
    const previous = store.settingsRepository.getSyncSettings();
    const next: Parameters<Store["settingsRepository"]["saveSyncSettings"]>[0] = {
      enabled: raw.enabled,
      autoMode: raw.autoMode,
      autoIntervalMinutes: clampNum(raw.autoIntervalMinutes, 15, 1, 1440),
    };
    let alignWarning: string | undefined;
    if (previous.enabled && !next.enabled) {
      // 关掉云同步是**本地动作**：S3 连不上也必须能关（用户恰恰在 S3 不可用时最想关掉它，261006 实测关不掉）。
      // 最后对齐降级为 best-effort：失败只回一条 warning，下次开启同步时会继续对齐。
      try { await runFullSync(); }
      catch (error) { alignWarning = String(error); store.logScopes.sync.warn(`[sync] 关闭云同步前的最后对齐失败（已关闭，下次开启同步时继续）: ${String(error)}`); }
    }
    store.settingsRepository.saveSyncSettings(next);
    restartSyncTimers();
    restartGcTimers();
    if (!previous.enabled && next.enabled) {
      void runFullSync().catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        console.warn("[sync] 重新开启后的对齐失败:", message);
        const info = readSyncErrorInfo(error);
        broadcastSyncProgress({ phase: "done", message: "同步失败", error: message, errorCode: info.code, errorClass: info.className });
      });
    }
    return { ...store.settingsRepository.getSyncSettings(), alignWarning };
  });
  ipc.handle("list_s3_gc_log", () => store.syncState.listS3GcLog());
  ipc.handle("run_s3_deep_cleanup", (dryRun: boolean, ignoreRetention = false, taskId?: string) => {
    requireCloud();
    return enqueueMaintenance(async () => {
      const tracked = startTrackedTask(typeof taskId === "string" ? taskId : undefined);
      try {
        throwIfTaskAborted(tracked.signal, "深度清理已取消");
        const settings = store.settingsRepository.getS3Settings();
        if (!settings) throw new AppError("NotConfigured", "请先保存 S3 配置");
        // v3 统一深度清理（文档 + 小记）。261113（C5 实测）：渲染层的「立即清理」一律传
        // ignoreRetention=true，但旧实现把这个形参丢了 ⇒ 手动清理仍受 gcRetentionDays（默认 7 天）
        // 窗口限制，看着像「清理没生效」。这里把它翻译成 retentionDays=0（只靠 v3 自身的
        // pending/声明引用门禁兜底），预览与真删同参，避免「预览 N 个、真删 0 个」。
        let lastBroadcastAt = 0;
        let lastBroadcastPhase = "";
        const result = await runV3DeepCleanup(store, {
          dryRun: !!dryRun,
          ...(ignoreRetention ? { retentionDays: 0 } : {}),
          signal: tracked.signal,
          onProgress: (progress) => {
            // 声明核对可能上千条：同阶段 120ms 节流（阶段切换/done 必广播）。
            const now = Date.now();
            if (progress.phase !== "done" && progress.phase === lastBroadcastPhase && now - lastBroadcastAt < 120) return;
            lastBroadcastAt = now;
            lastBroadcastPhase = progress.phase;
            deps.broadcastDeepCleanupProgress?.(progress);
          },
        });
        return { dryRun: !!dryRun, deleted: result.deleted, kept: result.kept };
      } finally {
        tracked.finish();
      }
    });
  });
  ipc.handleEvent("sync_now", (event: IpcMainInvokeEvent, choice?: FirstEncounterChoice | null) => {
    requireCloud();   // 没配置 / 关闭云同步 ⇒ 一个请求都不发（渲染层也拦，这里是兜底）
    const send = (progress: SyncProgress) => {
      try { event.sender.send("sync-progress", progress); } catch { /* 窗口已关闭 */ }
    };
    return runFullSync(send, choice ?? undefined);
  });
  // SD-13：同一个通道带出最近 3 轮 v3 同步诊断（不再新增 IPC 通道；渲染层按可选字段消费）。
  ipc.handle("get_sync_status", () => {
    const reports = store.syncState.listV3SyncReports();
    // Batch3-A：小记库降级时在最前面插一条「不可用 + 恢复出口」的合并告警。复用既有
    // S3v3DiagnosticReport 通道 ⇒ 设置→同步诊断可见且可一键复制，渲染层零改动。
    const availability = deps.quickNotesAvailability?.() ?? { mode: "ok" as const };
    const v3Reports = availability.mode === "degraded"
      ? [buildQuickNotesUnavailableReport(availability), ...reports]
      : reports;
    return { ...store.syncState.getSyncStatus(), v3Reports };
  });
  // 261217：轻量探测远端是否比本地基线新（只读 pointer）——顶栏云图标「有云端变更」提示。
  ipc.handle("check_sync_remote", () => {
    if (remoteProbeInFlight) return remoteProbeInFlight;
    remoteProbeInFlight = probeRemoteAhead(store).finally(() => { remoteProbeInFlight = null; });
    return remoteProbeInFlight;
  });
  ipc.handle("get_sync_pending_summary", () => {
    const lake = store.syncState.getSyncPendingSummary();
    const quick = quickNotes.getPendingSyncSummary();
    const summary = { documents: lake.documents, folders: lake.folders, resources: 0, quickNotes: quick.items, tags: quick.tags ?? 0, generatedAt: new Date().toISOString() };
    return { ...summary, total: summary.documents + summary.folders + summary.quickNotes + summary.tags };
  });
}
