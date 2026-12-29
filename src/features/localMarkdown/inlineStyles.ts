/**
 * 行内 Markdown 样式引擎（261229）—— 本地 Markdown 编辑器格式命令的底层核心。
 *
 * 设计：先把文档解析成「可见内容单元（unit）」与「Markdown 语法/标记」两层：
 *  - 可见单元 = 正文里用户能看到的字符，或一个被整体处理的原子（行内代码/图片/自动链接/转义/内联 HTML 元素）；
 *  - 样式 span = bold/italic/strike/inlineCode 的解析结果，记录内容范围与定界符范围；
 *  - 标记（定界符、链接目标、块前缀等）不参与样式选择，也不会被光标/选区当作内容。
 *
 * 切换语义（与 Obsidian/常见富文本编辑器一致）：
 *  - 选区内所有非空白可见单元已有该样式 → 只从选区移除该样式（必要时拆段）；
 *  - 否则 → 给选区内所有可见单元加上该样式（已有同段样式会被合并，不产生重复定界符）；
 *  - 选区跨到已有其他样式片段之外时，按「扩展覆盖」把该片段整段纳入，保证生成的 Markdown 是嵌套良好、Obsidian 可渲染的；
 *  - 行内代码是原子：加粗/斜体/删除线只会包住整个代码 span，不会把标记插进代码；反过来把选区变成行内代码时，会剥掉选区内的其它行内样式标记。
 *  - 空选区：在目标样式的空标记对内 → 删除；在已有目标样式 span 内 → 去掉整段样式；在已有 span 边界 → 把光标移入（继续输入即延续该样式）；否则插入空标记对并把光标放中间。
 *  - 选区首尾空白会被剔除；bold/italic 会按 CommonMark flanking 规则把会破坏渲染的边界标点移到标记外。
 *
 * 所有修改都先在原文档坐标上算出「删除标记区间 + 插入标记」事件，再生成一次替换与选区映射；
 * 写入前调用方可用 verifyInlineToggle 重新解析校验（见文件尾部）。
 */
import { localMarkdownSyntax } from './parsing';
import { scanHtmlElement, type HtmlElementScan } from './htmlInlineTags';
import { highlightColorAt, highlightEmoji, type HighlightColorId } from './highlightColors';
import type { SyntaxNode } from '@lezer/common';

export type InlineStyleId = 'bold' | 'italic' | 'strike' | 'highlight' | 'inlineCode';

export const INLINE_STYLE_IDS: readonly InlineStyleId[] = ['bold', 'italic', 'strike', 'highlight', 'inlineCode'];

/** 生成 Markdown 时使用的定界符（解析时 _ / __ 也会被识别为同类样式，但重写统一用 * 号）。 */
export const INLINE_STYLE_MARKER: Readonly<Record<InlineStyleId, string>> = {
  bold: '**',
  italic: '*',
  strike: '~~',
  highlight: '==',
  inlineCode: '`',
};

const STYLE_NODE_NAMES: Readonly<Record<InlineStyleId, string>> = {
  bold: 'StrongEmphasis',
  italic: 'Emphasis',
  strike: 'Strikethrough',
  highlight: 'Highlight',
  inlineCode: 'InlineCode',
};

const STYLE_MARK_NAMES: Readonly<Record<InlineStyleId, string>> = {
  bold: 'EmphasisMark',
  italic: 'EmphasisMark',
  strike: 'StrikethroughMark',
  highlight: 'HighlightMark',
  inlineCode: 'CodeMark',
};

const CONTAINER_NODE_NAMES = new Set([
  'Paragraph',
  'ATXHeading1', 'ATXHeading2', 'ATXHeading3', 'ATXHeading4', 'ATXHeading5', 'ATXHeading6',
  'SetextHeading1', 'SetextHeading2',
  'TableCell',
  'Task',
]);

const EXCLUDED_BLOCK_NODE_NAMES = new Set([
  'FencedCode', 'CodeBlock', 'HTMLBlock', 'LinkReference', 'HorizontalRule',
  'MathBlock', 'ObsidianComment', 'ObsidianCommentBlock',
]);

/** 这些节点的文本属于块语法/结构标记，不是可见正文。 */
const BLOCK_MARK_NODE_NAMES = new Set([
  'QuoteMark', 'ListMark', 'HeaderMark', 'TaskMarker', 'TableDelimiter',
  'LinkMark',
]);

/** 这些块前缀标记后面紧跟的一个空格属于语法分隔，不是正文内容（与 livePreview 的 hideWithSpace 同口径）。 */
const SPACE_AFTER_BLOCK_MARK_NODE_NAMES = new Set(['QuoteMark', 'ListMark', 'HeaderMark', 'TaskMarker']);

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

export interface StyleSpan {
  style: InlineStyleId;
  /** 语法节点范围（含定界符） */
  nodeFrom: number;
  nodeTo: number;
  /** 同 nodeFrom/nodeTo 的别名，便于判断包含关系 */
  outerFrom: number;
  outerTo: number;
  /** 样式内容的文档范围（不含本样式定界符） */
  contentFrom: number;
  contentTo: number;
  /** 首定界符范围 */
  openFrom: number;
  openTo: number;
  /** 尾定界符范围 */
  closeFrom: number;
  closeTo: number;
  /** 本样式全部定界符范围（通常两项；高亮含颜色 emoji 时含三项） */
  markers: { from: number; to: number }[];
  /** 仅高亮：颜色 id；缺省 = 默认高亮（无颜色 emoji） */
  highlightColor?: HighlightColorId;
}

export interface LinkInfo {
  outerFrom: number;
  outerTo: number;
  /** 链接文字范围（可放行内样式） */
  textFrom: number;
  textTo: number;
}

export type AtomType = 'code' | 'image' | 'html' | 'htmlTag' | 'autolink' | 'escape' | 'obsidian';

export interface AtomRange {
  type: AtomType;
  from: number;
  to: number;
  /** 行内代码内容范围（仅 code） */
  contentFrom?: number;
  contentTo?: number;
}

export interface InlineUnit {
  id: number;
  kind: 'text' | 'atom';
  atomType?: AtomType;
  rawFrom: number;
  rawTo: number;
  /** 可见文本：普通字符本身；行内代码为其内容原文；图片/HTML/自动链接/转义为其原文（供内容计算/调试） */
  text: string;
  /** 所在行号（1-based，取 rawFrom 所在行） */
  line: number;
  /** 所在行内容器（Paragraph / Heading / TableCell / Task）的起始偏移，作为容器 id */
  container: number;
  /** 该单元当前具有的样式集合 */
  styles: Set<InlineStyleId>;
  /** 仅高亮：该单元当前的高亮颜色 id；缺省 = 默认无颜色 */
  highlightColor?: HighlightColorId;
}

export interface InlineAnalysis {
  source: string;
  spans: StyleSpan[];
  units: InlineUnit[];
  links: LinkInfo[];
  atoms: AtomRange[];
  /** 受支持的 HTML 行内元素（u/sup/sub/span color）：整元素交给 HTML 样式规划；标签本身是原子，内部文字可继续套 Markdown 样式。 */
  htmlElements: { from: number; to: number }[];
  containers: { from: number; to: number }[];
  /** 所有样式定界符范围（含 code 的 CodeMark） */
  styleMarkers: { from: number; to: number; style: InlineStyleId }[];
  /** 行首偏移与行尾（不含换行）偏移 */
  lineStarts: number[];
  lineEnds: number[];
  /** 可直接参与「连续合并」的非单元标记：样式定界符 + 链接语法 */
  gapAllowedRanges: { from: number; to: number }[];
}

/** 取覆盖该范围的、最内层高亮 span 的颜色 id。 */
function highlightColorForRange(spans: StyleSpan[], from: number, to: number): HighlightColorId | undefined {
  let color: HighlightColorId | undefined;
  for (const span of spans) {
    if (span.style !== 'highlight') continue;
    if (from >= span.contentFrom && to <= span.contentTo) color = span.highlightColor;
  }
  return color;
}

function highlightColorFromKey(key: string | undefined): HighlightColorId | undefined {
  return key && key !== 'default' ? (key as HighlightColorId) : undefined;
}

function pushRange(list: { from: number; to: number }[], from: number, to: number): void {
  if (to > from) list.push({ from, to });
}

function directMarkChildren(node: SyntaxNode, markName: string): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let ch = node.firstChild; ch; ch = ch.nextSibling) {
    if (ch.name === markName) out.push(ch);
  }
  return out;
}

function htmlTagInfo(text: string): { kind: 'open' | 'close' | 'self'; name: string } | null {
  const m = /^<\s*(\/?)\s*([A-Za-z][A-Za-z0-9:-]*)([\s\S]*?)>$/.exec(text);
  if (!m) return null;
  const name = m[2].toLowerCase();
  if (m[1] === '/') return { kind: 'close', name };
  if (/\/\s*>$/.test(text) || VOID_HTML_TAGS.has(name)) return { kind: 'self', name };
  return { kind: 'open', name };
}

function lineIndexAt(lineStarts: number[], pos: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

interface HtmlTagNode {
  from: number;
  to: number;
  text: string;
}

function pairHtmlTags(tags: HtmlTagNode[]): { from: number; to: number }[] {
  const atoms: { from: number; to: number }[] = [];
  const stack: { name: string; from: number; to: number }[] = [];
  for (const tag of tags) {
    const info = htmlTagInfo(tag.text);
    if (!info) continue;
    if (info.kind === 'self') {
      atoms.push({ from: tag.from, to: tag.to });
      continue;
    }
    if (info.kind === 'open') {
      stack.push({ name: info.name, from: tag.from, to: tag.to });
      continue;
    }
    // closing: find the nearest matching open tag; everything above it is unmatched markup.
    let match = -1;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].name === info.name) {
        match = i;
        break;
      }
    }
    if (match >= 0) {
      const open = stack[match];
      atoms.push({ from: open.from, to: tag.to });
      stack.length = match;
    } else {
      atoms.push({ from: tag.from, to: tag.to });
    }
  }
  for (const rest of stack) atoms.push({ from: rest.from, to: rest.to });
  return atoms;
}

/**
 * 解析 Markdown 并构建行内模型。纯函数；渲染层以后也可以复用它来取样式 span。
 */
