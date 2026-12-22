/**
 * 画板思维导图菜单的 plait 原生写入口。
 *
 * 全部走 plait 自己的 Transforms / MindTransforms（带 undo、随 plaitValue 序列化）；
 * 不复制菜单逻辑、不改 lakex-drawnix 依赖。
 */
import {
  addSelectedElement,
  clearSelectedElement,
  getSelectedElements,
  PlaitBoard,
  PlaitHistoryBoard,
  Transforms,
} from "@plait/core";
import {
  MindQueries,
  MindTransforms,
  PlaitMind,
  canSetAbstract,
  getSelectedMindElements,
  getShapeByElement,
  getDefaultFontSizeForMindElement,
} from "@plait/mind";
import type { MindElement } from "@plait/mind";
import { getTextEditorsByElement, PropertyTransforms } from "@plait/common";
import { MarkTypes, PlaitMarkEditor, TextTransforms, type FontSizes } from "@plait/text-plugins";
import {
  MIND_LAYOUT_OPTIONS,
  mindMarkerEmojiName,
  parseMindMarkerEmojiName,
  readMindMarkers,
  type MindMarkerState,
  type MindBranchShapeKey,
  type MindLayoutKey,
  type MindMarkerKind,
  type MindNodeShapeKey,
} from "./mindMapMenuModel";

/** 只返回「选区全部是思维导图节点」的选区；混选返回 null（不能把导图属性写到几何图形上）。 */
export function getMindSelection(board: PlaitBoard): MindElement[] | null {
  const selected = getSelectedElements(board);
  if (!selected.length) return null;
  const minds = getSelectedMindElements(board, selected) as MindElement[];
  return minds.length === selected.length ? minds : null;
}

/**
 * 菜单点击的 pointerup 可能先把 plait 的选区清掉（左键预选场景），而
 * MindTransforms.setLayout / setShape 只作用于 `getSelectedElements(board)`。
 * 所以执行这两种 transform 前要把菜单捕获的 elements 重新放回选区（不再依赖当前选区）。
 */
export function ensureMindElementsSelected(board: PlaitBoard, elements: MindElement[]): void {
  const selected = getSelectedElements(board);
  const same =
    selected.length === elements.length && elements.every((element) => selected.includes(element));
  if (same) return;
  clearSelectedElement(board);
  addSelectedElement(board, elements);
}

/** 当前生效的结构（根 = 自身 layout / 默认 standard；子节点 = 含祖先方向的修正值）。 */
export function getCommonMindLayout(board: PlaitBoard, elements: MindElement[]): MindLayoutKey | null {
  if (!elements.length) return null;
  const values = elements.map((element) => {
    try {
      return MindQueries.getCorrectLayoutByElement(board, element) as MindLayoutKey;
    } catch {
      return ((element as { layout?: MindLayoutKey }).layout ?? "standard") as MindLayoutKey;
    }
  });
  return values.every((value) => value === values[0]) ? values[0] : null;
}

/**
 * 结构选项：根节点 = 9 种都可选；分支节点受方向约束，用 plait 的
 * `getAvailableSubLayoutsByElement` 过滤（拿不到时退回全量，至少保证功能在）。
 */
export function getMindLayoutChoices(board: PlaitBoard, elements: MindElement[]): typeof MIND_LAYOUT_OPTIONS {
  if (elements.some((element) => PlaitMind.isMind(element))) return MIND_LAYOUT_OPTIONS;
  let allowed: Set<string> | null = null;
  try {
    for (const element of elements) {
      const list = MindQueries.getAvailableSubLayoutsByElement(board, element);
      if (!list || !list.length) {
        allowed = null;
        break;
      }
      const current = new Set<string>(list as string[]);
      if (allowed === null) {
        allowed = current;
      } else {
        const intersection = new Set<string>();
        for (const key of allowed) if (current.has(key)) intersection.add(key);
        allowed = intersection;
      }
    }
  } catch {
    allowed = null;
  }
  if (!allowed || !allowed.size) return MIND_LAYOUT_OPTIONS;
  const filtered = MIND_LAYOUT_OPTIONS.filter((option) => allowed!.has(option.key));
  return filtered.length ? filtered : MIND_LAYOUT_OPTIONS;
}

export function applyMindLayout(board: PlaitBoard, elements: MindElement[], layout: MindLayoutKey): void {
  ensureMindElementsSelected(board, elements);
  MindTransforms.setLayout(board, layout as never);
}

/** 形状（圆角矩形 / 下划线）——plait 原生的 node shape。 */
export function getCommonMindShape(board: PlaitBoard, elements: MindElement[]): MindNodeShapeKey | null {
  if (!elements.length) return null;
  const values = elements.map((element) => getShapeByElement(board, element) as MindNodeShapeKey);
  return values.every((value) => value === values[0]) ? values[0] : null;
}

export function applyMindShape(board: PlaitBoard, elements: MindElement[], shape: MindNodeShapeKey): void {
  ensureMindElementsSelected(board, elements);
  MindTransforms.setShape(board, shape as never);
}

