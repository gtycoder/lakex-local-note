import { useCallback, useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from "react";
import { useLongPress } from "../ui/useLongPress";

interface OrderDragState {
  id: string;
  overId: string | null;
  after: boolean;
}

interface Options {
  enabled: boolean;
  rowAttr: "data-tag-id" | "data-view-id" | "data-field-id";
  onReorder: (fromId: string, overId: string, position: "before" | "after") => void;
}

interface PressedRow {
  id: string;
  row: HTMLElement;
  touchId: number;
}

/** 标签、视图与字段列表共用长按、行内命中和结束语义，落库交给各入口。 */
export function useOrderDrag(options: Options) {
  const [drag, setDrag] = useState<OrderDragState | null>(null);
  const pressed = useRef<PressedRow | null>(null);
  const stop = useRef<((updateView?: boolean) => void) | null>(null);
  const suppressClick = useRef(false);
  const latest = useRef(options);
  latest.current = options;

  const longPress = useLongPress(() => {
    const source = pressed.current;
    const scope = source?.row.parentElement;
    if (!source || !scope || !latest.current.enabled) return;
    const selector = "[" + latest.current.rowAttr + "]";
    let current: OrderDragState = { id: source.id, overId: null, after: false };
    suppressClick.current = true;
    setDrag(current);

    const positionAt = (touch: Touch): Pick<OrderDragState, "overId" | "after"> => {
      const row = document.elementFromPoint(touch.clientX, touch.clientY)?.closest(selector);
      if (!row || !scope.contains(row) || row === source.row) return { overId: null, after: false };
      const rect = row.getBoundingClientRect();
      return { overId: row.getAttribute(latest.current.rowAttr), after: touch.clientY > rect.top + rect.height / 2 };
    };
    const finish = (commit: boolean, updateView = true) => {
      if (stop.current !== cancel) return;
      stop.current = null;
      pressed.current = null;
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onCancel);
      window.removeEventListener("blur", onCancel);
      if (updateView) setDrag(null);
      if (!commit) suppressClick.current = false;
      if (commit && current.overId && latest.current.enabled && scope.isConnected && scope.contains(source.row)) {
        latest.current.onReorder(current.id, current.overId, current.after ? "after" : "before");
      }
    };
    const cancel = (updateView = true) => finish(false, updateView);
    const onCancel = () => cancel();
    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (event.touches.length !== 1 || !touch || touch.identifier !== source.touchId) {
        cancel();
        return;
      }
      event.preventDefault();
      const next = positionAt(touch);
      if (next.overId === current.overId && next.after === current.after) return;
      current = { ...current, ...next };
      setDrag(current);
    };
    const onEnd = (event: TouchEvent) => {
      const ending = Array.from(event.changedTouches ?? []).find((touch) => touch.identifier === source.touchId);
      if (!ending && (event.changedTouches?.length ?? 0) > 0) return;
      if (ending && current.overId) current = { ...current, ...positionAt(ending) };
      finish(true);
    };

    stop.current = cancel;
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onCancel);
    window.addEventListener("blur", onCancel);
  }, { moveCancelPx: 0 });

  const pressRow = (id: string, event: ReactTouchEvent<HTMLElement>) => {
    stop.current?.();
    pressed.current = null;
    suppressClick.current = false;
    const touch = event.touches[0];
    if (!options.enabled || event.touches.length !== 1 || !touch) return;
    pressed.current = { id, row: event.currentTarget, touchId: touch.identifier };
    longPress.onTouchStart(event);
  };

  useEffect(() => {
    if (!options.enabled) stop.current?.();
  }, [options.enabled]);
  useEffect(() => () => stop.current?.(false), []);

  const consumeDragClick = useCallback(() => {
    const shouldSuppress = suppressClick.current;
    suppressClick.current = false;
    return shouldSuppress;
  }, []);

  return { drag, longPress, pressRow, consumeDragClick };
}
