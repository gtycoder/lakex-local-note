/**
 * 桌面重型标签的挂载生命周期（261227）：
 * 编辑器全量 keep-alive 会导致几十个 Lake/Univer/Drawnix/InkPad 实例长期占住 DOM 与 JS 内存。
 * 这里只把「最近活跃的少量重标签」和必须常驻的标签保留挂载；其它干净的后台标签释放实例，
 * 切回时继续走 MultiTabEditor 的 lazy 边界按 tab.content 重挂载。
 * · 强制保留：当前可见（含分屏两栏）、钉住、dirty、正文缺失面板；
 * · 近期保留：最近活跃的 HEAVY_TAB_MOUNT_LIMIT 个标签（包括当前活动标签）；
 * · 其余后台干净标签不渲染，无数据丢失风险（正文仍由 App 的 openTabs.content 持有）。
 */
import { useEffect, useRef, useState } from "react";
import { NOTE_KINDS, type NoteKind } from "../../core/noteKind";

/** 最近保持挂载的重标签数量。只影响后台标签；当前/分屏/钉住/dirty 永远额外保留。 */
export const HEAVY_TAB_MOUNT_LIMIT = 5;
const HEAVY_KINDS = new Set<NoteKind>(NOTE_KINDS);

export interface HeavyTabLike {
  noteId: string;
  kind?: NoteKind;
  dirty?: boolean;
  bodyMissing?: boolean;
}

/** 本轮渲染需要保留的近期重标签 id 集合（最近活跃优先；同时间按输入顺序稳定）。 */
export function heavyTabKeepIds(
  tabs: readonly HeavyTabLike[],
  recent: ReadonlyMap<string, number>,
  limit: number = HEAVY_TAB_MOUNT_LIMIT,
): Set<string> {
  const ranked = tabs
    .filter((tab) => HEAVY_KINDS.has(tab.kind ?? "doc") && !tab.bodyMissing)
    .map((tab, index) => ({ id: tab.noteId, order: recent.get(tab.noteId) ?? -1, index }))
    .sort((a, b) => (b.order - a.order) || (a.index - b.index))
    .slice(0, Math.max(0, limit));
  return new Set(ranked.map((item) => item.id));
}

/** 是否应挂载这个标签的编辑器实例。 */
export function shouldMountHeavyTab(
  tab: HeavyTabLike,
  ctx: {
    visible: boolean;
    paneVisible: (noteId: string) => boolean;
    pinned: ReadonlySet<string>;
    keepIds: ReadonlySet<string>;
  },
): boolean {
  if (!HEAVY_KINDS.has(tab.kind ?? "doc")) return true;
  if (tab.bodyMissing) return true;
  if (ctx.visible && ctx.paneVisible(tab.noteId)) return true;
  if (tab.dirty || ctx.pinned.has(tab.noteId)) return true;
  return ctx.keepIds.has(tab.noteId);
}

/** 记录每个标签最近一次激活时间（单调递增序号）；新出现的标签自动获得较新的序号。 */
export function useHeavyTabRecency(
  tabs: readonly HeavyTabLike[],
  activeNoteId: string | null,
): ReadonlyMap<string, number> {
  const [recent, setRecent] = useState<Map<string, number>>(() => new Map());
  const orderRef = useRef(0);
  useEffect(() => {
    setRecent((prev) => {
      const missing = tabs.filter((tab) => !prev.has(tab.noteId));
      const needsActiveTouch = activeNoteId != null && prev.get(activeNoteId) !== orderRef.current;
      if (missing.length === 0 && !needsActiveTouch) return prev;
      const next = new Map(prev);
      for (const tab of missing) next.set(tab.noteId, ++orderRef.current);
      if (activeNoteId != null && needsActiveTouch) next.set(activeNoteId, ++orderRef.current);
      return next;
    });
  }, [tabs, activeNoteId]);
  return recent;
}
