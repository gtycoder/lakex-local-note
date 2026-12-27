/**
 * Word / Excel / CSV / Markdown 导入：主进程侧**文件发现、解码与格式解析**。
 *
 * - Markdown / CSV：读文本；CSV 立即转成 usheet 工作簿。
 * - Word(.docx)：mammoth → HTML（图片转 data URL，由渲染层物化为文档资产后再交给内核）。
 * - Excel(.xlsx)：read-excel-file → 所有工作表的值 → usheet 工作簿（不导入样式/公式/图表）。
 * - docx/xlsx 的重解析经 CPU 任务宿主执行（Electron 下是 utilityProcess，见 cpuTaskClient.ts）；
 *   本模块仍只做发现/轻量解码/结果整形，模块对外函数签名不变。
 *
 * 只做“描述 + 解析”，不建笔记/不落盘；建笔记和类型落盘在 renderer 的导入管线。
 * 不支持的文件也返回（supported:false），用户全选时不能静默消失。
 */
import fs from "node:fs";
import path from "node:path";
import { workbookFromCsv } from "../src/core/sheetImport.js";
import type { ImportPickedFileShape } from "../src/lib/types.js";
import { runCpuTask } from "./cpuTaskClient.js";
import { isTaskAbortError, TaskCancelledError, throwIfTaskAborted } from "../src/core/taskControl.js";

export const MAX_DOCUMENT_IMPORT_BYTES = 20 * 1024 * 1024;
export const IMPORT_EXTENSIONS = [".md", ".markdown", ".docx", ".xlsx", ".csv"] as const;
/** docx/xlsx 单文件解析超时（worker 内解析，超时回收 worker；进程内回退只拒绝调用方）。 */
export const DOCUMENT_IMPORT_PARSE_TIMEOUT_MS = 60_000;

export type ImportFileKind = "markdown" | "docx" | "xlsx" | "csv" | "other";

export type ImportPickedFile = ImportPickedFileShape;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function importKindOf(name: string): ImportFileKind {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".md" || ext === ".markdown") return "markdown";
  if (ext === ".docx") return "docx";
  if (ext === ".xlsx") return "xlsx";
  if (ext === ".csv") return "csv";
  return "other";
}

/** UTF-8 优先；失败按 GBK（Windows Excel 导出的中文 CSV 常见）兜底。 */
export function decodeImportText(buffer: Buffer): { text: string; encoding: "utf-8" | "gbk" } {
  const withoutBom = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? buffer.subarray(3) : buffer;
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(withoutBom), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("gbk").decode(withoutBom), encoding: "gbk" };
  }
}

async function describeDocx(absPath: string, signal?: AbortSignal): Promise<Pick<ImportPickedFile, "html" | "warnings">> {
  // mammoth 解析属于 CPU 重任务：只传路径，读取与转换在 CPU worker（Electron: utilityProcess）里做；
  // worker 不可用时由宿主回退进程内实现（模块 API 与错误语义不变）。
  return runCpuTask("docxDescribe", { absPath }, {
    timeoutMs: DOCUMENT_IMPORT_PARSE_TIMEOUT_MS,
    timeoutMessage: "解析 Word 文档超时",
    ...(signal ? { signal } : {}),
  });
}

async function describeXlsx(absPath: string, signal?: AbortSignal): Promise<Pick<ImportPickedFile, "workbook" | "warnings">> {
  return runCpuTask("xlsxDescribe", { absPath }, {
    timeoutMs: DOCUMENT_IMPORT_PARSE_TIMEOUT_MS,
    timeoutMessage: "解析 Excel 工作簿超时",
    ...(signal ? { signal } : {}),
  });
}

/**
 * 描述并预解析一个文件。解析异常只写进该文件条目的 error，不抛出整批。
 * 例外：signal 取消时整批停止，直接抛 name=AbortError 的 TaskCancelledError（不伪装成 parse error）。
 * @param absPath 绝对路径
 * @param signal 可选取消信号（CPU 宿主在排队/运行中取消；运行中 worker 会被回收）
 */
export async function describeImportFile(absPath: string, signal?: AbortSignal): Promise<ImportPickedFile> {
  throwIfTaskAborted(signal, "导入解析已取消");
  const name = path.basename(absPath);
  const kind = importKindOf(name);
  const entry: ImportPickedFile = {
    path: absPath,
    name,
    relativePath: name,
    size: 0,
    kind,
    supported: kind !== "other",
  };
  let stat: fs.Stats;
  try {
    stat = fs.statSync(absPath);
  } catch (error) {
    entry.error = "无法读取文件：" + errorMessage(error);
    return entry;
  }
  if (!stat.isFile()) {
    entry.error = "不是普通文件";
    return entry;
  }
  entry.size = stat.size;
  if (kind === "other") return entry;
  if (stat.size > MAX_DOCUMENT_IMPORT_BYTES) {
    entry.tooLarge = true;
    return entry;
  }
  const title = path.basename(name, path.extname(name));
  try {
    if (kind === "markdown") {
      throwIfTaskAborted(signal, "导入解析已取消");
      entry.markdown = fs.readFileSync(absPath, "utf8").replace(/^﻿/, "");
      return entry;
    }
    if (kind === "csv") {
      throwIfTaskAborted(signal, "导入解析已取消");
      const decoded = decodeImportText(fs.readFileSync(absPath));
      const result = workbookFromCsv(decoded.text, title);
      entry.workbook = result.workbook;
      entry.warnings = ["CSV 无类型信息，全部按文本导入", ...(decoded.encoding === "gbk" ? ["按 GBK 编码读取"] : []), ...result.warnings];
      return entry;
    }
    if (kind === "docx") {
      Object.assign(entry, await describeDocx(absPath, signal));
      throwIfTaskAborted(signal, "导入解析已取消");
      return entry;
    }
    Object.assign(entry, await describeXlsx(absPath, signal));
    throwIfTaskAborted(signal, "导入解析已取消");
    return entry;
  } catch (error) {
    // 取消不是「这个文件解析失败」：整批停下并向上抛标准 AbortError（IPC 层据此返回取消）。
    if (isTaskAbortError(error) || signal?.aborted) throw new TaskCancelledError("导入解析已取消");
    entry.error = "解析失败：" + errorMessage(error);
    return entry;
  }
}
