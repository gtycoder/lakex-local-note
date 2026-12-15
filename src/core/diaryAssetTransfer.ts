import { isSafePathSegment } from "./storeUtils.js";

export interface DiaryAssetTransfer {
  body: string;
  filenames: string[];
  missing: string[];
}

function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodeUrlComponent(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

/** 识别同一日记的资源 URL，包括旧卡片中的相对路径和一至两层编码。正文其他文字原样保留。 */
export function planDiaryAssetTransfer(
  sourceBody: string,
  noteId: string,
  quickNoteId: string,
  available: ReadonlySet<string>,
): DiaryAssetTransfer {
  const filenames = new Set<string>();
  const missing = new Set<string>();
  let body = sourceBody;
  for (let depth = 0; depth <= 2; depth += 1) {
    const encode = (value: string) => {
      for (let i = 0; i < depth; i += 1) value = encodeURIComponent(value);
      return value;
    };
    const from = encode(`/${noteId}/`);
    const to = encode(`/quick-notes/${quickNoteId}/`);
    const origin = [
      escapePattern(encode("http://127.0.0.1:")) + "\\d+",
      escapePattern(encode("https://127.0.0.1:")) + "\\d+",
      escapePattern(encode("lake-asset:/")),
    ];
    const quoteTokens = ['"', "'", "&quot;"].map(encode);
    const start = [...origin, ...quoteTokens.map(escapePattern), escapePattern(encode("]("))];
    if (depth === 0) start.push("\\b(?:href|src)\\s*=\\s*");
    const scope = new RegExp("(" + start.join("|") + ")(" + escapePattern(from) + ")", "gi");
    const terminators = [...quoteTokens.map(escapePattern), ...["?", "#", "<", ">"].map((part) => escapePattern(encode(part)))];
    const quotedEnd = new RegExp(terminators.concat("[\\r\\n<>]").join("|"), "i");
    const unquotedEnd = new RegExp(terminators.concat("[\\s<>&)]").join("|"), "i");
    body = body.replace(scope, (match: string, head: string, rawScope: string, offset: number, whole: string) => {
      // 百分号十六进制大小写等价，文档 id 本身按原样比较。
      if (rawScope.replace(/%[0-9a-f]{2}/gi, (hex) => hex.toUpperCase()) !== from) return match;
      const fromIndex = offset + match.length;
      const previous = whole.slice(Math.max(0, offset - 12), offset);
      const quoted = quoteTokens.some((quote) => head.toUpperCase() === quote.toUpperCase()
        || previous.toUpperCase().endsWith(quote.toUpperCase()));
      const tail = whole.slice(fromIndex);
      const boundary = tail.search(quoted ? quotedEnd : unquotedEnd);
      let name = boundary < 0 ? tail : tail.slice(0, boundary);
      for (let i = 0; i < depth; i += 1) name = decodeUrlComponent(name);
      if (!name) return match;
      const decoded = decodeUrlComponent(name);
      const filename = available.has(decoded) ? decoded : available.has(name) ? name : undefined;
      if (!filename || !isSafePathSegment(filename)) {
        missing.add(decoded);
        return match;
      }
      filenames.add(filename);
      return head + to;
    });
  }
  return { body, filenames: [...available].filter((name) => filenames.has(name)), missing: [...missing] };
}
