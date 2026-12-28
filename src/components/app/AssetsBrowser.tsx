/**
 * 设置 · 资源 —— 未引用资源浏览器。
 * **布局复刻思源资产页，样式仍走我们自己的设计系统**（用户 261006 定稿）。
 *
 * 单栏、上下分区：
 *   · 上半 = 操作 + 列表（吃满剩余高度、内容多了自己滚）：四个大页签（可删 / 历史保护 / 缺失 / 缺正文）、
 *     类型筛选、全选 + 清理选中、按文档分组的列表（行内动作：复制路径 / 在文件夹中显示 / 删除）。
 *   · 下半 = 固定 1/3 高的**纯预览**：只有内容（图片 / PDF / 视频 / 音频），不放文字、不放按钮。
 *
 * 预览不经 IPC / base64，直接用本地资源服务器直链（electron/assetServer.ts）：
 * 图片走 ?w=1024 档位，音视频与 PDF 用原图（服务端支持 Range）。
 * "缺失"是**一等分类**（登记还在、磁盘文件已不在）：由主进程 listRemovedAssets 的 fileMissing 给出，
 * 不靠前端图片 onError 猜——后者对非图片类型根本不触发。
 * "缺正文"（261023）= 文档的 .lake 被手动删除：按可恢复性分三组（可云恢复 / 仅历史 / 无备份），
 * 行内处置 = 从云端拉回 / 恢复最新历史 / 彻底删除（移入回收站后 purge，写墓碑）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CloudDownload, Copy, FileText, FolderOpen, History, Image as ImageIcon, Paperclip, RefreshCw, StickyNote, Trash } from "lucide-react";
import { escapeId } from "../../lib/cssEscape";
import { native } from "../../lib/native";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { formatBytes } from "../../lib/formatBytes";
import type { MissingBodyDoc, MissingQuickNoteDoc } from "../../core/missingBody";
import { localAssetDisplaySrcFor } from "../../lib/assetPort";
import { fileKindOf, type AssetFileKind } from "../../core/assetNaming";
import { formatYmd } from "../../core/dateFormat";
import { FileKindIcon } from "../../features/bitable/FileKindIcon";
import { NativeDialog } from "../ui/Overlay";
import { Tooltip } from "../ui/Tooltip";
import { SplitPane } from "../ui/SplitPane";
import { AdaptiveSelect } from "../ui/AdaptiveSelect";
import { useHiddenDesktopSpaces } from "../../hooks/useHiddenDesktopSpaces";
import { useAsyncResource } from "../../hooks/useAsyncResource";
import { useSettledWorkspaceRevision } from "../../hooks/workspaceRevision";

/** 全局「被移除资源」条目（与主进程 listRemovedAssets 的返回一致）。 */
export interface RemovedAsset {
  noteId: string;
  filename: string;
  status: "orphan" | "history";
  orphanId?: number;
  size: number;
  mimeType: string;
  noteTitle?: string;
  noteState?: "active" | "trash" | "missing";
  detectedAt?: string;
  fileMissing?: boolean;
  /** 261228：所属文档正文缺失 ⇒ 引用集不可判定，只读保护、不可清理。 */
  bodyMissing?: boolean;
  /** 261214：资源所属空间。缺省 = 文档 note-assets；"quickNotes" = 小记 quick-assets。 */
  space?: "quickNotes";
  /** 261214：所属条目最近变更时间（分组倒序用）与空间（文档 / 日记）。 */
  noteUpdatedAt?: string;
  noteSpace?: "doc" | "diary" | "quick";
}

export type AssetKindBucket = "image" | "media" | "doc" | "other";
export type AssetPreviewKind = "image" | "video" | "audio" | "pdf" | "none";

/** 类型筛选桶（扩展名口径走 core 的单一事实源 fileKindOf）。 */
export function assetKindBucket(kind: AssetFileKind): AssetKindBucket {
  if (kind === "image") return "image";
  if (kind === "video" || kind === "audio") return "media";
  if (kind === "pdf" || kind === "doc" || kind === "sheet" || kind === "slide" || kind === "text" || kind === "code") return "doc";
  return "other";
}

/** 能内嵌预览的类型：优先看 MIME（更准），回落扩展名。 */
export function assetPreviewKind(item: Pick<RemovedAsset, "filename" | "mimeType">): AssetPreviewKind {
  const mime = item.mimeType ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime === "application/pdf") return "pdf";
  const kind = fileKindOf(item.filename);
  if (kind === "image") return "image";
  if (kind === "video") return "video";
  if (kind === "audio") return "audio";
  if (kind === "pdf") return "pdf";
  return "none";
}

const KIND_OPTIONS = [
  { value: "all", label: "全部类型" },
  { value: "image", label: "图片" },
  { value: "media", label: "视频 / 音频" },
  { value: "doc", label: "文档" },
  { value: "other", label: "其他" },
];

const keyOf = (item: Pick<RemovedAsset, "noteId" | "filename">): string => item.noteId + "/" + item.filename;
/** 261214：资源来源（文档 / 日记 / 小记）。 */
const sourceOf = (item: Pick<RemovedAsset, "noteSpace" | "space">): "doc" | "diary" | "quick" =>
  item.noteSpace ?? (item.space === "quickNotes" ? "quick" : "doc");

type StatusFilter = "orphan" | "history" | "missing" | "body" | "qbody";

