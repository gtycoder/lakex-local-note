import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { TagAggregateItem } from "./tagsModel";

interface Props {
  items: readonly TagAggregateItem[];
  label: string;
  icon: ReactNode;
  scrollRef: RefObject<HTMLDivElement>;
  returnFocusId: string | null;
  onFocusReturned: () => void;
  /**
   * 右栏已打开预览：↑/↓（及 Home/End）交给标签空间统一处理（同步切预览 + 滚动行），
   * 本组只保留 Tab 行内循环，避免两处各走一步。见 TagsWorkspace 的预览键盘联动（T4）。
   */
  previewOpen?: boolean;
  renderItem: (item: TagAggregateItem) => ReactNode;
}

export function TagResultGroup({ items, label, icon, scrollRef, returnFocusId, onFocusReturned, previewOpen = false, renderItem }: Props) {
  const listRef = useRef<HTMLUListElement>(null);
  const [offset, setOffset] = useState(0);
  const [height, setHeight] = useState(32);
  const [focused, setFocused] = useState<string | null>(null);
  const [requested, setRequested] = useState<{ id: string; last?: boolean } | null>(null);
  const indexById = useMemo(() => new Map(items.map((item, index) => [item.id, index])), [items]);
  const windowed = items.length > 24;
  const held = focused ? indexById.get(focused) : undefined;
  const requestedIndex = requested ? indexById.get(requested.id) : undefined;
  const virtual = useVirtualizer<HTMLDivElement, HTMLLIElement>({
    count: windowed ? items.length : 0,
    getScrollElement: () => scrollRef.current,
    getItemKey: index => items[index].id,
    estimateSize: () => height,
    overscan: 5,
    gap: 2,
    scrollMargin: offset,
    initialRect: { width: 480, height: 720 },
    rangeExtractor: range => {
      const rangeItems = defaultRangeExtractor(range);
      if (held !== undefined) rangeItems.push(held);
      if (requestedIndex !== undefined) rangeItems.push(requestedIndex);
      return [...new Set(rangeItems)].sort((a, b) => a - b);
    },
  });

  useLayoutEffect(() => {
    const list = listRef.current;
    const scroller = scrollRef.current;
    if (!list || !scroller || !windowed) return;
    // 两个分组共享滚动容器，仓位从列表实际起点计算。
    const measure = () => {
      setOffset(Math.round(list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - scroller.clientTop));
      setHeight(parseFloat(getComputedStyle(list).getPropertyValue("--lake-ctl-h")) || 32);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    if (list.parentElement?.parentElement) observer.observe(list.parentElement.parentElement);
    return () => observer.disconnect();
  }, [items, scrollRef, windowed]);

  const rowAt = (index: number) => listRef.current?.querySelector<HTMLElement>('li[data-index="' + index + '"]');
  useLayoutEffect(() => {
    if (!returnFocusId) return;
    const index = indexById.get(returnFocusId);
    if (index === undefined) return;
    if (windowed) virtual.scrollToIndex(index);
    setRequested({ id: returnFocusId });
    onFocusReturned();
  }, [indexById, onFocusReturned, returnFocusId, virtual, windowed]);

  const mounted = virtual.getVirtualItems();
  useLayoutEffect(() => {
    if (!requested) return;
    if (requestedIndex === undefined) { setRequested(null); return; }
    const buttons = rowAt(requestedIndex)?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
    const button = requested.last ? buttons?.[buttons.length - 1] : buttons?.[0];
    if (button) {
      button.focus({ preventScroll: windowed });
      setRequested(null);
    }
  }, [mounted, requested, requestedIndex, windowed]);

  function navigate(event: KeyboardEvent<HTMLUListElement>) {
    const target = event.target;
    if (!(target instanceof HTMLElement) || event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const row = target.closest<HTMLLIElement>("li[data-index]");
    const index = Number(row?.dataset.index);
    if (!Number.isInteger(index)) return;
    // 预览打开时：上下切换预览由 TagsWorkspace 的统一键盘处理（跨文档/小记两组连续移动）。
    if (previewOpen && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End")) return;
    let next: number;
    let last = false;
    if (event.key === "ArrowDown") next = index + 1;
    else if (event.key === "ArrowUp") next = index - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (windowed && event.key === "Tab" && row) {
      last = event.shiftKey;
      const buttons = row.querySelectorAll("button:not(:disabled)");
      if (target !== (last ? buttons[0] : buttons[buttons.length - 1])) return;
      next = index + (last ? -1 : 1);
      if (rowAt(next)) return;
    } else return;
    if (next < 0 || next >= items.length) return;
    event.preventDefault();
    if (windowed) virtual.scrollToIndex(next);
    setRequested({ id: items[next].id, last });
  }

  const rows = windowed ? mounted : items.map((item, index) => ({ index, key: item.id, start: 0 }));
  return <section className="tags-aggregate__group" aria-label={label}>
    <h3 className="tags-aggregate__group-title">{icon}{label}（{items.length}）</h3>
    <ul ref={listRef} aria-label={label} className={"tags-aggregate__list" + (windowed ? " is-windowed" : "")}
      style={windowed ? { height: virtual.getTotalSize() } : undefined}
      onKeyDown={navigate}
      onFocus={event => {
        const index = Number((event.target as HTMLElement).closest<HTMLLIElement>("li[data-index]")?.dataset.index);
        setFocused(items[index]?.id ?? null);
      }}
      onBlur={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setFocused(null); }}>
      {rows.map(row => <li key={row.key} data-index={row.index}
        data-item-kind={items[row.index].kind} data-item-id={items[row.index].id}
        ref={windowed ? virtual.measureElement : undefined} aria-posinset={row.index + 1} aria-setsize={items.length}
        style={windowed ? { top: row.start - offset } : undefined}>{renderItem(items[row.index])}</li>)}
    </ul>
  </section>;
}