export function analyzeInlineMarkdown(source: string): InlineAnalysis {
  const tree = localMarkdownSyntax.parser.parse(source);
  const spans: StyleSpan[] = [];
  const links: LinkInfo[] = [];
  const nonHtmlAtoms: AtomRange[] = [];
  const containers: { from: number; to: number }[] = [];
  const excludedRanges: { from: number; to: number }[] = [];
  const blockMarks: { from: number; to: number }[] = [];
  const htmlTags: HtmlTagNode[] = [];

  const lineStarts: number[] = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) lineStarts.push(i + 1);
  }
  const lineEnds = lineStarts.map((start, i) => {
    const next = i + 1 < lineStarts.length ? lineStarts[i + 1] - 1 : source.length;
    return next > start && source.charCodeAt(next - 1) === 13 ? next - 1 : next;
  });
  // YAML frontmatter（Properties）：整段不参与行内样式（与 livePreview 的 frontmatterRange 同口径）。
  if (lineStarts.length >= 2 && source.slice(lineStarts[0], lineEnds[0]).trim() === '---') {
    const maxLine = Math.min(lineStarts.length, 200);
    for (let n = 1; n < maxLine; n++) {
      const t = source.slice(lineStarts[n], lineEnds[n]).trim();
      if (t === '---' || t === '...') {
        pushRange(excludedRanges, lineStarts[0], lineEnds[n]);
        break;
      }
    }
  }

  tree.iterate({
    enter: (ref) => {
      const node = ref.node;
      const name = ref.name;
      if (EXCLUDED_BLOCK_NODE_NAMES.has(name)) {
        pushRange(excludedRanges, ref.from, ref.to);
        return false;
      }
      if (CONTAINER_NODE_NAMES.has(name)) {
        pushRange(containers, ref.from, ref.to);
        return;
      }
      if (BLOCK_MARK_NODE_NAMES.has(name)) {
        let markTo = ref.to;
        if (SPACE_AFTER_BLOCK_MARK_NODE_NAMES.has(name) && source[markTo] === ' ') markTo += 1;
        pushRange(blockMarks, ref.from, markTo);
        return;
      }
      if (name === 'HTMLTag') {
        htmlTags.push({ from: ref.from, to: ref.to, text: source.slice(ref.from, ref.to) });
        return false;
      }
      if (name === 'Image' || name === 'Autolink' || name === 'Escape') {
        const type: AtomType = name === 'Image' ? 'image' : name === 'Autolink' ? 'autolink' : 'escape';
        nonHtmlAtoms.push({ type, from: ref.from, to: ref.to });
        return false;
      }
      // 解析器新增的 Obsidian 行内结构：语义上不是普通文字，样式命令不得往里面插 Markdown 标记。
      if (name === 'InternalLink' || name === 'Embed' || name === 'InlineMath' || name === 'FootnoteReference' || name === 'InlineFootnote' || name === 'Tag' || name === 'BlockId') {
        nonHtmlAtoms.push({ type: 'obsidian', from: ref.from, to: ref.to });
        return false;
      }
      if (name === 'Link') {
        const marks = directMarkChildren(node, 'LinkMark');
        if (marks.length >= 2 && marks[0].to <= marks[1].from) {
          links.push({ outerFrom: ref.from, outerTo: ref.to, textFrom: marks[0].to, textTo: marks[1].from });
        } else {
          nonHtmlAtoms.push({ type: 'autolink', from: ref.from, to: ref.to });
        }
        return;
      }
      for (const style of INLINE_STYLE_IDS) {
        if (STYLE_NODE_NAMES[style] !== name) continue;
        const markNodes = directMarkChildren(node, STYLE_MARK_NAMES[style]);
        if (markNodes.length >= 2) {
          const first = markNodes[0];
          const last = markNodes[markNodes.length - 1];
          if (first.to <= last.from) {
            const markers = markNodes.map((m) => ({ from: m.from, to: m.to }));
            let contentFrom = first.to;
            let highlightColor: HighlightColorId | undefined;
            if (style === 'highlight') {
              const color = highlightColorAt(source, contentFrom);
              if (color) {
                // 颜色 emoji 是起始标记的一部分，不算可见内容。
                markers.splice(1, 0, { from: contentFrom, to: contentFrom + color.emoji.length });
                contentFrom += color.emoji.length;
                highlightColor = color.id;
              }
            }
            spans.push({
              style,
              nodeFrom: ref.from,
              nodeTo: ref.to,
              outerFrom: ref.from,
              outerTo: ref.to,
              contentFrom,
              contentTo: last.from,
              openFrom: first.from,
              openTo: first.to,
              closeFrom: last.from,
              closeTo: last.to,
              markers,
              highlightColor,
            });
            if (style === 'inlineCode') {
              nonHtmlAtoms.push({ type: 'code', from: ref.from, to: ref.to, contentFrom: first.to, contentTo: last.from });
              return false;
            }
          }
        }
      }
    },
  });

  // 容器取最内层（例如 Task 内若出现 Paragraph，只用 Paragraph）。
  const containerList = containers
    .filter((c) => c.to > c.from)
    .sort((a, b) => a.from - b.from || b.to - a.to);
  const filteredContainers: { from: number; to: number }[] = [];
  for (const c of containerList) {
    const last = filteredContainers[filteredContainers.length - 1];
    if (last && c.from >= last.from && c.to <= last.to) continue;
    filteredContainers.push(c);
  }

  const inExcluded = (from: number, to: number): boolean => excludedRanges.some((r) => from >= r.from && to <= r.to);
  for (let i = spans.length - 1; i >= 0; i--) if (inExcluded(spans[i].nodeFrom, spans[i].nodeTo)) spans.splice(i, 1);
  for (let i = links.length - 1; i >= 0; i--) if (inExcluded(links[i].outerFrom, links[i].outerTo)) links.splice(i, 1);
  for (let i = nonHtmlAtoms.length - 1; i >= 0; i--) if (inExcluded(nonHtmlAtoms[i].from, nonHtmlAtoms[i].to)) nonHtmlAtoms.splice(i, 1);
  const containerOf = (pos: number): { from: number; to: number } | null => {
    let lo = 0;
    let hi = filteredContainers.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const c = filteredContainers[mid];
      if (pos < c.from) hi = mid - 1;
      else if (pos >= c.to) lo = mid + 1;
      else return c;
    }
    return null;
  };

  // 内联 HTML：逐容器配对开闭标签。受支持的 HTML 元素只把标签当原子（内部文字继续参与 Markdown 样式），
  // 其它 HTML 元素把手写标签整体当原子，保持「不支持就不改写」的边界。
  const htmlAtoms: AtomRange[] = [];
  const htmlTagAtoms: AtomRange[] = [];
  const htmlElements: { from: number; to: number }[] = [];
  const htmlByContainer = new Map<number, HtmlTagNode[]>();
  for (const tag of htmlTags) {
    if (inExcluded(tag.from, tag.to)) continue;
    const c = containerOf(tag.from);
    if (!c) continue;
    const list = htmlByContainer.get(c.from) ?? [];
    list.push(tag);
    htmlByContainer.set(c.from, list);
  }
  for (const list of htmlByContainer.values()) {
    const sorted = pairHtmlTags(list).sort((a, b) => a.from - b.from || b.to - a.to);
    const chosen: { from: number; to: number; scan: HtmlElementScan | null }[] = [];
    for (const pair of sorted) {
      // 嵌套元素由外层统一处理（外层不支持时，内层也不能被当成透明 HTML）。
      if (chosen.some((c) => pair.from >= c.from && pair.to <= c.to)) continue;
      const scan = scanHtmlElement(source, pair.from, pair.to);
      chosen.push({ ...pair, scan });
      if (scan) {
        htmlElements.push({ from: pair.from, to: pair.to });
        for (const token of scan.tokens) {
          htmlTagAtoms.push({ type: 'htmlTag', from: token.from, to: token.to });
        }
      } else {
        htmlAtoms.push({ type: 'html', from: pair.from, to: pair.to });
      }
    }
  }
  htmlElements.sort((a, b) => a.from - b.from || a.to - b.to);

  const atoms = [...nonHtmlAtoms, ...htmlAtoms, ...htmlTagAtoms]
    .filter((a) => !inExcluded(a.from, a.to))
    .sort((a, b) => a.from - b.from || b.to - a.to);

  // 去掉被其它原子完全包含的原子（配对的 HTML 元素包含内部标签）。
  const atomList: AtomRange[] = [];
  for (const atom of atoms) {
    const last = atomList[atomList.length - 1];
    if (last && atom.from >= last.from && atom.to <= last.to) continue;
    atomList.push(atom);
  }

  const styleMarkers: { from: number; to: number; style: InlineStyleId }[] = [];
  const gapAllowedRanges: { from: number; to: number }[] = [];
  for (const span of spans) {
    for (const m of span.markers) {
      styleMarkers.push({ from: m.from, to: m.to, style: span.style });
      gapAllowedRanges.push({ from: m.from, to: m.to });
    }
  }
  const linkMarkup: { from: number; to: number }[] = [];
  for (const link of links) {
    pushRange(linkMarkup, link.outerFrom, link.textFrom);
    pushRange(linkMarkup, link.textTo, link.outerTo);
    pushRange(gapAllowedRanges, link.outerFrom, link.textFrom);
    pushRange(gapAllowedRanges, link.textTo, link.outerTo);
  }
  gapAllowedRanges.sort((a, b) => a.from - b.from || a.to - b.to);

  const markupRanges: { from: number; to: number }[] = [...blockMarks, ...linkMarkup];
  for (const m of styleMarkers) markupRanges.push({ from: m.from, to: m.to });
  markupRanges.sort((a, b) => a.from - b.from || b.to - a.to);
  const mergedMarkup: { from: number; to: number }[] = [];
  for (const m of markupRanges) {
    const last = mergedMarkup[mergedMarkup.length - 1];
    if (last && m.from <= last.to) {
      if (m.to > last.to) last.to = m.to;
    } else {
      mergedMarkup.push({ from: m.from, to: m.to });
    }
  }

  // 每个容器只扫一遍全量 spans（容器 × span 线性）；不要把容器查找放进 filter 回调里（会退化成 O(n³)）。
  const spansForContainer = (container: { from: number; to: number }): StyleSpan[] =>
    spans.filter((s) => s.nodeFrom < container.to && s.nodeTo > container.from);

  const units: InlineUnit[] = [];
  let nextUnitId = 0;

  for (const container of filteredContainers) {
    if (inExcluded(container.from, container.to)) continue;
    const containerAtoms = atomList.filter((a) => a.from >= container.from && a.to <= container.to);
    // 容器内按位置扫 span（活跃栈深度通常 ≤ 4）：避免「每个可见字符 × 全部 span」的 O(n²)。
    const sortedSpans = spansForContainer(container).sort(
      (a, b) => a.contentFrom - b.contentFrom || a.contentTo - b.contentTo,
    );
    let spanPointer = 0;
    const activeSpans: StyleSpan[] = [];
    let atomIndex = 0;
    let markupIndex = 0;

    const advanceMarkup = (pos: number): number => {
      while (markupIndex < mergedMarkup.length && mergedMarkup[markupIndex].to <= pos) markupIndex++;
      const m = mergedMarkup[markupIndex];
      if (m && m.from <= pos && pos < m.to) return m.to;
      return pos;
    };

    let p = container.from;
    while (p < container.to) {
      while (spanPointer < sortedSpans.length && sortedSpans[spanPointer].contentFrom <= p) {
        activeSpans.push(sortedSpans[spanPointer]);
        spanPointer++;
      }
      for (let ai = activeSpans.length - 1; ai >= 0; ai--) {
        if (activeSpans[ai].contentTo <= p) activeSpans.splice(ai, 1);
      }
      while (atomIndex < containerAtoms.length && containerAtoms[atomIndex].to <= p) atomIndex++;
      const atom = containerAtoms[atomIndex];
      if (atom && atom.from <= p && p < atom.to) {
        const start = Math.max(p, atom.from);
        const end = atom.to;
        const styles = new Set<InlineStyleId>();
        if (atom.type === 'code') styles.add('inlineCode');
        for (const span of activeSpans) {
          if (start >= span.contentFrom && end <= span.contentTo) styles.add(span.style);
        }
        units.push({
          id: nextUnitId++,
          kind: 'atom',
          atomType: atom.type,
          rawFrom: start,
          rawTo: end,
          // 行内代码的可见内容按 CommonMark 规范化：换行转空格；首尾都是空格（且不全是空格）时剥掉一层。
          text: atom.type === 'code' ? normalizeCodeSpanContent(source.slice(atom.contentFrom ?? start, atom.contentTo ?? end)) : source.slice(start, end),
          line: lineIndexAt(lineStarts, start) + 1,
          container: container.from,
          styles,
          highlightColor: highlightColorForRange(activeSpans, start, end),
        });
        p = end;
        continue;
      }
      const skipTo = advanceMarkup(p);
      if (skipTo > p) {
        p = skipTo;
        continue;
      }
      const ch = source[p];
      if (ch === '\n' || ch === '\r') {
        p++;
        continue;
      }
      // 单个可见字符。标记范围已在上一步跳过，因此这里一定是正文。
      const styles = new Set<InlineStyleId>();
      for (const span of activeSpans) {
        if (p >= span.contentFrom && p + 1 <= span.contentTo) styles.add(span.style);
      }
      units.push({
        id: nextUnitId++,
        kind: 'text',
        rawFrom: p,
        rawTo: p + 1,
        text: ch,
        line: lineIndexAt(lineStarts, p) + 1,
        container: container.from,
        styles,
        highlightColor: highlightColorForRange(activeSpans, p, p + 1),
      });
      p++;
    }
  }

  units.sort((a, b) => a.rawFrom - b.rawFrom);

  return {
    source,
    spans,
    units,
    links,
    atoms: atomList,
    htmlElements,
    containers: filteredContainers,
    styleMarkers,
    lineStarts,
    lineEnds,
    gapAllowedRanges,
  };
}


