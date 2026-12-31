/** 本地 Markdown 文内查找纯逻辑 + ProseMirror / CodeMirror 命中映射（F3）。 */
import { describe, expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { findMatchRanges, nextFindIndex, reconcileFindIndex, MAX_FIND_MATCHES } from "./find";
import { computeProseFindState, findProseMatches } from "./proseFind";
import { computeSourceFindState } from "./sourceMarkdownFind";

describe("文内查找匹配", () => {
  it("大小写不敏感、非重叠、保留查询中的正则特殊字符", () => {
    expect(findMatchRanges("Foo foo FOO", "foo").matches).toEqual([
      { from: 0, to: 3 }, { from: 4, to: 7 }, { from: 8, to: 11 },
    ]);
    expect(findMatchRanges("a.b axb a.b", "a.b").matches).toEqual([{ from: 0, to: 3 }, { from: 8, to: 11 }]);
    expect(findMatchRanges("abc", "").matches).toEqual([]);
    expect(findMatchRanges("abc", "abc", 0)).toEqual({ matches: [], truncated: true });
  });

  it("命中超过上限时截断并标记 truncated", () => {
    const result = findMatchRanges("a".repeat(MAX_FIND_MATCHES + 5), "a");
    expect(result.matches).toHaveLength(MAX_FIND_MATCHES);
    expect(result.truncated).toBe(true);
    const exact = findMatchRanges("a".repeat(5), "a");
    expect(exact.matches).toHaveLength(5);
    expect(exact.truncated).toBe(false);
  });

  it("命中序号环形步进与重算后夹取", () => {
    expect(nextFindIndex(0, 1, 3)).toBe(1);
    expect(nextFindIndex(2, 1, 3)).toBe(0);
    expect(nextFindIndex(0, -1, 3)).toBe(2);
    expect(nextFindIndex(-1, 1, 3)).toBe(0);
    expect(nextFindIndex(-1, -1, 3)).toBe(2);
    expect(nextFindIndex(0, 1, 0)).toBe(0);
    expect(reconcileFindIndex(1, 3)).toBe(1);
    expect(reconcileFindIndex(5, 3)).toBe(2);
    expect(reconcileFindIndex(1, 0)).toBe(0);
  });
});

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    heading: { content: "inline*", attrs: { level: { default: 1 } }, group: "block" },
    paragraph: { content: "inline*", group: "block" },
    text: { group: "inline" },
    hard_break: { inline: true, group: "inline", selectable: false },
    image: { inline: true, group: "inline", atom: true, attrs: { src: { default: "" } } },
  },
  marks: { strong: {} },
});

function sampleDoc() {
  const strong = schema.marks.strong.create();
  return schema.node("doc", null, [
    schema.node("heading", { level: 1 }, [schema.text("Hello world")]),
    schema.node("paragraph", null, [schema.text("hello", [strong]), schema.text(" world")]),
    schema.node("paragraph", null, [schema.text("tail"), schema.node("image", { src: "a.png" }), schema.text("hello")]),
  ]);
}

describe("ProseMirror 查找映射", () => {
  it("把文本块里的命中映射到文档位置：可跨 mark 边界，不跨块", () => {
    const doc = sampleDoc();
    const hello = findProseMatches(doc, "hello");
    expect(hello.matches).toHaveLength(3);
    expect(hello.matches[0]).toEqual({ from: 1, to: 6 });
    // 第二段：strong("hello") + " world" 拼接后可跨 mark 命中。
    expect(findProseMatches(doc, "hello world").matches[1]).toEqual({ from: 14, to: 25 });
    expect(findProseMatches(doc, "worldhello").matches).toEqual([]);
    // 图片原子节点不会被当成文字跨越。
    expect(findProseMatches(doc, "tailhello").matches).toEqual([]);
    expect(hello.matches[2].from).toBeGreaterThan(hello.matches[1].to);
  });

  it("computeProseFindState 生成全量/当前两档高亮，空查询清空", () => {
    const doc = sampleDoc();
    const state = computeProseFindState(doc, "hello", 1);
    expect(state.matches).toHaveLength(3);
    expect(state.activeIndex).toBe(1);
    const classes = state.decorations.find().map((deco) => (deco as unknown as { type: { attrs: { class?: string } } }).type.attrs.class);
    expect(classes).toEqual(["mdstudio-find-match", "mdstudio-find-match mdstudio-find-match--current", "mdstudio-find-match"]);
    const cleared = computeProseFindState(doc, "", 0);
    expect(cleared.matches).toEqual([]);
    expect(cleared.decorations.find()).toEqual([]);
  });
});

describe("CodeMirror 源码态查找状态", () => {
  it("按文档偏移收集命中并生成当前命中高亮；空查询清空", () => {
    const state = computeSourceFindState("# 标题\n正文 hello 与 HELLO\n", "hello", 1);
    expect(state.matches).toHaveLength(2);
    expect(state.activeIndex).toBe(1);
    expect(state.decorations.size).toBe(2);
    expect(state.truncated).toBe(false);
    const cleared = computeSourceFindState("hello", "", 0);
    expect(cleared.matches).toEqual([]);
    expect(cleared.decorations.size).toBe(0);
  });
});
