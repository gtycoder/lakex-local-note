import { describe, expect, it } from "vitest";
import { breadcrumbAncestorSegments, MAX_VISIBLE_BREADCRUMB_ANCESTORS } from "./breadcrumbPath";

const anc = (noteId: string, title = noteId) => ({ noteId, title });

describe("K3 面包屑父文档链截断", () => {
  it("空链不渲染任何段；短链全显", () => {
    expect(breadcrumbAncestorSegments(null)).toEqual([]);
    expect(breadcrumbAncestorSegments([])).toEqual([]);
    expect(breadcrumbAncestorSegments([anc("a", "甲")])).toEqual([{ kind: "ancestor", noteId: "a", title: "甲" }]);
  });

  it("≤ 4 段全部展示（加笔记本名正好约 5 段）", () => {
    const chain = [anc("a", "A"), anc("b", "B"), anc("c", "C"), anc("d", "D")];
    expect(breadcrumbAncestorSegments(chain).map((s) => s.kind === "ancestor" ? s.title : "…")).toEqual(["A", "B", "C", "D"]);
    expect(MAX_VISIBLE_BREADCRUMB_ANCESTORS).toBe(4);
  });

  it("超长链中段省略：保留前两段 + 省略号 + 最后一段（首尾始终可见）", () => {
    const chain = [anc("a", "A"), anc("b", "B"), anc("c", "C"), anc("d", "D"), anc("e", "E"), anc("f", "F")];
    expect(breadcrumbAncestorSegments(chain)).toEqual([
      { kind: "ancestor", noteId: "a", title: "A" },
      { kind: "ancestor", noteId: "b", title: "B" },
      { kind: "ellipsis" },
      { kind: "ancestor", noteId: "f", title: "F" },
    ]);
  });

  it("空标题回落「无标题」，空 noteId 段被丢弃", () => {
    expect(breadcrumbAncestorSegments([anc("a", "  "), { noteId: "", title: "坏" }])).toEqual([
      { kind: "ancestor", noteId: "a", title: "无标题" },
    ]);
  });
});
