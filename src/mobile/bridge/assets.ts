/**
 * C3-5 第②步（a）：资产域 —— 从 bridge.ts 抽出（零行为变化）。
 *
 * 只含「本地资源读写/预览/另存/孤儿清理/上传落盘」；下载已声明资产属于同步域，见 sync.ts。
 */
import { Filesystem, Directory } from "@capacitor/filesystem";
import { registerPlugin } from "@capacitor/core";
import { loadAssetBytesFs, removeAssetBytesFs, removeAssetBytesManyFs, saveAssetBytesFs, bytesToBase64, listQuickNoteAssetKeysFs, scanQuickAssetDirsFs } from "../native/assetFs";
import { NativeAssetSync, nativeAssetSyncSupported } from "../native/nativeAssetSync";
import { buildAssetFilename, extractAssetRefs, isSafeShellOpenFilename, mimeTypeForFilename } from "../../core/assetNaming.js";
import { isSafePathSegment } from "../../core/storeUtils.js";
import { localAssetHttpUrl } from "../../core/assetUrl.js";
import { normalizeNoteKind } from "../../core/noteKind.js";
import { quickNoteSummary } from "../../core/quickNoteModel.js";
import { readNoteBody, readQuickNoteBody } from "../data/noteBodies";
import { deleteQuickOrphanRow, reconcileQuickOrphans } from "../data/quickOrphanLedger";
import { assets, assertResourceBytes, ensureDb, runWrite } from "./context";
import * as orphanAssetRepository from "../data/orphanAssetRepository";
import { readAssetUsage } from "../native/assetUsage";

/** 原生 OpenFile 插件（android/.../OpenFilePlugin.java）：系统默认应用打开/另存本地文件。
 *  **全仓唯一注册点**：DocumentEditor 也从这里 import（261112 N4：此前它在 editor/ 里又 registerPlugin 一次）。 */
export const OpenFile = registerPlugin<{
  open: (opts: { path: string }) => Promise<void>;
  saveAs: (opts: { path: string; name: string; mime?: string }) => Promise<void>;
}>("OpenFile");

