import { describe, expect, it } from "vitest";
import {
  DEFAULT_RAIL_ORDER,
  DEFAULT_RAIL_ZONES,
  DESKTOP_PRIMARY_NAV,
  DESKTOP_RAIL_ITEMS,
  moveRailItemInZones,
  normalizeRailZones,
  railZoneOf,
  removeRailItem,
  sameRailZones,
} from "./spaceNav";

describe("活动轨两区/顺序（单一来源）", () => {
  it("默认：五个核心一级空间 + 本地文件全部在上区，下区为空", () => {
    expect(DEFAULT_RAIL_ORDER).toEqual(["quick-notes", "library", "tags", "ai-writing", "diary", "local-files"]);
    expect(DEFAULT_RAIL_ZONES).toEqual({ top: [...DEFAULT_RAIL_ORDER], bottom: [] });
    expect(DESKTOP_RAIL_ITEMS.map((item) => item.label)).toEqual(["小记", "知识库", "标签", "AI 写作", "日记", "本地文件"]);
    expect(DESKTOP_PRIMARY_NAV.map((item) => item.id)).toEqual(["quick-notes", "library", "tags", "ai-writing", "diary"]);
    expect(DESKTOP_RAIL_ITEMS.find((item) => item.id === "local-files")?.hint).toBeUndefined();
    expect(DEFAULT_RAIL_ORDER).not.toContain("resources");
    expect(DEFAULT_RAIL_ORDER).not.toContain("trash");
    expect(DEFAULT_RAIL_ORDER).not.toContain("settings");
  });

  it("normalizeRailZones：未知/重复/旧工具 id 丢弃，缺失按默认顺序补回上区；坏值回落默认两区", () => {
    expect(normalizeRailZones(undefined)).toEqual(DEFAULT_RAIL_ZONES);
    expect(normalizeRailZones("nope")).toEqual(DEFAULT_RAIL_ZONES);
    expect(normalizeRailZones({ top: [42, "library", "library", "unknown"], bottom: ["trash"] })).toEqual({
      top: ["library", "quick-notes", "tags", "ai-writing", "diary", "local-files"],
      bottom: [],
    });
  });

  it("旧平铺数组：保留当前顺序并整体归入上区（不移到底部）", () => {
    expect(normalizeRailZones(["diary", "local-files", "library", "tags", "quick-notes", "ai-writing"])).toEqual({
      top: ["diary", "local-files", "library", "tags", "quick-notes", "ai-writing"],
      bottom: [],
    });
    // 旧版只存了五个核心空间：本地文件按默认顺序补到上区末尾。
    expect(normalizeRailZones(["diary", "library", "quick-notes", "tags", "ai-writing"])).toEqual({
      top: ["diary", "library", "quick-notes", "tags", "ai-writing", "local-files"],
      bottom: [],
    });
  });

  it("旧两区对象：保留分区并去掉工具/设置 id", () => {
    expect(normalizeRailZones({ top: ["diary", "resources"], bottom: ["library", "trash", "settings", "quick-notes"] })).toEqual({
      top: ["diary", "tags", "ai-writing", "local-files"],
      bottom: ["library", "quick-notes"],
    });
    expect(normalizeRailZones({ top: ["library"], bottom: [] })).toEqual({
      top: ["library", "quick-notes", "tags", "ai-writing", "diary", "local-files"],
      bottom: [],
    });
  });

  it("moveRailItemInZones：区内换位 / 跨区移动 / 移动到末尾；不改入参", () => {
    const zones = { top: [...DEFAULT_RAIL_ZONES.top], bottom: [] as typeof DEFAULT_RAIL_ZONES.top };
    const within = moveRailItemInZones(zones, "tags", "top", "library");
    expect(within.top.slice(0, 3)).toEqual(["quick-notes", "tags", "library"]);
    const across = moveRailItemInZones(zones, "library", "bottom", null);
    expect(across.top).not.toContain("library");
    expect(across.bottom).toEqual(["library"]);
    const toBottomFirst = moveRailItemInZones(across, "diary", "bottom", "library");
    expect(toBottomFirst.bottom).toEqual(["diary", "library"]);
    const toEnd = moveRailItemInZones({ top: ["quick-notes"], bottom: ["library"] }, "quick-notes", "bottom", "library");
    expect(toEnd).toEqual({ top: [], bottom: ["quick-notes", "library"] });
    const back = moveRailItemInZones(across, "library", "top", "quick-notes");
    expect(back.top.slice(0, 2)).toEqual(["library", "quick-notes"]);
    expect(back.bottom).toEqual([]);
    expect(railZoneOf(across, "library")).toBe("bottom");
    expect(railZoneOf(zones, "library")).toBe("top");
    expect(railZoneOf(zones, "trash" as never)).toBeNull();
    // 纯函数：入参不变。
    expect(zones.top[0]).toBe("quick-notes");
    expect(zones.bottom).toEqual([]);
  });

  it("removeRailItem / sameRailZones 基础语义", () => {
    const zones = normalizeRailZones({ top: ["quick-notes"], bottom: ["library", "diary"] });
    expect(removeRailItem(zones, "library").bottom).toEqual(["diary"]);
    expect(removeRailItem(zones, "quick-notes").top).toEqual(["tags", "ai-writing", "local-files"]);
    expect(sameRailZones(zones, normalizeRailZones(zones))).toBe(true);
    expect(sameRailZones(zones, moveRailItemInZones(zones, "diary", "top", null))).toBe(false);
    expect(sameRailZones(DEFAULT_RAIL_ZONES, { top: [...DEFAULT_RAIL_ORDER], bottom: [] })).toBe(true);
  });
});
