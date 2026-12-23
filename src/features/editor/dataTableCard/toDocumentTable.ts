/**
 * 261222 · 「数据表卡 → 文档表格」纯转换（无 React / 无内核接线）。
 *
 * 语义 = **当前视图所见即所得**：当前视图的筛选/排序 + 可见字段（hiddenFieldIds 除外）。
 * 输出 = 内核的 `text/lake` 原生表格 HTML：每个单元格一个 <p>，普通字段是文本，
 * 图片/附件字段是**真正的 inline image / file 卡**（不能退化成文件名文本，否则转换即丢资源）。
 * 调用方走 `insertAtSelection("text/lake", plan.html)`，整张表一次事务替换原卡。
 */
import { newBitableId } from "../../../core/bitable/types.js";
import type { BitableField, BitableRecord } from "../../../core/bitable/types.js";
import type { DataTableCardValue } from "../../../core/dataTableCard/value.js";
import { buildDoneFileCardValue, encodeCardValue } from "../../../core/fileCard.js";
import { buildLakeImageCardValue, escapeLakeHtml } from "../../../core/lakeDocForm.js";
import { activeViewOf, isImageRef } from "./model.js";
import { visibleRecordsOf } from "./viewData.js";
import { attachmentRefsOf, cellTextOf } from "./writeRepresentation.js";

export interface DataTableDocumentTablePlan {
  /** 不能走内核 text/markdown 的资源字段都由 html 承载；markdown 只留作纯文本兜底/诊断。 */
  markdown: string;
  /** 内核 text/lake 可读的原生 table HTML（含 inline image/file 卡）。 */
  html: string;
  rows: number;
  columns: number;
  /** 转成 inline image/file 卡的附件个数（确认框可提示）。 */
  mediaCount: number;
  /** 转换所用视图的展示名（用于确认框说明）。 */
  viewName: string;
}

function escapeCell(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/\n/g, "<br>")
    .replace(/\|/g, "\\|")
    .trim();
}

function fieldLabel(name: unknown, index: number): string {
  const text = typeof name === "string" ? name.trim() : "";
  return text || "字段 " + (index + 1);
}

function uid(): string {
  return newBitableId("u");
}

function textParagraph(text: string): string {
  const pid = uid();
  if (!text) return `<p data-lake-id="${pid}" id="${pid}"><br /></p>`;
  const sid = uid();
  const escaped = escapeLakeHtml(text.replace(/\r\n?/g, "\n")).replace(/\n/g, "<br />");
  return `<p data-lake-id="${pid}" id="${pid}"><span data-lake-id="${sid}" id="${sid}">${escaped}</span></p>`;
}

/** 一个数据表附件引用 → 真正的内核 inline 卡 HTML（图片卡 / 附件卡）。 */
function attachmentCardHtml(field: BitableField, ref: ReturnType<typeof attachmentRefsOf>[number]): string {
  const name = ref.name || ref.filename || "附件";
  if (!ref.url) { // 无可访问 URL：至少把展示名留下，不生成裂图卡（必须 inline span，不能嵌套 <p>）
    const sid = uid();
    return `<span data-lake-id="${sid}" id="${sid}">${escapeLakeHtml(name)}</span>`;
  }
  if (field.type === "image" || isImageRef(ref)) {
    const cardId = uid();
    const value = buildLakeImageCardValue({
      src: ref.url,
      cardId,
      taskId: uid(),
      clientId: uid(),
      name,
      size: ref.size || 0,
      from: "data-table-conversion",
    });
    return `<card type="inline" name="image" value="${encodeCardValue(value)}"></card>`;
  }
  const cardId = uid();
  const value = buildDoneFileCardValue({ src: ref.url, name, size: ref.size || 0, type: ref.mime, id: cardId });
  return `<card type="inline" name="file" value="${encodeCardValue(value)}"></card>`;
}

/** 单元格 HTML：附件字段按引用逐张出卡（多张同段；与内核段落内多卡形态一致）。 */
function cellHtml(field: BitableField, record: BitableRecord, countMedia: () => void): string {
  if (field.type !== "attachment" && field.type !== "image") return textParagraph(cellTextOf(record, field));
  const refs = attachmentRefsOf(record.values[field.id]);
  if (refs.length === 0) return textParagraph("");
  const pid = uid();
  const cards = refs.map((ref) => {
    if (ref.url) countMedia();
    return attachmentCardHtml(field, ref);
  });
  return `<p data-lake-id="${pid}" id="${pid}">${cards.join("")}</p>`;
}

/** 按当前视图生成原生文档表格 HTML（空表也返回合法表头 + 分隔行）。 */
export function buildDataTableDocumentTable(value: DataTableCardValue, now?: Date): DataTableDocumentTablePlan {
  const view = activeViewOf(value);
  const hidden = new Set(Array.isArray(view?.hiddenFieldIds) ? view.hiddenFieldIds : []);
  const visibleFields = value.fields.filter((field) => !hidden.has(field.id));
  const fields = visibleFields.length > 0 ? visibleFields : value.fields;
  const records = visibleRecordsOf(value, view, { now: now ?? new Date() });
  const header = "| " + fields.map((field, index) => escapeCell(fieldLabel(field.name, index))).join(" | ") + " |";
  const divider = "| " + fields.map(() => "---").join(" | ") + " |";
  const lines = [header, divider];
  for (const record of records) {
    lines.push("| " + fields.map((field) => escapeCell(cellTextOf(record, field))).join(" | ") + " |");
  }

  let mediaCount = 0;
  const countMedia = () => { mediaCount += 1; };
  const width = fields.length > 0 ? Math.floor(750 / fields.length) : 750;
  const widths = fields.map((_, index) => index === fields.length - 1 ? 750 - width * (fields.length - 1) : width);
  const colgroup = "<colgroup>" + widths.map((w) => `<col width="${w}">`).join("") + "</colgroup>";
  const rowHtml = (cells: BitableField[], record: BitableRecord | null): string => {
    const rid = uid();
    return `<tr data-lake-id="${rid}" id="${rid}">` + cells.map((field) => {
      const cid = uid();
      const content = record ? cellHtml(field, record, countMedia) : textParagraph(fieldLabel(field.name, cells.indexOf(field)));
      return `<td data-lake-id="${cid}" id="${cid}">${content}</td>`;
    }).join("") + "</tr>";
  };
  const tableId = newBitableId("t");
  const html = `<table data-lake-id="${tableId}" id="${tableId}" class="lake-table" style="width: 750px">${colgroup}<tbody>`
    + rowHtml(fields, null)
    + records.map((record) => rowHtml(fields, record)).join("")
    + "</tbody></table>";

  return {
    markdown: lines.join("\n"),
    html,
    rows: records.length,
    columns: fields.length,
    mediaCount,
    viewName: view?.name || "表格",
  };
}
