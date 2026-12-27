/**
 * 三方合并（planLakeMerge / planQuickNotesMerge / planSync）的确定性模型/性质测试。
 *
 * 契约来源：docs/SYNC-PROTOCOL.md §9.1/§9.3/§9.5/§9.8/§9.9/§10。用自写 seeded PRNG（mulberry32）
 * 生成小世界（base × local × remote + 意图集合），逐轮验证不变量：
 *   · 本地删除（purge 意图）传播、恢复标记优先、缺席/新增语义；
 *   · 被远端缺席/移入回收站 + 本地未发布编辑强制留档；
 *   · 位置、内容、编辑锁三个赢家相互独立（发布条目/落库 meta 各自取自己的赢家）；
 *   · 被远端删除的副本（remote-purged-trash）/本地 purge 绝不重新发布（无幽灵发布、不 PUT 正文）；
 *   · 同一输入计划确定性且不修改输入；零变更世界不发布不传输。
 *
 * 失败消息带固定 seed + 轮次 + 完整输入，可直接重放。不写任何墙钟断言。
 */
import { describe, expect, it } from "vitest";
import { planLakeMerge, planQuickNotesMerge, type LakeFolderPlan, type LakeNotePlan, type QuickNotePlan } from "./s3v3Merge.js";
import { planSync, type PlanState, type PlanWorld } from "./s3v3/plan/plan.js";
import { lockStateOf, mergeNoteLock, mergeNotePosition, positionFields, positionOf, samePosition } from "./s3v3/plan/positionMerge.js";
import type { LakeFolderEntry, LakeIndex, LakeNoteEntry, QuickNoteEntry, QuickNotesIndex } from "./s3v3/protocol/s3v3Index.js";

const NOW = "2026-01-04T00:00:00.000Z";
const TIMES = ["2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z", "2026-01-03T00:00:00.000Z"] as const;
const HASHES = ["h1", "h2", "h3"] as const;
const NOTE_IDS = ["n0", "n1", "n2", "n3", "n4"] as const;
const FOLDER_IDS = ["f0", "f1"] as const;
const QUICK_IDS = ["q0", "q1", "q2", "q3"] as const;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const int = (rng: Rng, n: number): number => Math.floor(rng() * n);
const pick = <T,>(rng: Rng, values: readonly T[]): T => values[int(rng, values.length)]!;
const chance = (rng: Rng, p: number): boolean => rng() < p;
const sorted = (values: Iterable<string>): string[] => [...values].sort();

function check(condition: unknown, seed: number, index: number, label: string, input: unknown, extra?: unknown): asserts condition {
  if (condition) return;
  throw new Error(
    "[s3v3 merge model] " + label + " failed seed=" + seed + " iteration=" + index
    + "\nreplay: mulberry32(" + seed + ") iteration " + index
    + "\ninput=" + JSON.stringify(input)
    + (extra === undefined ? "" : "\nextra=" + JSON.stringify(extra)),
  );
}

function randomLakeNote(rng: Rng, id: string): LakeNoteEntry {
  const trashedAt = chance(rng, 0.25) ? pick(rng, TIMES) : null;
  const entry: LakeNoteEntry = {
    id,
    title: id + "-" + pick(rng, ["A", "B"] as const),
    parentId: trashedAt ? pick(rng, ["nb1", "notebook-trash", null] as const) : pick(rng, ["nb1", "nb2", null] as const),
    sortOrder: int(rng, 3),
    updatedAt: pick(rng, TIMES),
    contentHash: pick(rng, HASHES),
  };
  if (trashedAt) entry.trashedAt = trashedAt;
  if (trashedAt && chance(rng, 0.5)) entry.deletedFromParentId = pick(rng, ["nb1", "nb2", null] as const);
  if (chance(rng, 0.5)) {
    const lockedAt = chance(rng, 0.5) ? pick(rng, TIMES) : null;
    entry.isLocked = lockedAt ? chance(rng, 0.6) : false;
    if (chance(rng, 0.8)) entry.lockedAt = lockedAt;
  }
  if (chance(rng, 0.15)) entry.restoreId = "rid-" + id;
  return entry;
}

function randomFolder(rng: Rng, id: string): LakeFolderEntry {
  const trashedAt = chance(rng, 0.25) ? pick(rng, TIMES) : null;
  const entry: LakeFolderEntry = {
    id,
    title: id + "-" + pick(rng, ["A", "B"] as const),
    parentId: null,
    sortOrder: int(rng, 3),
    nodeType: chance(rng, 0.6) ? "notebook" : "group",
    icon: null,
    updatedAt: pick(rng, TIMES),
    space: chance(rng, 0.2) ? "diary" : null,
  };
  if (trashedAt) entry.trashedAt = trashedAt;
  if (chance(rng, 0.3)) entry.deletedFromParentId = pick(rng, ["nb1", null] as const);
  if (chance(rng, 0.2)) entry.restoreId = "frid-" + id;
  return entry;
}

function randomQuickNote(rng: Rng, id: string): QuickNoteEntry {
  const entry: QuickNoteEntry = {
    id,
    createdAt: TIMES[0],
    updatedAt: pick(rng, TIMES),
    contentHash: pick(rng, HASHES),
  };
  if (chance(rng, 0.25)) entry.trashedAt = pick(rng, TIMES);
  if (chance(rng, 0.25)) entry.restoreId = "qrid-" + id;
  if (chance(rng, 0.2)) entry.objectVersion = "qov-" + int(rng, 2);
  return entry;
}

interface ModelInput {
  base: PlanWorld | null;
  local: PlanWorld;
  remote: PlanWorld;
  restorePending: string[];
  purgeIntents: string[];
  folderPurgeIntents: string[];
  quickDeletes: string[];
  purgedQuickIds: string[];
}

function worldOf(lake: LakeIndex, quickNotes: QuickNotesIndex): PlanWorld {
  return { lake, quickNotes, folders: lake.folders };
}