/** 纯预览台：只有内容，不放文字与按钮（思源式下半区）。 */
function AssetStage({ item, broken, onBroken }: { item: RemovedAsset | null; broken: boolean; onBroken: () => void }) {
  if (!item) return <div className="asset-browser__placeholder" aria-hidden="true"><ImageIcon size={26} /></div>;
  const preview = broken ? "none" : assetPreviewKind(item);
  if (preview === "none") return <div className="asset-browser__placeholder" aria-hidden="true"><FileKindIcon name={item.filename} size={40} /></div>;
  // 预览直链 = localAssetDisplaySrc 单一组合（D-08）：图片带 ?w=1024 档位、其余原图（null）。
  const src = localAssetDisplaySrcFor(item.space === "quickNotes" ? "quick-notes" : "note", item.noteId, item.filename, preview === "image" ? 1024 : null);
  return (
    <>
      {preview === "image" && <img src={src} alt="" decoding="async" onError={onBroken} />}
      {preview === "video" && <video src={src} controls preload="metadata" onError={onBroken} />}
      {preview === "audio" && <audio src={src} controls preload="metadata" onError={onBroken} />}
      {preview === "pdf" && <iframe src={src} title={item.filename} onError={onBroken} />}
    </>
  );
}

const BODY_RECOVERY_LABEL: Record<MissingBodyDoc["recovery"], string> = {
  cloud: "可云恢复",
  history: "仅历史",
  none: "无备份",
};
const BODY_RECOVERY_GROUP_LABEL: Record<MissingBodyDoc["recovery"], string> = {
  cloud: "可从云端恢复",
  history: "仅能恢复历史版本",
  none: "无法恢复（只能删除）",
};
const QUICK_RECOVERY_LABEL: Record<MissingQuickNoteDoc["recovery"], string> = {
  cloud: "可云恢复",
  text: "仅缓存文本",
  none: "无备份",
};
const QUICK_RECOVERY_GROUP_LABEL: Record<MissingQuickNoteDoc["recovery"], string> = {
  cloud: "可从云端恢复",
  text: "仅能用搜索缓存恢复纯文本",
  none: "无法恢复（只能删除）",
};
const QUICK_RECOVERY_BADGE: Record<MissingQuickNoteDoc["recovery"], string> = {
  cloud: "badge--accent",
  text: "badge--warn",
  none: "badge--error",
};

function quickRestoreFailureText(reason: "cloud-off" | "no-cloud-config" | "not-in-cloud" | "object-missing" | "hash-mismatch" | "invalid-content"): string {
  switch (reason) {
    case "no-cloud-config": return "没有配置 S3（无法从云端恢复）。";
    case "cloud-off": return "云同步已关闭（应用不会联网），无法从云端恢复。";
    case "not-in-cloud": return "云端没有这条小记（可能已被云端回收）。";
    case "object-missing": return "云端记录里有这条小记，但正文文件已丢失。";
    case "hash-mismatch": return "云端正文校验不通过（hash 不符），已放弃。";
    case "invalid-content": return "云端正文格式无效，已放弃。";
  }
}
const BODY_RECOVERY_BADGE: Record<MissingBodyDoc["recovery"], string> = {
  cloud: "badge--accent",
  history: "badge--warn",
  none: "badge--error",
};

function bodyRestoreFailureText(reason: "cloud-off" | "no-cloud-config" | "not-in-cloud" | "object-missing" | "hash-mismatch"): string {
  switch (reason) {
    case "no-cloud-config": return "没有配置 S3（无法从云端恢复）。";
    case "cloud-off": return "云同步已关闭（应用不会联网），无法从云端恢复。";
    case "not-in-cloud": return "云端没有这篇文档（可能已被云端回收）。";
    case "object-missing": return "云端记录里有这篇文档，但正文文件已丢失。";
    case "hash-mismatch": return "云端正文校验不通过（hash 不符），已放弃，未写入本地。";
  }
}

/** 261228：资源页操作反馈只短暂展示（用户截图「已删除 5 个未引用资源」一直留在页面上）。 */
const RESOURCE_MESSAGE_MS = 4000;

/** 261228：三个独立读流的初始值（必须稳定引用；hook 在 key 变化时回到它们）。 */
const EMPTY_REMOVED_ASSETS: RemovedAsset[] = [];
const EMPTY_MISSING_BODIES: MissingBodyDoc[] = [];
const EMPTY_MISSING_QUICK_NOTES: MissingQuickNoteDoc[] = [];

