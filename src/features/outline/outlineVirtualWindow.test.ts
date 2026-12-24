import { describe, expect, it } from "vitest";
import { OUTLINE_OVERSCAN, OUTLINE_ROW_ESTIMATE, OutlineHeightIndex } from "./outlineVirtualWindow";

describe("OutlineHeightIndex（大纲虚拟窗口）", () => {
  it("从估计高度建立前缀和，窗口只含可见行 + 上下 overscan", () => {
    const index = new OutlineHeightIndex(100);
    expect(index.totalHeight()).toBe(100 * OUTLINE_ROW_ESTIMATE);
    const w = index.window(0, 300);
    expect(w.start).toBe(0);
    expect(w.end).toBe(w.lastVisible + OUTLINE_OVERSCAN + 1);
    expect(w.end).toBeLessThan(30);
    expect(index.window(1000, 300).start).toBeGreaterThan(20);
  });

  it("实测行高只重算变更行之后的前缀和，并返回 firstVisible 之前的变化 delta", () => {
    const index = new OutlineHeightIndex(10);
    const top0 = index.rowTop(5);
    const result = index.measure(new Map([[2, 40], [6, 52]]), 5);
    expect(result.changed).toBe(true);
    expect(result.delta).toBe(14); // 第 2 行在 firstVisible 前：+14
    expect(index.rowTop(5)).toBe(top0 + 14);
    expect(index.rowHeight(6)).toBe(52);
    expect(index.totalHeight()).toBe(top0 + 14 + 26 * 4 + 52);
    expect(index.measure(new Map([[2, 40]]), 5).changed).toBe(false);
  });
});
