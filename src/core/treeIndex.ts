import type { TreeNode } from "./sharedTypes.js";

export interface TreeIndex {
  childrenByParent: ReadonlyMap<string | null, readonly TreeNode[]>;
  visibleIds: ReadonlySet<string>;
}

/** Builds the sorted child index once per node/query change instead of scanning all nodes per row. */
export function buildTreeIndex(nodes: TreeNode[], query: string): TreeIndex {
  const children = new Map<string | null, TreeNode[]>();
  for (const node of nodes) {
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  for (const siblings of children.values()) siblings.sort((a, b) => a.sortOrder - b.sortOrder);

  if (!query) return { childrenByParent: children, visibleIds: new Set(nodes.map((node) => node.id)) };

  const visibleIds = new Set<string>();
  const matchesMemo = new Map<string, boolean>();
  const visiting = new Set<string>();
  const matches = (node: TreeNode): boolean => {
    const known = matchesMemo.get(node.id);
    if (known !== undefined) return known;
    if (visiting.has(node.id)) return false;
    visiting.add(node.id);
    // 折叠与搜索链路同口径（CORE-10：locale-independent，toLocaleLowerCase 会随宿主 locale 变形）
    const direct = node.title.toLowerCase().includes(query.toLowerCase());
    const descendant = (children.get(node.id) ?? []).some(matches);
    visiting.delete(node.id);
    const result = direct || descendant;
    matchesMemo.set(node.id, result);
    if (result) visibleIds.add(node.id);
    return result;
  };

  for (const node of nodes) matches(node);
  return { childrenByParent: children, visibleIds };
}
export function visibleTreeChildren(index: TreeIndex, parentId: string | null): readonly TreeNode[] {
  return (index.childrenByParent.get(parentId) ?? []).filter(node => index.visibleIds.has(node.id));
}

export interface VisibleTreeRow {
  node: TreeNode;
  depth: number;
  siblingPosition: number;
  siblingCount: number;
}

export function visibleTreeRows(
  index: TreeIndex,
  roots: readonly TreeNode[],
  expanded: ReadonlySet<string>,
): VisibleTreeRow[] {
  const rows: VisibleTreeRow[] = [];
  const seen = new Set<string>();
  const pending: VisibleTreeRow[] = [];
  const push = (siblings: readonly TreeNode[], depth: number) => {
    for (let i = siblings.length - 1; i >= 0; i--) {
      pending.push({ node: siblings[i], depth, siblingPosition: i + 1, siblingCount: siblings.length });
    }
  };
  push(roots, 0);
  while (pending.length) {
    const row = pending.pop()!;
    if (!index.visibleIds.has(row.node.id) || seen.has(row.node.id)) continue;
    seen.add(row.node.id);
    rows.push(row);
    if (expanded.has(row.node.id)) push(visibleTreeChildren(index, row.node.id), row.depth + 1);
  }
  return rows;
}
