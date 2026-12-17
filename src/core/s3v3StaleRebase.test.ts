import { describe, expect, it } from "vitest";
import { planLakeMerge, planQuickNotesMerge } from "./s3v3Merge.js";

const NOW = "2026-12-17T10:00:00.000Z";
const h = (c: string) => c.repeat(64);
const ctx = (staleRebase: boolean) => ({ restorePending: new Set<string>(), purgeIntents: new Set<string>(), folderPurgeIntents: new Set<string>(), encounter: "cloud-wins" as const, trashNow: NOW, staleRebase });
const note = (id: string, hash = h("a")) => ({ id, title: id, parentId: null, sortOrder: 0, updatedAt: NOW, contentHash: hash, assetsHash: "" });
const lake = (notes: Array<ReturnType<typeof note>>) => ({ v: 3 as const, space: "lake" as const, notes, folders: [] });

describe("stale cloud-wins: 旧 baseline 没记录的本地新建项保留 upload", () => {
  const base = lake([note("old")]);
  const local = lake([note("old"), note("new", h("b"))]);
  const remote = lake([]);
  it("staleRebase：旧 baseline 有的本地独有 → 仅本地回收站；旧 baseline 没有的 → upload", () => {
    const plan = planLakeMerge(base, local, remote, ctx(true));
    const byId = new Map(plan.notes.map((n) => [n.id, n]));
    expect(byId.get("old")?.kind).toBe("remote-purged-trash");
    expect(byId.get("new")?.kind).toBe("upload");
    expect(byId.get("new")?.uploadLocal).toBe(true);
  });
  it("普通 first-encounter cloud-wins 语义不变：本地独有都进仅本地（没有旧 baseline 可分类）", () => {
    const plan = planLakeMerge(base, local, remote, ctx(false));
    expect(plan.notes.map((n) => n.kind)).toEqual(["remote-purged-trash", "remote-purged-trash"]);
  });
  it("旧 baseline 有的本地独有且 remote 有（改过）→ 远端胜 + archive（cloud-wins 不变）", () => {
    const plan = planLakeMerge(base, lake([note("old", h("c"))]), lake([note("old", h("d"))]), ctx(true));
    expect(plan.notes[0].kind).toBe("remote-wins-history");
  });
  it("旧 baseline 没有、本地新建的文件夹不丢：uploadLocal=true（stale）；普通 cloud-wins 仍 suppressed", () => {
    const folder = { id: "fnew", title: "新组", parentId: null, sortOrder: 0, nodeType: "group" as const, updatedAt: NOW, icon: null };
    const b = { v: 3 as const, space: "lake" as const, notes: [], folders: [folder] };
    const empty = { v: 3 as const, space: "lake" as const, notes: [], folders: [] };
    const withStale = planLakeMerge(null, b, empty, ctx(true));
    expect(withStale.folders[0].kind).toBe("upload");
    expect(withStale.folders[0].uploadLocal).toBe(true);
    const plain = planLakeMerge(null, b, empty, ctx(false));
    expect(plain.folders[0].uploadLocal).toBe(false);
  });
});

describe("stale cloud-wins: 小记新建项同样保留 upload", () => {
  const q = (id: string, hash = h("e"), extra: Record<string, unknown> = {}) => ({ id, contentHash: hash, createdAt: NOW, updatedAt: NOW, assetsHash: "", ...extra });
  const qbase = { v: 3 as const, space: "quickNotes" as const, items: [q("qold")], purged: [] };
  const qlocal = { v: 3 as const, space: "quickNotes" as const, items: [q("qold"), q("qnew", h("f"))], purged: [] };
  const qremote = { v: 3 as const, space: "quickNotes" as const, items: [], purged: [] };
  it("staleRebase：旧 baseline 有的 qold → local-delete；旧 baseline 没有的 qnew → upload", () => {
    const p = planQuickNotesMerge(qbase, qlocal, qremote, new Set(), new Set(), new Set(), new Set(), "cloud-wins", NOW, true);
    const byId = new Map(p.items.map((i) => [i.id, i]));
    expect(byId.get("qold")?.kind).toBe("local-delete");
    expect(byId.get("qnew")?.kind).toBe("upload");
    expect(byId.get("qnew")?.uploadLocal).toBe(true);
  });
  it("普通 cloud-wins 不变：qnew 也 local-delete", () => {
    const p = planQuickNotesMerge(qbase, qlocal, qremote, new Set(), new Set(), new Set(), new Set(), "cloud-wins", NOW, false);
    const byId = new Map(p.items.map((i) => [i.id, i]));
    expect(byId.get("qnew")?.kind).toBe("local-delete");
  });
});