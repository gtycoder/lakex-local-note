/**
 * 内联数据表卡 · 跨文档粘贴的**资产复制**（P2 基础，261209）。
 *
 * 卡值只存引用 `{ filename, url, name, size, mime }`，字节在 `note-assets/<宿主noteId>/`。
 * 把一张卡粘到另一篇文档时，引用里的磁盘名属于**源**文档；目标文档的 S3 资产声明按自己的
 * noteId 找文件 ⇒ 必须把字节复制进目标 noteId 目录，并**换一个新磁盘名**重写引用。
 * 渲染层 fetch 源字节会经 `?base64=1` 转码（webp/avif 不再原样），所以复制只能在主进程做。
 *
 * 语义（本模块只做复制 + 孤儿登记，不碰正文/卡值；重写引用在渲染层 dataTableAssetCopy.ts）：
 * - 入参 `{ sourceNoteId, targetNoteId, filenames }`；两个 id 必须是安全路径段（否则整条拒绝）；
 * - 每个 filename 必须是**整串**资产命名（{13位时间戳}_{8位hex}.{ext}），否则该条失败（不抛整体）；
 * - 同一批重复文件名只复制一次；单文件 > 25 MiB 拒绝；
 * - 源目录/源文件不存在 ⇒ 该条失败，其余照常；
 * - 目标磁盘名 = `buildAssetFilename(源名)`：**绝不沿用源磁盘名**（同名覆盖 + 时间戳/随机段语义）；
 * - 落盘后立刻 `registerOrphan`（与 uploadResource 同口径）：正文还没引用它，先登记为孤儿，
 *   避免「未登记就被同步上传」的窗口；后续保存时 detectOrphans 会按引用撤销登记。
 *
 * 失败策略：**逐条聚合、不抛整体**（调用方拿 failures 决定提示）；只有请求本身非法（id/形状）
 * 才抛 IpcInputError —— 那是调用方编程错误，不是单个文件失败。
 */
import fs from "node:fs";
import path from "node:path";
import { ASSET_NAME_RE, buildAssetFilename, mimeTypeForFilename } from "../src/core/assetNaming.js";
import { isSafePathSegment } from "../src/core/storeUtils.js";
import { DEFAULT_MAX_ATTACHMENT_BYTES } from "../src/core/storeLimits.js";
import { IpcInputError } from "../src/core/ipcLimits.js";

/** 单文件上限（与卡值附件入口一致：25 MiB；附件字节不计入卡值上限，分开口径）。 */
export const DATA_TABLE_COPY_MAX_BYTES = DEFAULT_MAX_ATTACHMENT_BYTES;

/**
 * ASSET_NAME_RE 的**整串**形态。
 * 原正则用 test()（子串语义），直接拿来做路径段校验会放过 `../../x/<名>` 这类拼接；
 * 这里只锚定边界，字符集仍取单一来源（改命名规则只改 core/assetNaming）。
 */
export const ASSET_NAME_FULL_RE = new RegExp(`^(?:${ASSET_NAME_RE.source})$`);

/** 主进程侧依赖（Store 装配时注入；测试用临时目录）。 */
export interface NoteAssetCopyDeps {
  /** 某篇文档的 note-assets 目录（绝对路径；id 已由本模块校验）。 */
  noteAssetsDirFor(noteId: string): string;
  /** 目标文档的 canonical 资产 URL。 */
  assetUrl(noteId: string, filename: string): string;
  /** 写盘即登记孤儿（filename/size/mime）。 */
  registerOrphan(noteId: string, filename: string, size: number, mimeType: string): void;
}

/** 复制成功的一条：磁盘名与 URL 是**目标**文档的，sourceFilename 供渲染层回填引用。 */
export interface CopiedNoteAssetRef {
  sourceFilename: string;
  filename: string;
  url: string;
  size: number;
  mime: string;
}

/** 单个文件的失败（reason 已是可直接展示的中文）。 */
export interface NoteAssetCopyFailure {
  filename: string;
  reason: string;
}

/** 一批复制的聚合结果（refs/failures 互斥完备，重复文件名只出现一次）。 */
export interface NoteAssetCopyResult {
  refs: CopiedNoteAssetRef[];
  failures: NoteAssetCopyFailure[];
}

