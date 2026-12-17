/**
 * 261217 桌面搜索「空间筛选」纯逻辑（二改）：5 个一级空间，顺序 = 左轨默认顺序；无「全部」tab。
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SEARCH_SPACE,
  SEARCH_SPACES,
  filterBySearchSpace,
  matchesSearchSpace,
  normalizeSearchSpace,
  searchSpaceForWorkspace,
  searchSpaceLabel,
  searchSpaceNoResultHint,
} from "./searchSpace";

const hit = (id: string, kind?: string, matchType?: string) => ({ id, kind, matchType });

describe("搜索空间筛选（纯逻辑，5 个一级空间）", () => {
  it("空间清单 = 小记/知识库/标签/AI 写作/日记（左轨默认顺序）；默认知识库；坏值回落知识库", () => {
    expect(SEARCH_SPACES.map((item) => item.id)).toEqual(["quick", "library", "tags", "ai", "diary"]);
    expect(SEARCH_SPACES.map((item) => item.label)).toEqual(["小记", "知识库", "标签", "AI 写作", "日记"]);
    expect(DEFAULT_SEARCH_SPACE).toBe("library");
    expect(normalizeSearchSpace("diary")).toBe("diary");
    expect(normalizeSearchSpace("unknown")).toBe("library");
    expect(normalizeSearchSpace(null)).toBe("library");
    expect(searchSpaceLabel("ai")).toBe("AI 写作");
  });

  it("从哪个空间打开就默认哪个空间（含标签空间）；无独立空间的回退知识库", () => {
    expect(searchSpaceForWorkspace("quick-notes")).toBe("quick");
    expect(searchSpaceForWorkspace("library")).toBe("library");
    expect(searchSpaceForWorkspace("tags")).toBe("tags");
    expect(searchSpaceForWorkspace("ai-writing")).toBe("ai");
    expect(searchSpaceForWorkspace("diary")).toBe("diary");
    expect(searchSpaceForWorkspace("trash")).toBe("library");
    expect(searchSpaceForWorkspace("resources")).toBe("library");
    expect(searchSpaceForWorkspace(undefined)).toBe("library");
  });

  it("filterBySearchSpace：知识库/小记/日记/AI/标签 各只留自己的命中；标签命中不进其它空间", () => {
    const hits = [hit("n1", "note", "title"), hit("d1", "note", "body"), hit("q1", "quick-note", "body"), hit("a1", "ai-writing", "title"), hit("tg1", "note", "tag")];
    const diary = new Set(["d1"]);
    expect(filterBySearchSpace(hits, "library", diary).map((x) => x.id)).toEqual(["n1"]);
    expect(filterBySearchSpace(hits, "quick", diary).map((x) => x.id)).toEqual(["q1"]);
    expect(filterBySearchSpace(hits, "ai", diary).map((x) => x.id)).toEqual(["a1"]);
    expect(filterBySearchSpace(hits, "diary", diary).map((x) => x.id)).toEqual(["d1"]);
    expect(filterBySearchSpace(hits, "tags", diary).map((x) => x.id)).toEqual(["tg1"]);
    expect(hits).toHaveLength(5);
  });

  it("缺 diaryNoteIds：日记筛选为空（不误当全部），知识库不排除日记条目", () => {
    const hits = [hit("n1"), hit("d1", "note"), hit("q1", "quick-note")];
    expect(filterBySearchSpace(hits, "diary", null)).toEqual([]);
    expect(filterBySearchSpace(hits, "library", null).map((x) => x.id)).toEqual(["n1", "d1"]);
  });

  it("空日记集合 = 日记空间一篇都没有（不当成不过滤）", () => {
    expect(filterBySearchSpace([hit("n1")], "diary", new Set())).toEqual([]);
  });

  it("matchesSearchSpace 与 filterBySearchSpace 同口径", () => {
    const diary = new Set(["d1"]);
    expect(matchesSearchSpace(hit("d1", "note", "title"), "diary", diary)).toBe(true);
    expect(matchesSearchSpace(hit("d1", "note", "title"), "library", diary)).toBe(false);
    expect(matchesSearchSpace(hit("q1", "quick-note"), "quick", diary)).toBe(true);
    expect(matchesSearchSpace(hit("a1", "ai-writing"), "ai", diary)).toBe(true);
    expect(matchesSearchSpace(hit("a1", "ai-writing"), "library", diary)).toBe(false);
    expect(matchesSearchSpace(hit("tg1", "note", "tag"), "tags", diary)).toBe(true);
    expect(matchesSearchSpace(hit("tg1", "note", "tag"), "library", diary)).toBe(false);
  });

  it("无结果引导按空间点名，不再有「搜索全部范围」出口", () => {
    expect(searchSpaceNoResultHint("tags").detail).toContain("标签名");
    expect(searchSpaceNoResultHint("quick").detail).toContain("小记");
    expect(searchSpaceNoResultHint("quick").title).toBe("没有匹配结果");
  });
});
