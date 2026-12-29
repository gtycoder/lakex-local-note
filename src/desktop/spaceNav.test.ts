import { describe, expect, it } from "vitest";
import {
  DEFAULT_RAIL_ORDER,
  DESKTOP_PRIMARY_NAV,
  DESKTOP_RAIL_ITEMS,
  moveRailItem,
  normalizeRailOrder,
  sameRailOrder,
} from "./spaceNav";

describe("活动轨顺序（单一来源）", () => {
  it("默认 = 五个核心一级空间 + 本地文件（桌面附加空间，末尾、无快捷键）", () => {
    expect(DEFAULT_RAIL_ORDER).toEqual(["quick-notes", "library", "tags", "ai-writing", "diary", "local-files"]);
    expect(DESKTOP_RAIL_ITEMS.map((item) => item.label)).toEqual(["小记", "知识库", "标签", "AI 写作", "日记", "本地文件"]);
    expect(DESKTOP_PRIMARY_NAV.map((item) => item.id)).toEqual(["quick-notes", "library", "tags", "ai-writing", "diary"]);
    expect(DESKTOP_RAIL_ITEMS.find((item) => item.id === "local-files")?.hint).toBeUndefined();
    expect(DEFAULT_RAIL_ORDER).not.toContain("resources");
    expect(DEFAULT_RAIL_ORDER).not.toContain("trash");
    expect(DEFAULT_RAIL_ORDER).not.toContain("settings");
  });

  it("normalizeRailOrder：未知 / 重复 / 旧工具 id 丢弃，缺失按默认顺序补回；坏值回落默认", () => {
    expect(normalizeRailOrder(undefined)).toEqual(DEFAULT_RAIL_ORDER);
    expect(normalizeRailOrder("nope")).toEqual(DEFAULT_RAIL_ORDER);
    expect(normalizeRailOrder(["library", "library", "resources", "trash", "settings", 42, "unknown"])).toEqual([
      "library", "quick-notes", "tags", "ai-writing", "diary", "local-files",
    ]);
    // 旧版只存了五个核心空间：本地文件按默认顺序补到末尾。
    expect(normalizeRailOrder(["diary", "library", "quick-notes", "tags", "ai-writing"])).toEqual([
      "diary", "library", "quick-notes", "tags", "ai-writing", "local-files",
    ]);
  });

  it("旧版两区形状 { top, bottom }：按 top → bottom 取一级空间，缺的补默认项", () => {
    expect(normalizeRailOrder({ top: ["diary", "resources"], bottom: ["library", "trash", "settings", "quick-notes"] })).toEqual([
      "diary", "library", "quick-notes", "tags", "ai-writing", "local-files",
    ]);
    expect(normalizeRailOrder({ top: ["library"], bottom: [] })).toEqual(["library", "quick-notes", "tags", "ai-writing", "diary", "local-files"]);
  });

  it("moveRailItem：前移 / 后移 / 移到末尾；不改入参", () => {
    const order = [...DEFAULT_RAIL_ORDER];
    expect(moveRailItem(order, "tags", "library")).toEqual(["quick-notes", "tags", "library", "ai-writing", "diary", "local-files"]);
    expect(moveRailItem(order, "quick-notes", null)).toEqual(["library", "tags", "ai-writing", "diary", "local-files", "quick-notes"]);
    expect(order).toEqual(DEFAULT_RAIL_ORDER);
  });

  it("sameRailOrder 基础语义", () => {
    const order = [...DESKTOP_RAIL_ITEMS.map((item) => item.id)];
    expect(sameRailOrder(order, normalizeRailOrder(order))).toBe(true);
    expect(sameRailOrder(order, moveRailItem(order, "diary", "library"))).toBe(false);
  });
});
