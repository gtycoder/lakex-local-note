/**
 * 「内联数据表卡」（lake-data-table 家族）—— 桌面内核自定义卡 P1。
 *
 * 一张卡 = 一张**卡内**多维表：字段 / 记录 / 视图直接复用 core/bitable 的类型；卡值随 Lake 正文同步。
 * 机制沿用 261209 的 spike（已实测），只替换数据层与 UI：
 * - `updateCardValue` 对**顶层键**浅合并，每次都会重写 `$htmlStr` ⇒ 必须整份传值；
 * - 卡内输入停顿 300ms 才落一次卡值（= 一次内核 user 撤销事务）；失焦 / 结构动作立即落盘；
 * - **撤销/重做不会把新 cardValue 反推给自定义卡** ⇒ 订阅 `contentchange` + `getNodeById` 读回模型值
 *   （本文件的 `adoptExternal` + `contentchange` effect，已测）；
 * - 内核给卡壳打 `data-event-boundary="card"`，卡内 input 不触发内核块操作；这里在卡根再标一层；
 * - 输入框内 ⌘Z 是内核死区：v1 明确「点卡外撤销」，卡内**不拦截** ⌘Z，也不做整卡 keydown 阻断。
 *
 * 数据层：卡值 = `DataTableCardValue`（core/dataTableCard/value），所有写操作走不可变 ops；
 * `next === prev` 视为 no-op / 触顶。提交前用 `checkDataTableCaps` 检查行 / 字段 / 非空单元格 / 字节
 * （字节含内核 `$htmlStr`，不含附件文件字节）；触顶只拒绝**继续增长**并提示转为多维表文档。
 *
 * 插入面板三个入口（数据表 / 画册 / 看板）：同一套组件与数据模型，只是 initValue 的初始视图不同。
 * 内核的 initValue 是**共享对象** ⇒ 组件首帧发现卡值等于该入口的 initValue 时重新生成 field/record/view id，
 * 避免多张卡写同一批 id；首帧不写文档（打开旧文档 / 刚插入都不标脏）。
 */
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import type { BitableFieldType, BitableView, BitableViewType } from "../../core/bitable/types.js";
import { addAttachment, addRecord, addView, changeFieldType as changeFieldTypeOp, deleteField as deleteFieldOp, deleteRecord, removeAttachment, renameField as renameFieldOp, setActiveView, updateCell } from "../../core/dataTableCard/ops.js";
import {
  DATA_TABLE_CARD_VERSION,
  DATA_TABLE_MAX_BYTES,
  DATA_TABLE_MAX_CELLS,
  DATA_TABLE_MAX_FIELDS,
  DATA_TABLE_MAX_RECORDS,
  DATA_TABLE_SOFT_BYTES,
  decodeDataTableValue,
  type DataTableAttachmentRef,
  type DataTableCapsResult,
  type DataTableCardValue,
} from "../../core/dataTableCard/value.js";
import { appendCustomCard, withCustomCardSlashItem, CUSTOM_CARD_SLASH_GROUP_TITLE } from "./customCardUtils";
import { GridView } from "./dataTableCard/GridView.js";
import { KanbanView } from "./dataTableCard/KanbanView.js";
import { GalleryView } from "./dataTableCard/GalleryView.js";
import { ViewBar } from "./dataTableCard/ViewBar.js";
import { ConvertToBitableDialog } from "./dataTableCard/ConvertToBitableDialog.js";
import { createDataTableConvertDeps, executeDataTableConversion } from "./dataTableCard/convertExecution.js";
import { noteRefHost } from "./noteRef.js";
import { activeViewOf } from "./dataTableCard/model.js";
import { visibleRecordsOf } from "./dataTableCard/viewData.js";
import {
  DATA_TABLE_ATTACHMENT_REF_ESTIMATE_BYTES,
  DATA_TABLE_MAX_ATTACHMENTS_PER_RECORD,
  addFieldOfType,
  applySelectOptionDrafts,
  attachmentCountOfRecord,
  dataTableCardJsonBytes,
  dataTableCapsOf,
  dataTableWriteHtml,
  dataTableWriteText,
  patchView,
  type DataTableSelectOptionDraft,
} from "./dataTableCard/model.js";
// 261209 P1：三个插入模板的 initValue / 注册名从**轻模块**取（model.ts 只 re-export）。
import {
  DATA_TABLE_CARD_NAME,
  DATA_TABLE_GALLERY_CARD_NAME,
  DATA_TABLE_GALLERY_INITIAL_VALUE,
  DATA_TABLE_INITIAL_VALUE,
  DATA_TABLE_KANBAN_CARD_NAME,
  DATA_TABLE_KANBAN_INITIAL_VALUE,
  createDataTableValue,
  isTemplateValueOf,
  type DataTableTemplate,
} from "./dataTableCard/initValues.js";
import { uploadDataTableFiles, pickDataTableFiles } from "./dataTableAssets";
import { copyDataTableAssetsToDocument, type DataTableAssetCopyFailure } from "./dataTableAssetCopy";
import { installMobileInputReveal } from "./dataTableCard/mobileInputReveal.js";
import { resolveMobileHostNoteId } from "./dataTableCard/mobileHostNoteId.js";
import { native } from "../../lib/native";
import {
  applyAttachmentCopyOutcome,
  collectCrossDocumentAssetRefs,
  crossDocumentAssetKey,
} from "./dataTableCard/assetCopyPlan.js";
import "./dataTableCard.css";

export {
  DATA_TABLE_CARD_NAME,
  DATA_TABLE_FIELD_TYPE_LABEL,
  DATA_TABLE_GALLERY_CARD_NAME,
  DATA_TABLE_GALLERY_INITIAL_VALUE,
  DATA_TABLE_INITIAL_VALUE,
  DATA_TABLE_KANBAN_CARD_NAME,
  DATA_TABLE_KANBAN_INITIAL_VALUE,
  DATA_TABLE_TEMPLATE_CARD_NAME,
  DATA_TABLE_TEMPLATE_VALUE,
  addFieldOfType,
  createDataTableValue,
  dataTableCardJsonBytes,
  dataTableCapsOf,
  dataTableWriteHtml,
  dataTableWriteText,
} from "./dataTableCard/model.js";

