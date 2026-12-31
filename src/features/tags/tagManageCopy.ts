/**
 * 标签合并 / 改名撞名 / 删除的**用户可见确认文案与处理口径**（桌面单一来源，T2）。
 *
 * 两个入口共用：标签空间目录（⋯ 合并到… / 行内改名撞名）与标签管理弹窗（QuickNoteTagManager）。
 * 参考反例 flomo：重命名遇同名自动合并不可撤销 ⇒ Lakex 必须**先确认、再执行**，绝不静默合并。
 * 移动端文案在 src/mobile/tags/tagManageCopy.ts（两端 UI 独立，不互相 import）。
 */
import type { ConfirmOptions } from "../../hooks/useConfirm";

/** 合并影响面：能拆成文档/小记就写「a 篇文档、b 条小记」；只有总数时退回「N 条关联」。 */
export type TagMergeImpact = { docCount: number; quickNoteCount: number } | { total: number };

/** 合并提示（与移动端同句）：源标签消失；内容保留，引用改到目标标签。 */
export const MERGE_TAG_HINT = "合并后源标签消失；文档与小记会保留，引用改到目标标签。";

const impactText = (impact: TagMergeImpact): string =>
  "total" in impact ? `${impact.total} 条关联` : `${impact.docCount} 篇文档、${impact.quickNoteCount} 条小记`;

/** 合并后果说明（合并确认与改名撞名确认共用同一句）。 */
export function mergeTagConsequence(sourceName: string, targetName: string, impact: TagMergeImpact): string {
  return `合并后源标签「${sourceName}」消失，影响的 ${impactText(impact)}会改为「${targetName}」；文档与小记本身保留，合并不可撤销。`;
}

/** 目录 ⋯「合并到…」与管理弹窗「合并」共用：先确认，再走合并写通道。 */
export function mergeTagConfirmOptions(sourceName: string, targetName: string, impact: TagMergeImpact): ConfirmOptions {
  return {
    title: `把「${sourceName}」合并到「${targetName}」？`,
    body: mergeTagConsequence(sourceName, targetName, impact),
    confirmText: "合并",
    cancelText: "取消",
    danger: true,
  };
}

/**
 * 行内改名命中已有标签：询问「合并到已有标签「X」？」或「换个名字」。
 * 取消 = 换个名字（保留编辑态）；确认走与合并完全相同的写通道与确认文案口径。
 */
export function renameTagConflictConfirmOptions(sourceName: string, targetName: string, impact: TagMergeImpact): ConfirmOptions {
  return {
    title: `已存在标签「${targetName}」`,
    body: `是否把「${sourceName}」合并到已有标签「${targetName}」？` + mergeTagConsequence(sourceName, targetName, impact),
    confirmText: "合并到已有标签",
    cancelText: "换个名字",
    danger: true,
  };
}

/** 删除标签确认（只移除关系、不删内容；与目录/管理弹窗共用）。 */
export function deleteTagConfirmOptions(name: string, impact: TagMergeImpact): ConfirmOptions {
  const body = "total" in impact
    ? `会同时移除文档和小记上的该标签（引用 ${impact.total} 条关联）；文档与小记本身不会被删除。`
    : `会同时移除文档与小记上的该标签（引用 ${impact.docCount} 篇文档、${impact.quickNoteCount} 条小记）；文档与小记本身不会被删除。`;
  return { title: `删除标签「${name}」？`, body, confirmText: "删除标签", danger: true };
}

/** T7 未使用标签：批量删除确认（说明只移除标签，不删文档与小记）。 */
export function deleteUnusedTagsConfirmOptions(count: number): ConfirmOptions {
  return {
    title: `删除 ${count} 个未使用标签？`,
    body: "这些标签没有关联任何文档或小记；只移除标签，不删文档与小记。",
    confirmText: "删除标签",
    danger: true,
  };
}

/** T7 未使用标签：批量合并确认（复用合并口径，只移除标签，不删文档与小记）。 */
export function mergeUnusedTagsConfirmOptions(count: number, targetName: string): ConfirmOptions {
  return {
    title: `把 ${count} 个未使用标签合并到「${targetName}」？`,
    body: `合并后这 ${count} 个源标签消失；只移除标签，不删文档与小记，合并不可撤销。`,
    confirmText: "合并",
    danger: true,
  };
}

/** 恢复默认顺序确认（清本机手动排序，回到新的在前）。 */
export const RESET_TAG_ORDER_CONFIRM: ConfirmOptions = {
  title: "恢复默认顺序？",
  body: "会清除本机的手动排序，标签目录回到「新的在前」；标签与关联内容不受影响。",
  confirmText: "恢复默认",
  cancelText: "取消",
};

/** 完成后的轻提示文案（onNotify → App showNotice；组件里不另造第二套 toast）。 */
export const tagNotice = {
  renamed: (name: string) => `已重命名标签为「${name}」`,
  merged: (sourceName: string, targetName: string) => `已把「${sourceName}」合并到「${targetName}」`,
  deleted: (name: string) => `已删除标签「${name}」`,
  removedTag: (name: string) => `已移除标签「${name}」`,
  resetOrder: () => "已恢复默认顺序",
  unusedDeleted: (count: number) => `已删除 ${count} 个未使用标签`,
  unusedMerged: (count: number, targetName: string) => `已把 ${count} 个未使用标签合并到「${targetName}」`,
  batchRemoved: (count: number, tagNames: readonly string[]) => {
    const names = tagNames.filter(Boolean);
    if (names.length > 1) return `已从 ${count} 条内容移除 ${names.length} 个标签`;
    if (names.length === 1) return `已从 ${count} 条内容移除标签「${names[0]}」`;
    return `已从 ${count} 条内容移除标签`;
  },
  batchAdded: (count: number, tagName: string) => tagName ? `已为 ${count} 条内容添加标签「${tagName}」` : `已为 ${count} 条内容添加标签`,
};
