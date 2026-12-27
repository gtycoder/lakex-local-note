/**
 * 主进程 CPU 重任务 worker 协议（唯一来源）。
 *
 * 宿主（electron/cpuTaskHost.ts）→ utilityProcess（electron/cpuTaskRunner.ts 作为独立 CJS 入口）
 * 的消息只走可结构化克隆的普通对象 / Uint8Array；错误信息按普通字段序列化，
 * 宿主还原为 CpuTaskRemoteError，避免跨进程丢失 names/message 语义。
 */
import type { UsheetWorkbook } from "../src/core/usheetDoc.js";

export type CpuTaskKind = "pdfText" | "docxDescribe" | "xlsxDescribe";

export interface PdfTextTaskPayload {
  /** PDF 原始字节；utilityProcess.postMessage 只支持 MessagePort 转移，字节会结构化克隆一份。 */
  bytes: Uint8Array;
}

export interface DocxDescribeTaskPayload {
  /** 绝对路径：只传路径，文件读取留在 worker 内。 */
  absPath: string;
}

export interface XlsxDescribeTaskPayload {
  /** 绝对路径：只传路径，文件读取留在 worker 内。 */
  absPath: string;
}

export interface CpuTaskPayloads {
  pdfText: PdfTextTaskPayload;
  docxDescribe: DocxDescribeTaskPayload;
  xlsxDescribe: XlsxDescribeTaskPayload;
}

export interface PdfTextTaskResult {
  text: string;
  pages: number;
  truncated: boolean;
}

export interface DocxDescribeTaskResult {
  html: string;
  warnings?: string[];
}

export interface XlsxDescribeTaskResult {
  workbook: UsheetWorkbook;
  warnings: string[];
}

export interface CpuTaskResults {
  pdfText: PdfTextTaskResult;
  docxDescribe: DocxDescribeTaskResult;
  xlsxDescribe: XlsxDescribeTaskResult;
}

export type CpuTaskRequest = {
  [K in CpuTaskKind]: { id: number; kind: K; payload: CpuTaskPayloads[K] };
}[CpuTaskKind];

export interface CpuTaskErrorInfo {
  name?: string;
  message: string;
  /** AppError 的 kind；宿主据此还原 AppError（跨进程后 instanceof 不再成立）。 */
  appErrorKind?: string;
}

export interface CpuTaskReadyMessage {
  ready: true;
}

export type CpuTaskResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: CpuTaskErrorInfo };

export type CpuTaskWorkerMessage = CpuTaskReadyMessage | CpuTaskResponse;

export function isCpuTaskReadyMessage(message: unknown): message is CpuTaskReadyMessage {
  return typeof message === "object" && message !== null && (message as { ready?: unknown }).ready === true;
}

export function isCpuTaskResponse(message: unknown): message is CpuTaskResponse {
  if (typeof message !== "object" || message === null) return false;
  const value = message as { id?: unknown; ok?: unknown };
  return typeof value.id === "number" && typeof value.ok === "boolean";
}
