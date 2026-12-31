/**
 * 左侧常驻活动轨（261213 用户定稿；261221 资源/回收站/设置迁入左上工作区菜单；261229 恢复上下两区）。
 *
 * 形态：34px 图标轨（`--lake-rail-width`），**分上下两区**：上区贴顶、下区贴底（中间弹性留白）。
 *  · 默认上区 = 小记 / 知识库 / 标签 / AI 写作 / 日记 / 本地文件（仅本机文件系统可用时）；默认下区为空。
 *  · 可关闭的两个空间由 spaceVisibility 过滤（仍保留分区里的位置）；本地文件不可用时隐藏。
 *  · 顺序**设备本地自定义**：区内拖动换位、**跨区拖动交换**、⌥↑⌥↓（可在边界跨区）；落 localStorage。
 *  · 文档空间（知识库）里整条轨 = 目录浮层召唤区（宿主传 hover handlers）。
 * 交互：单击切空间；选中态 = --lake-bg-selected 淡底 + --lake-fg-selected 图标 + 0.5px 主色内描边 +
 *       aria-current（261218 用户改口：要着重变色；底部指示线已按用户要求撤回）；提示 = Tooltip（含快捷键）。
 * 拖动：按下后移动 ≥6px 进入拖动态（window 监听，不用 setPointerCapture）；指针处渲染跟手幽灵，
 *      原按钮留主题色占位；指针越过元素中点即插入、跨过两区中线即换区；重排用 FLIP（--lake-motion-panel /
 *      --lake-ease-standard）平滑让位；拖动期间取消召唤、松手吞掉随后那次 click（仅真换位时）。
 * 判据单一来源 = spaceNav（元素/默认两区/归一化/移动）+ railOrderStore（设备本地存储）。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { Tooltip } from "../components/ui/Tooltip";
import { SpaceGlyph } from "../components/ui/SpaceGlyph";
import { useHiddenDesktopSpaces } from "../hooks/useHiddenDesktopSpaces";
import { useRailZones } from "../hooks/useRailOrder";
import { getRailZones, setRailZones } from "../lib/railOrderStore";
import type { DesktopWorkspace } from "./desktopTypes";
import {
  DESKTOP_RAIL_ITEMS,
  moveRailItemInZones,
  normalizeRailZones,
  railZoneOf,
  sameRailZones,
  type DesktopRailItemId,
  type DesktopRailItemMeta,
  type DesktopRailZone,
} from "./spaceNav";
import { isDesktopHideableSpace } from "./spaceVisibility";

/** 拖动判定阈值（px）：小于它仍算点击（切空间）。 */
const DRAG_THRESHOLD_PX = 6;
/** 轨容器拿不到几何时的兜底边界宽度（某区为空时，另一区末项外多少像素算进入空区）。 */
const ZONE_GAP_HIT_PX = 24;

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface DesktopRailHoverHandlers {
  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: () => void;
  /** 轨上按下（含图标拖动开始前）：宿主取消驻留召唤 / 收起正在浮出的目录。 */
  onPointerDown: () => void;
}

export interface DesktopActivityRailProps {
  desktopWorkspace: DesktopWorkspace;
  onSwitchWorkspace: (workspace: DesktopWorkspace) => void;
  /** 文档空间的「整条轨召唤目录」指针接线；其它空间不传 ⇒ 轨只切换空间。 */
  hover?: DesktopRailHoverHandlers;
  /** 拖动排序开始（宿主用来取消悬停召唤 / 收起正在浮出的目录）。 */
  onReorderStart?: () => void;
  /** 本机文件系统是否可用（默认可用）；不可用时「本地文件」空间不显示。 */
  localFilesAvailable?: boolean;
}

