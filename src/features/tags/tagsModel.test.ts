import { describe, expect, it } from "vitest";
import {
  buildTagAggregate,
  buildTagAggregateForTags,
  buildTagDirectory,
  documentCountByTag,
  filterTagDirectory,
  formatTagUpdatedTime,
  isTagUnused,
  normalizedTagName,
  normalizeDocumentTagLinks,
  quickNoteCountByTag,
  recentTagAggregateItems,
  sortTagDirectory,
  tagAssociationCount,
  tagIdsOfAggregateItem,
} from "./tagsModel";
import type { NoteSummary, QuickNoteListSummary, QuickNoteTag } from "../../lib/types";

const tag = (id: string, name: string, updatedAt = "2026-11-01T00:00:00.000Z"): QuickNoteTag => ({
  id, name, createdAt: updatedAt, updatedAt,
});
const note = (id: string, title: string, updatedAt: string): NoteSummary => ({ id, title, parentId: "nb1", sortOrder: 0, updatedAt, isConflict: false } as NoteSummary);
const quick = (id: string, previewText: string, updatedAt: string, tagIds: string[]): QuickNoteListSummary => ({
  id, createdAt: updatedAt, updatedAt, previewText, imageCount: 0, contentHash: "h", syncState: "synced", isConflict: false, tagIds, tags: [], assetMimeTypes: [],
});

describe("标签目录（quick-notes tags + 文档关系 + 小记列表）", () => {
  it("保持目录顺序；文档/小记计数按引用去重（目录已是 active-only）", () => {
    const tags = [tag("t1", "灵感"), tag("t2", "项目")];
    const links = { n1: ["t1", "t2"], n2: ["t1"], n3: ["t1", "t1"] };
    const quickNotes = [quick("q1", "小记 1", "2026-11-02", ["t1"]), quick("q2", "小记 2", "2026-11-03", ["t1", "t2"])];
    const dir = buildTagDirectory({ tags, documentLinks: links, quickNotes });
    expect(dir.map((item) => item.id)).toEqual(["t1", "t2"]);
    expect(dir[0]).toMatchObject({ name: "灵感", docCount: 3, quickNoteCount: 2 });
    expect(dir[1]).toMatchObject({ docCount: 1, quickNoteCount: 1 });
    // 0 引用标签也保留（刚创建、还没挂任何内容）
    expect(buildTagDirectory({ tags: [tag("t0", "空标签")], documentLinks: {}, quickNotes: [] })[0]).toMatchObject({ docCount: 0, quickNoteCount: 0 });
  });

  it("关系表脏数据兜底（非数组/非字符串/空数组丢弃）", () => {
    expect(normalizeDocumentTagLinks(null)).toEqual({});
    expect(normalizeDocumentTagLinks({ n1: "t1", n2: ["t1", 2], n3: ["t1", "t1"], n4: [] })).toEqual({ n3: ["t1"] });
    expect(documentCountByTag({ a: ["x", "x", "y"], b: ["x"] })).toEqual(new Map([["x", 2], ["y", 1]]));
    expect(quickNoteCountByTag([quick("q", "p", "T", ["x", "x", "y"])])).toEqual(new Map([["x", 1], ["y", 1]]));
  });
});

