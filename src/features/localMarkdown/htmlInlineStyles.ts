/**
 * 行内 HTML 样式（Obsidian 支持的 sanitized inline HTML）：
 * 下划线 <u>、上标 <sup>、下标 <sub>、文字颜色 <span style="color:...">。
 *
 * 生成约束：HTML 标签只包纯文本；只在 Markdown 纯文本叶段内重建标签，不把 Markdown 标记包进 HTML。
 * 命令层与渲染层共用这里的扫描规则；不支持的 HTML 标签整体跳过，不尝试猜测或修复。
 */
import { analyzeInlineMarkdown, EditBuilder, type InlineAnalysis, type InlineSelection } from './inlineStyles';

export type HtmlInlineStyleId = 'underline' | 'superscript' | 'subscript' | 'textColor';
export type HtmlVerticalAlign = 'sup' | 'sub';
type HtmlTagName = 'u' | 'sup' | 'sub' | 'span';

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

export interface HtmlInlineStylePlan {
  from: number;
  to: number;
  insert: string;
  anchor: number;
  head: number;
  action: 'add' | 'remove';
  style: HtmlInlineStyleId;
  color?: string | null;
}

interface HtmlTagToken {
  from: number;
  to: number;
  kind: 'open' | 'close';
  name: HtmlTagName;
  style: HtmlInlineStyleId;
  color?: string;
}

interface HtmlElementScan {
  from: number;
  to: number;
  tokens: HtmlTagToken[];
  spans: HtmlInlineStyleSpan[];
}

interface HtmlStyleCoverage {
  underline: boolean;
  vertical: HtmlVerticalAlign | null;
  color: string | null;
}

interface SegmentChar {
  from: number;
  to: number;
  text: string;
  coverage: HtmlStyleCoverage;
}

interface HtmlSegment {
  from: number;
  to: number;
  chars: SegmentChar[];
  tags: HtmlTagToken[];
}

const EMPTY_COVERAGE: HtmlStyleCoverage = { underline: false, vertical: null, color: null };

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

function scanHtmlElement(source: string, from: number, to: number): HtmlElementScan | null {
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

function scanHtmlStyleAtoms(source: string, analysis: InlineAnalysis): HtmlElementScan[] {
  const scans: HtmlElementScan[] = [];
  for (const atom of analysis.atoms) {
    if (atom.type !== 'html') continue;
    const scan = scanHtmlElement(source, atom.from, atom.to);
    if (scan) scans.push(scan);
  }
  return scans;
}

let cachedSpanSource: string | null = null;
let cachedSpans: HtmlInlineStyleSpan[] | null = null;

/** 渲染层用：收集当前文本里全部受支持的 HTML 行内样式 span（嵌套的每个标签各一项）。 */
export function collectHtmlInlineStyles(source: string, analysis?: InlineAnalysis): HtmlInlineStyleSpan[] {
  // 渲染层每次重建都会调用；普通笔记没有 '<' 时直接跳过整篇行内分析。
  if (!analysis && !source.includes('<')) return [];
  if (!analysis && cachedSpanSource === source && cachedSpans) return cachedSpans;
  const tree = analysis ?? analyzeInlineMarkdown(source);
  const spans = scanHtmlStyleAtoms(source, tree).flatMap((scan) => scan.spans);
  if (!analysis) {
    cachedSpanSource = source;
    cachedSpans = spans;
  }
  return spans;
}

function coverageAt(spans: HtmlInlineStyleSpan[], from: number, to: number): HtmlStyleCoverage {
  let underline = false;
  let vertical: HtmlVerticalAlign | null = null;
  let color: string | null = null;
  for (const span of spans) {
    if (from < span.contentFrom || to > span.contentTo) continue;
    if (span.style === 'underline') underline = true;
    else if (span.style === 'superscript') vertical = 'sup';
    else if (span.style === 'subscript') vertical = 'sub';
    else if (span.color) color = span.color;
  }
  return { underline, vertical, color };
}

function buildSegments(source: string, analysis: InlineAnalysis, scans: HtmlElementScan[]): HtmlSegment[] {
  const intervals: { from: number; to: number }[] = [];
  for (const unit of analysis.units) if (unit.kind === 'text') intervals.push({ from: unit.rawFrom, to: unit.rawTo });
  for (const scan of scans) intervals.push({ from: scan.from, to: scan.to });
  intervals.sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: { from: number; to: number }[] = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval.from <= last.to) last.to = Math.max(last.to, interval.to);
    else merged.push({ ...interval });
  }
  const segments: HtmlSegment[] = [];
  for (const interval of merged) {
    const scansHere = scans.filter((scan) => scan.from >= interval.from && scan.to <= interval.to);
    const tags = scansHere.flatMap((scan) => scan.tokens).sort((a, b) => a.from - b.from);
    const spans = scansHere.flatMap((scan) => scan.spans).sort((a, b) => a.openFrom - b.openFrom || b.closeTo - a.closeTo);
    const chars: SegmentChar[] = [];
    let tagIndex = 0;
    let p = interval.from;
    while (p < interval.to) {
      const tag = tags[tagIndex];
      if (tag && p >= tag.from) {
        if (p < tag.to) p = tag.to;
        tagIndex++;
        continue;
      }
      const nextTag = tag ? tag.from : interval.to;
      for (; p < nextTag; p++) {
        const ch = source[p];
        if (ch === '\n' || ch === '\r') continue;
        chars.push({ from: p, to: p + 1, text: ch, coverage: coverageAt(spans, p, p + 1) });
      }
    }
    segments.push({ from: interval.from, to: interval.to, chars, tags });
  }
  return segments;
}

