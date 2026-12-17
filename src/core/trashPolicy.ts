import { sha256Hex } from "./syncUtils.js";
import { TRASH_AUTO_PURGE_DAYS } from "./settingsDefaults.js";
import { TRASH_NOTEBOOK_ID } from "./syncDecisions.js";

export interface TrashRetentionPolicy {
  days: number;
  revision: string;
}

export interface TrashRetentionProposal {
  policy: TrashRetentionPolicy;
  expectedRevision: string | null;
}

export interface SharedTrashRetention {
  confirmed?: TrashRetentionPolicy;
  pending?: TrashRetentionProposal;
}

export interface TrashRetentionView {
  days: number;
  shared: boolean;
  pending: boolean;
}

export interface LocalTrashRetention {
  days: number;
  cloudDeletedOnly: boolean;
}

/** Region is a signature setting. The host, bucket and prefix identify the data. */
export function trashRetentionKey(targetKey: string): string {
  const parts = targetKey.split("\u0000");
  if (parts.length === 4) parts[1] = "";
  return "trash_retention:" + sha256Hex(new TextEncoder().encode(parts.join("\u0000")));
}

export function parseTrashRetentionDays(days: unknown): number | undefined {
  return typeof days === "number" && Number.isInteger(days) && days >= 0 && days <= 3650 ? days : undefined;
}

function isRetentionPolicy(value: unknown): value is TrashRetentionPolicy {
  if (!value || typeof value !== "object") return false;
  const policy = value as Partial<TrashRetentionPolicy>;
  return parseTrashRetentionDays(policy.days) !== undefined && typeof policy.revision === "string" && /^[a-f0-9]{64}$/.test(policy.revision);
}

export function readSharedTrashRetention(raw: string | undefined): SharedTrashRetention {
  try {
    const record = JSON.parse(raw ?? "{}") as SharedTrashRetention;
    const pending = record.pending;
    return {
      ...(isRetentionPolicy(record.confirmed) ? { confirmed: record.confirmed } : {}),
      ...(pending && isRetentionPolicy(pending.policy)
        && (pending.expectedRevision === null || /^[a-f0-9]{64}$/.test(pending.expectedRevision)) ? { pending } : {}),
    };
  } catch { return {}; }
}

export function proposeTrashRetention(state: SharedTrashRetention, days: number): SharedTrashRetention {
  if (parseTrashRetentionDays(days) === undefined) throw new Error("回收站保留天数必须是 0 到 3650 的整数");
  if (state.pending?.policy.days === days) return state;
  const revision = sha256Hex(new TextEncoder().encode(globalThis.crypto.randomUUID()));
  return { ...state, pending: { policy: { days, revision }, expectedRevision: state.confirmed?.revision ?? null } };
}

export function observeTrashRetention(
  state: SharedTrashRetention, confirmed: TrashRetentionPolicy | undefined, attempted: TrashRetentionProposal | undefined,
): SharedTrashRetention {
  const pending = state.pending;
  if (!pending) return { confirmed };
  if (pending.policy.revision === confirmed?.revision
    || (pending.policy.revision === attempted?.policy.revision
      && pending.expectedRevision !== (confirmed?.revision ?? null))) return { confirmed };
  // A second local edit made while our earlier edit was publishing follows our accepted revision.
  if (confirmed && confirmed.revision === attempted?.policy.revision && pending.expectedRevision === attempted.expectedRevision) {
    return { confirmed, pending: { ...pending, expectedRevision: confirmed.revision } };
  }
  return { confirmed, pending };
}

/** A connected target without a confirmed/pending policy is unset, not disabled: fall back to the local default (90). */
export function trashRetentionView(localDays: number, cloud?: SharedTrashRetention): TrashRetentionView {
  return cloud ? { days: cloud.pending?.policy.days ?? cloud.confirmed?.days ?? localDays, shared: true, pending: !!cloud.pending }
    : { days: localDays, shared: false, pending: false };
}

export function localTrashRetention(
  localDays: number, hasMirroredData: boolean, cloud?: SharedTrashRetention,
): LocalTrashRetention {
  return {
    days: cloud ? (cloud.pending ? 0 : cloud.confirmed?.days ?? localDays) : hasMirroredData ? 0 : localDays,
    cloudDeletedOnly: hasMirroredData || !!cloud,
  };
}

export type TrashScope = "docs" | "quick" | "diary";
export type TrashClearScope = TrashScope;
export type TrashTreeScope = Exclude<TrashScope, "quick">;

export interface TrashItem {
  id: string;
  title: string;
  nodeType: string;
  noteFileId: string | null;
  parentId: string | null;
  deletedAt: string | null;
  updatedAt: string;
  hasFile: boolean;
  /** 收到其他设备 purge 墓碑后被抑制的本地副本（保留可恢复、不上传） */
  purged: boolean;
  /** v3：云端已彻底删除（远端索引缺失）、本机仅保留回收站副本 —— 只打标，不限制恢复。
   *  与 purged 独立：purged=抑制位，cloudDeleted=「云端已删除 · 仅本地」展示位。 */
  cloudDeleted?: boolean;
  /** 来源是日记本（261110）：用于回收站「日记」分区，以及**恢复回日记空间**的判据。
   *  只按「原始父链命中 space=diary 的笔记本」判定，**不看标题**（标题像日期不等于日记）。 */
  fromDiary?: boolean;
}

