/**
 * 移动端确认框（P3 起 = 底部 ActionSheet，自有 .mb-actionsheet；进场用移动端动效令牌）。
 * 目的：替换 window.confirm —— 安卓上弹的是系统对话框，风格断裂且无法标危险色。
 * 用法：const ok = await confirmMobile({ title, body, confirmText, danger: true });
 *       <ConfirmHost/> 挂在 App 根部（与 Toasts 同级）。
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { pushBackHandler } from "./backStack";
import { useSheetModalFocus } from "./useSheetModalFocus";

export interface ConfirmOptions {
  title: string;
  body?: string;
  confirmText?: string;
  cancelText?: string;
  /** 危险操作：确认按钮走 .mb-actionsheet__item--danger（--lake-status-error） */
  danger?: boolean;
}
interface Pending extends ConfirmOptions { id: number; resolve: (ok: boolean) => void; }

let seq = 0;
let version = 0;
let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => { version++; listeners.forEach((l) => l()); };

/** 稳定快照：内容未变时返回同一引用（useSyncExternalStore 要求） */
let cacheVersion = -1;
let cacheValue: Pending | null = null;
function snapshot(): Pending | null {
  if (cacheVersion !== version) { cacheVersion = version; cacheValue = pending; }
  return cacheValue;
}
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

export function confirmMobile(opts: ConfirmOptions): Promise<boolean> {
  if (pending) { const prev = pending; pending = null; prev.resolve(false); }
  return new Promise<boolean>((resolve) => { pending = { ...opts, id: ++seq, resolve }; emit(); });
}
function settle(id: number, ok: boolean) {
  const p = pending;
  // 旧请求的退场收尾绝不能 resolve 新请求（连续弹出确认时旧定时器到点）。
  if (!p || p.id !== id) return;
  pending = null;
  p.resolve(ok);
  emit();
}

/** CSS 退场 = --mobile-duration-panel（250ms）+ 50ms 余量；只作 transitionend 缺失时的兜底。 */
const EXIT_FALLBACK_MS = 300;

export function ConfirmHost() {
  const req = useSyncExternalStoreLite();
  const [shown, setShown] = useState(false);
  const [closing, setClosing] = useState<{ id: number; ok: boolean } | null>(null);
  const closingIdRef = useRef<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  // 261227 M-06：确认框同样复用焦点收放 / 滚动锁 / 背景 inert；退场阶段即释放。
  useSheetModalFocus(!!req && shown && closing === null, sheetRef);

  useEffect(() => {
    if (!req) {
      setShown(false);
      setClosing(null);
      closingIdRef.current = null;
      return;
    }
    // 新请求顶掉旧请求（confirmMobile 已把旧 Promise resolve(false)）：撤销旧退场收尾。
    if (closingIdRef.current !== null) {
      closingIdRef.current = null;
      setClosing(null);
    }
    const raf = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(raf);
  }, [req]);

  // 退场等待 .mb-actionsheet 的 transform transitionend；缺失（reduced-motion / 掉帧）时走 ≥250ms 兜底。
  // cleanup 在新请求 / 卸载时取消，旧收尾不会碰到新请求。
  useEffect(() => {
    if (!closing) return;
    const sheet = sheetRef.current;
    const reqId = closing.id;
    const ok = closing.ok;
    let done = false;
    let timer = 0;
    function cleanup() {
      if (timer) window.clearTimeout(timer);
      if (sheet) sheet.removeEventListener("transitionend", onEnd);
    }
    function finish() {
      if (done) return;
      done = true;
      cleanup();
      settle(reqId, ok);
    }
    function onEnd(event: Event) {
      if (event.target !== sheet || (event as TransitionEvent).propertyName !== "transform") return;
      finish();
    }
    if (sheet) sheet.addEventListener("transitionend", onEnd);
    timer = window.setTimeout(finish, EXIT_FALLBACK_MS);
    return () => { done = true; cleanup(); };
  }, [closing]);

  const close = useCallback((ok: boolean) => {
    if (!req || closingIdRef.current === req.id) return;
    closingIdRef.current = req.id;
    setShown(false);
    setClosing({ id: req.id, ok });
  }, [req]);

  useEffect(() => { if (!req) return; return pushBackHandler(() => { close(false); return true; }); }, [req, close]);

  if (!req) return null;
  return (
    <>
      <div className={"mb-scrim mb-scrim--state" + (shown ? " is-open" : "")} data-prevent-swipe onClick={() => close(false)} aria-hidden="true" />
      <div ref={sheetRef} className={"mb-actionsheet" + (shown ? " is-open" : "")} role="alertdialog" aria-modal="true" aria-label={req.title} tabIndex={-1} data-prevent-swipe>
        <div className="mb-actionsheet__group">
          <div className="mb-actionsheet__title">{req.title}</div>
          {req.body && <div className="mb-actionsheet__message">{req.body}</div>}
          <button className={"mb-actionsheet__item" + (req.danger ? " mb-actionsheet__item--danger" : "")} onClick={() => close(true)}>
            {req.confirmText ?? "确定"}
          </button>
        </div>
        <button className="mb-actionsheet__cancel" onClick={() => close(false)}>{req.cancelText ?? "取消"}</button>
      </div>
    </>
  );
}

function useSyncExternalStoreLite(): Pending | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}