/**
 * 分支样式的落点：plait 的 branchShape 存在「父节点」上，控制它到所有子节点的连线
 * （drawLogicLink / drawIndentedLink 读的是 parent.origin.branchShape）。
 * 所以选中的节点自己 = 这一支的样式；原生 MindTransforms.setBranchShape 本来就是
 * 把属性写到选中元素上的，这里只负责把菜单捕获的选区恢复回来再调用。
 */
export function getCommonMindBranchShape(
  _board: PlaitBoard,
  elements: MindElement[],
): MindBranchShapeKey | null {
  if (!elements.length) return null;
  const values = elements.map((element) => ((element as { branchShape?: MindBranchShapeKey }).branchShape ?? "bight"));
  return values.every((value) => value === values[0]) ? values[0] : null;
}

export function applyMindBranchShape(
  board: PlaitBoard,
  elements: MindElement[],
  branchShape: MindBranchShapeKey,
): void {
  if (!elements.length) return;
  ensureMindElementsSelected(board, elements);
  MindTransforms.setBranchShape(board, branchShape as never);
}

/** 选区里所有元素都已有这个值 → 点它取消；否则把它统一设上去（同类替换）。 */
export function getCommonMindMarker(elements: MindElement[], kind: MindMarkerKind): number | null {
  if (!elements.length) return null;
  const values = elements.map((element) => readMindMarkers(element)[kind]);
  if (values[0] === undefined) return null;
  return values.every((value) => value === values[0]) ? (values[0] as number) : null;
}

/** 标记镜像进 data.emojis：保留其它真 emoji，重排 lakex 标记三类（priority→progress→flag）。 */
function markerEmojisFrom(markers: MindMarkerState, previous: unknown): { name: string }[] {
  const other = Array.isArray(previous)
    ? previous.filter((item) => !parseMindMarkerEmojiName((item as { name?: unknown } | null)?.name))
    : [];
  const mine: { name: string }[] = [];
  (["priority", "progress", "flag"] as const).forEach((kind) => {
    const value = markers[kind];
    if (value !== undefined) mine.push({ name: mindMarkerEmojiName(kind, value) });
  });
  return [...other, ...mine] as { name: string }[];
}

export function applyMindMarker(
  board: PlaitBoard,
  elements: MindElement[],
  kind: MindMarkerKind,
  value: number,
): void {
  const allHaveValue =
    elements.length > 0 && elements.every((element) => readMindMarkers(element)[kind] === value);
  ensureMindElementsSelected(board, elements);
  const paths = elements.map((element) => PlaitBoard.findPath(board, element));
  PlaitHistoryBoard.withNewBatch(board, () => {
    elements.forEach((element, index) => {
      const markers = { ...readMindMarkers(element) };
      if (allHaveValue) delete markers[kind];
      else markers[kind] = value;
      const data = { ...(element.data as unknown as Record<string, unknown>) };
      if (Object.keys(markers).length) data.mindMarkers = markers;
      else delete data.mindMarkers;
      const emojis = markerEmojisFrom(markers, data.emojis);
      if (emojis.length) data.emojis = emojis;
      else delete data.emojis;
      Transforms.setNode(board, { data } as never, paths[index]);
    });
  });
}

export function clearMindMarkers(board: PlaitBoard, elements: MindElement[]): void {
  ensureMindElementsSelected(board, elements);
  const paths = elements.map((element) => PlaitBoard.findPath(board, element));
  PlaitHistoryBoard.withNewBatch(board, () => {
    paths.forEach((path, index) => {
      const data = { ...(elements[index].data as unknown as Record<string, unknown>) };
      delete data.mindMarkers;
      const emojis = markerEmojisFrom({}, data.emojis);
      if (emojis.length) data.emojis = emojis;
      else delete data.emojis;
      Transforms.setNode(board, { data } as never, path);
    });
  });
}

/**
 * 旧格式（只有 data.mindMarkers，没有 data.emojis）迁移：否则不会预留文字前空间。
 * 由 DrawnixBoardCore 在 board 就绪后调用一次；无旧数据则零写入。
 */
export function migrateMindMarkersToEmojis(board: PlaitBoard): boolean {
  const pending: { path: ReturnType<typeof PlaitBoard.findPath>; data: Record<string, unknown> }[] = [];
  const visit = (elements: unknown[]) => {
    for (const raw of elements) {
      const element = raw as MindElement;
      if (!element || typeof element !== "object") continue;
      if (PlaitMind.isMind(element)) {
        const markers = readMindMarkers(element);
        const data = element.data as unknown as Record<string, unknown>;
        const emojis = Array.isArray(data.emojis) ? data.emojis : [];
        const hasMarkerEmoji = emojis.some((item) => !!parseMindMarkerEmojiName((item as { name?: unknown } | null)?.name));
        if (Object.keys(markers).length && !hasMarkerEmoji) {
          pending.push({
            path: PlaitBoard.findPath(board, element),
            data: { ...data, emojis: markerEmojisFrom(markers, data.emojis) },
          });
        }
      }
      if (Array.isArray((element as { children?: unknown[] }).children)) {
        visit((element as { children: unknown[] }).children);
      }
    }
  };
  visit(board.children as unknown[]);
  if (!pending.length) return false;
  PlaitHistoryBoard.withNewBatch(board, () => {
    pending.forEach(({ path, data }) => Transforms.setNode(board, { data } as never, path));
  });
  return true;
}

