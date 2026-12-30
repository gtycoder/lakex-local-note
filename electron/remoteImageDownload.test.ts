import { describe, expect, it, vi } from "vitest";
import type { HttpFetcher, HttpFetchOptions, HttpResponse } from "../src/core/httpFetcher.js";
import type { ImageFormat } from "../src/core/imageUtils.js";
import { MAX_IMAGE_BYTES } from "../src/core/storeLimits.js";
import { downloadRemoteImageBytes } from "./remoteImageDownload.js";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG_MIN = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_MIN = Buffer.from("GIF89a\x01\x00\x01\x00", "latin1");
const WEBP_MIN = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]);
const AVIF_MIN = Buffer.concat([Buffer.alloc(4), Buffer.from("ftypavif")]);

interface ResponseInit {
  headers?: Record<string, string | string[] | undefined>;
  chunks?: Uint8Array[];
}

function makeResponse(status: number, init: ResponseInit = {}): HttpResponse {
  const chunks = init.chunks ?? [];
  return {
    status,
    headers: init.headers ?? {},
    body: (async function* () { for (const chunk of chunks) yield chunk; })(),
    abort: vi.fn(),
  };
}

function okResponse(bytes: Uint8Array, headers: Record<string, string | string[] | undefined> = {}): HttpResponse {
  return makeResponse(200, { headers, chunks: [bytes] });
}

function makeFetcher(handler: (url: string, options: HttpFetchOptions) => HttpResponse | Promise<HttpResponse>) {
  const fetch = vi.fn(async (url: string, options: HttpFetchOptions) => handler(url, options));
  return { fetch, fetcher: { fetch } as HttpFetcher };
}

function queuedFetcher(responses: HttpResponse[]) {
  const queue = [...responses];
  return makeFetcher(() => {
    const next = queue.shift();
    if (!next) throw new Error("fetcher 调用次数超出预期");
    return next;
  });
}