function isWhitespaceChar(ch: SegmentChar): boolean {
  return ch.text === ' ' || ch.text === '\t';
}

interface SelectedSegment {
  segment: HtmlSegment;
  firstIdx: number;
  lastIdx: number;
  nonWs: SegmentChar[];
}

function collectSelectedSegments(segments: HtmlSegment[], selection: InlineSelection): SelectedSegment[] {
  const from = Math.min(selection.anchor, selection.head);
  const to = Math.max(selection.anchor, selection.head);
  const out: SelectedSegment[] = [];
  for (const segment of segments) {
    const selected: number[] = [];
    for (let i = 0; i < segment.chars.length; i++) {
      const ch = segment.chars[i];
      if (ch.from < to && ch.to > from) selected.push(i);
    }
    if (!selected.length) continue;
    const nonWsIdx = selected.filter((i) => !isWhitespaceChar(segment.chars[i]));
    if (!nonWsIdx.length) continue;
    out.push({
      segment,
      firstIdx: nonWsIdx[0],
      lastIdx: nonWsIdx[nonWsIdx.length - 1],
      nonWs: nonWsIdx.map((i) => segment.chars[i]),
    });
  }
  return out;
}

function layersOf(cov: HtmlStyleCoverage): [string | null, string | null, string | null] {
  return [cov.color, cov.underline ? 'u' : null, cov.vertical];
}

/** 计算从 prev coverage 到 next coverage 在标记边界上闭合/重新打开的标签（按外层→内层 color / u / sup-sub）。 */
function boundaryTokens(prev: HtmlStyleCoverage, next: HtmlStyleCoverage): string {
  const a = layersOf(prev);
  const b = layersOf(next);
  let diff = 0;
  while (diff < 3 && a[diff] === b[diff]) diff++;
  if (diff === 3) return '';
  let out = '';
  for (let layer = 2; layer >= diff; layer--) {
    if (a[layer] === null) continue;
    out += layer === 0 ? '</span>' : layer === 1 ? '</u>' : '</' + a[layer] + '>';
  }
  for (let layer = diff; layer < 3; layer++) {
    if (b[layer] === null) continue;
    out += layer === 0 ? '<span style="color:' + b[layer] + '">' : layer === 1 ? '<u>' : '<' + b[layer] + '>';
  }
  return out;
}

function coverageHasStyle(cov: HtmlStyleCoverage, style: 'underline' | 'superscript' | 'subscript'): boolean {
  if (style === 'underline') return cov.underline;
  return cov.vertical === (style === 'superscript' ? 'sup' : 'sub');
}

