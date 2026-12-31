/**
 * AI 写作「按会话草稿」= 设备本地偏好（261231 A1，docs/SPACE-UX-PROPOSAL.md §6）。
 *
 * 只存输入框文本：不进 DB、不进 S3、不进备份；附件只存一个「当时未发送」的提示位，
 * 不存附件字节 / token / 引用（附件不跨会话恢复，恢复草稿时提示重新添加）。
 *
 * 槽位：已存在会话按 conversation id；新对话单独一个槽位（AI_WRITING_NEW_DRAFT_ID），
 * 切换模式 / 新建对话 / 切回旧会话都从各自槽位恢复，互不覆盖。
 * 键名登记见 docs/AI-WRITING.md「与设备本地偏好」。
 */
export const AI_WRITING_DRAFTS_KEY = "lakex-local-notes-v3.aiwriting.drafts-v1";
/** 新对话（尚未落库）的草稿槽：不会与真实会话 id 冲突。 */
export const AI_WRITING_NEW_DRAFT_ID = "__new__";
/** 输入停顿后写 localStorage 的防抖；切换会话 / 发送 / 删除 / 卸载时立即落盘。 */
export const AI_WRITING_DRAFT_DEBOUNCE_MS = 250;

export interface AiWritingDraft {
  text: string;
  /** 保存草稿时输入卡还有未发送的附件；草稿只存文本，恢复后提示「请重新添加附件」。 */
  hadAttachments?: boolean;
}

export type AiWritingDraftMap = Record<string, AiWritingDraft>;

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): DraftStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function sanitize(value: unknown): AiWritingDraftMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: AiWritingDraftMap = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!key || !raw || typeof raw !== "object") continue;
    const row = raw as { text?: unknown; hadAttachments?: unknown };
    if (typeof row.text !== "string" || row.text.length === 0) continue;
    out[key] = row.hadAttachments === true ? { text: row.text, hadAttachments: true } : { text: row.text };
  }
  return out;
}

/** 读全部草稿（坏数据 / 存储不可用 ⇒ 空对象，不抛错）。 */
export function loadAiWritingDrafts(storage: DraftStorage | null = defaultStorage()): AiWritingDraftMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(AI_WRITING_DRAFTS_KEY);
    if (!raw) return {};
    return sanitize(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** 写全部草稿（空对象 = 删键；写失败静默）。 */
export function saveAiWritingDrafts(drafts: AiWritingDraftMap, storage: DraftStorage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    const clean = sanitize(drafts);
    if (Object.keys(clean).length === 0) storage.removeItem(AI_WRITING_DRAFTS_KEY);
    else storage.setItem(AI_WRITING_DRAFTS_KEY, JSON.stringify(clean));
  } catch {
    /* 配额 / 隐私模式：记不住不影响本次会话。 */
  }
}

/** 某槽位的草稿文本（没有 = 空串）。 */
export function aiWritingDraftText(drafts: AiWritingDraftMap, id: string): string {
  return drafts[id]?.text ?? "";
}

/** 写入/清空一个槽位：文本为空 = 删除该槽位；无变化时返回原对象。 */
export function upsertAiWritingDraft(
  drafts: AiWritingDraftMap,
  id: string,
  text: string,
  hadAttachments = false,
): AiWritingDraftMap {
  if (!text) return removeAiWritingDraft(drafts, id);
  const next: AiWritingDraft = hadAttachments ? { text, hadAttachments: true } : { text };
  const previous = drafts[id];
  if (previous && previous.text === next.text && Boolean(previous.hadAttachments) === Boolean(next.hadAttachments)) return drafts;
  return { ...drafts, [id]: next };
}

/** 删除一个槽位（不存在时返回原对象）。 */
export function removeAiWritingDraft(drafts: AiWritingDraftMap, id: string): AiWritingDraftMap {
  if (!(id in drafts)) return drafts;
  const next = { ...drafts };
  delete next[id];
  return next;
}

/** 新对话落库后，把新对话槽位迁到该会话 id（草稿跟着本次发送走，避免重复出现在新对话槽）。 */
export function moveAiWritingDraft(drafts: AiWritingDraftMap, from: string, to: string): AiWritingDraftMap {
  if (from === to) return drafts;
  const record = drafts[from];
  if (!record) return drafts;
  const next = { ...drafts };
  delete next[from];
  next[to] = record;
  return next;
}

/** 剪掉已不存在的会话草稿（新对话槽位永远保留）。 */
export function pruneAiWritingDrafts(drafts: AiWritingDraftMap, liveIds: ReadonlySet<string>): AiWritingDraftMap {
  let changed = false;
  const next: AiWritingDraftMap = {};
  for (const [id, draft] of Object.entries(drafts)) {
    if (id === AI_WRITING_NEW_DRAFT_ID || liveIds.has(id)) next[id] = draft;
    else changed = true;
  }
  return changed ? next : drafts;
}

/** 有草稿的会话 id（不含新对话槽位；稳定排序，供历史行「草稿」标记）。 */
export function aiWritingDraftConversationIds(drafts: AiWritingDraftMap): string[] {
  return Object.keys(drafts)
    .filter((id) => id !== AI_WRITING_NEW_DRAFT_ID && drafts[id].text.length > 0)
    .sort();
}
