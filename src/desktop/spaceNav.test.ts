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
  it("默认：上区 = 五个一级空间；下区 = 设置 / 回收站 / 资源", () => {
    expect(DEFAULT_RAIL_ZONES.top).toEqual(["library", "quick-notes", "tags", "ai-writing", "diary"]);
    expect(DEFAULT_RAIL_ZONES.bottom).toEqual(["settings", "trash", "resources"]);
    expect(DEFAULT_RAIL_ORDER).toEqual([...DEFAULT_RAIL_ZONES.top, ...DEFAULT_RAIL_ZONES.bottom]);
    expect(DESKTOP_RAIL_ITEMS.map((item) => item.label)).toEqual([
      "知识库", "小记", "标签", "AI 写作", "日记", "回收站", "资源", "偏好设置",
    ]);
    expect(DESKTOP_PRIMARY_NAV.map((item) => item.id)).toEqual(["library", "quick-notes", "tags", "ai-writing", "diary"]);
  });

  it("normalizeRailZones：未知/重复丢弃、缺失按默认分区补回；坏值回落默认两区", () => {
    expect(normalizeRailZones(undefined)).toEqual(DEFAULT_RAIL_ZONES);
    expect(normalizeRailZones("nope")).toEqual(DEFAULT_RAIL_ZONES);
    expect(normalizeRailZones({ top: [42, "library", "library", "unknown"], bottom: ["trash"] })).toEqual({
      top: [...DEFAULT_RAIL_ZONES.top],
      bottom: ["trash", "settings", "resources"],
    });
  });

  it("兼容旧单数组值：按默认上区长度切成两段", () => {
    const legacy = ["settings", "trash", "library", "tags", "diary", "quick-notes", "ai-writing", "resources"];
    const zones = normalizeRailZones(legacy);
    expect(zones.top).toEqual(["settings", "trash", "library", "tags", "diary"]);
    expect(zones.bottom).toEqual(["quick-notes", "ai-writing", "resources"]);
  });

  it("moveRailItemInZones：区内换位 / 跨区移动 / 移动到末尾；不改入参", () => {
    const zones = { top: [...DEFAULT_RAIL_ZONES.top], bottom: [...DEFAULT_RAIL_ZONES.bottom] };
    const within = moveRailItemInZones(zones, "tags", "top", "library");
    expect(within.top.slice(0, 2)).toEqual(["tags", "library"]);
    const across = moveRailItemInZones(zones, "library", "bottom", "trash");
    expect(across.top).not.toContain("library");
    expect(across.bottom).toEqual(["settings", "library", "trash", "resources"]);
    const toEnd = moveRailItemInZones(zones, "quick-notes", "bottom", null);
    expect(toEnd.bottom.at(-1)).toBe("quick-notes");
    expect(railZoneOf(across, "library")).toBe("bottom");
    expect(railZoneOf(zones, "library")).toBe("top");
    // 纯函数：入参不变。
    expect(zones.top[0]).toBe("library");
  });

  it("removeRailItem / sameRailZones 基础语义", () => {
    const zones = normalizeRailZones(DEFAULT_RAIL_ZONES);
    expect(removeRailItem(zones, "trash").bottom).toEqual(["settings", "resources"]);
    expect(sameRailZones(zones, normalizeRailZones(zones))).toBe(true);
    expect(sameRailZones(zones, moveRailItemInZones(zones, "settings", "top", null))).toBe(false);
  });
});