// ============ 切换规划器 ============

export interface InlineSelection {
  anchor: number;
  head: number;
}

export interface InlineTogglePlan {
  /** 用一次替换写入：from..to → insert（保留该区间外内容不变） */
  from: number;
  to: number;
  insert: string;
  /** 写入后的选区（已按「可见内容」映射） */
  anchor: number;
  head: number;
  /** 便于调用方/测试观察命中路径 */
  action: 'add' | 'remove' | 'insert-empty' | 'remove-empty' | 'move-caret' | 'noop';
  style: InlineStyleId;
}

interface RawRange {
  from: number;
  to: number;
}

interface Run {
  units: InlineUnit[];
  from: number;
  to: number;
  container: number;
}

interface MarkerInsert {
  pos: number;
  text: string;
  kind: 'open' | 'close';
  style: InlineStyleId;
}

interface DeleteRange {
  from: number;
  to: number;
}

const STYLE_ORDER: readonly InlineStyleId[] = ['bold', 'italic', 'strike', 'highlight', 'inlineCode'];
const OPEN_TAG = 'open';
const CLOSE_TAG = 'close';

function rangeIntersects(aFrom: number, aTo: number, bFrom: number, bTo: number): boolean {
  return aFrom < bTo && bFrom < aTo;
}

function hullRange(range: RawRange, from: number, to: number): boolean {
  const nextFrom = Math.min(range.from, from);
  const nextTo = Math.max(range.to, to);
  if (nextFrom === range.from && nextTo === range.to) return false;
  range.from = nextFrom;
  range.to = nextTo;
  return true;
}

function isWhitespaceUnit(unit: InlineUnit): boolean {
  return unit.kind === 'text' && (unit.text === ' ' || unit.text === '\t');
}

function trimSpacesInSource(source: string, from: number, to: number): RawRange | null {
  let a = from;
  let b = to;
  while (a < b && (source[a] === ' ' || source[a] === '\t')) a++;
  while (b > a && (source[b - 1] === ' ' || source[b - 1] === '\t')) b--;
  return b > a ? { from: a, to: b } : null;
}

function trimmedLineSelections(analysis: InlineAnalysis, from: number, to: number): RawRange[] {
  const out: RawRange[] = [];
  const startLine = lineIndexAt(analysis.lineStarts, Math.max(0, from));
  const endLine = lineIndexAt(analysis.lineStarts, Math.max(0, to > from ? to - 1 : from));
  for (let line = startLine; line <= endLine && line < analysis.lineStarts.length; line++) {
    const lineFrom = analysis.lineStarts[line];
    const lineTo = analysis.lineEnds[line];
    const a = Math.max(from, lineFrom);
    const b = Math.min(to, lineTo);
    if (b <= a) continue;
    const trimmed = trimSpacesInSource(analysis.source, a, b);
    if (trimmed) out.push(trimmed);
  }
  return out;
}

function linesCoveredBy(analysis: InlineAnalysis, from: number, to: number): number[] {
  const end = to > from ? to - 1 : from;
  const first = lineIndexAt(analysis.lineStarts, Math.max(0, from)) + 1;
  const last = lineIndexAt(analysis.lineStarts, Math.max(0, end)) + 1;
  const out: number[] = [];
  for (let l = first; l <= last; l++) out.push(l);
  return out;
}

function rangeCoveredByAllowed(ranges: { from: number; to: number }[], pos: number): number {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = ranges[mid];
    if (pos < r.from) hi = mid - 1;
    else if (pos >= r.to) lo = mid + 1;
    else return r.to;
  }
  return pos;
}

/** 两个相邻可见单元之间是否只隔着空白 / 样式定界符 / 链接语法（可合并进同一个样式 span）。 */
function mergeableGap(analysis: InlineAnalysis, from: number, to: number): boolean {
  if (to <= from) return true;
  let p = from;
  while (p < to) {
    const ch = analysis.source[p];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      p++;
      continue;
    }
    const next = rangeCoveredByAllowed(analysis.gapAllowedRanges, p);
    if (next > p) {
      p = next;
      continue;
    }
    return false;
  }
  return true;
}

function unitsIntersectingRange(analysis: InlineAnalysis, range: RawRange): InlineUnit[] {
  return analysis.units.filter((u) => rangeIntersects(u.rawFrom, u.rawTo, range.from, range.to));
}

function nonWhitespaceUnits(units: InlineUnit[]): InlineUnit[] {
  return units.filter((u) => !isWhitespaceUnit(u));
}

function spanUnits(analysis: InlineAnalysis, span: StyleSpan): InlineUnit[] {
  return analysis.units.filter((u) => u.rawFrom >= span.contentFrom && u.rawTo <= span.contentTo);
}

function isProtectedSelectionForMark(analysis: InlineAnalysis, range: RawRange): boolean {
  const from = range.from;
  const to = range.to;
  // 完全落在行内代码内容 / 图片 / 自动链接 / 链接目标等内部：不改写（避免破坏这些结构）。
  // 恰好选中整个结构（含定界符）是允许的，此时标记包在结构外侧。
  for (const span of analysis.spans) {
    if (span.style !== 'inlineCode') continue;
    if (from >= span.contentFrom && to <= span.contentTo) return true;
    if (from >= span.outerFrom && to <= span.outerTo) {
      const whole = from === span.outerFrom && to === span.outerTo;
      if (!whole) return true;
    }
  }
  for (const atom of analysis.atoms) {
    if (from >= atom.from && to <= atom.to) {
      if (atom.type === 'image' || atom.type === 'autolink') {
        const whole = from === atom.from && to === atom.to;
        if (!whole) return true;
      }
    }
  }
  for (const link of analysis.links) {
    if (from >= link.outerFrom && to <= link.outerTo) {
      if (from >= link.textFrom && to <= link.textTo) continue;
      const whole = from === link.outerFrom && to === link.outerTo;
      if (!whole) return true;
    }
  }
  return false;
}

