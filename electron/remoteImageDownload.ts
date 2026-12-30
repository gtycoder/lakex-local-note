/**
 * Lakex 远程图片下载核心（从 electron/resourceRepository.ts 抽出，供 ResourceRepository 与 LocalMarkdownService 共用）。
 *
 * 负责：URL 规范化（qpic https 升级）、防盗链 Referer 候选降级、主进程 SSRF 安全拉取（HttpFetcher 逐跳校验）、
 * 超时 / 尝试次数预算、体积与像素上限、HTML 反盗链页识别、图片格式嗅探。
 * 不负责：落盘文件名 / 存储位置 / 孤儿登记（由调用方决定，Lake 文档资源与本地 Markdown assets 各自处理）。
 */
import type { HttpFetcher } from "../src/core/httpFetcher.js";
import { AppError } from "../src/core/storeErrors.js";
import { SsrfError } from "./ssrf.js";
import { MAX_ATTACHMENT_BYTES, MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS } from "../src/core/storeLimits.js";
import { readImageDimensions, sniffImageFormat, type ImageFormat } from "../src/core/imageUtils.js";
import { imageRefererCandidates } from "../src/core/imageReferer.js";

const DOWNLOAD_TIMEOUT_MS = 30_000;
/** 响应体硬上限（261210）：大图慢速下载的绝对上限；「卡住」判定用 bodyIdleTimeoutMs（= timeoutMs）。 */
const DOWNLOAD_BODY_TIMEOUT_MS = 180_000;
const DOWNLOAD_MAX_ATTEMPTS = 3;
const DOWNLOAD_MAX_REDIRECTS = 5;
const DOWNLOAD_USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

export interface RemoteImageDownloadLimits {
  timeoutMs?: number;
  maxAttempts?: number;
}

export interface RemoteImageDownloadResult {
  bytes: Buffer;
  format: ImageFormat;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 可重试的 HTTP 状态：服务端临时问题（5xx / 408 / 425 / 429）与可能被防盗链临时拦的 403。 */
export function isRetryableStatus(status: number): boolean {
  return status === 403 || status === 408 || status === 425 || status === 429 || status >= 500;
}

function assertImageDimensions(bytes: Buffer): void {
  const dimensions = readImageDimensions(bytes);
  if (dimensions && dimensions.width * dimensions.height > MAX_IMAGE_PIXELS) {
    throw new AppError("InvalidInput", `图片尺寸过大（${dimensions.width}x${dimensions.height}），上限 ${MAX_IMAGE_PIXELS} 像素`);
  }
}

export async function downloadRemoteImageBytes(
  fetcher: HttpFetcher,
  url: string,
  limits?: RemoteImageDownloadLimits,
): Promise<RemoteImageDownloadResult> {
  // 261114：交互式粘贴图片允许调用方收窄下载预算（默认仍 30s × 3）。
  // 上限刻意不放开：单图下载拖到数分钟只会制造「卡片早已失败、字节才落地」的孤儿资源窗口。
  const timeoutMs = Math.min(60_000, Math.max(1_000, Math.round(limits?.timeoutMs ?? DOWNLOAD_TIMEOUT_MS)));
  const maxAttempts = Math.min(DOWNLOAD_MAX_ATTEMPTS, Math.max(1, Math.round(limits?.maxAttempts ?? DOWNLOAD_MAX_ATTEMPTS)));
  let normalized = url.startsWith("//") ? `https:${url}` : url;
  const parsed = new URL(normalized);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError("InvalidInput", "图片地址仅支持 HTTP 或 HTTPS");
  }
  // 微信图片（qpic.cn）一律走 https（思源同口径）：http 会被重定向/校验，部分地址直接 400。
  if (parsed.protocol === "http:" && /(^|\.)qpic\.cn$/i.test(parsed.hostname)) {
    parsed.protocol = "https:";
    normalized = parsed.toString();
  }

