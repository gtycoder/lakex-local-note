import { describe, expect, it } from "vitest";
import { SIDEBAR_CORRIDOR_SELECTORS, isInSidebarCorridor } from "./sidebarCorridor";

/**
 * 261213：目录浮层「走廊」判据 = 活动轨 + 目录面板（旧 .edge-hotzone 已随左缘把手删除）。
 * 活动轨必须留在走廊里：整条轨就是召唤区，指针从面板移回轨上时浮层不能自己收起。
 */
describe("目录浮层走廊判据", () => {
  it("只认活动轨与目录面板；不再包含已删除的 edge-hotzone", () => {
    expect(SIDEBAR_CORRIDOR_SELECTORS).toEqual([".activity-rail", ".sidebar"]);
  });

  it("任一命中即算在走廊内（并集语义）", () => {
    expect(isInSidebarCorridor([false, false])).toBe(false);
    expect(isInSidebarCorridor([true, false])).toBe(true);
    expect(isInSidebarCorridor([false, true])).toBe(true);
  });
});
