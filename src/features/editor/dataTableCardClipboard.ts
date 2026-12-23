/**
 * 261222 · 文档内数据表卡的剪贴板「内部表示」。
 *
 * 背景：数据表卡是自定义 Block 卡（<ne-card> + .lake-data-table）。普通 DOM→HTML 归一化会把任意
 * 含 <img> 的 ne-card 当成图片卡（只留一张图）；而就算修掉这个误判，DOM 也因行窗口虚拟化只有
 * 当前可见行，更还原不出「数据表卡」这个可编辑对象。
 *
 * 做法（剪贴板多表示，复制时不知道目标，所以全带；粘贴时凭内部 MIME 自认）：
 * - text/html（dataTableWriteHtml） + text/plain（dataTableWriteText）：外发走完整数据表格；
 * - application/x-lakex-data-table+json：只在 Lake 文档内识别的内部载荷（version + 原始卡值数组）。
 *   Lake 自己粘贴时先读它 -> insertCard 重建可编辑数据表卡；其它应用忽略未知 MIME。
 * 只在整个选区恰好是数据表卡（一张）时启用，避免 Ctrl+A / 混合选区被吞掉。
 */
import { isPlainObject, decodeDataTableValue } from "../../core/dataTableCard/value.js";
import {
  DATA_TABLE_CARD_NAME,
  DATA_TABLE_GALLERY_CARD_NAME,
  DATA_TABLE_KANBAN_CARD_NAME,
} from "./dataTableCard/initValues";
import { dataTableWriteHtml, dataTableWriteText } from "./dataTableCard/writeRepresentation";

export const DATA_TABLE_CLIPBOARD_MIME = "application/x-lakex-data-table+json";
export const DATA_TABLE_CLIPBOARD_VERSION = 1 as const;

export interface DataTableClipboardPayload {
  version: typeof DATA_TABLE_CLIPBOARD_VERSION;
  cards: unknown[];
}

const DATA_TABLE_CARD_NAMES = new Set<string>([
  DATA_TABLE_CARD_NAME,
  DATA_TABLE_GALLERY_CARD_NAME,
  DATA_TABLE_KANBAN_CARD_NAME,
]);

/** 卡值（内核 attrs.value 原始对象，含 $name/$htmlStr）是否为本应用的数据表卡。 */
export function isDataTableCardValue(value: unknown): boolean {
  return isPlainObject(value)
    && typeof value.$name === "string"
    && DATA_TABLE_CARD_NAMES.has(value.$name)
    && Array.isArray(value.fields)
    && Array.isArray(value.records)
    && Array.isArray(value.views);
}

type DocModelLike = { getNodeById?: (id: string) => { attrs?: { value?: unknown } } | null };
type EditorLike = { kernel?: { document?: DocModelLike }; execCommand?: (name: string, ...args: unknown[]) => unknown; renderer?: { execCommand?: (name: string, ...args: unknown[]) => unknown } };

