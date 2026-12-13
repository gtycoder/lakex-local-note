// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getRailZones,
  RAIL_ORDER_STORAGE_KEY,
  resetRailOrderStoreForTest,
  setRailZones,
  subscribeRailZones,
} from "./railOrderStore";
import { DEFAULT_RAIL_ZONES, DEFAULT_RAIL_ORDER, normalizeRailZones } from "../desktop/spaceNav";

beforeEach(() => {
  resetRailOrderStoreForTest();
  window.localStorage.clear();
});

describe("活动轨两区顺序（设备本地存储）", () => {
  it("空存储 ⇒ 默认两区；损坏 JSON ⇒ 回落默认", () => {
    expect(getRailZones()).toEqual(DEFAULT_RAIL_ZONES);
    resetRailOrderStoreForTest();
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, "{not json");
    expect(getRailZones()).toEqual(DEFAULT_RAIL_ZONES);
  });

  it("写入归一化后落盘（top/bottom），重读保持自定义分区", () => {
    setRailZones({ top: ["settings", "trash"], bottom: ["library", "quick-notes", "tags", "ai-writing", "diary", "resources"] });
    const stored = JSON.parse(window.localStorage.getItem(RAIL_ORDER_STORAGE_KEY) ?? "{}");
    expect(stored.top.slice(0, 2)).toEqual(["settings", "trash"]);
    expect(stored.bottom[0]).toBe("library");
    resetRailOrderStoreForTest();
    expect(getRailZones().top.slice(0, 2)).toEqual(["settings", "trash"]);
  });

  it("兼容旧单数组值：按默认上区长度切成两段", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify(DEFAULT_RAIL_ORDER));
    resetRailOrderStoreForTest();
    expect(getRailZones()).toEqual(DEFAULT_RAIL_ZONES);
  });

  it("订阅：两区真变才通知；同值写入不通知", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRailZones(listener);
    setRailZones(normalizeRailZones({ top: ["settings"], bottom: [] }));
    expect(listener).toHaveBeenCalledTimes(1);
    setRailZones(getRailZones());
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setRailZones(DEFAULT_RAIL_ZONES);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
