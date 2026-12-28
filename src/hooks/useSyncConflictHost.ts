import { useMemo, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { SyncConflictRow } from "../lib/types";
import type { QuickNotesWorkspaceHandle } from "../features/quickNotes/QuickNotesWorkspace";

/**
 * 「同步记录」宿主回调单一来源：顶栏云浮窗（SyncStatusPopover）与设置 → 同步诊断（DesktopOverlays
 * → SettingsPanel → SyncSection）共用这一份恢复后刷新 / 恢复前保存 / 打开笔记 / 查看历史的路由。
 * 从 App.tsx 抽出（此前同一组回调在顶栏与设置宿主各写一遍）；只做按空间分派，不改任何动作语义。
 */
export interface SyncConflictHost {
  onConflictRestored: (row: SyncConflictRow, result: { noteId: string; restoredFromHistory: boolean }) => void;
  onConflictBeforeRestore: (row: SyncConflictRow) => boolean | Promise<boolean>;
  onConflictOpenNote: (row: SyncConflictRow) => void;
  onConflictViewHistory: (row: SyncConflictRow) => void;
}

export function useSyncConflictHost(options: {
  openNote: (noteId: string) => void | Promise<unknown>;
  quickNotesRef: RefObject<QuickNotesWorkspaceHandle>;
  handleHistoryRestored: (noteId: string) => void;
  /** 261228：Lake 文档恢复前先把未保存编辑落盘；false = 保存失败，必须中止恢复。 */
  prepareForHistoryRestore?: (noteId: string) => boolean | Promise<boolean>;
  openQuickNoteHistory: (noteId: string) => void | Promise<unknown>;
  setHistoryNoteId: Dispatch<SetStateAction<string | null>>;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>;
}): SyncConflictHost {
  const { openNote, quickNotesRef, handleHistoryRestored, prepareForHistoryRestore, openQuickNoteHistory, setHistoryNoteId, setHistoryOpen } = options;
  return useMemo(() => ({
    onConflictRestored(row, result) {
      if (row.space === "quickNotes") void quickNotesRef.current?.refreshAfterSyncConflictRestore(result.noteId);
      else handleHistoryRestored(result.noteId);
    },
    onConflictBeforeRestore(row) {
      return row.space === "quickNotes"
        ? (quickNotesRef.current?.prepareForHistoryRestore(row.noteId) ?? true)
        : (prepareForHistoryRestore?.(row.noteId) ?? true);
    },
    onConflictOpenNote(row) {
      void openNote(row.noteId);
    },
    onConflictViewHistory(row) {
      if (row.space === "quickNotes") { void openQuickNoteHistory(row.noteId); return; }
      setHistoryNoteId(row.noteId);
      setHistoryOpen(true);
    },
  }), [openNote, quickNotesRef, handleHistoryRestored, prepareForHistoryRestore, openQuickNoteHistory, setHistoryNoteId, setHistoryOpen]);
}
