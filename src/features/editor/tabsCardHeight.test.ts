// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clampTabsCardHeight,
  readTabsCardHeights,
  TABS_CARD_HEIGHT_KEY_PREFIX,
  TABS_CARD_HEIGHT_MAX,
  TABS_CARD_HEIGHT_MIN,
  writeTabsCardHeight,
} from "./tabsCardHeight";

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe("页签卡高度：设备本地存储（261227）", () => {
  it("read/write 按 noteId 分桶，并夹紧到区间", () => {
    expect(clampTabsCardHeight(1)).toBe(TABS_CARD_HEIGHT_MIN);
    expect(clampTabsCardHeight(99999)).toBe(TABS_CARD_HEIGHT_MAX);
    expect(writeTabsCardHeight("note-a", "tabs-1", 376.6)).toBe(true);
    expect(readTabsCardHeights("note-a")).toEqual({ "tabs-1": 377 });
    expect(readTabsCardHeights("note-b")).toEqual({});
    localStorage.setItem(TABS_CARD_HEIGHT_KEY_PREFIX + "note-c", JSON.stringify({ bad: 2, ok: 300, nan: null }));
    expect(readTabsCardHeights("note-c")).toEqual({ ok: 300 });
  });
  it("空 noteId/cardId/非数值 写入失败；坏 JSON 读回空映射", () => {
    expect(writeTabsCardHeight("", "c", 200)).toBe(false);
    expect(writeTabsCardHeight("n", "", 200)).toBe(false);
    expect(writeTabsCardHeight("n", "c", Number.NaN)).toBe(false);
    localStorage.setItem(TABS_CARD_HEIGHT_KEY_PREFIX + "bad", "{");
    expect(readTabsCardHeights("bad")).toEqual({});
  });
});
