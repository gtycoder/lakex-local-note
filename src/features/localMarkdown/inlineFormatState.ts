/** 当前选区/光标的行内样式状态（只读），供本地 Markdown 工具栏回显。 */
import { analyzeInlineMarkdown, type InlineAnalysis, type InlineSelection, type InlineStyleId } from './inlineStyles';
import { collectHtmlInlineStyles } from './htmlInlineStyles';
import type { HighlightColorId } from './highlightColors';

export interface InlineFormatState {
  bold: boolean;
  italic: boolean;
  strike: boolean;
  inlineCode: boolean;
  highlight: boolean;
  /** 选区/光标内所有高亮共用的颜色；默认高亮或无高亮为 null。 */
  highlightColor: HighlightColorId | null;
  underline: boolean;
  superscript: boolean;
  subscript: boolean;
  /** 选区内全部可见文字都有文字颜色。 */
  hasTextColor: boolean;
  /** 选区/光标内所有文字共用的文字颜色（小写）；颜色不一致或没有颜色为 null。 */
  textColor: string | null;
}

export const EMPTY_INLINE_FORMAT_STATE: InlineFormatState = Object.freeze({
  bold: false,
  italic: false,
  strike: false,
  inlineCode: false,
  highlight: false,
  highlightColor: null,
  underline: false,
  superscript: false,
  subscript: false,
  hasTextColor: false,
  textColor: null,
});

interface CachedAnalysis {
  source: string;
  analysis: InlineAnalysis;
  htmlSpans: ReturnType<typeof collectHtmlInlineStyles>;
}

let cached: CachedAnalysis | null = null;

function analyzeCached(source: string): CachedAnalysis {
  if (cached?.source === source) return cached;
  const analysis = analyzeInlineMarkdown(source);
  const htmlSpans = collectHtmlInlineStyles(source, analysis);
  cached = { source, analysis, htmlSpans };
  return cached;
}

interface HtmlStyleAt {
  underline: boolean;
  vertical: 'sup' | 'sub' | null;
  color: string | null;
}

function htmlStyleAt(spans: CachedAnalysis['htmlSpans'], from: number, to: number): HtmlStyleAt {
  let underline = false;
  let vertical: 'sup' | 'sub' | null = null;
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

function markActiveAt(analysis: InlineAnalysis, style: InlineStyleId, pos: number): boolean {
  return analysis.spans.some((span) => span.style === style && pos >= span.contentFrom && pos <= span.contentTo);
}

/** 计算当前选区（或光标）的行内样式状态。纯函数，可在测试中直接驱动。 */
export function inlineFormatStateAt(source: string, selection: InlineSelection): InlineFormatState {
  const { analysis, htmlSpans } = analyzeCached(source);
  const from = Math.min(selection.anchor, selection.head);
  const to = Math.max(selection.anchor, selection.head);

  if (from === to) {
    const html = htmlStyleAt(htmlSpans, from, from);
    let highlightColor: HighlightColorId | null = null;
    for (const span of analysis.spans) {
      if (span.style === 'highlight' && from >= span.contentFrom && from <= span.contentTo) highlightColor = span.highlightColor ?? null;
    }
    return {
      bold: markActiveAt(analysis, 'bold', from),
      italic: markActiveAt(analysis, 'italic', from),
      strike: markActiveAt(analysis, 'strike', from),
      inlineCode: markActiveAt(analysis, 'inlineCode', from),
      highlight: markActiveAt(analysis, 'highlight', from),
      highlightColor,
      underline: html.underline,
      superscript: html.vertical === 'sup',
      subscript: html.vertical === 'sub',
      hasTextColor: html.color !== null,
      textColor: html.color?.toLowerCase() ?? null,
    };
  }

  const selected = analysis.units.filter((unit) => unit.rawFrom < to && unit.rawTo > from);
  const nonWs = selected.filter((unit) => !(unit.kind === 'text' && (unit.text === ' ' || unit.text === '\t')));
  const textUnits = nonWs.filter((unit) => unit.kind === 'text');
  let highlightColorKey = '';
  let uniformHighlight = true;
  for (const unit of nonWs) {
    if (!unit.styles.has('highlight')) continue;
    const key = unit.highlightColor ?? 'default';
    if (!highlightColorKey) highlightColorKey = key;
    else if (highlightColorKey !== key) uniformHighlight = false;
  }
  const all = (style: InlineStyleId): boolean => nonWs.length > 0 && nonWs.every((unit) => unit.styles.has(style));
  const highlightAll = all('highlight');

  const coverages = textUnits.map((unit) => htmlStyleAt(htmlSpans, unit.rawFrom, unit.rawTo));
  const htmlAll = (test: (cov: HtmlStyleAt) => boolean): boolean => coverages.length > 0 && coverages.every(test);
  const colors = coverages.map((cov) => cov.color?.toLowerCase() ?? null);
  const uniformColor = colors.length > 0 && colors[0] !== null && colors.every((color) => color === colors[0]);

  return {
    bold: all('bold'),
    italic: all('italic'),
    strike: all('strike'),
    inlineCode: all('inlineCode'),
    highlight: highlightAll,
    highlightColor: highlightAll && uniformHighlight && highlightColorKey
      ? (highlightColorKey === 'default' ? null : highlightColorKey) as HighlightColorId
      : null,
    underline: htmlAll((cov) => cov.underline),
    superscript: htmlAll((cov) => cov.vertical === 'sup'),
    subscript: htmlAll((cov) => cov.vertical === 'sub'),
    hasTextColor: htmlAll((cov) => cov.color !== null),
    textColor: uniformColor ? colors[0] : null,
  };
}
