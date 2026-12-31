/**
 * 小记列表窗口化（索引 / 时间线）。只窗口化展示，完整投影仍由工作区负责筛选、排序与选择。
 * 编辑和菜单锚点不会被滚动卸载。
 *
 * 261231 Q8：可选 `groupOf` 在条目前插入日期分组头（今天 / 昨天 / 本周 / 更早 / 置顶）并显示条数。
 * - ≤24 条（非窗口化）：组头是流内子项，`position: sticky` 吸顶（.quick-notes-timeline 改为 flex 列）；
 * - >24 条（窗口化）：组头也作为虚拟行（可被测量），另有零高 sticky 覆盖层显示当前组（避免滚动时
 *   绝对定位行无法 sticky）；scrollToIndex / reveal / keepIds / 键盘导航都按「行号」映射，不破坏原语义。
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type MutableRefObject } from "react";
import { defaultRangeExtractor, useVirtualizer, type VirtualItem } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight } from "lucide-react";
import { escapeId } from "../../lib/cssEscape";

export interface QuickNotesGroupDescriptor {
  key: string;
  label: string;
}

/** Q4b：置顶分组（可折叠）。折叠时 items 不含置顶项，但组头仍作为首行显示并可展开。 */
export interface QuickNotesLeadingGroup {
  key: string;
  label: string;
  /** 当前条件 + 搜索命中的置顶条数（组头显示）。 */
  count: number;
  collapsed: boolean;
  onToggle(): void;
}

type QuickNotesListRow<T> =
  | { key: string; kind: "item"; item: T; itemIndex: number; groupKey: string | null }
  | { key: string; kind: "group"; groupKey: string; label: string; count: number; collapsible?: boolean; collapsed?: boolean };

const GROUP_HEAD_ESTIMATE = 28;

