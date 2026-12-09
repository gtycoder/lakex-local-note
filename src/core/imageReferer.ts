/**
 * 远端图片下载的 Referer 候选（261209：少数派/知乎等 CDN 的防盗链只认「有没有 Referer」，
 * 不带就 403；实测 cdnfile.sspai.com 带任意 Referer 都放行）。
 *
 * 候选顺序（逐个试，最后退回「不带」由调用方决定）：
 *   ① 站点根（eTLD+1）：cdnfile.sspai.com/... → https://sspai.com/
 *   ② 图片域名自身 origin：https://cdnfile.sspai.com/（覆盖「只认自己域名 Referer」的 CDN）
 *   ③ 由调用方退回无 Referer（保住改前能下载的站点）
 *
 * 为什么不用完整页面地址：粘贴管线只拿到图片 URL，拿不到来源页；站点根/自身 origin 是对
 * 「存在性校验」与「只放行本站」两类防盗链最通用的猜测。拿不到就少一个候选，不影响 SSRF 判定。
 */
const SECOND_LEVEL_LABELS = new Set(["com", "co", "net", "org", "gov", "edu", "ac", "or", "ne", "go"]);

interface ParsedImageUrl {
  url: URL;
  host: string;
}

function parseImageUrl(raw: string): ParsedImageUrl | null {
  let url: URL;
  try {
    url = new URL(raw.startsWith("//") ? "https:" + raw : raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.replace(/\.$/, "");
  if (!host || host === "localhost") return null;
  // IPv4 / IPv6（URL.hostname 的 IPv6 带方括号）没有「站点根」语义
  if (host.includes(":") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  return { url, host };
}

/** 站点根（eTLD+1）：两级后缀（co.uk / com.cn）保留三段。 */
function siteRootOf(host: string): string | null {
  const labels = host.split(".");
  if (labels.length < 2) return null;
  const tld = labels[labels.length - 1].toLowerCase();
  const second = labels[labels.length - 2].toLowerCase();
  const take = tld.length === 2 && SECOND_LEVEL_LABELS.has(second) && labels.length >= 3 ? 3 : 2;
  return labels.slice(-take).join(".");
}

function withPort(url: URL, host: string): string {
  return url.protocol + "//" + host + (url.port ? ":" + url.port : "") + "/";
}

/** 按优先级返回 Referer 候选（去重；空数组 = 没有可推断的站点根，调用方直接不带 Referer）。 */
export function imageRefererCandidates(raw: string): string[] {
  const parsed = parseImageUrl(raw);
  if (!parsed) return [];
  const site = siteRootOf(parsed.host);
  const candidates: string[] = [];
  if (site && site !== parsed.host) candidates.push(withPort(parsed.url, site));
  candidates.push(withPort(parsed.url, parsed.host));
  return candidates;
}

/** 兼容入口：首选候选（站点根），没有则 null。 */
export function refererForImageUrl(raw: string): string | null {
  return imageRefererCandidates(raw)[0] ?? null;
}
