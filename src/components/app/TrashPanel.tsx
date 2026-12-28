/**
 * 回收站面板（对话框）：回收站树（组树/子树）、条目预览、恢复、彻底删除、清空、剩余天数提示；
 * 覆盖文档与小记两类条目（TrashItem / QuickNoteTrashItem）。
 *
 * 边界（不做什么）：生命周期语义不在本文件（electron/trashLifecycle 动作、core/trashPolicy 判据/天数）；
 * 预览只读（HistorySnapshotPreview/NoteDocPreview，与 HistoryPanel 共用同一预览口径：不落盘、不标脏）；
 * gone 判据不在本文件（core/syncDecisions.isGoneNote，任何打开入口先判，AGENTS §3#16）。
 * 单一来源指针：过期天数 = core/trashPolicy.trashDaysUntilPurge（默认 90 天，cloud_deleted 副本不豁免，
 * AGENTS §3#5）；浮层 = Overlay(Dialog)、确认 = useConfirm；「云端已删除·仅本地」副本只读、可恢复、
 * 不参与 S3（AGENTS §3#5）。红线：回收站 ≠ 墓碑（软删不删正文/附件、purge 才是墓碑，AGENTS §3#5/#15）。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "../ui/Overlay";
import { Tooltip } from "../ui/Tooltip";
import { ChevronRight, Folder, File, RotateCcw, Trash, X } from "lucide-react";
import { native } from "../../lib/native";
import type { QuickNoteTrashItem } from "../../lib/types";
import { createRequestVersion } from "../../core/requestVersion";
import { useFloatingDialog } from "../hooks/useFloatingDialog";
import { useConfirm } from "../../hooks/useConfirm";
import { DialogResizeHandles } from "../ui/DialogResizeHandles";
import { SplitPane } from "../ui/SplitPane";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { reportNativeActionError } from "../../lib/nativeErrors";
import { trashDaysUntilPurge, trashTreeOf, type TrashBranch, type TrashItem, type TrashScope } from "../../core/trashPolicy";
import { quickNoteSummary } from "../../core/quickNoteModel";
import { formatDateTime } from "../../core/dateFormat";
import { cloudStateHint } from "../../core/cloudState";
import { HistorySnapshotPreview } from "./HistorySnapshotPreview";
import { NoteDocPreview } from "./NoteDocPreview";
import type { NoteKind } from "../../core/noteKind";
import { useAsyncResource } from "../../hooks/useAsyncResource";
import { useSettledWorkspaceRevision } from "../../hooks/workspaceRevision";

/** 261228：两条独立读流的初始值（稳定引用）。 */
const EMPTY_TRASH_ITEMS: TrashItem[] = [];
const EMPTY_QUICK_TRASH_ITEMS: QuickNoteTrashItem[] = [];

/** 行的类型名（标题/时间兜底共用，单一来源）。 */
function trashItemKindLabel(item: TrashItem): string {
  return item.nodeType === "note" ? item.fromDiary ? "日记" : "文档" : "目录";
}

/** 时间显示直连 core/dateFormat（D-12 删 lib/formatTime 转发壳）：不可解析时间回空串（见 trashItemMeta）。 */
function formatTrashTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : formatDateTime(date);
}

/** 标题兜底（task-89）：无标题文档/目录显示类型名，不留空白行。 */
function trashItemTitle(item: TrashItem): string {
  return item.title.trim() || trashItemKindLabel(item);
}

/** 时间兜底（task-89）：无 deletedAt 不留悬空分隔符；无标题时不再重复类型名（只显示「文档」）。 */
function trashItemMeta(item: TrashItem): string {
  const titled = item.title.trim().length > 0;
  const kind = trashItemKindLabel(item);
  // 时间不可解析时 formatDateTime 回空串：别拼出悬空的「文档，」。
  const when = item.deletedAt ? formatTrashTime(item.deletedAt) : "";
  if (!when) return titled ? kind : "";
  return titled ? `${kind}，${when}` : when;
}

