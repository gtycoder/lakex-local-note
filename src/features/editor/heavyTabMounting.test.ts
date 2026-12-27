import { describe, expect, it } from "vitest";
import { HEAVY_TAB_MOUNT_LIMIT, heavyTabKeepIds, shouldMountHeavyTab } from "./heavyTabMounting";

const tabs = ["a", "b", "c", "d", "e", "f", "g"].map((id) => ({ noteId: id, kind: "doc" as const }));

describe("重标签挂载策略", () => {
  it("只保留最近活跃的 5 个标签，其它干净后台标签可休眠", () => {
    const recent = new Map([["a", 1], ["b", 2], ["c", 3], ["d", 4], ["e", 5], ["f", 6], ["g", 7]]);
    const keep = heavyTabKeepIds(tabs, recent);
    expect(HEAVY_TAB_MOUNT_LIMIT).toBe(5);
    expect([...keep].sort()).toEqual(["c", "d", "e", "f", "g"]);
    expect(keep.has("a")).toBe(false);
  });

  it("当前/分屏可见、钉住、dirty、正文缺失强制保留，不受上限影响", () => {
    const keep = heavyTabKeepIds(tabs, new Map());
    const ctx = (overrides: Partial<Parameters<typeof shouldMountHeavyTab>[1]> = {}) => ({
      visible: false, paneVisible: () => false, pinned: new Set<string>(), keepIds: keep, ...overrides,
    });
    const cleanBackground = { noteId: "g", kind: "doc" as const };
    expect(shouldMountHeavyTab(cleanBackground, ctx())).toBe(false);
    expect(shouldMountHeavyTab(cleanBackground, ctx({ visible: true, paneVisible: (id) => id === "g" }))).toBe(true);
    expect(shouldMountHeavyTab(cleanBackground, ctx({ visible: false, paneVisible: (id) => id === "g" }))).toBe(false);
    expect(shouldMountHeavyTab(cleanBackground, ctx({ pinned: new Set(["g"]) }))).toBe(true);
    expect(shouldMountHeavyTab({ ...cleanBackground, dirty: true }, ctx())).toBe(true);
    expect(shouldMountHeavyTab({ ...cleanBackground, bodyMissing: true }, ctx())).toBe(true);
  });

  it("近期集合不占用正文缺失面板名额；同一时间戳按标签顺序稳定", () => {
    const recent = new Map([["a", 10], ["b", 10], ["c", 10], ["d", 10], ["e", 10], ["f", 10]]);
    const keep = heavyTabKeepIds([...tabs.slice(0, 6), { noteId: "missing", kind: "doc" as const, bodyMissing: true }], recent);
    expect([...keep]).toEqual(["a", "b", "c", "d", "e"]);
  });
});