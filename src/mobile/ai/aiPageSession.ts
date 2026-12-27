/**
 * AI 页可恢复会话（模块级内存，不落盘）：输入草稿与阅读位置。
 *
 * 会话消息/选中的会话本来就在 aiChatStore（模块级 + 设备本地历史）；AI 页空闲卸载后，
 * 重新进入要恢复「还没发的文字」和「看到哪了」。附件不在这里持久化：有未发送附件时
 * aiPageLifecycle 判定为不安全，组件保持挂载不卸载。
 */
export interface AiPageSessionState {
  draft: string;
  scrollTop: number;
  atBottom: boolean;
}

const INITIAL: AiPageSessionState = { draft: "", scrollTop: 0, atBottom: true };
let state: AiPageSessionState = { ...INITIAL };

export function readAiPageSession(): AiPageSessionState {
  return { ...state };
}

export function writeAiPageDraft(draft: string): void {
  state = { ...state, draft };
}

export function writeAiPageScroll(scrollTop: number, atBottom: boolean): void {
  state = { ...state, scrollTop: Number.isFinite(scrollTop) ? Math.max(0, Math.round(scrollTop)) : 0, atBottom: Boolean(atBottom) };
}

/** 测试用：清空模块级会话。 */
export function resetAiPageSession(): void {
  state = { ...INITIAL };
}
