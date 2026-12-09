/**
 * 画册视图：网格卡片，封面 = core 的 galleryCoverOf（配置了 galleryCoverFieldId 只认该字段，
 * 否则按字段顺序取第一个有 url 的图片/附件字段第一张）；无封面给占位。
 *
 * 缩略图走 `?w=` 档位（resolvePreviewAssetUrl display），点封面打开**原图** Lightbox
 * （openImagePreview 的 originalSrc）；非图片封面（如 PDF 第一页这类附件）交给 openAssetEntry。
 * 只读态不渲染按钮/输入。
 */
import { Image as ImageIcon } from "lucide-react";
import { FileKindIcon } from "../../bitable/FileKindIcon";
import type { BitableRecord } from "../../../core/bitable/types.js";
import type { DataTableCardValue } from "../../../core/dataTableCard/value.js";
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

export function GalleryView({ value, noteId: _noteId, mode, previewEnabled = true, emptyNote }: GalleryViewProps) {
  const view = activeViewOf(value);
  const coverInteractive = mode !== "view" || previewEnabled;
  if (value.records.length === 0) {
    return <p className="lake-data-table__empty-note">{emptyNote ?? "还没有记录；先在表格视图添加内容，画册会自动生成卡片。"}</p>;
  }
  return (
    <div className="lake-data-table__gallery">
      {value.records.map((record) => {
        const cover = galleryCoverRefOf(view, record, value.fields);
        const title = recordTitleOf(value, record);
        return (
          <article key={record.id} className="lake-data-table__gallery-card" data-record-id={record.id}>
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
                  onClick={coverInteractive ? () => openCover(cover, record, value) : undefined}
                  onKeyDown={coverInteractive ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openCover(cover, record, value); } } : undefined}
                />
              )
              : (
                <span
                  className={"lake-data-table__gallery-placeholder" + (cover ? " is-file" : "")}
                  role={cover && coverInteractive ? "link" : undefined}
                  tabIndex={cover && coverInteractive ? 0 : undefined}
                  aria-label={cover ? cover.name : "无封面"}
                  title={cover ? cover.name : undefined}
                  onClick={cover && coverInteractive ? () => openCover(cover, record, value) : undefined}
                  onKeyDown={cover && coverInteractive ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openCover(cover, record, value); } } : undefined}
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
    </div>
  );
}
