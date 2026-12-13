/** 活动轨顺序：订阅设备本地存储（useRailOrder(). 与 railOrderStore 同一份缓存/订阅）。 */
import { useSyncExternalStore } from "react";
import { getRailOrder, subscribeRailOrder } from "../lib/railOrderStore";
import type { DesktopRailItemId } from "../desktop/spaceNav";

export function useRailOrder(): readonly DesktopRailItemId[] {
  return useSyncExternalStore(subscribeRailOrder, getRailOrder, getRailOrder);
}
