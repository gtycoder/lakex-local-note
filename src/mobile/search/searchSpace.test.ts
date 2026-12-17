import { describe, expect, it } from "vitest";
import { SEARCH_SPACES, defaultSearchSpaceForTab, matchesSearchSpace, normalizeSearchSpace, searchSpaceLabel } from "./searchSpace";

describe("261217 移动端搜索空间筛选（二改：只留 5 个一级空间）", () => {
  it("空间选项 = 5 个一级空间，顺序 = 小记/知识库/标签/AI 写作/日记（小记最左）", () => {
    expect(SEARCH_SPACES.map((s) => s.id)).toEqual(["quick", "library", "tags", "ai", "diary"]);
    expect(SEARCH_SPACES.map((s) => s.label)).toEqual(["小记", "知识库", "标签", "AI 写作", "日记"]);
  });
  it("从哪个空间进去默认哪个空间（含标签）", () => {
    expect(defaultSearchSpaceForTab("library")).toBe("library");
    expect(defaultSearchSpaceForTab("quick")).toBe("quick");
    expect(defaultSearchSpaceForTab("tags")).toBe("tags");
    expect(defaultSearchSpaceForTab("ai")).toBe("ai");
    expect(defaultSearchSpaceForTab("diary")).toBe("diary");
    expect(defaultSearchSpaceForTab(null)).toBe("library");
  });
  it("知识库排除日记与小记；日记只留 diary ids；AI 只留 ai-writing；标签只留带 matchedTags 的", () => {
    const diary = new Set(["d1"]);
    const hits = [{ id: "n1", kind: "note" }, { id: "d1", kind: "note" }, { id: "q1", kind: "quick-note" }, { id: "a1", kind: "ai-writing" }, { id: "t1", kind: "note", matchedTags: ["灵感"] }];
    expect(hits.filter((h) => matchesSearchSpace(h, "library", diary)).map((h) => h.id)).toEqual(["n1"]);
    expect(hits.filter((h) => matchesSearchSpace(h, "diary", diary)).map((h) => h.id)).toEqual(["d1"]);
    expect(hits.filter((h) => matchesSearchSpace(h, "quick", diary)).map((h) => h.id)).toEqual(["q1"]);
    expect(hits.filter((h) => matchesSearchSpace(h, "ai", diary)).map((h) => h.id)).toEqual(["a1"]);
    expect(hits.filter((h) => matchesSearchSpace(h, "tags", diary)).map((h) => h.id)).toEqual(["t1"]);
  });
  it("坏值回落知识库，label 兜底", () => {
    expect(normalizeSearchSpace("bogus")).toBe("library");
    expect(searchSpaceLabel("ai")).toBe("AI 写作");
  });
});