function randomWorld(rng: Rng): ModelInput {
  const lakeSide = (): LakeIndex => {
    const notes: LakeNoteEntry[] = [];
    for (const id of NOTE_IDS) if (chance(rng, 0.62)) notes.push(randomLakeNote(rng, id));
    const folders: LakeFolderEntry[] = [];
    for (const id of FOLDER_IDS) if (chance(rng, 0.6)) folders.push(randomFolder(rng, id));
    return { v: 3, space: "lake", notes, folders };
  };
  const quickSide = (): QuickNotesIndex => {
    const items: QuickNoteEntry[] = [];
    for (const id of QUICK_IDS) if (chance(rng, 0.65)) items.push(randomQuickNote(rng, id));
    const purged = QUICK_IDS.filter(() => chance(rng, 0.12));
    return { v: 3, space: "quickNotes", items, ...(purged.length > 0 ? { purged } : {}) };
  };
  const base = chance(rng, 0.85) ? worldOf(lakeSide(), quickSide()) : null;
  const local = worldOf(lakeSide(), quickSide());
  const remote = worldOf(lakeSide(), quickSide());
  const allIds = [...NOTE_IDS, ...FOLDER_IDS, ...QUICK_IDS];
  const ids = (p: number): string[] => allIds.filter(() => chance(rng, p));
  return {
    base,
    local,
    remote,
    restorePending: ids(0.15),
    purgeIntents: ids(0.2),
    folderPurgeIntents: ids(0.15),
    quickDeletes: QUICK_IDS.filter(() => chance(rng, 0.2)),
    purgedQuickIds: [...new Set([...QUICK_IDS.filter(() => chance(rng, 0.08)), ...QUICK_IDS.filter(() => chance(rng, 0.08))])],
  };
}

type LakeKind = LakeNotePlan["kind"];
type FolderKind = LakeFolderPlan["kind"];
type QuickKind = QuickNotePlan["kind"];

/** 协议 §9.1 的独立转写：restore → purge 意图 → 缺席/新增 → contentHash。 */
function oracleLakeKind(
  b: LakeNoteEntry | undefined, l: LakeNoteEntry | undefined, r: LakeNoteEntry | undefined,
  restorePending: boolean, purgeIntent: boolean,
): LakeKind {
  if (restorePending && l && !l.trashedAt) return "upload";
  if (purgeIntent && !l && r) return "local-purge";
  if (!b) {
    if (l && !r) return "upload";
    if (!l && r) return "download";
    if (l && r) return l.contentHash === r.contentHash ? "none" : "remote-wins-history";
    return "none";
  }
  if (l && !r) return "remote-purged-trash";
  if (!l && r) return "download";
  if (!l || !r) return "none";
  const localChanged = l.contentHash !== b.contentHash;
  const remoteChanged = r.contentHash !== b.contentHash;
  if (!localChanged && !remoteChanged) return "none";
  if (localChanged && !remoteChanged) return "upload";
  if (!localChanged && remoteChanged) return "download";
  return "remote-wins-history";
}

/** 协议 §9.3 / planQuickNotesMerge 的独立转写（返回 null = 该 id 不产出计划条目）。 */
function oracleQuickKind(
  bb: QuickNoteEntry | undefined, ll: QuickNoteEntry | undefined, rr: QuickNoteEntry | undefined,
  restorePending: boolean, purgeIntent: boolean, localDeletes: ReadonlySet<string>, purgedIds: ReadonlySet<string>, id: string,
): QuickKind | null {
  if (purgeIntent && !ll && rr) return "local-purge";
  if (restorePending && ll && !ll.trashedAt) return "upload";
  if (purgedIds.has(id)) return ll || rr ? "local-purge" : null;
  if (ll && !rr && !bb) return "upload";
  if (!ll && rr && bb && localDeletes.has(id)) {
    return rr.restoreId && rr.restoreId !== bb.restoreId ? "download" : "local-delete";
  }
  if (!ll && rr) return "download";
  if (ll && !rr && bb) return "local-delete";
  if (!ll || !rr) return null;
  if (!bb) return ll.contentHash === rr.contentHash ? "none" : "remote-wins-history";
  if (ll.contentHash === rr.contentHash) return "none";
  const localChanged = ll.contentHash !== bb.contentHash;
  const remoteChanged = rr.contentHash !== bb.contentHash;
  if (localChanged && !remoteChanged) return "upload";
  if (!localChanged && remoteChanged) return "download";
  return "remote-wins-history";
}

const isDiary = (entry: { nodeType?: string; space?: unknown } | null | undefined): boolean =>
  !!entry && entry.nodeType === "notebook" && entry.space === "diary";

/** 目录判定（含日记单调性）。 */
function oracleFolderKind(
  b: LakeFolderEntry | undefined, l: LakeFolderEntry | undefined, r: LakeFolderEntry | undefined,
  restorePending: boolean, purgeIntent: boolean,
): FolderKind {
  let kind: FolderKind;
  if (restorePending && l && l.restoreId && !l.trashedAt) kind = "upload";
  else if (purgeIntent && !l && r) kind = "local-purge";
  else if (l && !r) kind = b ? "remote-purged-trash" : "upload";
  else if (!l && r) kind = "download";
  else if (!l || !r) kind = "none";
  else {
    const lChanged = !b || l.updatedAt !== b.updatedAt;
    const rChanged = !b || r.updatedAt !== b.updatedAt;
    if (lChanged && !rChanged) kind = "upload";
    else if (!lChanged && rChanged) kind = "download";
    else if (lChanged && rChanged) kind = l.updatedAt > r.updatedAt ? "upload" : "download";
    else kind = "none";
  }
  const localDiary = isDiary(l);
  const remoteDiary = isDiary(r);
  if (localDiary && !remoteDiary) kind = "upload";
  else if (!localDiary && remoteDiary) kind = "download";
  return kind;
}

const byId = <T extends { id: string }>(list: readonly T[]): Map<string, T> => new Map(list.map((entry) => [entry.id, entry]));

