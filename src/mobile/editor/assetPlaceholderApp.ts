/**
 * 首拉/续拉期间的「未拉取图片」占位接线（261215 从 261027 按需下载版本恢复）：
 *  - 安装全局 error/click 监听（error 标占位，点击按条补拉）；
 *  - 同步进度结束后统一重试占位图（附件已经落盘就换回真图）；
 *  - 本模块从 MobileSyncHost 动态加载，不把占位/补拉逻辑塞进入口 chunk。
 */
import { ensureAssetsNative } from "../bridge/sync";
import { runMaintenance } from "../bridge/context";
import { showToast } from "../ui/toastBus";
import { readSyncProgress, subscribeSyncProgress } from "../sync/syncProgressStore";
import {
  installMissingAssetPlaceholders,
  restoreAllMissingAssets,
  restoreMissingAssets,
  type MissingAssetPlaceholderDeps,
} from "./missingAssetPlaceholder";

/** App 级安装；返回卸载函数。 */
export function installAssetPlaceholderApp(): () => void {
  let wasSyncing = readSyncProgress() !== null;
  const unsubscribe = subscribeSyncProgress(() => {
    const syncing = readSyncProgress() !== null;
    if (wasSyncing && !syncing) restoreAllMissingAssets(document);
    wasSyncing = syncing;
  });
  const download: MissingAssetPlaceholderDeps["download"] = async (refs) => {
    const noteIds = [...new Set(refs.filter((r) => r.space === "note").map((r) => r.noteId))];
    const quickIds = [...new Set(refs.filter((r) => r.space === "quick-notes").map((r) => r.noteId))];
    let downloaded = 0;
    let failed = 0;
    try {
      if (noteIds.length > 0 || quickIds.length > 0) {
        const result = await runMaintenance("ensureTrashNoteAssets", async () => {
          const noteGot = noteIds.length > 0 ? await ensureAssetsNative(noteIds) : { downloaded: 0, failed: 0 };
          const quickGot = quickIds.length > 0 ? await ensureAssetsNative(quickIds, { space: "quickNotes" }) : { downloaded: 0, failed: 0 };
          return { downloaded: noteGot.downloaded + quickGot.downloaded, failed: noteGot.failed + quickGot.failed };
        });
        downloaded = result.downloaded;
        failed = result.failed;
      }
    } catch (error) {
      console.warn("[asset] 占位图补拉失败", error);
    }
    if (downloaded > 0) {
      for (const id of noteIds) restoreMissingAssets(document, id);
      for (const id of quickIds) restoreMissingAssets(document, "quick-notes/" + id);
    }
    return { downloaded, failed };
  };
  const uninstall = installMissingAssetPlaceholders(document, {
    download,
    showToast: (message, type) => showToast(message, { type: type ?? "info" }),
  });
  return () => { uninstall(); unsubscribe(); };
}