describe("标签聚合列表（文档分组 + 小记分组，按更新时间倒序，可切）", () => {
  const notes = [note("n1", "文档一", "2026-11-01T00:00:00.000Z"), note("n2", "文档二", "2026-11-05T00:00:00.000Z"), note("n3", "文档三", "2026-11-03T00:00:00.000Z")];
  const quickNotes = [quick("q1", "小记一", "2026-11-02T00:00:00.000Z", ["t1"]), quick("q2", "小记二", "2026-11-04T00:00:00.000Z", ["t1"])];
  const links = { n1: ["t1"], n2: ["t1"], n3: ["t2"] };

  it("两组分别按更新时间倒序；不命中标签的不出现；带文档类型（只读预览据此选视图）", () => {
    const result = buildTagAggregate({ tagId: "t1", documentLinks: links, notes, quickNotes });
    expect(result.docs.map((item) => item.id)).toEqual(["n2", "n1"]);
    expect(result.docs[0].docKind).toBe("doc");
    expect(result.quickNotes.map((item) => item.id)).toEqual(["q2", "q1"]);
    expect(result.total).toBe(4);
  });

  it("切换只看文档 / 只看小记（不改变组内顺序）", () => {
    const docsOnly = buildTagAggregate({ tagId: "t1", documentLinks: links, notes, quickNotes, filter: "doc" });
    expect(docsOnly.quickNotes).toEqual([]);
    expect(docsOnly.docs.map((item) => item.id)).toEqual(["n2", "n1"]);
    const quickOnly = buildTagAggregate({ tagId: "t1", documentLinks: links, notes, quickNotes, filter: "quickNote" });
    expect(quickOnly.docs).toEqual([]);
    expect(quickOnly.quickNotes.map((item) => item.id)).toEqual(["q2", "q1"]);
  });

  it("未选标签 / 标签下无内容 ⇒ 空", () => {
    expect(buildTagAggregate({ tagId: null, documentLinks: links, notes, quickNotes })).toMatchObject({ total: 0 });
    expect(buildTagAggregate({ tagId: "t-none", documentLinks: links, notes, quickNotes })).toMatchObject({ docs: [], quickNotes: [], total: 0 });
  });

  it("同一更新时间用 id 兜底排序，结果稳定", () => {
    const same = [note("b", "B", "2026-11-05T00:00:00.000Z"), note("a", "A", "2026-11-05T00:00:00.000Z")];
    const result = buildTagAggregate({ tagId: "t1", documentLinks: { a: ["t1"], b: ["t1"] }, notes: same, quickNotes: [] });
    expect(result.docs.map((item) => item.id)).toEqual(["a", "b"]); // 261107：两端统一为时间倒序 + id 升序
  });
});

describe("T1 计数口径：未过滤总数与类型筛选各行其道", () => {
  const notes = [note("n1", "文档一", "2026-11-01T00:00:00.000Z"), note("n2", "文档二", "2026-11-05T00:00:00.000Z")];
  const quickNotes = [quick("q1", "小记一", "2026-11-03T00:00:00.000Z", ["t1"])];
  const links = { n1: ["t1"], n2: ["t1"] };
  it("full(all) 给真实总数；filter 只裁剪返回分组（不改变排序/组内行）", () => {
    const full = buildTagAggregateForTags({ tagIds: ["t1"], documentLinks: links, notes, quickNotes, filter: "all" });
    expect(full).toMatchObject({ total: 3 });
    expect(full.docs.map((item) => item.id)).toEqual(["n2", "n1"]);
    expect(full.quickNotes.map((item) => item.id)).toEqual(["q1"]);
    const docsOnly = buildTagAggregateForTags({ tagIds: ["t1"], documentLinks: links, notes, quickNotes, filter: "doc" });
    expect(docsOnly.total).toBe(2);
    expect(docsOnly.quickNotes).toEqual([]);
    const quickOnly = buildTagAggregateForTags({ tagIds: ["t1"], documentLinks: links, notes, quickNotes, filter: "quickNote" });
    expect(quickOnly.total).toBe(1);
    expect(quickOnly.docs).toEqual([]);
  });
  it("单类为空：filter 后 total=0，但全量 total 仍为 2（空态按真实总数判断）", () => {
    const full = buildTagAggregateForTags({ tagIds: ["t2"], documentLinks: { n1: ["t2"], n2: ["t2"] }, notes, quickNotes: [], filter: "all" });
    expect(full.total).toBe(2);
    const empty = buildTagAggregateForTags({ tagIds: ["t2"], documentLinks: { n1: ["t2"], n2: ["t2"] }, notes, quickNotes: [], filter: "quickNote" });
    expect(empty.total).toBe(0);
  });
});