  let lastError: unknown = null;
  // 261209：少数派（cdnfile.sspai.com）等 CDN 的防盗链只认有没有 Referer，不带就 403；
  // 候选顺序 = 站点根 → 图片域名 origin → 不带，逐个在 403 时降级。
  const refererCandidates = imageRefererCandidates(normalized);
  let referer: string | null = refererCandidates.shift() ?? null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      for (;;) {
        const response = await fetcher.fetch(normalized, {
          timeoutMs,
          maxRedirects: DOWNLOAD_MAX_REDIRECTS,
          userAgent: DOWNLOAD_USER_AGENT,
          // 261210：大图（直播吧动图 9–16MB）在慢速 CDN 上需要几十秒 —— 只要还有字节到达就允许下完；
          // 真正的“卡住”仍由 idle（默认 = timeoutMs）判定；硬上限防止半死连接无限拖。
          bodyIdleTimeoutMs: timeoutMs,
          bodyTimeoutMs: Math.max(timeoutMs, DOWNLOAD_BODY_TIMEOUT_MS),
          ...(referer ? { referer } : {}),
        });
        try {
          // 带 Referer 仍 403 ⇒ 立刻换下一个候选（站点根 → origin → 不带），不占 attempt 预算
          if (response.status === 403 && referer) {
            response.abort();
            referer = refererCandidates.shift() ?? null;
            continue;
          }
          if (response.status < 200 || response.status >= 300) {
            response.abort();
            // 4xx 里只有 408/429 值得重试；其余（404/410/413…）是地址本身不可用，立刻给可读原因。
            if (!isRetryableStatus(response.status)) {
              throw new AppError("InvalidInput", `下载失败: HTTP ${response.status}（该地址不可用，不再重试）`);
            }
            throw new AppError("Internal", `下载失败: HTTP ${response.status}`);
          }
          // 反盗链/登录墙会把图片地址重定向或直接返回一个网页：这不是可重试的网络抖动，
          // 立刻给出可读原因，别把 HTML 当图片写盘。
          const contentType = String(response.headers["content-type"] ?? "").toLowerCase();
          if (contentType.includes("text/html")) {
            response.abort();
            throw new AppError("InvalidInput", "目标地址返回的是网页而不是图片（可能被防盗链拦截或需要登录）");
          }
          const declared = response.headers["content-length"];
          const declaredLength = Number(Array.isArray(declared) ? declared[0] : declared || 0);
          if (declaredLength > MAX_IMAGE_BYTES) {
            response.abort();
            throw new AppError("InvalidInput", "图片超过 25 MiB");
          }
          const chunks: Uint8Array[] = [];
          let total = 0;
          for await (const chunk of response.body) {
            total += chunk.length;
            if (total > MAX_IMAGE_BYTES) {
              response.abort();
              throw new AppError("InvalidInput", "图片超过 25 MiB");
            }
            chunks.push(chunk);
          }
          const bytes = Buffer.concat(chunks as Buffer[]);
          assertImageDimensions(bytes);
          if (bytes.length === 0) throw new AppError("InvalidInput", "图片为空");
          if (bytes.length > MAX_ATTACHMENT_BYTES) throw new AppError("InvalidInput", `图片超过 ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MiB 协议上限`);
          const format = sniffImageFormat(bytes);
          if (!format) throw new AppError("InvalidInput", "仅支持 PNG、JPEG、GIF、WebP 和 AVIF 图片");
          return { bytes, format };
        } finally {
          response.abort();
        }
      }
    } catch (error) {
      if (error instanceof AppError && error.kind === "InvalidInput") throw error;
      if (error instanceof SsrfError) throw new AppError("InvalidInput", error.message);
      lastError = error instanceof Error && error.name === "AbortError"
        ? new AppError("Internal", `下载超时（${timeoutMs / 1000}s）`)
        : new AppError("Internal", `网络错误: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (attempt < maxAttempts) await sleep(attempt * 500);
  }
  throw lastError instanceof AppError ? lastError : new AppError("Internal", `下载失败: ${String(lastError)}`);
}
