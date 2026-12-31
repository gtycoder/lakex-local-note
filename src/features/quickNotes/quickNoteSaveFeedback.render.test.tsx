// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { formatQuickNoteSavedAt, shouldRestoreCreateFocus } from "./quickNoteSaveFeedback";

describe("小记保存反馈（Q5）", () => {
  it("已保存时刻 = 本地 HH:MM（复用 formatHm 单一来源）", () => {
    expect(formatQuickNoteSavedAt(new Date(2026, 11, 31, 9, 5))).toBe("09:05");
    expect(formatQuickNoteSavedAt(new Date(2026, 0, 1, 23, 59))).toBe("23:59");
  });

  it("焦点归还：仅在焦点仍在 body 或写作卡动作行内、且没有打开浮层时归还", () => {
    const actions = document.createElement("div");
    actions.className = "quick-note-composer-actions";
    const publish = document.createElement("button");
    actions.append(publish);
    const elsewhere = document.createElement("button");
    document.body.append(actions, elsewhere);
    try {
      expect(shouldRestoreCreateFocus(null, false)).toBe(true);
      expect(shouldRestoreCreateFocus(document.body, false)).toBe(true);
      expect(shouldRestoreCreateFocus(publish, false)).toBe(true);
      // 用户点了别的控件 / 开了浮层 ⇒ 不抢焦点
      expect(shouldRestoreCreateFocus(elsewhere, false)).toBe(false);
      expect(shouldRestoreCreateFocus(null, true)).toBe(false);
      expect(shouldRestoreCreateFocus(publish, true)).toBe(false);
    } finally {
      actions.remove();
      elsewhere.remove();
    }
  });
});
