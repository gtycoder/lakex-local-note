/**
 * C3-5 第②步（a）：资产域 —— 从 bridge.ts 抽出（零行为变化）。
 *
 * 只含「本地资源读写/预览/另存/孤儿清理/上传落盘」；下载已声明资产属于同步域，见 sync.ts。
 */
import { Filesystem, Directory } from "@capacitor/filesystem";
import { registerPlugin } from "@capacitor/core";
import { loadAssetBytesFs, removeAssetBytesFs, saveAssetBytesFs, bytesToBase64, listQuickNoteAssetKeysFs, scanQuickAssetDirsFs } from "../native/assetFs";
import { NativeAssetSync, nativeAssetSyncSupported } from "../native/nativeAssetSync";
import { buildAssetFilename, isSafeShellOpenFilename, mimeTypeForFilename } from "../../core/assetNaming.js";
import { isSafePathSegment } from "../../core/storeUtils.js";
import { localAssetHttpUrl, type AssetIpcSpace } from "../../core/assetUrl.js";
import { quickNoteAssetRelativePath } from "../../core/noteBodyPaths.js";
import { quickNoteSummary } from "../../core/quickNoteModel.js";
import { readQuickNoteBody } from "../data/noteBodies";
import { reconcileQuickOrphans } from "../data/quickOrphanLedger";
import { listQuickNoteHistoryRefs } from "../data/quickNoteHistoryRepository";
import { assets, assertResourceBytes, ensureDb, runWrite } from "./context";
import * as orphanAssetRepository from "../data/orphanAssetRepository";
import type { OrphanTarget } from "../data/orphanAssetCleanup";
import { readAssetUsage } from "../native/assetUsage";

/** 原生 OpenFile 插件（android/.../OpenFilePlugin.java）：系统默认应用打开/另存本地文件。
 *  **全仓唯一注册点**：DocumentEditor 也从这里 import（261112 N4：此前它在 editor/ 里又 registerPlugin 一次）。 */
export const OpenFile = registerPlugin<{
  open: (opts: { path: string }) => Promise<void>;
  saveAs: (opts: { path: string; name: string; mime?: string }) => Promise<void>;
}>("OpenFile");

/** 移动端资产 space → filesDir 相对路径（与落盘布局一致：文档 note-assets，小记 quick-notes/assets）。 */
export function mobileAssetRelativePath(noteId: string, filename: string, space?: AssetIpcSpace): string {
  if (space === "quickNotes") return quickNoteAssetRelativePath(noteId, filename);
  if (space === "quickNotesStaging") {
    if (!isSafePathSegment(noteId) || !isSafePathSegment(filename)) throw new Error("无效的小记暂存资产");
    return "quick-notes/staging/" + noteId + "/" + filename;
  }
  return `note-assets/${noteId}/${filename}`;
}

