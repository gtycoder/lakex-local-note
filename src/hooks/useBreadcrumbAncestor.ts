/**
 * K3（261231）：点面包屑祖先文档的保存闸导航。
 * 语义：先在当前活动文档上走既有保存/冲突闸（flushDirtyBeforeLifecycle + persistTab）；
 * 保存失败 / 冲突未决 ⇒ 中止并留在当前文档；否则切回知识库，已打开则聚焦现有页签，没打开则 openNote。
 * 不在这里直接替换当前页签：沿用多标签「打开/聚焦」既有语义，保存闸只决定是否允许离开。
 */
import { useCallback, type MutableRefObject } from "react";
import { flushDirtyBeforeLifecycle } from "../core/lifecycleFlush";
import type { OpenTab } from "../desktop/desktopTypes";
import type { PersistOutcome } from "./useSavePipeline";

export interface UseBreadcrumbAncestorOptions {
  activeNoteId: string | null;
  openTabsRef: MutableRefObject<OpenTab[]>;
  persistTab: (noteId: string) => Promise<PersistOutcome>;
  /** 切回知识库空间（返回 false = 切换被取消）。 */
  switchToLibrary: () => Promise<boolean>;
  focusOpenTab: (noteId: string) => void;
  openNote: (noteId: string) => Promise<boolean>;
  showNotice: (text: string) => void;
}

export function useBreadcrumbAncestor({
  activeNoteId, openTabsRef, persistTab, switchToLibrary, focusOpenTab, openNote, showNotice,
}: UseBreadcrumbAncestorOptions) {
  return useCallback(async (noteId: string): Promise<boolean> => {
    if (!noteId || noteId === activeNoteId) return false;
    const currentTab = activeNoteId ? openTabsRef.current.find((tab) => tab.noteId === activeNoteId) : undefined;
    const { proceed } = await flushDirtyBeforeLifecycle(currentTab, () => persistTab(activeNoteId!));
    if (!proceed) {
      showNotice("保存未完成，已留在当前文档。");
      return false;
    }
    const switched = await switchToLibrary();
    if (!switched) return false;
    if (openTabsRef.current.some((tab) => tab.noteId === noteId)) {
      focusOpenTab(noteId);
      return true;
    }
    return await openNote(noteId);
  }, [activeNoteId, focusOpenTab, openNote, openTabsRef, persistTab, showNotice, switchToLibrary]);
}
