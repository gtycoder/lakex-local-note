/**
 * 画板思维导图菜单的 plait 原生写入口。
 *
 * 全部走 plait 自己的 Transforms / MindTransforms（带 undo、随 plaitValue 序列化）；
 * 不复制菜单逻辑、不改 lakex-drawnix 依赖。
 */
import { PlaitBoard } from "@plait/core";
import type { MindElement } from "@plait/mind";
import { MIND_LAYOUT_OPTIONS, type MindBranchShapeKey, type MindLayoutKey, type MindMarkerKind, type MindNodeShapeKey } from "./mindMapMenuModel";
/** 只返回「选区全部是思维导图节点」的选区；混选返回 null（不能把导图属性写到几何图形上）。 */
export declare function getMindSelection(board: PlaitBoard): MindElement[] | null;
/**
 * 菜单点击的 pointerup 可能先把 plait 的选区清掉（左键预选场景），而
 * MindTransforms.setLayout / setShape 只作用于 `getSelectedElements(board)`。
 * 所以执行这两种 transform 前要把菜单捕获的 elements 重新放回选区（不再依赖当前选区）。
 */
export declare function ensureMindElementsSelected(board: PlaitBoard, elements: MindElement[]): void;
/** 当前生效的结构（根 = 自身 layout / 默认 standard；子节点 = 含祖先方向的修正值）。 */
export declare function getCommonMindLayout(board: PlaitBoard, elements: MindElement[]): MindLayoutKey | null;
/**
 * 结构选项：根节点 = 9 种都可选；分支节点受方向约束，用 plait 的
 * `getAvailableSubLayoutsByElement` 过滤（拿不到时退回全量，至少保证功能在）。
 */
export declare function getMindLayoutChoices(board: PlaitBoard, elements: MindElement[]): typeof MIND_LAYOUT_OPTIONS;
export declare function applyMindLayout(board: PlaitBoard, elements: MindElement[], layout: MindLayoutKey): void;
/** 形状（圆角矩形 / 下划线）——plait 原生的 node shape。 */
export declare function getCommonMindShape(board: PlaitBoard, elements: MindElement[]): MindNodeShapeKey | null;
export declare function applyMindShape(board: PlaitBoard, elements: MindElement[], shape: MindNodeShapeKey): void;
/**
 * 分支样式的落点：plait 的 branchShape 存在「父节点」上，控制它到所有子节点的连线
 * （drawLogicLink / drawIndentedLink 读的是 parent.origin.branchShape）。
 * 所以选中的节点自己 = 这一支的样式；原生 MindTransforms.setBranchShape 本来就是
 * 把属性写到选中元素上的，这里只负责把菜单捕获的选区恢复回来再调用。
 */
export declare function getCommonMindBranchShape(_board: PlaitBoard, elements: MindElement[]): MindBranchShapeKey | null;
export declare function applyMindBranchShape(board: PlaitBoard, elements: MindElement[], branchShape: MindBranchShapeKey): void;
/** 选区里所有元素都已有这个值 → 点它取消；否则把它统一设上去（同类替换）。 */
export declare function getCommonMindMarker(elements: MindElement[], kind: MindMarkerKind): number | null;
export declare function applyMindMarker(board: PlaitBoard, elements: MindElement[], kind: MindMarkerKind, value: number): void;
export declare function clearMindMarkers(board: PlaitBoard, elements: MindElement[]): void;
/**
 * 旧格式（只有 data.mindMarkers，没有 data.emojis）迁移：否则不会预留文字前空间。
 * 由 DrawnixBoardCore 在 board 就绪后调用一次；无旧数据则零写入。
 */
export declare function migrateMindMarkersToEmojis(board: PlaitBoard): boolean;
/** 概要：选中一个或多个（同一父级的）节点后，走 plait 原生 insertAbstract。 */
export declare function canAddMindAbstract(elements: MindElement[]): boolean;
export declare function addMindAbstract(board: PlaitBoard, elements: MindElement[]): void;
/** 文字样式：字号 / 颜色 / B I U（从 mind topic 的 marks 读取，按语雀式菜单用）。 */
export declare const MIND_TEXT_SIZES: readonly [12, 14, 16, 18, 20, 24, 28, 32];
export declare const MIND_TEXT_COLORS: readonly ["#1f2329", "#d83931", "#de7802", "#2aa257", "#3370ff", "#8f43c8", "#8a8f99"];
export type MindTextMark = "bold" | "italic" | "strike" | "underline";
export type MindTextAlign = "left" | "center" | "right";
export declare function getCommonMindFontSize(elements: MindElement[]): number | null;
export declare function getCommonMindTextColor(elements: MindElement[]): string | null;
export declare function getCommonMindTextMark(elements: MindElement[], mark: MindTextMark): boolean;
export declare function applyMindFontSize(board: PlaitBoard, elements: MindElement[], size: number): void;
export declare function applyMindTextColor(board: PlaitBoard, elements: MindElement[], color: string | null): void;
export declare function toggleMindTextMark(board: PlaitBoard, elements: MindElement[], mark: MindTextMark): void;
/** 261222 B6：会包括在新「外观」按钮里的边框色/背景色（原 Drawnix 三条按钮合并）。 */
export declare function applyMindFillColor(board: PlaitBoard, elements: MindElement[], color: string | null): void;
export declare function applyMindStrokeColor(board: PlaitBoard, elements: MindElement[], color: string | null): void;
export declare function getCommonMindTextAlign(elements: MindElement[]): MindTextAlign;
export declare function applyMindTextAlign(board: PlaitBoard, elements: MindElement[], align: MindTextAlign): void;
