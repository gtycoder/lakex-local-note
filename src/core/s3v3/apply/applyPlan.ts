/**
 * v4 Applier（E2-1）：消费 SyncPlan 的 reads/transfers/writes/deletes，**只做 IO，不做决策**。
 *
 * 契约（07 RFC §6.2 / 08 §25.2）：
 *  - 决策全部来自 plan（本文件不读合并函数、不看基线）；重复应用同一 plan 无副作用（正文按 hash 内容寻址）；
 *  - **数据安全不变量在此兜底**：绝不把空正文当删除（本地缺正文 ⇒ 跳过上传 + local_body_missing）；
 *    绝不写校验不过的字节（下载 sha256 不符 ⇒ 不落盘 + hash_mismatch）；绝不上传 hash 与 key 不符的字节；
 *    绝不删除本地正文（唯一例外 = plan 明确给出的 user-purge DeleteOp）；
 *  - 失败只影响单对象（all-or-isolate，errors 收集不抛）；
 *  - 声明读取（ReadOp kind=declaration）只把**声明内容**取回并校验 hash，**不做资产差集**
 *    ⇒ 资产层面的 PUT/GET 是 Apply 的二次展开（E2-1b），届时消费本函数返回的 declarations。
 *  - WriteOp kind=apply-remote / set-lifecycle 的**索引行变更**不在这里做：那是 Commit 消费 plan.writes
 *    的职责（applier 只负责与之关联的正文 IO）。
 */
import { declarationHashOf, declarationKey, bodyKey, validateAssetDeclaration, type AssetDeclEntry, type AssetDeclaration } from "../protocol/index.js";
import { sha256Hex } from "../../syncUtils.js";
import { clampTransferConcurrency, DEFAULT_DOWNLOAD_CONCURRENCY, DEFAULT_UPLOAD_CONCURRENCY, runTransferPipeline } from "../../s3v3Transfer.js";
import type { PlanWarning, ReadOp, Space, SyncPlan, WriteOp } from "../plan/types.js";

/** Applier 需要的最小 IO 面（比 S3v3DeviceStore 窄：E2-4 才收敛成单一 DeviceStore）。 */
export interface ApplyPorts {
  getRemote(key: string): Promise<Uint8Array | null>;
  putRemote(key: string, bytes: Uint8Array): Promise<void>;
  deleteRemoteKeys(keys: string[]): Promise<void>;
  deleteRemotePrefix(prefix: string): Promise<number>;
  readLocalBody(space: Space, id: string): Promise<Uint8Array | null>;
  writeLocalBody(space: Space, id: string, bytes: Uint8Array): Promise<void>;
  archiveLocal(space: Space, id: string, reason: "remote-wins" | "cloud-absent" | "suspicious"): Promise<string | void>;
  deleteLocalBody(space: Space, id: string): Promise<void>;
}

export type ApplyPhase = "archives" | "reads" | "uploads" | "deletes";

export interface ApplyOptions {
  /** 下载并发（声明/正文），默认 20，范围 1..32。 */
  downloadConcurrency?: number;
  /** 正文上传并发，默认 12，范围 1..32。 */
  uploadConcurrency?: number;
  /** 下载后校验 sha256（默认开）；关掉只用于「历史数据 hash 存疑」的排障。 */
  verifyDownloadHashes?: boolean;
  /** 261113（P2 #10）：把 plan.deletes 的执行推迟到「发布成功之后」（增量轮用，见下方 §5 注释）。 */
  deferUserPurgeDeletes?: boolean;
  onProgress?: (p: { phase: ApplyPhase; done: number; total: number; bytes: number }) => void;
  /** 261215：每下完一批正文（100 篇）回调一次，供上层把「已有正文的条目」渐进落库/刷新 UI。 */
  onBodiesBatch?: (partial: ApplyResult) => void | Promise<void>;
}

export type AppliedStatus = "applied" | "skipped-remote-missing" | "skipped-hash-mismatch" | "failed";

export interface AppliedEntry { space: Space; id: string; bodyHash: string | null; status: AppliedStatus }