describe("downloadRemoteImageBytes（本地 Markdown 远程图片下载核心）", () => {
  it("成功时返回响应字节并按内容嗅探格式（PNG / JPEG / GIF / WebP / AVIF）", async () => {
    const cases: Array<[string, Buffer, ImageFormat]> = [
      ["PNG", PNG_1X1, { mimeType: "image/png", extension: "png" }],
      ["JPEG", JPEG_MIN, { mimeType: "image/jpeg", extension: "jpg" }],
      ["GIF", GIF_MIN, { mimeType: "image/gif", extension: "gif" }],
      ["WebP", WEBP_MIN, { mimeType: "image/webp", extension: "webp" }],
      ["AVIF", AVIF_MIN, { mimeType: "image/avif", extension: "avif" }],
    ];
    for (const [label, bytes, format] of cases) {
      const { fetch, fetcher } = makeFetcher(() => okResponse(bytes));
      const result = await downloadRemoteImageBytes(fetcher, `https://cdn.example.com/${label.toLowerCase()}.bin`, { maxAttempts: 1 });
      expect(result.bytes.equals(bytes)).toBe(true);
      expect(result.format, label).toEqual(format);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("协议相对地址 //host 先补 https 再请求", async () => {
    const { fetch, fetcher } = makeFetcher(() => okResponse(PNG_1X1));
    const result = await downloadRemoteImageBytes(fetcher, "//cdn.example.com/pics/a.png", { maxAttempts: 1 });
    expect(result.format.mimeType).toBe("image/png");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe("https://cdn.example.com/pics/a.png");
    expect(fetch.mock.calls[0][1]).toMatchObject({
      timeoutMs: 30_000,
      maxRedirects: 5,
      bodyIdleTimeoutMs: 30_000,
      bodyTimeoutMs: 180_000,
    });
    expect(fetch.mock.calls[0][1].userAgent).toContain("Mozilla/5.0");
    expect(fetch.mock.calls[0][1].referer).toBe("https://example.com/");
  });

  it("http 的微信 qpic 图片升级为 https，并带文章页 Referer", async () => {
    const { fetch, fetcher } = makeFetcher(() => okResponse(PNG_1X1));
    await downloadRemoteImageBytes(fetcher, "http://mmbiz.qpic.cn/sz_mmbiz_jpg/abc/640?wx_fmt=jpeg", { maxAttempts: 1 });
    expect(fetch.mock.calls[0][0]).toBe("https://mmbiz.qpic.cn/sz_mmbiz_jpg/abc/640?wx_fmt=jpeg");
    expect(fetch.mock.calls[0][1].referer).toBe("https://mp.weixin.qq.com/");
  });

  it("403 带 Referer 时换下一个候选（不占重试预算），最后可无 Referer 成功", async () => {
    const siteRoot403 = makeResponse(403);
    const origin403 = makeResponse(403);
    const success = okResponse(PNG_1X1);
    const { fetch, fetcher } = queuedFetcher([siteRoot403, origin403, success]);
    const result = await downloadRemoteImageBytes(fetcher, "https://cdnfile.sspai.com/2026/6/30/article/b.png?imageMogr2/format/webp", {
      timeoutMs: 15_000,
      maxAttempts: 1,
    });
    expect(result.format.mimeType).toBe("image/png");
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[0][0]).toBe("https://cdnfile.sspai.com/2026/6/30/article/b.png?imageMogr2/format/webp");
    expect(fetch.mock.calls[0][1].referer).toBe("https://sspai.com/");
    expect(fetch.mock.calls[1][1].referer).toBe("https://cdnfile.sspai.com/");
    expect(fetch.mock.calls[2][1].referer).toBeUndefined();
    expect(siteRoot403.abort).toHaveBeenCalled();
    expect(origin403.abort).toHaveBeenCalled();
    expect(success.abort).toHaveBeenCalledTimes(1);
  });

  it("403 / 5xx 重试次数受 limits.maxAttempts 约束", async () => {
    const forbidden = makeFetcher(() => makeResponse(403));
    await expect(downloadRemoteImageBytes(forbidden.fetcher, "http://127.0.0.1:19876/a.png", { timeoutMs: 1000, maxAttempts: 2 }))
      .rejects.toThrow(/HTTP 403/);
    expect(forbidden.fetch).toHaveBeenCalledTimes(2);

    const unavailable = makeFetcher(() => makeResponse(503));
    await expect(downloadRemoteImageBytes(unavailable.fetcher, "https://cdn.example.com/e.png", { timeoutMs: 1000, maxAttempts: 2 }))
      .rejects.toThrow(/HTTP 503/);
    expect(unavailable.fetch).toHaveBeenCalledTimes(2);
  });

  it("maxAttempts 夹到至少 1（传 0 也不会跳过首次请求）", async () => {
    const { fetch, fetcher } = makeFetcher(() => makeResponse(503));
    await expect(downloadRemoteImageBytes(fetcher, "http://127.0.0.1:19876/a.png", { maxAttempts: 0 })).rejects.toThrow(/HTTP 503/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("404 等不可重试 4xx 是永久失败：只请求一次，不浪费重试预算", async () => {
    for (const status of [400, 404, 410, 413]) {
      const { fetch, fetcher } = makeFetcher(() => makeResponse(status));
      await expect(downloadRemoteImageBytes(fetcher, "https://cdn.example.com/g.png", { maxAttempts: 3 }))
        .rejects.toThrow(/不再重试/);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("HTTP 200 但 content-type 为 HTML：判为失败且不读取响应体字节", async () => {
    let bodyRead = false;
    const response: HttpResponse = {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: (async function* () { bodyRead = true; yield Buffer.from("<html>blocked</html>"); })(),
      abort: vi.fn(),
    };
    const { fetch, fetcher } = makeFetcher(() => response);
    await expect(downloadRemoteImageBytes(fetcher, "https://cdn.example.com/x.png", { maxAttempts: 1 }))
      .rejects.toThrow(/网页而不是图片/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(bodyRead).toBe(false);
    expect(response.abort).toHaveBeenCalled();
  });

  it("超时 AbortError 映射为「下载超时（Ns）」", async () => {
    const abortError = Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    const { fetch, fetcher } = makeFetcher(() => { throw abortError; });
    await expect(downloadRemoteImageBytes(fetcher, "https://cdn.example.com/slow.png", { timeoutMs: 5_000, maxAttempts: 1 }))
      .rejects.toThrow(/下载超时（5s）/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("普通网络错误映射为「网络错误: ...」", async () => {
    const { fetcher } = makeFetcher(() => { throw new Error("socket hang up"); });
    await expect(downloadRemoteImageBytes(fetcher, "https://cdn.example.com/err.png", { maxAttempts: 1 }))
      .rejects.toThrow(/网络错误: socket hang up/);
  });

  it("空响应体与非图片字节都拒绝", async () => {
    const empty = makeResponse(200, { headers: { "content-type": "image/png" } });
    const emptyFetcher = queuedFetcher([empty]);
    await expect(downloadRemoteImageBytes(emptyFetcher.fetcher, "https://cdn.example.com/empty.png", { maxAttempts: 1 }))
      .rejects.toThrow(/图片为空/);
    expect(empty.abort).toHaveBeenCalled();

    const garbage = makeResponse(200, { headers: { "content-type": "application/octet-stream" }, chunks: [Buffer.from("not an image")] });
    const garbageFetcher = queuedFetcher([garbage]);
    await expect(downloadRemoteImageBytes(garbageFetcher.fetcher, "https://cdn.example.com/text.png", { maxAttempts: 1 }))
      .rejects.toThrow(/仅支持 PNG、JPEG、GIF、WebP 和 AVIF/);
    expect(garbage.abort).toHaveBeenCalled();
  });

  it("content-length 超过 25 MiB 直接拒绝，不读取响应体", async () => {
    let bodyRead = false;
    const response: HttpResponse = {
      status: 200,
      headers: { "content-type": "image/png", "content-length": String(MAX_IMAGE_BYTES + 1) },
      body: (async function* () { bodyRead = true; yield PNG_1X1; })(),
      abort: vi.fn(),
    };
    const { fetcher } = makeFetcher(() => response);
    await expect(downloadRemoteImageBytes(fetcher, "https://cdn.example.com/huge.png", { maxAttempts: 1 }))
      .rejects.toThrow(/图片超过 25 MiB/);
    expect(bodyRead).toBe(false);
    expect(response.abort).toHaveBeenCalled();
  });

  it("limits 收窄到 15000 / 3：传给 fetcher 的 timeoutMs 与 body 预算按收窄值生效", async () => {
    const { fetch, fetcher } = makeFetcher(() => okResponse(PNG_1X1));
    await downloadRemoteImageBytes(fetcher, "https://cdn.example.com/limits.png", { timeoutMs: 15_000, maxAttempts: 3 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1]).toMatchObject({
      timeoutMs: 15_000,
      maxRedirects: 5,
      bodyIdleTimeoutMs: 15_000,
      bodyTimeoutMs: 180_000,
      referer: "https://example.com/",
    });
  });

  it("默认预算 30s；越界 timeoutMs 夹回 1s~60s", async () => {
    const { fetch, fetcher } = makeFetcher(() => okResponse(PNG_1X1));
    await downloadRemoteImageBytes(fetcher, "https://cdn.example.com/default.png");
    expect(fetch.mock.calls[0][1]).toMatchObject({ timeoutMs: 30_000, bodyIdleTimeoutMs: 30_000, bodyTimeoutMs: 180_000 });
    await downloadRemoteImageBytes(fetcher, "https://cdn.example.com/small.png", { timeoutMs: 10 });
    expect(fetch.mock.calls[1][1]).toMatchObject({ timeoutMs: 1_000, bodyIdleTimeoutMs: 1_000 });
    await downloadRemoteImageBytes(fetcher, "https://cdn.example.com/large.png", { timeoutMs: 10_000_000 });
    expect(fetch.mock.calls[2][1]).toMatchObject({ timeoutMs: 60_000, bodyIdleTimeoutMs: 60_000 });
  });

  it("非 http(s) 地址直接拒绝且不触网", async () => {
    const { fetch, fetcher } = makeFetcher(() => okResponse(PNG_1X1));
    await expect(downloadRemoteImageBytes(fetcher, "ftp://cdn.example.com/a.png")).rejects.toThrow(/仅支持 HTTP 或 HTTPS/);
    await expect(downloadRemoteImageBytes(fetcher, "file:///tmp/a.png")).rejects.toThrow(/仅支持 HTTP 或 HTTPS/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
