import crypto from "node:crypto";
import fs from "node:fs";
import { mimeTypeForFilename } from "../src/core/assetNaming.js";
import { readImageDimensions } from "../src/core/imageUtils.js";
import { planDiaryAssetTransfer } from "../src/core/diaryAssetTransfer.js";
import { lakeBodyToPlainText } from "../src/core/lakeDocForm.js";
import { normalizeQuickNoteContent, type StoredQuickNoteContent } from "../src/core/quickNoteModel.js";
import { AppError } from "../src/core/storeErrors.js";
import type { QuickNotesStore } from "./quickNotes.js";
import type { Store } from "./store.js";

/**
 * 日记 → 小记（261112 task-92）：用户口径 = 小记本身也是 Lake 文档，转换应**原样承载正文**（含图片/附件卡片），
 * 媒体搬到小记资产作用域。日记原文之后由调用方/本函数软删进回收站（可恢复，原资产不动）。
 *
 * 为什么不是「树移动」：小记是独立空间（独立 DB + `/quick-notes/<id>/` 资产作用域）⇒ 必须复制 + 改写引用。
 * 复用：内容写入走 `quickNotes.createQuickNoteFromContent`（journal 4 态，失败不产生半成品），
 * 与远端导入同一条 promote 路径；反向通道见 `electron/quickNoteConversion.ts`。
 *
 * 261113 用户裁决：**卡片零剥离** —— 小记与日记是同一个内核的 Lake 文档，正文原样承载（画板/自定义块/
 * 公式等全部保留），不再有白名单/扫描/丢弃；`droppedKinds` 字段保留但**恒为空数组**（IPC 形状兼容）。
 * 原文之后软删进回收站（可恢复，原资产不动）。
 */
export interface ConvertDiaryToQuickNoteResult {
  quickNoteId: string;
  /** 未能搬运的卡片类型（去重；空 = 全部承载）。 */
  droppedKinds: string[];
  /** 实际搬到小记资产作用域的媒体数（图片 + 附件；0 = 本篇没有媒体）——渲染层提示文案据此说「含图片/附件」。 */
  carriedMediaCount: number;
}

export function convertDiaryNoteToQuickNote(
  quickNotes: QuickNotesStore,
  notes: Store,
  noteId: string,
): ConvertDiaryToQuickNoteResult {
  const kind = notes.noteKindOf(noteId);
  if (kind === null) throw new AppError("NotFound", `笔记不存在或已彻底删除: ${noteId}`);
  if (kind !== "doc") {
    throw new AppError("InvalidInput", `该日记是 ${kind} 文档（表格/多维表/画板/手写板），正文不是 Lake 文本，不能转为小记；请先转为文档`);
  }
  // 261112 task-104（F-04）：只允许「日记空间里的条目」——否则 webApi/自动化可对任意普通文档调用，
  // 成功后把原文软删进回收站（从知识库树里消失），超出产品语义。
  if (!notes.diaryNotebookOfNote(noteId)) {
    throw new AppError("InvalidInput", "只能把日记条目转为小记（该文档不在日记空间中）");
  }
  const sourceBody = notes.readNoteBodyForConversion(noteId);
  const title = notes.noteTitleOf(noteId);
  const sourceAssets = notes.listNoteAssetsForConversion(noteId);
  const quickNoteId = crypto.randomUUID();
  const byName = new Map(sourceAssets.map((asset) => [asset.filename, asset.sourcePath]));
  const transfer = planDiaryAssetTransfer(sourceBody, noteId, quickNoteId, new Set(byName.keys()));
  if (transfer.missing.length > 0) {
    const { missing } = transfer;
    throw new AppError("NotFound", `资源文件缺失，无法转换：${missing.slice(0, 3).join(", ")}${missing.length > 3 ? " 等 " + missing.length + " 个" : ""}`);
  }

  // ② 纯文本镜像（小记预览/搜索/降级显示）：标题 + 已有 text_cache；正文本身原样。
  // 优先用已建好的 text_cache（与搜索同源）；没有再退化到正文纯文本抽取。
  const plain = (() => { try { return notes.readNoteCaches(noteId).plain ?? lakeBodyToPlainText(sourceBody); } catch { return lakeBodyToPlainText(sourceBody); } })();
  const text = [title, plain].map((part) => part.trim()).filter(Boolean).join("\n");

  // 创建小记时逐件暂存，只有全部资产和正文就绪才提交数据库。
  try {
    quickNotes.createQuickNoteFromContent({
      id: quickNoteId,
      prepare: (stageAsset) => {
        const images: StoredQuickNoteContent["images"] = [];
        for (const filename of transfer.filenames) {
          const sourcePath = byName.get(filename);
          if (!sourcePath) throw new AppError("NotFound", `资源文件缺失，无法转换：${filename}`);
          const mimeType = mimeTypeForFilename(filename);
          const bytes = mimeType.startsWith("image/") ? fs.readFileSync(sourcePath) : null;
          const dimensions = bytes ? readImageDimensions(bytes) : null;
          images.push({
            id: crypto.randomUUID(), filename, mimeType,
            width: dimensions?.width ?? null, height: dimensions?.height ?? null,
            ...stageAsset(filename, bytes ? { bytes } : { sourcePath }),
          });
        }
        return normalizeQuickNoteContent(text, transfer.body.trim() ? transfer.body : "", images);
      },
    });
  } catch (error) {
    try { quickNotes.removeUnsyncedQuickNote(quickNoteId); } catch { /* best effort */ }
    throw error;
  }
  try {
    notes.deleteTreeNode(noteId);
  } catch (error) {
    // 软删失败 ⇒ 回滚刚建的小记（这条从未同步，直接清掉、不写墓碑）。
    try { quickNotes.removeUnsyncedQuickNote(quickNoteId); } catch { /* best effort：最多留一条可手删的小记 */ }
    throw error;
  }
  return { quickNoteId, droppedKinds: [] as string[], carriedMediaCount: transfer.filenames.length };
}
