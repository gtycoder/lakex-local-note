/**
 * v4 Apply 的资产段（E2-1b）：消费 plan.publishes + 已取回的声明，只做**声明差集的 PUT/GET**。
 *
 * 规则（AGENTS §3#11 的 v3 语义，原样搬到 applier）：
 *  - 资产按 filename 内容寻址（同名同内容）；差集 = 文件名集合差，**不逐对象 HEAD**；
 *  - 上传侧声明**永远全量**：新声明 = 本机资产全集（filename 升序，规范化序列化）；
 *  - **非法文件名的资产跳过并结构化告警**（P1-7：`asset_invalid_name`，带 filename/原因），本轮继续：
 *    本机侧构建的新声明**只引用能上传的文件名**（声明必须只引用真实存在的对象）；
 *    远端旧声明里的非法名只跳过、不据此改写声明（保留原声明 + 告警，无法构造对象键的文件本来也不可下载）；
 *  - **数据安全**：本机资产为空但云端声明非空 ⇒ 视为「附件未落地」，**不写空声明**（否则下一轮 GC 会把云端附件判孤儿删掉），
 *    改为按云端声明自愈下载并保留原 assetsHash（261026 真机事故的护栏）；
 *  - 下载侧按「filename + size/hash 都相同」跳过；坏字节不落盘（sha256 校验）；
 *  - 幂等：同一 plan 重复应用不产生新的 PUT（已存在且一致的资产跳过）。
 */
import { entryAssetKey, buildAssetDeclaration, declarationHashOf, declarationKey, isValidSafeSegment, type AssetDeclEntry } from "../protocol/index.js";
import { sha256Hex } from "../../syncUtils.js";
import { clampTransferConcurrency, DEFAULT_DOWNLOAD_CONCURRENCY, DEFAULT_UPLOAD_CONCURRENCY, runTransferPipeline } from "../../s3v3Transfer.js";
import type { PlanWarning, Space, SyncPlan } from "../plan/types.js";

/** 资产段需要的最小 IO 面（adapter 侧负责「文件名→本地字节」）。 */
export interface AssetPorts {
  getRemote(key: string): Promise<Uint8Array | null>;
  putRemote(key: string, bytes: Uint8Array): Promise<void>;
  /** 本机资产清单（filename/size/hash）；空数组 = 确实没有文件。 */
  listLocalAssets(space: Space, id: string): Promise<AssetDeclEntry[]>;
  /** 可选快路径：只列文件名（不读字节）。声明里已有的文件名可直接复用远端 size/hash（同名同内容）。 */
  listLocalAssetNames?(space: Space, id: string): Promise<string[]>;
  /** 可选最快路径：原生「filename→size/hash」清单（完全不读字节）。 */
  listLocalAssetStats?(space: Space, id: string): Promise<AssetDeclEntry[]>;
  readLocalAsset(space: Space, id: string, filename: string): Promise<Uint8Array | null>;
  writeLocalAsset(space: Space, id: string, filename: string, bytes: Uint8Array): Promise<void>;
  /** 可选：按 size/hash 读取远端资产（大对象走 Range 分片；缺省退回 getRemote）。 */
  readRemoteAsset?(key: string, size: number, hash: string): Promise<Uint8Array | null>;
  /** 可选：本机原生资产相对路径（移动端 = 跳过 JS 桥）。 */
  assetNativePath?(space: Space, id: string, filename: string): Promise<string | null>;
  /** 可选：原生流式下载到本机路径（字节不进 JS）。 */
  getRemoteToFile?(key: string, destPath: string, expected: { size: number; sha256: string }): Promise<"ok" | "missing" | "corrupt" | "unsupported">;
  /** 可选：原生流式上传本机文件。 */
  putRemoteFromFile?(key: string, localPath: string): Promise<boolean>;
  /** 可选：本机「云端已删除·仅本地」的资产名（261214 规则 2）。这些文件永不进声明、永不上传。 */
  listCloudDeletedAssets?(space: Space, id: string): Promise<string[]>;
  /** 可选：登记「云端已删除·仅本地」标记（只在 base 有、当前云端没有、本机仍有该文件时调用）。 */
  markAssetsCloudDeleted?(space: Space, id: string, filenames: string[]): Promise<void>;
  /** 261214：本地「资产已完整落地」记录（曾在本机持有过的文件名，设备本地）。 */
  listAssetSettled?(space: Space, id: string): Promise<string[]>;
  markAssetsSettled?(space: Space, id: string, filenames: string[]): Promise<void>;
}

