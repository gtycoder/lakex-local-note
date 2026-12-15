import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { VisibleTreeRow } from "../../../core/treeIndex";
import { escapeId } from "../../../lib/cssEscape";
import { TreeRowContent } from "./TreeRow";
import type { TreeRowProps } from "./treeRowProps";

export interface TreeRowViewportHandle {
  reveal(id: string, focus?: boolean): boolean;
}

interface Props {
  rows: readonly VisibleTreeRow[];
  rowProps: Omit<TreeRowProps, "node" | "depth">;
  scroller: HTMLElement | null;
  anchoredIds: readonly (string | null | undefined)[];
}

export const TreeRowViewport = forwardRef<TreeRowViewportHandle, Props>(function TreeRowViewport(
  { rows, rowProps, scroller, anchoredIds }, ref,
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const indexById = useMemo(() => new Map(rows.map(({ node }, index) => [node.id, index])), [rows]);
  const [focused, setFocused] = useState<string | null>(null);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  const held = [...anchoredIds, focused, pendingFocus].flatMap(id => {
    const index = id ? indexById.get(id) : undefined;
    return index === undefined ? [] : [index];
  });
  const virtual = useVirtualizer<HTMLElement, HTMLDivElement>({
    count: rows.length,
    getScrollElement: () => scroller,
    getItemKey: index => rows[index].node.id,
    estimateSize: index => rows[index].node.nodeType === "notebook" ? 31 : 28,
    initialRect: { width: 200, height: 700 },
    overscan: 8,
    rangeExtractor: range => [...new Set([...defaultRangeExtractor(range), ...held])].sort((a, b) => a - b),
  });
  const mounted = virtual.getVirtualItems();
  const totalSize = virtual.getTotalSize();
  useLayoutEffect(() => {
    if (rootRef.current) rootRef.current.style.height = totalSize + "px";
  }, [totalSize]);

  useImperativeHandle(ref, () => ({
    reveal(id, focus) {
      const index = indexById.get(id);
      if (index === undefined || !scroller) return false;
      virtual.scrollToIndex(index);
      if (focus) setPendingFocus(id);
      return true;
    },
  }), [indexById, scroller, virtual]);

  useLayoutEffect(() => {
    if (!pendingFocus) return;
    const row = rootRef.current?.querySelector<HTMLElement>(`[data-tree-node-id="${escapeId(pendingFocus)}"]`);
    if (!row) return;
    row.focus({ preventScroll: true });
    setPendingFocus(null);
  }, [mounted, pendingFocus]);

  return <div ref={rootRef} className="tree-window"
    role="tree" aria-label="文档目录" aria-multiselectable="true"
    onFocusCapture={event => {
      const row = (event.target as HTMLElement).closest<HTMLElement>("[data-tree-node-id]");
      setFocused(row?.dataset.treeNodeId ?? null);
    }}
    onBlurCapture={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setFocused(null);
    }}>
    {mounted.map(item => {
      const row = rows[item.index];
      return <div key={item.key} data-index={item.index} ref={virtual.measureElement}
        className="tree-item tree-window__row" style={{ top: item.start, paddingInlineStart: row.depth * 16 }}>
        <TreeRowContent {...rowProps} {...row} />
      </div>;
    })}
  </div>;
});
