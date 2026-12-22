/**
 * 画板思维导图的自定义标记渲染（DOM → SVG）。
 *
 * - 数据：element.data.mindMarkers（见 mindMapMenuModel.ts）。
 * - 落点：直接 append 到 plait 的 element g 里（SVG 坐标/缩放/平移自动跟着画布走）。
 * - 颜色/图形不依赖 React，不进 plait 内部状态，选择/拖拽/导出截图不干扰。
 * - 根节点 underline 形状：plait 的 underline 语义是「沿分支的下划线」，根没有入边，
 *   于是把根形状镜像到宿主 data-root-shape，由 CSS 给根文字补一条下划线。
 */
import { PlaitBoard } from "@plait/core";
export declare const MIND_MARKER_LAYER_CLASS = "lakex-mind-markers";
/** 标记被点击 → 悬浮条弹「同类型 1-7 + 删除」的更换条。 */
export declare const MIND_MARKER_CLICK_EVENT = "lakex:mind-marker-click";
/**
 * 全量重画（幂等）。调用点在 DrawnixBoardCore 的 board/scene effect（rAF 后），
 * 每次 scene 变化都会跑到；标记只占少数节点，成本可忽略。
 */
export declare function syncMindMapDecorations(board: PlaitBoard, rootEl: HTMLElement | null): void;
/**
 * 在 board 的 host SVG 上观察 DOM 变化，防止 plait 重绘（文本编辑 / 布局重排）把标记层冲掉。
 * 每个 DrawnixBoardCore 实例各装一条（页面上可能同时有多个画板）；sync 幂等，所以观察器
 * 自己触发的“补标记”不会反复重画（签名相同就跳过）。
 */
export declare function observeMindMapDecorations(board: PlaitBoard, rootEl: HTMLElement): () => void;
