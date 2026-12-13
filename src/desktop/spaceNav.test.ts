import { describe, expect, it } from "vitest";
import {
  DEFAULT_RAIL_ORDER,
  DESKTOP_PRIMARY_NAV,
  DESKTOP_RAIL_ITEMS,
  moveRailItem,
  normalizeRailOrder,
} from "./spaceNav";

describe("活动轨元素/顺序（单一来源）", () => {
  it("默认顺序 = 五个一级空间 → 回收站 → 资源 → 设置", () => {
    expect(DEFAULT_RAIL_ORDER).toEqual([
      "library", "quick-notes", "tags", "ai-writing", "diary", "trash", "resources", "settings",
    ]);
    expect(DESKTOP_RAIL_ITEMS.map((item) => item.label)).toEqual([
      "知识库", "小记", "标签", "AI 写作", "日记", "回收站", "资源", "偏好设置",
    ]);
    // 一级空间数组仍是快捷键/过滤器共同的判据来源（顺序 = ⌘1–5）。
    expect(DESKTOP_PRIMARY_NAV.map((item) => item.id)).toEqual(["library", "quick-notes", "tags", "ai-writing", "diary"]);
  });

  it("normalizeRailOrder：未知 id 丢弃、重复去掉、缺失按默认顺序补回、坏值回落默认", () => {
    expect(normalizeRailOrder(undefined)).toEqual([...DEFAULT_RAIL_ORDER]);
    expect(normalizeRailOrder("nope")).toEqual([...DEFAULT_RAIL_ORDER]);
    expect(normalizeRailOrder([42, "library", "library", "unknown"])).toEqual([...DEFAULT_RAIL_ORDER]);
    expect(normalizeRailOrder(["settings", "trash"])).toEqual(["settings", "trash", "library", "quick-notes", "tags", "ai-writing", "diary", "resources"]);
  });

  it("moveRailItem：插到锚点前 / 末尾；未知项原样返回", () => {
    const order = [...DEFAULT_RAIL_ORDER];
    expect(moveRailItem(order, "settings", "library").slice(0, 2)).toEqual(["settings", "library"]);
    expect(moveRailItem(order, "library", null).at(-1)).toBe("library");
    expect(moveRailItem(order, "unknown" as never, null)).toEqual(order);
    // 不改入参（纯函数）。
    expect(order[0]).toBe("library");
  });
});
