/**
 * 画册视图：网格卡片，封面 = core 的 galleryCoverOf（配置了 galleryCoverFieldId 只认该字段，
 * 否则按字段顺序取第一个有 url 的图片/附件字段第一张）；无封面给占位。
 *
 * 缩略图走 `?w=` 档位（resolvePreviewAssetUrl display），点封面打开**原图** Lightbox
 * （openImagePreview 的 originalSrc）；非图片封面（如 PDF 第一页这类附件）交给 openAssetEntry。
 * 只读态不渲染按钮/输入。
 */
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Copy, Image as ImageIcon, Plus, Trash2 } from "lucide-react";
import { FileKindIcon } from "../../bitable/FileKindIcon";
import { RowExpandIcon } from "../../bitable/bitableEditorModel";
import type { BitableRecord } from "../../../core/bitable/types.js";
import type { DataTableCardValue } from "../../../core/dataTableCard/value.js";
import { Menu } from "../../../components/ui/Overlay";
import { usePopoverPosition } from "../../../hooks/usePopoverPosition";
import { openImagePreview } from "../imagePreview.js";
import { openAssetEntry } from "../../attachment/openAssetEntry.js";
import { normalizeLocalAssetUrl } from "../../../lib/assetPort";
import { resolvePreviewAssetUrl } from "../../preview/previewAsset.js";
import {
  activeViewOf,
  galleryCoverRefOf,
  imageRefsOfRecord,
  isImageRef,
  recordTitleOf,
  type DataTableAttachmentRef,
} from "./model.js";

export interface GalleryViewProps {
  value: DataTableCardValue;
  mode: "edit" | "view";
  noteId?: string;
  /** 移动端只读：封面/文件占位只展示，不打开桌面 Lightbox / 附件预览（默认 true = 桌面行为不变）。 */
  previewEnabled?: boolean;
  /** 筛选把记录全过滤掉时的空态文案（缺省 = 「还没有记录…」）。 */
  emptyNote?: string;
  /** 编辑态：点卡片主体（非封面）打开该记录面板；阅读态不传 = 保持原预览行为。 */
  onOpenRecord?: (recordId: string) => void;
  /** 编辑态：「添加卡片」入口（走父层 addRow：addRecord + 200 行上限提示）；不传 = 不渲染。 */
  onAddRow?: () => void;
  /** 编辑态画册右键：向左/向右插入记录、复制记录、删除记录（与多维表画册的 5 项菜单同义）。 */
  onInsertRecord?: (recordId: string, side: "before" | "after") => void;
  onDuplicateRecord?: (recordId: string) => void;
  onDeleteRecord?: (recordId: string) => void;
  /** 移动端编辑态不挂右键菜单（不加载 overlay.css/kit.css，浮层会裸样式；右键是桌面交互）。 */
  mobile?: boolean;
}

function urlOf(ref: DataTableAttachmentRef): string {
  return ref.url ? normalizeLocalAssetUrl(ref.url) : "";
}

function previewRefOf(src: string, ref: DataTableAttachmentRef) {
  return { src, noteId: "", filename: ref.filename };
}

function displayUrlOf(ref: DataTableAttachmentRef): string {
  const src = urlOf(ref);
  return src ? resolvePreviewAssetUrl(previewRefOf(src, ref), "display") : "";
}

function openCover(ref: DataTableAttachmentRef, record: BitableRecord, value: DataTableCardValue): void {
  const src = urlOf(ref);
  if (!src) return;
  if (isImageRef(ref)) {
    const images = imageRefsOfRecord(record, value.fields);
    const index = Math.max(0, images.indexOf(ref));
    openImagePreview(images.map((item) => {
      const itemSrc = urlOf(item);
      return {
        src: displayUrlOf(item),
        originalSrc: itemSrc ? resolvePreviewAssetUrl(previewRefOf(itemSrc, item), "original") : "",
      };
    }), index);
    return;
  }
  openAssetEntry(resolvePreviewAssetUrl(previewRefOf(src, ref), "original"), ref.name, ref.size, { kindFrom: ref.filename });
}

