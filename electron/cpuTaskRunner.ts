/**
 * 主进程 CPU 重任务实现 + utilityProcess worker 入口（同一文件，避免解析逻辑两份）。
 *
 * 运行形态：
 * - Electron 生产路径：vite 额外入口把它构建成 dist-electron/cpuTaskRunner.cjs，主进程用
 *   utilityProcess.fork 加载；文件顶层检测到 process.parentPort 才挂消息监听；
 * - 主进程内回退（非 Electron / worker 启动失败）：宿主动态 import 本模块，直接调用 runCpuTask；
 *   此时 main 进程没有 process.parentPort，不会挂任何监听。
 *
 * 重型依赖（unpdf / mammoth / read-excel-file）只在任务真正执行时动态 import，
 * 不进入主进程入口的静态依赖图（其它工作流的通道懒加载也不会因本模块回退重新拖起重包）。
 */
import path from "node:path";
import { AI_PDF_MAX_CHARS } from "../src/core/aiAttachmentFiles.js";
import { AppError } from "../src/core/storeErrors.js";
import { workbookFromSheets, type ImportedSheet } from "../src/core/sheetImport.js";
import type mammothType from "mammoth";
import type {
  CpuTaskErrorInfo,
  CpuTaskKind,
  CpuTaskPayloads,
  CpuTaskReadyMessage,
  CpuTaskRequest,
  CpuTaskResponse,
  CpuTaskResults,
  DocxDescribeTaskPayload,
  DocxDescribeTaskResult,
  PdfTextTaskPayload,
  PdfTextTaskResult,
  XlsxDescribeTaskPayload,
  XlsxDescribeTaskResult,
} from "./cpuTaskProtocol.js";

/** 轻量父端口接口（只用到 utilityProcess 的 process.parentPort 这两个方法，测试可注入替身）。 */
export interface CpuTaskWorkerPort {
  on(event: "message", listener: (event: { data: unknown }) => void): unknown;
  postMessage(message: unknown): void;
}

export async function runCpuTask<K extends CpuTaskKind>(kind: K, payload: CpuTaskPayloads[K]): Promise<CpuTaskResults[K]> {
  const result = await executeCpuTask(kind, payload as unknown);
  return result as CpuTaskResults[K];
}

async function executeCpuTask(kind: CpuTaskKind, payload: unknown): Promise<unknown> {
  if (kind === "pdfText") return extractPdfTextTask(payload as PdfTextTaskPayload);
  if (kind === "docxDescribe") return describeDocxTask(payload as DocxDescribeTaskPayload);
  if (kind === "xlsxDescribe") return describeXlsxTask(payload as XlsxDescribeTaskPayload);
  throw new AppError("InvalidInput", "未知的 CPU 任务：" + String(kind));
}

/** 结构化克隆后的字节可能是 Uint8Array / ArrayBuffer / Buffer 形状或 {type:"Buffer",data}；统一成独立 Uint8Array。 */
function pdfBytesOf(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  const legacy = value as { type?: unknown; data?: unknown } | null;
  if (legacy && legacy.type === "Buffer" && Array.isArray(legacy.data)) return Uint8Array.from(legacy.data as number[]);
  throw new TypeError("pdfText: 无效的 PDF 字节");
}

async function extractPdfTextTask(payload: PdfTextTaskPayload): Promise<PdfTextTaskResult> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  // 复制一份：worker 内是结构化克隆来的独立字节；回退时也不把调用方的 Buffer 交给 pdf.js。
  const pdf = await getDocumentProxy(pdfBytesOf(payload.bytes));
  let result: { totalPages: number; text: string };
  try {
    result = await extractText(pdf, { mergePages: true }) as { totalPages: number; text: string };
  } finally {
    try { await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.(); } catch { /* 忽略 */ }
  }
  const raw = typeof result.text === "string" ? result.text : "";
  const truncated = raw.length > AI_PDF_MAX_CHARS;
  const text = truncated ? raw.slice(0, AI_PDF_MAX_CHARS) + "\n…（内容过长，已截断）" : raw;
  if (!text.trim()) throw new AppError("InvalidInput", "PDF 里没有可提取的文字（可能是扫描件）");
  return { text, pages: result.totalPages, truncated };
}

async function describeDocxTask(payload: DocxDescribeTaskPayload): Promise<DocxDescribeTaskResult> {
  const mammothNamespace = await import("mammoth");
  const mammoth = ((mammothNamespace as unknown as { default?: typeof mammothType }).default ?? mammothNamespace) as unknown as typeof mammothType;
  const result = await mammoth.convertToHtml({ path: payload.absPath }, {
    convertImage: mammoth.images.imgElement(async (image) => {
      const data = await image.read("base64");
      return { src: "data:" + image.contentType + ";base64," + data };
    }),
  });
  const warnings = result.messages
    .map((message) => message.message)
    .filter((message) => Boolean(message))
    .slice(0, 20);
  return { html: result.value, ...(warnings.length > 0 ? { warnings } : {}) };
}

async function describeXlsxTask(payload: XlsxDescribeTaskPayload): Promise<XlsxDescribeTaskResult> {
  const { default: readXlsxFile } = await import("read-excel-file/node");
  const sheets = await readXlsxFile(payload.absPath);
  const data: ImportedSheet[] = sheets.map((sheet) => ({
    name: sheet.sheet,
    rows: sheet.data as unknown[][],
  }));
  const result = workbookFromSheets(data, path.basename(payload.absPath, path.extname(payload.absPath)));
  return {
    workbook: result.workbook,
    warnings: [
      "Excel 只导入单元格值；公式、样式、图表、图片、透视/条件格式未导入",
      ...result.warnings,
    ],
  };
}

function isCpuTaskRequest(value: unknown): value is CpuTaskRequest {
  if (typeof value !== "object" || value === null) return false;
  const request = value as { id?: unknown; kind?: unknown; payload?: unknown };
  if (typeof request.id !== "number") return false;
  if (request.kind !== "pdfText" && request.kind !== "docxDescribe" && request.kind !== "xlsxDescribe") return false;
  return typeof request.payload === "object" && request.payload !== null;
}

export function serializeCpuTaskError(error: unknown): CpuTaskErrorInfo {
  if (error instanceof AppError) return { name: error.name, message: error.message, appErrorKind: error.kind };
  if (error instanceof Error) return { name: error.name, message: error.message };
  return { message: String(error) };
}

/** worker 侧监听：先回 ready 握手，再串行处理请求。异常一律变成 ok:false 响应，绝不静默挂起。 */
export function attachCpuTaskWorker(port: CpuTaskWorkerPort): void {
  port.on("message", (event) => { void handleWorkerMessage(port, event.data); });
  port.postMessage({ ready: true } satisfies CpuTaskReadyMessage);
}

async function handleWorkerMessage(port: CpuTaskWorkerPort, message: unknown): Promise<void> {
  if (!isCpuTaskRequest(message)) return;
  let response: CpuTaskResponse;
  try {
    const result = await runCpuTask(message.kind, message.payload);
    response = { id: message.id, ok: true, result };
  } catch (error) {
    response = { id: message.id, ok: false, error: serializeCpuTaskError(error) };
  }
  port.postMessage(response);
}

// utilityProcess 内才有 process.parentPort；主进程内回退加载时为空，不挂监听。
const utilityParentPort = (process as unknown as { parentPort?: CpuTaskWorkerPort | null }).parentPort;
if (utilityParentPort) attachCpuTaskWorker(utilityParentPort);
