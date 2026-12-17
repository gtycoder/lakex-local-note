import { describe, expect, it } from "vitest";
import { planTrashClear, trashDaysUntilPurge } from "./trashPolicy.js";

describe("trashDaysUntilPurge（C1 共享纯函数）", () => {
  const DAY = 24 * 3600 * 1000;

  it("null/非法输入 → null（不显示）", () => {
    expect(trashDaysUntilPurge(null, 60)).toBeNull();
    expect(trashDaysUntilPurge("", 60)).toBeNull();
    expect(trashDaysUntilPurge("bad-date", 60)).toBeNull();
  });

  it("trashAutoPurgeDays<=0（关闭）→ null", () => {
    const deletedAt = new Date(Date.now() - 3 * DAY).toISOString();
    expect(trashDaysUntilPurge(deletedAt, 0)).toBeNull();
    expect(trashDaysUntilPurge(deletedAt, -1)).toBeNull();
  });

  it("普通窗口：剩余天数向上取整", () => {
    const deletedAt = new Date(Date.now() - 10 * DAY).toISOString();
    expect(trashDaysUntilPurge(deletedAt, 60)).toBe(50);
  });

  it("临近到期：≤7 天返回小值（UI 据此标黄）", () => {
    const deletedAt = new Date(Date.now() - 55 * DAY).toISOString();
    const days = trashDaysUntilPurge(deletedAt, 60) as number;
    expect(days).toBeGreaterThan(0);
    expect(days).toBeLessThanOrEqual(7);
  });

  it("已过到期 → 0（不再显示天数，实际由自动过期处理）", () => {
    const deletedAt = new Date(Date.now() - 61 * DAY).toISOString();
    expect(trashDaysUntilPurge(deletedAt, 60)).toBe(0);
  });
});


describe("planTrashClear（两端共用的已确认快照）", () => {
  it("只规划确认快照内的分区根节点，并把当前分区集合与确认集合分开", () => {
    const rows = [
      { id: "root", parentId: null, fromDiary: false },
      { id: "child", parentId: "root", fromDiary: false },
      { id: "late-root", parentId: null, fromDiary: false },
      { id: "diary", parentId: null, fromDiary: true },
    ];
    const plan = planTrashClear(rows, "docs", ["root", "child", "diary"]);
    expect(plan.roots.map((row) => row.id)).toEqual(["root"]);
    expect([...plan.scopeIds].sort()).toEqual(["child", "late-root", "root"]);
  });

  it("确认后父节点不在快照时，当前仍命中的子节点可作为独立根规划", () => {
    const rows = [
      { id: "child", parentId: "root", fromDiary: false },
      { id: "root", parentId: null, fromDiary: false },
    ];
    expect(planTrashClear(rows, "docs", ["child"]).roots.map((row) => row.id)).toEqual(["child"]);
  });
});