export interface AssetContext {
  /** applyPlan 返回的声明（= 远端在用的资产集）。 */
  declarations: Array<{ space: Space; id: string; declHash: string; assets: AssetDeclEntry[]; objectVersion?: string }>;
  /** 上次同步时的声明 hash（来自设备基线，261214）：用于判「云端已删」——base 有、当前云端没有。 */
  baseAssetsHash?: { lake?: Record<string, string>; quickNotes?: Record<string, string> };
  baseAssetVersions?: { lake: Record<string, string>; quickNotes: Record<string, string> };
}

export interface ApplyAssetsOptions {
  downloadConcurrency?: number;
  uploadConcurrency?: number;
  onProgress?: (p: { phase: "asset-put" | "asset-get"; done: number; total: number; bytes: number }) => void;
}

export interface ApplyAssetsResult {
  uploaded: { files: number; bytes: number };
  /** 261113（P1）：本条目有附件没传上去 ⇒ 本轮不写新声明、索引条目回退远端旧版本（下轮重试）。
   *  与 applyPlan.failedUploads 同形，供 buildPublishIndex 的「绝不引用未落盘字节」规则消费。 */
  failedUploads: Array<{ space: Space; id: string }>;
  /** 本机尚未落地而保留远端声明，不能据此确认本地清理。 */
  keptRemote?: Array<{ space: Space; id: string }>;
  downloaded: { files: number; bytes: number };
  /** 声明 hash 落到索引条目的结果（Commit 消费）；本机无资产且云端有声明时不出现（保留远端 hash）。 */
  assetsHashes: Array<{ space: Space; id: string; assetsHash: string | undefined }>;
  warnings: PlanWarning[];
  errors: Array<{ op: string; detail?: string; error: unknown }>;
  /** 下载失败/缺失的资产（引擎据此落 pendingAssets 账本，下一轮开头重试）。 */
  failedDownloads: Array<{ space: Space; id: string; filename: string; size: number; hash: string; objectVersion?: string; declHash?: string }>;
}

const byFilename = (a: AssetDeclEntry, b: AssetDeclEntry) => (a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0);

/**
 * 资产文件名能否进 S3 key（P1-7）：与 `assetKey` 的段校验**同一判据**（`isValidSafeSegment`）。
 * 非法名（空格/中文/超长/遍历）不能靠 try/catch 兜：那样只会进 errors（引擎不消费 ⇒ UI 静默），
 * 还会让「声明引用一个永远传不上去的对象」。所以这里**先判后跳**：跳过该文件并给结构化 warning，
 * 其余资产照常上传/下载，本轮继续。
 */
function isUsableAssetFilename(filename: string): boolean {
  if (typeof filename !== "string" || !isValidSafeSegment(filename)) return false;
  // 超长名（> 主流文件系统单段 255 字节上限）无法稳定落盘/构造对象，同样按非法名跳过并告警。
  return new TextEncoder().encode(filename).length <= MAX_ASSET_FILENAME_BYTES;
}

/** 资产文件名长度上限（字节）：超长名在落盘/对象键上都会失败，必须与「字符白名单」一起判。 */
const MAX_ASSET_FILENAME_BYTES = 255;

