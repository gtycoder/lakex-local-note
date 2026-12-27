/**
 * AI 页安全休眠判据（261227）：离开/隐藏且安全时可空闲卸载，避免重页面长期常驻。
 *
 * 不安全（活跃流、未发送附件、选择器在途、弹层未关、编辑提问中、存文档中）⇒ 保持挂载，
 * 不丢 React 内不可持久化的状态（附件 data URL、编辑中文本等）。
 */
export const AI_PAGE_SLEEP_IDLE_MS = 15_000;

export interface AiPageSleepState {
  open: boolean;
  busy: boolean;
  pendingAttachmentCount: number;
  pendingPickCount: number;
  overlayOpen: boolean;
  editingPrompt: boolean;
  hasSaveDraft: boolean;
  saving: boolean;
}

export function canSleepAiPage(state: AiPageSleepState): boolean {
  return !state.open
    && !state.busy
    && state.pendingAttachmentCount === 0
    && state.pendingPickCount === 0
    && !state.overlayOpen
    && !state.editingPrompt
    && !state.hasSaveDraft
    && !state.saving;
}
