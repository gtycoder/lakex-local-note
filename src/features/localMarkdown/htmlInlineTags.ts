/**
 * 受支持的行内 HTML 子集扫描器（供样式引擎原子判断与 HTML 样式规划/渲染共用）。
 * 只接受无属性的 <u>/<sup>/<sub> 与仅含 color 的 <span style="color:...">；嵌套也只能是这些标签。
 * 扫描器不理解 Markdown 语法，只做标签配对与属性白名单。
 */
export type HtmlInlineStyleId = 'underline' | 'superscript' | 'subscript' | 'textColor';
export type HtmlVerticalAlign = 'sup' | 'sub';
export type HtmlTagName = 'u' | 'sup' | 'sub' | 'span';

export interface HtmlInlineStyleSpan {
  style: HtmlInlineStyleId;
  color?: string;
  openFrom: number;
  openTo: number;
  contentFrom: number;
  contentTo: number;
  closeFrom: number;
  closeTo: number;
}

export interface HtmlTagToken {
  from: number;
  to: number;
  kind: 'open' | 'close';
  name: HtmlTagName;
  style: HtmlInlineStyleId;
  color?: string;
}

export interface HtmlElementScan {
  from: number;
  to: number;
  tokens: HtmlTagToken[];
  spans: HtmlInlineStyleSpan[];
}

function isSupportedTagName(name: string): name is HtmlTagName {
  return name === 'u' || name === 'sup' || name === 'sub' || name === 'span';
}

/** 只接受安全的 CSS 颜色写法：hex / 关键字 / rgb(...) / hsl(...)，且不允许引号、分号、嵌套括号。 */
export function isSafeInlineColor(value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)) return true;
  if (/^[a-zA-Z]+$/.test(v)) return true;
  return /^(?:rgb|rgba|hsl|hsla)\(\s*[0-9a-zA-Z.%,\/\s+-]+\)$/.test(v);
}

function findTagEnd(source: string, start: number, limit: number): number {
  let quote: string | null = null;
  for (let i = start + 1; i < limit; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function parseOpenTag(raw: string): { name: HtmlTagName; style: HtmlInlineStyleId; color?: string } | null {
  const m = /^<\s*([A-Za-z][A-Za-z0-9:-]*)([\s\S]*?)>$/.exec(raw);
  if (!m) return null;
  const name = m[1].toLowerCase();
  if (!isSupportedTagName(name)) return null;
  const attrs = m[2];
  if (name !== 'span') {
    if (attrs.trim() !== '') return null;
    return { name, style: name === 'u' ? 'underline' : name === 'sup' ? 'superscript' : 'subscript' };
  }
  const sm = /^\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')\s*$/i.exec(attrs);
  if (!sm) return null;
  const colorMatch = /^\s*color\s*:\s*([^;]+?)\s*;?\s*$/i.exec(sm[1] ?? sm[2] ?? '');
  if (!colorMatch) return null;
  const color = colorMatch[1].trim();
  if (!isSafeInlineColor(color)) return null;
  return { name, style: 'textColor', color };
}

export function scanHtmlElement(source: string, from: number, to: number): HtmlElementScan | null {
  const raw = source.slice(from, to);
  if (raw.includes('\n') || raw.includes('\r')) return null;
  const tokens: HtmlTagToken[] = [];
  const spans: HtmlInlineStyleSpan[] = [];
  const stack: Array<{ name: HtmlTagName; style: HtmlInlineStyleId; color?: string; openFrom: number; openTo: number }> = [];
  let i = from;
  while (i < to) {
    const lt = source.indexOf('<', i);
    if (lt < 0) break;
    const gt = findTagEnd(source, lt, to);
    if (gt < 0) return null;
    const tag = source.slice(lt, gt + 1);
    const close = /^<\s*\/\s*([A-Za-z][A-Za-z0-9:-]*)\s*>$/.exec(tag);
    if (close) {
      const name = close[1].toLowerCase();
      if (!isSupportedTagName(name)) return null;
      const open = stack.pop();
      if (!open || open.name !== name) return null;
      tokens.push({ from: lt, to: gt + 1, kind: 'close', name: open.name, style: open.style });
      spans.push({
        style: open.style,
        color: open.color,
        openFrom: open.openFrom,
        openTo: open.openTo,
        contentFrom: open.openTo,
        contentTo: lt,
        closeFrom: lt,
        closeTo: gt + 1,
      });
    } else {
      const open = parseOpenTag(tag);
      if (!open) return null;
      tokens.push({ from: lt, to: gt + 1, kind: 'open', name: open.name, style: open.style, color: open.color });
      stack.push({ ...open, openFrom: lt, openTo: gt + 1 });
    }
    i = gt + 1;
  }
  if (stack.length || !tokens.length) return null;
  const first = tokens[0];
  const last = tokens[tokens.length - 1];
  if (first.from !== from || first.kind !== 'open' || last.to !== to || last.kind !== 'close') return null;
  if (!spans.some((s) => s.openFrom === from && s.closeTo === to)) return null;
  spans.sort((a, b) => a.openFrom - b.openFrom || b.closeTo - a.closeTo);
  return { from, to, tokens, spans };
}
