import type { Store } from "../store.js";
import type { QuickNotesStore } from "../quickNotes.js";
import { IpcInputError, assertOptionalContentBytes, clampHistorySettings } from "../ipcLimits.js";
import type { IpcRegistrar } from "./registrar.js";

export function registerHistoryIpc(ipc: IpcRegistrar, store: Store, restartHistoryTimers: () => void, quickNotes?: Pick<QuickNotesStore, "cleanupQuickNoteHistory" | "quickHistoryStats">): void {
  ipc.handle("create_history_snapshot", (noteId: string, content?: unknown, force?: boolean) =>
    store.historyLifecycle.createHistorySnapshot(noteId, assertOptionalContentBytes(content) ?? undefined, force));
  ipc.handle("list_note_history", (noteId: string) => store.historyRepository.listForNote(noteId));
  ipc.handle("restore_history", (historyId: number) => store.historyLifecycle.restoreHistory(historyId));
  ipc.handle("delete_history", (historyId: number) => store.historyLifecycle.deleteHistory(historyId));
  ipc.handle("cleanup_history", () => {
    const doc = store.historyLifecycle.cleanupHistory();
    // 261224：小记历史快照与文档历史共享同一套保留设置（清理入口一并清，不让快照只增不减）。
    let quick = { deletedSnapshots: 0, freedBytes: 0 };
    try { quick = quickNotes?.cleanupQuickNoteHistory(store.settingsRepository.getHistorySettings()) ?? quick; } catch { /* 不阻断文档历史清理 */ }
    const total = { deletedSnapshots: doc.deletedSnapshots + quick.deletedSnapshots, freedBytes: doc.freedBytes + quick.freedBytes };
    // 261228：手动清理也记入「上次清理」（原先只有启动/定时清理记录，设置页点立即清理后时间不变）。
    store.syncState.recordHistoryCleanup(total);
    return total;
  });
  ipc.handle("get_history_settings", () => store.settingsRepository.getHistorySettings());
  ipc.handle("save_history_settings", (settings: unknown) => {
    const clamped = clampHistorySettings(settings);
    if (!clamped) throw new IpcInputError("历史保留配置格式无效");
    store.settingsRepository.saveHistorySettings(clamped);
    restartHistoryTimers();
  });
  ipc.handle("get_history_stats", () => {
    const docs = store.historyRepository.stats();
    let quick = { snapshotCount: 0, totalBytes: 0 };
    try { quick = quickNotes?.quickHistoryStats() ?? quick; } catch { /* 小记库不可用：退化为文档历史统计 */ }
    return { snapshotCount: docs.snapshotCount + quick.snapshotCount, totalBytes: docs.totalBytes + quick.totalBytes };
  });
  ipc.handle("list_note_orphans", (noteId: string) => store.orphanLifecycle.listNoteOrphans(noteId));
  ipc.handle("preview_history_snapshot", (historyId: number) => store.historyRepository.preview(historyId));
  ipc.handle("preview_note_orphan", (noteId: string, filename: string) => store.orphanLifecycle.previewNoteOrphan(noteId, filename));
  ipc.handle("clean_note_orphans", (noteId: string, filenames?: string[]) => store.orphanLifecycle.cleanNoteOrphans(noteId, filenames));
  // F3：上次历史清理结果（store 已持久化 last_history_cleanup，无则 null）
  ipc.handle("get_last_history_cleanup", () => store.syncState.getLastHistoryCleanup());
}