export interface TrashReminderItem {
  id: string;
  title: string;
  deletedAt: string;
}

/** C1：回收站自动过期倒计时（多端共享纯函数）。
 * trashAutoPurgeDays<=0（关闭）→ null（不显示倒计时/不提示）；已过到期 → 0。 */
export function trashDaysUntilPurge(deletedAt: string | null, trashAutoPurgeDays: number): number | null {
  if (!deletedAt || !Number.isFinite(trashAutoPurgeDays) || trashAutoPurgeDays <= 0) return null;
  const timestamp = Date.parse(deletedAt);
  if (Number.isNaN(timestamp)) return null;
  return Math.max(0, Math.ceil((timestamp + trashAutoPurgeDays * 24 * 3600 * 1000 - Date.now()) / (24 * 3600 * 1000)));
}

/** Recoverable hierarchy uses the original parent wherever a platform has moved the row. */
export function trashParentOf(parentId: string | null, originalParentId: string | null): string | null {
  const parent = originalParentId ?? parentId;
  return parent === TRASH_NOTEBOOK_ID ? null : parent;
}

export function isInTrashTreeScope(row: { fromDiary?: boolean }, scope: TrashTreeScope): boolean {
  return Boolean(row.fromDiary) === (scope === "diary");
}

export function trashRootsOf<T extends { id: string; parentId: string | null }>(items: readonly T[]): T[] {
  const ids = new Set(items.map((item) => item.id));
  return items.filter((item) => item.parentId === null || !ids.has(item.parentId));
}

export interface TrashClearPlan<T> {
  /** Every row currently in the selected partition. Purge must stay inside this set. */
  scopeIds: ReadonlySet<string>;
  /** Roots present in the confirmed snapshot; new roots are intentionally absent. */
  roots: T[];
}

/**
 * Plan a partition clear from a confirmed UI snapshot. The caller must still verify each root's
 * complete current subtree against both the confirmed ids and the current partition before purge.
 */
export function planTrashClear<T extends { id: string; parentId: string | null; fromDiary?: boolean }>(
  rows: readonly T[], scope: TrashTreeScope, confirmedIds: Iterable<string>,
): TrashClearPlan<T> {
  const confirmed = new Set(confirmedIds);
  const scopeRows = rows.filter((row) => isInTrashTreeScope(row, scope));
  return {
    scopeIds: new Set(scopeRows.map((row) => row.id)),
    roots: trashRootsOf(scopeRows.filter((row) => confirmed.has(row.id))),
  };
}

export interface TrashBranch<T> {
  row: T;
  children: TrashBranch<T>[];
}

/** Build a display tree in linear time. A corrupt cycle is shown from its first remaining row. */
export function trashTreeOf<T extends { id: string; parentId: string | null }>(rows: readonly T[]): TrashBranch<T>[] {
  const children = new Map<string, T[]>();
  for (const row of rows) {
    if (row.parentId === null) continue;
    const siblings = children.get(row.parentId);
    if (siblings) siblings.push(row);
    else children.set(row.parentId, [row]);
  }
  const visited = new Set<string>();
  const roots: TrashBranch<T>[] = [];
  for (const row of [...trashRootsOf(rows), ...rows]) {
    if (visited.has(row.id)) continue;
    const root: TrashBranch<T> = { row, children: [] };
    roots.push(root);
    visited.add(row.id);
    const remaining = [root];
    for (let cursor = 0; cursor < remaining.length; cursor++) {
      const branch = remaining[cursor];
      for (const child of children.get(branch.row.id) ?? []) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        const descendant: TrashBranch<T> = { row: child, children: [] };
        branch.children.push(descendant);
        remaining.push(descendant);
      }
    }
  }
  return roots;
}

export function trashExpiryCutoff(now: number, days: number): string | null {
  const cutoff = new Date(now - days * 86_400_000);
  return days > 0 && Number.isFinite(cutoff.getTime()) ? cutoff.toISOString() : null;
}

export function isTrashExpired(deletedAt: string | null, cutoff: string): boolean {
  return !!deletedAt && Date.parse(deletedAt) < Date.parse(cutoff);
}

export function selectExpiredTrashRoots<T extends { id: string; parentId: string | null; deletedAt: string | null }>(
  items: readonly T[],
  options: { now: number; days?: number },
): Array<{ root: T; expiredBefore: string }> {
  const expiredBefore = trashExpiryCutoff(options.now, options.days ?? TRASH_AUTO_PURGE_DAYS);
  if (!expiredBefore) return [];
  return trashRootsOf(items)
    .filter((item) => isTrashExpired(item.deletedAt, expiredBefore))
    .map((root) => ({ root, expiredBefore }));
}

type RestorationIdentity = { restoreId?: string; objectVersion?: string; trashedAt?: string | null };

/** A later soft delete can still belong to the new version created by an explicit restore. */
export function hasExplicitRestoreSince(entry: RestorationIdentity, previous: RestorationIdentity | undefined): boolean {
  const newObjectVersion = !!entry.objectVersion && entry.objectVersion !== previous?.objectVersion;
  return !!entry.restoreId && (entry.restoreId !== previous?.restoreId || newObjectVersion)
    && (!entry.trashedAt || newObjectVersion);
}
