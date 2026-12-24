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
    expect(isDraftBodyDirty(blank, "<p><br></p>")).toBe(true);
  });
});
