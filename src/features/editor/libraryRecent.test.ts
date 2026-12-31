import { describe, expect, it } from "vitest";
import {
  LIBRARY_RECENT_KEY,
  MAX_LIBRARY_RECENT,
  addLibraryRecent,
  buildLibraryRecentNotes,
  formatLibraryRecentTime,
  pruneLibraryRecent,
  readLibraryRecent,
  removeLibraryRecent,
  sanitizeLibraryRecent,
  writeLibraryRecent,
  type LibraryRecentEntry,
} from "./libraryRecent";

const memoryStorage = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, String(value)); },
    removeItem: (key: string) => { map.delete(key); },
  };
};

describe("知识库最近打开：记录纯逻辑", () => {
  it("最新在前、同 noteId 去重、最多 8 条；标题快照兜底无标题", () => {
    let entries: LibraryRecentEntry[] = [];
    for (let i = 0; i < 10; i += 1) entries = addLibraryRecent(entries, { noteId: "n" + i, title: "标题" + i }, i + 1);
    expect(entries).toHaveLength(MAX_LIBRARY_RECENT);
    expect(entries[0]).toMatchObject({ noteId: "n9", openedAt: 10 });
    expect(entries[7]).toMatchObject({ noteId: "n2", openedAt: 3 });
    entries = addLibraryRecent(entries, { noteId: "n5", title: "新标题" }, 100);
    expect(entries).toHaveLength(MAX_LIBRARY_RECENT);
    expect(entries[0]).toEqual({ noteId: "n5", title: "新标题", openedAt: 100 });
    expect(entries.filter((entry) => entry.noteId === "n5")).toHaveLength(1);
    expect(addLibraryRecent([], { noteId: "x", title: "  " }, 5)[0].title).toBe("无标题");
    // 无效 noteId 不产生记录。
    expect(addLibraryRecent(entries, { noteId: "" }, 101)).toEqual(entries);
  });

  it("清洗：坏数据跳过、重复去重、按时间倒序、上限 8、缺省标题/时间兜底", () => {
    expect(sanitizeLibraryRecent(null)).toEqual([]);
    expect(sanitizeLibraryRecent("bad")).toEqual([]);
    expect(sanitizeLibraryRecent([
      null,
      { noteId: "a", title: "A", openedAt: 10 },
      { noteId: "a", title: "重复", openedAt: 99 },
      { noteId: "", title: "空", openedAt: 50 },
      { noteId: "b", openedAt: "bad" },
      { noteId: "c", title: "C", openedAt: 30 },
    ])).toEqual([
      { noteId: "c", title: "C", openedAt: 30 },
      { noteId: "a", title: "A", openedAt: 10 },
      { noteId: "b", title: "无标题", openedAt: 0 },
    ]);
    const many = Array.from({ length: 12 }, (_, i) => ({ noteId: "n" + i, title: "t" + i, openedAt: i + 1 }));
    const clean = sanitizeLibraryRecent(many);
    expect(clean).toHaveLength(MAX_LIBRARY_RECENT);
    expect(clean[0].noteId).toBe("n11");
    expect(clean[7].noteId).toBe("n4");
  });

  it("读写设备本地：坏 JSON 安全回落；空表删除键；storage 缺失不抛错", () => {
    const storage = memoryStorage();
    writeLibraryRecent([{ noteId: "a", title: "A", openedAt: 10 }], storage);
    expect(readLibraryRecent(storage)).toEqual([{ noteId: "a", title: "A", openedAt: 10 }]);
    storage.setItem(LIBRARY_RECENT_KEY, "{bad json");
    expect(readLibraryRecent(storage)).toEqual([]);
    writeLibraryRecent([], storage);
    expect(storage.getItem(LIBRARY_RECENT_KEY)).toBeNull();
    expect(readLibraryRecent(null)).toEqual([]);
    expect(() => writeLibraryRecent([{ noteId: "a", title: "A", openedAt: 1 }], null)).not.toThrow();
  });

  it("移除指定记录；裁剪只保留当前活跃文档（无变化返回原数组）", () => {
    const entries: LibraryRecentEntry[] = [
      { noteId: "a", title: "A", openedAt: 3 },
      { noteId: "b", title: "B", openedAt: 2 },
      { noteId: "c", title: "C", openedAt: 1 },
    ];
    expect(removeLibraryRecent(entries, "b").map((e) => e.noteId)).toEqual(["a", "c"]);
    const live = new Set(["a", "c"]);
    const pruned = pruneLibraryRecent(entries, live);
    expect(pruned.map((e) => e.noteId)).toEqual(["a", "c"]);
    expect(pruneLibraryRecent(pruned, live)).toBe(pruned);
    expect(removeLibraryRecent(entries, "missing").map((e) => e.noteId)).toEqual(["a", "b", "c"]);
  });

  it("展示列表：优先当前标题（改名即时生效）、过滤已删/回收站/无效 id、最多 8 条", () => {
    const entries: LibraryRecentEntry[] = [
      { noteId: "a", title: "旧标题A", openedAt: 3 },
      { noteId: "gone", title: "回收站", openedAt: 2 },
      { noteId: "b", title: "旧标题B", openedAt: 1 },
    ];
    const live = new Map([["a", "新标题A"], ["b", ""] ]);
    expect(buildLibraryRecentNotes(entries, live)).toEqual([
      { noteId: "a", title: "新标题A", openedAt: 3 },
      { noteId: "b", title: "无标题", openedAt: 1 },
    ]);
    const many = Array.from({ length: 10 }, (_, i) => ({ noteId: "n" + i, title: "t", openedAt: i }));
    const liveMany = new Map(many.map((e) => [e.noteId, e.title]));
    expect(buildLibraryRecentNotes(many, liveMany)).toHaveLength(MAX_LIBRARY_RECENT);
  });

  it("相对时间：刚刚 / 分钟 / 小时 / 昨天 / 天 / 日期 / 无效值", () => {
    const now = new Date(2026, 11, 31, 12, 0, 0).getTime();
    expect(formatLibraryRecentTime(now - 10_000, now)).toBe("刚刚");
    expect(formatLibraryRecentTime(now - 5 * 60_000, now)).toBe("5 分钟前");
    expect(formatLibraryRecentTime(now - 3 * 3600_000, now)).toBe("3 小时前");
    expect(formatLibraryRecentTime(now - 26 * 3600_000, now)).toBe("昨天");
    expect(formatLibraryRecentTime(now - 3 * 86400_000, now)).toBe("3 天前");
    expect(formatLibraryRecentTime(new Date(2026, 0, 2, 8, 0, 0).getTime(), now)).toBe("2026-01-02");
    expect(formatLibraryRecentTime(0, now)).toBe("");
  });
});
