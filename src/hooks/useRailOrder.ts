/** 活动轨上下两区顺序：订阅设备本地存储（useRailZones 与 railOrderStore 同一份缓存/订阅）。 */
import { useSyncExternalStore } from "react";
import { getRailZones, subscribeRailZones } from "../lib/railOrderStore";
import type { DesktopRailZones } from "../desktop/spaceNav";

export function useRailZones(): DesktopRailZones {
  return useSyncExternalStore(subscribeRailZones, getRailZones, getRailZones);
}
