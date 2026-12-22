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
} from "@plait/mind";
import type { MindElement } from "@plait/mind";
import {
  MIND_LAYOUT_OPTIONS,
  readMindMarkers,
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
      Transforms.setNode(board, { data } as never, path);
    });
  });
}

/** 概要：选中一个或多个（同一父级的）节点后，走 plait 原生 insertAbstract。 */
export function canAddMindAbstract(elements: MindElement[]): boolean {
  return elements.length > 0 && elements.every((element) => canSetAbstract(element));
}

export function addMindAbstract(board: PlaitBoard, elements: MindElement[]): void {
  MindTransforms.insertAbstract(board, elements as never);
}