function expandSelectionForMark(analysis: InlineAnalysis, ranges: RawRange[], targetStyle: InlineStyleId): RawRange[] {
  const out: RawRange[] = [];
  for (const original of ranges) {
    const range: RawRange = { from: original.from, to: original.to };
    for (let guard = 0; guard < 24; guard++) {
      let changed = false;
      for (const atom of analysis.atoms) {
        if (!rangeIntersects(range.from, range.to, atom.from, atom.to)) continue;
        if (range.from <= atom.from && range.to >= atom.to) continue;
        changed = hullRange(range, atom.from, atom.to) || changed;
      }
      for (const link of analysis.links) {
        if (!rangeIntersects(range.from, range.to, link.outerFrom, link.outerTo)) continue;
        const insideText = range.from >= link.textFrom && range.to <= link.textTo;
        const containsOuter = range.from <= link.outerFrom && range.to >= link.outerTo;
        if (!insideText && !containsOuter) changed = hullRange(range, link.outerFrom, link.outerTo) || changed;
      }
      for (const span of analysis.spans) {
        if (!rangeIntersects(range.from, range.to, span.outerFrom, span.outerTo)) continue;
        if (span.style === targetStyle) {
          // 目标样式本身不扩展选区（否则会连带选中未选中的同段文字）；只把落在定界符内部的边界吸附到定界符外。
          for (const m of span.markers) {
            if (range.from > m.from && range.from < m.to) {
              range.from = m.from;
              changed = true;
            }
            if (range.to > m.from && range.to < m.to) {
              range.to = m.to;
              changed = true;
            }
          }
          continue;
        }
        const insideContent = range.from >= span.contentFrom && range.to <= span.contentTo;
        const containsOuter = range.from <= span.outerFrom && range.to >= span.outerTo;
        if (!insideContent && !containsOuter) changed = hullRange(range, span.outerFrom, span.outerTo) || changed;
      }
      if (!changed) break;
    }
    if (range.to > range.from) out.push(range);
  }
  return out;
}

type UnitColorKey = (unit: InlineUnit) => string;

function buildRawRuns(analysis: InlineAnalysis, target: Set<number>, lines: Set<number>, colorKey?: UnitColorKey): Run[] {
  const runs: Run[] = [];
  let current: Run | null = null;
  for (const unit of analysis.units) {
    const covered = target.has(unit.id) && lines.has(unit.line);
    if (!covered) {
      current = null;
      continue;
    }
    const last = current ? current.units[current.units.length - 1] : null;
    if (current && last && current.container === unit.container && mergeableGap(analysis, last.rawTo, unit.rawFrom) && (!colorKey || colorKey(last) === colorKey(unit))) {
      current.units.push(unit);
      current.to = unit.rawTo;
      continue;
    }
    current = { units: [unit], from: unit.rawFrom, to: unit.rawTo, container: unit.container };
    runs.push(current);
  }
  return runs;
}

function mergeRuns(runs: Run[], colorKey?: UnitColorKey): Run[] {
  const sorted = [...runs].sort((a, b) => a.from - b.from || a.to - b.to);
  const out: Run[] = [];
  for (const run of sorted) {
    const last = out[out.length - 1];
    if (last && run.from <= last.to && (!colorKey || colorKey(last.units[0]) === colorKey(run.units[0]))) {
      const seen = new Set(last.units.map((u) => u.id));
      for (const u of run.units) if (!seen.has(u.id)) last.units.push(u);
      last.units.sort((a, b) => a.rawFrom - b.rawFrom);
      last.to = Math.max(last.to, run.to);
    } else {
      out.push({ ...run, units: [...run.units] });
    }
  }
  return out;
}

function trimRunWhitespace(run: Run): Run | null {
  let start = 0;
  let end = run.units.length;
  while (start < end && isWhitespaceUnit(run.units[start])) start++;
  while (end > start && isWhitespaceUnit(run.units[end - 1])) end--;
  if (end <= start) return null;
  if (start === 0 && end === run.units.length) return run;
  const units = run.units.slice(start, end);
  // 未裁剪的一侧保留闭包扩展出来的原始边界（可能包含其它样式的定界符）。
  return {
    ...run,
    units,
    from: start === 0 ? run.from : units[0].rawFrom,
    to: end === run.units.length ? run.to : units[units.length - 1].rawTo,
  };
}

const PUNCT_RE = /[\p{P}\p{S}]/u;

function isAlnumishChar(ch: string | undefined): boolean {
  return !!ch && !/\s/.test(ch) && !PUNCT_RE.test(ch);
}

/**
 * CommonMark flanking：foo**(bar)**baz 这种「内侧是标点、外侧紧贴字母」的边界无法渲染粗体/斜体。
 * 把这类边界标点移到标记外（foo(**bar**)baz）。
 */
function trimFlankingPunctuation(run: Run, source: string): Run | null {
  let start = 0;
  let end = run.units.length;
  while (start < end) {
    const first = run.units[start];
    if (first.kind !== 'text' || !PUNCT_RE.test(first.text)) break;
    const prev = source[first.rawFrom - 1];
    if (!isAlnumishChar(prev)) break;
    start++;
  }
  while (end > start) {
    const last = run.units[end - 1];
    if (last.kind !== 'text' || !PUNCT_RE.test(last.text)) break;
    const next = source[last.rawTo];
    if (!isAlnumishChar(next)) break;
    end--;
  }
  if (end <= start) return null;
  if (start === 0 && end === run.units.length) return run;
  const units = run.units.slice(start, end);
  return {
    ...run,
    units,
    from: start === 0 ? run.from : units[0].rawFrom,
    to: end === run.units.length ? run.to : units[units.length - 1].rawTo,
  };
}

/** 对 run 做闭包扩展：不能只包住另一个样式 span 的一部分；跨链接边界时把整个链接/结构纳入。 */
function closureExpandRun(
  analysis: InlineAnalysis,
  targetStyle: InlineStyleId,
  run: Run,
  target: Set<number>,
  lines: Set<number>,
): boolean {
  let changed = false;
  let from = run.from;
  let to = run.to;
  for (let guard = 0; guard < 24; guard++) {
    let localChanged = false;
    for (const span of analysis.spans) {
      if (span.style === targetStyle) continue;
      if (!rangeIntersects(from, to, span.outerFrom, span.outerTo)) continue;
      const insideContent = from >= span.contentFrom && to <= span.contentTo;
      const containsOuter = from <= span.outerFrom && to >= span.outerTo;
      if (insideContent || containsOuter) continue;
      from = Math.min(from, span.outerFrom);
      to = Math.max(to, span.outerTo);
      localChanged = true;
    }
    for (const link of analysis.links) {
      if (!rangeIntersects(from, to, link.outerFrom, link.outerTo)) continue;
      const insideText = from >= link.textFrom && to <= link.textTo;
      const containsOuter = from <= link.outerFrom && to >= link.outerTo;
      if (insideText || containsOuter) continue;
      from = Math.min(from, link.outerFrom);
      to = Math.max(to, link.outerTo);
      localChanged = true;
    }
    for (const atom of analysis.atoms) {
      if (!rangeIntersects(from, to, atom.from, atom.to)) continue;
      if (from <= atom.from && to >= atom.to) continue;
      from = Math.min(from, atom.from);
      to = Math.max(to, atom.to);
      localChanged = true;
    }
    if (!localChanged) break;
    changed = true;
  }
  if (changed) {
    run.from = from;
    run.to = to;
  }
  // 只有「新增了目标覆盖单元 / 行」才需要重算 run；仅把 run 的原始区间扩到其它样式 span 外侧时，保留扩展结果。
  let addedCoverage = false;
  if (changed) {
    for (const unit of analysis.units) {
      if (!target.has(unit.id) && unit.rawFrom >= from && unit.rawTo <= to) {
        target.add(unit.id);
        addedCoverage = true;
      }
      if (unit.rawFrom >= from && unit.rawTo <= to && !lines.has(unit.line)) {
        lines.add(unit.line);
        addedCoverage = true;
      }
    }
  }
  return addedCoverage;
}

interface StyleRewriteResult {
  runs: Run[];
  deleteSpans: StyleSpan[];
  rewriteLines: Set<number>;
}

/**
 * 对某一个 Markdown 样式（bold/italic/strike）重写其定界符：
 *  - 目标覆盖 = targetCovered（单元 id 集合）；
 *  - 重写所有与 initialLines 相关（含跨行 span 的全部行）的该样式 span；
 *  - 其它样式的定界符一律不动；若新 span 会切到其它样式内部，则闭包扩展到整个其它样式 span。
 */
function computeStyleRewrite(
  analysis: InlineAnalysis,
  style: InlineStyleId,
  targetCovered: Set<number>,
  initialLines: Set<number>,
  colorKey?: UnitColorKey,
): StyleRewriteResult {
  const target = new Set(targetCovered);
  const lines = new Set(initialLines);
  const allSpans = analysis.spans.filter((s) => s.style === style);
  const closeLines = () => {
    let changed = true;
    while (changed) {
      changed = false;
      for (const span of allSpans) {
        const spanLines = linesCoveredBy(analysis, span.nodeFrom, span.nodeTo);
        if (!spanLines.some((l) => lines.has(l))) continue;
        for (const l of spanLines) {
          if (!lines.has(l)) {
            lines.add(l);
            changed = true;
          }
        }
      }
    }
  };

  let runs: Run[] = [];
  for (let iter = 0; iter < 16; iter++) {
    closeLines();
    runs = buildRawRuns(analysis, target, lines, colorKey).map(trimRunWhitespace).filter((r): r is Run => r !== null);
    let addedCoverage = false;
    for (const run of runs) {
      if (closureExpandRun(analysis, style, run, target, lines)) addedCoverage = true;
    }
    if (!addedCoverage) break;
  }
  // 闭包扩展可能让相邻 run 相接/重叠（例如两个 run 都扩到同一个其它样式 span）；合并避免重复/相接的标记。
  runs = mergeRuns(runs, colorKey)
    .map(trimRunWhitespace)
    .filter((r): r is Run => r !== null);
  if (style === 'bold' || style === 'italic' || style === 'strike') {
    runs = runs
      .map((r) => trimFlankingPunctuation(r, analysis.source))
      .filter((r): r is Run => r !== null);
  }
  const deleteSpans = allSpans.filter((span) => {
    const spanLines = linesCoveredBy(analysis, span.nodeFrom, span.nodeTo);
    return spanLines.some((l) => lines.has(l));
  });
  return { runs, deleteSpans, rewriteLines: lines };
}