interface NoteAssetCopyRequest {
  sourceNoteId: string;
  targetNoteId: string;
  cardId?: string;
  filenames: string[];
}

interface CopyReceipt {
  filename: string;
  sourceInode: number;
  sourceMtime: number;
  targetMtime: number;
  size: number;
}
type CopyReceipts = Map<string, Map<string, CopyReceipt>>;

function parseRequest(raw: unknown): NoteAssetCopyRequest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new IpcInputError("资产复制请求无效");
  }
  const record = raw as Record<string, unknown>;
  const sourceNoteId = record.sourceNoteId;
  const targetNoteId = record.targetNoteId;
  if (typeof sourceNoteId !== "string" || !isSafePathSegment(sourceNoteId)) {
    throw new IpcInputError("源文档 id 无效");
  }
  if (typeof targetNoteId !== "string" || !isSafePathSegment(targetNoteId)) {
    throw new IpcInputError("目标文档 id 无效");
  }
  if (!Array.isArray(record.filenames)) {
    throw new IpcInputError("filenames 必须是文件名数组");
  }
  const filenames: string[] = [];
  for (const item of record.filenames) {
    // 非字符串不是「某个文件失败」，而是请求形状不对 —— 整条拒绝，避免静默吞参数错误。
    if (typeof item !== "string") throw new IpcInputError("filenames 只能包含字符串");
    filenames.push(item);
  }
  const cardId = record.cardId;
  if (cardId !== undefined && (typeof cardId !== "string" || cardId.length > 256 || !isSafePathSegment(cardId))) {
    throw new IpcInputError("目标数据表卡 id 无效");
  }
  return { sourceNoteId, targetNoteId, cardId, filenames };
}

/** 保序去重（同一批里同一源文件名只复制一次）。 */
function uniqueFilenames(filenames: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const filename of filenames) {
    if (seen.has(filename)) continue;
    seen.add(filename);
    out.push(filename);
  }
  return out;
}

/** 单条失败原因：底层错误信息已是中文时直接透出，否则给类型名兜底。 */
function describeCopyError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === "string" && error ? error : "未知错误";
}

/**
 * 复制一组资产到目标文档（IPC `copy_note_assets` 的唯一实现）。
 *
 * @throws IpcInputError 仅当请求本身非法（id 不是安全路径段 / filenames 形状不对）。
 */