export function DesktopActivityRail({ desktopWorkspace, onSwitchWorkspace, hover, onReorderStart, localFilesAvailable = true }: DesktopActivityRailProps) {
  const zones = useRailZones();
  const { isVisible } = useHiddenDesktopSpaces();
  const toVisibleItems = useCallback((ids: DesktopRailItemId[]): DesktopRailItemMeta[] => {
    const list: DesktopRailItemMeta[] = [];
    for (const id of ids) {
      if (id === "local-files") {
        if (!localFilesAvailable) continue;
      } else if (isDesktopHideableSpace(id) && !isVisible(id)) continue;
      const meta = DESKTOP_RAIL_ITEMS.find((item) => item.id === id);
      if (meta) list.push(meta);
    }
    return list;
  }, [isVisible, localFilesAvailable]);
  const topItems = useMemo(() => toVisibleItems(zones.top), [toVisibleItems, zones.top]);
  const bottomItems = useMemo(() => toVisibleItems(zones.bottom), [toVisibleItems, zones.bottom]);

  const railRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef(new Map<DesktopRailItemId, HTMLButtonElement>());
  const topIdsRef = useRef<DesktopRailItemId[]>([]);
  const bottomIdsRef = useRef<DesktopRailItemId[]>([]);
  topIdsRef.current = topItems.map((item) => item.id);
  bottomIdsRef.current = bottomItems.map((item) => item.id);
  const onReorderStartRef = useRef(onReorderStart);
  onReorderStartRef.current = onReorderStart;

  const [draggingId, setDraggingId] = useState<DesktopRailItemId | null>(null);
  const dragRef = useRef<{ id: DesktopRailItemId; startY: number; active: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  /** 本次拖动是否真的改变了顺序：只移动几像素（点抖动）不应吞掉随后的切空间点击。 */
  const reorderedRef = useRef(false);
  /** 拖动幽灵的位置（视口坐标）；用 ref 直写 left/top，避免每帧 setState 重渲染。 */
  const dragPointRef = useRef({ x: 0, y: 0 });
  const ghostRef = useRef<HTMLDivElement | null>(null);
  /** 重排 FLIP：记录变更前每个按钮的视口 top，变更后按差值做一次位移动画（跟手但不瞬移）。 */
  const flipTopsRef = useRef<Map<DesktopRailItemId, number> | null>(null);
  const placeGhost = useCallback(() => {
    const el = ghostRef.current;
    if (!el) return;
    el.style.left = `${dragPointRef.current.x}px`;
    el.style.top = `${dragPointRef.current.y}px`;
  }, []);

  const detachDragListeners = useCallback(() => {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", onDragEnd);
    window.removeEventListener("blur", onDragEnd);
  }, []);

  /** 返回 true = 顺序真的变了（拖动结束据此决定是否吞掉 click）。 */
  const commitZones = useCallback((id: DesktopRailItemId, targetZone: DesktopRailZone, insertBeforeId: DesktopRailItemId | null): boolean => {
    // 直接读存储里的当前分区：拖动中顺序每帧都在变，不能依赖闭包里的旧值。
    const current = normalizeRailZones(getRailZones());
    const next = moveRailItemInZones(current, id, targetZone, insertBeforeId);
    if (sameRailZones(current, next)) return false;
    const tops = new Map<DesktopRailItemId, number>();
    itemRefs.current.forEach((el, itemId) => tops.set(itemId, el.getBoundingClientRect().top));
    flipTopsRef.current = tops;
    setRailZones(next);
    return true;
  }, []);

  function rectOf(id: DesktopRailItemId): DOMRect | null {
    return itemRefs.current.get(id)?.getBoundingClientRect() ?? null;
  }

  /** 两区中线的 y：两区都有项时取留白中点；某区为空时以轨容器贴边为锚点（拖到下半区即落到底部）。 */
  function zoneBoundaryY(): number {
    const topIds = topIdsRef.current;
    const bottomIds = bottomIdsRef.current;
    const lastTop = topIds.length > 0 ? rectOf(topIds[topIds.length - 1]) : null;
    const firstBottom = bottomIds.length > 0 ? rectOf(bottomIds[0]) : null;
    if (lastTop && firstBottom) return (lastTop.bottom + firstBottom.top) / 2;
    const railRect = railRef.current?.getBoundingClientRect() ?? null;
    if (lastTop) {
      const bottomAnchor = railRect && railRect.bottom > lastTop.bottom ? railRect.bottom : lastTop.bottom + ZONE_GAP_HIT_PX * 2;
      return (lastTop.bottom + bottomAnchor) / 2;
    }
    if (firstBottom) {
      const topAnchor = railRect && railRect.top < firstBottom.top ? railRect.top : firstBottom.top - ZONE_GAP_HIT_PX * 2;
      return (topAnchor + firstBottom.top) / 2;
    }
    return Number.POSITIVE_INFINITY;
  }

  function onDragMove(event: PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    // 松手落在窗口外 / 系统没派发 pointerup ⇒ 下一次 move 的 buttons=0 就是收尾信号，避免"悬停即重排"。
    if (event.buttons === 0) { onDragEnd(); return; }
    dragPointRef.current = { x: event.clientX, y: event.clientY };
    if (!drag.active) {
      if (Math.abs(event.clientY - drag.startY) < DRAG_THRESHOLD_PX) return;
      drag.active = true;
      setDraggingId(drag.id);
      onReorderStartRef.current?.();
    }
    placeGhost();
    const targetZone: DesktopRailZone = event.clientY < zoneBoundaryY() ? "top" : "bottom";
    const zoneIds = targetZone === "top" ? topIdsRef.current : bottomIdsRef.current;
    let insertBeforeId: DesktopRailItemId | null = null;
    for (const id of zoneIds) {
      if (id === drag.id) continue;
      const rect = rectOf(id);
      if (!rect) continue;
      if (event.clientY < rect.top + rect.height / 2) { insertBeforeId = id; break; }
    }
    if (commitZones(drag.id, targetZone, insertBeforeId)) reorderedRef.current = true;
  }

  function onDragEnd() {
    detachDragListeners();
    const drag = dragRef.current;
    const didReorder = Boolean(drag?.active && reorderedRef.current);
    dragRef.current = null;
    reorderedRef.current = false;
    setDraggingId(null);
    // 只有"真的换了位"才吞掉松手后的合成 click；只是手抖越过阈值（顺序没变）仍按点击切空间。
    suppressClickRef.current = didReorder;
    if (didReorder) window.setTimeout(() => { suppressClickRef.current = false; }, 0);
  }

  useEffect(() => detachDragListeners, [detachDragListeners]);
  // 幽灵是拖动开始后才挂载的：挂载当帧先放到当前指针位置，后续由 pointermove 直写 left/top。
  useLayoutEffect(() => { if (draggingId) placeGhost(); }, [draggingId, placeGhost]);
  // 顺序变化后用 FLIP 补一段位移：按钮从旧 top 平滑滑到新 top，而不是瞬间跳格。
  useLayoutEffect(() => {
    const tops = flipTopsRef.current;
    flipTopsRef.current = null;
    if (!tops || prefersReducedMotion()) return;
    itemRefs.current.forEach((el, id) => {
      const before = tops.get(id);
      if (before == null) return;
      const delta = before - el.getBoundingClientRect().top;
      if (Math.abs(delta) < 1) return;
      const cs = getComputedStyle(el);
      const duration = parseFloat(cs.getPropertyValue("--lake-motion-panel")) || 250;
      const easing = cs.getPropertyValue("--lake-ease-standard").trim() || "ease-out";
      el.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: "none" }],
        { duration, easing },
      );
    });
  }, [topItems, bottomItems]);

  const onItemPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>, id: DesktopRailItemId) => {
    if (event.button !== 0) return;
    dragRef.current = { id, startY: event.clientY, active: false };
    reorderedRef.current = false;
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragEnd);
    window.addEventListener("pointercancel", onDragEnd);
    // 窗口失焦（⌘Tab / 系统弹窗）收不到 pointerup ⇒ 兜底收尾，避免拖动卡死。
    window.addEventListener("blur", onDragEnd);
  }, [detachDragListeners]);

  const onItemClick = useCallback((event: ReactMouseEvent<HTMLButtonElement>, item: DesktopRailItemMeta) => {
    if (suppressClickRef.current) { event.preventDefault(); event.stopPropagation(); return; }
    onSwitchWorkspace(item.id);
  }, [onSwitchWorkspace]);

  const onItemKeyDown = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>, id: DesktopRailItemId) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const current = normalizeRailZones(getRailZones());
    const zone = railZoneOf(current, id);
    if (!zone) return;
    const up = event.key === "ArrowUp";
    const zoneIds = zone === "top" ? topIdsRef.current : bottomIdsRef.current;
    const index = zoneIds.indexOf(id);
    // 区内换位优先；到边界才跨区（下区首项↑ → 上区末尾；上区末项↓ → 下区开头）。
    if (up && index > 0) { commitZones(id, zone, zoneIds[index - 1]); return; }
    // 向下 = 移到「下一项之后」（insertBefore 下一项的下一项；null = 本区末尾），否则会原地不动。
    if (!up && index >= 0 && index < zoneIds.length - 1) { commitZones(id, zone, zoneIds[index + 2] ?? null); return; }
    if (up && zone === "bottom") { commitZones(id, "top", null); return; }
    if (!up && zone === "top") { commitZones(id, "bottom", bottomIdsRef.current[0] ?? null); }
  }, [commitZones]);

  const renderItem = (item: DesktopRailItemMeta) => {
    const active = item.id === desktopWorkspace;
    const dragging = draggingId === item.id;
    return (
      <Tooltip
        key={item.id}
        label={item.label}
        hint={item.hint}
      >
        <button
          type="button"
          ref={(el) => { if (el) itemRefs.current.set(item.id, el); else itemRefs.current.delete(item.id); }}
          className={"ln-iconbtn ln-iconbtn--accent activity-rail__btn" + (active ? " is-selected" : "") + (dragging ? " is-dragging" : "")}
          aria-label={item.label}
          aria-current={active ? "page" : undefined}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          onPointerDown={(event) => onItemPointerDown(event, item.id)}
          onClick={(event) => onItemClick(event, item)}
          onKeyDown={(event) => onItemKeyDown(event, item.id)}
        >
          <SpaceGlyph name={item.glyph} size={17} />
        </button>
      </Tooltip>
    );
  };

  const draggingItem = draggingId
    ? DESKTOP_RAIL_ITEMS.find((item) => item.id === draggingId) ?? null
    : null;

  return (
    <nav
      ref={railRef}
      className="activity-rail"
      aria-label="一级空间"
      data-dragging={draggingId ? "true" : undefined}
      onPointerEnter={hover?.onPointerEnter}
      onPointerLeave={hover?.onPointerLeave}
      onPointerCancel={hover?.onPointerCancel}
      onPointerDown={hover?.onPointerDown}
    >
      {topItems.map(renderItem)}
      <div className="activity-rail__spacer" aria-hidden="true" />
      {bottomItems.map(renderItem)}
      {draggingItem && (
        <div ref={ghostRef} className="activity-rail__ghost" aria-hidden="true">
          <SpaceGlyph name={draggingItem.glyph} size={17} />
        </div>
      )}
    </nav>
  );
}
