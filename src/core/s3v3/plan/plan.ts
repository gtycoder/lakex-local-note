/**
 * v4 Reconciler（E1-2）：纯函数 planSync —— 输入三份世界快照 + 意图，输出 SyncPlan。
 *
 * 约束（RFC §6.2）：
 *  - **零 IO**：不读远端/不写本地/不打日志；只做决策与引用。
 *  - 复用现有纯合并函数（planLakeMerge / planQuickNotesMerge），保证与 v3 语义同源。
 *  - E1-2 范围：合并决策 → reads/writes/transfers/deletes/intents/publish/total。
 *    资产级 transfer（声明差集）与「pending 清理计划」留到 E1-2 后续小步（见 TODO），
 *    但契约已占位；dry-run 对拍（E1-3）先比合并决策与读写集合。
 */
import type { LakeIndex, QuickNotesIndex } from "../protocol/index.js";
import { bodyKey, quickNoteBodyKey, quickNotePurgePrefixes, restoredObjectVersion } from "../protocol/index.js";
import { planLakeMerge, planQuickNotesMerge } from "../../s3v3Merge.js";
import { lockStateOf, mergeNoteLock, mergeNotePosition, positionFields, positionOf } from "./positionMerge.js";
import { compareQuickNoteTagVersion, mergeQuickNoteTags } from "../../quickNoteTags.js";
import type { TrashRetentionProposal } from "../../trashPolicy.js";
import { expiredMirroredIds, selectTrashRetention } from "./trashExpiry.js";
import { folderSpaceForWire } from "../../diary.js";
import type {
  DeleteOp, Intent, PlanWarning, ReadOp, Space, SyncPlan, TransferOp, WriteOp,
} from "./types.js";

export interface PlanWorld {
  lake: LakeIndex;
  quickNotes: QuickNotesIndex;
  folders: LakeIndex["folders"];
}

export interface PlanState {
  /** 显式恢复标记。 */
  restorePending: string[];
  /** 本地彻底删除意图（id 集合）。 */
  purgeIntents: string[];
  /** 目录彻底删除意图（id 集合）。 */
  folderPurgeIntents: string[];
  /** 本地小记软删（用于区分远端新增）。 */
  quickDeletes?: string[];
  /** 本机待删标签 id（离线删过、还没确认远端缺席）：索引里不能出现，远端重发也不复活。 */
  pendingTagDeletes?: string[];
  /** 小记不可恢复删除（purged 墓碑）。 */
  purgedQuickIds?: string[];
  /**
   * 强制按「本地发布」处理的条目（字段级变更：is_locked/locked_at/icon/title 等不 bump updatedAt，
   * 三方合并的内容级判据看不见它们）。由调用方（引擎/适配层）从状态投影算出，plan 只消费。
   */
  fieldChangedIds?: string[];
  /** 资产域变更（261214「清理即发布」）：这些 id 本轮必须重新发布声明，即使正文/元数据没变。
   *  只影响「要不要发布该条目」，正文仍按 bodyChanged 判（没变就不 PUT 正文）。 */
  assetDirtyIds?: string[];
  /** 小记资产域变更（261214）：这些小记本轮必须重发声明（正文/标签没变也发）。 */
  quickAssetDirtyIds?: string[];
  /** 本地正文文件缺失的条目（适配层一次目录列举得出）：强制走上传判定，触发缺正文自愈。 */
  bodyMissingIds?: string[];
  /** P1-4：正文疑似被外部损坏/替换的条目（引擎按 core 判据得出）：本轮**不上传正文、不覆盖本地文件**，
   *  只留档历史 + 发 warning；发布索引继续用远端版本（远端没有该篇则不发布它，绝不用可疑内容覆盖云端）。 */
  suspiciousBodyIds?: string[];
  /** 强制发布本轮索引（墓碑裁剪/首次收到他端墓碑等「只有 quick 索引变化」的场景）。 */
  forcePublish?: boolean;
}

export interface PlanInput {
  local: PlanWorld;
  /** null = 无基线（首拉/全量重拉；调用方应先处理好本地独有 → 回收站语义）。 */
  base: PlanWorld | null;
  remote: PlanWorld;
  state: PlanState;
  /** 首次相遇四选项（SYNC-PROTOCOL §21）：undefined = 既有语义。 */
  encounter?: import("../../firstEncounter.js").FirstEncounterMode;
  /** 首次相遇落回收站用时间戳（trashedAt）。 */
  now?: string;
  observedCloudVersion?: string;
  trashRetentionProposal?: TrashRetentionProposal;
  expireMirroredTrash?: boolean;
  /** 长期未同步/旧底稿的 cloud-wins：旧 baseline 没记录的本地独有项保留 upload（新建未上传）。 */
  staleRebase?: boolean;
}

export interface PlanResult extends SyncPlan {}

type LakePlacement = { id: string; parentId: string | null; trashedAt?: string | null; deletedFromParentId?: string | null };

/** Apply the same tree placement to the published index and the device that consumes it. */
function keepChildrenOfDeletedParentsInTrash(entries: LakePlacement[], removed: Set<string>, now: string): void {
  const children = new Map<string, LakePlacement[]>();
  const roots = new Map<string, string>([...removed].map((id) => [id, now]));
  for (const entry of entries) {
    if (entry.trashedAt) {
      roots.set(entry.id, entry.trashedAt);
    } else if (entry.parentId) {
      const siblings = children.get(entry.parentId);
      if (siblings) siblings.push(entry);
      else children.set(entry.parentId, [entry]);
    }
  }
  for (const [id, trashedAt] of roots) {
    for (const child of children.get(id) ?? []) {
      if (roots.has(child.id)) continue;
      child.deletedFromParentId = child.parentId;
      child.parentId = null;
      child.trashedAt = trashedAt;
      roots.set(child.id, trashedAt);
    }
  }
}

/** 位置字段投影进索引条目/写操作（null 显式写，便于两端比较；wire 字段沿用既有 parentId/trashedAt/deletedFromParentId）。
 * 261112 发版复核 F-01：**必须显式写 null**（不能只在真值时展开）——位置赢家=本地（例如本地已从回收站恢复）
 * 而远端条目仍带 trashedAt/deletedFromParentId 时，缺字段会让 apply-remote/发布条目保留远端回收站位置，
 * 落库后把本地恢复又回滚（位置与内容两套判据打架）。 */
function withPosition<T extends { parentId?: string | null; trashedAt?: string | null; deletedFromParentId?: string | null }>(
  entry: T,
  pos: { parentId: string | null; trashedAt: string | null; deletedFromParentId: string | null },
): T {
  return {
    ...entry,
    parentId: pos.parentId,
    trashedAt: pos.trashedAt,
    deletedFromParentId: pos.deletedFromParentId,
  };
}