/** 回收站小记行的标题（小记没有标题概念，行与预览头共用同一份文案，别在两处各写一个）。 */
const QUICK_TRASH_TITLE = "小记";
/** 261217 用户点单：回收站小记列表不再显示「小记」两个字，用内容开头（与活动小记列表同口径：剥待办前缀 + 30 字）。 */
function quickTrashLabel(item: QuickNoteTrashItem): string {
  const raw = (item.previewText || "").replace(/^\[\s*[xX]?\s*\]\s*/, "").trim();
  if (!raw) return QUICK_TRASH_TITLE;
  const summary = quickNoteSummary(raw);
  return raw.length > summary.length ? summary + "…" : summary;
}

/** 正文文件不在本机（readNote.bodyMissing / hasFile=false）：回收站预览只给可操作说明，不挂空 viewer。 */
const TRASH_BODY_MISSING_HINT = "正文文件不在本机，无法预览；恢复后可从云端补回（若云端也没有，只能依靠本机历史快照）。";

/** 不可预览的可操作提示（task-89）：目录 / 缺正文引用绝不留空白占位。 */
function trashPreviewHint(item: TrashItem): string | null {
  if (item.nodeType !== "note") return "目录没有正文可预览；展开左侧查看子项，或恢复后回到原位置查看。";
  if (!item.noteFileId) return "这条记录缺少正文文件引用，无法预览；可先恢复再打开，或彻底删除。";
  if (!item.hasFile) return TRASH_BODY_MISSING_HINT;
  return null;
}

function TrashTreeRow({ branch, isRoot, selectedId, onSelect, onRestore, onPurge, trashAutoPurgeDays }: {
  branch: TrashBranch<TrashItem>;
  isRoot: boolean;
  selectedId: string | null;
  onSelect: (item: TrashItem) => void;
  onRestore: (id: string) => void;
  onPurge: (id: string) => void;
  trashAutoPurgeDays: number | null;
}) {
  const { row: item, children } = branch;
  const [open, setOpen] = useState(false);
  const fileMissing = item.nodeType === "note" && !(item.noteFileId && item.hasFile);
  const days = isRoot && item.deletedAt ? trashDaysUntilPurge(item.deletedAt, trashAutoPurgeDays ?? 0) : null;
  const title = trashItemTitle(item);
  const meta = trashItemMeta(item);

  return (
    <div className="trash-tree-node">
      {/* 行 = 分组（task-105）：行内既有「恢复/彻底删除/展开」等真按钮 ⇒ 行本身不能再是 role="button"
          （ARIA 规定 role=button 的后代呈 presentational，读屏会丢子控件语义）。
          指针对整行可点（task-89 不回归）；键盘/读屏的「打开预览」= 文本区那个独立原生 <button>。 */}
      <div
        className={`ln-list-item ln-row2 trash-row${selectedId === item.id ? " ln-list-item--focus is-selected" : ""}`}
        role="group"
        aria-label={`${title}，${trashItemKindLabel(item)}`}
        onClick={() => onSelect(item)}
      >
        <span
          className={`ln-list-item__toggle${children.length > 0 ? "" : " is-empty"}`}
          role="button"
          tabIndex={children.length > 0 ? 0 : -1}
          aria-label={open ? "折叠子项" : "展开子项"}
          aria-expanded={children.length > 0 ? open : undefined}
          onClick={(event) => { event.stopPropagation(); if (children.length > 0) setOpen((v) => !v); }}
          onKeyDown={(event) => { if (children.length > 0 && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); event.stopPropagation(); setOpen((v) => !v); } }}
        >
          {children.length > 0 ? <ChevronRight size={13} className={open ? "trash-caret-open" : ""} /> : null}
        </span>
        <span className="ln-list-item__graphic">{item.nodeType === "note" ? <File size={14} /> : <Folder size={14} />}</span>
        {/* 文本区 = 独立可点按键（原生 button ⇒ Enter/空格/读屏点击全走浏览器默认语义）。 */}
        <Tooltip label={item.nodeType === "note" ? "点击预览内容" : ""}>
          <button
            type="button"
            className="ln-list-item__text ln-row2__main ln-ellipsis trash-row-text"
            aria-current={selectedId === item.id ? "true" : undefined}
            aria-label={item.nodeType === "note" ? `预览「${title}」` : `「${title}」（目录，无正文预览）`}
            onClick={(event) => { event.stopPropagation(); onSelect(item); }}
          >
            <span className="ln-row2__title">{title}</span>
            {meta ? <span className="ln-row2__meta">{meta}</span> : null}
          </button>
        </Tooltip>
        {item.purged && <span className="badge badge--warn" title="其他设备已彻底删除；本机仍保留可恢复副本，恢复后会重新上传">已被他端删除</span>}
        {item.cloudDeleted && <span className="badge badge--warn" title="云端已彻底删除，本机仅保留这份可恢复副本；恢复后会重新上传">云端已删除（仅本地）</span>}
        {fileMissing && <span className="badge badge--muted" title="正文文件已不在本机">正文已删</span>}
        {days !== null && (
          <span className={`badge trash-row-days ${days <= 7 ? "badge--warn" : "badge--muted"}`} title="自动过期彻底删除倒计时（含云端）">{days} 天后清除</span>
        )}
        <span className="ln-spacer" />
        {/* 261114 用户点单：动作浮在行右侧的覆盖层里，不占标题/时间的布局宽度。 */}
        <span className="trash-row-actions">
          {isRoot && (
            <Tooltip label="恢复（含全部内容）"><button className="ln-list-item__action" aria-label="恢复（含全部内容）" onClick={(event) => { event.stopPropagation(); onRestore(item.id); }}><RotateCcw size={14} /></button></Tooltip>
          )}
          <Tooltip label={isRoot ? "彻底删除（含全部内容）" : "彻底删除（含子项）"}>
            <button
              className="ln-list-item__action ln-list-item__action--danger"
              aria-label={isRoot ? "彻底删除（含全部内容）" : "彻底删除（含子项）"}
              onClick={(event) => { event.stopPropagation(); onPurge(item.id); }}
            >
              <Trash size={14} />
            </button>
          </Tooltip>
        </span>
      </div>
      {open && children.length > 0 && (
        <div className="trash-tree-children">
          {children.map((child) => (
            <TrashTreeRow key={child.row.id} branch={child} isRoot={false} selectedId={selectedId}
              trashAutoPurgeDays={trashAutoPurgeDays}
              onSelect={onSelect} onRestore={onRestore} onPurge={onPurge} />
          ))}
        </div>
      )}
    </div>
  );
}

