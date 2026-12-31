import { describe, expect, it } from "vitest";
import { isQuickNoteOnThisDay, pickRandomQuickNote, quickNoteDateGroup, quickNoteTimelineGroup } from "./quickNoteDateGroups";

const iso = (y: number, m: number, d: number, h = 10): string => new Date(y, m - 1, d, h).toISOString();
// 2026-12-31 是周四；本周从周一 12-28 起算。
const NOW = new Date(2026, 11, 31, 15, 0, 0);

describe("时间线日期分段（Q8）", () => {
  it("按本地日历分 今天 / 昨天 / 本周 / 更早", () => {
    expect(quickNoteDateGroup(iso(2026, 12, 31, 8), NOW)).toEqual({ key: "today", label: "今天" });
    expect(quickNoteDateGroup(iso(2026, 12, 30), NOW)).toEqual({ key: "yesterday", label: "昨天" });
    expect(quickNoteDateGroup(iso(2026, 12, 29), NOW)).toEqual({ key: "thisWeek", label: "本周" });
    expect(quickNoteDateGroup(iso(2026, 12, 28), NOW)).toEqual({ key: "thisWeek", label: "本周" });
    expect(quickNoteDateGroup(iso(2026, 12, 27), NOW)).toEqual({ key: "earlier", label: "更早" });
    expect(quickNoteDateGroup("not-a-date", NOW)).toEqual({ key: "earlier", label: "更早" });
  });

  it("周一当天：昨天（周日）优先于本周起点，不被算进更早", () => {
    const monday = new Date(2026, 11, 28, 9, 0, 0);
    expect(quickNoteDateGroup(iso(2026, 12, 27), monday)).toEqual({ key: "yesterday", label: "昨天" });
    expect(quickNoteDateGroup(iso(2026, 12, 26), monday)).toEqual({ key: "earlier", label: "更早" });
  });

  it("时间线分组：置顶单独成组；其余按当前排序口径的时间字段（更新 / 创建）", () => {
    const item = { id: "q1", createdAt: iso(2026, 12, 20), updatedAt: iso(2026, 12, 31, 9) };
    const pinned = new Set(["q1"]);
    expect(quickNoteTimelineGroup(item, "recent", pinned, NOW)).toEqual({ key: "pinned", label: "置顶" });
    expect(quickNoteTimelineGroup(item, "recent", new Set(), NOW)).toEqual({ key: "today", label: "今天" });
    expect(quickNoteTimelineGroup(item, "createdNew", new Set(), NOW)).toEqual({ key: "earlier", label: "更早" });
  });
});

describe("回顾入口（Q10）", () => {
  it("那年今日：创建时间同月同日且早于今年（纯本地过滤）", () => {
    expect(isQuickNoteOnThisDay(iso(2025, 12, 31), NOW)).toBe(true);
    expect(isQuickNoteOnThisDay(iso(2024, 12, 31, 23), NOW)).toBe(true);
    expect(isQuickNoteOnThisDay(iso(2026, 12, 31), NOW)).toBe(false);
    expect(isQuickNoteOnThisDay(iso(2025, 12, 30), NOW)).toBe(false);
    expect(isQuickNoteOnThisDay("bad", NOW)).toBe(false);
  });

  it("随机回顾：空集返回 null；random 可注入并夹在合法下标内", () => {
    expect(pickRandomQuickNote([])).toBeNull();
    expect(pickRandomQuickNote(["a", "b", "c"], () => 0)).toBe("a");
    expect(pickRandomQuickNote(["a", "b", "c"], () => 0.5)).toBe("b");
    expect(pickRandomQuickNote(["a", "b", "c"], () => 0.99)).toBe("c");
    expect(pickRandomQuickNote(["a", "b", "c"], () => 1)).toBe("c");
  });
});
