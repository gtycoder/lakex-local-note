/**
 * K8（261231）：知识库「新建文档」落点 = 当前活动文档的父级（与当前活动文档同父级的兄弟）；
 * 没有活动文档、活动文档是日记/不在目录树里时返回 null ⇒ 主进程 createNote 回落默认笔记本 /
 * 「未分类」（认固定 id，见 store.resolveParentNotebook）。不引入含义不清的「当前选中」。
 */
import type { TreeNode } from "../../lib/types";

export function resolveNewNoteParent(nodes: readonly TreeNode[], activeNoteId: string | null): string | null {
  if (!activeNoteId) return null;
  const active = nodes.find((node) => node.nodeType === "note" && node.noteFileId === activeNoteId);
  return active?.parentId ?? null;
}