/** 以事件（删除区间 + 插入标记）构造单次替换，并提供旧→新位置映射。 */
export class EditBuilder {
  private readonly deletes: DeleteRange[] = [];
  private readonly inserts: MarkerInsert[] = [];

  deleteRange(from: number, to: number): void {
    if (to > from) this.deletes.push({ from, to });
  }

  insertMarker(pos: number, text: string, kind: 'open' | 'close', style: InlineStyleId): void {
    if (text) this.inserts.push({ pos, text, kind, style });
  }

  private normalizedDeletes(): DeleteRange[] {
    const sorted = [...this.deletes].sort((a, b) => a.from - b.from || a.to - b.to);
    const merged: DeleteRange[] = [];
    for (const d of sorted) {
      const last = merged[merged.length - 1];
      if (last && d.from < last.to) {
        if (d.to > last.to) last.to = d.to;
      } else if (last && d.from === last.from && d.to === last.to) {
        continue;
      } else {
        merged.push({ ...d });
      }
    }
    return merged;
  }

  private sortedInserts(): MarkerInsert[] {
    const rankOf = (style: InlineStyleId) => STYLE_ORDER.indexOf(style);
    const seen = new Set<string>();
    return this.inserts
      .filter((ins) => {
        const key = [ins.pos, ins.text, ins.kind, ins.style].join('|');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => {
        if (a.pos !== b.pos) return a.pos - b.pos;
        if (a.kind !== b.kind) return a.kind === CLOSE_TAG ? -1 : 1;
        const ra = rankOf(a.style);
        const rb = rankOf(b.style);
        if (a.kind === OPEN_TAG) return ra - rb;
        return rb - ra;
      });
  }

  build(source: string): { from: number; to: number; insert: string; mapPos: (pos: number, assoc: number) => number } | null {
    const deletes = this.normalizedDeletes();
    const inserts = this.sortedInserts();
    if (deletes.length === 0 && inserts.length === 0) return null;
    let regionFrom = source.length;
    let regionTo = 0;
    for (const d of deletes) {
      regionFrom = Math.min(regionFrom, d.from);
      regionTo = Math.max(regionTo, d.to);
    }
    for (const ins of inserts) {
      regionFrom = Math.min(regionFrom, ins.pos);
      regionTo = Math.max(regionTo, ins.pos);
    }
    if (regionFrom > regionTo) return null;

    const positions = new Set<number>([regionFrom, regionTo]);
    for (const d of deletes) {
      positions.add(d.from);
      positions.add(d.to);
    }
    for (const ins of inserts) positions.add(ins.pos);
    const sortedPositions = [...positions].sort((a, b) => a - b);

    const insertsAt = new Map<number, MarkerInsert[]>();
    for (const ins of inserts) {
      const list = insertsAt.get(ins.pos) ?? [];
      list.push(ins);
      insertsAt.set(ins.pos, list);
    }
    const isDeleted = (from: number, to: number): boolean => deletes.some((d) => d.from <= from && d.to >= to);

    let out = '';
    for (let i = 0; i < sortedPositions.length; i++) {
      const p = sortedPositions[i];
      if (insertsAt.has(p)) {
        for (const ins of insertsAt.get(p)!) out += ins.text;
      }
      if (i + 1 >= sortedPositions.length) break;
      const next = sortedPositions[i + 1];
      if (next <= p) continue;
      if (!isDeleted(p, next)) out += source.slice(p, next);
    }

    const deletedBefore = (p: number): number => {
      let total = 0;
      for (const d of deletes) {
        if (p <= d.from) break;
        total += Math.min(p, d.to) - d.from;
      }
      return total;
    };
    const mapPos = (p: number, assoc: number): number => {
      let insertedBefore = 0;
      let insertedAt = 0;
      for (const ins of inserts) {
        if (ins.pos < p) insertedBefore += ins.text.length;
        else if (ins.pos === p) insertedAt += ins.text.length;
      }
      return p - deletedBefore(p) + insertedBefore + (assoc > 0 ? insertedAt : 0);
    };
    return { from: regionFrom, to: regionTo, insert: out, mapPos };
  }
}

function applyStyleRewriteToBuilder(
  builder: EditBuilder,
  style: InlineStyleId,
  rewrite: StyleRewriteResult,
  colorKey?: UnitColorKey,
): void {
  for (const span of rewrite.deleteSpans) {
    for (const m of span.markers) builder.deleteRange(m.from, m.to);
  }
  const marker = INLINE_STYLE_MARKER[style];
  for (const run of rewrite.runs) {
    const openMarker = style === 'highlight'
      ? marker + highlightEmoji(colorKey ? highlightColorFromKey(colorKey(run.units[0])) : run.units[0].highlightColor)
      : marker;
    builder.insertMarker(run.from, openMarker, 'open', style);
    builder.insertMarker(run.to, marker, 'close', style);
  }
}

function finishPlan(
  builder: EditBuilder,
  source: string,
  style: InlineStyleId,
  action: InlineTogglePlan['action'],
  selection: InlineSelection,
  mapFrom: number,
  mapTo: number,
): InlineTogglePlan | null {
  const built = builder.build(source);
  if (!built) return null;
  const lo = Math.min(mapFrom, mapTo);
  const hi = Math.max(mapFrom, mapTo);
  const newLo = built.mapPos(lo, 1);
  const newHi = built.mapPos(hi, -1);
  const reversed = selection.anchor > selection.head;
  return {
    from: built.from,
    to: built.to,
    insert: built.insert,
    anchor: reversed ? newHi : newLo,
    head: reversed ? newLo : newHi,
    action,
    style,
  };
}

function emptyPairAround(analysis: InlineAnalysis, pos: number, style: InlineStyleId): RawRange | null {
  const marker = INLINE_STYLE_MARKER[style];
  const runChar = marker[0];
  if (pos - marker.length < 0 || pos + marker.length > analysis.source.length) return null;
  if (analysis.source.slice(pos - marker.length, pos) !== marker) return null;
  if (analysis.source.slice(pos, pos + marker.length) !== marker) return null;
  // 要求左右两侧都是「恰好这一对」：外侧不能再接同字符，避免把 bold 的 **** 误判成 italic 的 **。
  if (pos - marker.length - 1 >= 0 && analysis.source[pos - marker.length - 1] === runChar) return null;
  if (pos + marker.length < analysis.source.length && analysis.source[pos + marker.length] === runChar) return null;
  const pair = { from: pos - marker.length, to: pos + marker.length };
  // 这对字符若正好属于某个已解析样式的定界符（如 bold 的 ** 被 italic 视角当成空对），不能当作空标记对删除。
  for (const m of analysis.styleMarkers) {
    if (rangeIntersects(m.from, m.to, pair.from, pair.to)) return null;
  }
  return pair;
}

function isStrictlyInside(outerFrom: number, outerTo: number, pos: number): boolean {
  return pos > outerFrom && pos < outerTo;
}

/** 空选区时判断光标是否被保护结构（代码/图片/URL/HTML/自动链接）包住：这些位置不插入行内标记。 */
function caretInProtectedInternals(analysis: InlineAnalysis, pos: number, allowCode: boolean): boolean {
  for (const atom of analysis.atoms) {
    if (!isStrictlyInside(atom.from, atom.to, pos)) continue;
    if (atom.type === 'code' && allowCode) continue;
    return true;
  }
  for (const link of analysis.links) {
    if (isStrictlyInside(link.outerFrom, link.outerTo, pos) && !(pos >= link.textFrom && pos <= link.textTo)) return true;
  }
  return false;
}

function finishCursorPlan(
  builder: EditBuilder,
  source: string,
  style: InlineStyleId,
  action: InlineTogglePlan['action'],
  pos: number,
): InlineTogglePlan | null {
  const built = builder.build(source);
  if (!built) return null;
  const cursor = built.mapPos(pos, -1);
  return { from: built.from, to: built.to, insert: built.insert, anchor: cursor, head: cursor, action, style };
}


// ============ 空选区插入：生成 → 按「输入一个字符」预演解析 → 验证后再落盘 ============

interface MarkerPair {
  open: string;
  close: string;
}

function markerPairsFor(style: InlineStyleId): MarkerPair[] {
  if (style === 'bold') return [{ open: '**', close: '**' }, { open: '__', close: '__' }];
  if (style === 'italic') return [{ open: '*', close: '*' }, { open: '_', close: '_' }];
  if (style === 'strike') return [{ open: '~~', close: '~~' }];
  if (style === 'highlight') return [{ open: '==', close: '==' }];
  return [{ open: '`', close: '`' }];
}

function insertionPositionAllowed(analysis: InlineAnalysis, pos: number): boolean {
  if (pos < 0 || pos > analysis.source.length) return false;
  for (const atom of analysis.atoms) {
    if (pos > atom.from && pos < atom.to) return false;
  }
  for (const link of analysis.links) {
    if (pos > link.outerFrom && pos < link.outerTo && !(pos >= link.textFrom && pos <= link.textTo)) return false;
  }
  return true;
}

/** 光标处可能有歧义时，给出视觉位置相同的候选插入点（例如在其它样式标记内部/紧邻内容边界）。 */
function candidateInsertPositions(analysis: InlineAnalysis, pos: number, target: InlineStyleId): number[] {
  const out: number[] = [];
  const add = (p: number) => {
    if (p >= 0 && p <= analysis.source.length && !out.includes(p)) out.push(p);
  };
  add(pos);
  for (const span of analysis.spans) {
    if (span.style === target) continue;
    if (pos < span.outerFrom || pos > span.outerTo) continue;
    if (pos > span.contentFrom && pos < span.contentTo) continue;
    const inOpening = pos >= span.openFrom && pos <= span.contentFrom;
    const inClosing = pos >= span.contentTo && pos <= span.outerTo;
    if (inOpening) {
      add(span.outerFrom);
      add(span.contentFrom);
    } else if (inClosing) {
      add(span.outerTo);
      add(span.contentTo);
    }
  }
  return out;
}

function styleSetKey(styles: Set<InlineStyleId>): string {
  return [...styles].sort().join('+');
}

function contextStylesAt(analysis: InlineAnalysis, pos: number): Set<InlineStyleId> {
  const styles = new Set<InlineStyleId>();
  for (const span of analysis.spans) {
    if (span.style === 'inlineCode') continue;
    if (pos >= span.contentFrom && pos <= span.contentTo) styles.add(span.style);
  }
  return styles;
}

/**
 * 预演：在 pos 插入 open+close 并把光标居中，随后输入一个 x；重新解析并校验：
 *  - 原有所有可见单元（文字/原子及其样式）逐项不变；
 *  - 新输入的 x 成为目标样式（或行内代码原子），并继承插入位置处应有的上下文样式。
 * 这样能避免在标记边界/词内/其它样式内插入时生成无法渲染或破坏既有样式的 Markdown。
 */
function validateEmptyInsertion(
  analysis: InlineAnalysis,
  pos: number,
  style: InlineStyleId,
  pair: MarkerPair,
): boolean {
  if (!insertionPositionAllowed(analysis, pos)) return false;
  const units = analysis.units;
  let index = units.length;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.rawFrom < pos && pos < u.rawTo) return false;
    if (u.rawFrom >= pos) {
      index = i;
      break;
    }
  }
  const typed = analysis.source.slice(0, pos) + pair.open + 'x' + pair.close + analysis.source.slice(pos);
  const after = analyzeInlineMarkdown(typed);
  if (after.units.length !== units.length + 1) return false;
  const expectedStyles = contextStylesAt(analysis, pos);
  expectedStyles.add(style);
  for (let i = 0; i < index; i++) {
    const a = units[i];
    const b = after.units[i];
    if (b.text !== a.text || b.kind !== a.kind || b.atomType !== a.atomType || styleSetKey(b.styles) !== styleSetKey(a.styles)) {
      return false;
    }
  }
  const xUnit = after.units[index];
  if (style === 'inlineCode') {
    if (xUnit.kind !== 'atom' || xUnit.atomType !== 'code' || xUnit.text !== 'x') return false;
  } else {
    if (xUnit.kind !== 'text' || xUnit.text !== 'x') return false;
  }
  if (styleSetKey(xUnit.styles) !== styleSetKey(expectedStyles)) return false;
  for (let i = index; i < units.length; i++) {
    const a = units[i];
    const b = after.units[i + 1];
    if (b.text !== a.text || b.kind !== a.kind || b.atomType !== a.atomType || styleSetKey(b.styles) !== styleSetKey(a.styles)) {
      return false;
    }
  }
  return true;
}

