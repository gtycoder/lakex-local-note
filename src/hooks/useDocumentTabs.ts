import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { PersistOutcome } from "./useSavePipeline";
import { flushDirtyBeforeLifecycle } from "../core/lifecycleFlush";
import { flushPendingLockedTextCommits } from "../features/editor/lockedTextFlush";

export interface DocumentTabLike {
  noteId: string;
  /** 标签归属空间（261109）。缺省 = 文档空间；关闭活动标签时按它选相邻标签。 */
  space?: "library" | "diary";
  title: string;
  content: string;
  dirty: boolean;
  lastAccessedAt: number;
}
export type SaveStateLike = "idle" | "dirty" | "saving" | "saved" | "error";

interface UseDocumentTabsInput<T extends DocumentTabLike> {
  tabsRef: MutableRefObject<T[]>;
  activeNoteId: string | null;
  setTabs: Dispatch<SetStateAction<T[]>>;
  setActiveNoteId: Dispatch<SetStateAction<string | null>>;
  /** 写某文档的保存状态（按文档，不再是全局单值）。 */
  setSaveState: (noteId: string, state: SaveStateLike) => void;
  saveTimers: MutableRefObject<Map<string, number>>;
  persistTab: (noteId: string, title?: string, content?: string) => Promise<PersistOutcome>;
  clearScrollMemory: (noteId: string) => void;
}

/** Document tab mutation boundary: switching, closing and drag reordering only. */
export function useDocumentTabs<T extends DocumentTabLike>({
  tabsRef,
  activeNoteId,
  setTabs,
  setActiveNoteId,
  setSaveState,
  saveTimers,
  persistTab,
  clearScrollMemory,
}: UseDocumentTabsInput<T>) {
  const handleTabChange = useCallback((noteId: string) => {
    setActiveNoteId(noteId);
    setTabs((tabs) => tabs.map((tab) => tab.noteId === noteId ? { ...tab, lastAccessedAt: Date.now() } : tab));
    const tab = tabsRef.current.find((item) => item.noteId === noteId);
    setSaveState(noteId, tab?.dirty ? "dirty" : "idle");
  }, [setActiveNoteId, setTabs, setSaveState, tabsRef]);

  const reorderTabs = useCallback((noteIds: string[]) => {
    setTabs((current) => {
      const byId = new Map(current.map((tab) => [tab.noteId, tab]));
      const next = noteIds.map((id) => byId.get(id)).filter((tab): tab is T => Boolean(tab));
      for (const tab of current) if (!noteIds.includes(tab.noteId)) next.push(tab);
      return next;
    });
  }, [setTabs]);

  const closeTab = useCallback(async (noteId: string) => {
    const tab = tabsRef.current.find((item) => item.noteId === noteId);
    if (!tab) return false;
    const pendingTimer = saveTimers.current.get(noteId);
    if (pendingTimer !== undefined) {
      window.clearTimeout(pendingTimer);
      saveTimers.current.delete(noteId);
    }
    {
      // 加密文本卡：明文可能还在防抖窗口里（此时 tab 还不脏）⇒ 先把密文补写回 cardValue，
      // 再走 F01 闸门；补写过就等于"有过未落盘内容"，必须 persist 一次。
      const flushedCard = await flushPendingLockedTextCommits();
      const { proceed } = await flushDirtyBeforeLifecycle(
        flushedCard ? { ...tab, dirty: true } : tab,
        () => persistTab(noteId),
      );
      if (!proceed) return false;
    }
    clearScrollMemory(noteId);
    const currentTabs = tabsRef.current;
    const closedIndex = currentTabs.findIndex((item) => item.noteId === noteId);
    if (closedIndex === -1) return false;
    let nextActiveId: string | null = null;
    if (activeNoteId === noteId) {
      // 261221：只在本空间内选相邻标签。原逻辑从全部 openTabs 取邻居 ⇒ 可能选中另一空间（日记）的 tab，
      // 当前空间的 libraryTabs 会把它过滤掉 ⇒ 全部 tab-panels 隐藏 = 整片空白，直到再切空间才恢复。
      const activeSpace = currentTabs[closedIndex].space ?? "library";
      const sameSpace = currentTabs.filter((item) => (item.space ?? "library") === activeSpace);
      const spaceIndex = sameSpace.findIndex((item) => item.noteId === noteId);
      const without = sameSpace.filter((item) => item.noteId !== noteId);
      nextActiveId = without[Math.min(spaceIndex, without.length - 1)]?.noteId ?? null;
    }
    setTabs((tabs) => tabs.filter((item) => item.noteId !== noteId));
    if (activeNoteId === noteId) setActiveNoteId(nextActiveId);
    return true;
  }, [activeNoteId, clearScrollMemory, persistTab, saveTimers, setActiveNoteId, setTabs, tabsRef]);

  return { handleTabChange, reorderTabs, closeTab };
}