export function GalleryView({ value, noteId: _noteId, mode, previewEnabled = true, emptyNote, onOpenRecord, onAddRow, onInsertRecord, onDuplicateRecord, onDeleteRecord, mobile = false }: GalleryViewProps) {
  const view = activeViewOf(value);
  const coverInteractive = mode !== "view" || previewEnabled;
  /** 编辑态 + 有回调才把卡片主体变成面板入口；只读态保持零入口。 */
  const openable = mode === "edit" && typeof onOpenRecord === "function";
  /** 编辑态 + 有回调才有「添加卡片」（只读态 / 移动端只读仍零按钮）。 */
  const canAdd = mode === "edit" && typeof onAddRow === "function";
  /** 右键菜单只在编辑态出现（只读 / 阅读态零按钮、零菜单）。 */
  const canContextMenu = mode === "edit" && !mobile && typeof onInsertRecord === "function" && typeof onDuplicateRecord === "function" && typeof onDeleteRecord === "function";
  const [ctxMenu, setCtxMenu] = useState<{ recordId: string; x: number; y: number } | null>(null);
  const ctxPosition = usePopoverPosition({ open: ctxMenu !== null, at: ctxMenu ? { x: ctxMenu.x, y: ctxMenu.y } : null, width: 190 });
  const openRecord = (record: BitableRecord) => onOpenRecord?.(record.id);

  // 切视图 / 改只读 / 记录被删或撤销掉 → 关掉右键菜单（不悬在旧记录上）。
  useEffect(() => { setCtxMenu(null); }, [view?.id, mode]);
  useEffect(() => {
    if (ctxMenu && !value.records.some((record) => record.id === ctxMenu.recordId)) setCtxMenu(null);
  }, [ctxMenu, value.records]);

  // 与多维表画册右键菜单同口径：菜单开着时 Space = 展开当前记录（跳过输入框 / 菜单自身 / 模态 / 图片预览）。
  useEffect(() => {
    if (!ctxMenu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setCtxMenu(null); return; }
      if (event.key !== " " && event.code !== "Space") return;
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [data-context-menu]")) return;
      if (document.querySelector('[aria-modal="true"], .image-lightbox, .attachment-preview')) return;
      event.preventDefault();
      const recordId = ctxMenu.recordId;
      setCtxMenu(null);
      onOpenRecord?.(recordId);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [ctxMenu, onOpenRecord]);
  if (value.records.length === 0) {
    return (
      <div className="lake-data-table__gallery-empty">
        <p className="lake-data-table__empty-note">
          {emptyNote ?? (canAdd ? "还没有记录；点「添加卡片」开始。" : "还没有记录。")}
        </p>
        {canAdd && (
          <button type="button" className="lake-data-table__gallery-add" onClick={() => onAddRow?.()}>
            <Plus size={16} aria-hidden="true" />
            <span>添加卡片</span>
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="lake-data-table__gallery">
      {value.records.map((record) => {
        const cover = galleryCoverRefOf(view, record, value.fields);
        const title = recordTitleOf(value, record);
        return (
          <article
            key={record.id}
            className={"lake-data-table__gallery-card" + (openable ? " is-openable" : "")}
            data-record-id={record.id}
            role={openable ? "button" : undefined}
            tabIndex={openable ? 0 : undefined}
            aria-label={openable ? "打开记录：" + (title || "未命名记录") : undefined}
            onClick={openable ? () => openRecord(record) : undefined}
            onContextMenu={canContextMenu
              ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                setCtxMenu({ recordId: record.id, x: event.clientX, y: event.clientY });
              }
              : undefined}
            onKeyDown={openable
              ? (event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                // 右键菜单开着时，Space 由 document 级监听统一按菜单的 record 展开（不受卡片焦点是谁影响）。
                if (ctxMenu) return;
                event.preventDefault();
                openRecord(record);
              }
              : undefined}
          >
            {cover && isImageRef(cover)
              ? (
                <img
                  className="lake-data-table__gallery-cover"
                  src={displayUrlOf(cover)}
                  alt={title || "画册封面"}
                  title={title || "画册封面"}
                  loading="lazy"
                  decoding="async"
                  tabIndex={coverInteractive ? 0 : undefined}
                  onClick={coverInteractive
                    ? (event) => { event.stopPropagation(); openCover(cover, record, value); }
                    : undefined}
                  onKeyDown={coverInteractive
                    ? (event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      if (ctxMenu) return;
                      event.preventDefault();
                      event.stopPropagation();
                      openCover(cover, record, value);
                    }
                    : undefined}
                />
              )
              : (
                <span
                  className={"lake-data-table__gallery-placeholder" + (cover ? " is-file" : "")}
                  role={cover && coverInteractive ? "link" : undefined}
                  tabIndex={cover && coverInteractive ? 0 : undefined}
                  aria-label={cover ? cover.name : "无封面"}
                  title={cover ? cover.name : undefined}
                  onClick={cover && coverInteractive
                    ? (event) => { event.stopPropagation(); openCover(cover, record, value); }
                    : undefined}
                  onKeyDown={cover && coverInteractive
                    ? (event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      if (ctxMenu) return;
                      event.preventDefault();
                      event.stopPropagation();
                      openCover(cover, record, value);
                    }
                    : undefined}
                >
                  {cover
                    ? <FileKindIcon name={cover.filename || cover.name} size={24} />
                    : <ImageIcon size={22} aria-hidden="true" />}
                </span>
              )}
            <div className="lake-data-table__gallery-body">
              <span className="lake-data-table__gallery-title">{title || "未命名记录"}</span>
            </div>
          </article>
        );
      })}
      {canAdd && (
        <button type="button" className="lake-data-table__gallery-add" aria-label="添加卡片" onClick={() => onAddRow?.()}>
          <Plus size={16} aria-hidden="true" />
          <span>添加卡片</span>
        </button>
      )}
      {canContextMenu && ctxMenu && (
        <Menu
          open
          onDismiss={() => setCtxMenu(null)}
          label="记录操作"
          surfaceRef={ctxPosition.surfaceRef}
          style={ctxPosition.style ?? undefined}
          className="lake-data-table__recordmenu"
        >
          <button type="button" role="menuitem" className="ln-menu__item"
            onClick={() => { onInsertRecord?.(ctxMenu.recordId, "before"); setCtxMenu(null); }}>
            <ChevronLeft size={13} aria-hidden="true" />向左插入记录
          </button>
          <button type="button" role="menuitem" className="ln-menu__item"
            onClick={() => { onInsertRecord?.(ctxMenu.recordId, "after"); setCtxMenu(null); }}>
            <ChevronRight size={13} aria-hidden="true" />向右插入记录
          </button>
          <div className="context-menu-sep" />
          <button type="button" role="menuitem" className="ln-menu__item"
            onClick={() => { onDuplicateRecord?.(ctxMenu.recordId); setCtxMenu(null); }}>
            <Copy size={13} aria-hidden="true" />复制记录
          </button>
          <button type="button" role="menuitem" className="ln-menu__item" aria-keyshortcuts="Space"
            onClick={() => { const id = ctxMenu.recordId; setCtxMenu(null); onOpenRecord?.(id); }}>
            <RowExpandIcon size={13} />展开记录（Space）
          </button>
          <div className="context-menu-sep" />
          <button type="button" role="menuitem" className="ln-menu__item ln-menu__item--danger"
            onClick={() => { onDeleteRecord?.(ctxMenu.recordId); setCtxMenu(null); }}>
            <Trash2 size={13} aria-hidden="true" />删除记录
          </button>
        </Menu>
      )}
    </div>
  );
}