/** 系统默认应用打开 Data 目录下的本地附件：安全检查 + file:// 剥壳的唯一实现。 */
export async function openLocalAssetFile(noteId: string, filename: string): Promise<void> {
  // 与桌面 open_attachment 对齐：禁止 shell/ACTION_VIEW 打开可执行类附件
  if (!isSafeShellOpenFilename(filename)) {
    throw new Error("该附件类型不允许用系统应用打开（疑似可执行文件）");
  }
  const uri = await Filesystem.getUri({ path: `note-assets/${noteId}/${filename}`, directory: Directory.Data });
  await OpenFile.open({ path: uri.uri.replace(/^file:\/\//, "") });
}

/**
 * 261214：清理孤儿资源后把受影响文档标记为「资产域变更」（device_state.assets_dirty）。
 * 下一轮同步会因此重新发布该篇的资产声明（正文没变不会重传正文）⇒ 云端声明随之去掉这些文件，
 * 其他端据此把它们标成「云端已删除·仅本地」。设备本地标记，不进 S3。
 */
async function markAssetsDirty(d: Awaited<ReturnType<typeof ensureDb>>, noteIds: Iterable<string>): Promise<void> {
  const ids = new Set<string>(noteIds);
  if (ids.size === 0) return;
  try {
    const row = await d.prepare("SELECT value FROM device_state WHERE key='assets_dirty'").get() as { value?: string } | undefined;
    const set = new Set<string>(row?.value ? JSON.parse(row.value) : []);
    let changed = false;
    for (const id of ids) if (!set.has(id)) { set.add(id); changed = true; }
    if (!changed) return;
    await d.prepare("INSERT INTO device_state(key,value) VALUES('assets_dirty',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(JSON.stringify([...set]));
  } catch { /* 标记失败不阻断清理（下次保存对账会再触发） */ }
}

export const assetsDomain = {
  async readAssetPreview(noteId: string, filename: string) {
    const mimeType = mimeTypeForFilename(filename);
    if (!mimeType.startsWith("image/")) return { filename, mimeType, supported: false };
    const bytes = await loadAssetBytesFs(`${noteId}/${filename}`);
    if (!bytes || bytes.length > 32 * 1024 * 1024) return { filename, mimeType, supported: false };
    return { filename, mimeType, supported: true, dataUrl: `data:${mimeType};base64,${bytesToBase64(bytes)}` };
  },

  /** 系统默认应用打开本地附件（OpenFile 原生插件；实现见 openLocalAssetFile 单一来源）。 */
  async openAttachment(noteId: string, filename: string) {
    await openLocalAssetFile(noteId, filename);
    return { ok: true };
  },

  /**
   * 另存为到用户可见区域：图片 → 相册（MediaStore），其它附件 → SAF 系统"保存到"面板。
   * 私有 Data 目录里的文件用户看不到，这是把它转出去的唯一合规路径。
   */
  async saveAssetAs(noteId: string, filename: string, name?: string) {
    const uri = await Filesystem.getUri({ path: `note-assets/${noteId}/${filename}`, directory: Directory.Data });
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

  /** 261214：删单个小记孤儿文件（删前再读正文复核）；删成功写 quick_assets_dirty 让声明重发。 */
  async deleteQuickOrphanAsset(noteId: string, filename: string): Promise<{ deleted: boolean }> {
    if (!isSafePathSegment(noteId) || !isSafePathSegment(filename)) return { deleted: false };
    return await runWrite("deleteQuickOrphanAsset", async () => {
      const d = await ensureDb();
      try {
        const body = await readQuickNoteBody(noteId);
        const parsed = body ? JSON.parse(body) as { images?: Array<{ filename?: unknown }> } : null;
        const referenced = new Set((parsed?.images ?? []).map((i) => i.filename).filter((f): f is string => typeof f === "string"));
        if (referenced.has(filename)) return { deleted: false };
      } catch { return { deleted: false }; }
      // 261214：走批量原生删除（单条时就是一次桥往返；旧 APK 自动回退 removeLocal）。
      await removeAssetBytesManyFs(["quick-notes/" + noteId + "/" + filename]);
      await deleteQuickOrphanRow(d, noteId, filename);
      await markAssetsDirty(d, []);
      const row = await d.prepare("SELECT value FROM device_state WHERE key='quick_assets_dirty'").get() as { value?: string } | undefined;
      const set = new Set<string>(row?.value ? JSON.parse(row.value) : []);
      set.add(noteId);
      await d.prepare("INSERT INTO device_state(key,value) VALUES('quick_assets_dirty',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify([...set]));
      return { deleted: true };
    });
  },

  /** 删除单个孤儿资源（本地文件 + 登记）。 */
  async deleteOrphanAsset(id: number): Promise<void> {
    await runWrite("deleteOrphanAsset", async () => {
      const d = await ensureDb();
      const row = await d.prepare("SELECT note_id FROM orphan_assets WHERE id=?").get(id) as { note_id?: string } | undefined;
      await orphanAssetRepository.deleteOrphanAsset(d, id, { assets, removeAssetFile: removeAssetBytesFs });
      if (row?.note_id) await markAssetsDirty(d, [row.note_id]);
    });
  },

  /** 清理全部孤儿资源（本地文件 + 登记）。 */
  async cleanOrphanAssets(): Promise<void> {
    await runWrite("cleanOrphanAssets", async () => {
      const d = await ensureDb();
      const rows = await d.prepare("SELECT DISTINCT note_id FROM orphan_assets").all() as Array<{ note_id: string }>;
      await orphanAssetRepository.cleanOrphanAssets(d, { assets, removeAssetFile: removeAssetBytesFs });
      await markAssetsDirty(d, rows.map((r) => r.note_id));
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

  /**
   * 按 filename 删除本笔记里**当前正文未引用**的资产（P7：PDF 导入失败/取消清已上传页图 + 删暂存 PDF）。
   * 桌面版 = cleanNoteOrphans（当前正文 ∪ 历史 ∪ 草稿保护，按 DB 登记 + 文件系统对账）；
   * 移动端这里只做「定向 + 当前正文保护」——调用方只会传**本轮新上传**的 filename（从未进过历史/草稿），
   * 所以不需要移动端再去扫历史 refs。未列 filenames = 不删（不做全局扫）。
   */
  async cleanNoteOrphans(noteId: string, filenames?: string[]): Promise<{ count: number }> {
    if (!isSafePathSegment(noteId) || !filenames || filenames.length === 0) return { count: 0 };
    return runWrite("cleanNoteOrphans", async () => {
      const d = await ensureDb();
      const protectedRefs = new Set<string>();
      const row = await d.prepare("SELECT doc_kind FROM notes WHERE id=?").get(noteId) as { doc_kind?: string | null } | undefined;
      if (row) {
        const body = await readNoteBody(normalizeNoteKind(row.doc_kind), noteId);
        if (body) for (const name of extractAssetRefs(body)) protectedRefs.add(name);
      }
      let count = 0;
      for (const filename of filenames) {
        if (!isSafePathSegment(filename) || protectedRefs.has(filename)) continue;
        const key = noteId + "/" + filename;
        try {
          await removeAssetBytesFs(key);
          assets.delete(key);
          await d.prepare("DELETE FROM orphan_assets WHERE note_id=? AND filename=?").run(noteId, filename);
          count += 1;
        } catch { /* 删不掉保留登记，下次再清 */ }
      }
      if (count > 0) await markAssetsDirty(d, [noteId]);
      return { count };
    });
  },
};