/** 差集：本机有、云端声明里没有的资产（按 filename）。 */
function missingOnRemote(local: AssetDeclEntry[], remote: AssetDeclEntry[] | undefined): AssetDeclEntry[] {
  const have = new Set((remote ?? []).map((a) => a.filename));
  return local.filter((a) => !have.has(a.filename));
}

/** 差集：云端声明里有、本机没有（或 size/hash 不一致）的资产。 */
function missingLocally(local: AssetDeclEntry[], remote: AssetDeclEntry[]): AssetDeclEntry[] {
  const have = new Map(local.map((a) => [a.filename, a]));
  return remote.filter((r) => { const l = have.get(r.filename); return !l || l.size !== r.size || l.hash !== r.hash; });
}

export async function applyAssets(
  plan: SyncPlan,
  ctx: AssetContext,
  ports: AssetPorts,
  opts: ApplyAssetsOptions = {},
): Promise<ApplyAssetsResult> {
  const result: ApplyAssetsResult = {
    uploaded: { files: 0, bytes: 0 }, downloaded: { files: 0, bytes: 0 },
    assetsHashes: [], warnings: [], errors: [], failedDownloads: [], failedUploads: [],
  };
  const uploadConcurrency = clampTransferConcurrency(opts.uploadConcurrency, DEFAULT_UPLOAD_CONCURRENCY);
  const downloadConcurrency = clampTransferConcurrency(opts.downloadConcurrency, DEFAULT_DOWNLOAD_CONCURRENCY);
  const warn = (w: PlanWarning) => result.warnings.push(w);
  /** 非法资产文件名的统一告警（P1-7）：结构化 code + 文件名 + 原因，UI/日志可直接定位。 */
  const warnInvalidAssetName = (space: Space, id: string | undefined, filename: string, detail: string) => {
    warn({ code: "asset_invalid_name", space, ...(id ? { id } : {}), filename, detail });
  };
  const declarations = new Map<string, AssetContext["declarations"][number]>();
  const unavailable = new Set<string>();
  if (plan.publishes.lake.length || plan.publishes.quickNotes.length) {
    for (const decl of ctx.declarations) declarations.set(decl.space + ":" + decl.id, decl);
    for (const read of plan.reads) {
      if (read.kind !== "declaration") continue;
      const key = read.space + ":" + read.id;
      if (declarations.get(key)?.declHash !== read.declHash) unavailable.add(key);
    }
  }
  /** 每条目「计划上传 / 成功」计数（space:id）。成功数 < 计划数 ⇒ 该条目不得写新声明（261113 P1）。 */
  const plannedByItem = new Map<string, number>();
  const okByItem = new Map<string, number>();
  const bumpOk = (space: Space, id: string) => { const k = space + ":" + id; okByItem.set(k, (okByItem.get(k) ?? 0) + 1); };
  /** 261113（真实桶 R5 复验）：**文件在清单里但读不出字节**的条目 —— 必须整条判失败，
   *  不能当成「本机没这个附件」静默丢弃（否则声明缺它、正文照传 ⇒ 云端「正文引用/声明缺/对象缺」）。 */
  const failedUploadItems = new Set<string>();

  // ---- 上传侧：plan.publishes（含 metadata-only 轮次，正文没变也要走声明） ----
  const putTasks: Array<{ space: Space; id: string; asset: AssetDeclEntry; objectVersion?: string }> = [];
  const declPuts: Array<{ space: Space; id: string; key: string; bytes: Uint8Array; declHash: string }> = [];
  const getTasks: Array<{ space: Space; id: string; asset: AssetDeclEntry; objectVersion?: string; declHash?: string }> = [];
  const versions = new Map<string, string>();
  if (plan.publish && (plan.publishes.lake.length > 0 || plan.publishes.quickNotes.length > 0)) {
    for (const [space, entries] of [["lake", plan.publish.lake.notes], ["quickNotes", plan.publish.quickNotes.items]] as const) {
      for (const entry of entries) if (entry.objectVersion) versions.set(space + ":" + entry.id, entry.objectVersion);
    }
  }
  /** 规划阶段已读过的字节（新增文件算 hash 时读一次），上传阶段复用，避免同文件读两次。 */
  const plannedBytes = new Map<string, Uint8Array>();

  for (const space of ["lake", "quickNotes"] as const) {
    for (const id of plan.publishes[space]) {
      try {
        const key = space + ":" + id;
        if (unavailable.has(key)) throw new Error("远端声明未能读回或校验");
        const remote = declarations.get(key);
        const objectVersion = versions.get(key);
        // 快路径（与旧 uploadAssets 同口径）：只列文件名，声明里已有的同名资产直接复用远端 size/hash，
        // 只有**新增**文件才读字节算 hash ⇒ 改正文/元数据时 readAsset 0 次。
        // stats 端口在「不支持原生清单」的平台会抛错 ⇒ 退化为文件名/读字节路径（不影响正确性）。
        let stats: AssetDeclEntry[] | null = null;
        if (ports.listLocalAssetStats) {
          try { stats = await ports.listLocalAssetStats(space, id); } catch { stats = null; }
        }
        const names = !stats && ports.listLocalAssetNames ? await ports.listLocalAssetNames(space, id) : null;
        let local: AssetDeclEntry[];
        // P1-7：**先判文件名再读字节/进声明**。非法名（空格/中文/超长）在旧实现里只落 assets.errors
        //（引擎不消费 ⇒ UI 静默），且会被写进声明引用一个永远传不上去的对象。这里统一跳过 + 结构化 warning。
        if (stats) {
          local = [];
          for (const entry of stats.toSorted(byFilename)) {
            if (isUsableAssetFilename(entry.filename)) { local.push(entry); continue; }
            warnInvalidAssetName(space, id, entry.filename, "本机资源文件名不符合同步白名单（仅字母/数字/._-），已跳过");
          }
        } else if (names) {
          const remoteByName = new Map((remote?.assets ?? []).map((a) => [a.filename, a] as const));
          local = [];
          for (const filename of names.toSorted()) {
            // 先判名（不读字节）：非法名平台侧 read 会被拒，也不能进声明/对象键。
            if (!isUsableAssetFilename(filename)) {
              warnInvalidAssetName(space, id, filename, "本机资源文件名不符合同步白名单（仅字母/数字/._-），已跳过");
              continue;
            }
            const known = remoteByName.get(filename);
            if (known) { local.push(known); continue; }
            const bytes = await ports.readLocalAsset(space, id, filename);
            if (!bytes) {
              // 261113（R5）：清单里有、字节读不出 ⇒ 整条回退（不写新声明、索引留远端旧版本、下轮重试）。
              // 旧实现 continue 静默丢弃 ⇒ 声明漏该文件、正文却照传 ⇒ 他端拿到「正文引用、附件缺失」。
              failedUploadItems.add(space + ":" + id);
              warn({ code: "asset_missing", space, id, filename, detail: "本机资产文件存在但读不出字节，本轮不上传（保持远端旧声明，下次同步重试）" });
              continue;
            }
            plannedBytes.set(space + ":" + id + "/" + filename, bytes);
            local.push({ filename, size: bytes.length, hash: sha256Hex(bytes) });
          }
        } else {
          local = [];
          for (const entry of [...(await ports.listLocalAssets(space, id))].toSorted(byFilename)) {
            if (isUsableAssetFilename(entry.filename)) { local.push(entry); continue; }
            warnInvalidAssetName(space, id, entry.filename, "本机资源文件名不符合同步白名单（仅字母/数字/._-），已跳过");
          }
        }
        // 261214 规则 2（回收站语义）：**云端已删除 ⇒ 只留本机、不进声明、永不上传**。
        // 判据 = base 声明里有 ∧ 当前云端声明里没有 ∧ 本机仍有该文件。base 声明按基线 assetsHash 取，
        // 读不到就**不判、不标记**（宁可晚一点，也不能凭猜删/漏传）。
        const cloudDeleted = new Set<string>(await ports.listCloudDeletedAssets?.(space, id) ?? []);
        const baseHash = ctx.baseAssetsHash?.[space]?.[id];
        if (remote && baseHash && baseHash !== remote.declHash && ctx.baseAssetVersions?.[space]?.[id] === remote.objectVersion) {
          try {
            const raw = await ports.getRemote(declarationKey(space, id, baseHash, remote.objectVersion));
            if (raw) {
              const baseDecl = JSON.parse(new TextDecoder().decode(raw)) as { assets?: Array<{ filename?: string }> };
              const remoteNames = new Set(remote.assets.map((a) => a.filename));
              const localNames = new Set(local.map((a) => a.filename));
              const gone = (baseDecl.assets ?? [])
                .map((a) => a.filename)
                .filter((f): f is string => typeof f === "string" && !remoteNames.has(f) && localNames.has(f));
              if (gone.length > 0 && ports.markAssetsCloudDeleted) {
                for (const f of gone) cloudDeleted.add(f);
                await ports.markAssetsCloudDeleted(space, id, gone);
              }
            }
          } catch { /* base 声明读不到/解析失败 ⇒ 不判（保守） */ }
        }
        if (cloudDeleted.size > 0) local = local.filter((a) => !cloudDeleted.has(a.filename));
        // 261214：本地「资产已完整落地」记录 = 曾在本机持有过的文件名（设备本地）。
        const settledFiles = new Set(await ports.listAssetSettled?.(space, id) ?? []);
        if (local.length > 0 && ports.markAssetsSettled) {
          await ports.markAssetsSettled(space, id, local.map((a) => a.filename));
        }
        if (failedUploadItems.has(space + ":" + id)) {
          result.failedUploads.push({ space, id });
          continue;
        }
        const remoteRemaining = (remote?.assets ?? []).filter((a) => !cloudDeleted.has(a.filename));
        // 已清空（远端剩下的文件都曾在本机落地过）⇒ 视为用户删光/清理，允许发布空声明。
        // A new objectVersion is a new lifecycle (e.g. purge + restore); missing files there are
        // downloads to recover, never evidence that the user cleared the restored attachments.
        const sameAssetVersion = !remote?.objectVersion
          || ctx.baseAssetVersions?.[space]?.[id] === remote.objectVersion;
        const clearedByUser = sameAssetVersion && local.length === 0 && remoteRemaining.length > 0
          && remoteRemaining.every((a) => settledFiles.has(a.filename));
        if (local.length === 0 && remoteRemaining.length > 0 && !clearedByUser) {
          // 261026 真机事故护栏：空目录 ≠ 用户删光了附件。保留云端声明 + 自愈下载。
          warn({ code: "asset_missing", space, id, detail: "本机资产未落地，保留云端声明不删附件" });
          // 远端声明可能来自旧版本（含非法文件名）⇒ 自愈下载时同样只发能构造对象键的文件。
          const remoteUsable: AssetDeclEntry[] = [];
          for (const asset of remoteRemaining) {
            if (isUsableAssetFilename(asset.filename)) remoteUsable.push(asset);
            else warnInvalidAssetName(space, id, asset.filename, "远端声明含非法文件名，无法构造对象键，已跳过该附件（声明保持远端版本）");
          }
          if (remoteUsable.length > 0) getTasks.push(...remoteUsable.map((asset) => ({ space, id, asset, objectVersion: remote?.objectVersion, declHash: remote?.declHash })));
          // 声明**保持远端版本**（必须回填给 Commit，否则新索引会丢掉 assetsHash）。
          (result.keptRemote ??= []).push({ space, id });
          result.assetsHashes.push({ space, id, assetsHash: remote?.declHash });
          continue;
        }
        if (local.length === 0) {
          // 261214：用户清空（本机曾持有过全部剩余附件）⇒ 从新索引移除 assetsHash（不再声明任何资产）；
          // 其余情况保持远端版本（本机确实没有资产 / 只是没下载）。
          result.assetsHashes.push({ space, id, assetsHash: clearedByUser ? undefined : remote?.declHash });
          continue;
        }
        // local 已剔除非法文件名 ⇒ 新声明只引用真实可上传的对象（P1-7 契约：跳过但不引用）。
        const built = buildAssetDeclaration(local);
        for (const asset of missingOnRemote(local, remote?.assets)) {
          putTasks.push({ space, id, asset, objectVersion });
          plannedByItem.set(space + ":" + id, (plannedByItem.get(space + ":" + id) ?? 0) + 1);
        }
        declPuts.push({ space, id, key: declarationKey(space, id, built.declHash, objectVersion), bytes: new TextEncoder().encode(built.serialized), declHash: built.declHash });
      } catch (error) {
        result.errors.push({ op: "asset-plan-put", detail: space + ":" + id, error });
        result.failedUploads.push({ space, id });
        warn({ code: "asset_missing", space, id, detail: "无法核对本地附件，保留旧版本等待重试" });
      }
    }
  }

  // ---- 下载侧：本轮 apply-remote 且带 assetsHash 的条目（声明已在 ctx 里） ----
  const appliedRemote = new Map<string, Space>();
  for (const w of plan.writes) {
    if (w.kind !== "apply-remote") continue;
    const assetsHash = w.meta.assetsHash;
    if (!assetsHash) continue;
    appliedRemote.set(w.space + ":" + w.id, w.space);
  }
  for (const decl of ctx.declarations) {
    const space = decl.space;
    if (!appliedRemote.has(space + ":" + decl.id)) continue;
    if (decl.assets.length === 0) continue;
    try {
      // P1-7：远端声明可能来自旧版本（曾把非法名写进声明）⇒ 跳过该文件名并告警；
      // 不落 failedDownloads（非法名永远传不成，进 pendingAssets 只会每轮重试刷告警）。
      const usable = decl.assets.filter((asset) => {
        if (isUsableAssetFilename(asset.filename)) return true;
        warnInvalidAssetName(space, decl.id, asset.filename, "远端声明含非法文件名，无法构造对象键，已跳过该附件");
        return false;
      });
      if (usable.length === 0) continue;
      // 快路径：只列文件名 → 同名文件视为已持有（内容寻址，同名同内容），不读字节。
      const names = !decl.objectVersion && ports.listLocalAssetNames ? await ports.listLocalAssetNames(space, decl.id) : null;
      const missing = names
        ? usable.filter((a) => !names.includes(a.filename))
        : missingLocally(await ports.listLocalAssets(space, decl.id), usable);
      for (const asset of missing) getTasks.push({ space, id: decl.id, asset, objectVersion: decl.objectVersion, declHash: decl.declHash });
    } catch (error) { result.errors.push({ op: "asset-plan-get", detail: space + ":" + decl.id, error }); }
  }

  // ---- 执行：资产 PUT → 声明 PUT（先对象后声明，v3 同序） ----
  const putRun = await runTransferPipeline(putTasks, uploadConcurrency, async (t) => {
    const key = entryAssetKey(t.space, t.id, t.asset.filename, t.objectVersion);
    // 原生流式上传优先（字节不进 JS）：声明里的 size/hash 来自原生清单，对端仍按内容寻址校验。
    const nativePath = ports.assetNativePath ? await ports.assetNativePath(t.space, t.id, t.asset.filename) : null;
    if (nativePath && ports.putRemoteFromFile) {
      try {
        if (await ports.putRemoteFromFile(key, nativePath)) {
          result.uploaded.files += 1;
          result.uploaded.bytes += t.asset.size;
          bumpOk(t.space, t.id);
          return t.asset.size;
        }
      } catch { /* 回退字节路径 */ }
    }
    const cached = plannedBytes.get(t.space + ":" + t.id + "/" + t.asset.filename);
    const bytes = cached ?? await ports.readLocalAsset(t.space, t.id, t.asset.filename);
    if (!bytes) { warn({ code: "asset_missing", space: t.space, id: t.id, filename: t.asset.filename, detail: "本地资产读取失败: " + t.asset.filename }); return 0; }
    if (sha256Hex(bytes) !== t.asset.hash) {
      warn({ code: "hash_mismatch", space: t.space, id: t.id, filename: t.asset.filename, detail: "本地资产 sha256 与声明不符: " + t.asset.filename });
      return 0;
    }
    await ports.putRemote(key, bytes);
    result.uploaded.files += 1;
    result.uploaded.bytes += bytes.length;
    bumpOk(t.space, t.id);
    return bytes.length;
  }, { phase: "uploads", onProgress: (p) => opts.onProgress?.({ phase: "asset-put", done: p.done, total: p.total, bytes: p.bytesDone }) });
  for (const e of putRun.errors) {
    const item = putTasks[e.index];
    result.errors.push({ op: "asset-put", detail: item ? item.space + ":" + item.id + "/" + item.asset.filename : undefined, error: e.error });
  }

  // 261113（P1 静态审查 #3）：附件没全部落盘 ⇒ **不写新声明**（声明只能引用真实存在的对象），
  // 并让索引条目回退远端旧版本（经 failedUploads 交给 buildPublishIndex）。旧实现无条件下发声明 ⇒
  // 云端「声明在、对象缺」：下一轮按文件名判「已有」不再重传，对端重试 3 次后丢账 ⇒ 附件永久缺失且 UI 静默。
  const failedDeclItems = new Set<string>(failedUploadItems);
  for (const [key, planned] of plannedByItem) {
    if ((okByItem.get(key) ?? 0) < planned) failedDeclItems.add(key);
  }
  for (const d of declPuts) {
    const itemKey = d.space + ":" + d.id;
    if (failedDeclItems.has(itemKey)) {
      result.failedUploads.push({ space: d.space, id: d.id });
      // 已有具体原因（hash_mismatch / 读不出 / 单文件缺失）就不再补一条泛化警告，避免同一件事两条。
      const alreadyWarned = result.warnings.some((w) => w.space === d.space && w.id === d.id
        && (w.code === "hash_mismatch" || w.code === "asset_missing" || w.code === "asset_invalid_name"));
      if (!alreadyWarned) {
        warn({ code: "asset_missing", space: d.space, id: d.id, detail: "附件上传未全部成功，未写入新声明（保持远端旧版本，下次同步重试）" });
      }
      continue;
    }
    try {
      const parsed = JSON.parse(new TextDecoder().decode(d.bytes)) as { assets?: AssetDeclEntry[] };
      if (declarationHashOf({ assets: parsed.assets ?? [] }) !== d.declHash) throw new Error("声明 hash 自校验失败");
      await ports.putRemote(d.key, d.bytes);
      result.assetsHashes.push({ space: d.space, id: d.id, assetsHash: d.declHash });
    } catch (error) {
      result.errors.push({ op: "declaration-put", detail: d.space + ":" + d.id, error });
      result.failedUploads.push({ space: d.space, id: d.id });
      warn({ code: "remote_incomplete", space: d.space, id: d.id, detail: "资产声明写入失败，下次同步重试" });
    }
  }

  // ---- 执行：资产 GET（261214：去掉按需下载，声明里的资产一律全量下载） ----
  // 261215：小记资产先下（与正文同口径；小记区更早完整呈现，图片不必等全部文档附件）。
  if (getTasks.length > 1) {
    getTasks.sort((a, b) => (a.space === "quickNotes" ? 0 : 1) - (b.space === "quickNotes" ? 0 : 1));
  }
  if (getTasks.length > 0) {
    const getRun = await runTransferPipeline(getTasks, downloadConcurrency, async (t) => {
      const key = entryAssetKey(t.space, t.id, t.asset.filename, t.objectVersion);
      // 原生流式下载优先：字节不进 JS、校验在原生侧做。
      const nativePath = ports.assetNativePath ? await ports.assetNativePath(t.space, t.id, t.asset.filename) : null;
      if (nativePath && ports.getRemoteToFile) {
        try {
          const status = await ports.getRemoteToFile(key, nativePath, { size: t.asset.size, sha256: t.asset.hash });
          if (status === "ok") {
            result.downloaded.files += 1;
            result.downloaded.bytes += t.asset.size;
            return t.asset.size;
          }
          if (status === "missing" || status === "corrupt") {
            warn({ code: "asset_missing", space: t.space, id: t.id, filename: t.asset.filename, detail: "原生资产下载失败: " + status });
            result.failedDownloads.push({ space: t.space, id: t.id, filename: t.asset.filename, size: t.asset.size, hash: t.asset.hash, ...(t.objectVersion ? { objectVersion: t.objectVersion } : {}), ...(t.declHash ? { declHash: t.declHash } : {}) });
            return 0;
          }
        } catch { /* unsupported/异常 ⇒ 回退字节路径 */ }
      }
      const bytes = ports.readRemoteAsset ? await ports.readRemoteAsset(key, t.asset.size, t.asset.hash) : await ports.getRemote(key);
      if (!bytes) { warn({ code: "asset_missing", space: t.space, id: t.id, filename: t.asset.filename, detail: "云端资产缺失: " + t.asset.filename }); result.failedDownloads.push({ space: t.space, id: t.id, filename: t.asset.filename, size: t.asset.size, hash: t.asset.hash, ...(t.objectVersion ? { objectVersion: t.objectVersion } : {}), ...(t.declHash ? { declHash: t.declHash } : {}) }); return 0; }
      if (t.asset.hash && sha256Hex(bytes) !== t.asset.hash) {
        warn({ code: "hash_mismatch", space: t.space, id: t.id, filename: t.asset.filename, detail: "下载资产 sha256 与声明不符: " + t.asset.filename });
        result.failedDownloads.push({ space: t.space, id: t.id, filename: t.asset.filename, size: t.asset.size, hash: t.asset.hash, ...(t.objectVersion ? { objectVersion: t.objectVersion } : {}), ...(t.declHash ? { declHash: t.declHash } : {}) });
        return 0;
      }
      await ports.writeLocalAsset(t.space, t.id, t.asset.filename, bytes);
      result.downloaded.files += 1;
      result.downloaded.bytes += bytes.length;
      return bytes.length;
    }, { phase: "assets", onProgress: (p) => opts.onProgress?.({ phase: "asset-get", done: p.done, total: p.total, bytes: p.bytesDone }) });
    for (const e of getRun.errors) {
      const item = getTasks[e.index];
      // 单对象 GET 抛错同样要留结构化警告 + 落账（下一轮开头重试）；只进 errors 会让 UI/诊断看不到缺附件。
      if (item) {
        warn({ code: "asset_missing", space: item.space, id: item.id, filename: item.asset.filename, detail: "附件下载失败: " + (e.error instanceof Error ? e.error.message : String(e.error)) });
        result.failedDownloads.push({ space: item.space, id: item.id, filename: item.asset.filename, size: item.asset.size, hash: item.asset.hash, ...(item.objectVersion ? { objectVersion: item.objectVersion } : {}), ...(item.declHash ? { declHash: item.declHash } : {}) });
      }
      result.errors.push({ op: "asset-get", detail: item ? item.space + ":" + item.id + "/" + item.asset.filename : undefined, error: e.error });
    }
  }

  return result;
}
