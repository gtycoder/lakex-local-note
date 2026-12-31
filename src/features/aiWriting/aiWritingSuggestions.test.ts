/**
 * 空态「点一点试试」的护栏（261111 用户定稿）。
 *
 * 三条约定写成用例，防止后续加场景时又混进「需要用户先提供上下文」的项：
 * ① 用户点名的 9 个必须在、顺序不许乱；
 * ② label 必须很短（chip 一行放得下、换行整齐，≤14 字）；
 * ③ 不许出现需要用户先给素材才能跑的指令（「把这段话…」「改写下文…」这类）；
 * ④ docs 模式每条 prompt 必须写明「只依据资料 / 不要编造」。
 */
import { describe, expect, it } from "vitest";
import {
  AI_WRITING_QUICK_ACTIONS,
  AI_WRITING_SUGGESTION_PREVIEW_COUNT,
  AI_WRITING_SUGGESTIONS,
  featuredAiWritingSuggestions,
} from "./aiWritingPrompts";

const USER_PICKED = ["今日信息差", "推荐一本新书", "金融行业要闻", "科技行业要闻", "时政要闻", "每天一个心理学知识", "每天了解一段历史", "今日新闻热榜", "AI最新进展"];

describe("AI 写作空态建议", () => {
  it("用户点名的 9 个在对话模式里，且保持这个顺序在前", () => {
    expect(AI_WRITING_SUGGESTIONS.chat.slice(0, USER_PICKED.length).map((item) => item.label)).toEqual(USER_PICKED);
  });

  it("label 短（≤14 字）且不重复；prompt 都非空", () => {
    for (const mode of ["chat", "docs"] as const) {
      const labels = AI_WRITING_SUGGESTIONS[mode].map((item) => item.label);
      expect(new Set(labels).size, mode + " 有重复 label").toBe(labels.length);
      for (const item of AI_WRITING_SUGGESTIONS[mode]) {
        expect(Array.from(item.label).length, item.label + " 太长").toBeLessThanOrEqual(14);
        expect(item.prompt.trim().length, item.label + " prompt 为空").toBeGreaterThan(0);
      }
    }
  });

  it("不许「需要用户先给上下文」的场景（没有素材就跑不了）", () => {
    const banned = ["把这段话", "改写下文", "下面这段", "粘贴", "输入的内容"];
    for (const item of AI_WRITING_SUGGESTIONS.chat) {
      for (const word of banned) {
        expect(item.label + item.prompt).not.toContain(word);
      }
    }
  });

  it("多文档模式每条都写明只依据资料、不要编造", () => {
    for (const item of AI_WRITING_SUGGESTIONS.docs) {
      expect(item.prompt, item.label).toMatch(/只依据资料|不要编造|资料里没有|资料没写|不要添加|不要补充/);
    }
    expect(AI_WRITING_SUGGESTIONS.docs.length).toBeGreaterThanOrEqual(6);
  });
});

describe("A7 空态建议收敛（261231）", () => {
  it("空态默认只露 4–6 个：chat 6 / docs 4；docs 未选文档不展示建议", () => {
    expect(AI_WRITING_SUGGESTION_PREVIEW_COUNT.chat).toBeGreaterThanOrEqual(4);
    expect(AI_WRITING_SUGGESTION_PREVIEW_COUNT.chat).toBeLessThanOrEqual(6);
    expect(AI_WRITING_SUGGESTION_PREVIEW_COUNT.docs).toBeGreaterThanOrEqual(3);
    expect(AI_WRITING_SUGGESTION_PREVIEW_COUNT.docs).toBeLessThanOrEqual(4);
    expect(featuredAiWritingSuggestions("chat", false)).toEqual(AI_WRITING_SUGGESTIONS.chat.slice(0, 6));
    expect(featuredAiWritingSuggestions("docs", false)).toEqual([]);
    expect(featuredAiWritingSuggestions("docs", true)).toEqual(AI_WRITING_SUGGESTIONS.docs.slice(0, 4));
  });

  it("完整清单仍可达：全量比默认展示多（「更多建议」入口的数据来源）", () => {
    expect(AI_WRITING_SUGGESTIONS.chat.length).toBeGreaterThan(featuredAiWritingSuggestions("chat", false).length);
    expect(AI_WRITING_SUGGESTIONS.docs.length).toBeGreaterThan(featuredAiWritingSuggestions("docs", true).length);
  });
});

describe("A5 快捷改写 / 追问（本地固定动作，不额外调模型）", () => {
  it("3 个改写 + 2 个轻追问，顺序与文案固定；不出现中点「·」", () => {
    expect(AI_WRITING_QUICK_ACTIONS.map((item) => item.label)).toEqual(["更简洁", "扩写", "改成要点或表格", "再具体一点", "举个例子"]);
    expect(AI_WRITING_QUICK_ACTIONS.filter((item) => item.group === "rewrite").length).toBe(3);
    expect(AI_WRITING_QUICK_ACTIONS.filter((item) => item.group === "followup").length).toBe(2);
    for (const item of AI_WRITING_QUICK_ACTIONS) {
      expect(item.prompt.trim().length).toBeGreaterThan(0);
      expect(item.label).not.toContain("·");
      expect(item.prompt).not.toContain("·");
    }
  });
});
