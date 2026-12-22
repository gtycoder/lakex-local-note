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

export type MindLayoutKey =
  | "right"
  | "left"
  | "standard"
  | "upward"
  | "downward"
  | "right-bottom-indented"
  | "right-top-indented"
  | "left-top-indented"
  | "left-bottom-indented";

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
export const MIND_LAYOUT_OPTIONS: readonly MindChoice<MindLayoutKey>[] = [
  { key: "standard", zh: "思维导图", en: "Mind map" },
  { key: "right", zh: "右向逻辑图", en: "Right logic" },
  { key: "left", zh: "左向逻辑图", en: "Left logic" },
  { key: "upward", zh: "向上逻辑图", en: "Upward logic" },
  { key: "downward", zh: "向下逻辑图", en: "Downward logic" },
  { key: "right-top-indented", zh: "右上缩进", en: "Right top indented" },
  { key: "right-bottom-indented", zh: "右下缩进", en: "Right bottom indented" },
  { key: "left-top-indented", zh: "左上缩进", en: "Left top indented" },
  { key: "left-bottom-indented", zh: "左下缩进", en: "Left bottom indented" },
];

export const MIND_BRANCH_SHAPE_OPTIONS: readonly MindChoice<MindBranchShapeKey>[] = [
  { key: "bight", zh: "弯曲", en: "Curved" },
  { key: "polyline", zh: "折线", en: "Polyline" },
];

export const MIND_NODE_SHAPE_OPTIONS: readonly MindChoice<MindNodeShapeKey>[] = [
  { key: "round-rectangle", zh: "圆角矩形", en: "Rounded rectangle" },
  { key: "underline", zh: "下划线", en: "Underline" },
];

export const MIND_MARKER_VALUES = [1, 2, 3, 4, 5, 6, 7] as const;

/** 1-3 是语雀同款醒目色，4-7 用由浅到深的灰。 */
export const MIND_PRIORITY_COLORS: Record<number, string> = {
  1: "#e15b64",
  2: "#e8892d",
  3: "#ddb62f",
  4: "#a3a9b1",
  5: "#949ba4",
  6: "#838b95",
  7: "#707983",
};

export const MIND_FLAG_COLORS: Record<number, string> = {
  1: "#df5d67",
  2: "#e8892d",
  3: "#ddb62f",
  4: "#2fa662",
  5: "#4f8dd8",
  6: "#8866c4",
  7: "#8a929c",
};

export const MIND_FLAG_LABELS_ZH = ["红", "橙", "黄", "绿", "蓝", "紫", "灰"];
export const MIND_PROGRESS_LABELS_ZH = ["未开始", "25%", "50%", "75%", "进行中", "快完成", "已完成"];

/** 进度扇形的填充比例（1 = 最左的灰色时钟位，7 = 完成勾）。 */
export const MIND_PROGRESS_RATIOS = [0, 0.2, 0.4, 0.6, 0.8, 0.95, 1];

export const MIND_MARKER_GROUPS: readonly { kind: MindMarkerKind; zh: string; en: string }[] = [
  { kind: "priority", zh: "优先级", en: "Priority" },
  { kind: "progress", zh: "进度", en: "Progress" },
  { kind: "flag", zh: "旗帜", en: "Flag" },
];

const MARKER_KINDS: readonly MindMarkerKind[] = ["priority", "progress", "flag"];

export function isValidMarkerValue(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 7;
}

/**
 * 标记也镜像进 plait 原生 `data.emojis`（name 用 lakex 私有前缀）。
 * 这样 plait 的 NodeSpace 会自动在文字前留出 emoji 宽度，节点自动撑宽——
 * 不再用 DOM overlay 硬盖（语雀同款内联形态）。
 */
export const MIND_MARKER_EMOJI_PREFIX = "lakex-mind-marker:";
export function mindMarkerEmojiName(kind: MindMarkerKind, value: number): string {
  return `${MIND_MARKER_EMOJI_PREFIX}${kind}:${value}`;
}
export function parseMindMarkerEmojiName(name: unknown): { kind: MindMarkerKind; value: number } | null {
  if (typeof name !== "string" || !name.startsWith(MIND_MARKER_EMOJI_PREFIX)) return null;
  const parts = name.slice(MIND_MARKER_EMOJI_PREFIX.length).split(":");
  if (parts.length !== 2) return null;
  const kind = parts[0] as MindMarkerKind;
  const value = Number(parts[1]);
  if (!MARKER_KINDS.includes(kind) || !isValidMarkerValue(value)) return null;
  return { kind, value };
}

/** 从 element.data.mindMarkers（旧）或 data.emojis 里的 lakex 标记（新，优先）读合法三类标记。 */
export function readMindMarkers(element: unknown): MindMarkerState {
  const data = (element as { data?: { mindMarkers?: unknown; emojis?: unknown } } | null)?.data;
  const raw = data?.mindMarkers;
  const result: MindMarkerState = {};
  if (raw && typeof raw === "object") {
    for (const kind of MARKER_KINDS) {
      const value = (raw as Record<string, unknown>)[kind];
      if (isValidMarkerValue(value)) result[kind] = value;
    }
  }
  if (Array.isArray(data?.emojis)) {
    for (const item of data.emojis) {
      const parsed = parseMindMarkerEmojiName((item as { name?: unknown } | null)?.name);
      if (parsed) result[parsed.kind] = parsed.value;
    }
  }
  return result;
}

export function hasMindMarkers(element: unknown): boolean {
  const markers = readMindMarkers(element);
  return MARKER_KINDS.some((kind) => markers[kind] !== undefined);
}

/** 选同一个值 = 取消这个类的标记；选另一个值 = 替换（一类只有一个）。 */
export function nextMindMarkerValue(
  element: unknown,
  kind: MindMarkerKind,
  value: number,
): number | undefined {
  return readMindMarkers(element)[kind] === value ? undefined : value;
}

/** 把三个种类压成一行简写，用在菜单当前值提示上。 */
export function describeMindMarkers(element: unknown, isZh: boolean): string {
  const markers = readMindMarkers(element);
  const count = MARKER_KINDS.filter((kind) => markers[kind] !== undefined).length;
  if (!count) return isZh ? "无" : "None";
  return isZh ? `${count} 个` : `${count} set`;
}

/** 标记菜单按钮的 aria-label（也让测试能定位每颗按钮）。 */
export function mindMarkerAriaLabel(kind: MindMarkerKind, value: number, isZh: boolean): string {
  if (kind === "priority") return isZh ? `优先级 ${value}` : `Priority ${value}`;
  if (kind === "progress") {
    const index = Math.max(0, Math.min(MIND_PROGRESS_LABELS_ZH.length - 1, value - 1));
    const label = MIND_PROGRESS_LABELS_ZH[index];
    return isZh ? `进度 ${label}` : `Progress ${value}`;
  }
  const flag = MIND_FLAG_LABELS_ZH[value - 1] ?? String(value);
  return isZh ? `旗帜 ${flag}` : `Flag ${flag}`;
}