/** 斜杠项名：官方规定必须是 `custom-${name}`。 */
export const DATA_TABLE_SLASH_ITEM = `custom-${DATA_TABLE_CARD_NAME}`;
export const DATA_TABLE_GALLERY_SLASH_ITEM = `custom-${DATA_TABLE_GALLERY_CARD_NAME}`;
export const DATA_TABLE_KANBAN_SLASH_ITEM = `custom-${DATA_TABLE_KANBAN_CARD_NAME}`;
export const DATA_TABLE_SLASH_ITEMS = [
  DATA_TABLE_SLASH_ITEM,
  DATA_TABLE_GALLERY_SLASH_ITEM,
  DATA_TABLE_KANBAN_SLASH_ITEM,
] as const;
/** 斜杠面板主搜索词（/table、/gallery、/kanban）。 */
export const DATA_TABLE_MAIN_SEARCH = "/table";
export const DATA_TABLE_GALLERY_MAIN_SEARCH = "/gallery";
export const DATA_TABLE_KANBAN_MAIN_SEARCH = "/kanban";
/** 插入面板图标 symbol id（全限定；见 DataTableIconSymbol）：表格 / 画册 / 看板三个入口各一个。 */
export const DATA_TABLE_ICON_ID = "icon-lake-data-table";
export const DATA_TABLE_GALLERY_ICON_ID = "icon-lake-data-table-gallery";
export const DATA_TABLE_KANBAN_ICON_ID = "icon-lake-data-table-kanban";
/** 卡值格式版本（后续做字段类型/视图配置时靠它迁移）。 */
export const DATA_TABLE_VERSION = DATA_TABLE_CARD_VERSION;
/** 单元格停顿多久后才落一次卡值（= 一次撤销事务）。 */
export const DATA_TABLE_COMMIT_DEBOUNCE_MS = 300;

type NoticeKind = "error" | "warn" | "info";
interface Notice {
  key: string;
  kind: NoticeKind;
  text: string;
}

const jsonOf = (value: unknown): string => JSON.stringify(value ?? null);

function formatKb(bytes: number): string {
  const kb = bytes / 1024;
  return (kb >= 10 ? kb.toFixed(0) : kb.toFixed(1)) + " KB";
}

/** 上限文案：卡值 / 行 / 字段 / 非空单元格统一提示「转为多维表文档」。 */
function capMessage(caps: DataTableCapsResult): string {
  if (caps.ok) {
    if ("soft" in caps && caps.soft) {
      return `卡值约 ${formatKb(caps.actual)}，已超过 ${formatKb(caps.limit)} 软限（附件引用元数据也计入）；仍可编辑，但建议尽快转为多维表文档`;
    }
    return "";
  }
  switch (caps.reason) {
    case "fields":
      return `字段数已达 ${caps.limit} 个上限；卡内不再增加，建议转为多维表文档`;
    case "records":
      return `行数已达 ${caps.limit} 行上限；卡内不再增加，建议转为多维表文档`;
    case "cells":
      return `非空单元格已达 ${caps.limit} 个上限；卡内不再增加，建议转为多维表文档`;
    case "bytes":
    default:
      return `卡值约 ${formatKb(caps.actual)}，已达 ${formatKb(caps.limit)} 上限（含附件引用元数据，不含附件文件字节）；卡内不再增长，建议转为多维表文档`;
  }
}


/** 跨文档附件复制失败提示：条数 + 最多两个展示名 + 首个可读原因。 */
function assetCopyFailureMessage(failures: readonly DataTableAssetCopyFailure[]): string {
  const names = [...new Set(failures.map((failure) => failure.name || failure.filename || "附件"))];
  const shown = names.slice(0, 2).join("、");
  const more = names.length > 2 ? " 等 " + names.length + " 个" : "";
  const reason = failures.find((failure) => failure.reason)?.reason ?? "";
  const head = failures.length + " 个附件复制失败" + (shown ? "（" + shown + more + "）" : "") + "，这些引用已从卡里移除";
  return reason ? head + "：" + reason : head;
}
/** 插入面板图标：只渲染 `<symbol>`（内核 sprite 约定；颜色继承 currentColor，不锁主题）。 */
export function DataTableIconSymbol() {
  return (
    <>
      <symbol id={DATA_TABLE_ICON_ID} viewBox="0 0 72 72" fill="none">
        <rect x="9" y="14" width="54" height="44" rx="6" stroke="currentColor" strokeWidth="3" />
        <path d="M9 28H63" stroke="currentColor" strokeWidth="3" />
        <path d="M27 28V58M45 28V58" stroke="currentColor" strokeWidth="3" />
        <path d="M9 28V18C9 15.8 10.8 14 13 14H59C61.2 14 63 15.8 63 18V28Z" fill="currentColor" fillOpacity="0.14" />
      </symbol>
      {/* 画册：封面墙（2×2 卡片，语雀 Add tab 同款语义）。 */}
      <symbol id={DATA_TABLE_GALLERY_ICON_ID} viewBox="0 0 72 72" fill="none">
        <rect x="9" y="14" width="54" height="44" rx="6" stroke="currentColor" strokeWidth="3" />
        <rect x="15" y="21" width="18" height="13" rx="3" stroke="currentColor" strokeWidth="2.5" fill="currentColor" fillOpacity="0.14" />
        <rect x="39" y="21" width="18" height="13" rx="3" stroke="currentColor" strokeWidth="2.5" />
        <rect x="15" y="39" width="18" height="13" rx="3" stroke="currentColor" strokeWidth="2.5" />
        <rect x="39" y="39" width="18" height="13" rx="3" stroke="currentColor" strokeWidth="2.5" fill="currentColor" fillOpacity="0.14" />
      </symbol>
      {/* 看板：三列 + 列内卡片（语雀 Add tab 同款语义）。 */}
      <symbol id={DATA_TABLE_KANBAN_ICON_ID} viewBox="0 0 72 72" fill="none">
        <rect x="9" y="14" width="54" height="44" rx="6" stroke="currentColor" strokeWidth="3" />
        <path d="M27 14V58M45 14V58" stroke="currentColor" strokeWidth="3" />
        <rect x="13" y="21" width="10" height="9" rx="2.5" fill="currentColor" fillOpacity="0.14" />
        <rect x="31" y="21" width="10" height="14" rx="2.5" fill="currentColor" fillOpacity="0.14" />
        <rect x="49" y="21" width="10" height="6" rx="2.5" fill="currentColor" fillOpacity="0.14" />
      </symbol>
    </>
  );
}

interface DataTableCardProps {
  editor?: unknown;
  cardValue?: unknown;
  updateCardValue?: (value: DataTableCardValue) => void;
  cardType?: string;
  template?: DataTableTemplate;
}

/**
 * 从卡组件拿到的内核编辑器面（闭源，字段全可选；缺任何一个都静默降级）。
 * 仅用于**外部改动跟随**：撤销/重做只会重置模型卡值，内核不会把新 `cardValue` prop 重推给
 * 自定义卡的 React 代理（实测：`eoe.forceUpdate` 用的是旧 props）⇒ 必须自己从模型节点读回。
 */
interface KernelCardEditor {
  on?(event: string, listener: () => void): unknown;
  off?(event: string, listener: () => void): unknown;
  kernel?: {
    document?: {
      getNodeById?(id: string): { attrs?: { value?: unknown } } | null;
    };
  };
}

/** 移动端工作区顶栏的当前文档标题（多候选时唯一匹配用；桌面没有这个输入 ⇒ undefined）。 */
function currentMobileDocTitle(): string | undefined {
  const value = document.querySelector<HTMLInputElement>(".toolbar__title")?.value?.trim();
  return value || undefined;
}

/** 移动端：读候选文档标题（只是给「多候选唯一匹配」用；失败一律当作读不到）。 */
async function readMobileNoteTitle(id: string): Promise<string | undefined> {
  try {
    const note = await native.readNote(id);
    return note?.title;
  } catch {
    return undefined;
  }
}