function planEmptyInsertion(analysis: InlineAnalysis, pos: number, style: InlineStyleId): { pos: number; pair: MarkerPair } | null {
  const positions = candidateInsertPositions(analysis, pos, style);
  const pairs = markerPairsFor(style);
  for (const candidatePos of positions) {
    if (caretInProtectedInternals(analysis, candidatePos, style === 'inlineCode')) continue;
    for (const pair of pairs) {
      if (validateEmptyInsertion(analysis, candidatePos, style, pair)) {
        return { pos: candidatePos, pair };
      }
    }
  }
  return null;
}


// ============ 写回前校验：预演解析（类似 Milkdown attention-handler 的 parse-back） ============

function reconstructSource(source: string, plan: Pick<InlineTogglePlan, 'from' | 'to' | 'insert'>): string {
  return source.slice(0, plan.from) + plan.insert + source.slice(plan.to);
}

function styleSetKeyOf(styles: Set<InlineStyleId>): string {
  return [...styles].sort().join('+');
}

/** 删除空标记对之后：预期只剩原本被当作普通字符的那一对标记字符消失，其余可见单元与样式不变。 */
function verifyEmptyPairRemoval(analysis: InlineAnalysis, plan: InlineTogglePlan, pair: RawRange): boolean {
  const candidate = analyzeInlineMarkdown(reconstructSource(analysis.source, plan));
  const remaining = analysis.units.filter((u) => !(u.rawFrom >= pair.from && u.rawTo <= pair.to));
  if (candidate.units.length !== remaining.length) return false;
  for (let i = 0; i < remaining.length; i++) {
    const a = remaining[i];
    const b = candidate.units[i];
    if (a.text !== b.text || a.kind !== b.kind || a.atomType !== b.atomType) return false;
    if (styleSetKeyOf(a.styles) !== styleSetKeyOf(b.styles)) return false;
  }
  return true;
}

/**
 * 校验 bold/italic/strike 的切换结果：
 *  - 可见单元序列（文字/原子及其它样式）完全不变；
 *  - 重写行上的目标样式覆盖 == 最终 runs 覆盖；未重写行保持原样。
 */
function verifyMarkPlan(analysis: InlineAnalysis, style: InlineStyleId, plan: InlineTogglePlan, rewrite: StyleRewriteResult, colorKey?: UnitColorKey): boolean {
  const candidate = analyzeInlineMarkdown(reconstructSource(analysis.source, plan));
  if (candidate.units.length !== analysis.units.length) return false;
  const runUnits = new Set<number>();
  for (const run of rewrite.runs) for (const u of run.units) runUnits.add(u.id);
  for (let i = 0; i < analysis.units.length; i++) {
    const a = analysis.units[i];
    const b = candidate.units[i];
    if (a.text !== b.text || a.kind !== b.kind || a.atomType !== b.atomType) return false;
    const expectedTarget = rewrite.rewriteLines.has(a.line) ? runUnits.has(a.id) : a.styles.has(style);
    if (b.styles.has(style) !== expectedTarget) return false;
    if (style === 'highlight') {
      const expectedColor = expectedTarget
        ? (rewrite.rewriteLines.has(a.line)
            ? highlightColorFromKey(colorKey ? colorKey(a) : (a.highlightColor ?? 'default'))
            : a.highlightColor)
        : undefined;
      if (b.highlightColor !== expectedColor) return false;
    }
    const otherA = [...a.styles].filter((s) => s !== style).sort().join('+');
    const otherB = [...b.styles].filter((s) => s !== style).sort().join('+');
    if (otherA !== otherB) return false;
  }
  return true;
}

function normalizeCodeSpanContent(content: string): string {
  let s = content.replace(/\r\n?/g, '\n').replace(/\n/g, ' ');
  if (s.length >= 2 && s.startsWith(' ') && s.endsWith(' ') && s.trim() !== '') s = s.slice(1, -1);
  return s;
}

/** 删除一个行内代码 span 时需要去掉的范围：定界符 + CommonMark 的不可见填充空格（首尾同为空格且不全是空格时各一层）。 */
function codeSpanRemovalDeletes(analysis: InlineAnalysis, span: StyleSpan): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const m of span.markers) out.push({ from: m.from, to: m.to });
  const content = analysis.source.slice(span.contentFrom, span.contentTo);
  if (content.length >= 2 && content.startsWith(' ') && content.endsWith(' ') && content.trim() !== '') {
    out.push({ from: span.contentFrom, to: span.contentFrom + 1 });
    out.push({ from: span.contentTo - 1, to: span.contentTo });
  }
  return out;
}

function codeSpanContents(analysis: InlineAnalysis): string[] {
  return analysis.spans
    .filter((s) => s.style === 'inlineCode')
    .map((s) => normalizeCodeSpanContent(analysis.source.slice(s.contentFrom, s.contentTo)))
    .sort();
}

/** 校验行内代码新增：新代码 span 的内容/数量与预期一致；选区外的链接、图片仍可解析。 */
function verifyCodeAdd(analysis: InlineAnalysis, plan: InlineTogglePlan, ranges: RawRange[]): boolean {
  const candidate = analyzeInlineMarkdown(reconstructSource(analysis.source, plan));
  const expected: string[] = [];
  for (const span of analysis.spans) {
    if (span.style !== 'inlineCode') continue;
    if (ranges.some((r) => rangeIntersects(r.from, r.to, span.nodeFrom, span.nodeTo))) continue;
    expected.push(normalizeCodeSpanContent(analysis.source.slice(span.contentFrom, span.contentTo)));
  }
  for (const range of ranges) expected.push(codeContentForRange(analysis, range));
  expected.sort();
  const actual = codeSpanContents(candidate);
  if (actual.length !== expected.length) return false;
  for (let i = 0; i < actual.length; i++) if (actual[i] !== expected[i]) return false;
  // 代码只落在链接文字内部时链接仍然有效；只有跨出链接文字的代码才把整个链接变成字面代码。
  const survivingLinks = analysis.links.filter(
    (l) => !ranges.some((r) => rangeIntersects(r.from, r.to, l.outerFrom, l.outerTo) && !(r.from >= l.textFrom && r.to <= l.textTo)),
  );
  if (candidate.links.length !== survivingLinks.length) return false;
  const oldImages = analysis.atoms.filter((a) => a.type === 'image' && !ranges.some((r) => rangeIntersects(r.from, r.to, a.from, a.to)));
  const newImages = candidate.atoms.filter((a) => a.type === 'image');
  if (newImages.length !== oldImages.length) return false;
  return true;
}

/**
 * 校验行内代码移除：结果必须恰好等于「源文档删掉这些代码 span 的反引号」（不增删任何其它字符）。
 * 去掉外层反引号后，内容里的反引号可能重新组成新的行内代码（如 C27 的往返），因此不能简单断言「没有代码 span」。
 */
function verifyCodeRemove(analysis: InlineAnalysis, plan: InlineTogglePlan, ranges: RawRange[]): boolean {
  const candidate = reconstructSource(analysis.source, plan);
  const removeMarkers = analysis.spans
    .filter((s) => s.style === 'inlineCode' && ranges.some((r) => rangeIntersects(r.from, r.to, s.nodeFrom, s.nodeTo)))
    .flatMap((s) => codeSpanRemovalDeletes(analysis, s))
    .sort((a, b) => a.from - b.from || a.to - b.to);
  let expected = '';
  let p = 0;
  for (const m of removeMarkers) {
    if (m.from < p) continue;
    expected += analysis.source.slice(p, m.from);
    p = m.to;
  }
  expected += analysis.source.slice(p);
  return candidate === expected;
}

