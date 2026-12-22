/**
 * 画板思维导图的宿主装饰（261222 B2 起只余根下划线）：
 * - 标记改为 plait 原生 data.emojis + renderEmoji（见 mindMapMarkerEmoji.ts），不再 SVG overlay。
 * - 根节点 underline 形状：plait 的 underline 语义是「沿分支的下划线」，根没有入边，
 *   于是把根形状镜像到宿主 data-root-shape，由 CSS 给根文字补一条下划线。
 */
import { PlaitBoard } from "@plait/core";
import { PlaitMind } from "@plait/mind";

/** 标记被点击 → 悬浮条弹「同类型 1-7 + 删除」的更换条。 */
export const MIND_MARKER_CLICK_EVENT = "lakex:mind-marker-click";

/** 全量同步（幂等）。调用点在 DrawnixBoardCore 的 board/scene effect（rAF 后）。 */
export function syncMindMapDecorations(board: PlaitBoard, rootEl: HTMLElement | null): void {
  if (!rootEl) return;
  const hasUnderlineRoot = (board.children as unknown[]).some(
    (raw) => PlaitMind.isMind(raw) && (raw as { shape?: string }).shape === "underline",
  );
  if (hasUnderlineRoot) rootEl.dataset.rootShape = "underline";
  else delete rootEl.dataset.rootShape;
}

/**
 * 在 board 的 host SVG 上观察 DOM 变化，防止 plait 重绘（文本编辑 / 布局重排）把根下划线
 * data 属性冲掉。每 DrawnixBoardCore 实例一条；sync 幂等。
 */
export function observeMindMapDecorations(board: PlaitBoard, rootEl: HTMLElement): () => void {
  const host = PlaitBoard.getElementHost(board) as unknown as Node;
  let queued = false;
  let frame = 0;
  const schedule = () => {
    if (queued) return;
    queued = true;
    frame = window.requestAnimationFrame(() => {
      queued = false;
      syncMindMapDecorations(board, rootEl);
    });
  };
  const observer = new MutationObserver(schedule);
  observer.observe(host, { childList: true, subtree: true });
  schedule();
  return () => {
    observer.disconnect();
    if (frame) window.cancelAnimationFrame(frame);
  };
}