export function TrashPanel({ open, embed = false, onClose, onChanged, onRestored }: {
  open: boolean;
  /** 成页嵌入工作区（空间形态）：布局与弹窗一致，只去掉遮罩/拖拽壳。 */
  embed?: boolean;
  onClose: () => void;
  /** 彻底删除/清空后通知外部清理与文档关联的本地草稿。 */
  onChanged?: () => void;
  /** 恢复/删除后通知外部刷新树 */
  /** 只读原因（本次恢复的条目 id）；清空回收站时可不传（表示批量恢复）。 */
  onRestored: (restoredId?: string, warnings?: string[]) => void;
}) {
  const [tab, setTab] = useState<TrashScope>("docs");
  const [clearing, setClearing] = useState(false);
  // 261228：文档回收站与小记回收站是两条独立读流（统一 useAsyncResource：各版本/加载/错误互不干扰）。
  const docsResource = useAsyncResource(open ? () => native.listTrash() : null, [open], EMPTY_TRASH_ITEMS);
  const quickResource = useAsyncResource(open ? () => native.listQuickNoteTrash() : null, [open], EMPTY_QUICK_TRASH_ITEMS);
  const items = docsResource.data;
  const quickItems = quickResource.data;
  const refresh = docsResource.reload;
  const refreshQuick = quickResource.reload;
  // 261228：同步 / 其它窗口 / 定时 purge 改数据后，打开中的回收站自动重拉（保留数据，不清空）。
  const settledRevision = useSettledWorkspaceRevision();
  const revisionSeenRef = useRef(settledRevision);
  useEffect(() => {
    if (revisionSeenRef.current === settledRevision) return;
    revisionSeenRef.current = settledRevision;
    if (!open) return;
    void Promise.all([refresh(), refreshQuick()]);
  }, [settledRevision, open, refresh, refreshQuick]);  /** hint = 不可预览时的可操作说明（task-89：目录 / 缺正文引用 / 正文文件不在本机，绝不留空白占位）。 */
  const [selected, setSelected] = useState<{ id: string; title: string; noteId: string | null; html: string; kind?: NoteKind; hint?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 恢复后的资源告警（恢复成功但有的资源没拉回来）——内联提示：回收站空间里状态栏是隐藏的，
   *  走全局 notice 会看不见（261006 实测）。 */
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  // 回收站预览资源补拉中的加载态（大文档首次预览需从云端补缺失资源）
  const [previewing, setPreviewing] = useState(false);
  // C1：回收站自动过期配置（trashAutoPurgeDays；0=关闭不显示倒计时/提示条）
  const [trashAutoPurgeDays, setTrashAutoPurgeDays] = useState<number | null>(null);
  const floating = useFloatingDialog({ id: "trash", initialSize: { w: 1000, h: 640 }, minSize: { w: 740, h: 460 } });
  /** 确认浮层（DT-02）：替代 window.confirm；弹窗与成页共用同一份 body，所以渲染在 body 里。 */
  const { confirm, confirmElement } = useConfirm();
  const previewVersionRef = useRef(createRequestVersion());

  useEffect(() => {
    if (!open) return;
    void native.getS3GcSettings().then((s) => setTrashAutoPurgeDays(s.trashRetention?.pending ? null : s.trashAutoPurgeDays)).catch(() => setTrashAutoPurgeDays(null));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !confirmElement && !floating.interactionRef.current) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, floating.interactionRef, confirmElement]);

  const preview = async (item: TrashItem) => {
    const title = trashItemTitle(item);
    const blocked = trashPreviewHint(item);
    if (blocked) {
      // 261228：不可预览项也是一个新的选择 —— 必须作废在途预览，否则旧 readNote 返回会覆盖提示。
      previewVersionRef.current.invalidate();
      setPreviewing(false);
      setSelected({ id: item.id, title, noteId: null, html: "", hint: blocked });
      return;
    }
    const noteFileId = item.noteFileId;
    if (!noteFileId) return; // trashPreviewHint 已挡掉空引用，这里只为收窄类型
    const version = previewVersionRef.current.next();
    setSelected(null); // 清空旧预览（销毁旧 viewer），避免加载期间显示上一篇内容
    setPreviewing(true);
    try {
      // 回收站惰性下载补偿：预览前按需补拉该笔记本地缺失的资源（best-effort，失败仍显示本地已有内容）。
      await native.ensureTrashNoteAssets(noteFileId).catch((error) => reportNativeActionError("预览回收站附件", error));
      const doc = await native.readNote(noteFileId);
      if (!previewVersionRef.current.isCurrent(version)) return;
      // 正文文件被手动删除（readNote 不抛错，回 bodyMissing + 空正文）：不挂空 viewer，给可操作说明。
      if (doc.bodyMissing) { setSelected({ id: item.id, title, noteId: null, html: "", hint: TRASH_BODY_MISSING_HINT }); return; }
      setSelected({ id: item.id, title, noteId: noteFileId, html: doc.content, kind: (doc.kind ?? "doc") as NoteKind });
    } catch (e) {
      if (!previewVersionRef.current.isCurrent(version)) return;
      setSelected({ id: item.id, title, noteId: null, html: "", hint: "读取正文失败，无法预览；可稍后重试，或先恢复该文档再打开。" });
      setError(getNativeErrorMessage(e));
    } finally {
      if (previewVersionRef.current.isCurrent(version)) setPreviewing(false);
    }
  };

  // 选中文档 → 文档只读预览（<NoteDocPreview>：与标签空间/历史面板/文档属性同一实现，同一排版与字号）。
  // ⚠️ 只给 **doc** 挂：表格/多维表/画板的正文是内部 JSON，塞给 doc viewer 会原样吐出 JSON
  //（用户 261006 报"多维表预览又坏了"）⇒ 其余的走 <HistorySnapshotPreview>（与历史面板同一实现）。

  /**
   * 选中小记 → 与文档**同一条**只读预览链（NoteDocPreview，policyKey="trash"；261124 用户点单）。
   * 回收站小记的行已离开 quick_notes ⇒ 读口走专用 `readTrashQuickNote`（墓碑 + 软删保留的正文文件，
   * 只读、零状态变化）；正文是内核 Lake 形态，交给同一个 viewer 渲染（图片走本地资产服务原图）。
   */
  const previewQuick = async (item: QuickNoteTrashItem) => {
    const version = previewVersionRef.current.next();
    setSelected(null); // 与文档预览同语义：销毁旧 viewer，加载期间不显示上一篇内容
    setPreviewing(true);
    try {
      const doc = await native.readTrashQuickNote(item.id);
      if (!previewVersionRef.current.isCurrent(version)) return;
      setSelected({ id: doc.id, title: quickTrashLabel(item), noteId: doc.id, html: doc.content.body, kind: "doc" });
    } catch (e) {
      if (!previewVersionRef.current.isCurrent(version)) return;
      setSelected({ id: item.id, title: quickTrashLabel(item), noteId: null, html: "", hint: "读取小记失败，无法预览；可稍后重试，或先恢复这条小记再查看。" });
      setError(getNativeErrorMessage(e));
    } finally {
      if (previewVersionRef.current.isCurrent(version)) setPreviewing(false);
    }
  };

  const restoreQuick = async (id: string) => {
    try {
      await native.restoreQuickNote(id);
      // 条目已离开回收站：撤销在途预览并收掉右侧预览（与文档恢复同口径）。
      previewVersionRef.current.invalidate();
      setPreviewing(false);
      if (selected?.id === id) setSelected(null);
      await refreshQuick();
    }
    catch (e) { setError(getNativeErrorMessage(e)); }
  };
  const purgeQuick = async (id: string) => {
    if (!(await confirm({
      title: "彻底删除这条小记？",
      body: "本机正文会立即删除。下次同步移除云端条目，云端文件由定期清理回收。其他设备可能仍有可恢复的本机副本。",
      confirmText: "彻底删除",
      danger: true,
    }))) return;
    try {
      await native.purgeQuickNote(id);
      previewVersionRef.current.invalidate();
      setPreviewing(false);
      if (selected?.id === id) setSelected(null);
      await refreshQuick();
    }
    catch (e) { setError(getNativeErrorMessage(e)); }
  };

  const restore = async (id: string) => {
    const item = items.find((it) => it.id === id);
    const label = item?.title || "该文档";
    if (!(await confirm({
      title: `恢复「${label}」？`,
      body: "将把该文档及其全部内容恢复到原位置。",
      confirmText: "恢复",
    }))) return;
    try {
      const res = await native.restoreTrash(id);
      // 261124：恢复必须**如实报落点**——原位置不可用时曾静默回落默认笔记本，用户按原位找不到 ⇒ 「恢复后消失」。
      const landing = res?.fellBack
        ? `已恢复到「${res.parentTitle || "默认笔记本"}」：原位置不可用（原父信息丢失），可手动移回。`
        : res?.parentTitle
          ? `已恢复到「${res.parentTitle}」。`
          : "已恢复。";
      previewVersionRef.current.invalidate();
      setPreviewing(false);
      setSelected(null);
      await refresh();
      onRestored(id);
      // 261006 B 方案：恢复**不等网络**（立刻可见）。缺失资源在后台补拉，先给说明、再按回执更新。
      setRestoreNotice(landing + " 正在从 S3 拉取缺失数据…");
      void native.ensureTrashNoteAssets(id)
        .then(({ warnings, skipped }) => {
          if (skipped) setRestoreNotice(landing + " " + (cloudStateHint(skipped) ?? "云同步未启用：按纯本地空间处理。"));
          else if (warnings.length > 0) setRestoreNotice(`${landing} 但有 ${warnings.length} 个资源未能下载（可能云端也没有）：附件/图片会显示为空，下次同步会自动重试。`);
          else setRestoreNotice(landing);
        })
        .catch(() => setRestoreNotice(landing + " 资源补拉失败（已保留恢复），下次同步会自动重试。"));
    } catch (e) {
      setError(getNativeErrorMessage(e));
    }
  };

  const purge = async (id: string) => {
    const item = items.find((it) => it.id === id);
    const isRoot = !item?.parentId || !items.some((it) => it.id === item.parentId);
    const label = item?.title || "该节点";
    const hint = isRoot ? `「${label}」及其全部内容` : `「${label}」及其子项`;
    if (!(await confirm({
      title: `彻底删除${hint}？`,
      body: "本机正文、资源和历史快照会立即删除。下次同步移除云端条目，云端文件由定期清理回收。其他设备可能仍有可恢复的本机副本。",
      confirmText: "彻底删除",
      danger: true,
    }))) return;
    try {
      await native.purgeTrash(id);
      // 261228：彻底删除父节点会级联删除子节点（选中的可能是子项）⇒ 一律撤销在途预览并清选择。
      previewVersionRef.current.invalidate();
      setPreviewing(false);
      setSelected(null);
      await refresh();
      onChanged?.();
    } catch (e) {
      setError(getNativeErrorMessage(e));
    }
  };

  const treeItems = useMemo(() => items.filter((item) => Boolean(item.fromDiary) === (tab === "diary")), [items, tab]);
  const diaryCount = useMemo(() => items.filter((item) => item.fromDiary).length, [items]);
  const roots = useMemo(() => trashTreeOf(treeItems), [treeItems]);
  const docsReady = docsResource.loaded && docsResource.status !== "loading";
  const docsWaiting = docsResource.status === "loading" || (!docsResource.loaded && !docsResource.error);
  const quickReady = quickResource.loaded && quickResource.status !== "loading";
  const quickWaiting = quickResource.status === "loading" || (!quickResource.loaded && !quickResource.error);
  const activeLoadError = tab === "quick" ? quickResource.error : docsResource.error;
  const emptyLabels = { docs: "文档", quick: "小记", diary: "日记" };
  const tabLabel = emptyLabels[tab];
  const itemCount = tab === "quick" ? quickItems.length : treeItems.length;
  const empty = async () => {
    if (!itemCount || clearing) return;
    const confirmedIds = tab === "quick" ? quickItems.map((item) => item.id) : treeItems.map((item) => item.id);
    const label = "清空" + tabLabel + "回收站";
    if (!(await confirm({
      title: label + "？",
      body: `将彻底删除此页签的 ${itemCount} 项。本机正文和附件会立即清除${tab === "quick" ? "" : "，包括历史版本"}。云端数据将在同步时清理。此操作无法撤销。`,
      confirmText: "清空",
      danger: true,
    }))) return;

    setClearing(true);
    let failure: string | null = null;
    try {
      const result = await native.emptyTrash(tab, confirmedIds);
      if (result.skipped) failure = `已删除 ${result.purged} 项，跳过 ${result.skipped} 项。`;
    } catch (error) {
      failure = getNativeErrorMessage(error);
    } finally {
      previewVersionRef.current.invalidate();
      setPreviewing(false);
      setSelected(null);
      if (tab === "quick") await refreshQuick();
      else await refresh();
      if (failure) setError(failure);
      onChanged?.();
      setClearing(false);
    }
  };

  const canPreview = !!selected?.noteId;

  /**
   * 切页签 = 换一列数据（文档 / 小记共用右侧预览区）：必须撤销在途预览并清空选中，
   * 否则文档的预览会留在小记页签里（或反过来），选中态也跨页签错位。
   */
  const switchTab = (next: TrashScope) => {
    if (next === tab || clearing) return;
    previewVersionRef.current.invalidate();
    setPreviewing(false);
    setSelected(null);
    setTab(next);
  };

  if (!open) return null;

  /** 主体（弹窗 / 成页共用；布局不改） */
  const body = (
    <>
      <header className={embed ? "trash-space-header" : "floating-dialog-header"} {...(embed ? {} : { onPointerDown: floating.startDrag })}>
        <div className="panel-title">
          <Trash size={16} />
          <h2>回收站</h2>
        </div>
        <div className="panel-actions">
          <button type="button" className="ln-btn ln-btn--secondary ln-btn--danger-text"
              disabled={!itemCount || clearing} aria-label={"清空" + tabLabel + "回收站"} onClick={() => void empty()}>
            <Trash size={14} /> {clearing ? "清空中…" : "清空"}
          </button>
          {!embed && (
            <button className="ln-iconbtn ln-iconbtn--compact" onClick={onClose} aria-label="关闭"><X size={16} /></button>
          )}
        </div>
      </header>
      {/* 页签走 kit 层原语（.ln-tabs：墨线 + 计数徽标） */}
      <div className="ln-tabs trash-panel-tabs">
        <div className="ln-tabs__track" role="tablist" aria-label="回收站">
          <button type="button" role="tab" aria-selected={tab === "docs"} className={`ln-tabs__item${tab === "docs" ? " is-active" : ""}`} onClick={() => switchTab("docs")}>
            文档<span className="ln-tabs__count">{docsReady ? items.length - diaryCount : "…"}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === "quick"} className={`ln-tabs__item${tab === "quick" ? " is-active" : ""}`} onClick={() => switchTab("quick")}>
            小记<span className="ln-tabs__count">{quickReady ? quickItems.length : "…"}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === "diary"} className={`ln-tabs__item${tab === "diary" ? " is-active" : ""}`} onClick={() => switchTab("diary")}>
            日记<span className="ln-tabs__count">{docsReady ? diaryCount : "…"}</span>
          </button>
        </div>
      </div>
      <p className="trash-panel-hint">{tab === "quick"
        ? "可预览、恢复或彻底删除小记。回收站变更会随云同步到其他设备。"
        : "回收站会随云同步到其他设备。子项可展开查看或单独彻底删除，恢复包含其全部子项。"}</p>
      {trashAutoPurgeDays != null && trashAutoPurgeDays > 0 && tab !== "quick" && treeItems.some((it) => {
        const d = it.deletedAt ? trashDaysUntilPurge(it.deletedAt, trashAutoPurgeDays) : null;
        return d != null && d <= 7;
      }) && (
        <p className="trash-panel-notice">
          开启自动过期（{trashAutoPurgeDays} 天）：部分条目将在 7 天内自动彻底删除（含云端）。需要保留请在到期前恢复。
        </p>
      )}
      {restoreNotice && (
        <p className="trash-panel-notice" role="status">{restoreNotice}</p>
      )}
      {(error || activeLoadError) && (
        <div className="trash-error" role="alert">
          {error ?? activeLoadError}
          {activeLoadError && (
            <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => void (tab === "quick" ? quickResource.reload() : docsResource.reload())}>重试</button>
          )}
        </div>
      )}
      {/* 左列 = 当前页签的数据（文档树 / 小记行），右列 = 共用预览区：小记与文档走**同一条**预览链（261124 用户点单）。 */}
      <SplitPane ariaLabel="调整回收站列表宽度" storageKey="trash" minRight={280}>
        <div className="history-list ln-list-panel ln-list-panel--background history-list-left">
          {tab !== "quick" ? (
            <>
              {docsWaiting && <div className="ln-empty">加载中…</div>}
              {!docsWaiting && docsResource.loaded && !docsResource.error && treeItems.length === 0 && <div className="ln-empty">回收站是空的</div>}
              {!docsWaiting && docsResource.loaded && roots.map((branch) => (
                <TrashTreeRow key={branch.row.id} branch={branch} isRoot selectedId={selected?.id ?? null}
                  trashAutoPurgeDays={trashAutoPurgeDays}
                  onSelect={(it) => void preview(it)} onRestore={(id) => void restore(id)} onPurge={(id) => void purge(id)} />
              ))}
            </>
          ) : quickWaiting ? (
            <div className="ln-empty">加载中…</div>
          ) : !quickResource.loaded && quickResource.error ? null : quickItems.length === 0 ? (
            quickResource.error ? null : <div className="ln-empty">回收站是空的</div>
          ) : (
            // 小记行 = 文档行同一套结构与类（包 .trash-tree-node ⇒ 文本保底宽 / 徽标让位 / 按钮复位 /
            // 整行可点 / 动作浮层这些 task-89 与 task-105 的规则原样复用，不写第二份行样式）。
            quickItems.map((item) => {
              const meta = formatTrashTime(item.deletedAt);
              return (
                <div className="trash-tree-node" key={item.id}>
                  <div
                    className={`ln-list-item ln-row2 trash-row${selected?.id === item.id ? " ln-list-item--focus is-selected" : ""}`}
                    role="group"
                    aria-label={meta ? `${quickTrashLabel(item)}，${meta}` : quickTrashLabel(item)}
                    onClick={() => void previewQuick(item)}
                  >
                    <span className="ln-list-item__graphic"><File size={14} /></span>
                    {/* 文本区 = 独立原生按键（与文档行同语义：Enter/空格/读屏点击走浏览器默认路径）。 */}
                    <Tooltip label="点击预览内容">
                      <button
                        type="button"
                        className="ln-list-item__text ln-row2__main ln-ellipsis trash-row-text"
                        aria-current={selected?.id === item.id ? "true" : undefined}
                        aria-label={`预览「${quickTrashLabel(item)}」`}
                        onClick={(event) => { event.stopPropagation(); void previewQuick(item); }}
                      >
                        <span className="ln-row2__title">{quickTrashLabel(item)}</span>
                        {meta ? <span className="ln-row2__meta">{meta}</span> : null}
                      </button>
                    </Tooltip>
                    {item.cloudDeleted && <span className="badge badge--warn" title="云端已彻底删除，本机仅保留这份可恢复副本；恢复后会重新上传">云端已删除（仅本地）</span>}
                    <span className="ln-spacer" />
                    <span className="trash-row-actions">
                      <Tooltip label="恢复"><button className="ln-list-item__action" aria-label="恢复" onClick={(event) => { event.stopPropagation(); void restoreQuick(item.id); }}><RotateCcw size={14} /></button></Tooltip>
                      <Tooltip label="彻底删除"><button className="ln-list-item__action ln-list-item__action--danger" aria-label="彻底删除" onClick={(event) => { event.stopPropagation(); void purgeQuick(item.id); }}><Trash size={14} /></button></Tooltip>
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
        <div className="history-preview-inline trash-preview">
          {previewing ? (
            <div className="ln-empty">正在加载资源…</div>
          ) : selected ? (
            <>
              <div className="history-preview-inline-title">{selected.title}</div>
              {canPreview ? (
                selected.kind && selected.kind !== "doc" ? (
                  <HistorySnapshotPreview kind={selected.kind} noteId={selected.noteId ?? ""} body={selected.html} snapshotId={selected.id} />
                ) : (
                  <NoteDocPreview noteId={selected.noteId ?? ""} body={selected.html} className="trash-preview-viewer" policyKey="trash" onError={setError} />
                )
              ) : (
                <div className="ln-empty" role="status">{selected.hint ?? "该节点无可预览内容（目录或正文已删）"}</div>
              )}
            </>
          ) : (
            <div className="ln-empty">{"选择左侧" + tabLabel + "查看内容"}</div>
          )}
        </div>
      </SplitPane>
      {!embed && <DialogResizeHandles onResize={floating.startResize} />}
      {confirmElement}
    </>
  );

  if (embed) {
    // 成页空间（对齐小记 quick-notes-pane）：**不要**挂 floating-dialog（那是弹窗壳）
    return (
      <section className="trash-space-pane" role="region" aria-label="回收站">
        {body}
      </section>
    );
  }

  return (
    <Dialog
      open
      onDismiss={() => { if (!floating.interactionRef.current) onClose(); }}
      label="回收站"
      surfaceClassName="floating-dialog trash-panel"
      style={floating.panelStyle}
      surfaceRef={floating.panelRef}
    >
      {body}
    </Dialog>
  );
}
