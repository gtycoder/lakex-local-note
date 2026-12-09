import { describe, expect, it } from "vitest";
import {
  SWIPE_DOWN_ENGAGE_PX,
  SWIPE_DOWN_FLICK_PX,
  SWIPE_DOWN_FLICK_VELOCITY,
  shouldDismissOnRelease,
  shouldEngageSwipeDown,
  swipeDownDragProgress,
  swipeDownThreshold,
  swipeVelocity,
} from "./swipeDownDismiss";

describe("下滑关闭判据（261110 立、261209 补速度）", () => {
  it("只在向下且滚动容器在顶部时接住手势（否则抢列表滚动）", () => {
    expect(shouldEngageSwipeDown(10, 0)).toBe(true);
    expect(shouldEngageSwipeDown(SWIPE_DOWN_ENGAGE_PX, 0)).toBe(false); // 需大于阈值
    expect(shouldEngageSwipeDown(10, 40)).toBe(false); // 列表已滚动
    expect(shouldEngageSwipeDown(-10, 0)).toBe(false); // 向上不接
  });

  it("距离阈值 = min(120, 面板高 × 25%)；高度未知时兜底 96", () => {
    expect(swipeDownThreshold(0)).toBe(96);
    expect(swipeDownThreshold(200)).toBe(50);
    expect(swipeDownThreshold(400)).toBe(100);
    expect(swipeDownThreshold(842)).toBe(120); // 高面板也不再要求拖 210px
    expect(swipeDownThreshold(2000)).toBe(120); // 封顶 120（思源同口径）
  });

  it("慢拖：够距离才关（短距离回弹）", () => {
    expect(shouldDismissOnRelease(99, 400, 0.1)).toBe(false);
    expect(shouldDismissOnRelease(100, 400, 0.1)).toBe(true);
    // 距离阈值随面板高走：同样 60px 在 200 高的面板上已经够，在 842 高的面板上不够
    expect(shouldDismissOnRelease(60, 200, 0)).toBe(true);
    expect(shouldDismissOnRelease(60, 842, 0)).toBe(false);
  });

  it("快甩：位移不大也能关（>20px 且 >0.6px/ms）", () => {
    expect(shouldDismissOnRelease(30, 842, 1.6)).toBe(true);
    expect(shouldDismissOnRelease(30, 842, SWIPE_DOWN_FLICK_VELOCITY)).toBe(false); // 严格大于
    expect(shouldDismissOnRelease(SWIPE_DOWN_FLICK_PX, 842, 3)).toBe(false); // 位移不足 20
    expect(shouldDismissOnRelease(SWIPE_DOWN_FLICK_PX + 1, 842, 0.61)).toBe(true);
    // 向上甩（负速度）永远不因速度关
    expect(shouldDismissOnRelease(30, 842, -2)).toBe(false);
  });

  it("拖动进度 = 位移 / 面板高（0..1，向上/高度未知记 0）", () => {
    expect(swipeDownDragProgress(0, 400)).toBe(0);
    expect(swipeDownDragProgress(200, 400)).toBe(0.5);
    expect(swipeDownDragProgress(600, 400)).toBe(1);
    expect(swipeDownDragProgress(-30, 400)).toBe(0);
    expect(swipeDownDragProgress(120, 0)).toBe(0);
  });

  it("速度 = 最近两次采样的位移 / 时间差；时间没前进记 0", () => {
    expect(swipeVelocity(100, 0, 130, 50)).toBeCloseTo(0.6, 6);
    expect(swipeVelocity(100, 0, 80, 50)).toBeCloseTo(-0.4, 6);
    expect(swipeVelocity(100, 0, 130, 0)).toBe(0);
    expect(swipeVelocity(100, 200, 130, 100)).toBe(0); // 时间倒流（自动化环境的嘈杂输入）
  });
});
