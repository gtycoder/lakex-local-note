/**
 * 261224 · 首次相遇「以云端为准」的两处上行漏洞：
 *  - 内容一致时 withMetaLww 仍按本地较新的 updatedAt 取本地标题/锁；
 *  - fieldChanged / lock / tag 的独立通道不看 encounter，照样置 indexChanged 发布。
 * 另含小记 publishes 去重（Set）。
 */
import { describe, expect, it } from "vitest";
import { sha256Hex } from "./syncUtils.js";
import { planSync } from "./s3v3/plan/plan.js";
import type { LakeIndex, LakeNoteEntry, QuickNoteEntry, QuickNotesIndex } from "./s3v3/protocol/s3v3Index.js";

const enc = (s: string) => new TextEncoder().encode(s);
const H = (s: string) => sha256Hex(enc(s));
const ISO1 = "2026-01-01T00:00:00.000Z";
const ISO2 = "2026-01-02T00:00:00.000Z";

const lake = (notes: LakeNoteEntry[]): LakeIndex => ({ v: 3, space: "lake", notes, folders: [] });
const quick = (items: QuickNoteEntry[] = []): QuickNotesIndex => ({ v: 3, space: "quickNotes", items, tags: [] });
const baseState = () => ({ restorePending: [], purgeIntents: [], folderPurgeIntents: [] });
const note = (over: Partial<LakeNoteEntry> = {}): LakeNoteEntry => ({
  id: "n1", title: "n1", parentId: null, sortOrder: 0, updatedAt: ISO1, contentHash: H("same"), ...over,
});
const world = (notes: LakeNoteEntry[], items: QuickNoteEntry[] = []) => ({
  lake: lake(notes), quickNotes: quick(items), folders: [] as LakeIndex["folders"],
});

describe("261224 · 首次相遇 cloud-wins 本地不上行", () => {
  it("内容一致 + 本地标题更新：apply-remote 用云端标题，且不发布", () => {
    const local = note({ title: "local title", updatedAt: ISO2 });
    const remote = note({ title: "cloud title", updatedAt: ISO1 });
    const plan = planSync({ local: world([local]), base: null, remote: world([remote]), state: baseState(), encounter: "cloud-wins", now: ISO2 });
    expect(plan.publish).toBeNull();
    const w = plan.writes.find((x) => x.kind === "apply-remote" && x.id === "n1");
    expect(w).toBeTruthy();
    if (w && w.kind === "apply-remote") expect(w.meta.title).toBe("cloud title");
  });

  it("staleRebase cloud-wins：fieldChanged 的本地改名也不得强推发布", () => {
    const base = note({ title: "base title", updatedAt: ISO1 });
    const local = note({ title: "local title", updatedAt: ISO2 });
    const remote = note({ title: "base title", updatedAt: ISO1 });
    const plan = planSync({
      local: world([local]), base: world([base]), remote: world([remote]),
      state: { ...baseState(), fieldChangedIds: ["n1"] }, encounter: "cloud-wins", staleRebase: true, now: ISO2,
    });
    expect(plan.publish).toBeNull();
    const w = plan.writes.find((x) => x.kind === "apply-remote" && x.id === "n1");
    if (w && w.kind === "apply-remote") expect(w.meta.title).toBe("base title");
  });

  it("内容一致但本地锁更新：不发布锁，并落回远端锁", () => {
    const local = note({ isLocked: true, lockedAt: ISO2 });
    const remote = note({ isLocked: false, lockedAt: ISO1 });
    const plan = planSync({ local: world([local]), base: null, remote: world([remote]), state: baseState(), encounter: "cloud-wins", now: ISO2 });
    expect(plan.publish).toBeNull();
    const w = plan.writes.find((x) => x.kind === "apply-remote" && x.id === "n1");
    if (w && w.kind === "apply-remote") expect(w.meta.isLocked).toBe(false);
  });

  it("小记 cloud-wins：本地较新的标签关系不发布，且写回远端", () => {
    const item = (over: Partial<QuickNoteEntry> = {}): QuickNoteEntry => ({
      id: "q1", createdAt: ISO1, updatedAt: ISO1, contentHash: H("q"), ...over,
    });
    const local = item({ tagIds: ["t1"], tagsUpdatedAt: ISO2 });
    const remote = item({ tagIds: [], tagsUpdatedAt: ISO1 });
    const plan = planSync({ local: world([], [local]), base: null, remote: world([], [remote]), state: baseState(), encounter: "cloud-wins", now: ISO2 });
    expect(plan.publish).toBeNull();
    const w = plan.writes.find((x) => x.kind === "apply-remote" && x.space === "quickNotes" && x.id === "q1");
    expect(w).toBeTruthy();
  });

  it("cloud-wins 不发布本地小记 purge 墓碑，且本轮不生成 quick-purge 删除", () => {
    const q1: QuickNoteEntry = { id: "q1", createdAt: ISO1, updatedAt: ISO1, contentHash: H("q") };
    const plan = planSync({
      local: world([], []), base: null, remote: world([], [q1]),
      state: { ...baseState(), purgedQuickIds: ["q1"] }, encounter: "cloud-wins", now: ISO2,
    });
    expect(plan.publish?.quickNotes.purged).toBeUndefined();
    expect(plan.deletes.some((d) => d.space === "quickNotes" && d.id === "q1")).toBe(false);
  });

  it("cloud-wins 不把本地独有标签目录推上云端（并请 engine 清本地独有标签）", () => {
    const local = world([], []);
    local.quickNotes.tags = [{ id: "t1", name: "local-only", createdAt: ISO1, updatedAt: ISO1 }];
    const plan = planSync({ local, base: null, remote: world([], []), state: { ...baseState(), pendingTagDeletes: ["t1"] }, encounter: "cloud-wins", now: ISO2 });
    expect(plan.publish).toBeNull();
    expect(plan.quickTags ?? []).toEqual([]);
    expect(plan.quickTagRemoved).toContain("t1");
  });
});

describe("261224 · 小记 publishes 去重", () => {
  it("正文 + 标签同轮本地赢时，quickNotes 发布列表只有一个 q1", () => {
    const item = (over: Partial<QuickNoteEntry> = {}): QuickNoteEntry => ({
      id: "q1", createdAt: ISO1, updatedAt: ISO1, contentHash: H("q-old"), ...over,
    });
    const base = item();
    const local = item({ contentHash: H("q-new"), tagIds: ["t1"], tagsUpdatedAt: ISO2 });
    const remote = item();
    const plan = planSync({ local: world([], [local]), base: world([], [base]), remote: world([], [remote]), state: baseState(), now: ISO2 });
    expect(plan.publishes.quickNotes).toEqual(["q1"]);
    expect(new Set(plan.publishes.quickNotes).size).toBe(plan.publishes.quickNotes.length);
  });
});