describe("planLakeMerge / planQuickNotesMerge 的三方合并性质（随机模型）", () => {
  it("lake 文档/目录 + 小记：判定顺序、覆盖性、确定性、输入不可变", () => {
    const seed = 0x5eed0101;
    const rng = mulberry32(seed);
    for (let round = 0; round < 400; round += 1) {
      const model = randomWorld(rng);
      const before = JSON.stringify(model);
      const restore = new Set(model.restorePending);
      const purge = new Set(model.purgeIntents);
      const folderPurge = new Set(model.folderPurgeIntents);
      const ctx = { restorePending: restore, purgeIntents: purge, folderPurgeIntents: folderPurge, trashNow: NOW };
      const lakePlan = planLakeMerge(model.base?.lake ?? null, model.local.lake, model.remote.lake, ctx);
      const lakeAgain = planLakeMerge(model.base?.lake ?? null, model.local.lake, model.remote.lake, ctx);
      check(JSON.stringify(lakePlan) === JSON.stringify(lakeAgain), seed, round, "planLakeMerge 确定性", model, lakePlan);

      const bNotes = byId(model.base?.lake.notes ?? []);
      const lNotes = byId(model.local.lake.notes);
      const rNotes = byId(model.remote.lake.notes);
      const noteIds = new Set([...bNotes.keys(), ...lNotes.keys(), ...rNotes.keys()]);
      check(lakePlan.notes.length === noteIds.size, seed, round, "文档覆盖性（每 id 恰一条）", model, lakePlan.notes);
      for (const id of sorted(noteIds)) {
        const b = bNotes.get(id);
        const l = lNotes.get(id);
        const r = rNotes.get(id);
        const p = lakePlan.notes.find((entry) => entry.id === id);
        check(!!p, seed, round, "文档计划缺失 " + id, model, lakePlan.notes);
        const expectedKind = oracleLakeKind(b, l, r, restore.has(id), purge.has(id));
        check(p.kind === expectedKind, seed, round, "文档 kind " + id, model, p);
        if (expectedKind === "upload") {
          check(p.applyRemote === false && p.uploadLocal === true && p.archiveLocal === false, seed, round, "上传条目 flags " + id, model, p);
        } else if (expectedKind === "download") {
          check(p.applyRemote === true && p.uploadLocal === false && p.archiveLocal === false, seed, round, "下载条目 flags " + id, model, p);
        } else if (expectedKind === "local-purge") {
          check(p.applyRemote === false && p.uploadLocal === false && p.archiveLocal === false, seed, round, "本地 purge flags " + id, model, p);
        } else if (expectedKind === "remote-purged-trash") {
          const localChanged = !!l && !!b && l.contentHash !== b.contentHash;
          check(p.applyRemote === true && p.uploadLocal === false && p.archiveLocal === localChanged, seed, round, "远端缺席条目 flags " + id, model, p);
        } else if (expectedKind === "remote-wins-history") {
          const localChanged = !!l && (!b ? !!r && l.contentHash !== r.contentHash : l.contentHash !== b.contentHash);
          check(p.applyRemote === true && p.uploadLocal === false && p.archiveLocal === localChanged, seed, round, "冲突留档条目 flags " + id, model, p);
        } else {
          check(p.archiveLocal === false, seed, round, "none 不留档 " + id, model, p);
        }
        // 关键优先级不变量（更具体的失败信息）。
        if (restore.has(id) && l && !l.trashedAt) check(p.kind === "upload", seed, round, "恢复标记优先 " + id, model, p);
        if (purge.has(id) && !l && r) check(p.kind === "local-purge", seed, round, "本地删除意图传播 " + id, model, p);
        if (b && l && !r && !(restore.has(id) && !l.trashedAt)) {
          check(p.kind === "remote-purged-trash" && p.applyRemote && !p.uploadLocal, seed, round, "云端缺席副本不回传 " + id, model, p);
        }
      }

      const bFolders = byId(model.base?.lake.folders ?? []);
      const lFolders = byId(model.local.lake.folders);
      const rFolders = byId(model.remote.lake.folders);
      // 目录计划只覆盖「本地或远端存在」的目录：只有基线知道、两端都已无实体的目录不会进入计划（也不会发布）。
      const folderIds = new Set([...lFolders.keys(), ...rFolders.keys()]);
      check(lakePlan.folders.length === folderIds.size, seed, round, "目录覆盖性", model, lakePlan.folders);
      for (const id of sorted(folderIds)) {
        const b = bFolders.get(id);
        const l = lFolders.get(id);
        const r = rFolders.get(id);
        const f = lakePlan.folders.find((entry) => entry.id === id);
        check(!!f, seed, round, "目录计划缺失 " + id, model, lakePlan.folders);
        const expectedKind = oracleFolderKind(b, l, r, restore.has(id), folderPurge.has(id));
        check(f.kind === expectedKind, seed, round, "目录 kind " + id, model, f);
        check(f.applyRemote === (f.kind === "download" || f.kind === "remote-purged-trash"), seed, round, "目录 applyRemote " + id, model, f);
        check(f.uploadLocal === (f.kind === "upload"), seed, round, "目录 uploadLocal " + id, model, f);
        if (restore.has(id) && l?.restoreId && !l.trashedAt) check(f.kind === "upload" || f.kind === "download", seed, round, "目录恢复不删除 " + id, model, f);
        // 日记单调性优先于普通删除/缺席判定：日记本只升不降（远端是日记时本地会被拉回 download/upload）。
        if (folderPurge.has(id) && !l && r && !isDiary(r)) check(f.kind === "local-purge", seed, round, "目录删除意图 " + id, model, f);
        const folderRestore = restore.has(id) && !!l?.restoreId && !l.trashedAt;
        if (l && !r && b && !isDiary(l) && !folderRestore) check(f.kind === "remote-purged-trash" && !f.uploadLocal, seed, round, "目录云端缺席不重发布 " + id, model, f);
      }

      const localDeletes = new Set(model.quickDeletes);
      const purgedIds = new Set(model.purgedQuickIds);
      const quickPlan = planQuickNotesMerge(
        model.base?.quickNotes ?? null, model.local.quickNotes, model.remote.quickNotes,
        restore, purge, localDeletes, purgedIds,
      );
      const quickAgain = planQuickNotesMerge(
        model.base?.quickNotes ?? null, model.local.quickNotes, model.remote.quickNotes,
        restore, purge, localDeletes, purgedIds,
      );
      check(JSON.stringify(quickPlan) === JSON.stringify(quickAgain), seed, round, "planQuickNotesMerge 确定性", model, quickPlan);
      const bQuick = byId(model.base?.quickNotes.items ?? []);
      const lQuick = byId(model.local.quickNotes.items);
      const rQuick = byId(model.remote.quickNotes.items);
      const quickIds = new Set([...bQuick.keys(), ...lQuick.keys(), ...rQuick.keys()]);
      for (const id of sorted(quickIds)) {
        const bb = bQuick.get(id);
        const ll = lQuick.get(id);
        const rr = rQuick.get(id);
        const expectedKind = oracleQuickKind(bb, ll, rr, restore.has(id), purge.has(id), localDeletes, purgedIds, id);
        const item = quickPlan.items.find((entry) => entry.id === id);
        if (expectedKind === null) {
          check(!item, seed, round, "小记不应产出计划条目 " + id, model, item);
          continue;
        }
        check(!!item, seed, round, "小记计划缺失 " + id, model, quickPlan.items);
        check(item.kind === expectedKind, seed, round, "小记 kind " + id, model, item);
        if (expectedKind === "upload") {
          check(item.applyRemote === false && item.uploadLocal === true && item.archiveLocal === false, seed, round, "小记上传 flags " + id, model, item);
        } else if (expectedKind === "download") {
          check(item.applyRemote === true && item.uploadLocal === false && item.archiveLocal === false, seed, round, "小记下载 flags " + id, model, item);
        } else if (expectedKind === "remote-wins-history") {
          check(item.applyRemote === true && item.uploadLocal === false && item.archiveLocal === true, seed, round, "小记冲突留档 flags " + id, model, item);
        } else if (expectedKind === "none") {
          // 内容一致：按元数据 LWW 决定是否上传/应用，但一致条目绝不留档。
          check(item.archiveLocal === false, seed, round, "小记一致条目 flags " + id, model, item);
        } else {
          check(item.applyRemote === false && item.uploadLocal === false && item.archiveLocal === false, seed, round, "小记删除类 flags " + id, model, item);
        }
        // 显式恢复优先于 purged 墓碑；purge 意图（本地无 + 远端有）先于其它。
        if (restore.has(id) && ll && !ll.trashedAt) check(item.kind !== "local-purge" && item.kind !== "local-delete", seed, round, "小记恢复优先于墓碑 " + id, model, item);
        if (purgedIds.has(id) && (ll || rr) && !(restore.has(id) && ll && !ll.trashedAt)) {
          check(item.kind === "local-purge", seed, round, "小记 purged 墓碑 " + id, model, item);
        }
        if (!ll && rr && !bb && !restore.has(id) && !purge.has(id) && !purgedIds.has(id)) {
          check(item.kind === "download", seed, round, "小记无基线远端新增 → download " + id, model, item);
        }
        // 本地软删只压「基线那一版」；远端显式恢复（新 restoreId）可覆盖旧删除（purge 意图/墓碑优先，另测）。
        if (!ll && rr && bb && localDeletes.has(id) && !purge.has(id) && !purgedIds.has(id) && !restore.has(id)) {
          const remoteRestored = !!rr.restoreId && rr.restoreId !== bb.restoreId;
          check(item.kind === (remoteRestored ? "download" : "local-delete"), seed, round, "小记软删与显式恢复 " + id, model, item);
        }
      }
      check(JSON.stringify(model) === before, seed, round, "合并层不得修改输入", model, null);
    }
  });

  it("一致世界零变更：不发布、不传输、不清理（随机 120 轮）", () => {
    const seed = 0x5eed0102;
    const rng = mulberry32(seed);
    for (let round = 0; round < 120; round += 1) {
      const model = randomWorld(rng);
      // 引擎状态里 purged 墓碑与远端索引的 purged 列表同源；做「一致世界」时把两边的墓碑列表对齐成空。
      const quickNotes = { ...model.local.quickNotes };
      delete quickNotes.purged;
      const world = worldOf(model.local.lake, quickNotes);
      const input = {
        local: world, base: world, remote: world,
        state: { restorePending: [], purgeIntents: [], folderPurgeIntents: [] },
        now: NOW,
      };
      const plan = planSync(input);
      check(plan.publish === null, seed, round, "零变更不发布", input, plan.publish);
      check(plan.reads.length === 0 && plan.writes.length === 0 && plan.transfers.length === 0 && plan.deletes.length === 0, seed, round, "零变更无 IO", input, plan);
      check(plan.warnings.length === 0, seed, round, "零变更无警告", input, plan.warnings);
    }
  });
});

