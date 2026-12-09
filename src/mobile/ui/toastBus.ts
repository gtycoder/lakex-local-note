/**
 * 移动端提示条总线（对齐思源 dialog/message.ts 的 showMessage 语义）。
 * 思源口径：默认 6000ms 自动消失、点一下即关、type=info|error（error 左侧带 ❗）。
 * 用模块级总线而非 Context/prop drilling：深层组件（回收站、设置子页）都能一行调用。
 */
export type ToastType = "info" | "error";
export interface ToastItem {
  id: string;
  text: string;
  type: ToastType;
  timeout: number;
  /** 261205 A 方案（用户点单）：摘要气泡的**明细**（悬停/长按展开；如 S3 上传/下载细分）。 */
  detail?: string;
  /** 是否显示叉号。261208 用户口径：纯提示不给叉号（见 showToast 的默认判据）。 */
  closable: boolean;
}

let seq = 0;
let version = 0;
const items = new Map<string, ToastItem>();
const listeners = new Set<() => void>();
const timers = new Map<string, number>();

function emit() { version++; listeners.forEach((l) => l()); }

/** 稳定快照（useSyncExternalStore 要求：内容未变时返回同一引用） */
let cacheVersion = -1;
let cacheList: ToastItem[] = [];
export function getToastSnapshot(): ToastItem[] {
  if (cacheVersion !== version) { cacheVersion = version; cacheList = [...items.values()]; }
  return cacheList;
}

export function showToast(text: string, opts: { type?: ToastType; timeout?: number; id?: string; detail?: string; closable?: boolean } = {}): string {
  // 261124：传 id = **同 id 覆盖**（可更新气泡，如同步进度）；timeout=0 = 不自动消失（由调用方收尾）。
  const id = opts.id ?? "t" + ++seq;
  const timeout = opts.timeout ?? 6000;
  const type = opts.type ?? "info";
  // 261208 用户口径（截图：「再按一次退出应用」也挂叉号）：**纯提示不做叉号**，属于提示而不是信息展示。
  // 判据 = 只有「需要用户在场处理/可回看」的三类给叉号：常驻（timeout=0，否则关不掉）、带明细（悬停/长按
  // 展开的长信息）、错误（用户常想立刻关掉长文案）；调用方可用 closable 显式覆盖。
  const closable = opts.closable ?? (timeout === 0 || opts.detail !== undefined || type === "error");
  const prevTimer = timers.get(id);
  if (prevTimer != null) { window.clearTimeout(prevTimer); timers.delete(id); }
  items.set(id, { id, text, type, timeout, closable, ...(opts.detail !== undefined ? { detail: opts.detail } : {}) });
  emit();
  if (timeout > 0) {
    timers.set(id, window.setTimeout(() => hideToast(id), timeout));
  }
  return id;
}

/** 关闭：先摘 timer，再通知（组件侧做退场动画后真正移除） */
export function hideToast(id: string): void {
  const t = timers.get(id);
  if (t != null) { window.clearTimeout(t); timers.delete(id); }
  if (!items.has(id)) return;
  items.delete(id);
  emit();
}


export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
