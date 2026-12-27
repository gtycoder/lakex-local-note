import { AppError } from "../../src/core/storeErrors.js";

import { AI_PDF_MAX_BYTES } from "../../src/core/aiAttachmentFiles.js";
import { runCpuTask } from "../cpuTaskClient.js";
import { CpuTaskRemoteError, CpuTaskTimeoutError } from "../cpuTaskHost.js";
import type { PdfTextTaskResult } from "../cpuTaskProtocol.js";
import { isTaskAbortError, throwIfTaskAborted } from "../../src/core/taskControl.js";
export { AI_PDF_MAX_BYTES, AI_PDF_MAX_CHARS } from "../../src/core/aiAttachmentFiles.js";
export const AI_PDF_TIMEOUT_MS = 10_000;

interface PdfCacheEntry { text: string; pages: number; truncated: boolean; at: number }

/** 请求间缓存：整列 AI 生成会对同一份 PDF 重复抽取（key = noteId/filename/size）。 */
const cache = new Map<string, PdfCacheEntry>();
const CACHE_MAX_ENTRIES = 24;
const CACHE_TTL_MS = 10 * 60_000;

/** 仅测试用：清空抽取缓存。 */
export function clearPdfTextCache(): void { cache.clear(); }

function cacheGet(key: string): PdfCacheEntry | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) { cache.delete(key); return null; }
  return hit;
}
function cacheSet(key: string, entry: PdfCacheEntry): void {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, entry);
}

/**
 * 抽取 PDF 文本（主进程）：供应商侧不支持 PDF 文档输入，统一在本地抽成文本。
 * 上限 = 源文件 32MiB / 结果 6 万字符 / 单文档 10s；抽不到文字（扫描件）明确报错，绝不静默发空。
 *
 * 解析本身在 CPU 任务宿主里执行：Electron 下走 utilityProcess（unpdf 不再压主事件循环）；
 * 非 Electron / worker 启动失败时由宿主回退到主进程内实现并只警告一次。缓存仍留主进程。
 */
export async function extractPdfText(bytes: Buffer, cacheKey?: string, signal?: AbortSignal): Promise<{ text: string; pages: number; truncated: boolean }> {
  throwIfTaskAborted(signal, "已取消读取 PDF");
  if (bytes.length > AI_PDF_MAX_BYTES) throw new AppError("InvalidInput", "PDF 文件过大（上限 " + Math.round(AI_PDF_MAX_BYTES / 1024 / 1024) + "MB）");
  if (cacheKey) {
    const hit = cacheGet(cacheKey);
    if (hit) return { text: hit.text, pages: hit.pages, truncated: hit.truncated };
  }
  let result: PdfTextTaskResult;
  try {
    result = await runCpuTask("pdfText", { bytes }, {
      timeoutMs: AI_PDF_TIMEOUT_MS,
      timeoutMessage: "读取 PDF 超时",
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    // 取消 = 标准 AbortError：原样透传（排队/运行中的任务由 CPU 宿主取消；运行中 worker 会被回收）。
    if (isTaskAbortError(error)) throw error;
    // 跨进程后 AppError 的 instanceof 丢失：按序列化下来的 kind 还原既有用户可见语义。
    if (error instanceof CpuTaskTimeoutError) throw new AppError("InvalidInput", "读取 PDF 超时");
    if (error instanceof CpuTaskRemoteError && error.appErrorKind === "InvalidInput") throw new AppError("InvalidInput", error.message);
    throw error;
  }
  throwIfTaskAborted(signal, "已取消读取 PDF");
  const { text, pages, truncated } = result;
  if (cacheKey) cacheSet(cacheKey, { text, pages, truncated, at: Date.now() });
  return { text, pages, truncated };
}
