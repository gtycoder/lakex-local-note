import { orphanIntentKey } from "../../core/assetDirty";
import { protectedBodyAssetRefs, parseHistoryAssetRefs } from "../../core/assetNaming";
import { normalizeNoteKind } from "../../core/noteKind";
import { isSafePathSegment } from "../../core/storeUtils";
import { validateQuickNoteContent } from "../../core/quickNoteModel";
import { MOBILE_BITABLE_FORM_DRAFT_KEY_PREFIX } from "../bitable/mobileBitableFormDraft";
import { readDraftJournal, readNoteBody, readQuickNoteBody } from "./noteBodies";
import { settleRemoval } from "./assetDirtyStore";
import type { MobileDb } from "./dbPortTypes";
import type { OrphanAssetRepositoryDeps } from "./orphanAssetRepository";

export interface OrphanTarget {
  space: "lake" | "quickNotes";
  noteId: string;
  filename: string;
}

export interface OrphanResult extends OrphanTarget {
  status: "deleted" | "protected" | "failed";
  reason?: string;
}

async function readProtection(db: MobileDb, targets: OrphanTarget[]): Promise<Set<string>> {
  const { space, noteId } = targets[0];
  const refs = new Set<string>();
  const filenames = targets.map(item => item.filename);
  const addBody = (body: string) => {
    for (const name of protectedBodyAssetRefs(body, filenames)) refs.add(name);
  };
  if (space === "quickNotes") {
    const raw = await readQuickNoteBody(noteId);
    if (raw === null) throw new Error("无法读取小记正文");
    const note = validateQuickNoteContent(JSON.parse(raw));
    for (const image of note.images) refs.add(image.filename);
    addBody(note.body);
    const activeDraft = await db.prepare("SELECT value FROM device_state WHERE key='quick_note_draft_id'").get();
    if (activeDraft?.value === noteId) {
      const rawDraft = await readDraftJournal(noteId);
      if (rawDraft === null) throw new Error("无法读取小记草稿");
      const draft = JSON.parse(rawDraft);
      if (draft?.id !== noteId || typeof draft.text !== "string" ||
          (draft.body !== undefined && typeof draft.body !== "string") ||
          (draft.images !== undefined && !Array.isArray(draft.images))) throw new Error("小记草稿格式异常");
      for (const item of draft.images ?? []) {
        if (typeof item?.filename !== "string") throw new Error("小记草稿附件格式异常");
        refs.add(item.filename);
      }
      addBody(draft.body ?? "");
    }
    // 261224：小记历史快照引用同样受保护（与文档 note_history 的 refs_json 同用途）。
    const history = await db.prepare("SELECT refs_json FROM quick_note_history WHERE note_id=?").all(noteId) as Array<{ refs_json: string }>;
    for (const record of history) {
      for (const name of parseHistoryAssetRefs(String(record.refs_json))) refs.add(name);
    }
    return refs;
  }
  const row = await db.prepare("SELECT doc_kind FROM notes WHERE id=?").get(noteId);
  if (!row) throw new Error("找不到附件所属文档");
  const kind = normalizeNoteKind(row.doc_kind);
  const body = await readNoteBody(kind, noteId);
  if (body === null) throw new Error("无法读取文档正文");
  addBody(body);
  const rawDraft = await readDraftJournal(noteId);
  if (rawDraft !== null) {
    const draft = JSON.parse(rawDraft);
    if (draft?.noteId === noteId && typeof draft.content === "string") {
      addBody(draft.content);
    } else if (!(draft?.id === noteId && typeof draft.text === "string")) {
      // 小记草稿也使用这个目录；同 ID 的小记由自己的空间检查。
      throw new Error("无法核对文档草稿");
    }
  }
  const history = await db.prepare("SELECT refs_json FROM note_history WHERE note_id=?").all(noteId);
  for (const record of history) {
    for (const name of parseHistoryAssetRefs(String(record.refs_json))) refs.add(name);
  }
  if (kind === "bitable") {
    const prefix = MOBILE_BITABLE_FORM_DRAFT_KEY_PREFIX + noteId + ".";
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const draft = JSON.parse(raw);
        if (!draft?.values || typeof draft.values !== "object") throw new Error("表单草稿格式异常");
        addBody(raw);
      }
    }
  }
  return refs;
}

/** runWrite 持有本地写域。只处理调用方提交的文件；每个拥有者读取一次保护信息。 */
export async function cleanAssets(db: MobileDb, deps: OrphanAssetRepositoryDeps, targets: readonly OrphanTarget[], requireLedger = true): Promise<OrphanResult[]> {
  const groups = new Map<string, OrphanTarget[]>();
  const results: OrphanResult[] = [];
  for (const target of targets) {
    if (!(target.space === "lake" || target.space === "quickNotes") || !isSafePathSegment(target.noteId) || !isSafePathSegment(target.filename)) {
      results.push({ ...target, status: "failed", reason: "附件标识无效" });
      continue;
    }
    const owner = target.space + "/" + target.noteId;
    const group = groups.get(owner);
    if (group) group.push(target);
    else groups.set(owner, [target]);
  }
  for (const group of groups.values()) {
    let protectedRefs: Set<string>;
    try {
      protectedRefs = await readProtection(db, group);
    } catch (error) {
      for (const item of group) results.push({ ...item, status: "failed", reason: String(error) });
      continue;
    }
    for (const target of group) {
      const { space, noteId, filename } = target;
      try {
        if (protectedRefs.has(filename)) {
          results.push({ ...target, status: "protected", reason: "正文、历史或草稿仍引用此文件" });
          continue;
        }
        const params = [space, noteId, filename];
        if (requireLedger && !await db.prepare("SELECT id FROM orphan_assets WHERE space=? AND note_id=? AND filename=?").get(...params)) {
          results.push({ ...target, status: "protected", reason: "孤儿登记已变化，请重新查看" });
          continue;
        }
        const key = (space === "quickNotes" ? "quick-notes/" : "") + noteId + "/" + filename;
        const intent = orphanIntentKey(space, noteId, filename);
        await db.prepare("INSERT OR IGNORE INTO device_state(key,value) VALUES(?,'1')").run(intent);
        await deps.removeAssetFile(key);
        deps.assets.delete(key);
        await settleRemoval(db, target);
        results.push({ ...target, status: "deleted" });
      } catch (error) {
        results.push({ ...target, status: "failed", reason: String(error) });
      }
    }
  }
  return results;
}