/** 宿主文档 id：优先从编辑器实例，其次从最近的 `[data-note-id]` 宿主（EditorTab 打的那一层）。 */
function hostNoteIdOf(root: HTMLElement | null, editor: unknown): string | undefined {
  if (root) {
    const holder = root.closest("[data-note-id]") as HTMLElement | null;
    const fromDom = holder?.dataset.noteId?.trim();
    if (fromDom) return fromDom;
  }
  const ed = editor as { noteId?: unknown; getNoteId?: () => unknown } | undefined;
  if (typeof ed?.noteId === "string" && ed.noteId.trim()) return ed.noteId.trim();
  try {
    const value = typeof ed?.getNoteId === "function" ? ed.getNoteId() : "";
    if (typeof value === "string" && value.trim()) return value.trim();
  } catch {
    // 内核实例可能已销毁：静默降级到 DOM 判据。
  }
  return undefined;
}

interface ViewCallbacks {
  onCellChange?: (recordId: string, fieldId: string, cellValue: unknown) => void;
  onFlush?: () => void;
  onCompositionStart?: () => void;
  onCompositionEnd?: () => void;
  onAddRow?: () => void;
  onDeleteRow?: (recordId: string) => void;
  onAddField?: (type: BitableFieldType) => void;
  onDeleteField?: (fieldId: string) => void;
  onRenameField?: (fieldId: string, name: string) => void;
  onChangeFieldType?: (fieldId: string, type: BitableFieldType) => boolean;
  onSaveFieldOptions?: (fieldId: string, options: DataTableSelectOptionDraft[]) => boolean;
  onAddFiles?: (recordId: string, fieldId: string, files: File[]) => void;
  onPickFiles?: (recordId: string, fieldId: string) => void;
  onRemoveAttachment?: (recordId: string, fieldId: string, filename: string) => void;
  onPatchView?: (patch: Partial<BitableView>) => boolean;
}

function ViewBody({
  value,
  mode,
  noteId,
  callbacks,
  previewEnabled = true,
}: {
  value: DataTableCardValue;
  mode: "edit" | "view";
  noteId?: string;
  callbacks?: ViewCallbacks;
  /** 移动端只读卡：图片/封面/文件 chip 只展示，不调桌面 preview（默认 true 保持桌面行为）。 */
  previewEnabled?: boolean;
}) {
  const view = activeViewOf(value);
  const kind = view?.type === "kanban" ? "kanban" : view?.type === "gallery" ? "gallery" : "grid";
  /** 三视图统一走 core 的 applyViewToRecords（筛选 + 排序）；无配置时返回原 records 引用。 */
  const records = visibleRecordsOf(value, view);
  const visibleValue: DataTableCardValue = records === value.records ? value : { ...value, records };
  /** 有筛选且把记录全过滤掉 ≠ 表里没有记录：空态文案要说清，否则像数据丢了。 */
  const filteredEmptyNote = records.length === 0 && value.records.length > 0 ? "没有符合筛选条件的记录" : undefined;
  if (kind === "kanban") {
    return (
      <KanbanView
        value={visibleValue}
        mode={mode}
        noteId={noteId}
        previewEnabled={previewEnabled}
        onPatchView={callbacks?.onPatchView}
        onCellChange={callbacks?.onCellChange}
        onFlush={callbacks?.onFlush}
      />
    );
  }
  if (kind === "gallery") {
    return <GalleryView value={visibleValue} mode={mode} noteId={noteId} previewEnabled={previewEnabled} emptyNote={filteredEmptyNote} />;
  }
  return (
    <GridView
      value={visibleValue}
      emptyNote={filteredEmptyNote}
      mode={mode}
      noteId={noteId}
      previewEnabled={previewEnabled}
      onCellChange={callbacks?.onCellChange}
      onFlush={callbacks?.onFlush}
      onCompositionStart={callbacks?.onCompositionStart}
      onCompositionEnd={callbacks?.onCompositionEnd}
      onAddRow={callbacks?.onAddRow}
      onDeleteRow={callbacks?.onDeleteRow}
      onAddField={callbacks?.onAddField}
      onDeleteField={callbacks?.onDeleteField}
      onRenameField={callbacks?.onRenameField}
      onChangeFieldType={callbacks?.onChangeFieldType}
      onSaveFieldOptions={callbacks?.onSaveFieldOptions}
      onAddFiles={callbacks?.onAddFiles}
      onPickFiles={callbacks?.onPickFiles}
      onRemoveAttachment={callbacks?.onRemoveAttachment}
    />
  );
}

/**
 * 编辑态：受控 input 只改**本地草稿**；防抖 300ms 后才 `updateCardValue`（一次 = 一个撤销事务）。
 * 失焦 / 加行 / 加字段 / 切视图 / 附件增删立即落盘；卸载时补写最后一个防抖窗口。
 */
