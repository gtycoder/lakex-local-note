/**
 * 小记「列表」视图左右分栏的宽度（设备本地展示偏好，不进 S3）。
 *
 * 布局 = [index 列表] 14px gap [全尺寸编辑器]：拖宽后由 CSS 变量 `--quick-notes-list-width`
 * 驱动 `.quick-notes-split--list` 的 grid-template-columns；没拖过不写变量，CSS 保持原
 * `minmax(220px, 300px)` 默认。夹取/读写是纯逻辑（单测见 quickNotesListWidth.test.ts），
 * 交互只在 QuickNotesWorkspace 走唯一实现 SplitHandle。
 */
import { writeLocalStorage } from "../../lib/localStorageSafe";

/** 设备本地键（沿用 SplitPane 的 `lakex-local-notes-v3.split.<key>` 家族）。 */
export const QUICK_NOTES_LIST_WIDTH_KEY = "lakex-local-notes-v3.split.quick-notes-list";
export const QUICK_NOTES_LIST_WIDTH_DEFAULT = 300;
export const QUICK_NOTES_LIST_WIDTH_MIN = 220;
export const QUICK_NOTES_LIST_WIDTH_MAX = 480;
/** 右栏（全尺寸编辑器）最小宽度。 */
export const QUICK_NOTES_LIST_MIN_RIGHT = 320;
/** 两栏之间的 grid gap（与 quick-notes.css 的 .quick-notes-split--list 一致；SplitHandle 的 minRight 不含 gap）。 */
export const QUICK_NOTES_LIST_GAP = 14;

/**
 * 夹取左栏宽度：静态 220–480，且给右栏留 320 + 14px gap；容器未知（<=0/NaN）时只做静态夹取。
 * 与 SplitHandle 的 clamp 同口径（它算 `containerWidth - minRight`，调用点传 minRight=320+gap）。
 */
export function clampQuickNotesListWidth(raw: number, containerWidth: number): number {
  if (!Number.isFinite(raw)) return QUICK_NOTES_LIST_WIDTH_DEFAULT;
  let upper = QUICK_NOTES_LIST_WIDTH_MAX;
  if (Number.isFinite(containerWidth) && containerWidth > 0) {
    upper = Math.min(QUICK_NOTES_LIST_WIDTH_MAX, containerWidth - QUICK_NOTES_LIST_GAP - QUICK_NOTES_LIST_MIN_RIGHT);
  }
  upper = Math.max(QUICK_NOTES_LIST_WIDTH_MIN, upper);
  return Math.round(Math.max(QUICK_NOTES_LIST_WIDTH_MIN, Math.min(upper, raw)));
}

/** 读设备本地记住的宽度：没存过/坏值 ⇒ null（= 不写变量，走 CSS 默认）。 */
export function readQuickNotesListWidth(): number | null {
  try {
    const raw = localStorage.getItem(QUICK_NOTES_LIST_WIDTH_KEY);
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return null;
    return clampQuickNotesListWidth(n, 0);
  } catch { return null; }
}

/** 写设备本地宽度（null = 双击复位：删键，回 CSS 默认）。 */
export function writeQuickNotesListWidth(next: number | null): void {
  try {
    if (next == null) localStorage.removeItem(QUICK_NOTES_LIST_WIDTH_KEY);
    else writeLocalStorage(QUICK_NOTES_LIST_WIDTH_KEY, String(clampQuickNotesListWidth(next, 0)));
  } catch { /* 配额/隐私模式：记不住也不影响本次会话 */ }
}
