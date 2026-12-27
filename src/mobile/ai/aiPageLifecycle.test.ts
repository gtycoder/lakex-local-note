import { beforeEach, describe, expect, it } from "vitest";
import { AI_PAGE_SLEEP_IDLE_MS, canSleepAiPage, type AiPageSleepState } from "./aiPageLifecycle";
import { readAiPageSession, resetAiPageSession, writeAiPageDraft, writeAiPageScroll } from "./aiPageSession";

const safe: AiPageSleepState = {
  open: false,
  busy: false,
  pendingAttachmentCount: 0,
  pendingPickCount: 0,
  overlayOpen: false,
  editingPrompt: false,
  hasSaveDraft: false,
  saving: false,
};

describe("AI 页安全休眠判据", () => {
  it("隐藏、无流、无附件、无在途选择器、无弹层/编辑/保存时才可休眠", () => {
    expect(AI_PAGE_SLEEP_IDLE_MS).toBeGreaterThan(0);
    expect(canSleepAiPage(safe)).toBe(true);
    expect(canSleepAiPage({ ...safe, open: true })).toBe(false);
    expect(canSleepAiPage({ ...safe, busy: true })).toBe(false);
    expect(canSleepAiPage({ ...safe, pendingAttachmentCount: 1 })).toBe(false);
    expect(canSleepAiPage({ ...safe, pendingPickCount: 1 })).toBe(false);
    expect(canSleepAiPage({ ...safe, overlayOpen: true })).toBe(false);
    expect(canSleepAiPage({ ...safe, editingPrompt: true })).toBe(false);
    expect(canSleepAiPage({ ...safe, hasSaveDraft: true })).toBe(false);
    expect(canSleepAiPage({ ...safe, saving: true })).toBe(false);
  });
});

describe("AI 页会话草稿/滚动记忆（模块级、内存）", () => {
  beforeEach(() => resetAiPageSession());

  it("初始为空；写入草稿与滚动/贴底标记可读回，reset 清空", () => {
    expect(readAiPageSession()).toEqual({ draft: "", scrollTop: 0, atBottom: true });
    writeAiPageDraft("还没发的文字");
    writeAiPageScroll(123.6, false);
    expect(readAiPageSession()).toEqual({ draft: "还没发的文字", scrollTop: 124, atBottom: false });
    writeAiPageScroll(Number.NaN, true);
    expect(readAiPageSession()).toEqual({ draft: "还没发的文字", scrollTop: 0, atBottom: true });
    resetAiPageSession();
    expect(readAiPageSession()).toEqual({ draft: "", scrollTop: 0, atBottom: true });
  });
});
