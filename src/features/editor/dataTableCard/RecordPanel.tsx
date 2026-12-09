/**
 * 画册 / 看板「记录面板」（261209）：点卡片 → 右侧记录面板，字段编辑复用 cells 的编辑原语。
 *
 * 为什么放在卡组件顶层（而不是各视图内部）：同一时刻只有一个面板、一处草稿。面板只接收
 * **当前草稿**与父层已接好的写回调，不改卡值副本 —— 每次字段改动仍走 DataTableCardEditor 的
 * applyDraft（300ms 防抖 / 上限检查 / 一次撤销事务），关闭时父层 flush 未落盘的输入。
 *
 * 形态（对齐语雀实测）：
 * - 桌面：固定右侧浮层（宽 360，不遮整页），无遮罩；
 * - 移动端：底部 Sheet + 遮罩（`data-mobile` + CSS 的 `body.lake-mobile` 分支），
 *   输入跟随复用 installMobileInputReveal（键盘 / dock 不遮挡当前输入）。
 *
 * 不做的：每行正文（用户确认只对齐字段编辑）。表格视图仍是行内编辑（不挂本面板）：
 * 只有画册 / 看板在编辑态把卡片主体点击接到 onOpenRecord。
 *
 * 内核快捷键：面板是 portal，不在卡壳 / 卡根的 DOM 子树里 ⇒ 自己打 `data-event-boundary="card"`
 * （内核按该边界判定「卡内输入」，与卡根同一机制），并在面板根上截住按键冒泡。
 * Esc / 外点关闭由面板自己接管（Esc 走 document capture，避免被面板根的按键截断抢先）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, X } from "lucide-react";
import type { BitableField, BitableFieldType } from "../../../core/bitable/types.js";
import type { DataTableCardValue } from "../../../core/dataTableCard/value.js";
import { EditableCell, type CellHandlers } from "./cells.js";
import { DATA_TABLE_FIELD_TYPES, DATA_TABLE_FIELD_TYPE_LABEL } from "./model.js";
import { installMobileInputReveal } from "./mobileInputReveal.js";

/** 父层（DataTableCardEditor）的写入口：与 GridView 的 ViewCallbacks 同形，只为面板裁出用到的部分。 */
export interface RecordPanelCallbacks {
  onCellChange?: (recordId: string, fieldId: string, cellValue: unknown) => void;
  onFlush?: () => void;
  onCompositionStart?: () => void;
  onCompositionEnd?: () => void;
  onAddFiles?: (recordId: string, fieldId: string, files: File[]) => void;
  onPickFiles?: (recordId: string, fieldId: string) => void;
  onRemoveAttachment?: (recordId: string, fieldId: string, filename: string) => void;
  /** 「+ 字段」走卡组件现有的 addField 流程（字段数上限 / 默认名 / 单选默认选项都由它保证）。 */
  onAddField?: (type: BitableFieldType) => void;
}

export interface RecordPanelProps {
  /** 卡值草稿（**未筛选**的完整记录；筛选只影响视图，不应让面板里的记录消失）。 */
  value: DataTableCardValue;
  recordId: string;
  noteId?: string;
  /** 移动端形态：底部 Sheet + 遮罩；桌面 = 右侧浮层。 */
  mobile?: boolean;
  callbacks: RecordPanelCallbacks;
  onClose: () => void;
}