describe("planSync：位置/锁/内容正交、强制留档、无幽灵发布（随机模型）", () => {
  it("随机 300 个世界逐条验证意图/发布/写入/传输一致性", () => {
    const seed = 0x5eed0201;
    const rng = mulberry32(seed);
    for (let round = 0; round < 300; round += 1) {
      const model = randomWorld(rng);
      const before = JSON.stringify(model);
      const state: PlanState = {
        restorePending: [...model.restorePending],
        purgeIntents: [...model.purgeIntents],
        folderPurgeIntents: [...model.folderPurgeIntents],
        quickDeletes: [...model.quickDeletes],
        purgedQuickIds: [...model.purgedQuickIds],
      };
      const input = { local: model.local, base: model.base, remote: model.remote, state, now: NOW };
      const plan = planSync(input);
      const again = planSync(input);
      check(JSON.stringify(plan) === JSON.stringify(again), seed, round, "planSync 确定性", input, plan);
      check(JSON.stringify(model) === before, seed, round, "planSync 不得修改输入", model, null);

      const restore = new Set(state.restorePending);
      const purge = new Set(state.purgeIntents);
      const folderPurge = new Set(state.folderPurgeIntents);
      const quickDeletes = new Set(state.quickDeletes ?? []);
      const purgedIds = new Set(state.purgedQuickIds ?? []);
      const bNotes = byId(model.base?.lake.notes ?? []);
      const lNotes = byId(model.local.lake.notes);
      const rNotes = byId(model.remote.lake.notes);
      const publishedLake = byId(plan.publish?.lake.notes ?? []);
      const publishedFolders = byId(plan.publish?.lake.folders ?? []);
      const publishedQuick = byId(plan.publish?.quickNotes.items ?? []);
      const noteIds = sorted(new Set([...bNotes.keys(), ...lNotes.keys(), ...rNotes.keys()]));
      const expectedPublishedLake: string[] = [];
      const expectedPublishedQuick: string[] = [];

      for (const id of noteIds) {
        const b = bNotes.get(id);
        const l = lNotes.get(id);
        const r = rNotes.get(id);
        const kind = oracleLakeKind(b, l, r, restore.has(id), purge.has(id));
        const restoreActive = restore.has(id) && !!l && !l.trashedAt;
        const published = publishedLake.get(id);
        const applyRemote = plan.writes.find((w) => w.kind === "apply-remote" && w.space === "lake" && w.id === id);
        const put = plan.transfers.find((t) => t.op === "put" && t.space === "lake" && t.id === id);
        const pos = mergeNotePosition({
          base: positionOf(b), local: positionOf(l), remote: positionOf(r),
          localUpdatedAt: l?.updatedAt ?? "", remoteUpdatedAt: r?.updatedAt ?? "",
        });
        const lock = mergeNoteLock({ base: lockStateOf(b), local: lockStateOf(l), remote: lockStateOf(r) });

        if (kind === "local-purge") {
          check(!published, seed, round, "local-purge 不得发布 " + id, model, published);
          check(plan.deletes.some((d) => d.space === "lake" && d.id === id), seed, round, "local-purge 必须进 deletes " + id, model, plan.deletes);
          check(!put, seed, round, "local-purge 不得 PUT " + id, model, put);
        } else if (kind === "remote-purged-trash") {
          const localChanged = !!l && !!b && l.contentHash !== b.contentHash;
          check(!published, seed, round, "云端缺席副本不得重新发布 " + id, model, published);
          check(!put, seed, round, "云端缺席副本不得 PUT " + id, model, put);
          check(plan.writes.some((w) => w.kind === "set-lifecycle" && w.space === "lake" && w.id === id && w.lifecycle === "cloud-deleted"), seed, round, "云端缺席副本进入 cloud-deleted " + id, model, plan.writes);
          check(
            plan.writes.some((w) => w.kind === "archive-local" && w.space === "lake" && w.id === id && w.reason === "cloud-absent") === localChanged,
            seed, round, "云端缺席副本留档判据 " + id, model, plan.writes,
          );
        } else if (l || r) {
          expectedPublishedLake.push(id);
          if (plan.publish) check(!!published, seed, round, "非 purge 条目应在发布索引中 " + id, model, plan.publish.lake.notes);
        }

        if (kind === "upload") {
          check(plan.publish !== null, seed, round, "upload 必须触发发布 " + id, model, plan.publish);
          if (l && (!r || r.contentHash !== l.contentHash)) {
            check(!!put && put.hash === l.contentHash, seed, round, "本地内容赢且与远端不同必须 PUT " + id, model, plan.transfers);
          }
        }
        if (put) {
          check(kind === "upload" && !!l && put.hash === l.contentHash, seed, round, "只允许本地内容赢家 PUT " + id, model, { kind, put });
        }

        if (published) {
          const expectedHash = kind === "upload" ? l!.contentHash : kind === "download" || kind === "remote-wins-history" ? r!.contentHash : (l ?? r)!.contentHash;
          check(published.contentHash === expectedHash, seed, round, "发布条目内容取内容赢家 " + id, model, { kind, published });
          if (restoreActive) {
            check(published.parentId === l!.parentId && published.trashedAt === undefined && published.deletedFromParentId === undefined, seed, round, "恢复发布位置取本地 " + id, model, published);
          } else if (pos.winner !== "same" && pos.position) {
            check(
              published.parentId === pos.position.parentId
              && (published.trashedAt ?? null) === pos.position.trashedAt
              && (published.deletedFromParentId ?? null) === pos.position.deletedFromParentId,
              seed, round, "发布条目位置取位置赢家 " + id, model, { pos, published },
            );
          }
          if (!restoreActive && lock.winner !== "same" && lock.state) {
            check(
              (published.isLocked ?? false) === lock.state.locked && (published.lockedAt ?? null) === lock.state.lockedAt,
              seed, round, "发布条目锁取锁赢家 " + id, model, { lock, published },
            );
          }
        }

        if (applyRemote && applyRemote.kind === "apply-remote") {
          check(!!r && applyRemote.meta.contentHash === r.contentHash, seed, round, "apply-remote 内容取远端 " + id, model, applyRemote);
          if (!restoreActive) {
            // 位置按 wire 投影口径比较（positionOf）：trashed 的 parentId 归一成 null、原始父按 dfp 兜底。
            // 远端赢时 plan 直接复用远端原条目（合法 wire 形态由下游 positionOf 投影），不是逐字段重写。
            const metaPos = positionOf({
              parentId: applyRemote.meta.parentId ?? null,
              trashedAt: applyRemote.meta.trashedAt ?? null,
              deletedFromParentId: applyRemote.meta.deletedFromParentId ?? null,
            });
            if (pos.winner === "local" && l) {
              check(
                !!metaPos && samePosition(metaPos, positionOf(l)!),
                seed, round, "内容远端赢时 apply-remote 位置仍取本地赢家 " + id, model, { pos, appliedPosition: metaPos, applyRemote },
              );
            } else if (pos.winner === "remote" && pos.position) {
              check(
                !!metaPos && samePosition(metaPos, pos.position),
                seed, round, "apply-remote 位置取远端赢家 " + id, model, { pos, appliedPosition: metaPos, applyRemote },
              );
            }
            if (lock.winner === "local" && lock.state) {
              check(
                (applyRemote.meta.isLocked ?? false) === lock.state.locked && (applyRemote.meta.lockedAt ?? null) === lock.state.lockedAt,
                seed, round, "正文被远端合并不得覆盖本地编辑锁 " + id, model, { lock, applyRemote },
              );
            }
            if (lock.winner === "remote" && lock.state) {
              check(
                (applyRemote.meta.isLocked ?? false) === lock.state.locked && (applyRemote.meta.lockedAt ?? null) === lock.state.lockedAt,
                seed, round, "apply-remote 锁取远端赢家 " + id, model, { lock, applyRemote },
              );
            }
          }
        }
        const applyPosition = plan.writes.find((w) => w.kind === "apply-position" && w.id === id);
        if (pos.winner === "remote" && pos.position && !restoreActive && kind !== "local-purge" && kind !== "remote-purged-trash" && !(applyRemote && r)) {
          check(
            !!applyPosition && applyPosition.kind === "apply-position"
            && JSON.stringify(applyPosition.position) === JSON.stringify(positionFields(pos.position)),
            seed, round, "位置远端赢且无 apply-remote 时必须 apply-position " + id, model, { pos, applyRemote, applyPosition },
          );
        }
        if (applyPosition && applyPosition.kind === "apply-position") {
          // 恢复轮同样可能拿到远端位置赢家（apply-position 只看位置合并；恢复的发布位置另由 restore 分支覆盖）。
          check(pos.winner === "remote", seed, round, "apply-position 只在位置远端赢时出现 " + id, model, { pos, applyPosition });
        }
        const applyLock = plan.writes.find((w) => w.kind === "apply-lock" && w.id === id);
        if (lock.winner === "remote" && lock.state && !(applyRemote && r)) {
          check(
            !!applyLock && applyLock.kind === "apply-lock" && applyLock.locked === lock.state.locked && applyLock.lockedAt === lock.state.lockedAt,
            seed, round, "锁远端赢且无 apply-remote 时必须 apply-lock " + id, model, { lock, applyRemote, applyLock },
          );
        }
        if (applyLock && applyLock.kind === "apply-lock") {
          check(lock.winner === "remote", seed, round, "apply-lock 只在锁远端赢时出现 " + id, model, { lock, applyLock });
        }
        if (lock.winner === "local" && !restoreActive) {
          check(plan.publish !== null && plan.publishes.lake.includes(id), seed, round, "本地锁赢必须发布 " + id, model, { lock, publishes: plan.publishes });
        }
        if (kind === "remote-wins-history" && r) {
          check(plan.warnings.some((w) => w.code === "conflict_kept_history" && w.id === id && w.space === "lake"), seed, round, "冲突必须出 conflict_kept_history " + id, model, plan.warnings);
        }
        // 被远端移入回收站 + 本地未发布编辑 ⇒ 强制留档（§9.9 五要素）。
        const mergeArchiveLocal = kind === "remote-wins-history" && !!l && (!b ? !!r && l.contentHash !== r.contentHash : l.contentHash !== b.contentHash);
        const localContentChanged = !!l && !!b && l.contentHash !== b.contentHash;
        const contentWinsLocal = kind !== "download" && kind !== "remote-wins-history";
        const trashArchive = !restoreActive && !mergeArchiveLocal && pos.winner === "remote" && !!r?.trashedAt
          && !l?.trashedAt && localContentChanged && contentWinsLocal;
        if (trashArchive) {
          check(
            plan.writes.some((w) => w.kind === "archive-local" && w.space === "lake" && w.id === id && w.reason === "remote-wins"),
            seed, round, "远端移入回收站且本地有未发布编辑必须强制留档 " + id, model, plan.writes,
          );
        }
      }
      if (plan.publish) {
        check(
          JSON.stringify(sorted(publishedLake.keys())) === JSON.stringify(sorted(expectedPublishedLake)),
          seed, round, "发布索引文档集合 = 非 purge 且有实体的条目", model, { expected: sorted(expectedPublishedLake), actual: sorted(publishedLake.keys()) },
        );
      }

      // 目录：发布集合完整、本地 purge/远端缺席不重发布、日记单调。
      const bFolders = byId(model.base?.lake.folders ?? []);
      const lFolders = byId(model.local.lake.folders);
      const rFolders = byId(model.remote.lake.folders);
      // 与 planLakeMerge 一致：只遍历本地/远端仍存在的目录（仅基线存在的目录不会进计划，也不会被发布）。
      const folderIds = sorted(new Set([...lFolders.keys(), ...rFolders.keys()]));
      const expectedPublishedFolders: string[] = [];
      for (const id of folderIds) {
        const b = bFolders.get(id);
        const l = lFolders.get(id);
        const r = rFolders.get(id);
        const kind = oracleFolderKind(b, l, r, restore.has(id), folderPurge.has(id));
        if (kind === "upload" || kind === "download" || kind === "none") expectedPublishedFolders.push(id);
        const f = publishedFolders.get(id);
        if (kind === "local-purge" || kind === "remote-purged-trash" || kind === "local-delete") {
          check(!f, seed, round, "目录 purge/远端缺席不得发布 " + id, model, f);
        }
        if (kind === "remote-purged-trash") {
          check(plan.writes.some((w) => w.kind === "remove-folder" && w.id === id), seed, round, "目录远端缺席必须 remove-folder " + id, model, plan.writes);
        }
        if (kind === "upload") check(plan.publish !== null, seed, round, "目录 upload 必须触发发布 " + id, model, plan.publish);
        if (f && !(restore.has(id) && l && !l.trashedAt)) {
          const fPos = mergeNotePosition({
            base: positionOf(b), local: positionOf(l), remote: positionOf(r),
            localUpdatedAt: l?.updatedAt ?? "", remoteUpdatedAt: r?.updatedAt ?? "",
          });
          if (fPos.winner !== "same" && fPos.position) {
            check(
              f.parentId === fPos.position.parentId
              && (f.trashedAt ?? null) === fPos.position.trashedAt
              && (f.deletedFromParentId ?? null) === fPos.position.deletedFromParentId,
              seed, round, "目录发布位置取位置赢家 " + id, model, { fPos, f },
            );
          }
        }
      }
      if (plan.publish) {
        check(
          JSON.stringify(sorted(publishedFolders.keys())) === JSON.stringify(sorted(expectedPublishedFolders)),
          seed, round, "发布索引目录集合", model, { expected: sorted(expectedPublishedFolders), actual: sorted(publishedFolders.keys()) },
        );
      }

      // 小记：判定、发布集合、墓碑/软删写操作、正文 PUT 不误发。
      const bQuick = byId(model.base?.quickNotes.items ?? []);
      const lQuick = byId(model.local.quickNotes.items);
      const rQuick = byId(model.remote.quickNotes.items);
      const remotePurged = new Set(model.remote.quickNotes.purged ?? []);
      const quickIds = sorted(new Set([...bQuick.keys(), ...lQuick.keys(), ...rQuick.keys()]));
      for (const id of quickIds) {
        const bb = bQuick.get(id);
        const ll = lQuick.get(id);
        const rr = rQuick.get(id);
        const kind = oracleQuickKind(bb, ll, rr, restore.has(id), purge.has(id), quickDeletes, purgedIds, id);
        const q = publishedQuick.get(id);
        const put = plan.transfers.find((t) => t.op === "put" && t.space === "quickNotes" && t.id === id);
        if (kind === null) {
          check(!q, seed, round, "小记不应发布 " + id, model, q);
          continue;
        }
        if (kind === "local-purge" || kind === "local-delete") {
          check(!q, seed, round, "小记删除类不得发布 " + id, model, q);
          check(!put, seed, round, "小记删除类不得 PUT " + id, model, put);
        } else if (plan.publish) {
          expectedPublishedQuick.push(id);
          check(!!q, seed, round, "小记非删除条目应在发布索引中 " + id, model, plan.publish.quickNotes.items);
          const expectedHash = kind === "upload" ? ll!.contentHash : kind === "download" || kind === "remote-wins-history" ? rr!.contentHash : q!.contentHash;
          check(q!.contentHash === expectedHash, seed, round, "小记发布内容取内容赢家 " + id, model, { kind, q });
        }
        if (kind === "upload") {
          check(plan.publish !== null, seed, round, "小记 upload 必须触发发布 " + id, model, plan.publish);
          if (ll && (!rr || rr.contentHash !== ll.contentHash)) {
            check(!!put && put.hash === ll.contentHash, seed, round, "小记本地内容赢必须 PUT " + id, model, plan.transfers);
          }
        }
        if (put) check(kind === "upload" && !!ll && put.hash === ll.contentHash, seed, round, "小记只允许本地内容赢家 PUT " + id, model, { kind, put });
        if (kind === "remote-wins-history" && rr) {
          check(plan.warnings.some((w) => w.code === "conflict_kept_history" && w.id === id && w.space === "quickNotes"), seed, round, "小记冲突必须出 conflict_kept_history " + id, model, plan.warnings);
          check(plan.writes.some((w) => w.kind === "archive-local" && w.space === "quickNotes" && w.id === id && w.reason === "remote-wins"), seed, round, "小记冲突留档 " + id, model, plan.writes);
        }
        if (kind === "local-purge") {
          if (remotePurged.has(id) && ll) {
            check(plan.writes.some((w) => w.kind === "quick-purge" && w.space === "quickNotes" && w.id === id), seed, round, "他端 purged 墓碑 ⇒ 本端不留副本 " + id, model, plan.writes);
          } else if (!remotePurged.has(id)) {
            check(plan.deletes.some((d) => d.space === "quickNotes" && d.id === id), seed, round, "小记 purge 必须进 deletes " + id, model, plan.deletes);
          }
        }
        if (kind === "local-delete" && ll) {
          check(plan.writes.some((w) => w.kind === "quick-soft-delete" && w.space === "quickNotes" && w.id === id), seed, round, "小记软删跟随 quick-soft-delete " + id, model, plan.writes);
        }
      }
      if (plan.publish) {
        check(
          JSON.stringify(sorted(publishedQuick.keys())) === JSON.stringify(sorted(expectedPublishedQuick)),
          seed, round, "发布索引小记集合", model, { expected: sorted(expectedPublishedQuick), actual: sorted(publishedQuick.keys()) },
        );
      }
    }
  });
});

