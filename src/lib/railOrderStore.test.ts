// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getRailZones,
  RAIL_ORDER_STORAGE_KEY,
  resetRailOrderStoreForTest,
  setRailZones,
  subscribeRailZones,
} from "./railOrderStore";
import { DEFAULT_RAIL_ZONES } from "../desktop/spaceNav";

beforeEach(() => {
  resetRailOrderStoreForTest();
  window.localStorage.clear();
});

describe("活动轨两区顺序（设备本地存储）", () => {
  it("空存储 / 损坏 JSON ⇒ 默认两区（全部在上区、下区为空）", () => {
    expect(getRailZones()).toEqual(DEFAULT_RAIL_ZONES);
    resetRailOrderStoreForTest();
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, "{not json");
    expect(getRailZones()).toEqual(DEFAULT_RAIL_ZONES);
  });

  it("写入归一化后的 { top, bottom }，重读保留自定义分区与顺序", () => {
    setRailZones({ top: ["diary", "library"], bottom: ["tags", "quick-notes", "ai-writing", "local-files"] });
    const stored = JSON.parse(window.localStorage.getItem(RAIL_ORDER_STORAGE_KEY) ?? "{}");
    expect(stored).toEqual({ top: ["diary", "library"], bottom: ["tags", "quick-notes", "ai-writing", "local-files"] });
    resetRailOrderStoreForTest();
    expect(getRailZones()).toEqual({ top: ["diary", "library"], bottom: ["tags", "quick-notes", "ai-writing", "local-files"] });
  });

  it("旧版平铺数组仍读得回：整体归入上区，保留自定义顺序", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify(["diary", "local-files", "library", "tags", "quick-notes", "ai-writing"]));
    resetRailOrderStoreForTest();
    expect(getRailZones()).toEqual({ top: ["diary", "local-files", "library", "tags", "quick-notes", "ai-writing"], bottom: [] });
  });

  it("旧版两区值仍读得回：保留分区，工具 / 设置 id 丢弃并补缺", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify({
      top: ["diary", "resources"],
      bottom: ["library", "trash", "settings", "quick-notes"],
    }));
    resetRailOrderStoreForTest();
    expect(getRailZones()).toEqual({
      top: ["diary", "tags", "ai-writing", "local-files"],
      bottom: ["library", "quick-notes"],
    });
  });

  it("订阅：分区/顺序真变才通知；同值写入不通知", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRailZones(listener);
    setRailZones({ top: ["library", "quick-notes"], bottom: ["tags", "ai-writing", "diary", "local-files"] });
    expect(listener).toHaveBeenCalledTimes(1);
    setRailZones(getRailZones());
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setRailZones(DEFAULT_RAIL_ZONES);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
