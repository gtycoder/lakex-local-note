/**
 * 261217 全局搜索「AI 写作」命中：只按会话标题 / 提示词匹配，不读消息正文；复用 aiWritingList。
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ aiWritingList: vi.fn() }));
vi.mock("../../lib/native", () => ({ native: mocks }));

import { AI_WRITING_SEARCH_LIMIT, loadAiWritingSearchConversations, matchAiWritingSearch } from "./aiWritingSearch";

afterEach(() => { mocks.aiWritingList.mockReset(); });

describe("AI 写作搜索命中（纯匹配）", () => {
  it("标题包含关键词 → title 命中；提示词仅命中 → body（提示词命中）+ 转义摘要", () => {
    const conversations = [
      { id: "a1", title: "周报助手", promptText: "帮我写周报", mode: "chat" as const, updatedAt: "2026-12-01T00:00:00.000Z" },
      { id: "a2", title: "会议纪要", promptText: "总结周报中的 <重点>", mode: "docs" as const, updatedAt: "2026-11-30T00:00:00.000Z" },
    ];
    const hits = matchAiWritingSearch(conversations, "周报");
    expect(hits.map((hit) => hit.id)).toEqual(["a1", "a2"]);
    expect(hits[0]).toMatchObject({ kind: "ai-writing", matchType: "title", aiWritingMode: "chat" });
    expect(hits[0].snippet).toBe("");
    expect(hits[1]).toMatchObject({ kind: "ai-writing", matchType: "body", aiWritingMode: "docs" });
    expect(hits[1].snippet).toContain("<mark>周报</mark>");
    expect(hits[1].snippet).not.toContain("<重点>");
  });

  it("大小写不敏感；空查询 / 无匹配 / 空列表 ⇒ []", () => {
    const hits = matchAiWritingSearch([{ id: "a", title: "Hello World", promptText: null }], "hello");
    expect(hits).toHaveLength(1);
    expect(matchAiWritingSearch([{ id: "a", title: "Hello World" }], "   ")).toEqual([]);
    expect(matchAiWritingSearch([{ id: "a", title: "Hello World" }], "不存在")).toEqual([]);
    expect(matchAiWritingSearch(null, "hello")).toEqual([]);
    expect(matchAiWritingSearch([], "hello")).toEqual([]);
  });

  it("上限 = AI_WRITING_SEARCH_LIMIT（不挤掉主进程 50 条搜索）", () => {
    const conversations = Array.from({ length: AI_WRITING_SEARCH_LIMIT + 5 }, (_, i) => ({ id: "a" + i, title: "周报" + i }));
    expect(matchAiWritingSearch(conversations, "周报")).toHaveLength(AI_WRITING_SEARCH_LIMIT);
  });

  it("标题与提示词都命中时按标题命中（matchType = title），摘要为空", () => {
    const hits = matchAiWritingSearch([{ id: "a", title: "周报", promptText: "周报正文" }], "周报");
    expect(hits[0].matchType).toBe("title");
    expect(hits[0].snippet).toBe("");
  });
});

describe("AI 写作会话装载（复用 aiWritingList）", () => {
  it("收敛成搜索需要的字段；坏条目丢弃", async () => {
    mocks.aiWritingList.mockResolvedValue([
      { id: "a1", title: "周报助手", promptText: "提示词", mode: "docs", updatedAt: "2026-12-01", createdAt: "x", docRefs: [] },
      { id: "bad" },
      null,
      "nope",
    ]);
    const conversations = await loadAiWritingSearchConversations();
    expect(conversations).toEqual([{ id: "a1", title: "周报助手", promptText: "提示词", mode: "docs", updatedAt: "2026-12-01" }]);
  });

  it("IPC 失败 ⇒ []（不影响文档/小记搜索）", async () => {
    mocks.aiWritingList.mockRejectedValue(new Error("boom"));
    await expect(loadAiWritingSearchConversations()).resolves.toEqual([]);
  });
});
