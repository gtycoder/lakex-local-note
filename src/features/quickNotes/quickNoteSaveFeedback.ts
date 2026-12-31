/** 小记连续记录反馈（261231 Q5）：已保存时刻文案 + 保存后是否该把焦点还给新草稿。 */
import { formatHm } from "../../core/dateFormat";

/** 「已保存 HH:MM」里的时刻（本地时间，24 小时制；复用 core/dateFormat.formatHm 单一来源）。 */
export function formatQuickNoteSavedAt(date: Date): string {
  return formatHm(date);
}

/**
 * 保存成功、新草稿挂载后是否恢复焦点：
 * - 用户点了别的控件（焦点在别处且不在写作卡动作行内）或开了浮层 ⇒ **不要抢焦点**；
 * - 焦点在 body（旧编辑器卸载后）或仍停在「小记一下 / 保存并同步 / 取消」动作行 ⇒ 还给新草稿。
 */
export function shouldRestoreCreateFocus(active: Element | null, hasOpenOverlay: boolean): boolean {
  if (hasOpenOverlay) return false;
  if (!active) return true;
  if (typeof document !== "undefined" && active === document.body) return true;
  if (typeof HTMLElement !== "undefined" && active instanceof HTMLElement && active.closest(".quick-note-composer-actions")) return true;
  return false;
}
