/**
 * 活动轨上下两区顺序的**设备本地存储 + 订阅**（261213 用户点单：元素可自定义顺序、跨区交换；261229 恢复两区）。
 *
 * 与侧栏宽/默认空间同范式：localStorage 独立键、**不进 S3 / 不参与同步**（换设备各自保留自己的排列）。
 * 判据/归一化单一来源 = desktop/spaceNav 的 normalizeRailZones（未知 id 丢掉、缺的按默认分区补回；
 * 旧版平铺数组值按当前顺序整体归入上区，旧 `{ top, bottom }` 值保留分区并丢弃工具/设置 id）。
 */
import { normalizeRailZones, sameRailZones, type DesktopRailZones } from "../desktop/spaceNav";

export const RAIL_ORDER_STORAGE_KEY = "lakex-local-notes-v3.rail-order";

type Listener = () => void;
let cache: DesktopRailZones | null = null;
const listeners = new Set<Listener>();

function storageGet(): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(RAIL_ORDER_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** 读当前两区顺序（同步、稳定引用；损坏/不可用 ⇒ 默认两区）。 */
export function getRailZones(): DesktopRailZones {
  if (cache) return cache;
  let parsed: unknown = null;
  const raw = storageGet();
  if (raw) {
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
  }
  cache = normalizeRailZones(parsed);
  return cache;
}

/** 写两区顺序：归一化后落 localStorage（{ top, bottom }）并通知订阅者（写失败不影响内存态）。 */
export function setRailZones(zones: DesktopRailZones): void {
  const next = normalizeRailZones(zones);
  const changed = !cache || !sameRailZones(cache, next);
  cache = next;
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 存储不可用（隐私模式/配额）：保留内存顺序，本会话仍生效。
  }
  if (changed) for (const listener of listeners) listener();
}

export function subscribeRailZones(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 测试专用：清缓存与订阅（jsdom 里每例重读 localStorage）。 */
export function resetRailOrderStoreForTest(): void {
  cache = null;
  listeners.clear();
}
