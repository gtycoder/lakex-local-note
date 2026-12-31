/**
 * 本地文件「最近打开」（F6）：只存路径 / 显示名 / 时间（设备本地 localStorage），不读正文、不进 S3 / DB。
 * 记录最多 8 条、去重、最新在前；有效性由已登记目录 / 临时记录 + 目录树（resolved）判定，失效项可重新授权。
 */
import type { LocalMarkdownState, LocalMarkdownTreeNode } from "../../core/localMarkdown";

export type LocalMarkdownRecentKind = "file" | "directory";

export interface LocalMarkdownRecentEntry {
  kind: LocalMarkdownRecentKind;
  /** 磁盘绝对路径（目录 = 目录路径；文件 = 文件路径）。 */
  path: string;
  /** 显示名（文件名 / 目录名）。 */
  name: string;
  /** 最近打开时间（毫秒）。 */
  openedAt: number;
}

export const LOCAL_MARKDOWN_RECENT_KEY = "lakex.localMarkdown.recent";
export const MAX_LOCAL_MARKDOWN_RECENT = 8;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function storageOrNull(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/\/+$/, "");
}

/** 相对 root 的路径（posix 分隔）；不在 root 下返回 null。根 = 目录本身（相对空串）。 */
export function relativePathInside(root: string, target: string): string | null {
  const rootNorm = normalizePath(root);
  const targetNorm = normalizePath(target);
  if (!rootNorm || !targetNorm) return null;
  if (rootNorm.toLowerCase() === targetNorm.toLowerCase()) return "";
  const prefix = rootNorm + "/";
  if (!targetNorm.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  return targetNorm.slice(prefix.length);
}

/** 读取并清洗设备本地的最近记录（坏数据 / 超限 / 重复都收口）；不抛错。 */
export function readRecentEntries(storage?: StorageLike | null): LocalMarkdownRecentEntry[] {
  const store = storageOrNull(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(LOCAL_MARKDOWN_RECENT_KEY);
    if (!raw) return [];
    return sanitizeRecentEntries(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function sanitizeRecentEntries(value: unknown): LocalMarkdownRecentEntry[] {
  if (!Array.isArray(value)) return [];
  const out: LocalMarkdownRecentEntry[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Partial<LocalMarkdownRecentEntry>;
    if (candidate.kind !== "file" && candidate.kind !== "directory") continue;
    if (typeof candidate.path !== "string" || !candidate.path) continue;
    const path = candidate.path;
    const key = candidate.kind + "\u0000" + normalizePath(path);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      kind: candidate.kind,
      path,
      name: typeof candidate.name === "string" && candidate.name ? candidate.name : path.split(/[\\/]/).pop() || path,
      openedAt: Number.isFinite(Number(candidate.openedAt)) ? Number(candidate.openedAt) : 0,
    });
    if (out.length >= MAX_LOCAL_MARKDOWN_RECENT) break;
  }
  return out;
}

export function writeRecentEntries(entries: readonly LocalMarkdownRecentEntry[], storage?: StorageLike | null): void {
  const store = storageOrNull(storage);
  if (!store) return;
  try {
    if (entries.length === 0) store.removeItem(LOCAL_MARKDOWN_RECENT_KEY);
    else store.setItem(LOCAL_MARKDOWN_RECENT_KEY, JSON.stringify(entries.slice(0, MAX_LOCAL_MARKDOWN_RECENT)));
  } catch { /* 配额 / 隐私模式：记不住不影响使用 */ }
}

/** 新增 / 置顶一条最近记录：同 kind + 同路径去重，最新在前，最多 8 条。 */
export function addRecentEntry(
  entries: readonly LocalMarkdownRecentEntry[],
  entry: Omit<LocalMarkdownRecentEntry, "openedAt">,
  now = Date.now(),
): LocalMarkdownRecentEntry[] {
  const key = entry.kind + "\u0000" + normalizePath(entry.path);
  const next = entries.filter((item) => item.kind + "\u0000" + normalizePath(item.path) !== key);
  next.unshift({ kind: entry.kind, path: entry.path, name: entry.name, openedAt: now });
  return next.slice(0, MAX_LOCAL_MARKDOWN_RECENT);
}

export function removeRecentEntry(
  entries: readonly LocalMarkdownRecentEntry[],
  entry: Pick<LocalMarkdownRecentEntry, "kind" | "path">,
): LocalMarkdownRecentEntry[] {
  const key = entry.kind + "\u0000" + normalizePath(entry.path);
  return entries.filter((item) => item.kind + "\u0000" + normalizePath(item.path) !== key);
}

/** 重命名 / 移动后把旧路径的最近记录改到新路径（保持最近顺序）。 */
export function renameRecentEntry(
  entries: readonly LocalMarkdownRecentEntry[],
  oldPath: string,
  newPath: string,
  newName: string,
): LocalMarkdownRecentEntry[] {
  return entries.map((item) => (
    item.kind === "file" && normalizePath(item.path).toLowerCase() === normalizePath(oldPath).toLowerCase()
      ? { ...item, path: newPath, name: newName }
      : item
  ));
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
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

export type ResolvedLocalMarkdownRecent =
  | { status: "valid"; entry: LocalMarkdownRecentEntry; kind: "directory"; directoryId: string }
  | { status: "valid"; entry: LocalMarkdownRecentEntry; kind: "file"; directoryId: string; relPath: string }
  | { status: "valid"; entry: LocalMarkdownRecentEntry; kind: "temp"; tempFileId: string }
  | { status: "invalid"; entry: LocalMarkdownRecentEntry; reason: "not-registered" | "file-missing" };

function treeHasFile(nodes: readonly LocalMarkdownTreeNode[], relPath: string): boolean {
  for (const node of nodes) {
    if (node.type === "file" && node.relPath === relPath) return true;
    if (node.type === "directory" && node.children && treeHasFile(node.children, relPath)) return true;
  }
  return false;
}

/**
 * 解析一条最近记录（不读正文、不触盘）：
 * - 目录：仍在已登记目录里 → 可直接定位；
 * - 文件：落在某个已登记目录内且目录树里存在 → 直接打开；否则看是否仍是临时记录；
 * - 其余 → 失效（置灰，点击重新走系统选择框授权）。
 */
export function resolveRecentEntry(
  entry: LocalMarkdownRecentEntry,
  state: LocalMarkdownState | null,
  trees: Record<string, LocalMarkdownTreeNode[]>,
): ResolvedLocalMarkdownRecent {
  if (entry.kind === "directory") {
    const directory = state?.directories.find((item) => normalizePath(item.path).toLowerCase() === normalizePath(entry.path).toLowerCase());
    if (directory) return { status: "valid", entry, kind: "directory", directoryId: directory.id };
    return { status: "invalid", entry, reason: "not-registered" };
  }
  const directories = state?.directories ?? [];
  for (const directory of directories) {
    const relPath = relativePathInside(directory.path, entry.path);
    if (!relPath) continue;
    const tree = trees[directory.id];
    // 目录树还没加载（undefined）时先乐观放行，真正打开时仍由主进程做 realpath / 越界校验。
    if (tree === undefined || treeHasFile(tree, relPath)) {
      return { status: "valid", entry, kind: "file", directoryId: directory.id, relPath };
    }
    return { status: "invalid", entry, reason: "file-missing" };
  }
  const temp = (state?.tempFiles ?? []).find((item) => normalizePath(item.path).toLowerCase() === normalizePath(entry.path).toLowerCase());
  if (temp) return { status: "valid", entry, kind: "temp", tempFileId: temp.id };
  return { status: "invalid", entry, reason: "not-registered" };
}