function DataTableCardEditor({ editor, cardValue, updateCardValue, template = "grid" }: DataTableCardProps) {
  /**
   * 移动端编辑态：内核在**编辑**文档时挂的就是本组件（见文件尾「模式来源」），
   * 这里只额外补移动端输入跟随 / 触屏几何 / 隐藏桌面专属面板。
   */
  const [mobile] = useState(isMobileHost);
  const incoming = useMemo(() => decodeDataTableValue(cardValue), [cardValue]);
  /** 首次渲染的草稿：共享 initValue ⇒ 重新生成 id（首帧不写文档）。 */
  const initialRef = useRef<DataTableCardValue | null>(null);
  if (initialRef.current === null) {
    initialRef.current = isTemplateValueOf(incoming, template)
      ? createDataTableValue(template)
      : incoming;
  }
  const initialDraft = initialRef.current as DataTableCardValue;
  const [draft, setDraft] = useState<DataTableCardValue>(initialDraft);
  const draftRef = useRef<DataTableCardValue>(initialDraft);
  const rootRef = useRef<HTMLDivElement>(null);
  const [noteId, setNoteId] = useState<string | undefined>(undefined);
  const [notices, setNotices] = useState<Notice[]>([]);
  /** 「转为多维表文档」确认框 / 执行状态（失败信息留在框内，原卡不动）。 */
  const [convertOpen, setConvertOpen] = useState(false);
  const [convertBusy, setConvertBusy] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [convertKept, setConvertKept] = useState<{ id: string; title: string } | null>(null);
  const aliveRef = useRef(true);
  /** 最近一次**从模型节点读到**的卡值对象（引用比较，避免每次正文输入都 JSON.stringify 大卡值）。 */
  const lastModelValueRef = useRef<unknown>(null);
  const updateRef = useRef(updateCardValue);
  updateRef.current = updateCardValue;
  /** 最近一次**本卡写出去**的卡值（用于区分"自己的回显"与"外部改动/撤销"）。 */
  const lastWrittenRef = useRef<string | null>(null);
  const pendingRef = useRef<DataTableCardValue | null>(null);
  const timerRef = useRef<number | null>(null);
  /** IME 组合态：组合期间只更新草稿、不排落盘（否则内核 rerender 可能打断候选词）。 */
  const composingRef = useRef(false);
  const softNoticeRef = useRef(false);
  /** 跨文档粘贴补全：已成功改写的源引用（key → 目标文档引用），重复渲染 / 撤销回旧值都不再调 IPC。 */
  const copiedAssetRef = useRef(new Map<string, DataTableAttachmentRef>());
  /** 复制失败的源引用（key → 失败项）：失败项已从卡值丢弃，再出现时只提示、不再调 IPC。 */
  const failedAssetRef = useRef(new Map<string, DataTableAssetCopyFailure>());
  /** 同一张卡同一时刻只允许一批复制在跑（单飞）。 */
  const assetCopyingRef = useRef(false);
  /** 一批复制结束后 +1：补扫「复制期间新粘进来」的跨文档引用。 */
  const [assetScanTick, setAssetScanTick] = useState(0);

  useEffect(() => {
    aliveRef.current = true;
    setNoteId(hostNoteIdOf(rootRef.current, editor));
    // 移动端没有 data-note-id、内核也不带 noteId ⇒ 挂载时**不猜**（标签存档可能是上一会话留下的旧键）；
    // 真正的宿主 id 在附件上传那一刻现取（见 addFiles），成功后再回填给跨文档附件补全用。
    return () => { aliveRef.current = false; };
  }, [editor]);

  // 移动端：聚焦卡内输入后把它滚进可视区（键盘 / 底部 dock 不遮挡当前输入）；桌面不装。
  useEffect(() => {
    if (!mobile) return;
    const root = rootRef.current;
    if (!root) return;
    return installMobileInputReveal(root);
  }, [mobile]);

  // 宿主文档变了（同一组件实例被换文档复用）：旧的「已复制/已失败」缓存属于旧宿主，清掉重扫。
  useEffect(() => {
    copiedAssetRef.current.clear();
    failedAssetRef.current.clear();
  }, [noteId]);

  const setNotice = useCallback((key: string, kind: NoticeKind | null, text: string | null) => {
    setNotices((prev) => {
      const rest = prev.filter((notice) => notice.key !== key);
      return kind && text ? [...rest, { key, kind, text }] : rest;
    });
  }, []);

  // 打开一张历史大卡时就给出上限提示（新卡不会命中）。只在首帧跑一次，避免每次输入重复算。
  useEffect(() => {
    const caps = dataTableCapsOf(initialDraft);
    if (!caps.ok) setNotice("cap", "error", capMessage(caps));
    else if ("soft" in caps && caps.soft) {
      softNoticeRef.current = true;
      setNotice("soft", "warn", capMessage(caps));
    }
    // initialDraft / setNotice 在组件生命周期内稳定。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  /** 立即把待写值交给内核（同步写；内核会再 rerender 本组件，回显会被 adoptExternal 忽略）。 */
  const flush = useCallback(() => {
    clearTimer();
    const next = pendingRef.current;
    pendingRef.current = null;
    if (!next) return;
    lastWrittenRef.current = jsonOf(next);
    try {
      updateRef.current?.(next);
    } catch {
      // 卡已销毁/内核正在卸载：吞掉，绝不因自动保存打断用户交互（数据仍在本地草稿里）。
      // 并把 lastWritten 清掉：下次 contentchange 仍能让模型值回灌，UI 不陪着错误值飘。
      lastWrittenRef.current = null;
    }
  }, [clearTimer]);

  const schedule = useCallback((next: DataTableCardValue) => {
    pendingRef.current = next;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      flush();
    }, DATA_TABLE_COMMIT_DEBOUNCE_MS);
  }, [clearTimer, flush]);

  /**
   * 采纳一份「不是本卡刚写出去」的卡值：取消待写，跟随外部状态（撤销/重做/他端/历史）。
   * 共享 initValue 的外部回灌（撤销回到刚插入的状态）使用首帧那份「重新生成 id」的草稿，
   * 保证本卡 id 始终唯一。
   */
  const adoptExternal = useCallback((external: DataTableCardValue) => {
    const next = isTemplateValueOf(external, template) ? initialRef.current as DataTableCardValue : external;
    if (next === draftRef.current) return;
    const externalJson = jsonOf(next);
    if (externalJson === jsonOf(draftRef.current)) return;
    if (lastWrittenRef.current !== null && externalJson === lastWrittenRef.current) return;
    clearTimer();
    pendingRef.current = null;
    lastWrittenRef.current = null;
    draftRef.current = next;
    setDraft(next);
  }, [clearTimer, template]);

  // 外部改动（撤销/重做/他端同步/历史恢复）：跟随刷新，并**取消**待写，避免把旧草稿再写回去。
  // 自己的回显（JSON 等于 lastWritten / 当前草稿）一律忽略。
  useEffect(() => {
    adoptExternal(incoming);
  }, [incoming, adoptExternal]);

  /**
   * 撤销/重做的**唯一补丁**：内核只重置模型卡值 + 让卡壳 forceUpdate，不会把新 cardValue 推给
   * 自定义卡 React 代理（实测：撤销后 prop 仍是旧值，卡内输入框会停留在旧文本）。
   * ⇒ 订阅编辑器的 contentchange，按卡节点 id 从模型读回当前值；自己的写入用 lastWritten 识别。
   */
  useEffect(() => {
    const ed = editor as KernelCardEditor | undefined;
    if (typeof ed?.on !== "function") return;
    const syncFromModel = () => {
      const cardEl = rootRef.current?.closest("ne-card") as (HTMLElement & { id?: string }) | null;
      const nodeId = cardEl?.id;
      const documentModel = ed.kernel?.document;
      const getNodeById = documentModel?.getNodeById;
      if (!nodeId || typeof getNodeById !== "function") return;
      let raw: unknown;
      try { raw = getNodeById.call(documentModel, nodeId)?.attrs?.value; } catch { return; }
      if (!raw || raw === lastModelValueRef.current) return;
      lastModelValueRef.current = raw;
      adoptExternal(decodeDataTableValue(raw));
    };
    ed.on("contentchange", syncFromModel);
    return () => { ed.off?.("contentchange", syncFromModel); };
  }, [adoptExternal, editor]);

  // 卸载（关标签/切文档）补写最后一个防抖窗口内的输入。
  useEffect(() => () => {
    if (pendingRef.current) flush();
  }, [flush]);

  const onCompositionStart = useCallback(() => {
    composingRef.current = true;
    clearTimer();
  }, [clearTimer]);

  const onCompositionEnd = useCallback(() => {
    composingRef.current = false;
    if (pendingRef.current) schedule(pendingRef.current);
  }, [schedule]);

  /**
   * 应用一份新草稿（唯一写入口）：
   * - `next === draft` = no-op；
   * - 提交前查上限；触顶且**仍在增长** → 拒绝并提示（缩减 / 清理永远放行）；
   * - 软限只提示不拦；硬限与单元格 / 行 / 字段触顶拦增长。
   */
  const applyDraft = useCallback((next: DataTableCardValue, immediate: boolean): boolean => {
    const current = draftRef.current;
    if (next === current) return false;
    const nextCaps = dataTableCapsOf(next);
    if (!nextCaps.ok) {
      const currentCaps = dataTableCapsOf(current);
      const shrinking = !currentCaps.ok && nextCaps.actual < currentCaps.actual;
      if (!shrinking) {
        setNotice("cap", "error", capMessage(nextCaps));
        return false;
      }
    }
    if (nextCaps.ok) {
      if ("soft" in nextCaps && nextCaps.soft) {
        softNoticeRef.current = true;
        setNotice("soft", "warn", capMessage(nextCaps));
      } else if (softNoticeRef.current) {
        softNoticeRef.current = false;
        setNotice("soft", null, null);
      }
      setNotice("cap", null, null);
    }
    draftRef.current = next;
    setDraft(next);
    if (immediate) {
      pendingRef.current = next;
      flush();
      return true;
    }
    if (composingRef.current) {
      // 组合中：只记待写值；compositionend 时再排 300ms。
      pendingRef.current = next;
      clearTimer();
      return true;
    }
    schedule(next);
    return true;
  }, [clearTimer, flush, schedule, setNotice]);

  /**
   * 跨文档粘贴补全（P2a）：卡值里出现「url 的 noteId ≠ 宿主 noteId」的附件 ⇒ 把字节复制到本文档
   * 并就地重写引用；失败项丢弃引用 + 卡内提示。只在编辑态运行（viewer 只读、不写盘）。
   *
   * 防重入 / 防死循环：
   * - `assetCopyingRef` = 单飞：一批没落地前，后续检测直接返回；
   * - `copiedAssetRef` / `failedAssetRef` = 已处理集合：同一源引用只调一次 IPC（撤销回旧值也只用缓存）；
   * - 成功改写后引用已指向宿主文档，下一次检测天然为空；`assetScanTick` 只补扫复制期间新出现的引用。
   */
  useEffect(() => {
    if (!noteId || !aliveRef.current || assetCopyingRef.current) return;
    const scanned = collectCrossDocumentAssetRefs(draftRef.current, noteId);
    if (scanned.length === 0) return;

    const knownRewrites = new Map<string, DataTableAttachmentRef>();
    const drops = new Set<string>();
    const knownFailures: DataTableAssetCopyFailure[] = [];
    const pendingBySource = new Map<string, DataTableAttachmentRef[]>();
    for (const item of scanned) {
      const copied = copiedAssetRef.current.get(item.key);
      if (copied) {
        knownRewrites.set(item.key, copied);
        continue;
      }
      const failed = failedAssetRef.current.get(item.key);
      if (failed) {
        drops.add(item.key);
        knownFailures.push(failed);
        continue;
      }
      const list = pendingBySource.get(item.sourceNoteId);
      if (list) list.push(item.ref);
      else pendingBySource.set(item.sourceNoteId, [item.ref]);
    }

    if (knownRewrites.size > 0 || drops.size > 0) {
      const next = applyAttachmentCopyOutcome(draftRef.current, knownRewrites, drops);
      if (next !== draftRef.current && !applyDraft(next, true)) {
        setNotice("asset-copy", "error", "附件引用改写后卡值超过上限，没有写回");
        return;
      }
    }
    if (knownFailures.length > 0) setNotice("asset-copy", "error", assetCopyFailureMessage(knownFailures));
    if (pendingBySource.size === 0) return;

    const pendingCount = [...pendingBySource.values()].reduce((sum, refs) => sum + refs.length, 0);
    assetCopyingRef.current = true;
    setNotice("asset-copy", "info", "正在把 " + pendingCount + " 个附件复制到本文档…");
    void (async () => {
      const rewrites = new Map<string, DataTableAttachmentRef>();
      const failedKeys = new Set<string>();
      const failures: DataTableAssetCopyFailure[] = [];
      for (const [sourceNoteId, refs] of pendingBySource) {
        let result: Awaited<ReturnType<typeof copyDataTableAssetsToDocument>>;
        try {
          result = await copyDataTableAssetsToDocument(sourceNoteId, noteId, refs);
        } catch (error) {
          const reason = error instanceof Error && error.message ? error.message : "附件复制失败";
          for (const ref of refs) {
            const key = crossDocumentAssetKey(sourceNoteId, ref.filename);
            const failure = { filename: ref.filename, name: ref.name || ref.filename || "附件", reason };
            failedAssetRef.current.set(key, failure);
            failedKeys.add(key);
            failures.push(failure);
          }
          continue;
        }
        for (const failure of result.failures) {
          if (!failure.filename) continue;
          const key = crossDocumentAssetKey(sourceNoteId, failure.filename);
          failedAssetRef.current.set(key, failure);
          failedKeys.add(key);
          failures.push(failure);
        }
        // 返回的 refs 顺序 = 入参首次出现顺序且剔除失败项（见 dataTableAssetCopy 文件头）。
        const failedNames = new Set(result.failures.map((failure) => failure.filename).filter(Boolean));
        const passed = refs.filter((ref) => !failedNames.has(ref.filename));
        passed.forEach((ref, index) => {
          const key = crossDocumentAssetKey(sourceNoteId, ref.filename);
          const next = result.refs[index];
          if (!next || !next.filename || !next.url) {
            const failure = { filename: ref.filename, name: ref.name || ref.filename || "附件", reason: "主进程未返回该资产的复制结果" };
            failedAssetRef.current.set(key, failure);
            failedKeys.add(key);
            failures.push(failure);
            return;
          }
          copiedAssetRef.current.set(key, next);
          rewrites.set(key, next);
        });
      }

      // 卸载（关标签 / 切文档）后绝不写值：文件可能已复制，卡值留给下一次挂载重新检测。
      if (!aliveRef.current) return;
      assetCopyingRef.current = false;

      const next = applyAttachmentCopyOutcome(draftRef.current, rewrites, failedKeys);
      const applied = next === draftRef.current ? true : applyDraft(next, true);
      if (!applied) {
        setNotice("asset-copy", "error", "附件已复制到本文档，但卡值超过上限，引用没有写回");
      } else if (failures.length > 0) {
        setNotice("asset-copy", "error", assetCopyFailureMessage(failures));
      } else {
        setNotice("asset-copy", null, null);
      }
      // 复制期间可能又粘进来新的跨文档引用：补跑一轮检测。
      setAssetScanTick((tick) => tick + 1);
    })();
  }, [applyDraft, assetScanTick, draft, noteId, setNotice]);

  const changeCell = useCallback((recordId: string, fieldId: string, cellValue: unknown) => {
    const next = updateCell(draftRef.current, recordId, fieldId, cellValue);
    if (next === draftRef.current) return;
    applyDraft(next, false);
  }, [applyDraft]);

  const addRow = useCallback(() => {
    const current = draftRef.current;
    if (current.records.length >= DATA_TABLE_MAX_RECORDS) {
      setNotice("cap", "error", capMessage({ ok: false, reason: "records", limit: DATA_TABLE_MAX_RECORDS, actual: current.records.length }));
      return;
    }
    applyDraft(addRecord(current), true);
  }, [applyDraft, setNotice]);

  const removeRow = useCallback((recordId: string) => {
    applyDraft(deleteRecord(draftRef.current, recordId), true);
  }, [applyDraft]);

  const addField = useCallback((type: BitableFieldType) => {
    const current = draftRef.current;
    if (current.fields.length >= DATA_TABLE_MAX_FIELDS) {
      setNotice("cap", "error", capMessage({ ok: false, reason: "fields", limit: DATA_TABLE_MAX_FIELDS, actual: current.fields.length }));
      return;
    }
    applyDraft(addFieldOfType(current, type), true);
  }, [applyDraft, setNotice]);

  const removeField = useCallback((fieldId: string) => {
    applyDraft(deleteFieldOp(draftRef.current, fieldId), true);
  }, [applyDraft]);

  const renameField = useCallback((fieldId: string, name: string) => {
    applyDraft(renameFieldOp(draftRef.current, fieldId, name), true);
  }, [applyDraft]);

  /** 改字段类型：ops 已拦 caps / 主字段 / 同类型；这里只负责一次落盘并回报是否成功。 */
  const changeFieldType = useCallback((fieldId: string, type: BitableFieldType): boolean => {
    return applyDraft(changeFieldTypeOp(draftRef.current, fieldId, type), true);
  }, [applyDraft]);

  /** 选项管理保存：删除 → 改名（含环）→ 新增都由 core ops 组合，一次落一份卡值。 */
  const saveFieldOptions = useCallback((fieldId: string, options: DataTableSelectOptionDraft[]): boolean => {
    const current = draftRef.current;
    const next = applySelectOptionDrafts(current, fieldId, options);
    if (next === current) return true;
    return applyDraft(next, true);
  }, [applyDraft]);

  const switchViewType = useCallback((type: BitableViewType) => {
    const current = draftRef.current;
    const existing = current.views.find((view) => view.type === type);
    applyDraft(existing ? setActiveView(current, existing.id) : addView(current, type), true);
  }, [applyDraft]);

  /** 视图配置（看板分组 / 筛选 / 排序）统一一次 applyDraft；返回 false = 卡值触顶没写。 */
  const patchActiveView = useCallback((patch: Partial<BitableView>): boolean => {
    const current = draftRef.current;
    return applyDraft(patchView(current, current.activeViewId, patch), true);
  }, [applyDraft]);

  const addFiles = useCallback((recordId: string, fieldId: string, files: File[]) => {
    if (files.length === 0) return;
    const snapshot = draftRef.current;
    const record = snapshot.records.find((item) => item.id === recordId);
    const field = snapshot.fields.find((item) => item.id === fieldId);
    if (!record || !field) return;
    const liveCount = attachmentCountOfRecord(record, snapshot.fields);
    const remaining = DATA_TABLE_MAX_ATTACHMENTS_PER_RECORD - liveCount;
    if (remaining <= 0) {
      setNotice("attach", "error", `每条记录最多 ${DATA_TABLE_MAX_ATTACHMENTS_PER_RECORD} 个附件；请先移除一些再添加`);
      return;
    }
    const accepted = files.slice(0, remaining);
    const skipped = files.length - accepted.length;
    // 字节上限预检：附件**文件**字节不算，但每个引用的元数据会占卡值；宁可先拒也不留孤儿附件。
    const projected = dataTableCardJsonBytes(snapshot) + accepted.length * DATA_TABLE_ATTACHMENT_REF_ESTIMATE_BYTES;
    if (projected > DATA_TABLE_MAX_BYTES) {
      setNotice("attach", "error", `卡值将超过 ${formatKb(DATA_TABLE_MAX_BYTES)} 上限（附件引用元数据也计入，附件文件本身不计）；这批附件没有加入，建议转为多维表文档`);
      return;
    }
    setNotice("upload", "info", `正在上传 ${accepted.length} 个附件…`);
    void (async () => {
      // 宿主 id：data-note-id（桌面）→ 移动端标签存档（**现取**，避免用上一会话的旧键）→ 已解析状态。
      const direct = hostNoteIdOf(rootRef.current, editor);
      const note = direct
        ?? (mobile
          ? await resolveMobileHostNoteId({ currentTitle: currentMobileDocTitle(), readTitle: readMobileNoteTitle })
          : noteId);
      if (!note) {
        if (!aliveRef.current) return;
        setNotice("upload", null, null);
        setNotice("attach", "error", "找不到宿主文档 id，附件没有上传（不会写进别的文档）");
        return;
      }
      // 解析成功 = 宿主确定；回填状态让跨文档附件补全（依赖 noteId）在移动端也能跑。
      if (note !== noteId) setNoteId(note);
      let result: Awaited<ReturnType<typeof uploadDataTableFiles>>;
      try {
        result = await uploadDataTableFiles(accepted, note);
      } catch (error) {
        if (!aliveRef.current) return;
        setNotice("upload", null, null);
        setNotice("attach", "error", error instanceof Error ? error.message : "附件上传失败");
        return;
      }
      if (!aliveRef.current) return;
      setNotice("upload", null, null);

      // 上传期间草稿可能变了：以**最新草稿**的剩余额度为准，超出的引用不写入。
      const latest = draftRef.current;
      const latestRecord = latest.records.find((item) => item.id === recordId);
      const latestRemaining = latestRecord
        ? Math.max(0, DATA_TABLE_MAX_ATTACHMENTS_PER_RECORD - attachmentCountOfRecord(latestRecord, latest.fields))
        : 0;
      const usable = result.refs.slice(0, latestRemaining);
      const overflow = result.refs.length - usable.length;
      let next = latest;
      for (const ref of usable) next = addAttachment(next, recordId, fieldId, ref);
      const applied = next === latest ? false : applyDraft(next, true);
      const failures = result.failures.map((failure) => failure.message);
      if (overflow > 0) failures.push(`每条记录最多 ${DATA_TABLE_MAX_ATTACHMENTS_PER_RECORD} 个附件，已跳过 ${overflow} 个`);
      if (skipped > 0) failures.push(`每条记录最多 ${DATA_TABLE_MAX_ATTACHMENTS_PER_RECORD} 个附件，已跳过 ${skipped} 个`);
      if (usable.length > 0 && !applied) failures.push("卡值已超上限，附件引用没有加入（文件已存入本文档资产）");
      setNotice("attach", failures.length > 0 ? "error" : null, failures.length > 0 ? failures.join("；") : null);
    })();
  }, [applyDraft, editor, mobile, noteId, setNotice]);

  const pickFiles = useCallback((recordId: string, fieldId: string) => {
    void pickDataTableFiles().then((files) => {
      if (aliveRef.current && files.length > 0) addFiles(recordId, fieldId, files);
    });
  }, [addFiles]);

  const removeAttachmentRef = useCallback((recordId: string, fieldId: string, filename: string) => {
    applyDraft(removeAttachment(draftRef.current, recordId, fieldId, filename), true);
  }, [applyDraft]);

  const dismissNotice = useCallback((key: string) => setNotice(key, null, null), [setNotice]);

  /** 打开发送前的确认框；每次重开都清掉上一轮错误/已保留文档标记。 */
  const openConvert = useCallback(() => {
    setConvertError(null);
    setConvertKept(null);
    setConvertOpen(true);
  }, []);

  const closeConvert = useCallback(() => {
    if (convertBusy) return;
    setConvertOpen(false);
    setConvertError(null);
  }, [convertBusy]);

  /**
   * 执行转换。失败时**原卡不动**：错误显示在确认框里，重新转换/取消都仍可用。
   * replace 阶段失败会保留已写入的新文档（避免丢数据），此时禁用确认防止重复创建。
   */
  const confirmConvert = useCallback(() => {
    if (convertBusy) return;
    const hostId = noteId ?? hostNoteIdOf(rootRef.current, editor);
    const cardEl = rootRef.current?.closest("ne-card") as HTMLElement | null;
    if (!hostId) {
      setConvertError("找不到宿主文档 id，无法把新文档建在同一目录（原卡未改动）");
      return;
    }
    if (!cardEl?.id) {
      setConvertError("找不到这张卡的节点 id，无法替换卡片（原卡未改动）");
      return;
    }
    const summary = noteRefHost()?.listNotes().find((note) => note.id === hostId);
    if (!summary) {
      // 不把「找不到宿主目录」静默回落成默认笔记本：那会把新文档建到别的笔记本里。
      setConvertError("找不到宿主文档的目录位置，无法保证建在同一笔记本（原卡未改动）");
      return;
    }
    setConvertBusy(true);
    setConvertError(null);
    void (async () => {
      try {
        const result = await executeDataTableConversion({
          value: draftRef.current,
          hostNoteId: hostId,
          hostTitle: summary.title,
          parentId: summary.parentId ?? null,
          editor,
          cardElement: cardEl,
        }, createDataTableConvertDeps());
        if (!aliveRef.current) return;
        if (result.ok) {
          setConvertOpen(false);
          return;
        }
        setConvertError(result.error);
        if (result.keptDocument && result.noteId) {
          setConvertKept({ id: result.noteId, title: result.title || "多维表文档" });
        }
      } catch (error) {
        if (!aliveRef.current) return;
        setConvertError(error instanceof Error && error.message ? error.message : "转换失败（原卡未改动）");
      } finally {
        if (aliveRef.current) setConvertBusy(false);
      }
    })();
  }, [convertBusy, editor, noteId]);

  const gridHandlers = useMemo<ViewCallbacks>(() => ({
    onCellChange: changeCell,
    onFlush: flush,
    onCompositionStart,
    onCompositionEnd,
    onAddRow: addRow,
    onDeleteRow: removeRow,
    onAddField: addField,
    onDeleteField: removeField,
    onRenameField: renameField,
    onChangeFieldType: changeFieldType,
    onSaveFieldOptions: saveFieldOptions,
    onAddFiles: addFiles,
    onPickFiles: pickFiles,
    onRemoveAttachment: removeAttachmentRef,
    onPatchView: patchActiveView,
  }), [addField, addFiles, addRow, changeFieldType, changeCell, flush, onCompositionEnd, onCompositionStart, patchActiveView, pickFiles, removeAttachmentRef, removeField, removeRow, renameField, saveFieldOptions]);

  return (
    <div
      ref={rootRef}
      className="lake-data-table"
      data-mode="edit"
      data-mobile-edit={mobile ? "true" : undefined}
      data-event-boundary="card"
    >
      {/*
        移动端编辑态保留：视图切换（写 activeViewId）、加行/加字段、字段改名/改类型/选项、附件增删、单元格编辑。
        移动端**不提供**：筛选 / 排序 /「转为多维表」—— 它们是桌面 `ln-*` + 多维表筛选编辑器的组合面，
        移动端样式层不含这些原语（见 dataTableCard.css 的移动端编辑段落）；只读态本来就没有它们。
      */}
      <ViewBar
        value={draft}
        mode="edit"
        onSwitchType={switchViewType}
        onPatchViewConfig={mobile ? undefined : patchActiveView}
        onConvertToBitable={mobile ? undefined : openConvert}
      />
      <ViewBody value={draft} mode="edit" noteId={noteId} callbacks={gridHandlers} />
      {convertOpen && (
        <ConvertToBitableDialog
          value={draft}
          hostTitle={noteId ? noteRefHost()?.listNotes().find((note) => note.id === noteId)?.title : undefined}
          busy={convertBusy}
          error={convertError}
          keptNoteId={convertKept?.id ?? null}
          keptTitle={convertKept?.title ?? null}
          onCancel={closeConvert}
          onConfirm={confirmConvert}
        />
      )}
      {notices.length > 0 && (
        <div className="lake-data-table__notices">
          {notices.map((notice) => (
            <p key={notice.key} className={"lake-data-table__notice is-" + notice.kind} role={notice.kind === "error" ? "alert" : "status"}>
              <span>{notice.text}</span>
              <button
                type="button"
                className="lake-data-table__notice-close"
                aria-label="关闭提示"
                title="关闭提示"
                onClick={() => dismissNotice(notice.key)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 平台判据：移动端入口（src/mobile/main.tsx）在渲染前给 body 打 `lake-mobile`；
 * 与 mediaCardResize 同一口径。桌面/测试环境无标记 = 桌面语义。
 */
function isMobileHost(): boolean {
  return typeof document !== "undefined" && document.body.classList.contains("lake-mobile");
}

/**
 * 只读卡（桌面阅读态 + 移动端阅读态共用）：
 * - **零编辑面**：无 input / textarea / select、无 button、无编辑事件、无计时器、绝不调 updateCardValue；
 *   移动端阅读态的「本地切视图」入口随「阅读态零按钮」口径移除（要看别的视图先切编辑态，编辑态切换会写 activeViewId）；
 * - `previewEnabled=false` 时图片/封面/文件 chip 只展示，不调桌面 preview/openAssetEntry（移动端阅读态）。
 */
function DataTableCardReadOnly({ cardValue, previewEnabled = true }: {
  cardValue: unknown;
  previewEnabled?: boolean;
}) {
  const value = useMemo(() => decodeDataTableValue(cardValue), [cardValue]);
  const rootRef = useRef<HTMLDivElement>(null);
  const [noteId, setNoteId] = useState<string | undefined>(undefined);
  useEffect(() => { setNoteId(hostNoteIdOf(rootRef.current, undefined)); }, []);
  /** 只读态**不复制、不写盘**：跨文档引用按现状显示，给一条静态提示（可能裂图）。 */
  const crossDocumentCount = useMemo(
    () => (noteId ? collectCrossDocumentAssetRefs(value, noteId).length : 0),
    [noteId, value],
  );
  return (
    <div ref={rootRef} className="lake-data-table lake-data-table--view" data-mode="view" data-event-boundary="card">
      <ViewBar value={value} mode="view" />
      <ViewBody value={value} mode="view" noteId={noteId} previewEnabled={previewEnabled} />
      {crossDocumentCount > 0 && (
        <div className="lake-data-table__notices">
          <p className="lake-data-table__notice is-warn" role="status">
            <span>{crossDocumentCount + " 个附件来自其它文档；只读态不会复制，可能显示为裂图"}</span>
          </p>
        </div>
      )}
    </div>
  );
}

/** 阅读态：桌面 / 移动端同一份静态只读（移动端额外关掉桌面图片预览）。 */
function DataTableCardViewer({ cardValue }: DataTableCardProps) {
  const [mobile] = useState(isMobileHost);
  return <DataTableCardReadOnly cardValue={cardValue} previewEnabled={!mobile} />;
}

/**
 * 内核编辑入口（模式来源，P1 移动端编辑态）：
 * 内核给自定义块卡挂了**两个组件**——编辑态 `editorComponent`（vendor custom-card editor/e-block-node.ts 的 init）
 * 与阅读态 `viewerComponent`（viewer/v-block-node.ts 的 init），内核按文档 mode 二选一挂载。
 * ⇒ 本组件（editorComponent 入口）**只会在「文档编辑态」被挂载**：桌面与移动端编辑态都能直接编辑；
 *   阅读态走 `<DataTableCardViewer>`（viewerComponent 入口），保持零编辑面。
 * 锁定 / 已删除文档：移动端外壳强制 `editing=false`（NotePaneHost 的 `editing && !editLocked`、gone 覆盖）
 * ⇒ 内核本来就是 viewer，仍严格只读；卡内不需要再判一次锁。
 */
function DataTableCard(props: DataTableCardProps) {
  return <DataTableCardEditor {...props} />;
}

/** 卡片描述里**与 React 无关**的部分（同名同形对齐全仓 customCard 约定）。 */
export const DATA_TABLE_CARD_META = {
  name: DATA_TABLE_CARD_NAME,
  cardType: "block" as const,
  slash: {
    icon: DATA_TABLE_ICON_ID,
    mainSearch: DATA_TABLE_MAIN_SEARCH,
    label: "数据表",
    description: "在文档里直接编辑",
    keywords: ["table", "数据表", "表格", "多维表", "bitable", "grid"],
  },
  initValue: DATA_TABLE_INITIAL_VALUE,
  writeText: (value: unknown): string => dataTableWriteText(value),
  writeHtml: (value: unknown): string => dataTableWriteHtml(value),
};

export const DATA_TABLE_GALLERY_CARD_META = {
  ...DATA_TABLE_CARD_META,
  name: DATA_TABLE_GALLERY_CARD_NAME,
  slash: {
    ...DATA_TABLE_CARD_META.slash,
    mainSearch: DATA_TABLE_GALLERY_MAIN_SEARCH,
    icon: DATA_TABLE_GALLERY_ICON_ID,
    label: "画册",
    description: "封面墙展示记录",
    keywords: ["gallery", "画册", "图库", "封面", "table"],
  },
  initValue: DATA_TABLE_GALLERY_INITIAL_VALUE,
};

export const DATA_TABLE_KANBAN_CARD_META = {
  ...DATA_TABLE_CARD_META,
  name: DATA_TABLE_KANBAN_CARD_NAME,
  slash: {
    ...DATA_TABLE_CARD_META.slash,
    mainSearch: DATA_TABLE_KANBAN_MAIN_SEARCH,
    icon: DATA_TABLE_KANBAN_ICON_ID,
    label: "看板",
    description: "按单选字段分组",
    keywords: ["kanban", "看板", "状态", "分组", "table"],
  },
  initValue: DATA_TABLE_KANBAN_INITIAL_VALUE,
};

/**
 * 内核的 React 代理会给卡片组件传 `ref`（vendor `eot.render` → `createElement(e, {..., ref})`），
 * 函数组件不 forwardRef 会刷一条 React 警告。三个入口共用同一份实现，只固定 template。
 */
function makeEditorComponent(template: DataTableTemplate) {
  return forwardRef<unknown, DataTableCardProps>(function DataTableEditorComponent(props, _ref) {
    return <DataTableCard editor={props.editor} cardValue={props.cardValue} updateCardValue={props.updateCardValue} template={template} />;
  });
}

const DataTableEditorComponent = makeEditorComponent("grid");
const DataTableGalleryEditorComponent = makeEditorComponent("gallery");
const DataTableKanbanEditorComponent = makeEditorComponent("kanban");

const DataTableViewerComponent = forwardRef<unknown, DataTableCardProps>(function DataTableViewerComponent(props, _ref) {
  return <DataTableCardViewer cardValue={props.cardValue} />;
});

/** 内核注册用的完整卡片描述（组件 + meta）。 */
export const dataTableCardConfig = {
  ...DATA_TABLE_CARD_META,
  editorComponent: DataTableEditorComponent,
  viewerComponent: DataTableViewerComponent,
};

export const dataTableGalleryCardConfig = {
  ...DATA_TABLE_GALLERY_CARD_META,
  editorComponent: DataTableGalleryEditorComponent,
  viewerComponent: DataTableViewerComponent,
};

export const dataTableKanbanCardConfig = {
  ...DATA_TABLE_KANBAN_CARD_META,
  editorComponent: DataTableKanbanEditorComponent,
  viewerComponent: DataTableViewerComponent,
};

/**
 * 把本卡追加进内核 `customCard.cards`（幂等；必须在 prepareCustomCards 之前调用）。
 * 三个入口共用组件，只有 name / initValue / 斜杠项不同；图标 sprite 只由第一张卡注入一次
 * （三张卡引用同一个 symbol id，重复注入会产生重复 id）。
 */
export function registerDataTableCard(config: Record<string, unknown>): void {
  appendCustomCard(config, DATA_TABLE_CARD_NAME, dataTableCardConfig, DataTableIconSymbol);
  appendCustomCard(config, DATA_TABLE_GALLERY_CARD_NAME, dataTableGalleryCardConfig);
  appendCustomCard(config, DATA_TABLE_KANBAN_CARD_NAME, dataTableKanbanCardConfig);
}

/** 把三个斜杠项加进「小工具」分组（官方口径；幂等，其它组一字不动）。 */
export function withDataTableSlashItem(groups: unknown[]): unknown[] {
  return DATA_TABLE_SLASH_ITEMS.reduce(
    (next, item) => withCustomCardSlashItem(next, item, CUSTOM_CARD_SLASH_GROUP_TITLE),
    groups,
  );
}

// 兼容旧 spike 的导入名（测试/未来迁移用；实现都在 core ops 或 model）。
export {
  DATA_TABLE_MAX_BYTES,
  DATA_TABLE_MAX_CELLS,
  DATA_TABLE_MAX_FIELDS,
  DATA_TABLE_MAX_RECORDS,
  DATA_TABLE_SOFT_BYTES,
  decodeDataTableValue,
};
export type { DataTableCardValue };
