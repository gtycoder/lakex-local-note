/**
 * AI 设置变更事件（261231 第三轮）：设置页保存 AI 配置成功后派发；AI 写作空间监听后立即重读设置。
 *
 * 为什么需要：设置是应用内浮层，关闭它不会触发 window focus；只靠 focus 刷新会让「改默认模型/供应商」
 * 在 AI 写作里迟迟不生效。这里只做极轻的 window 自定义事件（不进 IPC、不进存储、不新增通道）。
 */
export const AI_SETTINGS_CHANGED_EVENT = "lakex:ai-settings-changed";

/** 派发「AI 设置已变更」（非浏览器环境 / 无 window 时静默跳过）。 */
export function notifyAiSettingsChanged(): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new Event(AI_SETTINGS_CHANGED_EVENT));
  } catch {
    /* 事件派发失败不影响设置已保存本身。 */
  }
}