/** 系统默认应用打开 Data 目录下的本地附件：安全检查 + file:// 剥壳的唯一实现。 */
export async function openLocalAssetFile(noteId: string, filename: string, space?: AssetIpcSpace): Promise<void> {
  // 与桌面 open_attachment 对齐：禁止 shell/ACTION_VIEW 打开可执行类附件
  if (!isSafeShellOpenFilename(filename)) {
    throw new Error("该附件类型不允许用系统应用打开（疑似可执行文件）");
  }
  const uri = await Filesystem.getUri({ path: mobileAssetRelativePath(noteId, filename, space), directory: Directory.Data });
  await OpenFile.open({ path: uri.uri.replace(/^file:\/\//, "") });
}

async function cleanTargets(d: Awaited<ReturnType<typeof ensureDb>>, targets: readonly OrphanTarget[], requireLedger = true) {
  const { cleanAssets } = await import("../data/orphanAssetCleanup");
  return cleanAssets(d, { assets, removeAssetFile: removeAssetBytesFs }, targets, requireLedger);
}

export const assetsDomain = {
  async readAssetPreview(noteId: string, filename: string, space?: AssetIpcSpace) {
    const mimeType = mimeTypeForFilename(filename);
    if (!mimeType.startsWith("image/")) return { filename, mimeType, supported: false };
    const key = space === "quickNotes" ? `quick-notes/${noteId}/${filename}` : `${noteId}/${filename}`;
    const bytes = await loadAssetBytesFs(key, 32 * 1024 * 1024);
    if (!bytes) return { filename, mimeType, supported: false };
    return { filename, mimeType, supported: true, dataUrl: `data:${mimeType};base64,${bytesToBase64(bytes)}` };
  },

  /** 系统默认应用打开本地附件（OpenFile 原生插件；实现见 openLocalAssetFile 单一来源）。 */
  async openAttachment(noteId: string, filename: string, space?: AssetIpcSpace) {
    await openLocalAssetFile(noteId, filename, space);
    return { ok: true };
  },

  /**
   * 另存为到用户可见区域：图片 → 相册（MediaStore），其它附件 → SAF 系统"保存到"面板。
   * 私有 Data 目录里的文件用户看不到，这是把它转出去的唯一合规路径。
   */
  async saveAssetAs(noteId: string, filename: string, name?: string, space?: AssetIpcSpace) {
    const uri = await Filesystem.getUri({ path: mobileAssetRelativePath(noteId, filename, space), directory: Directory.Data });
    await OpenFile.saveAs({ path: uri.uri.replace(/^file:\/\//, ""), name: name || filename });
    return { ok: true };
  },

  /**
   * 本地资源占用（261103 十四批）：note-assets + quick-notes/assets 的文件数与字节数。
   * 原生一次性递归统计；Web 预览 / 测试环境返回 null（UI 隐藏该行）。
   */
  async getAssetUsage(): Promise<{ files: number; bytes: number } | null> {
    return await readAssetUsage();
  },

  /** 全局孤儿资源列表（对齐桌面 listOrphanAssets）。 */
  async listOrphanAssets(): Promise<Array<{ id: number; noteId: string; filename: string; size: number; mimeType: string; detectedAt: string; noteUpdatedAt?: string; noteSpace?: "doc" | "diary" }>> {
    const d = await ensureDb();
    const rows = await orphanAssetRepository.listOrphanAssets(d);
    if (rows.length === 0) return rows;
    // 261214：资源页按来源分开 + 按最近变更倒序（与桌面同口径）。
    const notes = await d.prepare("SELECT id, updated_at, parent_id FROM notes").all() as Array<{ id: string; updated_at: string; parent_id: string | null }>;
    const noteBy = new Map(notes.map((n) => [n.id, n]));
    const diaryFolders = new Set((await d.prepare(`WITH RECURSIVE f(id) AS (
      SELECT id FROM folders WHERE space='diary'
      UNION ALL SELECT x.id FROM folders x JOIN f ON x.parent_id = f.id
    ) SELECT id FROM f`).all() as Array<{ id: string }>).map((r) => r.id));
    return rows.map((row) => {
      const n = noteBy.get(row.noteId);
      return { ...row, noteUpdatedAt: n?.updated_at, noteSpace: n?.parent_id && diaryFolders.has(n.parent_id) ? "diary" as const : "doc" as const };
    });
  },

  /**
   * 261214：小记里「正文已不引用、文件还在」的图（移动端没有 quick_note_assets 表，
   * 引用集直接来自 .qnote 正文的 images[]；只扫 image_count>0 的小记）。
   */
  async listQuickOrphanAssets(): Promise<Array<{ noteId: string; filename: string; size: number; mimeType: string; previewText: string; space: "quickNotes"; noteUpdatedAt?: string; noteSpace: "quick" }>> {
    const d = await ensureDb();
    // 261214：目录清单优先走原生批量（一次桥往返），旧 APK/浏览器回退逐篇。
    const scanned = await scanQuickAssetDirsFs();
    // 有资产目录的小记才可能是孤儿来源（不依赖可能滞后的 image_count）。
    const allRows = await d.prepare("SELECT id, preview_text, updated_at FROM quick_notes").all() as Array<{ id: string; preview_text: string; updated_at: string }>;
    const rows = scanned
      ? allRows.filter((row) => (scanned.get(row.id)?.length ?? 0) > 0)
      : await d.prepare("SELECT id, preview_text, updated_at FROM quick_notes WHERE image_count > 0").all() as Array<{ id: string; preview_text: string; updated_at: string }>;
    const out: Array<{ noteId: string; filename: string; size: number; mimeType: string; previewText: string; space: "quickNotes"; noteUpdatedAt?: string; noteSpace: "quick" }> = [];
    for (const row of rows) {
      let referenced: Set<string>;
      try {
        const body = await readQuickNoteBody(row.id);
        if (!body) continue;
        const parsed = JSON.parse(body) as { images?: Array<{ filename?: unknown }> };
        referenced = new Set((parsed.images ?? []).map((i) => i.filename).filter((f): f is string => typeof f === "string"));
        for (const name of await listQuickNoteHistoryRefs(d, row.id)) referenced.add(name);
        } catch { continue; }
      const keys = scanned
        ? (scanned.get(row.id) ?? []).map((name) => "quick-notes/" + row.id + "/" + name)
        : await listQuickNoteAssetKeysFs(row.id);
      // 261214：列出时同步账本（与桌面同语义；正文读不到的条目不猜）。
      await reconcileQuickOrphans(d, row.id, [...referenced], keys.map((key) => key.split("/").pop() ?? "").filter(Boolean));
      for (const key of keys) {
        const filename = key.split("/").pop() ?? "";
        if (!filename || !isSafePathSegment(filename) || referenced.has(filename)) continue;
        out.push({ noteId: row.id, filename, size: 0, mimeType: mimeTypeForFilename(filename), previewText: quickNoteSummary(row.preview_text || "") || "小记", space: "quickNotes", noteUpdatedAt: row.updated_at, noteSpace: "quick" });
      }
    }
    return out;
  },

  async deleteQuickOrphanAsset(noteId: string, filename: string) {
    return runWrite("deleteQuickOrphanAsset", async () => {
      const [result] = await cleanTargets(await ensureDb(), [{ space: "quickNotes", noteId, filename }]);
      return { deleted: result.status === "deleted", ...result };
    });
  },

  async deleteOrphanAsset(id: number) {
    return runWrite("deleteOrphanAsset", async () => {
      const db = await ensureDb();
      const row = await db.prepare("SELECT note_id,filename FROM orphan_assets WHERE space='lake' AND id=?").get(id);
      if (!row) return { deleted: false };
      const [result] = await cleanTargets(db, [{ space: "lake", noteId: String(row.note_id), filename: String(row.filename) }]);
      return { deleted: result.status === "deleted", ...result };
    });
  },

  async cleanOrphanAssets(targets?: readonly OrphanTarget[]) {
    return runWrite("cleanOrphanAssets", async () => {
      const db = await ensureDb();
      const candidates = targets ?? (await orphanAssetRepository.listOrphanAssets(db)).map(row => ({
        space: "lake" as const, noteId: row.noteId, filename: row.filename,
      }));
      return cleanTargets(db, candidates);
    });
  },

  /** D8+：图片/附件上传（Lake 编辑器粘贴/插入调用）。本地落盘 + 返回 canonical URL（本地 AssetServer 服务）。
   * 附件（非图片）同样走本路径：任意字节落盘 + 保留原扩展名（与桌面 assetNaming 命名一致）。 */
  async uploadResource(
    input: { bytes: Uint8Array; filename: string },
    noteId: string
  ): Promise<{ url: string; resourceRef: string; filename: string; mimeType: string; size: number }> {
    const bytes = input.bytes instanceof Uint8Array ? input.bytes : new Uint8Array(input.bytes as unknown as ArrayLike<number>);
    assertResourceBytes(bytes, input.filename);
    // 与桌面一致的资产文件名（共享 buildAssetFilename：{13ts}_{8hex}.{ext}，extractAssetRefs 正则匹配）
    const name = buildAssetFilename(input.filename);
    const key = noteId + "/" + name;
    assets.set(key, bytes);
    try {
      await saveAssetBytesFs(key, bytes);
    } catch (e) {
      assets.delete(key);
      throw new Error("图片落盘失败: " + (e as Error).message);
    }
    const mimeType = mimeTypeForFilename(name);
    const url = localAssetHttpUrl(noteId, name);
    // filename 字段 = 原始文件名（Lake file 卡片展示名；磁盘名/同步用 URL 里的生成名，与桌面一致）
    const displayName = input.filename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim() || "附件";
    return { url, resourceRef: url, filename: displayName, mimeType, size: bytes.length };
  },

  /**
   * 远程图片「原生长下载」（261114 三批）：URL 交给原生 OkHttp/HttpURLConnection 直接落盘，
   * 字节完全不过桥（只回 filename/size/mimeType），再用共享路径规则拼 canonical URL。
   * 旧 APK 没有该方法 ⇒ 明确抛错，由调用方回退渲染层 fetch（CORS/CSP 兜底，失败有原因）。
   */
  async downloadRemoteAsset(
    url: string,
    noteId: string,
    limits?: { timeoutMs?: number; maxAttempts?: number },
  ): Promise<{ url: string; resourceRef: string; filename: string; mimeType: string; size: number }> {
    const download = NativeAssetSync.downloadRemoteAsset;
    if (!nativeAssetSyncSupported() || typeof download !== "function") {
      throw new Error("当前安装包不支持原生远程图片下载（请更新 App）");
    }
    const meta = await download.call(NativeAssetSync, {
      url,
      noteId,
      space: "note",
      timeoutMs: limits?.timeoutMs,
      maxAttempts: limits?.maxAttempts,
    });
    const canonicalUrl = localAssetHttpUrl(noteId, meta.filename);
    const mimeType = meta.mimeType || mimeTypeForFilename(meta.filename);
    return { url: canonicalUrl, resourceRef: canonicalUrl, filename: meta.filename, mimeType, size: meta.size };
  },

  /** PDF 导入撤销时只清理该操作新上传的文件；这些文件可能尚未登记为孤儿。 */
  async cleanNoteOrphans(noteId: string, filenames?: string[]): Promise<{ count: number }> {
    if (!filenames?.length) return { count: 0 };
    return runWrite("cleanNoteOrphans", async () => {
      const results = await cleanTargets(await ensureDb(), filenames.map(filename => ({ space: "lake", noteId, filename })), false);
      return { count: results.filter(item => item.status === "deleted").length };
    });
  },
};
