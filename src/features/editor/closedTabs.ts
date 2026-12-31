/**
 * 知识库「重新打开刚关闭的页签」纯栈逻辑（K2，261231）。
 *
 * 约束（docs/SPACE-UX-PROPOSAL.md §4.3 K2）：
 * · 只记知识库页签的 id / 标题（**不存正文快照**）；
 * · 会话内栈，最多 10 个，最近关闭的在栈顶（末尾），连续触发按最近 → 更早恢复；
 * · 同一篇重复关闭只保留最新一次（避免重开同一篇两次）；
 * · 仅设备本地内存，不进 localStorage / S3 / 数据库。
 */

export interface ClosedTabEntry {
  noteId: string;
  title: string;
}

export const MAX_CLOSED_TABS = 10;

/** 关闭一个页签：去重后追加到末尾，并按上限截断最旧项。返回新数组（不改入参）。 */
export function pushClosedTab(stack: readonly ClosedTabEntry[], entry: ClosedTabEntry, max = MAX_CLOSED_TABS): ClosedTabEntry[] {
  if (!entry.noteId || entry.noteId === "__split_group__") return [...stack];
  const next = stack.filter((item) => item.noteId !== entry.noteId);
  next.push({ noteId: entry.noteId, title: entry.title || "无标题" });
  return next.length > max ? next.slice(next.length - max) : next;
}

/** 取最近关闭的一项（不修改原栈；调用方自行 pop）。 */
export function peekClosedTab(stack: readonly ClosedTabEntry[]): ClosedTabEntry | null {
  return stack.length > 0 ? stack[stack.length - 1] : null;
}

/** 弹出栈顶（最近关闭的一项）。 */
export function popClosedTab(stack: readonly ClosedTabEntry[]): ClosedTabEntry[] {
  return stack.length > 0 ? stack.slice(0, -1) : [...stack];
}

/** 关闭被保存闸拦下（实际未关闭）时撤回刚才记下的条目。 */
export function dropClosedTab(stack: readonly ClosedTabEntry[], noteId: string): ClosedTabEntry[] {
  return stack.filter((item) => item.noteId !== noteId);
}

/** 判断页签是否属于知识库（日记页签不记；旧会话缺 space 时按日记条目集合兜底）。 */
export function isLibraryClosedTab(tab: { noteId: string; space?: "library" | "diary" }, diaryNoteIds: ReadonlySet<string>): boolean {
  return tab.space ? tab.space === "library" : !diaryNoteIds.has(tab.noteId);
}