function planHtmlStyle(source: string, selection: InlineSelection, style: HtmlInlineStyleId, color: string | null): HtmlInlineStylePlan | null {
  if (style === 'textColor' && color !== null && !isSafeInlineColor(color)) return null;
  const clamp = (n: number) => Math.max(0, Math.min(source.length, n));
  const safe: InlineSelection = { anchor: clamp(selection.anchor), head: clamp(selection.head) };
  if (safe.anchor === safe.head) return null;
  const analysis = analyzeInlineMarkdown(source);
  const scans = scanHtmlStyleAtoms(source, analysis);
  const segments = buildSegments(source, analysis, scans);
  const entries = collectSelectedSegments(segments, safe);
  if (!entries.length) return null;
  const allSelectedNonWs = entries.flatMap((entry) => entry.nonWs);
  let action: 'add' | 'remove';
  if (style === 'textColor') action = color === null ? 'remove' : 'add';
  else action = allSelectedNonWs.every((ch) => coverageHasStyle(ch.coverage, style)) ? 'remove' : 'add';
  const changed = new Set<HtmlSegment>();
  for (const entry of entries) {
    let localChanged = false;
    const segment = entry.segment;
    for (let i = entry.firstIdx; i <= entry.lastIdx; i++) {
      const cov = segment.chars[i].coverage;
      if (style === 'textColor') {
        if (action === 'remove') {
          if (cov.color !== null) { cov.color = null; localChanged = true; }
        } else if (cov.color?.toLowerCase() !== color!.toLowerCase()) {
          cov.color = color;
          localChanged = true;
        }
      } else if (style === 'underline') {
        const target = action === 'add';
        if (cov.underline !== target) { cov.underline = target; localChanged = true; }
      } else {
        const verticalTarget: HtmlVerticalAlign = style === 'superscript' ? 'sup' : 'sub';
        if (action === 'add') {
          if (cov.vertical !== verticalTarget) { cov.vertical = verticalTarget; localChanged = true; }
        } else if (cov.vertical === verticalTarget) {
          cov.vertical = null;
          localChanged = true;
        }
      }
    }
    if (localChanged) changed.add(segment);
  }
  if (!changed.size) return null;
  const builder = new EditBuilder();
  const inserts = new Map<number, string>();
  const addInsert = (pos: number, text: string) => {
    if (text) inserts.set(pos, (inserts.get(pos) ?? '') + text);
  };
  for (const segment of changed) {
    for (const tag of segment.tags) builder.deleteRange(tag.from, tag.to);
    let prev: HtmlStyleCoverage = EMPTY_COVERAGE;
    let prevTo = segment.chars.length ? segment.chars[0].from : segment.from;
    for (const ch of segment.chars) {
      const boundary = prevTo === segment.chars[0].from ? ch.from : prevTo;
      // 边界位置：第一个字符用自身 from；其余用前一个字符的 to（旧标签在两者之间，已被删除）。
      addInsert(boundary, boundaryTokens(prev, ch.coverage));
      prev = ch.coverage;
      prevTo = ch.to;
    }
    addInsert(prevTo, boundaryTokens(prev, EMPTY_COVERAGE));
  }
  for (const [pos, text] of [...inserts.entries()].sort((a, b) => a[0] - b[0])) {
    builder.insertMarker(pos, text, 'open', 'bold');
  }
  const built = builder.build(source);
  if (!built) return null;
  const lo = Math.min(safe.anchor, safe.head);
  const hi = Math.max(safe.anchor, safe.head);
  const newLo = built.mapPos(lo, 1);
  const newHi = built.mapPos(hi, -1);
  const reversed = safe.anchor > safe.head;
  return {
    from: built.from,
    to: built.to,
    insert: built.insert,
    anchor: reversed ? newHi : newLo,
    head: reversed ? newLo : newHi,
    action,
    style,
    color: style === 'textColor' ? (action === 'remove' ? null : color) : undefined,
  };
}

export function planHtmlInlineToggle(
  source: string,
  selection: InlineSelection,
  style: 'underline' | 'superscript' | 'subscript',
): HtmlInlineStylePlan | null {
  return planHtmlStyle(source, selection, style, null);
}

export function planHtmlTextColor(source: string, selection: InlineSelection, color: string | null): HtmlInlineStylePlan | null {
  return planHtmlStyle(source, selection, 'textColor', color);
}