export function copyNoteAssets(deps: NoteAssetCopyDeps, raw: unknown, receipts?: CopyReceipts): NoteAssetCopyResult {
  const request = parseRequest(raw);
  const filenames = uniqueFilenames(request.filenames);
  if (filenames.length === 0) return { refs: [], failures: [] };

  const sourceDir = deps.noteAssetsDirFor(request.sourceNoteId);
  if (!fs.existsSync(sourceDir)) {
    return {
      refs: [],
      failures: filenames.map((filename) => ({ filename, reason: "源文档的资产目录不存在（该文档没有附件目录）" })),
    };
  }

  const targetDir = deps.noteAssetsDirFor(request.targetNoteId);
  const cardReceipts = receipts && request.cardId ? receiptsFor(receipts, targetDir, request.cardId) : undefined;
  let targetReady = false;
  const ensureTargetDir = (): void => {
    if (targetReady) return;
    fs.mkdirSync(targetDir, { recursive: true });
    targetReady = true;
  };

  const refs: CopiedNoteAssetRef[] = [];
  const failures: NoteAssetCopyFailure[] = [];

  for (const sourceFilename of filenames) {
    if (!ASSET_NAME_FULL_RE.test(sourceFilename)) {
      failures.push({ filename: sourceFilename, reason: "文件名不符合资产命名约定（{13位时间戳}_{8位hex}.{ext}）" });
      continue;
    }
    try {
      const sourcePath = path.join(sourceDir, sourceFilename);
      // lstat：符号链接不算普通文件（与创建副本的 readdir isFile 口径一致，fail-closed）。
      const stat = fs.lstatSync(sourcePath);
      if (!stat.isFile()) {
        failures.push({ filename: sourceFilename, reason: "源资产不是普通文件" });
        continue;
      }
      if (stat.size > DATA_TABLE_COPY_MAX_BYTES) {
        failures.push({
          filename: sourceFilename,
          reason: `文件超过 ${DATA_TABLE_COPY_MAX_BYTES / 1024 / 1024} MiB 上限（${stat.size} 字节）`,
        });
        continue;
      }
      const receiptKey = request.sourceNoteId + "\u0000" + sourceFilename;
      let targetFilename = reusableCopy(cardReceipts?.get(receiptKey), targetDir, stat);
      if (!targetFilename) {
        ensureTargetDir();
        targetFilename = allocateTargetFilename(targetDir, sourceFilename);
        const targetPath = path.join(targetDir, targetFilename);
        copyFileAtomic(sourcePath, targetPath);
        try {
          const targetMtime = cardReceipts ? fs.lstatSync(targetPath).mtimeMs : undefined;
          deps.registerOrphan(request.targetNoteId, targetFilename, stat.size, mimeTypeForFilename(targetFilename));
          if (targetMtime !== undefined) {
            cardReceipts?.set(receiptKey, {
              filename: targetFilename, size: stat.size, sourceInode: stat.ino, sourceMtime: stat.mtimeMs, targetMtime,
            });
          }
        } catch (error) {
          // 卡片还没拿到新引用，可以撤掉本次新建的文件。
          try { fs.unlinkSync(targetPath); } catch { /* 已不存在或无法撤回 */ }
          throw error;
        }
      }
      const mime = mimeTypeForFilename(targetFilename);
      refs.push({
        sourceFilename,
        filename: targetFilename,
        url: deps.assetUrl(request.targetNoteId, targetFilename),
        size: stat.size,
        mime,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
        failures.push({ filename: sourceFilename, reason: "源资产文件不存在（可能已清理）" });
      } else {
        failures.push({ filename: sourceFilename, reason: `复制失败：${describeCopyError(error)}` });
      }
    }
  }

  return { refs, failures };
}

/** 缓存最近粘贴卡的复制回执，重开标签时再次核对文件。 */
export function createNoteAssetCopier(deps: NoteAssetCopyDeps): (raw: unknown) => NoteAssetCopyResult {
  const receipts: CopyReceipts = new Map();
  return (raw) => copyNoteAssets(deps, raw, receipts);
}

function receiptsFor(receipts: CopyReceipts, targetDir: string, cardId: string): Map<string, CopyReceipt> {
  const key = targetDir + "\u0000" + cardId;
  const current = receipts.get(key) ?? new Map<string, CopyReceipt>();
  receipts.delete(key);
  receipts.set(key, current);
  if (receipts.size > 256) {
    const oldest = receipts.keys().next().value;
    if (oldest !== undefined) receipts.delete(oldest);
  }
  return current;
}

function reusableCopy(receipt: CopyReceipt | undefined, targetDir: string, source: fs.Stats): string | undefined {
  if (!receipt || receipt.size !== source.size || receipt.sourceInode !== source.ino || receipt.sourceMtime !== source.mtimeMs) {
    return undefined;
  }
  try {
    const target = fs.lstatSync(path.join(targetDir, receipt.filename), { throwIfNoEntry: false });
    if (target?.isFile() && target.size === receipt.size && target.mtimeMs === receipt.targetMtime) return receipt.filename;
  } catch { /* 目标文件已变，重新复制 */ }
  return undefined;
}

/** 目标磁盘名：新时间戳 + 新随机段，扩展名沿用源磁盘名；极小概率撞名则重生成。 */
function allocateTargetFilename(targetDir: string, sourceFilename: string): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = buildAssetFilename(sourceFilename);
    if (!fs.existsSync(path.join(targetDir, candidate))) return candidate;
  }
  throw new Error("无法生成不冲突的目标文件名");
}

/** 先写临时文件再 rename（与 Store 的资产复制同口径；失败不留下半截目标文件）。 */
function copyFileAtomic(sourcePath: string, destination: string): void {
  const temporary = `${destination}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    fs.copyFileSync(sourcePath, temporary);
    fs.renameSync(temporary, destination);
  } catch (error) {
    try { fs.rmSync(temporary, { force: true }); } catch { /* best effort */ }
    throw error;
  }
}
