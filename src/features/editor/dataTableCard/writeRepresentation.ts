import type { BitableField, BitableRecord } from "../../../core/bitable/types.js";
import { bitableFieldText } from "../../../core/bitableDoc.js";
import { decodeDataTableValue, type DataTableAttachmentRef, type DataTableCardValue } from "../../../core/dataTableCard/value.js";

// 注册器同步提供复制与导出用的纯文本/HTML。卡视图可以独立加载。
/** 单元格展示文本（复制 / 导出 / 画册标题用；附件只列展示名）。 */
export function cellTextOf(record: BitableRecord, field: BitableField): string {
  if (field.type === "attachment" || field.type === "image") {
    return attachmentRefsOf(record.values[field.id]).map((ref) => ref.name).join(", ");
  }
  try {
    return bitableFieldText(record, field);
  } catch {
    const raw = record.values[field.id];
    return raw == null ? "" : String(raw);
  }
}

/** 宽容读取附件单元格：数组 / 单个对象 / 空值都归一成引用数组。 */
export function attachmentRefsOf(cell: unknown): DataTableAttachmentRef[] {
  const raw = Array.isArray(cell) ? cell : cell == null ? [] : [cell];
  const out: DataTableAttachmentRef[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      const url = item.trim();
      if (!url) continue;
      const filename = url.split("?")[0].split("/").pop() || url;
      out.push({ filename, url, name: filename, size: 0 });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const filename = typeof record.filename === "string"
      ? record.filename
      : typeof record.file === "string" ? record.file : "";
    const url = typeof record.url === "string" ? record.url : "";
    if (!filename && !url) continue;
    const name = typeof record.name === "string" && record.name.trim() ? record.name : filename || "附件";
    const size = typeof record.size === "number" && Number.isFinite(record.size) && record.size >= 0 ? record.size : 0;
    const ref: DataTableAttachmentRef = { filename: filename || url, url, name, size };
    if (typeof record.mime === "string" && record.mime) ref.mime = record.mime;
    out.push(ref);
  }
  return out;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);
}

/** 复制（text/plain）：制表符分隔；单元格内换行压平，粘贴到 Excel 不破列。 */
export function dataTableWriteText(value: unknown): string {
  const table = decodeForExport(value);
  if (!table) return "";
  const clean = (text: string) => text.replace(/\t/g, " ").replace(/\r?\n/g, " ");
  const lines = [table.fields.map((field) => clean(field.name)).join("\t")];
  for (const record of table.records) {
    lines.push(table.fields.map((field) => clean(cellTextOf(record, field))).join("\t"));
  }
  return lines.join("\n");
}

/** 复制（text/html）：最小只读 <table>，全部转义。 */
export function dataTableWriteHtml(value: unknown): string {
  const table = decodeForExport(value);
  if (!table) return "";
  const head = table.fields.map((field) => `<th>${escapeHtml(field.name)}</th>`).join("");
  const body = table.records
    .map((record) => `<tr>${table.fields.map((field) => `<td>${escapeHtml(cellTextOf(record, field))}</td>`).join("")}</tr>`)
    .join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function decodeForExport(value: unknown): DataTableCardValue | null {
  if (!value || typeof value !== "object") return null;
  try {
    const table = decodeDataTableValue(value);
    return table.fields.length > 0 ? table : null;
  } catch {
    return null;
  }
}
