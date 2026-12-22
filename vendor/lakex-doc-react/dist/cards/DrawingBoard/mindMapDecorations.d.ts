/**
 * 画板思维导图的宿主装饰（261222 B2 起只余根下划线）：
 * - 标记改为 plait 原生 data.emojis + renderEmoji（见 mindMapMarkerEmoji.ts），不再 SVG overlay。
 * - 根节点 underline 形状：plait 的 underline 语义是「沿分支的下划线」，根没有入边，
 *   于是把根形状镜像到宿主 data-root-shape，由 CSS 给根文字补一条下划线。
 */
import { PlaitBoard } from "@plait/core";
/** 标记被点击 → 悬浮条弹「同类型 1-7 + 删除」的更换条。 */
export declare const MIND_MARKER_CLICK_EVENT = "lakex:mind-marker-click";
/** 全量同步（幂等）。调用点在 DrawnixBoardCore 的 board/scene effect（rAF 后）。 */
export declare function syncMindMapDecorations(board: PlaitBoard, rootEl: HTMLElement | null): void;
/**
 * 在 board 的 host SVG 上观察 DOM 变化，防止 plait 重绘（文本编辑 / 布局重排）把根下划线
 * data 属性冲掉。每 DrawnixBoardCore 实例一条；sync 幂等。
 */
export declare function observeMindMapDecorations(board: PlaitBoard, rootEl: HTMLElement): () => void;
