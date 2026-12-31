import { describe, expect, it } from "vitest";
import { filterQuickNotesByQuery, filterQuickNotesBySearch, quickNoteMatchesQuery } from "./quickNoteSearch";

const notes = [
  { id: "a", previewText: "今天写 Lake 内核", content: { text: "今天写 Lake 内核", tags: ["灵感"] } },
  { id: "b", previewText: "购物清单", content: { text: "牛奶 鸡蛋", tags: [] } },
  { id: "c", previewText: "", content: { text: "", tags: ["Lake笔记"] } },
];

describe("小记列表本地搜索", () => {
  it("空查询返回全部；命中纯文本/标签，大小写不敏感", () => {
    expect(filterQuickNotesByQuery(notes, "  ").map((note) => note.id)).toEqual(["a", "b", "c"]);
    expect(filterQuickNotesByQuery(notes, "lake").map((note) => note.id)).toEqual(["a", "c"]);
    expect(filterQuickNotesByQuery(notes, "牛奶").map((note) => note.id)).toEqual(["b"]);
    expect(filterQuickNotesByQuery(notes, "不存在").map((note) => note.id)).toEqual([]);
  });

  it("标签也算命中；预览文本缺失时退回 content.text", () => {
    expect(quickNoteMatchesQuery({ content: { text: "正文" } }, "正文")).toBe(true);
    expect(quickNoteMatchesQuery({ content: { tags: ["待办"] } }, "待办")).toBe(true);
    expect(quickNoteMatchesQuery({ previewText: "预览" }, "预览")).toBe(true);
  });

  it("列表投影上的顶层 tags 也算轻量字段命中（QuickNoteListSummary.tags）", () => {
    expect(quickNoteMatchesQuery({ previewText: "正文", tags: ["灵感"] }, "灵感")).toBe(true);
    expect(filterQuickNotesByQuery([{ id: "s", previewText: "正文", tags: ["Lake"] }], "lake").map((note) => note.id)).toEqual(["s"]);
  });

  it("Q6b：结果 = 轻量字段命中 ∪ 正文命中（去重、保持展示顺序；空查询返回全部）", () => {
    const list = [
      { id: "a", previewText: "标题含 Lake" },
      { id: "b", previewText: "正文无关" },
      { id: "c", previewText: "另一条" },
    ];
    const body = new Set(["b", "c"]);
    expect(filterQuickNotesBySearch(list, "lake", body).map((note) => note.id)).toEqual(["a", "b", "c"]);
    expect(filterQuickNotesBySearch(list, "lake", new Set()).map((note) => note.id)).toEqual(["a"]);
    expect(filterQuickNotesBySearch(list, "lake", new Set(["a", "b"])).map((note) => note.id)).toEqual(["a", "b"]);
    expect(filterQuickNotesBySearch(list, "  ", body).map((note) => note.id)).toEqual(["a", "b", "c"]);
    expect(filterQuickNotesBySearch(list, "lake", null).map((note) => note.id)).toEqual(["a"]);
  });
});
