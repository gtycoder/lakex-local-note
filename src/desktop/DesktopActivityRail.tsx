/**
 * 左侧常驻活动轨（261213 用户定稿）。
 *
 * 形态：38px 图标轨（`--lake-rail-width`，材料/层级沿用壳层既有 .activity-rail 规则）。
 *  · 元素 = 五个一级空间 + 回收站 + 资源 + 偏好设置；**顺序设备本地自定义**（拖动交换 / ⌥↑⌥↓）。
 *  · 设置里关闭的 AI 写作 / 日记不渲染；其余元素恒显示。
 *  · 文档空间（知识库）里**整条轨 = 目录栏召唤区**（宿主传 hover handlers；旧左缘跟手把手已删除）。
 * 交互：单击切空间；选中态 = kit `.ln-iconbtn.is-selected` + aria-current；提示 = 既有 Tooltip（含 ⌘ 提示）。
 * 拖动：指针按下后移动 ≥6px 进入拖动态（window 监听，不用 setPointerCapture——会重定向子按钮 click），
 *      指针越过的元素中点即插入位（实时换位，松手落盘 localStorage）；拖动期间吞掉随后那次 click。
 * 判据单一来源 = spaceNav（元素/默认顺序/归一化）+ railOrderStore（设备本地存储）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { Tooltip } from "../components/ui/Tooltip";
import { useHiddenDesktopSpaces } from "../hooks/useHiddenDesktopSpaces";
import { useRailOrder } from "../hooks/useRailOrder";
import { getRailOrder, setRailOrder } from "../lib/railOrderStore";
import type { DesktopWorkspace } from "./desktopTypes";
import {
  DESKTOP_RAIL_ITEMS,
  moveRailItem,
  normalizeRailOrder,
  type DesktopRailItemId,
  type DesktopRailItemMeta,
} from "./spaceNav";
import { isDesktopHideableSpace } from "./spaceVisibility";

/** 拖动判定阈值（px）：小于它仍算点击（切空间）。 */
const DRAG_THRESHOLD_PX = 6;

export interface DesktopRailHoverHandlers {
  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: () => void;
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
  const order = useRailOrder();
  // 261114：设置里关闭的 AI 写作 / 日记不再出现在轨上（与快捷键失效同一判据）。
  const { isVisible } = useHiddenDesktopSpaces();
  const visibleItems = useMemo<DesktopRailItemMeta[]>(() => {
    const list: DesktopRailItemMeta[] = [];
    for (const id of order) {
      if (isDesktopHideableSpace(id) && !isVisible(id)) continue;
      const meta = DESKTOP_RAIL_ITEMS.find((item) => item.id === id);
      if (meta) list.push(meta);
    }
    return list;
  }, [isVisible, order]);

  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef(new Map<DesktopRailItemId, HTMLButtonElement>());
  const visibleIdsRef = useRef<DesktopRailItemId[]>([]);
  visibleIdsRef.current = visibleItems.map((item) => item.id);
  const onReorderStartRef = useRef(onReorderStart);
  onReorderStartRef.current = onReorderStart;

  const [draggingId, setDraggingId] = useState<DesktopRailItemId | null>(null);
  const dragRef = useRef<{ id: DesktopRailItemId; startY: number; active: boolean } | null>(null);
  const suppressClickRef = useRef(false);

  const detachDragListeners = useCallback(() => {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", onDragEnd);
  }, []);

  const commitOrder = useCallback((fromId: DesktopRailItemId, insertBeforeId: DesktopRailItemId | null) => {
    // 直接读存储里的当前顺序：拖动中顺序每帧都在变，不能依赖闭包里的旧值。
    const current = normalizeRailOrder(getRailOrder());
    const next = moveRailItem(current, fromId, insertBeforeId);
    if (next.every((id, index) => id === current[index])) return;
    setRailOrder(next);
  }, []);

  function onDragMove(event: PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    if (!drag.active) {
      if (Math.abs(event.clientY - drag.startY) < DRAG_THRESHOLD_PX) return;
      drag.active = true;
      suppressClickRef.current = true;
      setDraggingId(drag.id);
      onReorderStartRef.current?.();
    }
    const ids = visibleIdsRef.current;
    let insertBeforeId: DesktopRailItemId | null = null;
    for (const id of ids) {
      if (id === drag.id) continue;
      const el = itemRefs.current.get(id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 2) { insertBeforeId = id; break; }
    }
    commitOrder(drag.id, insertBeforeId);
  }

  function onDragEnd() {
    detachDragListeners();
    const drag = dragRef.current;
    dragRef.current = null;
    setDraggingId(null);
    if (drag?.active) {
      // 松手后的合成 click 不能切空间；下一个微任务再解锁，保证别的事件正常。
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
    } else {
      suppressClickRef.current = false;
    }
  }

  useEffect(() => detachDragListeners, [detachDragListeners]);

  const onItemPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>, id: DesktopRailItemId) => {
    if (event.button !== 0) return;
    dragRef.current = { id, startY: event.clientY, active: false };
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragEnd);
    window.addEventListener("pointercancel", onDragEnd);
  }, [detachDragListeners]);

  const onItemClick = useCallback((event: ReactMouseEvent<HTMLButtonElement>, item: DesktopRailItemMeta) => {
    if (suppressClickRef.current) { event.preventDefault(); event.stopPropagation(); return; }
    if (item.id === "settings") { onOpenSettings(); return; }
    onSwitchWorkspace(item.id as DesktopWorkspace);
  }, [onOpenSettings, onSwitchWorkspace]);

  const onItemKeyDown = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>, id: DesktopRailItemId) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const ids = visibleIdsRef.current;
    const index = ids.indexOf(id);
    if (index < 0) return;
    const targetIndex = event.key === "ArrowUp" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= ids.length) return;
    const insertBeforeId = event.key === "ArrowUp" ? ids[targetIndex] : (ids[targetIndex + 1] ?? null);
    commitOrder(id, insertBeforeId);
  }, [commitOrder]);

  return (
    <nav
      ref={navRef}
      className="activity-rail"
      aria-label="一级空间"
      data-dragging={draggingId ? "true" : undefined}
      onPointerEnter={hover?.onPointerEnter}
      onPointerLeave={hover?.onPointerLeave}
      onPointerCancel={hover?.onPointerCancel}
    >
      {visibleItems.map((item) => {
        const active = item.id === desktopWorkspace;
        const dragging = draggingId === item.id;
        return (
          <Tooltip key={item.id} label={item.hint ? `${item.label}（${item.hint}）` : item.label}>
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
              <item.Icon size={17} aria-hidden="true" />
            </button>
          </Tooltip>
        );
      })}
    </nav>
  );
}