/** 概要：选中一个或多个（同一父级的）节点后，走 plait 原生 insertAbstract。 */
export function canAddMindAbstract(elements: MindElement[]): boolean {
  return elements.length > 0 && elements.every((element) => canSetAbstract(element));
}

export function addMindAbstract(board: PlaitBoard, elements: MindElement[]): void {
  MindTransforms.insertAbstract(board, elements as never);
}
/** 文字样式：字号 / 颜色 / B I U（从 mind topic 的 marks 读取，按语雀式菜单用）。 */
export const MIND_TEXT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32] as const;
export const MIND_TEXT_COLORS = ["#1f2329", "#d83931", "#de7802", "#2aa257", "#3370ff", "#8f43c8", "#8a8f99"] as const;
export type MindTextMark = "bold" | "italic" | "strike" | "underline";
export type MindTextAlign = "left" | "center" | "right";

function mindTopicMarks(element: MindElement): Record<string, unknown> {
  try {
    return (PlaitMarkEditor.getMarksByElement((element as { data?: { topic?: unknown } }).data?.topic as never) ?? {});
  } catch {
    return {};
  }
}

export function getCommonMindFontSize(elements: MindElement[]): number | null {
  if (!elements.length) return null;
  const values = elements.map((element) => {
    const raw = Number(mindTopicMarks(element)[MarkTypes.fontSize]);
    if (Number.isFinite(raw) && raw > 0) return raw;
    try {
      return getDefaultFontSizeForMindElement(element as never) ?? 14;
    } catch {
      return 14;
    }
  });
  return values.every((value) => value === values[0]) ? values[0] : null;
}

export function getCommonMindTextColor(elements: MindElement[]): string | null {
  if (!elements.length) return null;
  const colors = elements.map((element) => String(mindTopicMarks(element)[MarkTypes.color] ?? ""));
  return colors.every((color) => color === colors[0]) ? colors[0] || null : null;
}

export function getCommonMindTextMark(elements: MindElement[], mark: MindTextMark): boolean {
  if (!elements.length) return false;
  const key = MarkTypes[mark];
  return elements.every((element) => !!mindTopicMarks(element)[key]);
}

function mindEditors(elements: MindElement[]): unknown[] {
  const editors: unknown[] = [];
  for (const element of elements) {
    try {
      editors.push(...((getTextEditorsByElement(element as never) as unknown[]) ?? []));
    } catch {
      // ignore
    }
  }
  return editors;
}

export function applyMindFontSize(board: PlaitBoard, elements: MindElement[], size: number): void {
  ensureMindElementsSelected(board, elements);
  const editors = mindEditors(elements) as never[];
  let defaultFontSize = 14;
  try {
    defaultFontSize = getDefaultFontSizeForMindElement(elements[0] as never) ?? 14;
  } catch {
    // use 14
  }
  TextTransforms.setFontSize(board, String(size) as FontSizes, defaultFontSize, editors.length ? editors : undefined);
}

export function applyMindTextColor(board: PlaitBoard, elements: MindElement[], color: string | null): void {
  ensureMindElementsSelected(board, elements);
  const editors = mindEditors(elements) as never[];
  TextTransforms.setTextColor(board, color, undefined, editors.length ? editors : undefined);
}

export function toggleMindTextMark(board: PlaitBoard, elements: MindElement[], mark: MindTextMark): void {
  ensureMindElementsSelected(board, elements);
  const editors = mindEditors(elements) as never[];
  TextTransforms.setTextMarks(board, MarkTypes[mark], editors.length ? editors : undefined);
}
/** 261222 B6：会包括在新「外观」按钮里的边框色/背景色（原 Drawnix 三条按钮合并）。 */
export function applyMindFillColor(board: PlaitBoard, elements: MindElement[], color: string | null): void {
  ensureMindElementsSelected(board, elements);
  PropertyTransforms.setFillColor(board, color, {});
}

export function applyMindStrokeColor(board: PlaitBoard, elements: MindElement[], color: string | null): void {
  ensureMindElementsSelected(board, elements);
  PropertyTransforms.setStrokeColor(board, color, {});
}

export function getCommonMindTextAlign(elements: MindElement[]): MindTextAlign {
  if (!elements.length) return "left";
  const aligns = elements.map((element) => {
    const topic = (element as unknown as { data?: { topic?: { align?: string } } }).data?.topic;
    return topic?.align === "center" || topic?.align === "right" ? topic.align : "left";
  });
  return aligns.every((value) => value === aligns[0]) ? (aligns[0] as MindTextAlign) : "left";
}

export function applyMindTextAlign(board: PlaitBoard, elements: MindElement[], align: MindTextAlign): void {
  ensureMindElementsSelected(board, elements);
  const editors = mindEditors(elements) as never[];
  TextTransforms.setTextAlign(board, align as never, editors.length ? editors : undefined);
}