type ContentEntry = { id: string; contentHash: string; assetsHash?: string; trashedAt?: string | null; restoreId?: string; objectVersion?: string };

function addRead(reads: ReadOp[], space: Space, remote: ContentEntry | undefined, needAssets: boolean, needBody: boolean): void {
  if (!remote) return;
  const { id, contentHash, assetsHash, objectVersion } = remote;
  const version = objectVersion ? { objectVersion } : {};
  if (needBody) reads.push({ kind: "body", space, id, hash: contentHash, ...version });
  if (needAssets && assetsHash) reads.push({ kind: "declaration", space, id, declHash: assetsHash, ...version });
}

/** A restored entry that disappeared from the cloud must never reuse its former object keys. */
function contentIdentity(local: ContentEntry | undefined, remote: ContentEntry | undefined, restoring: boolean, observedCloudVersion?: string) {
  const explicit = restoring && !local?.trashedAt ? local?.restoreId : undefined;
  const restoreId = explicit ?? remote?.restoreId;
  // A client may crash after publishing a restore. A later restore against a newer pointer
  // needs a fresh namespace even if its persisted operation ID has not yet been settled.
  const objectVersion = remote ? remote.objectVersion : explicit
    ? restoredObjectVersion(local!.id, explicit, observedCloudVersion) : undefined;
  return { restoreId, objectVersion };
}

/** 纯函数：本轮所有决定（不含 IO）。 */
/**
 * 261124 A6（审计①P1-1）：**元数据 LWW 与锁/位置正交**（SYNC-PROTOCOL §9.2「元数据内容一致时按
 * updatedAt 后写胜」+ §9.8 三者互不阻塞）。只对 kind "none"（内容一致）生效：title/sortOrder/icon
 * 取 updatedAt 更晚的一侧；icon 仅在胜者显式给出时覆盖（undefined = 未投影，不清除）。
 * 旧实现 picked/meta 整取 p.remote ⇒「本地改名 × 他端加锁」时改名在发布与落库双双回滚。
 */
function withMetaLww<T extends { title: string; sortOrder: number; icon?: string | null }>(
  entry: T,
  local: { title: string; sortOrder: number; icon?: string | null; updatedAt: string } | null | undefined,
  remote: { updatedAt: string } | null | undefined,
  kind: string,
): T {
  if (kind !== "none" || !local || !remote) return entry;
  if (!(local.updatedAt > remote.updatedAt)) return entry;
  return { ...entry, title: local.title, sortOrder: local.sortOrder, ...(local.icon !== undefined ? { icon: local.icon } : {}) };
}

