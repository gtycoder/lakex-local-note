// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getRailOrder,
  RAIL_ORDER_STORAGE_KEY,
  resetRailOrderStoreForTest,
  setRailOrder,
  subscribeRailOrder,
} from "./railOrderStore";
import { DEFAULT_RAIL_ORDER } from "../desktop/spaceNav";

beforeEach(() => {
  resetRailOrderStoreForTest();
  window.localStorage.clear();
});

describe("活动轨顺序（设备本地存储）", () => {
  it("空存储 / 损坏 JSON ⇒ 默认顺序", () => {
    expect(getRailOrder()).toEqual(DEFAULT_RAIL_ORDER);
    resetRailOrderStoreForTest();
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, "{not json");
    expect(getRailOrder()).toEqual(DEFAULT_RAIL_ORDER);
  });

  it("写入归一化后的平铺数组，重读保持自定义顺序", () => {
    setRailOrder(["diary", "library", "tags", "quick-notes", "ai-writing", "local-files"]);
    const stored = JSON.parse(window.localStorage.getItem(RAIL_ORDER_STORAGE_KEY) ?? "[]");
    expect(stored).toEqual(["diary", "library", "tags", "quick-notes", "ai-writing", "local-files"]);
    resetRailOrderStoreForTest();
    expect(getRailOrder()).toEqual(["diary", "library", "tags", "quick-notes", "ai-writing", "local-files"]);
  });

  it("旧版两区值仍读得回：去掉工具 / 设置后保留一级空间的相对顺序", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify({
      top: ["diary", "resources"],
      bottom: ["library", "trash", "settings", "quick-notes"],
    }));
    resetRailOrderStoreForTest();
    expect(getRailOrder()).toEqual(["diary", "library", "quick-notes", "tags", "ai-writing", "local-files"]);
  });

  it("订阅：顺序真变才通知；同值写入不通知", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRailOrder(listener);
    setRailOrder(["library", "quick-notes", "tags", "ai-writing", "diary", "local-files"]);
    expect(listener).toHaveBeenCalledTimes(1);
    setRailOrder(getRailOrder());
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setRailOrder([...DEFAULT_RAIL_ORDER]);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
