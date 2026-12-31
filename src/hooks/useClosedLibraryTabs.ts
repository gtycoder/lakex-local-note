/**
 * 知识库「重新打开刚关闭的页签」状态机（K2，261231）。
 *
 * 入口：激活标签的右键菜单 / 标签切换器 / 全部关闭后的空态 / 壳层 ⌘⇧T。
 * 语义：
 * · 记录 = 页签关闭时（App 的 closeTab 包装器）乐观压栈，保存闸拦下实际没关时撤回；
 * · 恢复 = 先过 isGoneNote（回收站 / 已彻底删除跳过），已打开则聚焦现有页签，否则 openNote 正常打开；
 * · 不恢复正文快照（只记 id/标题）；会话内栈，最多 10 个；不写 localStorage / 数据库 / S3。
 */
import { useCallback, useRef, useState, type MutableRefObject } from "react";
import { isGoneNote } from "../core/syncDecisions";
import type { OpenTab } from "../desktop/desktopTypes";
import {
  dropClosedTab,
  peekClosedTab,
  popClosedTab,
  pushClosedTab,
  type ClosedTabEntry,
} from "../features/editor/closedTabs";

/** 只读关闭栈所需的文档字段（避免把整个 NoteDocument 依赖带进 hook；类型最小化便于测试）。 */
export interface ClosedTabNoteState {
  parentId: string | null;
  trashedAt?: string | null;
  isPurged?: boolean;
}

export interface UseClosedLibraryTabsOptions {
  openTabsRef: MutableRefObject<OpenTab[]>;
  readNote: (noteId: string) => Promise<ClosedTabNoteState>;
  openNote: (noteId: string) => Promise<boolean>;
  /** 文档已打开时聚焦现有页签（不重复打开/读正文）。 */
  focusOpenTab: (noteId: string) => void;
  /** 切回知识库空间（返回 false = 切换被取消，例如离开小记的未保存确认被拒）。 */
  ensureLibrary: () => Promise<boolean>;
  showNotice: (text: string) => void;
}

export function useClosedLibraryTabs({
  openTabsRef, readNote, openNote, focusOpenTab, ensureLibrary, showNotice,
}: UseClosedLibraryTabsOptions) {
  const [closedTabs, setClosedTabs] = useState<ClosedTabEntry[]>([]);
  const stackRef = useRef<ClosedTabEntry[]>([]);
  const commit = useCallback((next: ClosedTabEntry[]) => {
    stackRef.current = next;
    setClosedTabs(next);
  }, []);

  /** 页签关闭时记入栈（App 在 closeTab 前乐观调用；保存闸拦下时用 forgetClosedTab 撤回）。 */
  const rememberClosedTab = useCallback((entry: ClosedTabEntry) => {
    commit(pushClosedTab(stackRef.current, entry));
  }, [commit]);

  const forgetClosedTab = useCallback((noteId: string) => {
    if (!stackRef.current.some((item) => item.noteId === noteId)) return;
    commit(dropClosedTab(stackRef.current, noteId));
  }, [commit]);

  /** 恢复最近关闭的知识库页签；连续触发按最近 → 更早依次恢复。 */
  const reopenLastClosedTab = useCallback(async (): Promise<boolean> => {
    if (stackRef.current.length === 0) return false;
    while (stackRef.current.length > 0) {
      const entry = peekClosedTab(stackRef.current);
      if (!entry) break;
      const existing = openTabsRef.current.find((tab) => tab.noteId === entry.noteId);
      if (existing) {
        commit(popClosedTab(stackRef.current));
        const switched = await ensureLibrary();
        if (switched) focusOpenTab(entry.noteId);
        return switched;
      }
      let gone = false;
      try {
        gone = isGoneNote(await readNote(entry.noteId));
      } catch {
        // 文档已不存在（被彻底删除 / 数据被清理）：跳过，继续看更早的关闭记录。
        gone = true;
      }
      if (gone) {
        commit(popClosedTab(stackRef.current));
        continue;
      }
      commit(popClosedTab(stackRef.current));
      const switched = await ensureLibrary();
      if (!switched) {
        // 空间切换被取消（小记未保存确认被拒）⇒ 放回栈顶，用户下次还能重开。
        commit(pushClosedTab(stackRef.current, entry));
        return false;
      }
      return await openNote(entry.noteId);
    }
    showNotice("没有可重新打开的页签（已删除的文档会自动跳过）。");
    return false;
  }, [ensureLibrary, focusOpenTab, openNote, openTabsRef, readNote, showNotice, commit]);

  return { closedTabs, closedTabCount: closedTabs.length, rememberClosedTab, forgetClosedTab, reopenLastClosedTab };
}
