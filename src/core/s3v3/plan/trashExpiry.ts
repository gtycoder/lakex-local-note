import { selectExpiredTrashRoots, trashParentOf, type TrashRetentionPolicy, type TrashRetentionProposal } from "../../trashPolicy.js";
import type { LakeIndex } from "../protocol/index.js";

/** A proposal can replace only the policy revision on which the user made the change. */
export function selectTrashRetention(
  current: TrashRetentionPolicy | undefined,
  proposal: TrashRetentionProposal | undefined,
): TrashRetentionPolicy | undefined {
  if (!proposal || proposal.expectedRevision !== (current?.revision ?? null)) return current;
  return proposal.policy;
}

type LakeEntry = LakeIndex["notes"][number] | LakeIndex["folders"][number];

function entries(index: LakeIndex): LakeEntry[] {
  return [...index.folders, ...index.notes];
}

function parentOf(entry: LakeEntry): string | null {
  return entry.trashedAt
    ? trashParentOf(entry.parentId, entry.deletedFromParentId ?? null)
    : entry.parentId;
}

function sameDeletion(candidate: LakeEntry, observed: LakeEntry | undefined): boolean {
  return !!candidate.trashedAt && !!observed && candidate.trashedAt === observed.trashedAt
    && parentOf(candidate) === parentOf(observed);
}

/** Expire only complete subtrees whose deletion was observed on this device and remains current. */
export function expiredMirroredIds(
  base: LakeIndex | undefined, local: LakeIndex, remote: LakeIndex, now: number,
): Set<string> {
  const expired = new Set<string>();
  const policy = remote.trashRetention;
  if (!base || !policy || !policy.days) return expired;

  const remoteEntries = entries(remote);
  const roots = selectExpiredTrashRoots(remoteEntries.filter((item) => item.trashedAt)
    .map((item) => ({ id: item.id, parentId: parentOf(item), deletedAt: item.trashedAt ?? null })), { now, days: policy.days });
  if (roots.length === 0) return expired;

  const localEntries = entries(local);
  const present = new Map(localEntries.map((item) => [item.id, item]));
  const previouslySeen = new Map(entries(base).map((item) => [item.id, item]));
  const byParent = new Map<string, Set<string>>();
  const cloud = new Map(remoteEntries.map((item) => [item.id, item]));
  for (const entry of [...remoteEntries, ...localEntries]) {
    const parent = parentOf(entry);
    if (!parent) continue;
    const children = byParent.get(parent) ?? new Set<string>();
    children.add(entry.id);
    byParent.set(parent, children);
  }
  for (const { root } of roots) {
    const subtree = new Set([root.id]);
    let unchanged = true;
    for (const id of subtree) {
      const item = cloud.get(id);
      const earlier = previouslySeen.get(id);
      const here = present.get(id);
      if (!item || !sameDeletion(item, earlier) || !sameDeletion(item, here)
        || item.restoreId !== earlier?.restoreId
        || ("contentHash" in item && (!earlier || !("contentHash" in earlier) || item.objectVersion !== earlier.objectVersion
          || !here || !("contentHash" in here) || item.contentHash !== here.contentHash))
        || ("nodeType" in item && item.nodeType === "notebook" && item.space === "diary")) {
        unchanged = false;
        break;
      }
      for (const child of byParent.get(id) ?? []) subtree.add(child);
    }
    if (unchanged) for (const id of subtree) expired.add(id);
  }
  return expired;
}
