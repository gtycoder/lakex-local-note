/**
 * 261224 · 内容锚点（Aexus readerContinuousViewport 的轻量版）。
 *
 * 只保存 scrollTop 绝对值在重排后会漂：字体/图片/折叠/撤销让内容高度变化，同一 scrollTop 已对应
 * 另一句话。这个工具在视口 40% 处找命中的块（带 id），记下 (id, 块内比例)，重排后按同一比例把它
 * 拉回同一行。找不到 id 的命中不猜，返回 null，调用方继续用原来的 scrollTop 方案。
 */
const ANCHOR_LINE_RATIO = 0.4;

export interface ScrollAnchor {
  id: string;
  /** 视口中的阅读线在这个块内的相对位置（0=块顶，1=块底）。 */
  ratio: number;
}

/** 取 scroller 当前视口 40% 行上的内容块。无稳定 id / 无布局时返回 null。 */
export function captureScrollAnchor(scroller: HTMLElement): ScrollAnchor | null {
  if (typeof document.elementFromPoint !== "function") return null;
  const box = scroller.getBoundingClientRect();
  if (!(box.width > 0) || !(box.height > 0)) return null;
  const line = box.top + box.height * ANCHOR_LINE_RATIO;
  const hit = document.elementFromPoint(box.left + box.width / 2, line);
  if (!hit || !scroller.contains(hit)) return null;
  let el: Element | null = hit;
  while (el && el !== scroller && !el.id) el = el.parentElement;
  if (!el || el === scroller) return null;
  const rect = el.getBoundingClientRect();
  if (!(rect.height > 0)) return null;
  return { id: el.id, ratio: Math.min(1, Math.max(0, (line - rect.top) / rect.height)) };
}

/** 重排后把锚点块中同一比例的位置拉回视口 40% 线。块已不存在返回 false。 */
export function restoreScrollAnchor(scroller: HTMLElement, anchor: ScrollAnchor): boolean {
  const el = document.getElementById(anchor.id);
  if (!el || !scroller.contains(el)) return false;
  const box = scroller.getBoundingClientRect();
  const line = box.top + box.height * ANCHOR_LINE_RATIO;
  const rect = el.getBoundingClientRect();
  if (!(rect.height > 0)) return false;
  const point = rect.top + rect.height * anchor.ratio;
  if (Math.abs(point - line) < 1) return true;
  scroller.scrollTop += point - line;
  return true;
}
