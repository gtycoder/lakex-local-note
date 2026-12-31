/**
 * 知识库「最近打开」（261231 第四轮）：只存设备本地 localStorage（noteId + 标题快照 + openedAt），
 * 最多 8 条、去重、最近在前；不写 DB / S3 / 便携包 / 搜索索引。
 * 调用方（useLibraryRecent）用当前知识库活跃文档集合做校验：日记 / 回收站 / gone / 无效 id 不入库也不显示；
 * 渲染时标题优先取当前目录树标题（改名即时生效），过滤后无有效记录时不占位。
 */

export interface LibraryRecentEntry {
  noteId: string;
  title: string;
  openedAt: number;
}

export interface LibraryRecentNote {
  noteId: string;
  title: string;
  openedAt: number;
}

export type LibraryRecentStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const LIBRARY_RECENT_KEY = "lakex-local-notes-v3.library-recent";
export const MAX_LIBRARY_RECENT = 8;
const UNTITLED = "无标题";

function storageOrNull(storage?: LibraryRecentStorage | null): LibraryRecentStorage | null {
  if (storage !== undefined) return storage;
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}

function normalizeTitle(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : UNTITLED;
}

/** 读取并清洗设备本地记录（坏数据 / 超限 / 重复 / 时间倒序都收口）；不抛错。 */
export function readLibraryRecent(storage?: LibraryRecentStorage | null): LibraryRecentEntry[] {
  const store = storageOrNull(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(LIBRARY_RECENT_KEY);
    if (!raw) return [];
    return sanitizeLibraryRecent(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function sanitizeLibraryRecent(value: unknown): LibraryRecentEntry[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: LibraryRecentEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Partial<LibraryRecentEntry>;
    if (typeof candidate.noteId !== "string" || !candidate.noteId) continue;
    if (seen.has(candidate.noteId)) continue;
    seen.add(candidate.noteId);
    const openedAt = Number(candidate.openedAt);
    out.push({
      noteId: candidate.noteId,
      title: normalizeTitle(candidate.title),
      openedAt: Number.isFinite(openedAt) && openedAt > 0 ? openedAt : 0,
    });
  }
  out.sort((a, b) => b.openedAt - a.openedAt);
  return out.slice(0, MAX_LIBRARY_RECENT);
}

/** 写回设备本地；空表 = 删除键（清空记录不留下空数组）。 */
export function writeLibraryRecent(entries: readonly LibraryRecentEntry[], storage?: LibraryRecentStorage | null): void {
  const store = storageOrNull(storage);
  if (!store) return;
  try {
    const clean = sanitizeLibraryRecent(entries);
    if (clean.length === 0) store.removeItem(LIBRARY_RECENT_KEY);
    else store.setItem(LIBRARY_RECENT_KEY, JSON.stringify(clean));
  } catch { /* 配额 / 隐私模式：记不住不影响使用 */ }
}

/** 记录一次打开/激活：同 noteId 去重、最新在前、最多 8 条。 */
export function addLibraryRecent(
  entries: readonly LibraryRecentEntry[],
  note: { noteId: string; title?: string },
  now = Date.now(),
): LibraryRecentEntry[] {
  if (!note || typeof note.noteId !== "string" || !note.noteId) return [...entries];
  const next = entries.filter((item) => item.noteId !== note.noteId);
  next.unshift({ noteId: note.noteId, title: normalizeTitle(note.title), openedAt: Number.isFinite(now) && now > 0 ? now : Date.now() });
  return next.slice(0, MAX_LIBRARY_RECENT);
}

export function removeLibraryRecent(entries: readonly LibraryRecentEntry[], noteId: string): LibraryRecentEntry[] {
  return entries.filter((item) => item.noteId !== noteId);
}

/** 文档被删 / 进回收站 / 变日记等：从历史剔除；无变化时返回原数组（供 hook 跳过写盘）。 */
export function pruneLibraryRecent(entries: LibraryRecentEntry[], liveNoteIds: ReadonlySet<string>): LibraryRecentEntry[] {
  let changed = false;
  const next: LibraryRecentEntry[] = [];
  for (const entry of entries) {
    if (liveNoteIds.has(entry.noteId)) next.push(entry);
    else changed = true;
  }
  return changed ? next : entries;
}

/** 生成空态要展示的列表：按 liveTitles 过滤无效记录并用当前标题（优先于存储快照）。 */
export function buildLibraryRecentNotes(
  entries: readonly LibraryRecentEntry[],
  liveTitles: ReadonlyMap<string, string>,
): LibraryRecentNote[] {
  const out: LibraryRecentNote[] = [];
  for (const entry of entries) {
    const liveTitle = liveTitles.get(entry.noteId);
    if (liveTitle === undefined) continue;
    out.push({ noteId: entry.noteId, title: normalizeTitle(liveTitle), openedAt: entry.openedAt });
    if (out.length >= MAX_LIBRARY_RECENT) break;
  }
  return out;
}

/** 相对时间（与本地文件 F6 同口径）：刚刚 / N 分钟前 / N 小时前 / 昨天 / N 天前 / YYYY-MM-DD。 */
export function formatLibraryRecentTime(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  const diff = Math.max(0, now - timestamp);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return "刚刚";
  if (diff < hour) return Math.floor(diff / minute) + " 分钟前";
  if (diff < day) return Math.floor(diff / hour) + " 小时前";
  if (diff < 2 * day) return "昨天";
  if (diff < 7 * day) return Math.floor(diff / day) + " 天前";
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}
