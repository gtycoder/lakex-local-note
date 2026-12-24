/**
 * 小记历史快照的跨端纯判据（桌面 quick-notes 库与移动端共用）。
 *
 * 与文档历史同一模型：快照 = 一条小记历史版本（gzip 正文文件 + 索引行），**只存本机**；
 * 冲突归档写快照而不是往小记回收站复制一条新 id 小记。
 */
import { extractAssetRefs } from "./assetNaming.js";
import type { StoredQuickNoteContent } from "./quickNoteModel.js";

/** 历史列表行（与桌面 list_quick_note_history / 移动 listQuickNoteHistory 同形）。 */
export interface QuickNoteHistorySummary {
  id: number;
  createdAt: string;
  size: number;
  contentHash: string;
  refCount: number;
  filePath: string;
  protectedUntil: string | null;
}

/** 快照预览（桌面只读 Lake viewer 用 body；移动端同用）。 */
export interface QuickNoteHistoryPreview {
  createdAt: string;
  contentHash: string;
  text: string;
  body: string;
}

/**
 * 快照引用的资产名：正文 images[] + 正文里出现的 canonical 资产名。
 * 与文档历史 refs_json 同用途：保护快照引用的图片不被「未引用文件」清理误删。
 */
export function quickNoteHistoryAssetRefs(content: StoredQuickNoteContent): string[] {
  const refs = new Set<string>();
  for (const image of content.images) refs.add(image.filename);
  for (const name of extractAssetRefs(content.body)) refs.add(name);
  return [...refs].toSorted();
}

/** 快照文件名（与文档历史同形：时间戳-内容 hash 前缀-随机后缀.body.gz）。 */
export function quickNoteHistorySnapshotFilename(createdAt: string, contentHash: string, randomSuffix: string): string {
  const ts = createdAt.replace(/[:T]/g, "-").slice(0, 19);
  return `${ts}-${contentHash.slice(0, 16)}-${randomSuffix}.body.gz`;
}
