/**
 * A1 按会话草稿（261231）：设备本地 localStorage 的纯逻辑护栏。
 * 只存文本（+ 一个「当时有未发送附件」提示位）；新对话单独槽位；空文本即清槽。
 */
import { describe, expect, it } from "vitest";
import {
  AI_WRITING_DRAFTS_KEY,
  AI_WRITING_NEW_DRAFT_ID,
  aiWritingDraftConversationIds,
  aiWritingDraftText,
  loadAiWritingDrafts,
  moveAiWritingDraft,
  pruneAiWritingDrafts,
  removeAiWritingDraft,
  saveAiWritingDrafts,
  upsertAiWritingDraft,
} from "./aiWritingDrafts";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

describe("AI 写作草稿（A1，设备本地）", () => {
  it("按会话写入 / 读取 / 清空；空文本删除槽位", () => {
    let drafts = upsertAiWritingDraft({}, "c1", "第一段");
    drafts = upsertAiWritingDraft(drafts, "c2", "第二段");
    expect(aiWritingDraftText(drafts, "c1")).toBe("第一段");
    expect(aiWritingDraftText(drafts, "c2")).toBe("第二段");
    expect(aiWritingDraftText(drafts, "missing")).toBe("");
    expect(aiWritingDraftConversationIds(drafts)).toEqual(["c1", "c2"]);

    drafts = upsertAiWritingDraft(drafts, "c1", "");
    expect(aiWritingDraftText(drafts, "c1")).toBe("");
    expect(aiWritingDraftConversationIds(drafts)).toEqual(["c2"]);
  });

  it("无变化返回原对象（打字防抖路径不重复写）", () => {
    const first = upsertAiWritingDraft({}, "c1", "同文");
    expect(upsertAiWritingDraft(first, "c1", "同文")).toBe(first);
    expect(removeAiWritingDraft(first, "nope")).toBe(first);
    expect(upsertAiWritingDraft(first, "c1", "同文", true)).not.toBe(first);
  });

  it("附件提示位只存布尔、不存附件；新对话槽位不算历史会话草稿", () => {
    let drafts = upsertAiWritingDraft({}, AI_WRITING_NEW_DRAFT_ID, "带图的提问", true);
    expect(drafts[AI_WRITING_NEW_DRAFT_ID]).toEqual({ text: "带图的提问", hadAttachments: true });
    expect(aiWritingDraftConversationIds(drafts)).toEqual([]);
    drafts = upsertAiWritingDraft(drafts, "c1", "普通");
    expect(aiWritingDraftConversationIds(drafts)).toEqual(["c1"]);
  });

  it("新对话落库：新对话槽迁到会话 id，旧槽清空", () => {
    const drafts = upsertAiWritingDraft({}, AI_WRITING_NEW_DRAFT_ID, "刚发送的提问");
    const moved = moveAiWritingDraft(drafts, AI_WRITING_NEW_DRAFT_ID, "conv-new");
    expect(aiWritingDraftText(moved, AI_WRITING_NEW_DRAFT_ID)).toBe("");
    expect(aiWritingDraftText(moved, "conv-new")).toBe("刚发送的提问");
    expect(moveAiWritingDraft(moved, "missing", "x")).toBe(moved);
    expect(moveAiWritingDraft(moved, "conv-new", "conv-new")).toBe(moved);
  });

  it("剪枝：保留仍存在的会话草稿与新对话槽位", () => {
    let drafts = upsertAiWritingDraft({}, AI_WRITING_NEW_DRAFT_ID, "新");
    drafts = upsertAiWritingDraft(drafts, "live", "在");
    drafts = upsertAiWritingDraft(drafts, "gone", "删");
    const pruned = pruneAiWritingDrafts(drafts, new Set(["live"]));
    expect(Object.keys(pruned).sort()).toEqual([AI_WRITING_NEW_DRAFT_ID, "live"].sort());
    expect(pruneAiWritingDrafts(pruned, new Set(["live"]))).toBe(pruned);
  });

  it("localStorage 往返：空对象删键；坏数据 / 不可用存储回落空对象不抛错", () => {
    const storage = memoryStorage();
    const drafts = upsertAiWritingDraft(upsertAiWritingDraft({}, "c1", "草稿", true), "c2", "另一条");
    saveAiWritingDrafts(drafts, storage);
    expect(storage.map.has(AI_WRITING_DRAFTS_KEY)).toBe(true);
    expect(loadAiWritingDrafts(storage)).toEqual(drafts);

    saveAiWritingDrafts({}, storage);
    expect(storage.map.has(AI_WRITING_DRAFTS_KEY)).toBe(false);

    storage.setItem(AI_WRITING_DRAFTS_KEY, "{not json");
    expect(loadAiWritingDrafts(storage)).toEqual({});
    storage.setItem(AI_WRITING_DRAFTS_KEY, JSON.stringify({ c1: { text: 42 }, c2: { text: "ok", hadAttachments: "yes" }, c3: null }));
    expect(loadAiWritingDrafts(storage)).toEqual({ c2: { text: "ok" } });
    expect(loadAiWritingDrafts(null)).toEqual({});
    expect(() => saveAiWritingDrafts(drafts, null)).not.toThrow();
  });
});