export function AssetsBrowser({ active, onDataChanged, onDocumentRestored }: {
  active: boolean;
  onDataChanged?: () => void;
  /** 261228：缺正文文档从云端/历史恢复后，由宿主重载树/摘要与已打开标签（与 HistoryPanel.onRestored 同源）。 */
  onDocumentRestored?: (noteId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusFilter>("orphan");
  const [kind, setKind] = useState<string>("all");
  /** 261214：来源页签（文档 / 日记 / 小记）——资源页按空间分开，更直观。 */
  const [source, setSource] = useState<"doc" | "diary" | "quick">("doc");
  const hiddenSpaces = useHiddenDesktopSpaces();
  const diaryVisible = hiddenSpaces.isVisible("diary");
  // 日记空间关闭时若正停在「日记」页签 ⇒ 回落到「文档」（页签已不展示）。
  useEffect(() => { if (!diaryVisible && source === "diary") setSource("doc"); }, [diaryVisible, source]);
  const [pendingDelete, setPendingDelete] = useState<RemovedAsset[] | null>(null);
  /** 预览媒体的 onError 兜底（文件在列表加载后才消失等边角）：仅用于把内容换成类型图标。 */
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());

  const listRef = useRef<HTMLDivElement | null>(null);
  const allRef = useRef<HTMLInputElement | null>(null);

  // 261228：三条独立读流（主资源列表 / 缺正文文档 / 缺正文小记）——各自持有请求版本、loading、error、loaded。
  // 用统一原语而不是手写布尔：不会出现「未知显示成 0」「旧响应覆盖新列表」「失败后永远正在检查」。
  const removed = useAsyncResource(active ? () => native.listRemovedAssets() : null, [active], EMPTY_REMOVED_ASSETS);
  const bodies = useAsyncResource(active ? () => native.listMissingBodies() : null, [active], EMPTY_MISSING_BODIES);
  const quick = useAsyncResource(active ? () => native.listMissingQuickNotes() : null, [active], EMPTY_MISSING_QUICK_NOTES);
  const items = removed.data;
  const missingBodies = bodies.data;
  const missingQuickNotes = quick.data;
  const refreshAll = useCallback(async () => {
    await Promise.all([removed.reload(), bodies.reload(), quick.reload()]);
  }, [removed.reload, bodies.reload, quick.reload]);
  // 261228：同步完成 / 其它窗口或定时器改数据 ⇒ 只重拉（保留当前数据，不清空）；短时间多次由 settled 版本合并。
  const settledRevision = useSettledWorkspaceRevision();
  const revisionSeenRef = useRef(settledRevision);
  useEffect(() => {
    if (revisionSeenRef.current === settledRevision) return;
    revisionSeenRef.current = settledRevision;
    if (!active) return;
    void refreshAll();
  }, [settledRevision, active, refreshAll]);

  // ---- 缺正文（261023）：文档的 .lake 被手动删除后，在这里集中处置（云恢复 / 历史恢复 / 彻底删除） ----
  const [bodyBusy, setBodyBusy] = useState<string | null>(null);
  const [bodyMsg, setBodyMsg] = useState<string | null>(null);
  const [pendingPurge, setPendingPurge] = useState<MissingBodyDoc | null>(null);
  // ---- 缺正文小记（261023）：小记没有历史快照，只有 云端镜像 / 搜索缓存纯文本 两条恢复路径 ----
  const [quickBusy, setQuickBusy] = useState<string | null>(null);
  const [quickMsg, setQuickMsg] = useState<string | null>(null);
  const [pendingPurgeQuick, setPendingPurgeQuick] = useState<MissingQuickNoteDoc | null>(null);

  // 261228：操作结果（删除/复制/恢复的结果或错误）只展示 4s，随后自动收起；再次操作会重新计时。
  useEffect(() => {
    if (!msg) return;
    const timer = window.setTimeout(() => setMsg(null), RESOURCE_MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [msg]);
  useEffect(() => {
    if (!bodyMsg) return;
    const timer = window.setTimeout(() => setBodyMsg(null), RESOURCE_MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [bodyMsg]);
  useEffect(() => {
    if (!quickMsg) return;
    const timer = window.setTimeout(() => setQuickMsg(null), RESOURCE_MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [quickMsg]);


  const restoreQuickFromCloud = useCallback(async (doc: MissingQuickNoteDoc) => {
    setQuickBusy(doc.id);
    try {
      const result = await native.restoreMissingQuickNoteFromCloud(doc.id);
      if (result.ok) setQuickMsg("已从云端恢复这条小记。");
      else setQuickMsg(quickRestoreFailureText(result.reason));
      await refreshAll();
      if (result.ok) onDataChanged?.();
    } catch (error) {
      setQuickMsg(getNativeErrorMessage(error));
    } finally {
      setQuickBusy(null);
    }
  }, [refreshAll, onDataChanged]);

  const restoreQuickFromText = useCallback(async (doc: MissingQuickNoteDoc) => {
    setQuickBusy(doc.id);
    try {
      await native.restoreMissingQuickNoteFromText(doc.id);
      setQuickMsg("已用搜索缓存重建纯文本（图片与格式丢失），恢复后为待同步状态。");
      await refreshAll();
      onDataChanged?.();
    } catch (error) {
      setQuickMsg(getNativeErrorMessage(error));
    } finally {
      setQuickBusy(null);
    }
  }, [refreshAll, onDataChanged]);

  const confirmPurgeQuick = useCallback(async () => {
    if (!pendingPurgeQuick) return;
    setQuickBusy(pendingPurgeQuick.id);
    try {
      await native.purgeMissingQuickNote(pendingPurgeQuick.id);
      setQuickMsg("已彻底删除这条小记（云端与其他设备也会同步删除）。");
      setPendingPurgeQuick(null);
      await refreshAll();
      onDataChanged?.();
    } catch (error) {
      setQuickMsg(getNativeErrorMessage(error));
    } finally {
      setQuickBusy(null);
    }
  }, [pendingPurgeQuick, refreshAll, onDataChanged]);



  const restoreBodyFromCloud = useCallback(async (doc: MissingBodyDoc) => {
    setBodyBusy(doc.id);
    try {
      const result = await native.restoreMissingBodyFromCloud(doc.id);
      if (result.ok) {
        setBodyMsg(`已从云端恢复《${result.title}》，打开该文档的标签已自动重载。`);
        await refreshAll();
        // 261228：恢复后让宿主重载树/摘要/该文档已打开标签（不能再只 refreshTree）。
        if (onDocumentRestored) onDocumentRestored(doc.id); else onDataChanged?.();
      } else {
        setBodyMsg(bodyRestoreFailureText(result.reason));
        await refreshAll();
      }
    } catch (error) {
      setBodyMsg(getNativeErrorMessage(error));
    } finally {
      setBodyBusy(null);
    }
  }, [refreshAll, onDataChanged, onDocumentRestored]);

  const restoreBodyLatestHistory = useCallback(async (doc: MissingBodyDoc) => {
    setBodyBusy(doc.id);
    try {
      const snapshots = await native.listNoteHistory(doc.id);
      const newest = snapshots.toSorted((a, b) => b.id - a.id)[0];
      if (!newest) {
        setBodyMsg("这篇文档没有可恢复的历史版本。");
      } else {
        await native.restoreHistory(newest.id);
        setBodyMsg(`已从历史版本恢复《${doc.title}》（快照 ${newest.createdAt}）。`);
        await refreshAll();
        if (onDocumentRestored) onDocumentRestored(doc.id); else onDataChanged?.();
      }
    } catch (error) {
      setBodyMsg(getNativeErrorMessage(error));
    } finally {
      setBodyBusy(null);
    }
  }, [refreshAll, onDataChanged, onDocumentRestored]);

  const confirmPurgeBody = useCallback(async () => {
    if (!pendingPurge) return;
    setBodyBusy(pendingPurge.id);
    try {
      await native.purgeMissingBody(pendingPurge.id);
      setBodyMsg(`已彻底删除《${pendingPurge.title}》（云端与其他设备也会同步删除）。`);
      setPendingPurge(null);
      await refreshAll();
      onDataChanged?.();
    } catch (error) {
      setBodyMsg(getNativeErrorMessage(error));
    } finally {
      setBodyBusy(null);
    }
  }, [pendingPurge, refreshAll, onDataChanged]);

  // 切分类/换类型 = 换上下文：右侧预览与勾选都清掉（否则会出现"预览还是上一个页签的文件"、
  // 以及"清理选中把看不见的条目也删了"——用户 261006 报的前者）。
  useEffect(() => {
    setFocus(null);
    setSelected(new Set());
  }, [status, kind, source]);

  const markBroken = useCallback((key: string) => setBroken((prev) => (prev.has(key) ? prev : new Set(prev).add(key))), []);

  const isMissing = useCallback((item: RemovedAsset) => item.fileMissing === true || broken.has(keyOf(item)), [broken]);

  const groupList = useMemo(() => {
    // ⚠️ 分组身份必须带 noteId：多篇文档会重名（"无标题文档"满地都是），只按 title|state 做 key
    // 会让 React 收到**重复 key** ⇒ 复用旧 DOM，切页签后左列表留下上一页签的行（用户 261006 报的残留）。
    const map = new Map<string, { key: string; title: string; state: string; items: RemovedAsset[] }>();
    for (const item of items) {
      const state = item.noteState ?? "active";
      const key = item.noteId + "|" + state;
      let group = map.get(key);
      if (!group) { group = { key, title: item.noteTitle ?? item.noteId, state, items: [] }; map.set(key, group); }
      group.items.push(item);
    }
    // 261214：分组按「所属文档/小记最近变更时间」倒序（最新在前），组内按发现时间倒序。
    const groupTime = (list: RemovedAsset[]) => list.reduce((max, item) => (item.noteUpdatedAt && item.noteUpdatedAt > max ? item.noteUpdatedAt : max), "");
    const groups = [...map.values()];
    for (const group of groups) group.items.sort((x, y) => (y.detectedAt ?? "").localeCompare(x.detectedAt ?? "") || x.filename.localeCompare(y.filename));
    return groups.toSorted((a, b) => groupTime(b.items).localeCompare(groupTime(a.items)) || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
  }, [items]);

  // 三个分类互斥（用户 261006：去掉「全部」，只留可删 / 历史保护 / 缺失）。
  const sourceCounts = useMemo(() => {
    const counts = { doc: 0, diary: 0, quick: 0 };
    for (const item of items) if (item.status === "orphan" && !isMissing(item)) counts[sourceOf(item)] += 1;
    return counts;
  }, [items, isMissing]);

  const counts = useMemo(() => ({
    orphan: items.filter((item) => item.status === "orphan" && !isMissing(item)).length,
    history: items.filter((item) => item.status === "history" && !isMissing(item)).length,
    missing: items.filter((item) => isMissing(item)).length,
  }), [items, isMissing]);

  const filtered = useMemo(() => {
    const inStatus = (item: RemovedAsset) => {
      if (status === "missing") return isMissing(item);
      if (status === "history") return item.status === "history" && !isMissing(item);
      return item.status === "orphan" && !isMissing(item);
    };
    return items.filter((item) => inStatus(item)
      // 来源页签只用于「可删」；其它分类（历史/缺失/缺正文/缺小记）不按来源裁剪。
      && (status !== "orphan" || sourceOf(item) === source)
      && (kind === "all" || assetKindBucket(fileKindOf(item.filename)) === kind));
  }, [items, status, kind, source, isMissing]);

  const groups = useMemo(() => {
    const visible = new Set(filtered.map(keyOf));
    return groupList
      .map((group) => ({ ...group, items: group.items.filter((item) => visible.has(keyOf(item))) }))
      .filter((group) => group.items.length > 0);
  }, [groupList, filtered]);

  const visibleItems = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const selectableItems = useMemo(() => filtered.filter((item) => item.orphanId != null), [filtered]);
  // 只保留当前可见且可选的条目：隐藏来源/被筛掉的项不能被「清理选中」带走（261228 审计 P0）。
  const selectedItems = useMemo(() => selectableItems.filter((item) => selected.has(keyOf(item))), [selectableItems, selected]);
  const selectedBytes = selectedItems.reduce((sum, item) => sum + (item.size || 0), 0);
  const totalBytes = items.reduce((sum, item) => sum + (item.size || 0), 0);
  const focusItem = items.find((item) => keyOf(item) === focus) ?? null;
  const focusKey = focusItem ? keyOf(focusItem) : null;

  // 可见集合变化（来源/类型/分类/数据刷新）后，勾选与预览焦点只保留仍在当前列表里的项。
  useEffect(() => {
    const alive = new Set(selectableItems.map(keyOf));
    setSelected((prev) => {
      const next = new Set([...prev].filter((key) => alive.has(key)));
      return next.size === prev.size ? prev : next;
    });
  }, [selectableItems]);
  useEffect(() => {
    const visible = new Set(visibleItems.map(keyOf));
    setFocus((prev) => (prev && visible.has(prev) ? prev : null));
  }, [visibleItems]);

  useEffect(() => {
    const el = allRef.current;
    if (el) el.indeterminate = selected.size > 0 && selected.size < selectableItems.length;
  }, [selected, selectableItems.length]);

  const toggleSelect = (item: RemovedAsset) => {
    if (item.orphanId == null) return;
    const key = keyOf(item);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelected((prev) => (prev.size >= selectableItems.length && selectableItems.length > 0)
      ? new Set()
      : new Set(selectableItems.map(keyOf)));
  };

  const moveFocus = (step: 1 | -1) => {
    if (visibleItems.length === 0) return;
    const index = visibleItems.findIndex((item) => keyOf(item) === focus);
    const next = index < 0
      ? (step === 1 ? visibleItems[0] : visibleItems[visibleItems.length - 1])
      : visibleItems[Math.min(visibleItems.length - 1, Math.max(0, index + step))];
    if (!next) return;
    const key = keyOf(next);
    setFocus(key);
    listRef.current?.querySelector<HTMLElement>(`[data-asset-key="${escapeId(key)}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const copyPath = async (item: RemovedAsset) => {
    try { setMsg("已复制路径：" + await native.copyAssetPath(item.noteId, item.filename, item.space)); }
    catch (error) { setMsg(getNativeErrorMessage(error)); }
  };

  const openFolder = async (item: RemovedAsset) => {
    try { await native.showAttachmentInFolder(item.noteId, item.filename, item.space); }
    catch (error) { setMsg(getNativeErrorMessage(error)); }
  };

  const confirmDelete = async () => {
    const targets = pendingDelete ?? [];
    if (targets.length === 0) return;
    setBusy(true);
    setMsg(null);
    let deleted = 0;
    let freed = 0;
    let kept = 0;
    for (const item of targets) {
      if (item.orphanId == null && item.space !== "quickNotes") { kept++; continue; }
      try {
        const result = await native.deleteOrphanAsset(
          item.space === "quickNotes"
            ? { space: "quickNotes", noteId: item.noteId, filename: item.filename }
            : item.orphanId!,
        );
        if (result.deleted) { deleted++; freed += result.freedBytes; } else kept++;
      } catch { kept++; }
    }
    setPendingDelete(null);
    setSelected(new Set());
    setFocus(null);
    await refreshAll();
    setMsg(`已删除 ${deleted} 个未引用资源（释放 ${formatBytes(freed)}）${kept > 0 ? `，${kept} 个仍被引用或删除失败，已保留` : ""}`);
    setBusy(false);
  };

  // 261228：未知/加载中/初始失败一律不给数字（页签显示 …）；只有当前读流 loaded 且不在 loading 才显示真实计数。
  const itemsReady = removed.loaded && removed.status !== "loading";
  const itemsWaiting = removed.status === "loading" || (!removed.loaded && !removed.error);
  const bodiesReady = bodies.loaded && bodies.status !== "loading";
  const bodiesWaiting = bodies.status === "loading" || (!bodies.loaded && !bodies.error);
  const quickReady = quick.loaded && quick.status !== "loading";
  const quickWaiting = quick.status === "loading" || (!quick.loaded && !quick.error);

  const STATUS_TABS: Array<{ id: StatusFilter; label: string; count: number | null }> = [
    { id: "orphan", label: "可删", count: itemsReady ? counts.orphan : null },
    { id: "history", label: "历史保护", count: itemsReady ? counts.history : null },
    { id: "missing", label: "缺失", count: itemsReady ? counts.missing : null },
    // 261023：文档正文被手动删除（.lake 不在）单独成一类 —— 可云恢复 / 仅历史 / 只能删除。
    // 未扫描完前不显示数字（不让"0"误导成"没有缺失"）。
    { id: "body", label: "缺正文", count: bodiesReady ? missingBodies.length : null },
    // 261023：小记的正文文件缺失（无历史快照）。
    { id: "qbody", label: "缺小记", count: quickReady ? missingQuickNotes.length : null },
  ];

  // 261214：顺序 = 文档 / 小记 / 日记；日记空间关闭时该页签不展示（数据仍保留，只是入口不显示）。
  const SOURCE_TABS = ([
    { id: "doc", label: "文档" },
    { id: "quick", label: "小记" },
    { id: "diary", label: "日记" },
  ] as const).filter((tab) => tab.id !== "diary" || hiddenSpaces.isVisible("diary"));

  const pendingBytes = (pendingDelete ?? []).reduce((sum, item) => sum + (item.size || 0), 0);

  // 非当前空间时不渲染：空间视图是 keep-alive 的，若隐藏视图里仍挂着整块 pane，
  // 每个页面的 DOM 都会多出这几十个元素（快照里表现为**所有态**一起漂）。
  // 组件本身不卸载（勾选/焦点仍在），与 TrashPanel 的 `if (!open) return null` 同口径。
  if (!active) return null;

  return (
    // 与回收站同构的整页 pane（用户 261006：资源提到和回收站一级，套回收站样式）
    <section className="resources-space-pane" role="region" aria-label="资源">
      {/* 操作区：横向页签走 kit 的 .ln-tabs（与回收站/历史面板同一原语）+ 类型筛选 */}
      <div className="asset-browser__status">
        <div className="ln-tabs">
          <div className="ln-tabs__track" role="tablist" aria-label="资源分类">
            {STATUS_TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={status === tab.id}
                className={`ln-tabs__item${status === tab.id ? " is-active" : ""}`}
                onClick={() => setStatus(tab.id)}>
                {tab.label}<span className="ln-tabs__count">{tab.count ?? "…"}</span>
              </button>
            ))}
          </div>
        </div>
        <span className="ln-spacer" />
        {/* 261116 用户裁决「做吧，都做」：闭态方向键会逐档触发写盘，属该设置项既有语义（逐档重新筛选已接受）。 */}
        {status !== "body" && <AdaptiveSelect label="资源类型" value={kind} options={KIND_OPTIONS} onChange={setKind} className="asset-browser__kind" />}
      </div>
      {/* 261214：来源是「可删」的下级维度 ⇒ 单独一行放在分类页签下面（不与主分类并列）。 */}
      {status === "orphan" && (
        <div className="asset-browser__source" role="tablist" aria-label="资源来源">
          <div className="ln-tabs">
            <div className="ln-tabs__track">
              {SOURCE_TABS.map((tab) => (
                <button key={tab.id} type="button" role="tab" aria-selected={source === tab.id}
                  className={"ln-tabs__item" + (source === tab.id ? " is-active" : "")}
                  onClick={() => setSource(tab.id)}>
                  {tab.label}<span className="ln-tabs__count">{itemsReady ? sourceCounts[tab.id] : "…"}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {status === "qbody" ? (
        <div className="asset-browser__toolbar">
          <span className="asset-browser__summary">
            {quickReady
              ? <>共 {missingQuickNotes.length} 条缺正文小记。缺正文小记不走历史快照恢复：能云恢复的优先云恢复，否则只能用搜索缓存重建纯文本</>
              : quick.error ? "读取缺正文小记失败，见下方提示后重试。" : "正在检查小记文件…"}
          </span>
          <span className="ln-spacer" />
          <Tooltip label="重新检查小记文件"><button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="刷新" onClick={() => void quick.reload()}><RefreshCw size={14} /></button></Tooltip>
        </div>
      ) : status === "body" ? (
        <div className="asset-browser__toolbar">
          <span className="asset-browser__summary">
            {bodiesReady
              ? <>共 {missingBodies.length} 篇缺正文文档。云恢复需联网（关闭云同步的库不会显示为可恢复）</>
              : bodies.error ? "读取缺正文文档失败，见下方提示后重试。" : "正在检查正文文件…"}
          </span>
          <span className="ln-spacer" />
          <Tooltip label="重新检查正文文件"><button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="刷新" onClick={() => void bodies.reload()}><RefreshCw size={14} /></button></Tooltip>
        </div>
      ) : (
        <div className="asset-browser__toolbar">
          <label className="asset-browser__all">
            <input ref={allRef} type="checkbox" checked={selectableItems.length > 0 && selected.size >= selectableItems.length} onChange={toggleSelectAll} aria-label="全选可删资源" />
            <span>全选可删（{itemsReady ? selectableItems.length : "…"}）</span>
          </label>
          <span className="ln-spacer" />
          <span className="asset-browser__summary">
            {selected.size > 0 && <strong>{selected.size} 个，{formatBytes(selectedBytes)}　</strong>}
            {itemsReady ? <>共 {items.length} 个，{formatBytes(totalBytes)}，{groupList.length} 篇文档</> : removed.error ? "读取资源失败。" : "正在读取资源…"}
          </span>
          <Tooltip label="刷新"><button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="刷新" onClick={() => void removed.reload()}><RefreshCw size={14} /></button></Tooltip>
          <button className="ln-btn ln-btn--secondary ln-btn--danger-text" disabled={busy || selected.size === 0} onClick={() => setPendingDelete(selectedItems)}>
            {busy ? "清理中…" : "清理选中" + (selected.size > 0 ? "（" + selected.size + "）" : "")}
          </button>
        </div>
      )}

      {msg && <div className="asset-browser__msg" role="status">{msg}</div>}
      {status === "body" && bodyMsg && <div className="asset-browser__msg" role="status">{bodyMsg}</div>}
      {status === "qbody" && quickMsg && <div className="asset-browser__msg" role="status">{quickMsg}</div>}
      {/* 261228：读流失败是持久错误（不随操作提示 4s 收起），带重试；页面不再显示假空态。 */}
      {status === "qbody" && quick.error && (
        <div className="asset-browser__msg" role="alert">
          <span>读取缺正文小记失败：{quick.error}</span>
          <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => void quick.reload()}>重试</button>
        </div>
      )}
      {status === "body" && bodies.error && (
        <div className="asset-browser__msg" role="alert">
          <span>读取缺正文文档失败：{bodies.error}</span>
          <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => void bodies.reload()}>重试</button>
        </div>
      )}
      {status !== "qbody" && status !== "body" && removed.error && (
        <div className="asset-browser__msg" role="alert">
          <span>读取资源失败：{removed.error}</span>
          <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => void removed.reload()}>重试</button>
        </div>
      )}

      {status === "qbody" ? (
        quickWaiting ? (
          <div className="ln-empty"><strong>正在检查小记文件…</strong></div>
        ) : !quick.loaded && quick.error ? null : missingQuickNotes.length === 0 ? (
          quick.error ? null : <div className="ln-empty"><strong>没有缺失正文的小记</strong><small>当前所有小记的正文文件都在。</small></div>
        ) : (
          <div className="asset-browser__list ln-list-panel">
            {(["cloud", "text", "none"] as const).map((recovery) => {
              const docs = missingQuickNotes.filter((doc) => doc.recovery === recovery);
              if (docs.length === 0) return null;
              return (
                <div className="asset-browser__group" key={recovery}>
                  <div className="asset-browser__grouptitle">
                    <StickyNote size={13} />
                    <span>{QUICK_RECOVERY_GROUP_LABEL[recovery]}</span>
                    <span className="asset-browser__gcount">{docs.length} 条</span>
                  </div>
                  {docs.map((doc) => (
                    <div className="ln-row asset-browser__row" key={doc.id}>
                      <span className="ln-row__icon asset-browser__thumb"><StickyNote size={18} /></span>
                      <span className="ln-row__title" title={doc.previewText}>{doc.previewText || "小记"}</span>
                      <span className={"badge " + QUICK_RECOVERY_BADGE[doc.recovery]}>{QUICK_RECOVERY_LABEL[doc.recovery]}</span>
                      <span className="asset-browser__size">{doc.imageCount > 0 ? doc.imageCount + " 张图， " : ""}{doc.updatedAt ? formatYmd(new Date(doc.updatedAt)) : ""}</span>
                      <span className="ln-row__actions asset-browser__acts">
                        <Tooltip label={doc.recovery === "cloud" ? "从云端拉回这条小记（需联网）" : "没有可用的云端依据（未配置/未同步过）"}><button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="从云端恢复" disabled={doc.recovery !== "cloud" || quickBusy === doc.id} onClick={() => void restoreQuickFromCloud(doc)}><CloudDownload size={13} /></button></Tooltip>
                        <Tooltip label={doc.hasTextCache ? "用搜索缓存重建全文纯文本（图片/格式会丢）" : "没有搜索缓存"}><button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="用缓存重建纯文本" disabled={!doc.hasTextCache || quickBusy === doc.id} onClick={() => void restoreQuickFromText(doc)}><FileText size={13} /></button></Tooltip>
                        <Tooltip label="彻底删除（写墓碑，云端下架且不会复活）"><button type="button" className="ln-iconbtn ln-iconbtn--compact ln-iconbtn--danger" aria-label="彻底删除" disabled={quickBusy === doc.id} onClick={() => setPendingPurgeQuick(doc)}><Trash size={13} /></button></Tooltip>
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )
      ) : status === "body" ? (
        bodiesWaiting ? (
          <div className="ln-empty"><strong>正在检查正文文件…</strong></div>
        ) : !bodies.loaded && bodies.error ? null : missingBodies.length === 0 ? (
          bodies.error ? null : <div className="ln-empty"><strong>没有缺失正文的文档</strong><small>当前所有文档的正文文件都在。</small></div>
        ) : (
          <div className="asset-browser__list ln-list-panel">
            {(["cloud", "history", "none"] as const).map((recovery) => {
              const docs = missingBodies.filter((doc) => doc.recovery === recovery);
              if (docs.length === 0) return null;
              return (
                <div className="asset-browser__group" key={recovery}>
                  <div className="asset-browser__grouptitle">
                    <FileText size={13} />
                    <span>{BODY_RECOVERY_GROUP_LABEL[recovery]}</span>
                    <span className="asset-browser__gcount">{docs.length} 篇</span>
                  </div>
                  {docs.map((doc) => (
                    <div className="ln-row asset-browser__row" key={doc.id}>
                      <span className="ln-row__icon asset-browser__thumb"><FileText size={18} /></span>
                      <span className="ln-row__title" title={doc.title}>{doc.title}</span>
                      <span className={"badge " + BODY_RECOVERY_BADGE[doc.recovery]}>{BODY_RECOVERY_LABEL[doc.recovery]}{doc.historyCount > 0 ? "（历史 " + doc.historyCount + " 份）" : ""}</span>
                      <span className="asset-browser__size">{doc.updatedAt ? formatYmd(new Date(doc.updatedAt)) : ""}</span>
                      <span className="ln-row__actions asset-browser__acts">
                        <Tooltip label={doc.recovery === "cloud" ? "从云端拉回正文（需联网）" : "没有可用的云端依据（未配置/未同步过）"}><button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="从云端恢复" disabled={doc.recovery !== "cloud" || bodyBusy === doc.id} onClick={() => void restoreBodyFromCloud(doc)}><CloudDownload size={13} /></button></Tooltip>
                        <Tooltip label={doc.historyCount > 0 ? "从最新历史版本恢复（" + doc.historyCount + " 个快照）" : "没有历史快照"}><button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="恢复最新历史" disabled={doc.historyCount === 0 || bodyBusy === doc.id} onClick={() => void restoreBodyLatestHistory(doc)}><History size={13} /></button></Tooltip>
                        <Tooltip label="彻底删除（写墓碑，云端下架且不会复活）"><button type="button" className="ln-iconbtn ln-iconbtn--compact ln-iconbtn--danger" aria-label="彻底删除" disabled={bodyBusy === doc.id} onClick={() => setPendingPurge(doc)}><Trash size={13} /></button></Tooltip>
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )
      ) : itemsWaiting ? (
        <div className="ln-empty"><strong>正在读取资源…</strong></div>
      ) : !removed.loaded && removed.error ? null : items.length === 0 ? (
        removed.error ? null : <div className="ln-empty"><strong>没有被移除的资源文件</strong><small>当前所有本地资产都仍被正文或历史快照引用。</small></div>
      ) : (
        <>
          {/* 左 2/3 列表、右 1/3 纯预览；可左右拖动（SplitPane 原语，与回收站/历史版本同一套） */}
          <SplitPane ariaLabel="调整资源列表宽度" storageKey="resources" minRight={280}>
          <div className="asset-browser__list ln-list-panel" ref={listRef} tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); moveFocus(1); }
              else if (event.key === "ArrowUp") { event.preventDefault(); moveFocus(-1); }
            }}>
            {groups.length === 0 ? (
              <div className="ln-empty"><strong>没有匹配的资源</strong><small>换个分类或类型试试。</small></div>
            ) : groups.map((group) => (
              <div className="asset-browser__group" key={group.key}>
                <div className="asset-browser__grouptitle">
                  <Paperclip size={13} />
                  <span className="ln-ellipsis-block" title={group.title}>{group.title}</span>
                  {group.state === "trash" && <span className="badge badge--warn">回收站</span>}
                  {group.state === "missing" && <span className="badge badge--error">文档已删除</span>}
                  <span className="asset-browser__gcount">{group.items.length} 个</span>
                </div>
                {group.items.map((item) => {
                  const key = keyOf(item);
                  const isOrphan = item.orphanId != null || item.space === "quickNotes";
                  const focused = key === focus;
                  return (
                    <div key={key} data-asset-key={key}
                      className={`ln-row asset-browser__row${focused ? " is-selected" : ""}`}
                      onClick={() => { setFocus(key); listRef.current?.focus(); }}>
                      {/* label 包住勾选框：原生点击只切一次（早先是 span onClick + input onChange 各切一次 ⇒ 一次点击净零，
                          表现为"勾不上"）；外层只拦冒泡，避免顺带改预览焦点。 */}
                      <label className="asset-browser__pick" onClick={(event) => event.stopPropagation()}>
                        {isOrphan
                          ? <input type="checkbox" checked={selected.has(key)} onChange={() => toggleSelect(item)} aria-label={`选择 ${item.filename}`} />
                          : <span className="asset-browser__lock" title={item.bodyMissing ? "文档正文缺失，无法判断引用，已保留" : "被历史快照引用，不可删除"}>锁</span>}
                      </label>
                      {/* 行首只留类型图标：不再渲染缩略图（用户 261006：资源列表前边不用展示缩略图） */}
                      <span className="ln-row__icon asset-browser__thumb">
                        <FileKindIcon name={item.filename} size={20} />
                      </span>
                      <span className="ln-row__title" title={item.filename}>{item.filename}</span>
                      {item.bodyMissing && <span className="badge badge--warn">正文缺失</span>}
                      {/* 分类标签不放了：三个页签已经把「可删 / 历史保护 / 缺失」分好类（用户 261006） */}
                      <span className="asset-browser__size">{formatBytes(item.size)}</span>
                      <span className="ln-row__actions asset-browser__acts">
                        <Tooltip label="复制路径"><button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="复制路径"
                          onClick={(event) => { event.stopPropagation(); void copyPath(item); }}><Copy size={13} /></button></Tooltip>
                        <Tooltip label="在文件夹中显示"><button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="在文件夹中显示"
                          onClick={(event) => { event.stopPropagation(); void openFolder(item); }}><FolderOpen size={13} /></button></Tooltip>
                        {isOrphan && (
                          <Tooltip label="删除（不可撤销）"><button type="button" className="ln-iconbtn ln-iconbtn--compact ln-iconbtn--danger" aria-label="删除"
                            onClick={(event) => { event.stopPropagation(); setPendingDelete([item]); }}><Trash size={13} /></button></Tooltip>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {/* 右栏 · 纯预览（只有内容，不放文字与按钮） */}
          <div className="asset-browser__preview">
            <AssetStage item={focusItem} broken={focusKey != null && broken.has(focusKey)} onBroken={() => focusKey && markBroken(focusKey)} />
          </div>
          </SplitPane>
        </>
      )}

      {pendingDelete && pendingDelete.length > 0 && (
        <NativeDialog open onDismiss={() => setPendingDelete(null)} label="删除未引用资源" className="asset-browser-confirm">
          <div className="ln-dialog__head"><span className="ln-dialog__title">删除 {pendingDelete.length} 个未引用资源？</span></div>
          <div className="ln-dialog__body">
            <ul className="asset-browser-confirm__list">
              {pendingDelete.slice(0, 6).map((item) => (
                <li key={keyOf(item)} className="ln-ellipsis" title={item.filename}>{item.filename}</li>
              ))}
              {pendingDelete.length > 6 && <li>…等共 {pendingDelete.length} 个</li>}
            </ul>
            <p className="asset-browser-confirm__note">
              共 {formatBytes(pendingBytes)}。物理删除本地文件并使其不再上传；此刻仍被正文或历史快照引用的会自动跳过。
            </p>
          </div>
          <div className="ln-dialog__actions">
            <button className="ln-btn ln-btn--ghost" onClick={() => setPendingDelete(null)}>取消</button>
            <button className="ln-btn ln-btn--secondary ln-btn--danger-text" disabled={busy} onClick={() => void confirmDelete()}>{busy ? "删除中…" : "删除"}</button>
          </div>
        </NativeDialog>
      )}

      {pendingPurge && (
        <NativeDialog open onDismiss={() => setPendingPurge(null)} label="彻底删除缺正文文档" className="asset-browser-confirm">
          <div className="ln-dialog__head"><span className="ln-dialog__title">彻底删除《{pendingPurge.title}》？</span></div>
          <div className="ln-dialog__body">
            <p className="asset-browser-confirm__note">
              正文文件已经缺失。彻底删除会同时在云端移除，其他设备会跟随删除，之后无法恢复；此操作不可撤销。
            </p>
          </div>
          <div className="ln-dialog__actions">
            <button className="ln-btn ln-btn--ghost" onClick={() => setPendingPurge(null)}>取消</button>
            <button className="ln-btn ln-btn--secondary ln-btn--danger-text" disabled={bodyBusy === pendingPurge.id} onClick={() => void confirmPurgeBody()}>{bodyBusy === pendingPurge.id ? "删除中…" : "彻底删除"}</button>
          </div>
        </NativeDialog>
      )}

      {pendingPurgeQuick && (
        <NativeDialog open onDismiss={() => setPendingPurgeQuick(null)} label="彻底删除缺正文小记" className="asset-browser-confirm">
          <div className="ln-dialog__head"><span className="ln-dialog__title">彻底删除这条小记？</span></div>
          <div className="ln-dialog__body">
            <p className="asset-browser-confirm__note">{pendingPurgeQuick.previewText || "小记"}</p>
            <p className="asset-browser-confirm__note">
              彻底删除后无法恢复（冲突历史快照也会一并清除）；云端与其他设备也会同步删除。此操作不可撤销。
            </p>
          </div>
          <div className="ln-dialog__actions">
            <button className="ln-btn ln-btn--ghost" onClick={() => setPendingPurgeQuick(null)}>取消</button>
            <button className="ln-btn ln-btn--secondary ln-btn--danger-text" disabled={quickBusy === pendingPurgeQuick.id} onClick={() => void confirmPurgeQuick()}>{quickBusy === pendingPurgeQuick.id ? "删除中…" : "彻底删除"}</button>
          </div>
        </NativeDialog>
      )}
    </section>
  );
}