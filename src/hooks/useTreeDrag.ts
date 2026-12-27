/**
 * 目录树拖拽（指针事件、无外部依赖）：按下 → 越过 5px 阈值出 ghost → 落点判定 →
 * 释放后 FLIP 归位动画（250ms ease）+ 900ms 兜底清理。
 *
 * D-04③（261125 审计终审批次）：从 components/app/Sidebar.tsx 纯搬家（零行为变化）。
 * 语义指针：拖拽视觉（源行变灰）只在越过阈值后出现（261123「打开都会闪烁一下」的根因）；
 * 落点 = 先排除源行、命中失败才回退就近行（避免每帧全表几何测量，实测 28ms/帧）；
 * 目标不支持 inside（笔记本只排序）时退化上下半区 before/after；释放后一次 click 被吞掉。
 * ghost 由 components/model/treeDrag 创建（DOM 层，pointer-events:none）。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TreeNode } from "../lib/types";
import type { TreeIndex } from "../core/treeIndex";
import { computeDropPosition, createDragGhost, isValidTreeDrop, moveDragGhost, removeDragGhost, type DragGhost } from "../components/model/treeDrag";
import type { DropPosition } from "../components/app/sidebar/treeRowProps";

export interface UseTreeDragOptions {
  nodes: TreeNode[];
  /** 完整树索引（不受标签筛选收窄）：拖拽排序的兄弟集合以它为准。 */
  treeIndex: TreeIndex;
  onMoveNode: (id: string, targetId: string, position: DropPosition) => void;
  directoryRef: { current: HTMLElement | null };
  onExpandDropTarget: (id: string, collapsed: boolean) => void;
}