export function planSync(input: PlanInput): SyncPlan {
  const reads: ReadOp[] = [];
  const writes: WriteOp[] = [];
  const transfers: TransferOp[] = [];
  const deletes: DeleteOp[] = [];
  const warnings: PlanWarning[] = [];
  const { remote, base } = input;
  const trashRetention = selectTrashRetention(remote.lake.trashRetention, input.trashRetentionProposal);
  const retentionChanged = trashRetention !== remote.lake.trashRetention;
  const expired = input.expireMirroredTrash && !input.encounter && !retentionChanged
    ? expiredMirroredIds(base?.lake, input.local.lake, remote.lake, Date.parse(input.now ?? "")) : new Set<string>();
  const local = expired.size ? {
    ...input.local,
    lake: {
      ...input.local.lake,
      notes: input.local.lake.notes.filter((item) => !expired.has(item.id)),
      folders: input.local.lake.folders.filter((item) => !expired.has(item.id)),
    },
  } : input.local;
  const restore = new Set(input.state.restorePending);
  const purgeIntents = new Set([...input.state.purgeIntents, ...expired]);
  const folderPurgeIntents = new Set([...input.state.folderPurgeIntents, ...expired]);
  const fieldChanged = new Set([...(input.state.fieldChangedIds ?? []), ...(input.state.assetDirtyIds ?? [])]);
  const quickAssetDirty = new Set(input.state.quickAssetDirtyIds ?? []);
  const cloudWinsEncounter = input.encounter === "cloud-wins";
  // cloud-wins（以云端为准）下，本地的删除簿记也属于本地值：不能本轮发布墓碑，也不能下轮变 local-purge。
  const effectiveQuickDeletes = cloudWinsEncounter ? [] : input.state.quickDeletes ?? [];
  const effectivePurgedQuickIds = cloudWinsEncounter ? [] : input.state.purgedQuickIds ?? [];

  const lakePlan = planLakeMerge(base?.lake ?? null, local.lake, remote.lake, {
    restorePending: restore,
    purgeIntents,
    folderPurgeIntents,
    encounter: input.encounter,
    staleRebase: input.staleRebase === true,
    trashNow: input.now,
  });
  // P1-6：父环防护产出的结构化告警必须透出（否则只剩静默改写父关系）。
  warnings.push(...(lakePlan.warnings ?? []));
  const quickPlan = planQuickNotesMerge(
    base?.quickNotes ?? null,
    local.quickNotes,
    remote.quickNotes,
    restore,
    purgeIntents,
    new Set(effectiveQuickDeletes),
    new Set(effectivePurgedQuickIds),
    input.encounter,
    input.now,
    input.staleRebase === true,
  );

  // 远端索引变化标记（用于 publish=null 零变更短路）。
  let indexChanged = input.state.forcePublish === true || retentionChanged;
  // 小记墓碑列表也是索引的一部分：与基线不同就必须发布（否则墓碑裁不掉/传不出去）。
  const purgedIds = [...effectivePurgedQuickIds].sort();
  const basePurged = [...(base?.quickNotes.purged ?? [])].sort();
  if (purgedIds.join("\u0000") !== basePurged.join("\u0000")) indexChanged = true;
  // 本地要发布的条目（uploadLocal）：metadata-only 轮次没有 body PUT，必须单独记录。
  const publishes: SyncPlan["publishes"] = { lake: [], quickNotes: [] };
  // Review-A P1-4：publishes.lake 用 Set 去重（旧实现 includes 是 O(n)，20k 文档 + 旧索引场景会放大到秒级）。
  const publishedLakeIds = new Set<string>();
  // 小记也用 Set 去重（push 会在 upload+tag 双通道下同 id 入列两次；includes 去重是 O(n²)）。
  const publishedQuickIds = new Set<string>();
  /** P1-4：引擎按 core 判据算出的「疑似外部损坏」条目——本轮不碰它们的正文与索引。 */
  const suspiciousBodyIds = new Set(input.state.suspiciousBodyIds ?? []);

  const baseNotesById = new Map((base?.lake.notes ?? []).map((n) => [n.id, n] as const));
  const baseFoldersById = new Map((base?.lake.folders ?? []).map((f) => [f.id, f] as const));
  for (const p of lakePlan.notes) {
    const l = p.local;
    const r = p.remote;
    // 「以云端为准」：本地内容/位置/锁/标签/元数据一律不上行，云端值就地落回 state（恢复/ stale 新建例外）。
    const staleNewNote = input.staleRebase === true && p.kind === "upload" && !!l && !r && !baseNotesById.has(p.id);
    const cloudWinsSuppressed = input.encounter === "cloud-wins" && !restore.has(p.id) && !staleNewNote;
    // cloud-wins 下本地 LWW 赢家不发布，还要把远端值落回 state（否则基线一换，下轮又会把本地值传上去）。
    if (cloudWinsSuppressed && r) p.applyRemote = true;
    // 发布排除项（remote-purged-trash = 「云端已删除·仅本地」，本就不在云端）：其位置/锁/标签
    // 变化**绝不许置 indexChanged**（418 行发布过滤本就排除它）⇒ 否则零变更也发布 = 索引
    // 代际空涨（261123 pullAllSafety 实测 published=true 空发布；同 idlePublish 回归守护面）。
    const publishExcluded = p.kind === "remote-purged-trash";
    // task-44：位置字段（parentId / trashedAt / deletedFromParentId）**独立三方合并**（判据见 plan/positionMerge）。
    // 内容与位置是两个正交维度：位置本地赢 ⇒ 必须发布本地位置（纯移动轮也要 indexChanged）；
    // 位置远端赢 ⇒ 本地应用远端位置（apply-position）。两边都动 ⇒ updatedAt LWW 兜底。
    const posMerge = mergeNotePosition({
      base: positionOf(baseNotesById.get(p.id)),
      local: positionOf(l),
      remote: positionOf(r),
      localUpdatedAt: l?.updatedAt ?? "",
      remoteUpdatedAt: r?.updatedAt ?? "",
    });
    if (!publishExcluded && !cloudWinsSuppressed && posMerge.winner === "local") indexChanged = true;
    // task-47：**编辑锁字段独立合并**（与 tagIds 同一层，脱离内容判定；判据 = 云端基线 + lockedAt LWW）。
    // 锁不是分布式租约/合并屏障；它不 bump updatedAt，所以只按内容判定永远发不出去。
    //  - 锁赢家=本地 ⇒ 必须发布（indexChanged + publishedLakeIds），与他端是否正在编辑正文无关；
    //  - 锁赢家=远端 ⇒ 应用远端锁（本轮无 apply-remote 时用 apply-lock 写回本地世界）；
    //  - 无变化（同版本）⇒ 不动，避免两端互刷。
    const lockMerge = mergeNoteLock({
      base: lockStateOf(baseNotesById.get(p.id)),
      local: lockStateOf(l),
      remote: lockStateOf(r),
    });
    const lockLocalWins = lockMerge.winner === "local";
    const lockRemoteWins = lockMerge.winner === "remote";
    if (lockLocalWins && !publishExcluded && !cloudWinsSuppressed) {
      indexChanged = true;
      publishedLakeIds.add(p.id);
    }
    if (lockRemoteWins && lockMerge.state && !(p.applyRemote && r)) {
      writes.push({ kind: "apply-lock", space: "lake", id: p.id, locked: lockMerge.state.locked, lockedAt: lockMerge.state.lockedAt });
    }
    // P1-4 正文突变保护：可疑篇**不上传、不发布本地内容**，先留档历史 + warning。
    // 注意：仍允许「远端更新」路径把云端版本写回（那是修复本地损坏，不是上传）；
    // 发布索引里可疑篇只用远端版本（远端没有 ⇒ 整条不发布 = 不拿可疑内容覆盖云端）。
    const suspiciousBody = !!l && suspiciousBodyIds.has(p.id);
    if (suspiciousBody) {
      writes.push({ kind: "archive-local", space: "lake", id: p.id, reason: "suspicious" });
      warnings.push({
        code: "body_suspicious_external_change",
        space: "lake",
        id: p.id,
        title: l!.title,
        detail: "本地正文与基线不一致但行未改动，疑似外部损坏/替换：已跳过上传并留档历史，请从历史或云端恢复",
      });
    }
    const needBody = p.applyRemote && !!r && (!l || l.contentHash !== r.contentHash || p.kind === "download" || p.kind === "remote-wins-history");
    // 声明只在「要应用远端条目」或「要上传本地条目」时才读：零变更/纯无关条目**不产生声明 GET**。
    const willApply = !!(p.applyRemote && r);
    // F-01b（task-77）：**远端已 purge 的本地副本**（remote-purged-trash）/本地 purge 的条目只剩回收站副本，
    // 即使字段级 diff（回收站 parent 归一等）把它算进 fieldChanged，也绝不能上传正文——否则已验证缺席的
    // 正文对象被重新 PUT 回云端（孤儿复活，违反「彻底删除 = 零痕迹」）。
    const purgedCopy = p.kind === "remote-purged-trash" || p.kind === "local-purge";
    const forcedUpload = fieldChanged.has(p.id) && !purgedCopy && !cloudWinsSuppressed;
    const willUpload = !!(l && (p.uploadLocal || forcedUpload));
    addRead(reads, "lake", r, willApply || willUpload, needBody);
    // P1-4：可疑篇不上传（远端更新仍走下面的 apply-remote 修复本地）。
    if (!suspiciousBody && (p.uploadLocal || forcedUpload) && l) {
      const bodyChanged = !r || r.contentHash !== l.contentHash;
      // 261112 task-44：**内容赢家是远端时不得上传本地旧字节**。字段级变更（移动/回收站/改名等）会进
      // fieldChanged 分支，但这一轮内容判定可能是 download —— applyPlan 先下载后上传，本地正文此时已是
      // 远端字节 ⇒ 上传必然 hash_mismatch，进而 failedUploads 把索引条目回退成远端（位置本地赢被抹掉、
      // 纯移动轮 published=false）。元数据仍由下面的 indexChanged/publish 发布。
      const contentWinsRemote = p.kind === "download" || p.kind === "remote-wins-history";
      if (bodyChanged && !contentWinsRemote) {
        transfers.push({ op: "put", space: "lake", id: p.id, key: bodyKey("lake", p.id, l.contentHash, contentIdentity(l, r, restore.has(p.id), input.observedCloudVersion).objectVersion), hash: l.contentHash, size: 0, kind: "body" });
      }
      // 只有「本地要发布」才改索引：纯拉取轮（applyRemote）不重发索引（与 v3 一致）。
      indexChanged = true;
      publishedLakeIds.add(p.id);
    }
    // task-73（P1，S72-F1）：**被远端删除**（远端 trashed = 删除传播为位置变化）+ 本地有未同步编辑
    // ⇒ 必须先留历史快照（AGENTS §3#3「删除压编辑：被删侧本地编辑强制留历史快照」）。
    // 缺口成因：archive-local 原先只在「远端**缺席**」分支由 merge 给出；v3 移入回收站是位置变化、条目仍在索引，
    // 内容判定可走 upload ⇒ 本地编辑被上传成 trashed 条目后再也找不回（真实桶 S72 实测 history=0）。
    // 判据 = 位置赢家=远端且远端 trashed（本轮把本地带进回收站）、本地尚未 trashed、本地内容相对基线有变化、
    // 且内容赢家=本地（download / remote-wins-history 已由 merge 的 archiveLocal 覆盖，不重复留档）。
    // 说明：本地**本来就在**回收站（l.trashedAt 非空）不在此列——那不是本轮被删，且其内容已被算作既有版本；
    // 如将来要求「删除侧也留档」属新语义，另立项（本批只补「被删侧本地编辑」）。
    {
      const baseEntry = baseNotesById.get(p.id);
      const localContentChanged = !!l && !!baseEntry && l.contentHash !== baseEntry.contentHash;
      const remoteTrashWinsPosition = posMerge.winner === "remote" && !!r?.trashedAt;
      const contentWinsLocal = !(p.kind === "download" || p.kind === "remote-wins-history");
      if (!suspiciousBody && !p.archiveLocal && remoteTrashWinsPosition && !l?.trashedAt && localContentChanged && contentWinsLocal) {
        writes.push({ kind: "archive-local", space: "lake", id: p.id, reason: "remote-wins" });
      }
    }
    // 可疑篇的归档已按 suspicious 理由生成，避免同内容两份历史快照。
    if (p.archiveLocal && !suspiciousBody) writes.push({ kind: "archive-local", space: "lake", id: p.id, reason: p.kind === "remote-purged-trash" ? "cloud-absent" : "remote-wins" });
    if (p.applyRemote && r) {
      // task-44：应用远端内容时**位置取位置合并赢家**（本地赢 ⇒ 保留本地 parentId/trashedAt/deletedFromParentId，
      // 于是「B 编辑正文」不会回滚「A 的移动/移入回收站」）。
      const baseMeta = !cloudWinsSuppressed && posMerge.winner === "local" && l ? withPosition({ ...r }, positionFields(posMerge.position!)) : { ...r };
      // task-47：内容应用时**锁取锁合并赢家**——本地锁变化（他端正文更新）时不得用远端旧锁覆盖本地新锁。
      let meta = !cloudWinsSuppressed && lockLocalWins && lockMerge.state
        ? { ...baseMeta, isLocked: lockMerge.state.locked, lockedAt: lockMerge.state.lockedAt }
        : baseMeta;
      // 261124 A6：内容一致时元数据 LWW（本地改名 × 他端加锁 ⇒ 落库不得回滚本地新标题）。
      // 可疑篇不动（P1-4：只信远端版本）。
      if (!suspiciousBodyIds.has(p.id) && !cloudWinsSuppressed) meta = withMetaLww(meta, l, r, p.kind);
      // 首次相遇「以本地为准」：远端独有 → 本地回收站（在位置/锁合成之后改写，回收站语义最终生效）。
      // 261124：原父取值顺序 = wire 已带的 deletedFromParentId → parent —— 位置合并可能已把 parentId 改写成
      // null（远端 trash 形态 wire parent=null），再拿它当原父会把真原父覆盖成 null ⇒ 回收站恢复永远回不了原位。
      if (p.trashOverride) meta = { ...meta, parentId: null, trashedAt: p.trashOverride.trashedAt, deletedFromParentId: meta.deletedFromParentId ?? meta.parentId ?? null };
      writes.push({ kind: "apply-remote", space: "lake", id: p.id, meta, bodyHash: r.contentHash });
      if (p.trashOverride) indexChanged = true;
      if (p.kind === "remote-wins-history") warnings.push({ code: "conflict_kept_history", space: "lake", id: p.id, title: r.title });
    }
    // 位置远端赢（且本轮没有 apply-remote 覆盖元数据）：把远端位置写回本地（纯位置变化，不动正文）。
    if (posMerge.winner === "remote" && posMerge.position && !(p.applyRemote && r)) {
      writes.push({ kind: "apply-position", space: "lake", id: p.id, position: positionFields(posMerge.position) });
    }
    if (p.kind === "remote-purged-trash") {
      writes.push({ kind: "set-lifecycle", space: "lake", id: p.id, lifecycle: "cloud-deleted" });
    }
    if (p.kind === "local-purge" && expired.has(p.id)) {
      writes.push({ kind: "set-lifecycle", space: "lake", id: p.id, lifecycle: "cloud-deleted" });
      indexChanged = true;
    } else if (p.kind === "local-purge") {
      deletes.push({ space: "lake", id: p.id, reason: "user-purge", prefixes: [`objects/${p.id}-`, `assets/${p.id}/`, `meta/assets/${p.id}/`] });
      indexChanged = true;
    }
    // ---- 文档标签关系（261105 P1）：集合 + 关系版本 LWW（复用小记 tagIds 的既有判据）----
    // 正文 hash 不变也要传播；旧索引无 tagIds 字段 = 未知 ⇒ **绝不清空本地关系**，但本地有关系须发布一次。
    // 字段存在判据 = tagIds 或 tagsUpdatedAt（P0：发布侧现在会显式带 `tagIds: []`，
    // 所以「远端空集合」必须能与「旧索引没有字段」区分开，否则删光标签永远发不出去）。
    const remoteHasTagField = !!r && (r.tagIds !== undefined || r.tagsUpdatedAt !== undefined);
    if (!suspiciousBody && !cloudWinsSuppressed && r && remoteHasTagField) {
      const lt = l?.tagsUpdatedAt ?? "";
      const rt = r.tagsUpdatedAt ?? "";
      const localSet = [...(l?.tagIds ?? [])].sort().join("\u0000");
      const remoteSet = [...(r.tagIds ?? [])].sort().join("\u0000");
      if (localSet !== remoteSet || lt !== rt) {
        if (rt > lt) {
          // 远端关系更新 ⇒ 应用远端（保留本机顺序由落库侧实现）；正文 hash 可能没变，不重复 PUT 正文。
          // task-44：位置仍取位置合并赢家（否则「远端改标签」会把本地刚做的移动/删除回滚）。
          const tagMeta = posMerge.winner === "local" && l ? withPosition({ ...r }, positionFields(posMerge.position!)) : { ...r };
          writes.push({ kind: "apply-remote", space: "lake", id: p.id, meta: tagMeta, bodyHash: r.contentHash });
        } else if (lt > rt || (lt === rt && localSet !== remoteSet)) {
          if (!publishExcluded) { indexChanged = true; publishedLakeIds.add(p.id); }
        }
      }
    } else if (!suspiciousBody && !publishExcluded && !cloudWinsSuppressed && l && (l.tagIds?.length ?? 0) > 0) {
      // 远端（旧索引）没有标签字段：本地有关系 ⇒ 发布一次把字段带出去（绝不反向清空）。
      indexChanged = true;
      publishedLakeIds.add(p.id);
    }
    // E1-2 暂不生成资产 transfer（需要本地资产实扫/远端声明差集；由 E1-2b 接 E2 transfer 层）。
  }

  publishes.lake = [...publishedLakeIds];

  // 目录：只有本地要发布（uploadLocal）才改索引；纯下载/应用远端不重发。
  // P1-b（261112 真实 S3 验收）：**本地 purge 也必须标记 indexChanged**——purge 后本地已无该目录，
  // 若本轮没有别的变更就会走「零变更短路」不发布，云端索引 folders[] 永久保留已删目录（对端会重新导入）。
  // 「以云端为准」（首次相遇）：目录映射（applyFolderEncounterAction，261124 P0-B1）对 cloud-wins 保持
  // 既有近似 —— 本地目录的 uploadLocal/本地删一律**不发布不上行**（云端为准；本地保留不丢数据，§21 已知近似）。
  // additive/local-wins 的目录改写已在 s3v3Merge 落地（只增不删/冲突本机胜），此处只管 cloud-wins 的发布抑制。
  const folderCloudWins = input.encounter === "cloud-wins";
  for (const f of lakePlan.folders) {
    const staleNewFolder = !!input.staleRebase && f.kind === "upload" && !!f.local && !f.remote && !baseFoldersById.has(f.id);
    const cloudWinsThisFolder = folderCloudWins && !staleNewFolder;
    if (restore.has(f.id) && f.uploadLocal) indexChanged = true;
    if (expired.has(f.id)) writes.push({ kind: "remove-folder", id: f.id });
    if (!cloudWinsThisFolder && (f.uploadLocal || f.kind === "local-delete" || f.kind === "local-purge")) indexChanged = true;
    // 261113（P2 #4 真实桶实测）：目录的**位置三件套同样独立三方合并**（与文档同口径）。
    // 他端改名会把 updatedAt 抬高，若只按 updatedAt 判，本地「移入/移出回收站」这一动作永远不会
    // 发布（删除不传播，对端一直可用）；恢复方向同理。位置本地赢 ⇒ 必须发布；远端赢 ⇒ 应用远端位置。
    const fPos = mergeNotePosition({
      base: positionOf(baseFoldersById.get(f.id)),
      local: positionOf(f.local),
      remote: positionOf(f.remote),
      localUpdatedAt: f.local?.updatedAt ?? "",
      remoteUpdatedAt: f.remote?.updatedAt ?? "",
    });
    const folderPosLocalWins = fPos.winner === "local";
    if (folderPosLocalWins && !cloudWinsThisFolder) indexChanged = true;
    // 目录元数据也要真正落到本地状态（否则对端永远显示活跃：回收站/父级变更传不过去）。
    // 本地位置赢时把本地位置塞进 meta，避免远端后台元数据把本地「已进回收站」又拉回活跃。
    if (f.applyRemote && f.remote) {
      const meta = folderPosLocalWins && fPos.position ? withPosition({ ...f.remote }, positionFields(fPos.position)) : { ...f.remote };
      writes.push({ kind: "apply-remote-folder", space: "lake", id: f.id, meta });
    } else if (f.kind === "remote-purged-trash") {
      writes.push({ kind: "remove-folder", id: f.id });
    } else if (f.local && fPos.winner === "remote" && fPos.position) {
      writes.push({ kind: "apply-remote-folder", space: "lake", id: f.id,
        meta: withPosition({ ...f.local }, positionFields(fPos.position)) });
    }
  }

  const baseQuick = new Map((base?.quickNotes.items ?? []).map((q) => [q.id, q]));
  const quickTrash = new Map<string, string | undefined>();
  const remoteQuickPurges = new Set(remote.quickNotes.purged ?? []);
  for (const p of quickPlan.items) {
    const l = p.local;
    const r = p.remote;
    const staleNewQuick = input.staleRebase === true && p.kind === "upload" && !!l && !r && !baseQuick.has(p.id);
    const cloudWinsSuppressed = input.encounter === "cloud-wins" && !restore.has(p.id) && !staleNewQuick;
    if (cloudWinsSuppressed && r) p.applyRemote = true;
    let trashedAt = l?.trashedAt ?? r?.trashedAt;
    if (l && r && l.trashedAt !== r.trashedAt) {
      const before = baseQuick.get(p.id);
      if (restore.has(p.id)) trashedAt = undefined;
      else if (input.encounter === "cloud-wins" || (before && l.trashedAt === before.trashedAt)) trashedAt = r.trashedAt;
      else if (before && r.trashedAt === before.trashedAt) trashedAt = l.trashedAt;
      else trashedAt = [l.trashedAt ?? "", r.trashedAt ?? ""].sort()[1] || undefined;
      if (p.kind !== "local-purge" && p.kind !== "local-delete") {
        if (trashedAt !== r.trashedAt) { indexChanged = true; publishedQuickIds.add(p.id); }
        if (trashedAt !== l.trashedAt && l.contentHash === r.contentHash) p.applyRemote = true;
      }
    }
    if (p.trashOverride) {
      trashedAt = r?.trashedAt ?? p.trashOverride.trashedAt;
      indexChanged = true;
    }
    quickTrash.set(p.id, trashedAt);
    const remoteMeta = r ? { ...r, trashedAt: trashedAt ?? null } : undefined;
    const needBody = p.applyRemote && !!r && (!l || l.contentHash !== r.contentHash);
    const willApply = !!(p.applyRemote && r);
    const willUpload = !!(l && (p.uploadLocal || (fieldChanged.has(p.id) && !cloudWinsSuppressed)));
    addRead(reads, "quickNotes", r, willApply || willUpload, needBody);
    if ((p.uploadLocal || (fieldChanged.has(p.id) && !cloudWinsSuppressed)) && l) {
      const bodyChanged = !r || r.contentHash !== l.contentHash;
      if (bodyChanged) {
        transfers.push({ op: "put", space: "quickNotes", id: p.id, key: bodyKey("quickNotes", p.id, l.contentHash, contentIdentity(l, r, restore.has(p.id), input.observedCloudVersion).objectVersion), hash: l.contentHash, size: 0, kind: "body" });
      }
      indexChanged = true;
      publishedQuickIds.add(p.id);
    }
    // 261214：清理了小记孤儿资产 ⇒ 即使正文/标签没变也要重发该条声明（否则云端声明继续引用已删文件）。
    if (l && !cloudWinsSuppressed && quickAssetDirty.has(p.id)) {
      indexChanged = true;
      publishedQuickIds.add(p.id);
    }
    if (p.archiveLocal) writes.push({ kind: "archive-local", space: "quickNotes", id: p.id, reason: "remote-wins" });
    // 小记标签关系是独立于正文 hash 的字段级 LWW（tagsUpdatedAt）：正文没变也必须传播。
    if (l && r && !cloudWinsSuppressed) {
      const lt = l.tagsUpdatedAt ?? "";
      const rt = r.tagsUpdatedAt ?? "";
      // 关系按**集合**比较：顺序是设备本地视图，不参与同步。
      const ltags = [...(l.tagIds ?? [])].sort().join("\u0000");
      const rtags = [...(r.tagIds ?? [])].sort().join("\u0000");
      if (ltags !== rtags || lt !== rt) {
        if (rt > lt && (p.applyRemote || l.contentHash === r.contentHash)) writes.push({ kind: "apply-remote", space: "quickNotes", id: p.id, meta: remoteMeta!, bodyHash: r.contentHash });
        else if (lt > rt || (lt === rt && ltags !== rtags)) { indexChanged = true; publishedQuickIds.add(p.id); }
      }
    }
    if (p.applyRemote && r) {
      writes.push({ kind: "apply-remote", space: "quickNotes", id: p.id, meta: remoteMeta!, bodyHash: r.contentHash });
      if (p.kind === "remote-wins-history") warnings.push({ code: "conflict_kept_history", space: "quickNotes", id: p.id });
    }
    if (p.kind === "local-delete" && r && !l) {
      // 本地软删（缺席 = 删除语义）：发布不含该条目的新索引，对端跟随进回收站。
      indexChanged = true;
    }
    if (p.kind === "local-delete" && l) {
      if (purgedIds.includes(p.id)) {
        // 他端 purged 墓碑（不可恢复删除）：本端不留副本。
        writes.push({ kind: "quick-purge", space: "quickNotes", id: p.id });
      } else {
        // 普通软删（缺席）：本地跟随进回收站（保留正文/图片，不物理删）。
        writes.push({ kind: "quick-soft-delete", space: "quickNotes", id: p.id });
      }
    }
    if (p.kind === "local-purge" && remoteQuickPurges.has(p.id) && l) {
      writes.push({ kind: "quick-purge", space: "quickNotes", id: p.id });
    } else if (p.kind === "local-purge" && !remoteQuickPurges.has(p.id)) {
      // 261113（P1）：小记正文对象按 **contentHash 内容寻址**，多条小记可能共用同一个对象
      // （同文本/冲突留档复制必然同 hash，协议 §3 的「跨小记去重」是特性）⇒ 删除前必须查引用：
      // 还有别的条目引用同一 hash 时**不删对象**（云端正文字节仍被需要），交给 deepCleanup 在
      // 真正无人引用后再回收。旧实现无条件按 hash 删 ⇒ 删一条毁另一条的云端正文（小记无历史快照）。
      const hash = r?.contentHash ?? l?.contentHash;
      const stillReferenced = [...local.quickNotes.items, ...remote.quickNotes.items]
        .some((q) => q.id !== p.id && q.contentHash === hash);
      const bodyKeys = hash && !stillReferenced ? [quickNoteBodyKey(hash)] : [];
      // 261113（P2）：前缀用 s3v3Keys.quickNotePurgePrefixes 单一来源（旧实现手写只剩 assets/，
      // 漏了 meta/assets/{id}/ ⇒ 云端孤儿声明堆到 GC；两边口径曾经分叉）。
      deletes.push({ space: "quickNotes", id: p.id, reason: "user-purge", prefixes: quickNotePurgePrefixes(p.id), ...(bodyKeys.length > 0 ? { keys: bodyKeys } : {}) });
      indexChanged = true;
    }
  }
  publishes.quickNotes = [...publishedQuickIds];

  // 标签目录：**删除 = 缺席**（261105 定稿）——云端 tags[] 只出现 active 标签，墓碑永不进索引。
  // 三方判定：
  //  ① 基线有 / 远端缺席 ⇒ 他端已删除（**删除压编辑**：本地改名也不上诉）⇒ 删本地；
  //  ② 本机待删（离线删过、还没发布成功）⇒ 一律按已删处理，远端重发也不复活；
  //  ③ 其余按 ID + 确定性 LWW 合并（顺序不参与，纯本机视图）。
  const localTags = local.quickNotes.tags ?? [];
  const remoteTags = remote.quickNotes.tags ?? [];
  const baseTags = base?.quickNotes.tags ?? [];
  const remoteTagIds = new Set(remoteTags.map((tag) => tag.id));
  const baseTagIds = new Set(baseTags.map((tag) => tag.id));
  const pendingTagDeletes = new Set(cloudWinsEncounter ? [] : input.state.pendingTagDeletes ?? []);
  /** 他端删了、本地还留着 ⇒ 本轮删本地（删除压编辑）。 */
  const quickTagRemoved = cloudWinsEncounter
    // 云端的目录里没有的本地标签 = 本轮不采用本地目录；让 engine 从状态里清掉，否则下轮又把本地标签传上去。
    ? localTags.filter((tag) => !remoteTagIds.has(tag.id)).map((tag) => tag.id)
    : localTags.filter((tag) => baseTagIds.has(tag.id) && !remoteTagIds.has(tag.id)).map((tag) => tag.id);
  const removedTagIds = new Set(quickTagRemoved);
  /** 远端已缺席 ⇒ 本机待删记录可以结算（否则会一直抑制同名标签）。 */
  const quickTagSettled = [...pendingTagDeletes].filter((id) => !remoteTagIds.has(id));
  const quickTags = cloudWinsEncounter
    ? remoteTags
    : mergeQuickNoteTags(
      localTags.filter((tag) => !removedTagIds.has(tag.id)),
      remoteTags,
      { exclude: new Set([...pendingTagDeletes, ...removedTagIds]) },
    );
  const remoteTagById = new Map(remoteTags.map((tag) => [tag.id, tag] as const));
  // 261214：发布的关系只能引用本轮发布的目录（否则索引出现 tagIds ∉ tags[] 的悬空 id，并回灌给别的端）。
  const publishedTagIds = new Set(quickTags.map((tag) => tag.id));
  /** 本端目录有更新（远端没有 / 本端更新）⇒ 本轮必须发布；纯远端更新不需要本端再发一次。 */
  const localTagChanged = !cloudWinsEncounter && localTags.some((tag) => {
    if (pendingTagDeletes.has(tag.id) || removedTagIds.has(tag.id)) return false;
    const other = remoteTagById.get(tag.id);
    return !other || compareQuickNoteTagVersion(tag, other) > 0;
  });
  // 待删 / 删本地都要求「索引里没有它」：只要远端或基线还带着，就必须发布一次把缺席写出去。
  const tagRemovalNeedsPublish = [...pendingTagDeletes, ...removedTagIds]
    .some((id) => remoteTagIds.has(id) || baseTagIds.has(id));
  if (!cloudWinsEncounter && (localTagChanged || tagRemovalNeedsPublish)) indexChanged = true;

  // 发布索引：只在本轮会改变索引时构建（零变更轮 publish=null，只读 pointer）。
  let publish: SyncPlan["publish"] = null;
  if (indexChanged) {
    const lakeNotes = lakePlan.notes
      .filter((p) => p.kind !== "local-purge" && p.kind !== "remote-purged-trash")
      // P1-4：可疑篇只允许用**远端版本**进索引（远端没有就整条不进，绝不用可疑本地内容覆盖云端）。
      .map((p) => {
        const cloudWinsSuppressed = input.encounter === "cloud-wins" && !restore.has(p.id)
          && !(input.staleRebase === true && p.kind === "upload" && !!p.local && !p.remote && !baseNotesById.has(p.id));
        let picked = suspiciousBodyIds.has(p.id) ? p.remote : (p.applyRemote && p.remote ? p.remote : p.local ?? p.remote);
        if (!picked) return picked;
        // task-44：**发布条目按位置赢家组装**——内容取内容判定赢家，位置三件套取位置合并赢家。
        // 这是「纯移动轮/回收站轮也能把位置发出去」的关键（旧实现只取 p.remote/p.local 的原始位置）。
        {
          const posMerge = mergeNotePosition({
            base: positionOf(baseNotesById.get(p.id)),
            local: positionOf(p.local),
            remote: positionOf(p.remote),
            localUpdatedAt: p.local?.updatedAt ?? "",
            remoteUpdatedAt: p.remote?.updatedAt ?? "",
          });
          if (!cloudWinsSuppressed && posMerge.position && (posMerge.winner === "local" || posMerge.winner === "remote")) {
            picked = withPosition({ ...picked }, positionFields(posMerge.position)) as typeof picked;
          }
        }
        // task-47：**编辑锁字段按锁合并赢家单独合成**（与 tagIds 同一层，脱离内容判定）。
        // 缺口回归：他端正文更新（download）时若不在发布条目里写本地锁，锁永远发不出去。
        {
          const lockMerge = mergeNoteLock({
            base: lockStateOf(baseNotesById.get(p.id)),
            local: lockStateOf(p.local),
            remote: lockStateOf(p.remote),
          });
          if (!cloudWinsSuppressed && lockMerge.state && (lockMerge.winner === "local" || lockMerge.winner === "remote")) {
            picked = { ...picked, isLocked: lockMerge.state.locked, lockedAt: lockMerge.state.lockedAt } as typeof picked;
          }
        }
        // 261124 A6：**发布条目元数据同样按 LWW 合成**（与位置/锁/标签同层正交）——旧实现整取
        // p.remote ⇒「本地改名 × 他端加锁」时发布标题被远端旧名覆盖（脏标题上云）。可疑篇不动。
        if (!suspiciousBodyIds.has(p.id) && !cloudWinsSuppressed) picked = withMetaLww(picked, p.local, p.remote, p.kind) as typeof picked;
        // 261105 P1 复核（Review-A P1-1/P1-2）：标签字段按**关系 LWW 胜者单独合成**，与内容判定解耦。
        // 否则「远端标签更新 + 本地内容要发布」这一轮会用本地旧标签覆盖远端（published 分支还会丢弃 plan.writes）。
        const localTags = p.local?.tagIds;
        const remoteTags = p.remote?.tagIds;
        const lt = p.local?.tagsUpdatedAt ?? "";
        const rt = p.remote?.tagsUpdatedAt ?? "";
        const hasLocalTagField = !!p.local && (localTags !== undefined || lt !== "");
        const hasRemoteTagField = !!p.remote && (remoteTags !== undefined || rt !== "");
        let tagIds: string[] | undefined;
        let tagsUpdatedAt: string | undefined;
        if (!cloudWinsSuppressed && (hasLocalTagField || hasRemoteTagField)) {
          const localSet = [...(localTags ?? [])].sort().join("\u0000");
          const remoteSet = [...(remoteTags ?? [])].sort().join("\u0000");
          if (rt > lt) {
            tagsUpdatedAt = rt;
            tagIds = remoteTags ?? [];
          } else if (lt > rt) {
            tagsUpdatedAt = lt;
            tagIds = localTags ?? [];
          } else {
            // 同版本：确定性 tie-break（排序后集合串的字典序比较，两端选出同一赢家；与小记标签同口径）。
            tagIds = localSet >= remoteSet ? (localTags ?? []) : (remoteTags ?? []);
            tagsUpdatedAt = lt || rt;
          }
        }
        // 261214：目录为空 = 未加载/降级（与空目录保护同口径）⇒ 不据此裁剪；非空时只发布目录内的 id。
        if (tagIds !== undefined && publishedTagIds.size > 0) tagIds = tagIds.filter((id) => publishedTagIds.has(id));
        // task-61：**wire 不携带本地回收站容器 id**（`notebook-trash` 不在云端 folders[]，带出去就是悬空父）。
        // trashed 条目的位置只由 trashedAt 表达，原始父在 deletedFromParentId；收件端按 trashedAt 落本地回收站容器。
        if (restore.has(p.id) && p.local && !p.local.trashedAt) {
          picked = { ...picked, parentId: p.local.parentId };
          delete picked.trashedAt;
          delete picked.deletedFromParentId;
        }
        picked = { ...picked, ...contentIdentity(p.local, p.remote, restore.has(p.id), input.observedCloudVersion) };
        if (p.trashOverride) picked = { ...picked, parentId: null, trashedAt: p.trashOverride.trashedAt, deletedFromParentId: picked.deletedFromParentId ?? picked.parentId ?? null } as typeof picked;
        if (picked.trashedAt) picked = { ...picked, parentId: null } as typeof picked;
        return {
          ...picked,
          // P0：有标签字段/版本时必须显式发布 tagIds（空集合也写 `[]`），否则「删光标签」在 wire 上不可见。
          ...(tagIds !== undefined ? { tagIds: tagIds.toSorted() } : {}),
          ...(tagsUpdatedAt ? { tagsUpdatedAt } : {}),
        };
      })
      .filter((n): n is NonNullable<typeof n> => !!n);
    const quickItems = quickPlan.items
      .filter((p) => p.kind !== "local-purge" && p.kind !== "local-delete")
      .map((p) => {
        const baseItem = p.applyRemote && p.remote ? p.remote : p.local ?? p.remote;
        if (!baseItem) return null;
        const cloudWinsSuppressed = input.encounter === "cloud-wins" && !restore.has(p.id)
          && !(input.staleRebase === true && p.kind === "upload" && !!p.local && !p.remote && !baseQuick.has(p.id));
        // 261113（P2）：小记标签关系**发布侧 LWW 合成**（与 lake 文档同口径，plan.ts 上方已修）。
        // 否则「他端改了标签 + 本端要发布正文」这一轮会用本地旧 tagIds 覆盖远端，且基线随发布固化
        // ⇒ 他端的标签改动静默回滚、无自愈。正文来源不变，只按关系版本单独挑标签字段。
        const l = p.local;
        const r = p.remote;
        const lt = l?.tagsUpdatedAt ?? "";
        const rt = r?.tagsUpdatedAt ?? "";
        let tagIds = baseItem.tagIds;
        let tagsUpdatedAt = baseItem.tagsUpdatedAt;
        if (l && r && !cloudWinsSuppressed) {
          const ltags = [...(l.tagIds ?? [])].sort().join("\u0000");
          const rtags = [...(r.tagIds ?? [])].sort().join("\u0000");
          if (rt > lt) { tagIds = r.tagIds ?? []; tagsUpdatedAt = rt; }
          else if (lt > rt) { tagIds = l.tagIds ?? []; tagsUpdatedAt = lt; }
          else if (lt || ltags || rtags) {
            // 同版本：确定性 tie-break（排序后集合串字典序，两端选同一赢家）
            tagIds = ltags >= rtags ? (l.tagIds ?? []) : (r.tagIds ?? []);
            tagsUpdatedAt = lt || rt;
          }
        }
        // 261214：目录为空 = 未加载/降级（与空目录保护同口径）⇒ 不据此裁剪；非空时只发布目录内的 id。
        if (tagIds !== undefined && publishedTagIds.size > 0) tagIds = tagIds.filter((id) => publishedTagIds.has(id));
        return {
          ...baseItem,
          ...contentIdentity(l, r, restore.has(p.id), input.observedCloudVersion),
          trashedAt: quickTrash.get(p.id),
          // 发布时标签关系一律排序成集合（顺序不跨端传播）。
          // 261124 B2（审计①P1-3）：**空集合也显式写 []**（对齐文档侧 261105 P0 修复「空集合也写 []」）——
          // 旧实现省略字段 ⇒ 接收侧 COALESCE 保留旧集合，「删光标签」不传播且 tie-break 两轮后复活回两端。
          // 无版本的条目照旧不写（对照钉住，不无中生有）。
          ...(tagIds !== undefined ? { tagIds: tagIds.toSorted() } : {}),
          ...(tagsUpdatedAt ? { tagsUpdatedAt } : {}),
        };
      })
      .filter((q): q is NonNullable<typeof q> => !!q);
    const folders = lakePlan.folders
      // F-01b：remote-purged-trash 与文档同口径——对端已 purge 的目录只剩本地回收站副本，
      // 绝不重新发布（旧实现把它当普通条目 publish 回去 ⇒ 云端 folders[] 永久残留 + 两端互刷）。
      .filter((f) => f.kind !== "local-purge" && f.kind !== "local-delete" && f.kind !== "remote-purged-trash")
      .map((f) => {
        const baseItem = f.applyRemote && f.remote ? f.remote : f.local ?? f.remote;
        if (!baseItem) return null;
        // 261113（P2 #4）：位置三件套独立合成（与文档同口径）——元数据可以是远端赢（改名更晚），
        // 但位置必须按位置赢家写，否则本地「进/出回收站」永远发不出去（删除不传播）。
        const fPos = mergeNotePosition({
          base: positionOf(baseFoldersById.get(f.id)),
          local: positionOf(f.local),
          remote: positionOf(f.remote),
          localUpdatedAt: f.local?.updatedAt ?? "",
          remoteUpdatedAt: f.remote?.updatedAt ?? "",
        });
        const explicitRestore = restore.has(f.id) && f.local && !f.local.trashedAt;
        const position = fPos.winner !== "same" ? fPos.position : null;
        const placed = explicitRestore ? { ...baseItem, parentId: f.local!.parentId }
          : position ? withPosition(baseItem, positionFields(position)) : baseItem;
        if (explicitRestore) {
          delete placed.trashedAt;
          delete placed.deletedFromParentId;
        }
        const restoreId = (explicitRestore ? f.local?.restoreId : undefined) ?? f.remote?.restoreId;
        return restoreId ? { ...placed, restoreId } : placed;
      })
      .filter((f): f is NonNullable<typeof f> => !!f)
      // 日记标记（261109）：发布时**必须显式写** space —— 非日记写 null（不是省略字段），
      // 否则「日记本 ↔ 普通笔记本」的归属变更在 wire 上不可见、两端会互刷（docs/DIARY.md 硬规则 1）。
      .map((f) => ({ ...f, space: folderSpaceForWire(f.space) }));
    const removedParents = new Set([
      ...lakePlan.notes.filter((note) => note.kind === "local-purge" || note.kind === "remote-purged-trash").map((note) => note.id),
      ...lakePlan.folders.filter((folder) => folder.kind === "local-purge" || folder.kind === "remote-purged-trash").map((folder) => folder.id),
    ]);
    keepChildrenOfDeletedParentsInTrash([...folders, ...lakeNotes], removedParents, input.now ?? new Date().toISOString());
    publish = {
      lake: { v: 3, space: "lake", notes: lakeNotes, folders, ...(trashRetention ? { trashRetention } : {}) },
      quickNotes: {
        // 发布只带已知字段：旧索引可能残留 pinned/sortOrder/deletedAt（已废弃），不能借发布继续传播。
        v: 3, space: "quickNotes", items: quickItems,
        tags: quickTags.map((tag) => ({
          id: tag.id, name: tag.name, createdAt: tag.createdAt, updatedAt: tag.updatedAt,
        })),
        // 墓碑随索引传播（不可恢复删除；超过保留窗口的由引擎在入 plan 前裁掉）。
        ...(effectivePurgedQuickIds.length > 0 ? { purged: [...effectivePurgedQuickIds].sort() } : {}),
      },
    };
  }

  // 意图变更：本纯函数只生成「新增 purge/restore」的意图候选；清除由引擎/Finalize 按 generation 做。
  const intentChanges: Array<{ op: "add" | "clear"; intent: Intent }> = [];

  const bytes = transfers.reduce((sum, t) => sum + t.size, 0);
  return {
    version: 4,
    reads,
    writes,
    transfers,
    deletes,
    publishes,
    quickTags,
    quickTagRemoved,
    quickTagSettled,
    publish,
    intentChanges,
    warnings,
    total: { ops: reads.length + writes.length + transfers.length + deletes.length, bytes },
  };
}
