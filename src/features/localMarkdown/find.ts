/**
 * 本地 Markdown 文内查找（F3）纯逻辑：大小写不敏感的非重叠匹配、命中索引环形步进与调和。
 * 渲染态（ProseMirror decoration）与源码态（CodeMirror decoration）共用这里的匹配与计数口径。
 */

export interface FindMatch {
  /** 文档内偏移（CodeMirror doc offset / ProseMirror document position）。 */
  from: number;
  to: number;
}

export interface FindMatchReport {
  count: number;
  /** 命中超过上限：计数仅为上限值，UI 显示 `n/m+`。 */
  truncated: boolean;
}

/** 单次查找最多收集的命中（防超大文档把 decoration / 数组撑爆；与移动端查找同一量级）。 */
export const MAX_FIND_MATCHES = 1000;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 大小写不敏感、非重叠地收集文本命中；到上限即停并标记 truncated。 */
export function findMatchRanges(text: string, query: string, limit = MAX_FIND_MATCHES): { matches: FindMatch[]; truncated: boolean } {
  if (!text || !query || limit < 0) return { matches: [], truncated: false };
  const pattern = escapeRegExp(query);
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, "giu");
  } catch {
    try { regex = new RegExp(pattern, "gi"); } catch { return { matches: [], truncated: false }; }
  }
  const matches: FindMatch[] = [];
  let truncated = false;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (matches.length >= limit) { truncated = true; break; }
    const length = match[0].length;
    if (length === 0) { regex.lastIndex += 1; continue; }
    matches.push({ from: match.index, to: match.index + length });
  }
  return { matches, truncated };
}

/** 命中序号环形步进（count<=0 返回 0；无当前命中时向前从 0 开始、向后从末条开始）。 */
export function nextFindIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  if (current < 0) return delta >= 0 ? 0 : count - 1;
  return ((current + delta) % count + count) % count;
}

/** 重算后把当前命中夹回合法区间（尽量保持原位，不把用户跳回第一条）。 */
export function reconcileFindIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.floor(index) || 0));
}