export function useTreeDrag({ nodes, treeIndex, onMoveNode, directoryRef, onExpandDropTarget }: UseTreeDragOptions) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  // 真拖拽已开始（越过 5px 阈值）：拖拽视觉（源行变灰 .38）只在真拖时出现 ——
  // 旧实现按下即 setDraggingId ⇒ 每次点击/展开都「闪一下灰」（261123 用户报「打开都会闪烁一下」的根因）。
  const [dragMoved, setDragMoved] = useState(false);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: DropPosition } | null>(null);
  const [releaseState, setReleaseState] = useState<{
    id: string;
    target: { id: string; position: DropPosition };
    expectedParentId: string | null;
    expectedOrder: string[];
    positions: Record<string, number>;
  } | null>(null);
  const dragRef = useRef<{ id: string; row: HTMLElement; startX: number; startY: number; moved: boolean } | null>(null);
  const ghostRef = useRef<DragGhost | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const byId = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
  const dropTargetRef = useRef<{ id: string; position: DropPosition } | null>(null);
  const suppressClickRef = useRef(false);

  const buildExpectedOrder = (movingId: string, target: { id: string; position: DropPosition }): { parentId: string | null; order: string[] } | null => {
    const moving = byId.get(movingId);
    const targetNode = byId.get(target.id);
    if (!moving || !targetNode) return null;
    const parentId = target.position === "inside" ? targetNode.id : targetNode.parentId;
    const siblings = (treeIndex.childrenByParent.get(parentId) ?? []).map((node) => node.id).filter((id) => id !== movingId);
    if (target.position === "inside") return { parentId, order: [...siblings, movingId] };
    const targetIndex = siblings.indexOf(target.id);
    if (targetIndex < 0) return { parentId, order: [...siblings, movingId] };
    siblings.splice(target.position === "after" ? targetIndex + 1 : targetIndex, 0, movingId);
    return { parentId, order: siblings };
  };

  useEffect(() => {
    if (!draggingId || releaseState) return;
    const directory = directoryRef.current;
    if (!directory) return;
    const scrollers = [...directory.querySelectorAll<HTMLElement>(".tree-list, .sidebar-collapsed__body")];
    const scrollerAt = (x: number, y: number) => scrollers.find(scroller => {
      const box = scroller.getBoundingClientRect();
      return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
    });
    const updateTarget = () => {
      const drag = dragRef.current;
      if (!drag?.moved) return;
      const { x, y } = pointerRef.current;
      const scroller = scrollerAt(x, y);
      let target: { id: string; position: DropPosition } | null = null;
      if (scroller) {
        let row = document.elementsFromPoint(x, y)
          .map(element => element.closest<HTMLElement>("[data-tree-node-id]"))
          .find(candidate => candidate && scroller.contains(candidate) && candidate.dataset.treeNodeId !== drag.id);
        if (!row) {
          const clip = scroller.getBoundingClientRect();
          let nearest = Infinity;
          for (const candidate of scroller.querySelectorAll<HTMLElement>("[data-tree-node-id]")) {
            if (candidate.dataset.treeNodeId === drag.id || candidate.closest("[inert]")) continue;
            const box = candidate.getBoundingClientRect();
            if (box.height <= 0 || box.bottom <= clip.top || box.top >= clip.bottom) continue;
            const distance = Math.abs(box.top + box.height / 2 - y);
            if (distance < nearest) { nearest = distance; row = candidate; }
          }
        }
        const id = row?.dataset.treeNodeId;
        if (row && id) {
          const rect = row.getBoundingClientRect();
          const source = byId.get(drag.id) ?? null;
          const destination = byId.get(id) ?? null;
          let position = computeDropPosition(rect, y);
          if (!position || (position === "inside" && !isValidTreeDrop(source, destination, "inside"))) {
            position = y < rect.top + rect.height / 2 ? "before" : "after";
          }
          if (isValidTreeDrop(source, destination, position)) target = { id, position };
        }
      }
      if (dropTargetRef.current?.id === target?.id && dropTargetRef.current?.position === target?.position) return;
      dropTargetRef.current = target;
      setDropTarget(target);
    };
    const move = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= 5) return;
        drag.moved = true;
        setDragMoved(true);
        ghostRef.current = createDragGhost(drag.row, event.clientX, event.clientY);
      }
      pointerRef.current = { x: event.clientX, y: event.clientY };
      moveDragGhost(ghostRef.current, event.clientX, event.clientY);
      updateTarget();
    };
    const up = (event: PointerEvent) => {
      pointerRef.current = { x: event.clientX, y: event.clientY };
      updateTarget();
      removeDragGhost(ghostRef.current);
      ghostRef.current = null;
      const drag = dragRef.current;
      const finalDropTarget = dropTargetRef.current;
      if (drag?.moved && finalDropTarget) {
        const expected = buildExpectedOrder(drag.id, finalDropTarget);
        if (expected) {
          const positions: Record<string, number> = {};
          directory.querySelectorAll<HTMLElement>("[data-tree-node-id]").forEach((row) => {
            const id = row.dataset.treeNodeId;
            if (id) positions[id] = row.getBoundingClientRect().top;
          });
          setReleaseState({ id: drag.id, target: finalDropTarget, expectedParentId: expected.parentId, expectedOrder: expected.order, positions });
          if (finalDropTarget.position === "inside") {
            const scroller = scrollerAt(pointerRef.current.x, pointerRef.current.y);
            onExpandDropTarget(finalDropTarget.id, scroller?.classList.contains("sidebar-collapsed__body") === true);
          }
          suppressClickRef.current = true;
          onMoveNode(drag.id, finalDropTarget.id, finalDropTarget.position);
          window.setTimeout(() => { suppressClickRef.current = false; }, 0);
        }
      }
      if (!drag?.moved || !finalDropTarget) {
        setDraggingId(null);
        setDragMoved(false);
      }
      dragRef.current = null;
      dropTargetRef.current = null;
      setDropTarget(null);
    };
    const cancel = () => {
      if (!dragRef.current) return;
      removeDragGhost(ghostRef.current);
      ghostRef.current = null;
      dragRef.current = null;
      dropTargetRef.current = null;
      setDropTarget(null);
      setDraggingId(null);
      setDragMoved(false);
    };
    let scrollRaf = 0;
    let retargetAfterScroll = false;
    const tick = () => {
      if (retargetAfterScroll) updateTarget();
      retargetAfterScroll = false;
      if (dragRef.current?.moved) {
        const { x, y } = pointerRef.current;
        const scroller = scrollerAt(x, y);
        if (scroller) {
          const box = scroller.getBoundingClientRect();
          const edge = Math.min(44, box.height / 3);
          const before = scroller.scrollTop;
          if (y < box.top + edge) scroller.scrollTop -= 8;
          else if (y > box.bottom - edge) scroller.scrollTop += 8;
          // 下一帧按滚动后已挂载的行重新命中，指针停在边缘也能更换落点。
          retargetAfterScroll = before !== scroller.scrollTop;
        }
      }
      scrollRaf = window.requestAnimationFrame(tick);
    };
    scrollRaf = window.requestAnimationFrame(tick);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    return () => {
      window.cancelAnimationFrame(scrollRaf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
    };
  }, [draggingId, releaseState, onMoveNode, byId, treeIndex, directoryRef, onExpandDropTarget]);

  // 组件卸载时清掉可能残留的拖拽浮层
  useEffect(() => () => { removeDragGhost(ghostRef.current); ghostRef.current = null; }, []);

  const beginTreeDrag = useCallback((event: React.PointerEvent, id: string) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("input")) return;
    dragRef.current = { id, row: event.currentTarget as HTMLElement, startX: event.clientX, startY: event.clientY, moved: false };
    setDragMoved(false);
    setReleaseState(null);
    dropTargetRef.current = null;
    setDropTarget(null);
    setDraggingId(id);
  }, []);
  const consumeSuppressedClick = useCallback(() => suppressClickRef.current, []);

  useLayoutEffect(() => {
    if (!releaseState) return;
    const rows = [...(directoryRef.current?.querySelectorAll<HTMLElement>("[data-tree-node-id]") ?? [])];
    const currentOrder = nodes
      .filter((item) => item.parentId === releaseState.expectedParentId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => item.id);
    const settled = currentOrder.join("|") === releaseState.expectedOrder.join("|");
    if (!settled) return;

    // reduced-motion：行内 transition 会绕过 a11y 层的过渡白名单，直接落位并清掉可能残留的行内样式。
    const reducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      rows.forEach((row) => { row.style.transition = ""; row.style.transform = ""; });
      setReleaseState(null);
      setDraggingId(null);
      setDragMoved(false);
      setDropTarget(null);
      return;
    }

    // 先读后写：一次性读取所有行位置（单次布局），再统一写 transform。
    // 原实现边写 style 边读 getBoundingClientRect → 每行强制重排一次，500+ 行时拖一次要 2s+。
    const currentTops: Array<{ row: HTMLElement; top: number }> = [];
    rows.forEach((row) => {
      const id = row.dataset.treeNodeId;
      if (!id || releaseState.positions[id] === undefined) return;
      currentTops.push({ row, top: row.getBoundingClientRect().top });
    });
    const animated: HTMLElement[] = [];
    currentTops.forEach(({ row, top }) => {
      const id = row.dataset.treeNodeId!;
      const delta = releaseState.positions[id] - top;
      if (Math.abs(delta) < 1) return;
      row.style.transition = "none";
      row.style.transform = `translateY(${delta}px)`;
      animated.push(row);
    });
    const frame = window.requestAnimationFrame(() => {
      animated.forEach((row) => {
        row.style.transition = "transform var(--lake-motion-panel) var(--lake-ease-standard)";
        row.style.transform = "translateY(0px)";
      });
    });
    const clear = () => {
      rows.forEach((row) => { row.style.transition = ""; row.style.transform = ""; });
      setReleaseState(null);
      setDraggingId(null);
      setDragMoved(false);
      setDropTarget(null);
    };
    const timer = window.setTimeout(clear, 280);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      rows.forEach((row) => { row.style.transition = ""; row.style.transform = ""; });
    };
  }, [nodes, releaseState]);

  useEffect(() => {
    if (!releaseState) return;
    const timer = window.setTimeout(() => {
      directoryRef.current?.querySelectorAll<HTMLElement>("[data-tree-node-id]").forEach((row) => { row.style.transition = ""; row.style.transform = ""; });
      setReleaseState(null);
      setDraggingId(null);
      setDragMoved(false);
      setDropTarget(null);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [releaseState]);

  const draggedNode = draggingId ? byId.get(draggingId) ?? null : null;

  const dropNode = dropTarget ? byId.get(dropTarget.id) ?? null : null;
  const dropParentId = dropTarget && dropNode
    ? dropTarget.position === "inside" ? dropNode.id : dropNode.parentId
    : null;
  const draggedParentId = draggedNode?.parentId ?? null;

  return {
    draggingId,
    dragMoved,
    dropTarget,
    dropParentId,
    draggedParentId,
    releasingId: releaseState?.id ?? null,
    beginTreeDrag,
    consumeSuppressedClick,
  };
}
