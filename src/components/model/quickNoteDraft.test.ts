import { describe, expect, it } from "vitest";
import { emptyLakeBody } from "../../core/lakeDocForm.js";
import { isDraftBodyDirty, isDraftDirty, newDraft, type DraftState } from "./quickNoteDraft";

const draftWithBody = (body: string): DraftState => ({
  id: "q-draft",
  text: "正文",
  body,
  images: [],
  tagIds: [],
  baseline: { text: "正文", body: "<p>正文</p>", imageCount: 0, tagIds: [] },
});

describe("小记 dirty：正文级改动不能漏（261224）", () => {
  it("text 镜像相同但 body 不同（加粗等）⇒ isDraftBodyDirty true", () => {
    const base = draftWithBody("<p>正文</p>");
    expect(isDraftDirty(base)).toBe(false);
    expect(isDraftBodyDirty(base, "<p><strong>正文</strong></p>")).toBe(true);
    expect(isDraftBodyDirty(base, "<p>正文</p>")).toBe(false);
  });

  it("新建空草稿的占位正文 emptyLakeBody(id) 不算脏", () => {
    const blank = newDraft();
    expect(isDraftBodyDirty(blank, emptyLakeBody(blank.id))).toBe(false);
    expect(isDraftBodyDirty(blank, "")).toBe(false);
    // 内核打开空正文后会把属性改写成 data-lake-id/id（无 class）——同样不算改过（261228 现场）。
    expect(isDraftBodyDirty(blank, `<p data-lake-id="${blank.id}-body" id="${blank.id}-body"><br></p>`)).toBe(false);
    expect(isDraftBodyDirty(blank, "<p><br></p>")).toBe(false);
    expect(isDraftBodyDirty({ ...blank, baseline: { ...blank.baseline, body: emptyLakeBody(blank.id) } }, `<p data-lake-id="${blank.id}-body" id="${blank.id}-body"><br></p>`)).toBe(false);
    expect(isDraftBodyDirty(blank, '<p data-lake-id="x" id="x">字</p>')).toBe(true);
  });
});
