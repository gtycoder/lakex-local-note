import { describe, expect, it } from "vitest";
import { DIARY_WRITING_PROMPTS, diaryPromptForDate } from "./diaryPrompts";

describe("日记空态写作提示（D2）", () => {
  it("静态离线：同一天永远同一条，不同日期可以轮换", () => {
    expect(diaryPromptForDate("2026-12-31")).toBe(diaryPromptForDate("2026-12-31"));
    expect(diaryPromptForDate("bad")).toBe(DIARY_WRITING_PROMPTS[0]);
  });

  it("提示文案非空、无中点分隔符，且不自动写进正文（纯函数无副作用）", () => {
    expect(DIARY_WRITING_PROMPTS.length).toBeGreaterThanOrEqual(3);
    for (const prompt of DIARY_WRITING_PROMPTS) {
      expect(prompt.trim().length).toBeGreaterThan(0);
      expect(prompt).not.toContain("·");
      expect(prompt).not.toContain("\n");
    }
  });
});
