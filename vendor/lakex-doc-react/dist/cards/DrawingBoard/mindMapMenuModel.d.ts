/**
 * 画板思维导图菜单的纯数据模型（无 React / 无 board 依赖，方便单测）。
 *
 * 对齐云端语雀思维导图的常用能力：结构（plait 9 种原生 layout）、分支样式（bight /
 * polyline）、节点形状、优先级 / 进度 / 旗帜标记、概要（plait abstract）。
 *
 * 标记是 Lakex 侧的自定义字段：`mindElement.data.mindMarkers`。
 *   { priority?: 1-7; progress?: 1-7; flag?: 1-7 }
 * 三个种类各最多一个值（选同值 = 取消，选同类的其它值 = 替换）。
 * 该字段随 plaitValue 一起序列化，不需要改 S3 / boardDoc 协议。
 */
export type MindLayoutKey = "right" | "left" | "standard" | "upward" | "downward" | "right-bottom-indented" | "right-top-indented" | "left-top-indented" | "left-bottom-indented";
export type MindBranchShapeKey = "bight" | "polyline";
export type MindNodeShapeKey = "round-rectangle" | "underline";
export type MindMarkerKind = "priority" | "progress" | "flag";
export interface MindChoice<K extends string> {
    key: K;
    zh: string;
    en: string;
}
export interface MindMarkerState {
    priority?: number;
    progress?: number;
    flag?: number;
}
/** 9 种 plait 原生 MindLayoutType（语雀 11 种，但上游只有这 9 种，先用原生的）。 */
export declare const MIND_LAYOUT_OPTIONS: readonly MindChoice<MindLayoutKey>[];
export declare const MIND_BRANCH_SHAPE_OPTIONS: readonly MindChoice<MindBranchShapeKey>[];
export declare const MIND_NODE_SHAPE_OPTIONS: readonly MindChoice<MindNodeShapeKey>[];
export declare const MIND_MARKER_VALUES: readonly [1, 2, 3, 4, 5, 6, 7];
/** 1-3 是语雀同款醒目色，4-7 用由浅到深的灰。 */
export declare const MIND_PRIORITY_COLORS: Record<number, string>;
export declare const MIND_FLAG_COLORS: Record<number, string>;
export declare const MIND_FLAG_LABELS_ZH: string[];
export declare const MIND_PROGRESS_LABELS_ZH: string[];
/** 进度扇形的填充比例（1 = 最左的灰色时钟位，7 = 完成勾）。 */
export declare const MIND_PROGRESS_RATIOS: number[];
export declare const MIND_MARKER_GROUPS: readonly {
    kind: MindMarkerKind;
    zh: string;
    en: string;
}[];
export declare function isValidMarkerValue(value: unknown): value is number;
/**
 * 标记也镜像进 plait 原生 `data.emojis`（name 用 lakex 私有前缀）。
 * 这样 plait 的 NodeSpace 会自动在文字前留出 emoji 宽度，节点自动撑宽——
 * 不再用 DOM overlay 硬盖（语雀同款内联形态）。
 */
export declare const MIND_MARKER_EMOJI_PREFIX = "lakex-mind-marker:";
export declare function mindMarkerEmojiName(kind: MindMarkerKind, value: number): string;
export declare function parseMindMarkerEmojiName(name: unknown): {
    kind: MindMarkerKind;
    value: number;
} | null;
/** 从 element.data.mindMarkers（旧）或 data.emojis 里的 lakex 标记（新，优先）读合法三类标记。 */
export declare function readMindMarkers(element: unknown): MindMarkerState;
export declare function hasMindMarkers(element: unknown): boolean;
/** 选同一个值 = 取消这个类的标记；选另一个值 = 替换（一类只有一个）。 */
export declare function nextMindMarkerValue(element: unknown, kind: MindMarkerKind, value: number): number | undefined;
/** 把三个种类压成一行简写，用在菜单当前值提示上。 */
export declare function describeMindMarkers(element: unknown, isZh: boolean): string;
/** 标记菜单按钮的 aria-label（也让测试能定位每颗按钮）。 */
export declare function mindMarkerAriaLabel(kind: MindMarkerKind, value: number, isZh: boolean): string;