describe("T5 多标签 AND / OR", () => {
  const notes = [
    note("n1", "只有 t1", "2026-11-01T00:00:00.000Z"),
    note("n2", "t1+t2", "2026-11-02T00:00:00.000Z"),
    note("n3", "只有 t2", "2026-11-03T00:00:00.000Z"),
  ];
  const quickNotes = [
    quick("q1", "只有 t1", "2026-11-01T00:00:00.000Z", ["t1"]),
    quick("q2", "t1+t2", "2026-11-02T00:00:00.000Z", ["t1", "t2"]),
  ];
  const links = { n1: ["t1"], n2: ["t1", "t2"], n3: ["t2"] };
  it("and：文档/小记必须同时带齐所有已选标签；仍按文档/小记分组与更新时间倒序", () => {
    const result = buildTagAggregateForTags({ tagIds: ["t1", "t2"], mode: "and", documentLinks: links, notes, quickNotes });
    expect(result.docs.map((item) => item.id)).toEqual(["n2"]);
    expect(result.quickNotes.map((item) => item.id)).toEqual(["q2"]);
    expect(result.total).toBe(2);
  });
  it("or：带任一已选标签即可；同一内容不会重复出现", () => {
    const result = buildTagAggregateForTags({ tagIds: ["t1", "t2"], mode: "or", documentLinks: links, notes, quickNotes });
    expect(result.docs.map((item) => item.id)).toEqual(["n3", "n2", "n1"]);
    expect(result.quickNotes.map((item) => item.id)).toEqual(["q2", "q1"]);
    expect(result.total).toBe(5);
  });
  it("单标签时 and/or 结果等价（选中少于 2 个保持现状）；空选择为空", () => {
    const andOne = buildTagAggregateForTags({ tagIds: ["t1"], mode: "and", documentLinks: links, notes, quickNotes });
    const orOne = buildTagAggregateForTags({ tagIds: ["t1"], mode: "or", documentLinks: links, notes, quickNotes });
    expect(andOne).toEqual(orOne);
    expect(andOne.docs.map((item) => item.id)).toEqual(["n2", "n1"]);
    expect(buildTagAggregateForTags({ tagIds: [], documentLinks: links, notes, quickNotes })).toMatchObject({ docs: [], quickNotes: [], total: 0 });
  });
  it("T5 结果空态：AND 无交集时 total=0；OR 有结果", () => {
    const linksNoOverlap = { n1: ["t1"], n2: ["t2"] };
    const andEmpty = buildTagAggregateForTags({ tagIds: ["t1", "t2"], mode: "and", documentLinks: linksNoOverlap, notes, quickNotes: [] });
    expect(andEmpty.total).toBe(0);
    const orFull = buildTagAggregateForTags({ tagIds: ["t1", "t2"], mode: "or", documentLinks: linksNoOverlap, notes, quickNotes: [] });
    expect(orFull.total).toBe(2);
  });
});