describe("正交合并的回归见证用例（planSync 层）", () => {
  const H = (s: string) => "hash-" + s;
  const baseNote = (over: Partial<LakeNoteEntry> = {}): LakeNoteEntry => ({
    id: "n1", title: "T", parentId: "nb1", sortOrder: 0, updatedAt: TIMES[0], contentHash: H("v1"), ...over,
  });
  const world = (notes: LakeNoteEntry[]): PlanWorld => ({
    lake: { v: 3, space: "lake", notes, folders: [] },
    quickNotes: { v: 3, space: "quickNotes", items: [], tags: [] },
    folders: [],
  });
  const run = (base: LakeNoteEntry, local: LakeNoteEntry, remote: LakeNoteEntry, extraState: Partial<PlanState> = {}) => planSync({
    local: world([local]), base: world([base]), remote: world([remote]), now: NOW,
    state: { restorePending: [], purgeIntents: [], folderPurgeIntents: [], ...extraState },
  });
  const archiveReasons = (plan: ReturnType<typeof planSync>, space: "lake" | "quickNotes", id: string): string[] =>
    plan.writes.flatMap((w) => (w.kind === "archive-local" && w.space === space && w.id === id ? [w.reason] : []));

  it("他端正文更新（download）时本地新加的编辑锁保留，且发布条目带本地锁", () => {
    const base = baseNote();
    const local = baseNote({ isLocked: true, lockedAt: TIMES[2] });
    const remote = baseNote({ contentHash: H("v2"), updatedAt: TIMES[1] });
    const plan = run(base, local, remote);
    const apply = plan.writes.find((w) => w.kind === "apply-remote" && w.space === "lake" && w.id === "n1");
    expect(apply?.kind).toBe("apply-remote");
    if (apply?.kind === "apply-remote") {
      expect(apply.meta.contentHash).toBe(H("v2"));
      expect(apply.meta.isLocked).toBe(true);
      expect(apply.meta.lockedAt).toBe(TIMES[2]);
    }
    const published = plan.publish!.lake.notes.find((n) => n.id === "n1")!;
    expect(published.contentHash).toBe(H("v2"));
    expect(published.isLocked).toBe(true);
    expect(published.lockedAt).toBe(TIMES[2]);
    expect(plan.transfers.filter((t) => t.op === "put" && t.id === "n1")).toEqual([]);
  });

  it("本地正文赢了（upload）时远端新锁仍传播：apply-lock + 发布条目带远端锁", () => {
    const base = baseNote();
    const local = baseNote({ contentHash: H("v2"), updatedAt: TIMES[1] });
    const remote = baseNote({ isLocked: true, lockedAt: TIMES[2] });
    const plan = run(base, local, remote);
    const appLock = plan.writes.find((w) => w.kind === "apply-lock" && w.id === "n1");
    expect(appLock?.kind).toBe("apply-lock");
    if (appLock?.kind === "apply-lock") {
      expect(appLock.locked).toBe(true);
      expect(appLock.lockedAt).toBe(TIMES[2]);
    }
    const published = plan.publish!.lake.notes.find((n) => n.id === "n1")!;
    expect(published.contentHash).toBe(H("v2"));
    expect(published.isLocked).toBe(true);
    expect(published.lockedAt).toBe(TIMES[2]);
    expect(plan.transfers.some((t) => t.op === "put" && t.id === "n1" && t.hash === H("v2"))).toBe(true);
  });

  it("正文冲突（远端胜）+ 本地锁更新：apply-remote 内容取远端、锁取本地", () => {
    const base = baseNote();
    const local = baseNote({ contentHash: H("v2"), updatedAt: TIMES[1], isLocked: true, lockedAt: TIMES[2] });
    const remote = baseNote({ contentHash: H("v3"), updatedAt: TIMES[2], isLocked: false, lockedAt: TIMES[0] });
    const plan = run(base, local, remote);
    const apply = plan.writes.find((w) => w.kind === "apply-remote" && w.space === "lake" && w.id === "n1");
    expect(apply?.kind).toBe("apply-remote");
    if (apply?.kind === "apply-remote") {
      expect(apply.meta.contentHash).toBe(H("v3"));
      expect(apply.meta.isLocked).toBe(true);
      expect(apply.meta.lockedAt).toBe(TIMES[2]);
    }
    expect(archiveReasons(plan, "lake", "n1")).toContain("remote-wins");
    expect(plan.warnings.some((w) => w.code === "conflict_kept_history" && w.id === "n1")).toBe(true);
    const published = plan.publish!.lake.notes.find((n) => n.id === "n1")!;
    expect(published.contentHash).toBe(H("v3"));
    expect(published.lockedAt).toBe(TIMES[2]);
  });

  it("本地移动 + 远端改正文：内容取远端、位置取本地（发布条目与 apply-remote 都不回滚移动）", () => {
    const base = baseNote();
    const local = baseNote({ parentId: "nb2" });
    const remote = baseNote({ contentHash: H("v2"), updatedAt: TIMES[1] });
    const plan = run(base, local, remote);
    const apply = plan.writes.find((w) => w.kind === "apply-remote" && w.space === "lake" && w.id === "n1");
    expect(apply?.kind).toBe("apply-remote");
    if (apply?.kind === "apply-remote") {
      expect(apply.meta.contentHash).toBe(H("v2"));
      expect(apply.meta.parentId).toBe("nb2");
    }
    const published = plan.publish!.lake.notes.find((n) => n.id === "n1")!;
    expect(published.contentHash).toBe(H("v2"));
    expect(published.parentId).toBe("nb2");
    expect(plan.transfers.filter((t) => t.op === "put" && t.space === "lake" && t.id === "n1")).toEqual([]);
  });

  it("远端移入回收站 + 本地未发布编辑：强制 archive-local + apply-position，内容仍按本地上传", () => {
    const base = baseNote();
    const local = baseNote({ contentHash: H("v2"), updatedAt: TIMES[1] });
    const remote = baseNote({ updatedAt: TIMES[2], trashedAt: TIMES[2], parentId: null, deletedFromParentId: "nb1" });
    const plan = run(base, local, remote);
    expect(archiveReasons(plan, "lake", "n1")).toContain("remote-wins");
    const applyPos = plan.writes.find((w) => w.kind === "apply-position" && w.id === "n1");
    expect(applyPos?.kind).toBe("apply-position");
    if (applyPos?.kind === "apply-position") {
      expect(applyPos.position).toEqual({ parentId: null, trashedAt: TIMES[2], deletedFromParentId: "nb1" });
    }
    const published = plan.publish!.lake.notes.find((n) => n.id === "n1")!;
    expect(published.contentHash).toBe(H("v2"));
    expect(published.trashedAt).toBe(TIMES[2]);
    expect(published.parentId).toBeNull();
    expect(published.deletedFromParentId).toBe("nb1");
    expect(plan.transfers.some((t) => t.op === "put" && t.id === "n1" && t.hash === H("v2"))).toBe(true);
  });

  it("远端缺席 + 本地有未发布编辑（remote-purged-trash）：留档、不 PUT、不进发布索引，即使本轮因别篇发布", () => {
    const base = world([baseNote(), baseNote({ id: "n2", contentHash: H("m1") })]);
    const local = world([baseNote({ contentHash: H("v2") }), baseNote({ id: "n2", contentHash: H("m2"), updatedAt: TIMES[1] })]);
    const remote = world([baseNote({ id: "n2", contentHash: H("m1") })]);
    const plan = planSync({ local, base, remote, now: NOW, state: { restorePending: [], purgeIntents: [], folderPurgeIntents: [] } });
    expect(plan.publish).not.toBeNull();
    expect(plan.publish!.lake.notes.map((n) => n.id)).toEqual(["n2"]);
    expect(plan.transfers.some((t) => t.op === "put" && t.id === "n1")).toBe(false);
    expect(archiveReasons(plan, "lake", "n1")).toContain("cloud-absent");
    expect(plan.writes.some((w) => w.kind === "set-lifecycle" && w.id === "n1" && w.lifecycle === "cloud-deleted")).toBe(true);
  });

  it("本地 purge 意图（本地无 + 远端有）：删除传播进 deletes、不进发布、不 PUT 正文", () => {
    const base = world([baseNote(), baseNote({ id: "n2", contentHash: H("m1") })]);
    const local = world([baseNote({ id: "n2", contentHash: H("m1") })]);
    const remote = world([baseNote(), baseNote({ id: "n2", contentHash: H("m1") })]);
    const plan = planSync({
      local, base, remote, now: NOW,
      state: { restorePending: [], purgeIntents: ["n1"], folderPurgeIntents: [] },
    });
    expect(plan.publish).not.toBeNull();
    expect(plan.publish!.lake.notes.map((n) => n.id)).toEqual(["n2"]);
    expect(plan.deletes.some((d) => d.space === "lake" && d.id === "n1")).toBe(true);
    expect(plan.transfers.some((t) => t.op === "put" && t.id === "n1")).toBe(false);
    expect(archiveReasons(plan, "lake", "n1")).toEqual([]);
  });

  it("恢复标记优先于缺位判定：本地主动条目在远端缺席时仍 upload 并进发布索引", () => {
    const base = world([baseNote()]);
    const local = world([baseNote({ contentHash: H("v2"), restoreId: "restore-1" })]);
    const remote = world([]);
    const plan = planSync({
      local, base, remote, now: NOW,
      state: { restorePending: ["n1"], purgeIntents: [], folderPurgeIntents: [] },
    });
    const published = plan.publish?.lake.notes.find((n) => n.id === "n1");
    expect(published?.contentHash).toBe(H("v2"));
    expect(plan.transfers.some((t) => t.op === "put" && t.id === "n1" && t.hash === H("v2"))).toBe(true);
    expect(archiveReasons(plan, "lake", "n1")).toEqual([]);
    expect(plan.deletes).toEqual([]);
  });
});
