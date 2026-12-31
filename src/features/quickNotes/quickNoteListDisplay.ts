/**
 * 小记列表的纯展示函数（261231 Q6/Q9）：标题摘要清洗、命中高亮切分、清单/附件计数。
 *
 * 只改**展示**：不改 previewText、不改搜索判据（搜索仍走 core/quickNoteSearch 的轻量字段）。
 * 列表投影只带 previewText（首 120 字），所以清单计数是首屏近似值；附件只有 mime 类型清单，
 * 只能判「有没有附件」（不虚报数量）。
 */
import { isQuickNoteImageMime, quickNoteSummary } from "../../core/quickNoteModel";

/**
 * 去掉文本待办标记（`[ ]` / `[x]`）与常见 Markdown 噪声，供列表标题/摘要显示。
 * 列表预览是内核 text/plain 的截断，带 Markdown/待办前缀；原样展示会露出 `[ ]` / `**` 等源码符号。
 */
export function cleanQuickNoteListPreview(raw: string): string {
  let text = raw ?? "";
  // 图片语法去掉、链接保留文字
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  // 文本待办前缀：[ ] / [x] / [X]
  text = text.replace(/\[[ xX]?\]\s*/g, " ");
  // 分隔线 / 有序列表前缀（不属于正文文字）
  text = text.replace(/^\s{0,3}(?:[-*_]\s*){3,}$/gm, " ");
  text = text.replace(/^\s{0,3}\d+[.)]\s+/gm, "");
  // 行首标题 / 引用 / 列表符号
  text = text.replace(/^\s{0,3}(?:#{1,6}|>|[-*+])\s+/gm, "");
  // 行内格式符号（** / __ / ~~ / 反引号 / 单星号）
  text = text.replace(/[*_~`]+/g, "");
  return text.replace(/\s+/g, " ").trim();
}

/** 列表行标题 = 清洗后的摘要（前 30 字 + 省略号，空则「（无文字）」）。 */
export function quickNoteListLabel(previewText: string): string {
  const raw = cleanQuickNoteListPreview(previewText);
  if (!raw) return "（无文字）";
  const summary = quickNoteSummary(raw);
  return raw.length > summary.length ? `${summary}…` : summary;
}

/** 文本待办条目数（从 previewText 的 `[ ]` / `[x]` 标记计数；不读正文）。 */
export function countQuickNoteChecklist(previewText: string): number {
  return (previewText.match(/\[[ xX]?\]/g) ?? []).length;
}

/** 是否含非图片附件（列表投影只带 mime 类型，不虚报数量）。 */
export function hasQuickNoteAttachment(assetMimeTypes: readonly string[]): boolean {
  return assetMimeTypes.some((mime) => !isQuickNoteImageMime(mime));
}

export interface QuickNoteMatchSegment {
  text: string;
  hit: boolean;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 按当前搜索词把文本切成命中/未命中段（转义正则、大小写不敏感；纯展示）。 */
export function splitQuickNoteMatch(text: string, query: string): QuickNoteMatchSegment[] {
  const needle = query.trim();
  if (!needle || !text) return [{ text, hit: false }];
  const pattern = new RegExp(escapeRegExp(needle), "gi");
  const segments: QuickNoteMatchSegment[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match[0].length === 0) { pattern.lastIndex += 1; continue; }
    if (match.index > last) segments.push({ text: text.slice(last, match.index), hit: false });
    segments.push({ text: match[0], hit: true });
    last = match.index + match[0].length;
  }
  if (last === 0) return [{ text, hit: false }];
  if (last < text.length) segments.push({ text: text.slice(last), hit: false });
  return segments;
}