describe("T3 目录临时排序与筛选（纯展示，不改目录顺序）", () => {
  const entries = buildTagDirectory({
    tags: [
      { id: "t_old", name: "旧标签", createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" },
      { id: "t_new", name: "新标签", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-11-02T00:00:00.000Z" },
      { id: "t_mid", name: "中标签", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-03T00:00:00.000Z" },
      { id: "t_unused", name: "空标签", createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-11-04T00:00:00.000Z" },
    ],
    documentLinks: { n1: ["t_old", "t_new"], n2: ["t_new"], n3: ["t_mid"], n4: ["t_mid"], n5: ["t_mid"] },
    quickNotes: [quick("q1", "小记", "2026-11-05T00:00:00.000Z", ["t_old"])],
  });
  it("buildTagDirectory 带上 createdAt（默认排序依据）与关联数", () => {
    expect(entries.find((entry) => entry.id === "t_new")).toMatchObject({ createdAt: "2026-12-01T00:00:00.000Z", docCount: 2 });
    expect(tagAssociationCount(entries.find((entry) => entry.id === "t_old")!)).toBe(2);
  });
  it("默认 = 新的在前（createdAt DESC）；名称 = zh-CN；关联数降序；手动 = 传入顺序；不改原数组", () => {
    const original = entries.map((entry) => entry.id);
    expect(sortTagDirectory(entries, "default").map((entry) => entry.id)).toEqual(["t_new", "t_mid", "t_old", "t_unused"]);
    expect(sortTagDirectory(entries, "manual").map((entry) => entry.id)).toEqual(original);
    expect(sortTagDirectory(entries, "count").map((entry) => entry.id)).toEqual(["t_mid", "t_old", "t_new", "t_unused"]);
    const byName = sortTagDirectory(entries, "name").map((entry) => entry.name);
    expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b, "zh-CN")));
    expect(entries.map((entry) => entry.id)).toEqual(original);
  });
  it("搜索按名称过滤（大小写不敏感、保持顺序）；未使用筛选只留 0 关联；可组合", () => {
    expect(filterTagDirectory(sortTagDirectory(entries, "default"), "新").map((entry) => entry.id)).toEqual(["t_new"]);
    expect(filterTagDirectory(sortTagDirectory(entries, "default"), "TAG")).toEqual([]);
    expect(filterTagDirectory(entries, "", true).map((entry) => entry.id)).toEqual(["t_unused"]);
    expect(filterTagDirectory(entries, "空", true).map((entry) => entry.id)).toEqual(["t_unused"]);
    expect(filterTagDirectory(entries, "新", true)).toEqual([]);
    expect(isTagUnused(entries.find((entry) => entry.id === "t_unused")!)).toBe(true);
    expect(isTagUnused(entries.find((entry) => entry.id === "t_new")!)).toBe(false);
  });
});

describe("T4/T8 预览与时间辅助", () => {
  it("tagIdsOfAggregateItem：文档取关系表，小记取摘要 tagIds，去重", () => {
    const links = { n1: ["t1", "t2", "t1"] };
    const quickNotes = [quick("q1", "小记", "2026-11-01T00:00:00.000Z", ["t2", "t2"])];
    expect(tagIdsOfAggregateItem({ kind: "doc", id: "n1" }, links, quickNotes)).toEqual(["t1", "t2"]);
    expect(tagIdsOfAggregateItem({ kind: "quickNote", id: "q1" }, links, quickNotes)).toEqual(["t2"]);
    expect(tagIdsOfAggregateItem({ kind: "doc", id: "n9" }, links, quickNotes)).toEqual([]);
  });
  it("recentTagAggregateItems：文档+小记合并按更新时间倒序取前 N（同时间稳定）", () => {
    const docs = [
      { kind: "doc" as const, id: "n1", title: "一", updatedAt: "2026-11-01T00:00:00.000Z" },
      { kind: "doc" as const, id: "n2", title: "二", updatedAt: "2026-11-05T00:00:00.000Z" },
    ];
    const quickNotes = [
      { kind: "quickNote" as const, id: "q1", title: "小记一", updatedAt: "2026-11-03T00:00:00.000Z" },
      { kind: "quickNote" as const, id: "q2", title: "小记二", updatedAt: "2026-11-04T00:00:00.000Z" },
    ];
    expect(recentTagAggregateItems(docs, quickNotes, 3).map((item) => item.id)).toEqual(["n2", "q2", "q1"]);
    expect(recentTagAggregateItems(docs, quickNotes, 10)).toHaveLength(4);
    expect(recentTagAggregateItems([], [], 3)).toEqual([]);
  });
  it("formatTagUpdatedTime：今天 / 昨天 / 同年 MM-DD / 跨年 YYYY-MM-DD；坏值空串", () => {
    const now = new Date(2026, 11, 31, 15, 0, 0); // 本地时间 2026-12-31 15:00
    expect(formatTagUpdatedTime(new Date(2026, 11, 31, 0, 5, 0).toISOString(), now)).toBe("今天");
    expect(formatTagUpdatedTime(new Date(2026, 11, 30, 23, 59, 0).toISOString(), now)).toBe("昨天");
    expect(formatTagUpdatedTime(new Date(2026, 11, 28, 12, 0, 0).toISOString(), now)).toBe("12-28");
    expect(formatTagUpdatedTime(new Date(2025, 11, 28, 12, 0, 0).toISOString(), now)).toBe("2025-12-28");
    expect(formatTagUpdatedTime("", now)).toBe("");
    expect(formatTagUpdatedTime("not-a-date", now)).toBe("");
  });
  it("normalizedTagName：NFC/空白折叠口径与后端一致；非法名返回 null", () => {
    expect(normalizedTagName("  待读  中  ")).toBe("待读 中");
    expect(normalizedTagName("")).toBeNull();
    expect(normalizedTagName("无标签")).toBeNull();
    expect(normalizedTagName("x".repeat(40))).toBeNull();
  });
});
