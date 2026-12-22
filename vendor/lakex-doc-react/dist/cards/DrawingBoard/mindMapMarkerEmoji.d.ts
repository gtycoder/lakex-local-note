import type { PlaitBoard } from "@plait/core";
import { type MindMarkerKind } from "./mindMapMenuModel";
export declare function buildMindMarkerSvg(kind: MindMarkerKind, value: number): SVGSVGElement;
/**
 * 覆盖 board.renderEmoji：lakex 私有 name 的 emoji 画成我们的标记 SVG，其它 emoji 交回
 * Drawnix 原实现。因为走 plait 的 EmojiGenerator，NodeSpace 会自动给文字前留位、节点自动变宽，
 * 与语雀的内联图标行为一致。
 */
export declare function installMindMarkerEmojiRenderer(board: PlaitBoard): void;