function cardValueFromElement(card: HTMLElement, editor: unknown): unknown | null {
  const id = card.id;
  const docModel = (editor as EditorLike | null | undefined)?.kernel?.document;
  if (!id || !docModel || typeof docModel.getNodeById !== "function") return null;
  try {
    const raw = docModel.getNodeById(id)?.attrs?.value;
    return isDataTableCardValue(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function dataTableClipboardValueFromBlock(block: HTMLElement, editor: unknown): unknown | null {
  if (!block.querySelector(".lake-data-table")) return null;
  return cardValueFromElement(block, editor);
}

function rangeFullyContainsNode(range: Range, node: Node): boolean {
  try {
    const r = (range.startContainer.ownerDocument ?? document).createRange();
    r.selectNode(node);
    return range.compareBoundaryPoints(Range.START_TO_START, r) <= 0
      && range.compareBoundaryPoints(Range.END_TO_END, r) >= 0;
  } catch {
    return false;
  }
}

/** 去掉数据表子树后是否还剩下别的可复制内容（文本 / 其它块 / 图片）。 */
function selectionContainsOnlyDataTableCards(range: Range): boolean {
  const clone = range.cloneContents();
  if (!clone.querySelector(".lake-data-table")) return false;
  const probe = clone.cloneNode(true) as DocumentFragment;
  const remove = ".lake-data-table, .ne-card-toolbar, .ne-card-resizer, ne-l-ph, ne-r-ph, [contenteditable='false'][aria-hidden='true']";
  probe.querySelectorAll(remove).forEach((node) => node.remove());
  if ((probe.textContent ?? "").replace(/[\s\u200B\u200C\u200D\uFEFF\u00A0]/g, "")) return false;
  return !probe.querySelector("img, picture, video, audio, table, pre, blockquote, h1, h2, h3, h4, h5, h6, p, ul, ol, li, ne-p, ne-quote, ne-codeblock, ne-table-hole");
}

/** 只在「选区恰好是一张完整数据表卡」时返回可内部回粘的卡值。 */
export function dataTableClipboardValuesFromRange(
  host: HTMLElement,
  range: Range,
  editor: unknown,
): unknown[] | null {
  if (!range || range.collapsed || !host.contains(range.commonAncestorContainer)) return null;
  const cards = Array.from(host.querySelectorAll<HTMLElement>("ne-card")).filter(
    (card) => !!card.querySelector(".lake-data-table") && rangeFullyContainsNode(range, card),
  );
  if (cards.length !== 1) return null; // 只保真单卡：多选走 DOM 兜底，避免吞掉混合选区
  if (!selectionContainsOnlyDataTableCards(range)) return null;
  const value = dataTableClipboardValueFromBlock(cards[0], editor);
  return value ? [value] : null;
}

export function serializeDataTableClipboardPayload(values: readonly unknown[]): string {
  const payload: DataTableClipboardPayload = { version: DATA_TABLE_CLIPBOARD_VERSION, cards: [...values] };
  return JSON.stringify(payload);
}

/** 解析内部 MIME。任何不合形状的载荷直接丢弃，绝不把坏 JSON 变成空白粘贴。 */
export function parseDataTableClipboardPayload(raw: string): DataTableClipboardPayload | null {
  if (!raw) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!isPlainObject(parsed) || parsed.version !== DATA_TABLE_CLIPBOARD_VERSION) return null;
  if (!Array.isArray(parsed.cards) || parsed.cards.length !== 1) return null;
  if (!isDataTableCardValue(parsed.cards[0])) return null;
  try { decodeDataTableValue(parsed.cards[0]); } catch { return null; }
  return { version: DATA_TABLE_CLIPBOARD_VERSION, cards: parsed.cards };
}

export function dataTableClipboardHtml(values: readonly unknown[]): string {
  return values.map((value) => dataTableWriteHtml(value)).filter(Boolean).join("");
}

export function dataTableClipboardText(values: readonly unknown[]): string {
  return values.map((value) => dataTableWriteText(value)).filter(Boolean).join("\n\n");
}

/** 内部粘贴：把整卡按内核 insertCard('customBlock', 原卡值, true) 重建（可撤销的一次插入/替换）。 */
export function insertDataTableClipboardPayload(editor: unknown, payload: DataTableClipboardPayload): boolean {
  if (payload.cards.length !== 1 || !isDataTableCardValue(payload.cards[0])) return false;
  const ed = editor as EditorLike | null | undefined;
  const run = (fn: ((name: string, ...args: unknown[]) => unknown) | undefined): unknown | undefined => {
    if (typeof fn !== "function") return undefined;
    try { return fn.call(ed, "insertCard", "customBlock", payload.cards[0], true); } catch { return undefined; }
  };
  const result = typeof ed?.execCommand === "function" ? run(ed.execCommand) : run(ed?.renderer?.execCommand);
  return typeof result === "string" ? result.length > 0 : Boolean(result);
}