export function QuickNotesVirtualList<T extends { id: string }>({ items, mode, className, listRef, visible, keepIds, revealId, onRevealed, renderItem, empty, groupOf, leadingGroup }: {
  items: readonly T[]; mode: "index" | "timeline"; className: string; listRef?: MutableRefObject<HTMLDivElement | null>;
  visible: boolean; keepIds: readonly (string | null | undefined)[]; revealId: string | null; onRevealed(): void;
  renderItem(item: T): ReactNode; empty?: ReactNode;
  /** 可选分组：同一 key 的连续条目归为一组；未传 = 不分组（列表视图保持原样）。 */
  groupOf?: (item: T, index: number) => QuickNotesGroupDescriptor;
  /** Q4b：可折叠置顶组头（仅卡片/时间线视图传；列表视图不折叠）。 */
  leadingGroup?: QuickNotesLeadingGroup | null;
}) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [gap, setGap] = useState(0);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [pendingFocus, setPendingFocus] = useState<{ id: string; last: boolean; primary: boolean } | null>(null);
  const lastVisible = useRef<{ rows: VirtualItem[]; size: number }>({ rows: [], size: 0 });
  const rootRef = useRef<HTMLDivElement | null>(null);
  const setRoot = useCallback((node: HTMLDivElement | null) => {
    rootRef.current = node;
    if (listRef) listRef.current = node;
    setScroller(node);
    if (node) setGap(parseFloat(getComputedStyle(node).gap) || 0);
  }, [listRef]);

  /** 分组行 + 条目的扁平行表（未分组时行号 = 条目下标，行为与旧实现一致）。 */
  const listed = useMemo(() => {
    const rows: QuickNotesListRow<T>[] = [];
    const info = new Map<string, { label: string; count: number; collapsible: boolean; collapsed: boolean }>();
    const leading = leadingGroup && leadingGroup.count > 0 ? leadingGroup : null;
    if (leading) {
      rows.push({ key: `group:${leading.key}`, kind: "group", groupKey: leading.key, label: leading.label, count: leading.count, collapsible: true, collapsed: leading.collapsed });
      info.set(leading.key, { label: leading.label, count: leading.count, collapsible: true, collapsed: leading.collapsed });
    }
    if (!groupOf) {
      for (let index = 0; index < items.length; index += 1) {
        rows.push({ key: items[index]!.id, kind: "item", item: items[index]!, itemIndex: index, groupKey: null });
      }
      return { rows, info: info.size > 0 ? info : null };
    }
    const groups = items.map((item, index) => groupOf(item, index));
    const counts = new Map<string, number>();
    for (const group of groups) if (group.key !== leading?.key) counts.set(group.key, (counts.get(group.key) ?? 0) + 1);
    let lastKey: string | null = leading ? leading.key : null;
    for (let index = 0; index < items.length; index += 1) {
      const group = groups[index]!;
      if (group.key !== lastKey) {
        lastKey = group.key;
        if (group.key !== leading?.key) {
          const count = counts.get(group.key) ?? 0;
          rows.push({ key: `group:${group.key}`, kind: "group", groupKey: group.key, label: group.label, count });
          info.set(group.key, { label: group.label, count, collapsible: false, collapsed: false });
        }
      }
      rows.push({ key: items[index]!.id, kind: "item", item: items[index]!, itemIndex: index, groupKey: group.key });
    }
    return { rows, info: info.size > 0 ? info : null };
  }, [items, groupOf, leadingGroup]);
  const rows = listed.rows;
  const groupInfo = listed.info;
  /** 条目 id → 行号（含组头行）；keepIds / reveal / 键盘焦点都按行号定位。 */
  const rowIndexById = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((row, index) => { if (row.kind === "item") map.set(row.item.id, index); });
    return map;
  }, [rows]);
  const rowIndexByKey = useMemo(() => new Map(rows.map((row, index) => [row.key, index] as const)), [rows]);
  const itemIndexById = useMemo(() => new Map(items.map((item, index) => [item.id, index] as const)), [items]);
  const windowed = items.length > 24;
  const held = [...keepIds, revealId, focusedId].map(id => id ? rowIndexById.get(id) : undefined).filter((index): index is number => index !== undefined);
  const pendingRowIndex = pendingFocus ? rowIndexById.get(pendingFocus.id) : undefined;
  if (pendingRowIndex !== undefined) held.push(pendingRowIndex);
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: windowed ? rows.length : 0,
    getScrollElement: () => scroller,
    getItemKey: index => rows[index]?.key ?? index,
    estimateSize: index => rows[index]?.kind === "group" ? GROUP_HEAD_ESTIMATE : (mode === "index" ? 32 : 168),
    overscan: 6, gap,
    initialRect: { width: 640, height: 800 },
    enabled: windowed && visible,
    rangeExtractor: range => [...new Set([...defaultRangeExtractor(range), ...held])].sort((a, b) => a - b),
  });
  const liveRows = virtualizer.getVirtualItems();
  const liveSize = virtualizer.getTotalSize();
  useLayoutEffect(() => { if (visible && windowed) lastVisible.current = { rows: liveRows, size: liveSize }; }, [visible, windowed, liveRows, liveSize]);
  // 隐藏时窗口器暂停测量，但保留已挂载条目：编辑器正文只活在实例里，不能因切页卸载。
  const virtualItems = visible ? liveRows : lastVisible.current.rows;
  const renderRows = windowed ? virtualItems.flatMap(row => {
    const index = rowIndexByKey.get(String(row.key));
    return index === undefined ? [] : [{ key: String(row.key), index, start: row.start }];
  }) : rows.map((row, index) => ({ key: row.key, index, start: 0 }));
  useLayoutEffect(() => {
    if (!visible || !pendingFocus) return;
    if (!rowIndexById.has(pendingFocus.id)) { setPendingFocus(null); return; }
    const row = rootRef.current?.querySelector<HTMLElement>(`[data-quick-note-id="${escapeId(pendingFocus.id)}"]`);
    const buttons = Array.from(row?.querySelectorAll<HTMLElement>('button:not(:disabled),[tabindex="0"]') ?? []);
    const target = pendingFocus.primary ? row?.querySelector<HTMLElement>('.quick-note-index-main,button[aria-label="编辑小记"]') ?? buttons[0] : pendingFocus.last ? buttons.at(-1) : buttons[0];
    if (target) { target.focus({ preventScroll: true }); setPendingFocus(null); }
  }, [visible, pendingFocus, rowIndexById, virtualItems]);
  useEffect(() => {
    if (!visible || !revealId) return;
    const index = rowIndexById.get(revealId);
    if (index === undefined) return;
    if (windowed) virtualizer.scrollToIndex(index, { align: "center" });
    else rootRef.current?.querySelector<HTMLElement>(`[data-quick-note-id="${escapeId(revealId)}"]`)?.scrollIntoView({ block: "nearest" });
    const timer = window.setTimeout(onRevealed, 1600);
    return () => window.clearTimeout(timer);
  }, [visible, revealId, rowIndexById, windowed, virtualizer, onRevealed]);

  /** 窗口化 + 分组：首行是条目（组头已滚出）时，用零高 sticky 覆盖层把当前组名吸在顶部。 */
  const stickyGroup = useMemo(() => {
    if (!windowed || !groupInfo) return null;
    const scrollTop = virtualizer.scrollOffset ?? scroller?.scrollTop ?? 0;
    const first = liveRows.find(row => row.end > scrollTop) ?? liveRows[0];
    if (!first) return null;
    const row = rows[first.index];
    if (!row || row.kind !== "item" || !row.groupKey) return null;
    const info = groupInfo.get(row.groupKey);
    return info ? { key: row.groupKey, ...info } : null;
  }, [windowed, groupInfo, virtualizer.scrollOffset, scroller, liveRows, rows]);

  const navigate = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || !(event.target instanceof HTMLElement)
      || event.target.closest('input,textarea,select,audio,video,[contenteditable]:not([contenteditable="false"]),[role="slider"]')) return;
    const row = event.target.closest<HTMLElement>('[data-quick-note-id]');
    const itemId = row?.dataset.quickNoteId;
    const itemIndex = itemId ? itemIndexById.get(itemId) : undefined;
    if (itemIndex === undefined) return;
    let next: number; let last = false;
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : itemIndex + (event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Tab" && windowed) {
      const buttons = [...row!.querySelectorAll<HTMLElement>('button:not(:disabled),[tabindex="0"]')];
      if (event.target !== (event.shiftKey ? buttons[0] : buttons.at(-1))) return;
      next = itemIndex + (event.shiftKey ? -1 : 1); last = event.shiftKey;
      const nextId = items[next]?.id;
      if (nextId && rootRef.current?.querySelector(`[data-quick-note-id="${escapeId(nextId)}"]`)) return;
    } else return;
    if (next < 0 || next >= items.length) return;
    event.preventDefault();
    if (windowed) {
      const nextRow = rowIndexById.get(items[next]!.id);
      if (nextRow !== undefined) virtualizer.scrollToIndex(nextRow, { align: "auto" });
    }
    setPendingFocus({ id: items[next]!.id, last, primary: event.key !== "Tab" });
  };
  const heldFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLElement) setFocusedId(event.target.closest<HTMLElement>('[data-quick-note-id]')?.dataset.quickNoteId ?? null);
  };
  const groupHead = (label: string, count: number, options: { collapsible?: boolean; collapsed?: boolean } = {}) => {
    if (!options.collapsible || !leadingGroup) {
      return (
        <div className="quick-notes-group-head" role="presentation">
          <span className="quick-notes-group-head__label">{label}</span>
          <span className="quick-notes-group-head__count">{count} 条</span>
        </div>
      );
    }
    const collapsed = !!options.collapsed;
    return (
      <button
        type="button"
        className="quick-notes-group-head quick-notes-group-head--toggle"
        aria-expanded={!collapsed}
        onClick={() => leadingGroup.onToggle()}
      >
        {collapsed ? <ChevronRight size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
        <span className="quick-notes-group-head__label">{label}</span>
        <span className="quick-notes-group-head__count">{count} 条</span>
      </button>
    );
  };
  return <div ref={setRoot} className={className + (windowed ? " is-virtual" : "")} role="list" aria-label="小记列表"
    onKeyDownCapture={navigate} onFocusCapture={heldFocus} onBlurCapture={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setFocusedId(null); }}>
    {stickyGroup && (stickyGroup.collapsible
      ? <div className="quick-notes-group-sticky">{groupHead(stickyGroup.label, stickyGroup.count, { collapsible: true, collapsed: stickyGroup.collapsed })}</div>
      : <div className="quick-notes-group-sticky" aria-hidden="true">{groupHead(stickyGroup.label, stickyGroup.count)}</div>)}
    {items.length === 0 ? <>
      {leadingGroup && leadingGroup.count > 0 && groupHead(leadingGroup.label, leadingGroup.count, { collapsible: true, collapsed: leadingGroup.collapsed })}
      {empty}
    </> : <div className="quick-notes-virtual-space" style={windowed ? { height: visible ? liveSize : lastVisible.current.size } : undefined}>
      {renderRows.map(({ key, index, start }) => {
        const row = rows[index];
        if (!row) return null;
        // 非窗口化组头直接作为滚动容器子项（sticky 需跨兄弟吸顶；套一层 wrapper 会被 wrapper 高度约束）。
        if (row.kind === "group" && !windowed) return <Fragment key={key}>{groupHead(row.label, row.count, { collapsible: row.collapsible, collapsed: row.collapsed })}</Fragment>;
        return <div key={key} ref={windowed ? virtualizer.measureElement : undefined} data-index={windowed ? index : undefined}
          className={windowed ? "quick-notes-virtual-item" + (row.kind === "group" ? " quick-notes-group-row" : "") : undefined}
          role={row.kind === "group" ? "presentation" : "listitem"}
          aria-posinset={row.kind === "item" ? row.itemIndex + 1 : undefined} aria-setsize={row.kind === "item" ? items.length : undefined}
          style={windowed ? { top: start } : undefined}>{row.kind === "group" ? groupHead(row.label, row.count, { collapsible: row.collapsible, collapsed: row.collapsed }) : renderItem(row.item)}</div>;
      })}
    </div>}
  </div>;
}