export interface ApplyResult {
  entries: AppliedEntry[];
  quickArchives?: Map<string, string>;
  /** 已取回并校验过的资产声明（供 applyAssets 做差集；含 size/hash 才能跳过已落地资产）。 */
  declarations: Array<{ space: Space; id: string; declHash: string; assets: AssetDeclEntry[]; objectVersion?: string }>;
  uploaded: { documents: number; quickNotes: number; bytes: number };
  downloaded: { documents: number; quickNotes: number; bytes: number };
  deletedObjects: number;
  warnings: PlanWarning[];
  /** 本地正文缺失导致跳过上传：Commit **必须**把该条目回退到远端旧版本（不得进新索引）。 */
  failedUploads: Array<{ space: Space; id: string }>;
  /** apply-remote 条目的资产声明没读到（缺 / 读失败 / hash 不符）：本轮不能算已应用。
   *  mergeRoundIntoState 会去掉该条目的 assetsHash，让下轮 plan 的 assetsNeedRestore 重新读声明并补附件。 */
  failedDeclarations?: Array<{ space: Space; id: string }>;
  errors: Array<{ op: string; detail?: string; error: unknown }>;
}

/** 纯执行：按 plan 做 IO 并返回副作用清单。幂等（同一 plan 重复执行结果一致）。 */
export async function applyPlan(plan: SyncPlan, ports: ApplyPorts, opts: ApplyOptions = {}): Promise<ApplyResult> {
  const result: ApplyResult = {
    entries: [], declarations: [],
    uploaded: { documents: 0, quickNotes: 0, bytes: 0 },
    downloaded: { documents: 0, quickNotes: 0, bytes: 0 },
    deletedObjects: 0, warnings: [], failedUploads: [], errors: [],
  };
  const downloadConcurrency = clampTransferConcurrency(opts.downloadConcurrency, DEFAULT_DOWNLOAD_CONCURRENCY);
  const uploadConcurrency = clampTransferConcurrency(opts.uploadConcurrency, DEFAULT_UPLOAD_CONCURRENCY);
  const verify = opts.verifyDownloadHashes !== false;
  const warn = (w: PlanWarning) => result.warnings.push(w);

  // 1) 归档本地版本先于任何正文覆盖（冲突/云端缺席时先留档；顺序不是契约，集合才是）。
  const archives = plan.writes.filter((w): w is Extract<WriteOp, { kind: "archive-local" }> => w.kind === "archive-local");
  for (let i = 0; i < archives.length; i++) {
    const op = archives[i];
    try {
      const ref = await ports.archiveLocal(op.space, op.id, op.reason);
      if (ref && op.space === "quickNotes") (result.quickArchives ??= new Map()).set(op.id, ref);
    }
    catch (error) {
      throw new Error("同步暂停，本地版本归档失败: " + op.space + ":" + op.id, { cause: error });
    }
    opts.onProgress?.({ phase: "archives", done: i + 1, total: archives.length, bytes: 0 });
  }

  // 2) 声明读取：只取回 + 校验 hash（差集留 E2-1b）。
  const declReads = plan.reads.filter((r): r is Extract<ReadOp, { kind: "declaration" }> => r.kind === "declaration");
  if (declReads.length > 0) {
    const declarations = new Array<ApplyResult["declarations"][number] | undefined>(declReads.length);
    const declRun = await runTransferPipeline(declReads, downloadConcurrency, async (r, index) => {
      const bytes = await ports.getRemote(declarationKey(r.space, r.id, r.declHash, r.objectVersion));
      if (!bytes) {
        warn({ code: "remote_incomplete", space: r.space, id: r.id, detail: "资产声明缺失: " + r.declHash });
        return 0;
      }
      const decl: AssetDeclaration = validateAssetDeclaration(JSON.parse(new TextDecoder().decode(bytes)));
      if (declarationHashOf(decl) !== r.declHash) {
        warn({ code: "hash_mismatch", space: r.space, id: r.id, detail: "声明 hash 不符: " + r.declHash });
        return 0;
      }
      declarations[index] = { space: r.space, id: r.id, declHash: r.declHash, assets: decl.assets, ...(r.objectVersion ? { objectVersion: r.objectVersion } : {}) };
      return bytes.length;
    }, { phase: "declarations" });
    for (const e of declRun.errors) {
      const item = declReads[e.index];
      result.errors.push({ op: "declaration", detail: item ? item.space + ":" + item.id : undefined, error: e.error });
    }
    for (const declaration of declarations) if (declaration) result.declarations.push(declaration);
    const applyRemoteKeys = new Set(plan.writes.filter((w) => w.kind === "apply-remote").map((w) => w.space + ":" + w.id));
    for (let i = 0; i < declReads.length; i += 1) {
      const read = declReads[i]!;
      if (declarations[i] || !applyRemoteKeys.has(read.space + ":" + read.id)) continue;
      (result.failedDeclarations ??= []).push({ space: read.space, id: read.id });
    }
  }

  // 3) 正文下载：get → 校验 → 落盘。261215：正文分批下载（小库约 8 批、大库每批 100 篇），
  // 每批回调 onBodiesBatch，让 UI 在附件（首拉 99% 字节）还没开始前就边下边显示文档/小记正文。
  // 261215：小记是独立区域、数量少、展示价值高 ⇒ 正文批次优先下小记；首块通常就是全部小记，
  // 下载完这一批就能在首页看到小记，不必等几十篇文档。
  const bodyReads = plan.reads
    .filter((r): r is Extract<ReadOp, { kind: "body" }> => r.kind === "body")
    .toSorted((a, b) => (a.space === "quickNotes" ? 0 : 1) - (b.space === "quickNotes" ? 0 : 1));
  const totalBodies = bodyReads.length;
  const bodyChunk = Math.max(20, Math.min(100, Math.ceil(totalBodies / 8) || 100));
  const quickBodyCount = bodyReads.filter((r) => r.space === "quickNotes").length;
  let bodyOffset = 0;
  let bodyBytesOffset = 0;
  const bodyWorker = async (r: Extract<ReadOp, { kind: "body" }>) => {
    const key = bodyKey(r.space, r.id, r.hash, r.objectVersion);
    const bytes = await ports.getRemote(key);
    if (!bytes) {
      warn({ code: "remote_incomplete", space: r.space, id: r.id, detail: "缺正文: " + r.id });
      result.entries.push({ space: r.space, id: r.id, bodyHash: r.hash, status: "skipped-remote-missing" });
      return 0;
    }
    if (verify && sha256Hex(bytes) !== r.hash) {
      warn({ code: "hash_mismatch", space: r.space, id: r.id, detail: "正文 sha256 与索引不符: " + r.hash });
      result.entries.push({ space: r.space, id: r.id, bodyHash: r.hash, status: "skipped-hash-mismatch" });
      return 0;
    }
    await ports.writeLocalBody(r.space, r.id, bytes);
    if (r.space === "lake") result.downloaded.documents += 1; else result.downloaded.quickNotes += 1;
    result.downloaded.bytes += bytes.length;
    result.entries.push({ space: r.space, id: r.id, bodyHash: r.hash, status: "applied" });
    return bytes.length;
  };
  for (let start = 0; start < bodyReads.length; ) {
    // 小记先单独成批（直到小记全部下完），下一批才开始文档：首个 partial 只含小记，
    // 用户不需要等任何文档正文就能看到独立的小记区域。
    const quickRemaining = Math.max(0, quickBodyCount - bodyOffset);
    const chunkSize = quickRemaining > 0 ? Math.min(bodyChunk, quickRemaining) : bodyChunk;
    const chunk = bodyReads.slice(start, start + chunkSize);
    const readRun = await runTransferPipeline(chunk, downloadConcurrency, bodyWorker, {
      phase: "bodies",
      offsetDone: bodyOffset,
      offsetBytes: bodyBytesOffset,
      totalOverride: totalBodies,
      onProgress: (p) => opts.onProgress?.({ phase: "reads", done: p.done, total: p.total, bytes: p.bytesDone }),
    });
    for (const e of readRun.errors) {
      const item = chunk[e.index];
      // 单对象 GET 失败必须同时留「结构化警告」：只进 errors 的话 UI/诊断看不到"少了一篇"。
      if (item) {
        warn({ code: "remote_incomplete", space: item.space, id: item.id, detail: "正文下载失败: " + (e.error instanceof Error ? e.error.message : String(e.error)) });
        // 抛错（网络/写盘失败）的条目也必须落成「未应用」：上层据此保留本地条目、推迟基线，
        // 否则下一轮会把本地旧字节误判成新编辑（或用远端 hash 顶掉本地行）。
        result.entries.push({ space: item.space, id: item.id, bodyHash: item.hash, status: "failed" });
      }
      result.errors.push({ op: "read", detail: item ? item.space + ":" + item.id : undefined, error: e.error });
    }
    bodyBytesOffset += readRun.bytes;
    bodyOffset += chunk.length;
    start += chunk.length;
    await opts.onBodiesBatch?.(result);
  }
  if (bodyReads.length === 0) await opts.onBodiesBatch?.(result);

  // 4) 正文上传：读本地字节 → 复算 sha256 → 与计划 hash 一致才 PUT（绝不把字节错配到内容地址）。
  const puts = plan.transfers.filter((t) => t.op === "put" && t.kind === "body");
  const putRun = await runTransferPipeline(puts, uploadConcurrency, async (t) => {
    const bytes = await ports.readLocalBody(t.space, t.id);
    if (!bytes) {
      // 数据安全：缺正文 ≠ 用户删了内容。跳过上传并让 Commit 回退到远端旧版本。
      warn({ code: "local_body_missing", space: t.space, id: t.id });
      result.failedUploads.push({ space: t.space, id: t.id });
      return 0;
    }
    const hash = sha256Hex(bytes);
    if (hash !== t.hash) {
      warn({ code: "hash_mismatch", space: t.space, id: t.id, detail: "本地正文与计划 hash 不符: " + t.hash });
      result.failedUploads.push({ space: t.space, id: t.id });
      return 0;
    }
    await ports.putRemote(t.key, bytes);
    if (t.space === "lake") result.uploaded.documents += 1; else result.uploaded.quickNotes += 1;
    result.uploaded.bytes += bytes.length;
    return bytes.length;
  }, { phase: "uploads", onProgress: (p) => opts.onProgress?.({ phase: "uploads", done: p.done, total: p.total, bytes: p.bytesDone }) });
  for (const e of putRun.errors) {
    const item = puts[e.index];
    if (item) result.failedUploads.push({ space: item.space, id: item.id });
    result.errors.push({ op: "upload", detail: item ? item.space + ":" + item.id : undefined, error: e.error });
  }

  // 5) 对象删除：只有 plan 明确的用户语义（user-purge）才删远端/本地。
  // 261113（P2 #10）：默认在 Apply 段执行；**增量轮**传 deferUserPurgeDeletes=true 改到发布成功之后
  // （AGENTS §12.2「先发布后清理」）：旧顺序在 commit 前就删对象 ⇒ 发布重试/失败时云端索引仍引用已删对象
  // （小记共享 hash 时后果更重）。首传（initialRound）不涉及 user-purge，保持旧顺序。
  if (opts.deferUserPurgeDeletes) return result;
  const prefixes = plan.deletes.flatMap((d) => d.prefixes ?? []);
  const keys = plan.deletes.flatMap((d) => d.keys ?? []);
  try {
    for (const prefix of prefixes) result.deletedObjects += await ports.deleteRemotePrefix(prefix);
    if (keys.length > 0) { await ports.deleteRemoteKeys(keys); result.deletedObjects += keys.length; }
  } catch (error) { result.errors.push({ op: "delete", detail: prefixes.concat(keys).join(","), error }); }
  for (let i = 0; i < plan.deletes.length; i++) {
    const d = plan.deletes[i];
    try { await ports.deleteLocalBody(d.space, d.id); }
    catch (error) { result.errors.push({ op: "delete-local", detail: d.space + ":" + d.id, error }); }
    opts.onProgress?.({ phase: "deletes", done: i + 1, total: plan.deletes.length, bytes: 0 });
  }

  return result;
}