export function RecordPanel({ value, recordId, noteId, mobile = false, callbacks, onClose }: RecordPanelProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [addFieldOpen, setAddFieldOpen] = useState(false);

  const record = useMemo(() => value.records.find((item) => item.id === recordId), [recordId, value.records]);
  const primary = value.fields[0];

  /**
   * 关闭 = 先 flush 防抖窗口内的输入（父层 applyDraft 的待写值），再交给父层卸载面板。
   * 面板不另存一份卡值 —— 关闭前最后一次输入也必须已经交给 applyDraft。
   */
  const close = useCallback(() => {
    const active = document.activeElement;
    callbacks.onFlush?.();
    // 只有焦点还在面板里才归还焦点；点外关闭时把焦点抢回来反而打断用户刚点的控件。
    if (rootRef.current && active instanceof HTMLElement && rootRef.current.contains(active)) {
      previousFocusRef.current?.focus?.({ preventScroll: true });
    }
    onClose();
  }, [callbacks, onClose]);

  /** 事件监听只注册一次（close 可能随父层 render 变化，用 ref 取最新）。 */
  const closeRef = useRef(close);
  closeRef.current = close;

  // Esc / 外点关闭：
  // - Esc 挂 document **capture**：面板根会在 keydown 冒泡阶段截住按键（防止落到内核快捷键），
  //   冒泡阶段等不到 Esc；capture 阶段先跑，且不再向面板内继续传播（面板里没有需要先处理的 Esc）。
  // - 点画册 / 看板卡片不算外点：那一下由卡片自己的 click 负责打开 / 切换记录（同卡不闪）。
  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".lake-data-table__gallery-card, .lake-data-table__kanban-card")) return;
      closeRef.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest("[data-escape-reset]")) return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  // 面板内按键不冒泡到内核：与卡根同一条 data-event-boundary 之外，再在面板根截断冒泡。
  // 只截冒泡（不 preventDefault）⇒ 输入法 / 原生控件行为不受影响；Esc 走上面的 document capture。
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const stopKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape") return;
      event.stopPropagation();
    };
    root.addEventListener("keydown", stopKeys);
    return () => root.removeEventListener("keydown", stopKeys);
  }, []);

  // 桌面：把焦点移进面板（不触发软键盘）；移动端不主动 focus，避免一开面板就弹键盘。
  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!mobile) rootRef.current?.focus?.({ preventScroll: true });
  }, [mobile]);

  // 移动端：键盘 / 底部 dock 不遮挡面板里的输入（与卡内表格同一套跟随）。
  useEffect(() => {
    if (!mobile) return;
    const root = rootRef.current;
    if (!root) return;
    return installMobileInputReveal(root);
  }, [mobile]);

  // 切换记录时回到面板顶部（否则新记录的字段停在上一张的滚动位置）。
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    setAddFieldOpen(false);
  }, [recordId]);

  if (!record || !primary) return null;

  const cellHandlersFor = (field: BitableField): CellHandlers => ({
    onCellChange: (cellValue) => callbacks.onCellChange?.(record.id, field.id, cellValue),
    onFlush: callbacks.onFlush,
    onCompositionStart: callbacks.onCompositionStart,
    onCompositionEnd: callbacks.onCompositionEnd,
    onAddFiles: (files) => callbacks.onAddFiles?.(record.id, field.id, files),
    onPickFiles: () => callbacks.onPickFiles?.(record.id, field.id),
    onRemoveAttachment: (filename) => callbacks.onRemoveAttachment?.(record.id, field.id, filename),
  });
  const otherFields = value.fields.filter((field) => field.id !== primary.id);

  return createPortal(
    <>
      {mobile && (
        <div
          className="lake-data-table__record-scrim"
          aria-hidden="true"
          onMouseDown={(event) => { event.stopPropagation(); close(); }}
        />
      )}
      <section
        ref={rootRef}
        className="lake-data-table__record-panel"
        data-mobile={mobile ? "true" : undefined}
        data-event-boundary="card"
        role="dialog"
        aria-modal={mobile ? true : undefined}
        aria-label="记录面板"
        tabIndex={-1}
      >
        <header className="lake-data-table__record-head">
          <span className="lake-data-table__record-kicker">记录</span>
          <button
            type="button"
            className="lake-data-table__record-close"
            aria-label="关闭记录面板"
            title="关闭（Esc）"
            onClick={close}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="lake-data-table__record-body" ref={bodyRef}>
          {/* 记录标题 = 主字段（语雀记录面板的标题就是第一个字段，读写同一个单元格）。 */}
          <div className="lake-data-table__record-title">
            <span className="lake-data-table__record-label">{primary.name}</span>
            <EditableCell field={primary} record={record} noteId={noteId} handlers={cellHandlersFor(primary)} />
          </div>
          {otherFields.map((field) => (
            <div key={field.id} className="lake-data-table__record-row" data-field-id={field.id}>
              <span className="lake-data-table__record-label" title={field.name}>{field.name}</span>
              <div className="lake-data-table__record-control">
                <EditableCell field={field} record={record} noteId={noteId} handlers={cellHandlersFor(field)} />
              </div>
            </div>
          ))}
          {callbacks.onAddField && (
            <div className="lake-data-table__record-addfield">
              <button
                type="button"
                className="lake-data-table__record-addbtn"
                aria-expanded={addFieldOpen}
                onClick={() => setAddFieldOpen((open) => !open)}
              >
                <Plus size={14} aria-hidden="true" /> 字段
              </button>
              {addFieldOpen && (
                <div className="lake-data-table__record-addmenu" role="menu" aria-label="选择字段类型">
                  {DATA_TABLE_FIELD_TYPES.map((type) => (
                    <button
                      key={type}
                      type="button"
                      role="menuitem"
                      className="lake-data-table__record-addtype"
                      onClick={() => { setAddFieldOpen(false); callbacks.onAddField?.(type); }}
                    >
                      {DATA_TABLE_FIELD_TYPE_LABEL[type] ?? type}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </>,
    document.body,
  );
}
