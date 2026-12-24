import { describe, expect, it } from "vitest";
import type { AiWritingMessage } from "../../core/aiWriting";
import { aiWritingDialogueEntries, pickAiWritingDialogueActive } from "./aiWritingDialogueList";

function message(id: string, role: "user" | "assistant", content: string, order: number, attached = false): AiWritingMessage {
  return {
    id, conversationId: "c1", role, content, reasoning: null, durationMs: null, stopped: false, error: null,
    sortOrder: order, createdAt: "2026-12-24T00:00:00.000Z",
    ...(attached ? { attachRefs: [{ noteId: "n1", filename: "图.png" }] } : {}),
  } as AiWritingMessage;
}

describe("aiWritingDialogueEntries（右侧对话列表：只列用户提问）", () => {
  it("过滤 assistant，按消息顺序编号并把换行/多空格压成一行", () => {
    const entries = aiWritingDialogueEntries([
      message("u1", "user", "  第一条\n   提问  ", 1),
      message("a1", "assistant", "**回答**", 2),
      message("u2", "user", "第二条提问", 3),
    ]);
    expect(entries).toEqual([
      { id: "u1", text: "第一条 提问", order: 1 },
      { id: "u2", text: "第二条提问", order: 2 },
    ]);
  });

  it("空文本用占位文案；只有附件也可见", () => {
    expect(aiWritingDialogueEntries([
      message("u1", "user", "   ", 1, true),
      message("u2", "user", "", 2),
    ])).toEqual([
      { id: "u1", text: "（仅附件）", order: 1 },
      { id: "u2", text: "（无文本）", order: 2 },
    ]);
  });
});

describe("pickAiWritingDialogueActive（按阅读线取最近提问）", () => {
  const entries = aiWritingDialogueEntries([
    message("u1", "user", "一", 1), message("u2", "user", "二", 2), message("u3", "user", "三", 3),
  ]);
  const rects = new Map([
    ["u1", { top: 0, bottom: 100 }],
    ["u2", { top: 200, bottom: 300 }],
    ["u3", { top: 400, bottom: 500 }],
  ]);
  it("最近的提问中心胜出，边界可切", () => {
    expect(pickAiWritingDialogueActive(entries, rects, 50)).toBe("u1");
    expect(pickAiWritingDialogueActive(entries, rects, 250)).toBe("u2");
    expect(pickAiWritingDialogueActive(entries, rects, 460)).toBe("u3");
    expect(pickAiWritingDialogueActive(entries, rects, 9999)).toBe("u3");
  });
  it("没有测量矩形时返回 null，不崩", () => {
    expect(pickAiWritingDialogueActive(entries, new Map(), 100)).toBeNull();
  });
});
