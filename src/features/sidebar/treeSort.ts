/**
 * K6（261231）目录树纯视图排序：设备本地偏好；只影响展示，**不写 sort_order、不进同步**。
 * · manual（默认）：沿用 sort_order（用户拖拽顺序）；
 * · name：zh-CN 比较（同分回退手动顺序，保证稳定）；
 * · updated：最近更新在前（同分回退手动顺序）；
 * 排序结果用于 Sidebar 的树索引（含虚拟列表/多选可见顺序）；置顶区仍独立在普通目录之前。
 */
import type { TreeNode } from "../../lib/types";
import type { TreeIndex } from "../../core/treeIndex";

export type TreeSortMode = "manual" | "name" | "updated";

/** 设备本地键（不写库、不进 S3；登记于交付报告）。 */
export const TREE_SORT_KEY = "lakex-local-notes-v3.sidebar-sort";

export const TREE_SORT_OPTIONS: ReadonlyArray<{ id: TreeSortMode; label: string }> = [
  { id: "manual", label: "手动排序" },
  { id: "name", label: "按名称" },
  { id: "updated", label: "按最近更新" },
];

export const TREE_SORT_HINT: Record<TreeSortMode, string> = {
  manual: "",
  name: "按名称排序（仅本视图，拖拽已停用）",
  updated: "按最近更新排序（仅本视图，拖拽已停用）",
};

export function isTreeSortMode(value: unknown): value is TreeSortMode {
  return value === "manual" || value === "name" || value === "updated";
}

export function readTreeSortMode(): TreeSortMode {
  try {
    const raw = localStorage.getItem(TREE_SORT_KEY);
    return isTreeSortMode(raw) ? raw : "manual";
  } catch {
    return "manual";
  }
}

export function writeTreeSortMode(mode: TreeSortMode): void {
  try { localStorage.setItem(TREE_SORT_KEY, mode); } catch { /* 设备本地偏好写失败忽略 */ }
}

const nameCollator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });

function updatedMs(node: TreeNode): number {
  const parsed = Date.parse(node.updatedAt ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
}

/** 同级排序比较器：手动的 sortOrder 作为名称/时间的稳定回退，最后按 id 兜底。 */
export function compareTreeNodes(mode: TreeSortMode): (a: TreeNode, b: TreeNode) => number {
  if (mode === "name") {
    return (a, b) => nameCollator.compare(a.title || "", b.title || "") || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
  }
  if (mode === "updated") {
    return (a, b) => updatedMs(b) - updatedMs(a) || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
  }
  return (a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
}

/** 只在渲染层重排每个父级下的子节点顺序；不修改原节点/原索引/数据库。 */
export function sortTreeIndex(index: TreeIndex, mode: TreeSortMode): TreeIndex {
  if (mode === "manual") return index;
  const compare = compareTreeNodes(mode);
  const children = new Map<string | null, TreeNode[]>();
  for (const [parentId, siblings] of index.childrenByParent) {
    children.set(parentId, [...siblings].sort(compare));
  }
  return { childrenByParent: children, visibleIds: index.visibleIds };
}