function markCaretPlan(analysis: InlineAnalysis, style: 'bold' | 'italic' | 'strike' | 'highlight', pos: number): InlineTogglePlan | null {
  const colorKey: UnitColorKey | undefined = style === 'highlight' ? (unit) => unit.highlightColor ?? 'default' : undefined;
  // 1) 光标正好落在目标样式的空标记对中间：删除这一对。
  const emptyPair = emptyPairAround(analysis, pos, style);
  if (emptyPair) {
    const builder = new EditBuilder();
    builder.deleteRange(emptyPair.from, emptyPair.to);
    const plan = finishCursorPlan(builder, analysis.source, style, 'remove-empty', pos);
    if (!plan) return null;
    return verifyEmptyPairRemoval(analysis, plan, emptyPair) ? plan : null;
  }

  // 2) 光标在代码/图片/URL/HTML 等内部：不动（避免把标记插进这些结构）。
  if (caretInProtectedInternals(analysis, pos, false)) return null;

  // 3) 光标在目标样式 span 内（内容或定界符内部）：去掉整段样式；在 span 边界：把光标移进去（继续输入即延续该样式）。
  const targetSpans = analysis.spans.filter((s) => s.style === style);
  for (const span of targetSpans) {
    if ((pos >= span.contentFrom && pos <= span.contentTo) || (pos > span.outerFrom && pos < span.outerTo)) {
      const units = spanUnits(analysis, span);
      if (!units.length) continue;
      const existing = new Set<number>();
      for (const u of analysis.units) if (u.styles.has(style)) existing.add(u.id);
      for (const u of units) existing.delete(u.id);
      const lines = new Set<number>();
      for (const u of units) lines.add(u.line);
      const rewrite = computeStyleRewrite(analysis, style, existing, lines, colorKey);
      const builder = new EditBuilder();
      applyStyleRewriteToBuilder(builder, style, rewrite, colorKey);
      const plan = finishCursorPlan(builder, analysis.source, style, 'remove', pos);
      if (!plan) return null;
      return verifyMarkPlan(analysis, style, plan, rewrite, colorKey) ? plan : null;
    }
  }
  for (const span of targetSpans) {
    if (pos === span.outerFrom) {
      return { from: pos, to: pos, insert: '', anchor: span.contentFrom, head: span.contentFrom, action: 'move-caret', style };
    }
    if (pos === span.outerTo) {
      return { from: pos, to: pos, insert: '', anchor: span.contentTo, head: span.contentTo, action: 'move-caret', style };
    }
  }

  // 4) 其它样式的标记内部/边界：生成空标记对，预演「输入 x」并验证后再落盘；
  //    若原位会破坏相邻样式（flanking/标记串合并），尝试视觉位置相同的边界位置与备用定界符（_ / __）。
  const insertion = planEmptyInsertion(analysis, pos, style);
  if (!insertion) return null;
  const builder = new EditBuilder();
  const pairText = insertion.pair.open + insertion.pair.close;
  builder.insertMarker(insertion.pos, pairText, 'open', style);
  const cursor = insertion.pos + insertion.pair.open.length;
  const built = builder.build(analysis.source);
  if (!built) return null;
  return { from: built.from, to: built.to, insert: built.insert, anchor: cursor, head: cursor, action: 'insert-empty', style };
}

interface MarkToggleOptions {
  forceAction?: 'add' | 'remove';
  highlightOverride?: { color: HighlightColorId | null; recolorSelected: boolean };
}

function planMarkToggle(
  analysis: InlineAnalysis,
  style: 'bold' | 'italic' | 'strike' | 'highlight',
  selection: InlineSelection,
  opts?: MarkToggleOptions,
): InlineTogglePlan | null {
  const from = Math.min(selection.anchor, selection.head);
  const to = Math.max(selection.anchor, selection.head);
  if (from === to) return markCaretPlan(analysis, style, from);

  const rawRanges = trimmedLineSelections(analysis, from, to);
  const activeRanges: RawRange[] = [];
  for (const range of rawRanges) {
    if (isProtectedSelectionForMark(analysis, range)) continue;
    activeRanges.push(range);
  }
  if (!activeRanges.length) return null;

  const expanded = expandSelectionForMark(analysis, activeRanges, style);
  if (!expanded.length) return null;

  const selectedUnits: InlineUnit[] = [];
  const seenIds = new Set<number>();
  for (const range of expanded) {
    for (const unit of unitsIntersectingRange(analysis, range)) {
      if (!seenIds.has(unit.id)) {
        seenIds.add(unit.id);
        selectedUnits.push(unit);
      }
    }
  }
  selectedUnits.sort((a, b) => a.rawFrom - b.rawFrom);
  let nonWs = nonWhitespaceUnits(selectedUnits);
  if (!nonWs.length) return null;

  const allHave = nonWs.every((u) => u.styles.has(style));
  const action: 'add' | 'remove' = opts?.forceAction ?? (allHave ? 'remove' : 'add');
  let effFrom = Math.min(...expanded.map((r) => r.from));
  let effTo = Math.max(...expanded.map((r) => r.to));

  if (action === 'remove') {
    // 若选区落在「嵌套在目标样式里」的其它样式内部（只选了一部分），拆目标样式会切进其它样式；扩展到该其它样式整段。
    const targetSpans = analysis.spans.filter((s) => s.style === style);
    for (let guard = 0; guard < 16; guard++) {
      let changed = false;
      for (const other of analysis.spans) {
        if (other.style === style) continue;
        const descendants = targetSpans.filter(
          (s) => other.outerFrom >= s.contentFrom && other.outerTo <= s.contentTo,
        );
        if (!descendants.length) continue;
        const otherUnits = spanUnits(analysis, other);
        const selectedOther = otherUnits.filter((u) => seenIds.has(u.id));
        if (!selectedOther.length || selectedOther.length === otherUnits.length) continue;
        for (const u of otherUnits) {
          if (!seenIds.has(u.id)) {
            seenIds.add(u.id);
            selectedUnits.push(u);
            changed = true;
          }
        }
        effFrom = Math.min(effFrom, other.contentFrom);
        effTo = Math.max(effTo, other.contentTo);
      }
      if (!changed) break;
    }
    selectedUnits.sort((a, b) => a.rawFrom - b.rawFrom);
    nonWs = nonWhitespaceUnits(selectedUnits);
  }

  const highlightOverride = style === 'highlight' ? opts?.highlightOverride : undefined;
  const overrideColorByUnit = new Map<number, string>();
  if (highlightOverride?.recolorSelected) {
    for (const u of selectedUnits) overrideColorByUnit.set(u.id, highlightOverride.color ?? 'default');
  }
  const fallbackColor = highlightOverride ? (highlightOverride.color ?? 'default') : undefined;
  const colorKey: UnitColorKey | undefined = style === 'highlight'
    ? (unit) => overrideColorByUnit.get(unit.id) ?? (unit.highlightColor ?? fallbackColor ?? 'default')
    : undefined;

  const existing = new Set<number>();
  for (const u of analysis.units) if (u.styles.has(style)) existing.add(u.id);
  const target = new Set(existing);
  for (const u of selectedUnits) {
    if (action === 'add') target.add(u.id);
    else target.delete(u.id);
  }
  const lines = new Set<number>();
  for (const u of selectedUnits) lines.add(u.line);

  const rewrite = computeStyleRewrite(analysis, style, target, lines, colorKey);
  const builder = new EditBuilder();
  applyStyleRewriteToBuilder(builder, style, rewrite, colorKey);

  let mapFrom = effFrom;
  let mapTo = effTo;
  if (action === 'add') {
    if (!rewrite.runs.length) return null;
    // 选区映射以「实际选中的可见内容」为准：边界标点/空白被剔到标记外时收紧到样式 run 边界；
    // 但不因为合并了选区外已有的同段样式而把选区撑大（C21：已加粗的 ld 不在原选区内）。
    const runFrom = Math.min(...rewrite.runs.map((r) => r.from));
    const runTo = Math.max(...rewrite.runs.map((r) => r.to));
    mapFrom = Math.max(effFrom, runFrom);
    mapTo = Math.min(effTo, runTo);
    if (mapTo < mapFrom) {
      mapFrom = effFrom;
      mapTo = effTo;
    }
  }
  const plan = finishPlan(builder, analysis.source, style, action, selection, mapFrom, mapTo);
  if (!plan) return null;
  return verifyMarkPlan(analysis, style, plan, rewrite, colorKey) ? plan : null;
}


// ============ 行内代码切换 ============

