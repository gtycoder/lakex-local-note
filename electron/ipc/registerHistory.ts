import type { Store } from "../store.js";
import { IpcInputError, assertOptionalContentBytes, clampHistorySettings } from "../ipcLimits.js";
import type { IpcRegistrar } from "./registrar.js";

export function registerHistoryIpc(ipc: IpcRegistrar, store: Store, restartHistoryTimers: () => void): void {
  ipc.handle("create_history_snapshot", (noteId: string, content?: unknown, force?: boolean) =>
    store.historyLifecycle.createHistorySnapshot(noteId, assertOptionalContentBytes(content) ?? undefined, force));
  ipc.handle("list_note_history", (noteId: string) => store.historyRepository.listForNote(noteId));
  ipc.handle("restore_history", (historyId: number) => store.historyLifecycle.restoreHistory(historyId));
  ipc.handle("delete_history", (historyId: number) => store.historyLifecycle.deleteHistory(historyId));
  ipc.handle("cleanup_history", () => store.historyLifecycle.cleanupHistory());
  ipc.handle("get_history_settings", () => store.settingsRepository.getHistorySettings());
  ipc.handle("save_history_settings", (settings: unknown) => {
    const clamped = clampHistorySettings(settings);
    if (!clamped) throw new IpcInputError("历史保留配置格式无效");
    store.settingsRepository.saveHistorySettings(clamped);
    restartHistoryTimers();
  });
  ipc.handle("get_history_stats", () => store.historyRepository.stats());
  ipc.handle("list_note_orphans", (noteId: string) => store.orphanLifecycle.listNoteOrphans(noteId));
  ipc.handle("preview_history_snapshot", (historyId: number) => store.historyRepository.preview(historyId));
  ipc.handle("preview_note_orphan", (noteId: string, filename: string) => store.orphanLifecycle.previewNoteOrphan(noteId, filename));
  ipc.handle("clean_note_orphans", (noteId: string, filenames?: string[]) => store.orphanLifecycle.cleanNoteOrphans(noteId, filenames));
  // F3：上次历史清理结果（store 已持久化 last_history_cleanup，无则 null）
  ipc.handle("get_last_history_cleanup", () => store.syncState.getLastHistoryCleanup());
}
