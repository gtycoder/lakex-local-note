import { describe, expect, it } from "vitest";
import { TRASH_NOTEBOOK_ID } from "../../syncDecisions.js";
import type { LakeIndex, LakeNoteEntry } from "../protocol/index.js";
import { planSync } from "./plan.js";
import { expiredMirroredIds, selectTrashRetention } from "./trashExpiry.js";

const now = "2026-12-17T10:00:00.000Z";
const time = "2026-08-01T10:00:00.000Z";
const policy = { days: 90, revision: "a".repeat(64) };
const root: LakeIndex["folders"][number] = { id: "g1", title: "parent", parentId: null, sortOrder: 0, nodeType: "group" as const,
  updatedAt: time, icon: null, trashedAt: time, deletedFromParentId: "parent" };
const leaf: LakeNoteEntry = { id: "n1", title: "note", parentId: null, sortOrder: 0, updatedAt: time,
  contentHash: "b".repeat(64), trashedAt: time, deletedFromParentId: "g1", restoreId: "c".repeat(64), objectVersion: "d".repeat(64) };
const index = (notes = [leaf], folders = [root]): LakeIndex => ({ v: 3, space: "lake", notes, folders, trashRetention: policy });
const localIndex = (): LakeIndex => index([{ ...leaf, parentId: "g1", restoreId: undefined, objectVersion: undefined }], [{ ...root, parentId: TRASH_NOTEBOOK_ID }]);
const world = (lake: LakeIndex) => ({ lake, folders: lake.folders, quickNotes: { v: 3 as const, space: "quickNotes" as const, items: [] } });
const state = { restorePending: [], purgeIntents: [], folderPurgeIntents: [] };

describe("cloud trash retention", () => {
  it("accepts settings only against their observed revision", () => {
    const disabled = { days: 0, revision: "e".repeat(64) };
    expect(selectTrashRetention(policy, { policy: disabled, expectedRevision: policy.revision })).toBe(disabled);
    expect(selectTrashRetention(policy, { policy: disabled, expectedRevision: null })).toBe(policy);
    const current = world(index());
    const plan = planSync({ base: current, local: current, remote: current, state, now, expireMirroredTrash: true,
      trashRetentionProposal: { policy: disabled, expectedRevision: policy.revision } });
    expect(plan.publish?.lake.trashRetention).toEqual(disabled);
    expect(plan.publish?.lake.notes.map((item) => item.id)).toEqual(["n1"]);
  });

  it("publishes expiry against the observed deletion and leaves the local body recoverable", () => {
    const base = world(index());
    const plan = planSync({ base, local: world(localIndex()), remote: base, state, now, expireMirroredTrash: true });
    expect(plan.publish?.lake.notes).toEqual([]);
    expect(plan.publish?.lake.folders).toEqual([]);
    expect(plan.writes).toContainEqual({ kind: "set-lifecycle", space: "lake", id: "n1", lifecycle: "cloud-deleted" });
    expect(plan.writes).toContainEqual({ kind: "remove-folder", id: "g1" });
    expect(plan.deletes).toEqual([]);
  });

  it("rejects an unseen deletion, a restored child, a new child, or a replaced storage version", () => {
    const base = index(), local = localIndex(), at = Date.parse(now);
    expect(expiredMirroredIds(undefined, local, base, at).size).toBe(0);
    expect(expiredMirroredIds(base, index([{ ...leaf, trashedAt: null, parentId: "g1" }]), base, at).size).toBe(0);
    expect(expiredMirroredIds(base, index([...local.notes, { ...leaf, id: "new", trashedAt: null, parentId: "g1" }]), base, at).size).toBe(0);
    expect(expiredMirroredIds(base, local, index([{ ...leaf, objectVersion: "f".repeat(64) }]), at).size).toBe(0);
  });
});
