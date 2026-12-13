/**
 * 左侧常驻活动轨（261213 用户定稿）。
 *
 * 形态：38px 图标轨（`--lake-rail-width`），**分上下两区**：上区贴顶、下区贴底（中间弹性留白）。
 *  · 默认上区 = 知识库/小记/标签/AI 写作/日记；默认下区 = 偏好设置/回收站/资源（用户 261213 定稿）。
 *  · 顺序**设备本地自定义**：区内拖动换位、**跨区拖动交换**、⌥↑⌥↓（可在边界跨区）；落 localStorage。
 *  · 设置里关闭的 AI 写作 / 日记不渲染（仍保留在分区里的位置）。
 *  · 文档空间（知识库）里整条轨 = 目录浮层召唤区（宿主传 hover handlers）。
 * 交互：单击切空间；选中态 = 主题色（不垫色块）+ aria-current；提示 = Tooltip（含 ⌘ 提示）。
 * 拖动：按下后移动 ≥6px 进入拖动态（window 监听，不用 setPointerCapture）；指针处渲染跟手幽灵，
 *      原按钮留主题色占位；指针越过元素中点即插入、跨过两区留白中线即换区；重排用 FLIP 180ms
 *      平滑让位；拖动期间取消召唤、松手吞掉随后那次 click（仅真换位时）。
 * 判据单一来源 = spaceNav（元素/默认两区/归一化/移动）+ railOrderStore（设备本地存储）。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { Tooltip } from "../components/ui/Tooltip";
import { SpaceGlyph } from "./SpaceGlyph";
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
/** 某一区为空时，两区边界（另一侧末项底边）上下多少像素内仍按该区目标处理。 */
const ZONE_GAP_HIT_PX = 24;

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
  onOpenSettings: () => void;
  /** 文档空间的「整条轨召唤目录」指针接线；其它空间不传 ⇒ 轨只切换空间。 */
  hover?: DesktopRailHoverHandlers;
  /** 拖动排序开始（宿主用来取消悬停召唤 / 收起正在浮出的目录）。 */
  onReorderStart?: () => void;
}

export function DesktopActivityRail({ desktopWorkspace, onSwitchWorkspace, onOpenSettings, hover, onReorderStart }: DesktopActivityRailProps) {
  const zones = useRailZones();
  // 261114：设置里关闭的 AI 写作 / 日记不再出现在轨上（与快捷键失效同一判据）；仍保留分区里的位置。
  const { isVisible } = useHiddenDesktopSpaces();
  const toVisibleItems = useCallback((ids: DesktopRailItemId[]): DesktopRailItemMeta[] => {
    const list: DesktopRailItemMeta[] = [];
    for (const id of ids) {
      if (isDesktopHideableSpace(id) && !isVisible(id)) continue;
      const meta = DESKTOP_RAIL_ITEMS.find((item) => item.id === id);
      if (meta) list.push(meta);
    }
    return list;
  }, [isVisible]);
  const topItems = useMemo(() => toVisibleItems(zones.top), [toVisibleItems, zones.top]);
  const bottomItems = useMemo(() => toVisibleItems(zones.bottom), [toVisibleItems, zones.bottom]);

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

  /** 两区之间留白的中线：指针在这条线之上 = 上区，之下 = 下区。 */
  function zoneBoundaryY(): number {
    const topIds = topIdsRef.current;
    const bottomIds = bottomIdsRef.current;
    const lastTop = topIds.length > 0 ? rectOf(topIds[topIds.length - 1]) : null;
    const firstBottom = bottomIds.length > 0 ? rectOf(bottomIds[0]) : null;
    if (lastTop && firstBottom) return (lastTop.bottom + firstBottom.top) / 2;
    if (lastTop) return lastTop.bottom + ZONE_GAP_HIT_PX;
    if (firstBottom) return firstBottom.top - ZONE_GAP_HIT_PX;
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
    if (!tops || (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    itemRefs.current.forEach((el, id) => {
      const before = tops.get(id);
      if (before == null) return;
      const delta = before - el.getBoundingClientRect().top;
      if (Math.abs(delta) < 1) return;
      el.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: "none" }],
        { duration: 180, easing: "cubic-bezier(.2,0,0,1)" },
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
    if (item.id === "settings") { onOpenSettings(); return; }
    onSwitchWorkspace(item.id as DesktopWorkspace);
  }, [onOpenSettings, onSwitchWorkspace]);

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
        details={[
          item.id === "settings" ? "单击 打开偏好设置" : "单击 切换空间",
          "拖动或 ⌥↑⌥↓ 调整位置与分区",
        ]}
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
          {item.glyph
            ? <SpaceGlyph name={item.glyph} size={17} />
            : item.Icon ? <item.Icon size={17} aria-hidden="true" /> : null}
        </button>
      </Tooltip>
    );
  };

  const draggingItem = draggingId
    ? DESKTOP_RAIL_ITEMS.find((item) => item.id === draggingId) ?? null
    : null;

  return (
    <nav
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
          {draggingItem.glyph
            ? <SpaceGlyph name={draggingItem.glyph} size={17} />
            : draggingItem.Icon ? <draggingItem.Icon size={17} /> : null}
        </div>
      )}
    </nav>
  );
}
