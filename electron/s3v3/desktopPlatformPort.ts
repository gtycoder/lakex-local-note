import fs from "node:fs";
import { sha256Hex } from "../../src/core/syncUtils.js";
import type { Store } from "../store.js";
import type { QuickNotesStore } from "../quickNotes.js";
import type {
  NoteSearchCaches, PlatformDataPort, PurgedTombstoneRow, QuickAssetWrite, QuickDeletedRow, QuickPurgeRow,
  QuickNoteSyncRow, QuickNoteWrite, QuickTagRow, SyncFolderRow, SyncNoteMetaRow, SyncNoteWrite,
} from "../../src/core/s3v3/state/platformPort.js";

/**
 * 桌面 `PlatformDataPort`（E2-4 phase B）：把 Store / QuickNotesStore 的既有语义方法映射成窄端口。
 * 这里**不做任何决策**，只做调用转接与类型映射；决策/合并/落库顺序全在 core/state/deviceStore.ts。
 * 所有方法幂等性沿用 Store 实现（importRemoteNote/applyRemoteNoteMeta 等本就幂等）。
 */
export function createDesktopPlatformPort(store: Store, quickNotes?: QuickNotesStore): PlatformDataPort {
  const qn = quickNotes;
  const requireQuick = (): QuickNotesStore => {
    if (!qn) throw new Error("quickNotes 未注入");
    return qn;
  };
  return {
    async listFoldersForSync(): Promise<SyncFolderRow[]> {
      return store.listFoldersForSync();
    },
    async listNotesSyncMeta(): Promise<SyncNoteMetaRow[]> {
      // 文档标签关系从小记库批量读出，拼入文档同步清单。
      const links = qn?.documentTags.listAll();
      const versions = qn?.documentTags.allTagsUpdatedAt();
      return store.listNotesSyncMeta().map((note) => {
        const tagIds = links?.get(note.id);
        const tagsUpdatedAt = versions?.get(note.id) ?? "";
        // P0：有版本时必须显式带 tagIds（空集合也带），否则对端分不清「删光」与「旧索引没字段」。
        return {
          ...note,
          ...(tagsUpdatedAt || (tagIds && tagIds.length > 0) ? { tagIds: [...(tagIds ?? [])] } : {}),
          ...(tagsUpdatedAt ? { tagsUpdatedAt } : {}),
        };
      });
    },
    async listQuickNotesForSync(): Promise<QuickNoteSyncRow[]> {
      if (!qn) return [];
      const restoreOperations = qn.listQuickRestoreOperations();
      const active = qn.listQuickNotesForSync().map((q) => ({
        id: q.id, createdAt: q.createdAt, updatedAt: q.updatedAt, contentHash: q.contentHash,
        isConflict: !!q.isConflict,
        restoreOperation: restoreOperations.get(q.id),
        // 关系按集合同步：排序后的 ID 列表（顺序是设备本地视图，不传播）。
        tagIds: [...qn.listQuickNoteTagIds(q.id)].toSorted(),
        tagsUpdatedAt: qn.links.tagsUpdatedAt(q.id),
      }));
      const trashed: QuickNoteSyncRow[] = [];
      const cloudDeleted = new Set(qn.listCloudDeletedQuickNoteIds());
      for (const q of qn.listAllDeleted()) {
        if (q.purgedAt || !q.readyToSync || q.conversionTargetNoteId) continue;
        let bytes: Buffer;
        try { bytes = fs.readFileSync(qn.quickNotePathFor(q.id)); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
          throw error;
        }
        trashed.push({
          id: q.id, createdAt: q.createdAt, updatedAt: q.updatedAt, deletedAt: q.deletedAt,
          ...(cloudDeleted.has(q.id) ? { cloudDeleted: true } : {}),
          contentHash: sha256Hex(bytes), tagIds: [...qn.listQuickNoteTagIds(q.id)].toSorted(),
          tagsUpdatedAt: qn.links.tagsUpdatedAt(q.id),
        });
      }
      return [...active, ...trashed];
    },
    /** 单条推送提速（261110）：只读这一条小记行 + 标签关系。 */
    async getQuickNoteSyncRow(id: string): Promise<QuickNoteSyncRow | null> {
      if (!qn) return null;
      return qn.getQuickNoteSyncRow(id);
    },
    async listQuickTags(): Promise<QuickTagRow[]> {
      if (!qn) return [];
      // 删除 = 缺席（261105）：表里只剩 active 行，**没有墓碑**；顺序是设备本地视图，不发布。
      return qn.tags.list().map((t) => ({
        id: t.id, name: t.name,
        createdAt: t.createdAt, updatedAt: t.updatedAt,
      }));
    },
    /** 桌面旧口径：quickDeletes 含已 purge 行（保持迁移前行为，由引擎用 quickPurges 区分不可恢复）。 */
    async listQuickDeleted(): Promise<QuickDeletedRow[]> {
      if (!qn) return [];
      return qn.listAllDeleted().map((d) => ({ id: d.id, purgedAt: d.purgedAt ?? null, deletedAt: d.deletedAt ?? "" }));
    },
    async listQuickPurges(): Promise<QuickPurgeRow[]> {
      if (!qn) return [];
      const out: QuickPurgeRow[] = [];
      for (const d of qn.listAllDeleted()) if (d.purgedAt) out.push({ id: d.id, purgedAt: d.purgedAt });
      return out;
    },
    async listPurgedTombstones(): Promise<PurgedTombstoneRow[]> {
      return store.syncState.listPurgedTombstones().map((t) => ({ id: t.id, purgedAt: t.purgedAt }));
    },
    async listLakeRestoreOperations() {
      return store.syncState.listLakeRestoreOperations();
    },
    async clearLakeRestoreOperation(kind: "note" | "folder", id: string, operation: string) {
      store.syncState.clearLakeRestoreOperation(kind, id, operation);
    },
    async listRestorePendingNoteIds(): Promise<string[]> {
      return store.syncState.listRestorePendingNoteIds();
    },
    async listQuickRestoreOperations() {
      return qn?.listQuickRestoreOperations() ?? new Map<string, string>();
    },
    async clearQuickRestoreOperation(id: string, operation: string, contentHash: string) {
      qn?.clearQuickRestoreOperation(id, operation, contentHash);
    },
    async listRestorePendingQuickNoteIds(): Promise<string[]> {
      return qn ? qn.listRestorePendingQuickNoteIds() : [];
    },
    async listBodyRecoveryPending(): Promise<string[]> {
      return store.missingBody.listBodyRecoveryPending();
    },
    /** 单条推送轻量投影（261110）：只读 cloud_deleted 标记，不拼全库行。桌面目录没有该列 ⇒ 空。 */
    async listCloudDeletedIds() {
      return {
        folders: [] as string[],
        notes: store.syncState.listCloudDeletedNoteIds(),
        quickNotes: qn ? qn.listCloudDeletedQuickNoteIds() : [],
      };
    },
    noteBodyPath(noteId: string): string {
      return store.notePathFor(noteId);
    },
    quickNoteBodyPath(quickNoteId: string): string {
      return requireQuick().quickNotePathFor(quickNoteId);
    },
    async hasNote(noteId: string): Promise<boolean> {
      return store.hasNote(noteId);
    },
    async hasTreeNode(nodeId: string): Promise<boolean> {
      return store.hasTreeNode(nodeId);
    },
    async defaultNotebookId(): Promise<string> {
      return store.defaultNotebookId();
    },
    async importRemoteNote(note: SyncNoteWrite, content: Uint8Array | null, _opts?: { staged?: boolean }): Promise<void> {
      // 桌面 staging 正文在内存（core 已解码传入）；content=null 只可能来自移动 staging 路径。
      if (!content) throw new Error("DesktopStoreDevice: staged 正文缺失（桌面应在内存 staging 中）");
      store.importRemoteNote(note as never, Buffer.from(content), []);
    },
    async saveNote(noteId: string, title: string, content: string, caches: NoteSearchCaches | null): Promise<void> {
      store.saveNote(noteId, title, content, caches ?? undefined);
    },
    async saveSyncedNote(noteId: string, title: string, content: string, caches: NoteSearchCaches | null): Promise<void> {
      // P0：同步专用写路径（允许回收站行接收远端正文，保留 trash 状态；purged 仍拒绝）。
      store.saveSyncedNote(noteId, title, content, caches ?? undefined);
    },
    async applyRemoteNoteMeta(note: SyncNoteWrite, expectedLocalUpdatedAt?: string): Promise<void> {
      store.applyRemoteNoteMeta(note as never, expectedLocalUpdatedAt);
    },
    async applyRemoteEditLock(noteId: string, locked: boolean, editLockedAt: string | null): Promise<void> {
      store.applyRemoteEditLock(noteId, locked, editLockedAt);
    },
    async setNodeIcon(noteId: string, icon: string): Promise<void> {
      // 261112 G3：端口只被同步 apply 使用 ⇒ 走镜像专用写（允许回收站行；用户入口守卫不动）。
      store.applyRemoteNodeIcon(noteId, icon);
    },
    async deleteNote(noteId: string): Promise<void> {
      store.deleteNote(noteId);
    },
    async restoreTrashItem(noteId: string, parentId?: string | null, updatedAt?: string): Promise<void> {
      store.applyRemoteRestore(noteId, parentId ?? null, updatedAt ?? new Date().toISOString());
    },
    async applyNotesCloudDeleted(noteIds: string[]): Promise<void> {
      store.syncState.applyNotesCloudDeleted(noteIds);
    },
    async markBodyRecoveryPending(noteIds: string[]): Promise<void> {
      store.missingBody.markBodyRecoveryPending(noteIds);
    },
    async clearBodyRecoveryPending(): Promise<void> {
      store.missingBody.clearBodyRecoveryPending();
    },
    async importRemoteFolder(folder: SyncFolderRow): Promise<void> {
      store.importRemoteFolder(folder as never);
    },
    async applyRemoteFolderMeta(folder: SyncFolderRow): Promise<void> {
      store.applyRemoteFolderMeta(folder as never);
    },
    async deleteTreeNode(nodeId: string): Promise<void> {
      store.deleteTreeNode(nodeId);
    },
    async listMissingQuickNoteIds(): Promise<string[]> {
      return qn ? qn.listMissingQuickNoteIds() : [];
    },
    async purgeOrphanQuickNote(quickNoteId: string): Promise<void> {
      requireQuick().purgeOrphanQuickNote(quickNoteId);
    },
    async importRemoteQuickNote(item: QuickNoteWrite, body: Uint8Array, assets: QuickAssetWrite[]): Promise<void> {
      requireQuick().importRemoteQuickNote(
        { ...item },
        Buffer.from(body),
        assets.map((a) => ({ filename: a.filename, bytes: Buffer.from(a.bytes) })),
      );
      if (item.trashedAt) requireQuick().deleteQuickNote(item.id, item.trashedAt);
    },
    async markQuickNoteSyncedIfUnchanged(quickNoteId: string, expectedContentHash: string): Promise<void> {
      if (!qn) return;
      qn.markSyncedIfUnchanged(quickNoteId, expectedContentHash, false);
    },
    async applyQuickNoteTagLinks(quickNoteId: string, tagIds: string[], tagsUpdatedAt: string): Promise<void> {
      if (!qn) return;
      qn.applyRemoteQuickNoteTagLinks(quickNoteId, tagIds, tagsUpdatedAt);
    },
    async applyNoteTagLinks(noteId: string, tagIds: string[], tagsUpdatedAt: string): Promise<void> {
      // 先按远端 id 落关系（目录可能同一轮才到达），目录收敛在 saveState 末尾统一做（pruneNoteTagLinks）。
      qn?.documentTags.applyRemote(noteId, tagIds, tagsUpdatedAt);
    },
    async pruneNoteTagLinks(validTagIds: readonly string[]): Promise<void> {
      qn?.documentTags.cleanupOrphans(new Set(validTagIds));
    },
    async pruneQuickNoteTagLinks(validTagIds: readonly string[]): Promise<void> {
      if (!qn) return;
      qn.cleanupOrphanQuickTagLinks(new Set(validTagIds));
    },
    // 文档标签关系版本批量读，只返回已有版本的行。
    async listNoteTagVersions(): Promise<Map<string, string>> {
      return qn?.documentTags.allTagsUpdatedAt() ?? new Map();
    },
    async mergeQuickTags(tags: QuickTagRow[], removedIds: readonly string[] = []): Promise<void> {
      if (!qn) return;
      // 单事务 upsert active 行 + 物理删本轮删除的标签（含清关联/版本、刷搜索索引）全在 QuickNotesStore 里。
      qn.mergeQuickTags(tags, removedIds);
    },
    async listPendingTagDeletes(): Promise<string[]> {
      // 本机待删（离线删过、远端还没确认缺席）：设备本地 DB 记账，不上传。
      return qn ? qn.tags.listPendingDeletes() : [];
    },
    async addPendingTagDeletes(ids: readonly string[]): Promise<void> {
      if (!qn) return;
      // **追加**（幂等）：同步轮进行中用户又删的标签不能被覆盖写丢掉，否则下一轮远端重发就复活。
      qn.tags.addPendingDeletes(ids);
    },
    async settlePendingTagDeletes(ids: readonly string[]): Promise<void> {
      if (!qn) return;
      // **结算**：远端已确认缺席的 id 从待删集合移除；空集合由 store 删掉 device_state 行。
      qn.tags.settlePendingDeletes(ids);
    },
    async purgeQuickNote(quickNoteId: string): Promise<void> {
      // Sync only reaches this port for a remote purge. Preserve the local replica.
      const quick = requireQuick();
      quick.deleteQuickNote(quickNoteId);
      quick.markQuickNoteTrashCloudDeleted([quickNoteId]);
    },
    async deleteQuickNote(quickNoteId: string, trashedAt?: string): Promise<void> {
      requireQuick().deleteQuickNote(quickNoteId, trashedAt);
    },
    async markQuickNotesCloudDeleted(quickNoteIds: string[]): Promise<void> {
      if (!qn) return;
      qn.markQuickNoteTrashCloudDeleted(quickNoteIds);
    },
  };
}
