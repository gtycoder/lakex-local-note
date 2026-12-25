/**
 * 表格复制的**数据源**：从内核正文（`editor.getDocument("text/lake")`）取整张表，而不是从 DOM 取。
 *
 * 为什么（261122 现场）：文档里的表格是**虚拟渲染**的——DOM 只挂视口附近的行，其余行的 `<td>` 是空的。
 * 从 DOM 序列化会把空行裁掉（实测 116 行 → 28 行），粘到表格就缺数据。
 * 正文里表格是完整的 `<table class="lake-table">`（行/格/段落齐全）⇒ 以正文为唯一数据源。
 *
 * 索引对齐：DOM 与正文的表格都按文档顺序出现，用「选中表在宿主 DOM 里的序号」去正文里取同一张。
 */
export const TABLE_SELECTOR = "table.ne-table, table.lake-table";

/** 选中表在宿主里的序号（0 基）；找不到返回 -1。 */
export function tableIndexInHost(host: HTMLElement, table: HTMLTableElement): number {
  const tables = Array.from(host.querySelectorAll<HTMLTableElement>(TABLE_SELECTOR));
  return tables.indexOf(table);
}

function cellText(cell: Element): string {
  const clone = cell.cloneNode(true) as Element;
  // 表格单元格里可能是 <p><span>文字</span></p>（Lake 正文），换行/段落压成单个空格。
  clone.querySelectorAll("br").forEach((br) => br.replaceWith(" "));
  const text = clone.textContent ?? "";
  return text.replace(/\u00a0/g, " ").replace(/[\r\n\u2028\u2029]+/g, " ").replace(/[\t ]+/g, " ").trim();
}

function matrixFromParsedBodyTable(table: HTMLTableElement): string[][] | null {
  const rows = Array.from(table.rows ?? []);
  const matrix = rows.map((row) => Array.from(row.cells ?? []).map(cellText));
  // **不裁剪空行**：表格里的空行也是数据（行对齐），只要求整表至少有一个非空格。
  if (matrix.length === 0) return null;
  return matrix.some((row) => row.some((cell) => cell !== "")) ? matrix : null;
}

/** 正文 HTML 里第 index 张表 → 矩阵；越界/没有表返回 null。 */
export function tableMatrixFromBody(body: string | null | undefined, index: number): string[][] | null {
  if (!body || index < 0 || typeof DOMParser === "undefined") return null;
  let doc: Document;
  try { doc = new DOMParser().parseFromString(body, "text/html"); } catch { return null; }
  const tables = Array.from(doc.querySelectorAll<HTMLTableElement>("table"));
  const table = tables[index];
  if (!table) return null;
  return matrixFromParsedBodyTable(table);
}

/**
 * 261225（虚拟渲染审计）：按 **表格 id** 在正文里找同一张表。
 * DOM 只挂视口附近的块 ⇒ `tableIndexInHost` 的序号是「当前 DOM 的第几张」而不是「全文第几张」
 * （实测「安全培训」8 张表，滚到底 DOM 只有 w5kdb/NzUVH/Cq3A7/CW9O7，索引 0 其实是正文第 5 张）
 * ⇒ 旧 `tableMatrixFromBody(body, index)` 会给错表。表格有稳定 id（`id` / `data-lake-id`，clone 也带）
 * ⇒ 优先按 id 取；没有 id 时才退回原来的序号。
 */
export function tableMatrixFromBodyById(body: string | null | undefined, tableId: string | null | undefined): string[][] | null {
  if (!body || !tableId || typeof DOMParser === "undefined") return null;
  let doc: Document;
  try { doc = new DOMParser().parseFromString(body, "text/html"); } catch { return null; }
  const table = Array.from(doc.querySelectorAll<HTMLTableElement>("table")).find(
    (item) => item.id === tableId || item.getAttribute("data-lake-id") === tableId,
  );
  if (!table) return null;
  return matrixFromParsedBodyTable(table);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 矩阵 → 剪贴板载荷（标准 `<table>` + TSV）。 */
export function payloadFromMatrix(matrix: readonly (readonly string[])[]): { html: string; plain: string } {
  const columns = matrix.reduce((max, row) => Math.max(max, row.length), 0);
  const padded = matrix.map((row) => { const next = row.slice(); while (next.length < columns) next.push(""); return next; });
  const plain = padded.map((row) => row.join("\t")).join("\n");
  const html = "<meta charset='utf-8'><table border=\"1\" style='border-collapse:collapse'>"
    + padded.map((row) => "<tr>" + row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("") + "</tr>").join("")
    + "</table>";
  return { html, plain };
}

/** DOM 表 → 矩阵（**回退路径**：拿不到正文时用；虚拟渲染下可能缺行）。 */
export function matrixFromTableElement(table: HTMLTableElement): string[][] | null {
  const rows = Array.from(table.rows ?? []);
  const matrix = rows.map((row) => Array.from(row.cells ?? []).map((cell) => cellText(cell)));
  if (matrix.length === 0) return null;
  return matrix.some((row) => row.some((cell) => cell !== "")) ? matrix : null;
}