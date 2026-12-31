/** 本地文件「最近打开」纯逻辑（F6）：最多 8 条、去重、路径解析、失效判定、相对时间。 */
import { describe, expect, it } from "vitest";
import {
  addRecentEntry,
  formatRelativeTime,
  MAX_LOCAL_MARKDOWN_RECENT,
  readRecentEntries,
  relativePathInside,
  removeRecentEntry,
  renameRecentEntry,
  resolveRecentEntry,
  sanitizeRecentEntries,
  writeRecentEntries,
  type LocalMarkdownRecentEntry,
} from "./recent";

const memoryStorage = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, String(value)); },
    removeItem: (key: string) => { map.delete(key); },
  };
};

describe("最近打开记录", () => {
  it("最新在前、同 kind + 路径去重、最多 8 条", () => {
    let entries: LocalMarkdownRecentEntry[] = [];
    for (let i = 0; i < 10; i += 1) entries = addRecentEntry(entries, { kind: "file", path: "/tmp/a" + i + ".md", name: "a" + i + ".md" }, i + 1);
    expect(entries).toHaveLength(MAX_LOCAL_MARKDOWN_RECENT);
    expect(entries[0].path).toBe("/tmp/a9.md");
    expect(entries[7].path).toBe("/tmp/a2.md");
    entries = addRecentEntry(entries, { kind: "file", path: "/tmp/a5.md", name: "a5.md" }, 100);
    expect(entries).toHaveLength(MAX_LOCAL_MARKDOWN_RECENT);
    expect(entries[0]).toMatchObject({ path: "/tmp/a5.md", openedAt: 100 });
    expect(entries.filter((entry) => entry.path === "/tmp/a5.md")).toHaveLength(1);
    // 目录与文件同名路径不互相去重。
    const mixed = addRecentEntry(entries, { kind: "directory", path: "/tmp/a5.md", name: "a5.md" }, 101);
    expect(mixed.filter((entry) => entry.path === "/tmp/a5.md")).toHaveLength(2);
  });

  it("读写 localStorage：坏数据清洗、清空即删除键", () => {
    const storage = memoryStorage();
    writeRecentEntries([{ kind: "file", path: "/tmp/a.md", name: "a.md", openedAt: 10 }], storage);
    expect(readRecentEntries(storage)).toEqual([{ kind: "file", path: "/tmp/a.md", name: "a.md", openedAt: 10 }]);
    storage.setItem("lakex.localMarkdown.recent", "{bad json");
    expect(readRecentEntries(storage)).toEqual([]);
    expect(sanitizeRecentEntries([{ kind: "x", path: "/a" }, { kind: "file", path: "/b.md" }])).toEqual([
      { kind: "file", path: "/b.md", name: "b.md", openedAt: 0 },
    ]);
    writeRecentEntries([], storage);
    expect(storage.getItem("lakex.localMarkdown.recent")).toBeNull();
  });

  it("移除 / 重命名记录", () => {
    const entries: LocalMarkdownRecentEntry[] = [
      { kind: "file", path: "/tmp/a.md", name: "a.md", openedAt: 2 },
      { kind: "directory", path: "/tmp", name: "tmp", openedAt: 1 },
    ];
    expect(removeRecentEntry(entries, { kind: "file", path: "/tmp/a.md" })).toEqual([entries[1]]);
    expect(renameRecentEntry(entries, "/tmp/a.md", "/tmp/b.md", "b.md")[0]).toMatchObject({ path: "/tmp/b.md", name: "b.md" });
  });

  it("相对路径匹配与失效判定（不读正文）：目录文件 / 历史打开 / 目录", () => {
    expect(relativePathInside("/tmp/vault", "/tmp/vault/sub/a.md")).toBe("sub/a.md");
    expect(relativePathInside("/tmp/vault", "/tmp/vault-other/a.md")).toBeNull();
    expect(relativePathInside("/tmp/vault/", "/tmp/vault/a.md")).toBe("a.md");
    const state = {
      directories: [{ id: "dir1", name: "vault", path: "/tmp/vault", addedAt: 1 }],
      tempFiles: [{ id: "tmp1", name: "loose.md", path: "/tmp/loose.md", addedAt: 2 }],
    };
    const trees = { dir1: [{ name: "a.md", relPath: "a.md", type: "file" as const }] };
    expect(resolveRecentEntry({ kind: "directory", path: "/tmp/vault", name: "vault", openedAt: 1 }, state, trees)).toMatchObject({ status: "valid", kind: "directory", directoryId: "dir1" });
    expect(resolveRecentEntry({ kind: "file", path: "/tmp/vault/a.md", name: "a.md", openedAt: 1 }, state, trees)).toMatchObject({ status: "valid", kind: "file", directoryId: "dir1", relPath: "a.md" });
    expect(resolveRecentEntry({ kind: "file", path: "/tmp/vault/deleted.md", name: "deleted.md", openedAt: 1 }, state, trees)).toMatchObject({ status: "invalid", reason: "file-missing" });
    expect(resolveRecentEntry({ kind: "file", path: "/tmp/loose.md", name: "loose.md", openedAt: 1 }, state, trees)).toMatchObject({ status: "valid", kind: "temp", tempFileId: "tmp1" });
    expect(resolveRecentEntry({ kind: "file", path: "/tmp/other.md", name: "other.md", openedAt: 1 }, state, trees)).toMatchObject({ status: "invalid", reason: "not-registered" });
    expect(resolveRecentEntry({ kind: "directory", path: "/tmp/removed", name: "removed", openedAt: 1 }, state, trees)).toMatchObject({ status: "invalid", reason: "not-registered" });
  });

  it("相对时间：刚刚 / 分钟 / 小时 / 昨天 / 天 / 日期", () => {
    const now = new Date(2026, 11, 31, 12, 0, 0).getTime();
    expect(formatRelativeTime(now - 10_000, now)).toBe("刚刚");
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe("5 分钟前");
    expect(formatRelativeTime(now - 3 * 3600_000, now)).toBe("3 小时前");
    expect(formatRelativeTime(now - 26 * 3600_000, now)).toBe("昨天");
    expect(formatRelativeTime(now - 3 * 86400_000, now)).toBe("3 天前");
    expect(formatRelativeTime(new Date(2026, 0, 2, 8, 0, 0).getTime(), now)).toBe("2026-01-02");
    expect(formatRelativeTime(0, now)).toBe("");
  });
});