function mergeRawRanges(ranges: RawRange[]): RawRange[] {
  const sorted = [...ranges].sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: RawRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.from <= last.to) {
      last.to = Math.max(last.to, r.to);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

/** 行内代码模式下，把选区扩展到完整的原子结构（代码 span / 图片 / HTML / 自动链接）与整个链接。 */
function expandRangeForCode(analysis: InlineAnalysis, original: RawRange): RawRange[] {
  const range: RawRange = { from: original.from, to: original.to };
  for (let guard = 0; guard < 24; guard++) {
    let changed = false;
    for (const atom of analysis.atoms) {
      if (!rangeIntersects(range.from, range.to, atom.from, atom.to)) continue;
      if (range.from <= atom.from && range.to >= atom.to) continue;
      changed = hullRange(range, atom.from, atom.to) || changed;
    }
    for (const link of analysis.links) {
      if (!rangeIntersects(range.from, range.to, link.outerFrom, link.outerTo)) continue;
      const insideText = range.from >= link.textFrom && range.to <= link.textTo;
      const containsOuter = range.from <= link.outerFrom && range.to >= link.outerTo;
      if (!insideText && !containsOuter) changed = hullRange(range, link.outerFrom, link.outerTo) || changed;
    }
    for (const marker of analysis.styleMarkers) {
      if (range.from > marker.from && range.from < marker.to) {
        range.from = marker.from;
        changed = true;
      }
      if (range.to > marker.from && range.to < marker.to) {
        range.to = marker.to;
        changed = true;
      }
    }
    if (!changed) break;
  }
  const trimmed = trimSpacesInSource(analysis.source, range.from, range.to);
  if (!trimmed) return [];
  const lines = linesCoveredBy(analysis, trimmed.from, trimmed.to);
  if (lines.length <= 1) return [trimmed];
  // 跨行选区：按行拆分（与常见行内代码行为一致），每行再扩一次完整原子结构。
  const out: RawRange[] = [];
  for (const l of lines) {
    const lineFrom = analysis.lineStarts[l - 1];
    const lineTo = analysis.lineEnds[l - 1];
    const a = Math.max(trimmed.from, lineFrom);
    const b = Math.min(trimmed.to, lineTo);
    const part = trimSpacesInSource(analysis.source, a, b);
    if (part) out.push(part);
  }
  return out;
}

/** 行内代码内容 = 选区原文去掉其中的粗体/斜体/删除线定界符；已有行内代码的反引号、链接/图片等 Markdown 原样保留（会用更长围栏包成字面内容）。 */
function codeContentForRange(analysis: InlineAnalysis, range: RawRange): string {
  const markers = analysis.styleMarkers
    .filter((m) => m.style !== 'inlineCode' && m.from >= range.from && m.to <= range.to)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  let out = '';
  let p = range.from;
  for (const m of markers) {
    if (m.to <= p) continue;
    if (m.from > p) out += analysis.source.slice(p, Math.min(m.from, range.to));
    p = Math.max(p, m.to);
    if (p >= range.to) break;
  }
  if (p < range.to) out += analysis.source.slice(p, range.to);
  return out;
}

export function codeFenceForContent(content: string): { open: string; close: string } {
  let maxRun = 0;
  let run = 0;
  for (let i = 0; i < content.length; i++) {
    if (content[i] === INLINE_STYLE_MARKER.inlineCode) {
      run++;
      if (run > maxRun) maxRun = run;
    } else {
      run = 0;
    }
  }
  const fence = INLINE_STYLE_MARKER.inlineCode.repeat(maxRun + 1);
  let body = content;
  const startsWithBacktick = content.startsWith(INLINE_STYLE_MARKER.inlineCode);
  const endsWithBacktick = content.endsWith(INLINE_STYLE_MARKER.inlineCode);
  const startsWithSpace = content.startsWith(' ');
  const endsWithSpace = content.endsWith(' ');
  const allSpaces = content.length > 0 && content.trim() === '';
  // CommonMark：内容首尾都是空格且不全是空格时，会剥掉一层；首尾含反引号时需要用空格隔开。
  if (startsWithBacktick || endsWithBacktick) {
    body = ' ' + content + ' ';
  } else if (startsWithSpace && endsWithSpace && !allSpaces) {
    body = ' ' + content + ' ';
  }
  return { open: fence + (body !== content ? ' ' : ''), close: (body !== content ? ' ' : '') + fence };
}

function planCaretCode(analysis: InlineAnalysis, pos: number): InlineTogglePlan | null {
  const emptyPair = emptyPairAround(analysis, pos, 'inlineCode');
  if (emptyPair) {
    const builder = new EditBuilder();
    builder.deleteRange(emptyPair.from, emptyPair.to);
    const plan = finishCursorPlan(builder, analysis.source, 'inlineCode', 'remove-empty', pos);
    if (!plan) return null;
    return verifyEmptyPairRemoval(analysis, plan, emptyPair) ? plan : null;
  }

  const codeSpans = analysis.spans.filter((s) => s.style === 'inlineCode');
  for (const span of codeSpans) {
    if (pos < span.outerFrom || pos > span.outerTo) continue;
    if (pos === span.outerFrom) {
      return { from: pos, to: pos, insert: '', anchor: span.contentFrom, head: span.contentFrom, action: 'move-caret', style: 'inlineCode' };
    }
    if (pos === span.outerTo) {
      return { from: pos, to: pos, insert: '', anchor: span.contentTo, head: span.contentTo, action: 'move-caret', style: 'inlineCode' };
    }
    const builder = new EditBuilder();
    for (const m of codeSpanRemovalDeletes(analysis, span)) builder.deleteRange(m.from, m.to);
    const plan = finishCursorPlan(builder, analysis.source, 'inlineCode', 'remove', pos);
    if (!plan) return null;
    return verifyCodeRemove(analysis, plan, [{ from: span.outerFrom, to: span.outerTo }]) ? plan : null;
  }

  // 图片 / HTML / 自动链接 / 转义 / 链接目标内部：不动。
  if (caretInProtectedInternals(analysis, pos, true)) return null;

  const insertion = planEmptyInsertion(analysis, pos, 'inlineCode');
  if (!insertion) return null;
  const builder = new EditBuilder();
  builder.insertMarker(insertion.pos, insertion.pair.open + insertion.pair.close, 'open', 'inlineCode');
  const cursor = insertion.pos + insertion.pair.open.length;
  const built = builder.build(analysis.source);
  if (!built) return null;
  return { from: built.from, to: built.to, insert: built.insert, anchor: cursor, head: cursor, action: 'insert-empty', style: 'inlineCode' };
}

function planCodeToggle(analysis: InlineAnalysis, selection: InlineSelection): InlineTogglePlan | null {
  const from = Math.min(selection.anchor, selection.head);
  const to = Math.max(selection.anchor, selection.head);
  const rawRanges = trimmedLineSelections(analysis, from, to);
  if (!rawRanges.length) return null;

  const expandedRaw: RawRange[] = [];
  for (const range of rawRanges) expandedRaw.push(...expandRangeForCode(analysis, range));
  const ranges = mergeRawRanges(expandedRaw);
  if (!ranges.length) return null;

  const selectedUnits: InlineUnit[] = [];
  const seenIds = new Set<number>();
  for (const range of ranges) {
    for (const unit of unitsIntersectingRange(analysis, range)) {
      if (!seenIds.has(unit.id)) {
        seenIds.add(unit.id);
        selectedUnits.push(unit);
      }
    }
  }
  selectedUnits.sort((a, b) => a.rawFrom - b.rawFrom);
  const nonWs = nonWhitespaceUnits(selectedUnits);
  if (!nonWs.length) return null;

  const effFrom = Math.min(...ranges.map((r) => r.from));
  const effTo = Math.max(...ranges.map((r) => r.to));
  const allCode = nonWs.every((u) => u.styles.has('inlineCode'));

  if (allCode) {
    const builder = new EditBuilder();
    for (const unit of nonWs) {
      if (unit.atomType !== 'code') continue;
      const span = analysis.spans.find((s) => s.style === 'inlineCode' && s.nodeFrom === unit.rawFrom);
      if (!span) continue;
      for (const m of codeSpanRemovalDeletes(analysis, span)) builder.deleteRange(m.from, m.to);
    }
    const plan = finishPlan(builder, analysis.source, 'inlineCode', 'remove', selection, effFrom, effTo);
    if (!plan) return null;
    return verifyCodeRemove(analysis, plan, ranges) ? plan : null;
  }

  // 加代码：先把选区内的其它行内样式（bold/italic/strike）处理掉。
  // 仅当该样式的全部可见单元都恰好被选中、且选区完全在其内容内时，保留样式包在代码外侧（如加粗文字变成加粗代码）；
  // 其它情况把选区内的样式去掉并把该样式 span 拆开/重写。
  const builder = new EditBuilder();
  for (const tStyle of ['bold', 'italic', 'strike'] as const) {
    const tSpans = analysis.spans.filter((s) => s.style === tStyle);
    const tUnits = analysis.units.filter((u) => u.styles.has(tStyle));
    const selectedT = tUnits.filter((u) => seenIds.has(u.id));
    if (!selectedT.length) continue;
    let preserve = false;
    if (tSpans.length === 1) {
      const only = tSpans[0];
      const allTSelected = tUnits.every((u) => seenIds.has(u.id));
      const allSelectedAreT = selectedUnits.every((u) => u.styles.has(tStyle));
      const insideContent = ranges.every((r) => r.from >= only.contentFrom && r.to <= only.contentTo);
      if (allTSelected && allSelectedAreT && insideContent) preserve = true;
    }
    if (preserve) continue;
    const remaining = new Set<number>();
    for (const u of tUnits) if (!seenIds.has(u.id)) remaining.add(u.id);
    const lines = new Set<number>();
    for (const u of selectedT) lines.add(u.line);
    const rewrite = computeStyleRewrite(analysis, tStyle, remaining, lines);
    applyStyleRewriteToBuilder(builder, tStyle, rewrite);
  }

  for (const range of ranges) {
    const content = codeContentForRange(analysis, range);
    if (!content) continue;
    const fence = codeFenceForContent(content);
    builder.insertMarker(range.from, fence.open, 'open', 'inlineCode');
    builder.insertMarker(range.to, fence.close, 'close', 'inlineCode');
  }

  const plan = finishPlan(builder, analysis.source, 'inlineCode', 'add', selection, effFrom, effTo);
  if (!plan) return null;
  return verifyCodeAdd(analysis, plan, ranges) ? plan : null;
}

/**
 * 规划一次行内样式切换。纯函数：不依赖 CodeMirror 视图，可在测试里直接驱动。
 * 返回 null 表示 no-op（例如选区落在行内代码内部时加粗、只选中了空白等）。
 */
export type HighlightColorChoice = HighlightColorId | 'default' | null;

/** 设置/清除高亮颜色：add 语义（非 toggle）；仅处理非空选区。 */
export function planHighlightColor(
  source: string,
  selection: InlineSelection,
  color: HighlightColorChoice,
): InlineTogglePlan | null {
  const analysis = analyzeInlineMarkdown(source);
  const clamp = (n: number) => Math.max(0, Math.min(source.length, n));
  const safeSelection: InlineSelection = { anchor: clamp(selection.anchor), head: clamp(selection.head) };
  if (safeSelection.anchor === safeSelection.head) return null;
  return planMarkToggle(
    analysis,
    'highlight',
    safeSelection,
    color === null
      ? { forceAction: 'remove' }
      : { forceAction: 'add', highlightOverride: { color: color === 'default' ? null : color, recolorSelected: true } },
  );
}

export function planInlineToggle(
  source: string,
  selection: InlineSelection,
  style: InlineStyleId,
): InlineTogglePlan | null {
  const analysis = analyzeInlineMarkdown(source);
  const clamp = (n: number) => Math.max(0, Math.min(source.length, n));
  const safeSelection: InlineSelection = { anchor: clamp(selection.anchor), head: clamp(selection.head) };
  if (style === 'inlineCode') {
    if (safeSelection.anchor === safeSelection.head) {
      return planCaretCode(analysis, safeSelection.anchor);
    }
    return planCodeToggle(analysis, safeSelection);
  }
  return planMarkToggle(analysis, style, safeSelection);
}
