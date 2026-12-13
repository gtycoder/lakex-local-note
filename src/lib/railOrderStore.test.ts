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
  it("空存储 ⇒ 默认顺序；损坏 JSON ⇒ 回落默认", () => {
    expect(getRailOrder()).toEqual([...DEFAULT_RAIL_ORDER]);
    resetRailOrderStoreForTest();
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, "{not json");
    expect(getRailOrder()).toEqual([...DEFAULT_RAIL_ORDER]);
  });

  it("写入归一化后落盘，重读（清缓存）保持自定义顺序", () => {
    setRailOrder(["settings", "library", "trash"]);
    expect(JSON.parse(window.localStorage.getItem(RAIL_ORDER_STORAGE_KEY) ?? "[]")).toEqual([
      "settings", "library", "trash", "quick-notes", "tags", "ai-writing", "diary", "resources",
    ]);
    resetRailOrderStoreForTest();
    expect(getRailOrder().slice(0, 3)).toEqual(["settings", "library", "trash"]);
  });

  it("订阅：顺序真变才通知；同值写入不通知", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRailOrder(listener);
    setRailOrder(["settings", ...DEFAULT_RAIL_ORDER.filter((id) => id !== "settings")]);
    expect(listener).toHaveBeenCalledTimes(1);
    setRailOrder(getRailOrder());
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setRailOrder(["library"]);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
