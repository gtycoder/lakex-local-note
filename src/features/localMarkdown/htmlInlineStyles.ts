/**
 * 行内 HTML 样式（Obsidian 支持的 sanitized inline HTML）：
 * 下划线 <u>、上标 <sup>、下标 <sub>、文字颜色 <span style="color:...">。
 *
 * 生成约束：HTML 标签只包纯文本；只在 Markdown 纯文本叶段内重建标签，不把 Markdown 标记包进 HTML。
 * 命令层与渲染层共用这里的扫描规则；不支持的 HTML 标签整体跳过，不尝试猜测或修复。
 */
import {
  analyzeInlineMarkdown,
  EditBuilder,
  type InlineAnalysis,
  type InlineSelection,
  type InlineStyleId,
  type StyleSpan,
} from './inlineStyles';
import {
  isSafeInlineColor,
  scanHtmlElement,
  type HtmlElementScan,
  type HtmlInlineStyleId,
  type HtmlInlineStyleSpan,
  type HtmlTagToken,
  type HtmlVerticalAlign,
} from './htmlInlineTags';

export { isSafeInlineColor } from './htmlInlineTags';
export type { HtmlInlineStyleId, HtmlVerticalAlign, HtmlInlineStyleSpan } from './htmlInlineTags';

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

function scanHtmlStyleAtoms(source: string, analysis: InlineAnalysis): HtmlElementScan[] {
  const scans: HtmlElementScan[] = [];
  for (const element of analysis.htmlElements) {
    const scan = scanHtmlElement(source, element.from, element.to);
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

function buildSegments(analysis: InlineAnalysis, scans: HtmlElementScan[]): HtmlSegment[] {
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
  const textUnits = analysis.units
    .filter((unit) => unit.kind === 'text')
    .sort((a, b) => a.rawFrom - b.rawFrom);
  const segments: HtmlSegment[] = [];
  let unitPointer = 0;
  for (const interval of merged) {
    while (unitPointer < textUnits.length && textUnits[unitPointer].rawTo <= interval.from) unitPointer++;
    const scansHere = scans.filter((scan) => scan.from >= interval.from && scan.to <= interval.to);
    const tags = scansHere.flatMap((scan) => scan.tokens).sort((a, b) => a.from - b.from);
    const spans = scansHere.flatMap((scan) => scan.spans).sort((a, b) => a.openFrom - b.openFrom || b.closeTo - a.closeTo);
    const chars: SegmentChar[] = [];
    let cursor = unitPointer;
    while (cursor < textUnits.length && textUnits[cursor].rawFrom < interval.to) {
      const unit = textUnits[cursor];
      if (unit.rawFrom >= interval.from && unit.rawTo <= interval.to) {
        chars.push({ from: unit.rawFrom, to: unit.rawTo, text: unit.text, coverage: coverageAt(spans, unit.rawFrom, unit.rawTo) });
      }
      cursor++;
    }
    unitPointer = cursor;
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
function transitionTokens(prev: HtmlStyleCoverage, next: HtmlStyleCoverage): { close: string; open: string } {
  const a = layersOf(prev);
  const b = layersOf(next);
  let diff = 0;
  while (diff < 3 && a[diff] === b[diff]) diff++;
  if (diff === 3) return { close: '', open: '' };
  let close = '';
  let open = '';
  for (let layer = 2; layer >= diff; layer--) {
    if (a[layer] === null) continue;
    close += layer === 0 ? '</span>' : layer === 1 ? '</u>' : '</' + a[layer] + '>';
  }
  for (let layer = diff; layer < 3; layer++) {
    if (b[layer] === null) continue;
    open += layer === 0 ? '<span style="color:' + b[layer] + '">' : layer === 1 ? '<u>' : '<' + b[layer] + '>';
  }
  return { close, open };
}

function coverageHasStyle(cov: HtmlStyleCoverage, style: 'underline' | 'superscript' | 'subscript'): boolean {
  if (style === 'underline') return cov.underline;
  return cov.vertical === (style === 'superscript' ? 'sup' : 'sub');
}

const MARKDOWN_MARK_STYLES: ReadonlySet<InlineStyleId> = new Set(['bold', 'italic', 'strike', 'highlight']);

interface MarkSpanRange {
  span: StyleSpan;
  first: number;
  last: number;
  /** 该 span 的全部可见文字都在当前 segment 中。 */
  complete: boolean;
  /** span 内容里含图片/行内代码等非标签原子：不做外层包裹，避免连带改变原子样式。 */
  blocked: boolean;
}

function markSpansForSegment(analysis: InlineAnalysis, segment: HtmlSegment): MarkSpanRange[] {
  const out: MarkSpanRange[] = [];
  if (!segment.chars.length) return out;
  const textUnits = analysis.units.filter((unit) => unit.kind === 'text');
  for (const span of analysis.spans) {
    if (!MARKDOWN_MARK_STYLES.has(span.style)) continue;
    let first = -1;
    let last = -1;
    for (let i = 0; i < segment.chars.length; i++) {
      const ch = segment.chars[i];
      if (ch.from >= span.contentFrom && ch.to <= span.contentTo) {
        if (first < 0) first = i;
        last = i;
      }
    }
    if (first < 0) continue;
    const total = textUnits.filter((unit) => unit.rawFrom >= span.contentFrom && unit.rawTo <= span.contentTo).length;
    const blocked = analysis.units.some((unit) =>
      unit.kind === 'atom' && unit.atomType !== 'htmlTag'
      && unit.rawFrom >= span.contentFrom && unit.rawTo <= span.contentTo);
    out.push({ span, first, last, complete: total === last - first + 1, blocked });
  }
  return out;
}

function layerKey(coverage: HtmlStyleCoverage, layer: number): string {
  if (layer === 0) return coverage.color ?? '';
  if (layer === 1) return coverage.underline ? 'u' : '';
  return coverage.vertical ?? '';
}

function copyLayerValue(from: HtmlStyleCoverage, to: HtmlStyleCoverage, layer: number): void {
  if (layer === 0) to.color = from.color;
  else if (layer === 1) to.underline = from.underline;
  else to.vertical = from.vertical;
}

function layerRun(chars: SegmentChar[], index: number, layer: number): { start: number; end: number; key: string } {
  const key = layerKey(chars[index].coverage, layer);
  let start = index;
  let end = index;
  while (start > 0 && layerKey(chars[start - 1].coverage, layer) === key) start--;
  while (end + 1 < chars.length && layerKey(chars[end + 1].coverage, layer) === key) end++;
  return { start, end, key };
}

/**
 * 让每种 HTML 样式层与 Markdown 样式 span 的关系只能是「包含」或「严格位于内容内部」，不能交叉/贴边。
 * 交叉或贴边的 run 扩展到整个 span（会连带覆盖该 span 的其余文字）；需要扩展但无法补齐时返回 false。
 */
function normalizeCoverageForSegment(chars: SegmentChar[], spans: MarkSpanRange[]): boolean {
  if (!chars.length) return true;
  for (let guard = 0; guard < 512; guard++) {
    let expanded = false;
    for (const info of spans) {
      const s = info.first;
      const e = info.last;
      for (let layer = 0; layer < 3 && !expanded; layer++) {
        for (let i = s; i <= e;) {
          const run = layerRun(chars, i, layer);
          if (run.key === '') {
            i = Math.min(run.end, e) + 1;
            continue;
          }
          const contains = run.start <= s && run.end >= e;
          const strictlyInside = run.start > s && run.end < e;
          if (!strictlyInside && (!info.complete || info.blocked)) return false;
          if (contains || strictlyInside) {
            i = Math.min(run.end, e) + 1;
            continue;
          }
          const source = chars[i].coverage;
          for (let k = s; k <= e; k++) copyLayerValue(source, chars[k].coverage, layer);
          expanded = true;
          break;
        }
      }
      if (expanded) break;
    }
    if (!expanded) return true;
  }
  return false;
}

function adjustedOpenPosition(
  chars: SegmentChar[],
  spans: MarkSpanRange[],
  boundaryIndex: number,
  prev: HtmlStyleCoverage,
  next: HtmlStyleCoverage,
): number {
  let pos = chars[boundaryIndex].from;
  for (let layer = 0; layer < 3; layer++) {
    const before = layerKey(prev, layer);
    const after = layerKey(next, layer);
    if (before === after || after === '') continue;
    const run = layerRun(chars, boundaryIndex, layer);
    if (run.start !== boundaryIndex) continue;
    for (const info of spans) {
      if (!info.complete || info.blocked) continue;
      if (info.first !== boundaryIndex || run.end < info.last) continue;
      pos = Math.min(pos, info.span.openFrom);
    }
  }
  return pos;
}

function adjustedClosePosition(
  chars: SegmentChar[],
  spans: MarkSpanRange[],
  boundaryIndex: number,
  prev: HtmlStyleCoverage,
  next: HtmlStyleCoverage,
): number {
  let pos = chars[boundaryIndex - 1].to;
  for (let layer = 0; layer < 3; layer++) {
    const before = layerKey(prev, layer);
    const after = layerKey(next, layer);
    if (before === after || before === '') continue;
    const run = layerRun(chars, boundaryIndex - 1, layer);
    if (run.end !== boundaryIndex - 1) continue;
    for (const info of spans) {
      if (!info.complete || info.blocked) continue;
      if (info.last !== boundaryIndex - 1 || run.start > info.first) continue;
      pos = Math.max(pos, info.span.closeTo);
    }
  }
  return pos;
}

/** 校验 HTML 标签增删没有改变 Markdown 可见内容与样式（HTML 标签本身不计入签名）。 */
function visibleSignature(analysis: InlineAnalysis): string {
  return analysis.units
    .filter((unit) => !(unit.kind === 'atom' && unit.atomType === 'htmlTag'))
    .map((unit) => [
      unit.kind,
      unit.kind === 'atom' ? unit.atomType ?? '' : '',
      unit.text,
      [...unit.styles].sort().join('+'),
      unit.highlightColor ?? '',
    ].join('\u0001'))
    .join('\u0002');
}

/** 应用一次 HTML 样式命令到单个字符的覆盖值；返回是否实际改变。 */
function applyHtmlTarget(
  cov: HtmlStyleCoverage,
  style: HtmlInlineStyleId,
  action: 'add' | 'remove',
  color: string | null,
): boolean {
  if (style === 'textColor') {
    if (action === 'remove') {
      if (cov.color === null) return false;
      cov.color = null;
      return true;
    }
    if (color === null || cov.color?.toLowerCase() === color.toLowerCase()) return false;
    cov.color = color;
    return true;
  }
  if (style === 'underline') {
    const target = action === 'add';
    if (cov.underline === target) return false;
    cov.underline = target;
    return true;
  }
  const target: HtmlVerticalAlign = style === 'superscript' ? 'sup' : 'sub';
  if (action === 'add') {
    if (cov.vertical === target) return false;
    cov.vertical = target;
    return true;
  }
  if (cov.vertical !== target) return false;
  cov.vertical = null;
  return true;
}

/**
 * HTML 样式命令只要碰到 Markdown 强调/删除线/高亮 span，就作用到该 span 的整段文字。
 * 这样不会生成「强调标记包住 HTML 标签」的不可渲染结构，添加/移除/换色都保持一致。
 */
function expandTargetForSegment(
  chars: SegmentChar[],
  spans: MarkSpanRange[],
  selected: Set<number>,
  style: HtmlInlineStyleId,
  action: 'add' | 'remove',
  color: string | null,
): boolean {
  for (let guard = 0; guard < 256; guard++) {
    let expanded = false;
    for (const info of spans) {
      const total = info.last - info.first + 1;
      let count = 0;
      for (let i = info.first; i <= info.last; i++) if (selected.has(i)) count++;
      if (count === 0 || count === total) continue;
      if (!info.complete || info.blocked) return false;
      for (let i = info.first; i <= info.last; i++) {
        applyHtmlTarget(chars[i].coverage, style, action, color);
        selected.add(i);
      }
      expanded = true;
    }
    if (!expanded) return true;
  }
  return false;
}

function planHtmlStyle(source: string, selection: InlineSelection, style: HtmlInlineStyleId, color: string | null): HtmlInlineStylePlan | null {
  if (style === 'textColor' && color !== null && !isSafeInlineColor(color)) return null;
  const clamp = (n: number) => Math.max(0, Math.min(source.length, n));
  const safe: InlineSelection = { anchor: clamp(selection.anchor), head: clamp(selection.head) };
  if (safe.anchor === safe.head) return null;
  const analysis = analyzeInlineMarkdown(source);
  const scans = scanHtmlStyleAtoms(source, analysis);
  const segments = buildSegments(analysis, scans);
  const entries = collectSelectedSegments(segments, safe);
  if (!entries.length) return null;
  const allSelectedNonWs = entries.flatMap((entry) => entry.nonWs);
  let action: 'add' | 'remove';
  if (style === 'textColor') action = color === null ? 'remove' : 'add';
  else action = allSelectedNonWs.every((ch) => coverageHasStyle(ch.coverage, style)) ? 'remove' : 'add';
  const changed = new Set<HtmlSegment>();
  const selectedBySegment = new Map<HtmlSegment, Set<number>>();
  for (const entry of entries) {
    let localChanged = false;
    const segment = entry.segment;
    const selected = selectedBySegment.get(segment) ?? new Set<number>();
    for (let i = entry.firstIdx; i <= entry.lastIdx; i++) {
      selected.add(i);
      if (applyHtmlTarget(segment.chars[i].coverage, style, action, color)) localChanged = true;
    }
    selectedBySegment.set(segment, selected);
    if (localChanged) changed.add(segment);
  }
  if (!changed.size) return null;
  const segmentSpans = new Map<HtmlSegment, MarkSpanRange[]>();
  for (const segment of changed) {
    const spans = markSpansForSegment(analysis, segment);
    if (!expandTargetForSegment(segment.chars, spans, selectedBySegment.get(segment)!, style, action, color)) return null;
    segmentSpans.set(segment, spans);
  }
  const builder = new EditBuilder();
  const inserts = new Map<number, string>();
  const addInsert = (pos: number, text: string) => {
    if (text) inserts.set(pos, (inserts.get(pos) ?? '') + text);
  };
  for (const segment of changed) {
    for (const tag of segment.tags) builder.deleteRange(tag.from, tag.to);
    const spans = segmentSpans.get(segment)!;
    if (!normalizeCoverageForSegment(segment.chars, spans)) return null;
    const n = segment.chars.length;
    for (let k = 0; k <= n; k++) {
      const prevCov = k === 0 ? EMPTY_COVERAGE : segment.chars[k - 1].coverage;
      const nextCov = k === n ? EMPTY_COVERAGE : segment.chars[k].coverage;
      const { close, open } = transitionTokens(prevCov, nextCov);
      if (!close && !open) continue;
      const closePos = close ? adjustedClosePosition(segment.chars, spans, k, prevCov, nextCov) : 0;
      const openPos = open ? adjustedOpenPosition(segment.chars, spans, k, prevCov, nextCov) : 0;
      if (close && open && closePos > openPos) return null;
      if (close) addInsert(closePos, close);
      if (open) addInsert(openPos, open);
    }
  }
  for (const [pos, text] of [...inserts.entries()].sort((a, b) => a[0] - b[0])) {
    builder.insertMarker(pos, text, 'open', 'bold');
  }
  const built = builder.build(source);
  if (!built) return null;
  const candidate = source.slice(0, built.from) + built.insert + source.slice(built.to);
  if (visibleSignature(analyzeInlineMarkdown(candidate)) !== visibleSignature(analysis)) return null;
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
