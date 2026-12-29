/**
 * 本地 Markdown 的 Obsidian Callout / 高亮块扩展（261229）。
 *
 * 语法（Obsidian 官方 help/callouts）：
 *   `> [!type] 标题`            普通 Callout；标题可省略；
 *   `> [!type]+ 标题` / `[!type]-`  可折叠：`+` 默认展开、`-` 默认折叠；
 *   `> [!type] 标题\n> 正文`      首行是标题，其余行/块是正文；
 *   `> > [!type] ...`            嵌套 Callout（任意层）；
 *   `[!type]` 大小写不敏感，支持内置 13 种类型及其别名（见 CALLOUT_TYPES），
 *   未知 type 原样保留为自定义类型（Obsidian 自定义 callout 用 data-callout 选择器）。
 *
 * 模型：
 * - ProseMirror 块节点 `callout`（attrs: type / fold），content `block+`；
 * - 第一个子块固定视为「标题段落」，其余子块是正文；标题是普通 paragraph，可直接编辑、
 *   输入行内格式（加粗/链接/wikilink/highlight）；Enter 自然创建正文段落；
 * - 类型徽标是 ProseMirror Decoration.widget（不进入文档，因此不污染 Markdown、复制/粘贴）；
 * - 落盘：转成标准 blockquote mdast，首段由 `calloutMarker`（仅序列化期存在的自定义 mdast
 *   行内节点，handler 输出原始 `[!type]±`，避免被 mdast-util-to-markdown 转义成 `\[!type]`）+
 *   标题行内内容组成，正文块原样跟在后面；因此所有嵌套块/行内格式由 mdast-util-to-markdown
 *   统一处理（`>` 前缀、空行 `>`、嵌套 Callout 的 `> > [!tip]`）。
 * - 编辑过的 Callout 以 canonical 形式写回（标题与正文之间用 `>` 空行分隔），Obsidian 可识别；
 *   未编辑的块由 Milkdown preserveSource 逐字节保留（tight 写法不会被改写）。
 * - 普通引用（首行不以 `[!type]` 开头）保持原 blockquote 节点，不受影响。
 *
 * DOM / CSS 钩子（供 localMarkdown.css 使用；本模块不写 CSS）：
 *   div.mdstudio-callout[data-callout="note"][data-callout-canonical="note"][data-callout-fold="-"]
 *     第一个 p 是标题；其开头是 ProseMirror widget：
 *       span.mdstudio-callout-badge[data-callout-canonical][data-callout-fold]
 *         span.mdstudio-callout-badge-label（类型文案）
 *         svg.mdstudio-callout-fold-icon[data-callout-fold-icon]（有折叠标记时）
 *     其余子块是正文。
 *   data-callout 是规范化后的类型 id；data-callout-canonical 把别名归并到内置类型
 *   （summary/tldr→abstract、hint/important→tip、check/done→success、help/faq→question、
 *   caution/attention→warning、fail/missing→failure、error→danger、cite→quote），方便按基础类型着色。
 *
 * 已知边界：
 * - 折叠标记只保留/展示（徽标上的折叠方向图标）并可切换，不在所见即所得里隐藏正文（避免内容无法编辑）；
 * - 被反斜杠转义的 `> \[!note]` 仍按普通引用处理（读取源码首行判断）；
 * - 若用户在 Callout 里删掉/替换掉第一个段落（如整段粘贴成列表），序列化会输出空标题 + 全部内容作正文；
 * - 标题按首个换行切分（跨软换行的行内强调会拆成两段）；标题里的硬换行在写回时降级为空格。
 */
import { schemaCtx } from "@milkdown/kit/core";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import { Fragment, type Node as ProseNode, type ResolvedPos } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { ParserState, SerializerState } from "@milkdown/kit/transformer";
import { $command, $inputRule, $nodeSchema, $prose, $remark } from "@milkdown/kit/utils";

/* -------------------------------------------------------------------------- */
/* 类型与语法常量                                                              */
/* -------------------------------------------------------------------------- */

/** Callout 折叠标记：空串 = 无标记（Obsidian 按默认展开处理），+ = 默认展开，- = 默认折叠。 */
export type CalloutFold = "" | "+" | "-";

export interface CalloutTypeDef {
  /** 规范类型 id（小写）。 */
  readonly id: string;
  /** 界面/徽标展示名（中文，与编辑器语言一致）。 */
  readonly label: string;
  /** Obsidian 内置别名（同义类型）；保留用户原文落盘，仅用于展示与着色归并。 */
  readonly aliases: readonly string[];
}

/** Obsidian 内置 Callout 类型与别名（顺序与官方帮助文档一致）。 */
export const CALLOUT_TYPES: readonly CalloutTypeDef[] = [
  { id: "note", label: "笔记", aliases: [] },
  { id: "abstract", label: "摘要", aliases: ["summary", "tldr"] },
  { id: "info", label: "信息", aliases: [] },
  { id: "todo", label: "待办", aliases: [] },
  { id: "tip", label: "提示", aliases: ["hint", "important"] },
  { id: "success", label: "成功", aliases: ["check", "done"] },
  { id: "question", label: "问题", aliases: ["help", "faq"] },
  { id: "warning", label: "警告", aliases: ["caution", "attention"] },
  { id: "failure", label: "失败", aliases: ["fail", "missing"] },
  { id: "danger", label: "危险", aliases: ["error"] },
  { id: "bug", label: "缺陷", aliases: [] },
  { id: "example", label: "示例", aliases: [] },
  { id: "quote", label: "引用", aliases: ["cite"] },
];

export const DEFAULT_CALLOUT_TYPE = "note";

/** ProseMirror 节点名。 */
export const CALLOUT_NODE_NAME = "callout";
const CALLOUT_MDAST_TYPE = "callout";
const CALLOUT_MARKER_MDAST_TYPE = "calloutMarker";
const CALLOUT_TYPE_MAX_LENGTH = 64;

/** `[!type]` + 可选折叠标记 + 标题前空白；type 不允许空白/方括号。 */
const CALLOUT_MARKER_PREFIX_RE = /^\[!([^\s\[\]]{1,64})\]([+-]?)[ \t]*/;
const CALLOUT_TYPE_FORBIDDEN_RE = /[\s\[\]]/;

const TYPE_DEFS_BY_NAME = new Map<string, CalloutTypeDef>();
for (const def of CALLOUT_TYPES) {
  TYPE_DEFS_BY_NAME.set(def.id, def);
  for (const alias of def.aliases) TYPE_DEFS_BY_NAME.set(alias, def);
}

/** 规范化类型 id：去首尾空白、转小写、拒绝空白/方括号/超长；非法返回空串。 */
export function normalizeCalloutType(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > CALLOUT_TYPE_MAX_LENGTH) return "";
  if (CALLOUT_TYPE_FORBIDDEN_RE.test(trimmed)) return "";
  return trimmed.toLowerCase();
}

/** 规范化折叠标记；除 `+` / `-` 外一律视为无标记。 */
export function normalizeCalloutFold(value: unknown): CalloutFold {
  return value === "+" || value === "-" ? value : "";
}

/** 别名归并后的内置类型 id；未知自定义类型原样（规范化后）返回。 */
export function canonicalCalloutType(value: unknown): string {
  const type = normalizeCalloutType(value);
  if (!type) return DEFAULT_CALLOUT_TYPE;
  return TYPE_DEFS_BY_NAME.get(type)?.id ?? type;
}

/** 类型展示名：内置类型/别名用中文文案，未知自定义类型原样显示。 */
export function calloutTypeLabel(value: unknown): string {
  const type = normalizeCalloutType(value);
  if (!type) return TYPE_DEFS_BY_NAME.get(DEFAULT_CALLOUT_TYPE)?.label ?? DEFAULT_CALLOUT_TYPE;
  return TYPE_DEFS_BY_NAME.get(type)?.label ?? type;
}

export interface ParsedCalloutMarker {
  type: string;
  fold: CalloutFold;
  /** 首行标题文本（末尾空白已去除；不含后续正文行）。 */
  title: string;
}

/** 解析单行 `[!type]± 标题`；不是 Callout 标记返回 null。 */
export function parseCalloutMarker(value: string): ParsedCalloutMarker | null {
  if (typeof value !== "string") return null;
  const match = CALLOUT_MARKER_PREFIX_RE.exec(value);
  if (!match) return null;
  const type = normalizeCalloutType(match[1]);
  if (!type) return null;
  const rest = value.slice(match[0].length).split(/\r?\n|\r/, 1)[0] ?? "";
  return { type, fold: normalizeCalloutFold(match[2]), title: rest.replace(/[ \t]+$/, "") };
}

/* -------------------------------------------------------------------------- */
/* mdast → callout 转换（读取时）                                               */
/* -------------------------------------------------------------------------- */

interface MdastPosition {
  start?: { offset?: number };
  end?: { offset?: number };
}

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
  position?: MdastPosition;
  [key: string]: unknown;
}

/** 首行被反斜杠转义的 `> \[!note]` 不算 Callout（与 Obsidian 源码语义一致）。 */
function isEscapedCalloutSource(source: string, node: MdastNode): boolean {
  const start = node.position?.start?.offset;
  if (typeof start !== "number" || start < 0 || start >= source.length) return false;
  const lineEnd = source.indexOf("\n", start);
  const line = source.slice(start, lineEnd < 0 ? source.length : lineEnd);
  return /^[ \t]*(?:>[ \t]*)+\\\[!/.test(line);
}

/** 在 inline 子节点里找第一个换行并切成标题/正文两半（会递归拆开跨行的强调/链接等包装）。 */
function splitInlinesAtBreak(nodes: MdastNode[]): { before: MdastNode[]; after: MdastNode[] } | null {
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    if (!node) continue;
    if (node.type === "break") {
      return { before: nodes.slice(0, index), after: nodes.slice(index + 1) };
    }
    if (node.type === "text" && typeof node.value === "string") {
      const match = /\r\n|\n|\r/.exec(node.value);
      if (match) {
        const beforeText = node.value.slice(0, match.index);
        const afterText = node.value.slice(match.index + match[0].length);
        const before = nodes.slice(0, index);
        if (beforeText) before.push({ ...node, value: beforeText });
        const after: MdastNode[] = [];
        if (afterText) after.push({ ...node, value: afterText });
        after.push(...nodes.slice(index + 1));
        return { before, after };
      }
    } else if (Array.isArray(node.children) && node.children.length > 0) {
      const split = splitInlinesAtBreak(node.children);
      if (split) {
        const before = nodes.slice(0, index);
        if (split.before.length > 0) before.push({ ...node, children: split.before });
        const after: MdastNode[] = [];
        if (split.after.length > 0) after.push({ ...node, children: split.after });
        after.push(...nodes.slice(index + 1));
        return { before, after };
      }
    }
  }
  return null;
}

function trimInlineStart(nodes: MdastNode[]): MdastNode[] {
  const out = [...nodes];
  while (out.length > 0) {
    const first = out[0];
    if (!first) break;
    if (first.type === "text" && typeof first.value === "string") {
      const value = first.value.replace(/^[ \t]+/, "");
      if (value) { out[0] = { ...first, value }; return out; }
      out.shift();
      continue;
    }
    if (Array.isArray(first.children) && first.children.length > 0) {
      const children = trimInlineStart(first.children);
      if (children.length > 0) { out[0] = { ...first, children }; return out; }
      out.shift();
      continue;
    }
    break;
  }
  return out;
}

function trimInlineEnd(nodes: MdastNode[]): MdastNode[] {
  const out = [...nodes];
  while (out.length > 0) {
    const last = out[out.length - 1];
    if (!last) break;
    if (last.type === "text" && typeof last.value === "string") {
      const value = last.value.replace(/[ \t]+$/, "");
      if (value) { out[out.length - 1] = { ...last, value }; return out; }
      out.pop();
      continue;
    }
    if (Array.isArray(last.children) && last.children.length > 0) {
      const children = trimInlineEnd(last.children);
      if (children.length > 0) { out[out.length - 1] = { ...last, children }; return out; }
      out.pop();
      continue;
    }
    break;
  }
  return out;
}

/** 把首行以 `[!type]` 开头的 blockquote 转成 callout mdast；不匹配返回 null（保持普通引用）。 */
function convertBlockquoteToCallout(blockquote: MdastNode, source: string | null): MdastNode | null {
  const children = blockquote.children;
  if (!Array.isArray(children) || children.length === 0) return null;
  const first = children[0];
  if (!first || first.type !== "paragraph" || !Array.isArray(first.children) || first.children.length === 0) return null;
  if (source && isEscapedCalloutSource(source, blockquote)) return null;
  const firstInline = first.children[0];
  if (!firstInline || firstInline.type !== "text" || typeof firstInline.value !== "string") return null;
  const match = CALLOUT_MARKER_PREFIX_RE.exec(firstInline.value);
  if (!match) return null;
  const calloutType = normalizeCalloutType(match[1]);
  if (!calloutType) return null;
  const fold = normalizeCalloutFold(match[2]);

  const remainder = firstInline.value.slice(match[0].length);
  const restInline: MdastNode[] = [];
  if (remainder) restInline.push({ ...firstInline, value: remainder });
  restInline.push(...first.children.slice(1));

  const split = splitInlinesAtBreak(restInline);
  const titleInline = trimInlineStart(trimInlineEnd(split ? split.before : restInline));
  const bodyInline = split ? trimInlineStart(split.after) : [];
  const bodyBlocks: MdastNode[] = [];
  if (bodyInline.length > 0) bodyBlocks.push({ type: "paragraph", children: bodyInline });
  bodyBlocks.push(...children.slice(1));

  return {
    type: CALLOUT_MDAST_TYPE,
    calloutType,
    fold,
    children: [{ type: "paragraph", children: titleInline }, ...bodyBlocks],
    ...(blockquote.position ? { position: blockquote.position } : {}),
  };
}

/** 递归转换树中所有 Callout blockquote（含嵌套与列表内）。 */
function transformCalloutBlockquotes(node: MdastNode, source: string | null): void {
  if (!Array.isArray(node.children)) return;
  for (let index = 0; index < node.children.length; index++) {
    const child = node.children[index];
    if (!child) continue;
    if (child.type === "blockquote") {
      const converted = convertBlockquoteToCallout(child, source);
      if (converted) {
        node.children[index] = converted;
        transformCalloutBlockquotes(converted, source);
      } else {
        transformCalloutBlockquotes(child, source);
      }
    } else {
      transformCalloutBlockquotes(child, source);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* 序列化：callout → blockquote mdast（仅序列化期存在的 calloutMarker handler） */
/* -------------------------------------------------------------------------- */

interface MarkerMdastNode extends MdastNode {
  calloutType?: string;
  fold?: string;
}

/** 输出原始 `[!type]±` 标记；有标题时补一个空格。 */
function handleCalloutMarker(node: MarkerMdastNode, parent: MdastNode | undefined): string {
  const type = normalizeCalloutType(node.calloutType) || DEFAULT_CALLOUT_TYPE;
  const fold = normalizeCalloutFold(node.fold);
  const hasTitle = Array.isArray(parent?.children) && parent.children.length > 1;
  return "[!" + type + "]" + fold + (hasTitle ? " " : "");
}

const remarkCalloutBlock = $remark("calloutBlock", () =>
  (function calloutBlockRemark(this: { data?: () => { toMarkdownExtensions?: unknown[] } }) {
    const data = this.data?.();
    if (data) {
      data.toMarkdownExtensions ??= [];
      data.toMarkdownExtensions.push({ handlers: { [CALLOUT_MARKER_MDAST_TYPE]: handleCalloutMarker } });
    }
    return (tree: MdastNode, file?: { value?: unknown }) => {
      transformCalloutBlockquotes(tree, typeof file?.value === "string" ? file.value : null);
    };
  }) as never
);

/* -------------------------------------------------------------------------- */
/* ProseMirror schema                                                        */
/* -------------------------------------------------------------------------- */

function readCalloutAttrs(dom: unknown): { type: string; fold: CalloutFold } | false {
  if (typeof dom === "string" || !dom || typeof dom !== "object") return false;
  const element = dom as { getAttribute?: (name: string) => string | null };
  const type = normalizeCalloutType(element.getAttribute?.("data-callout"));
  if (!type) return false;
  return { type, fold: normalizeCalloutFold(element.getAttribute?.("data-callout-fold")) };
}

function serializeTitleInline(state: SerializerState, titleParagraph: ProseNode): void {
  const inline: ProseNode[] = [];
  titleParagraph.content.forEach((child) => {
    if (child.type.name === "hardbreak") {
      inline.push(state.schema.text(" "));
      return;
    }
    if (child.isText) {
      const text = (child.text ?? "").replace(/[\r\n]+/g, " ");
      if (text) inline.push(state.schema.text(text, child.marks));
      return;
    }
    inline.push(child);
  });
  if (inline.length > 0) state.next(Fragment.fromArray(inline));
}

/** Callout 节点：content `block+`；第一个子块约定为标题段落，其余为正文。 */
export const calloutSchema = $nodeSchema(CALLOUT_NODE_NAME, () => ({
  group: "block",
  content: "block+",
  defining: true,
  attrs: {
    type: { default: DEFAULT_CALLOUT_TYPE },
    fold: { default: "" },
  },
  parseDOM: [{ tag: "div[data-callout]", getAttrs: (dom) => readCalloutAttrs(dom) }],
  toDOM: (node) => {
    const type = normalizeCalloutType(node.attrs.type) || DEFAULT_CALLOUT_TYPE;
    const fold = normalizeCalloutFold(node.attrs.fold);
    const attrs: Record<string, string> = {
      class: "mdstudio-callout",
      "data-callout": type,
      "data-callout-canonical": canonicalCalloutType(type),
    };
    if (fold) attrs["data-callout-fold"] = fold;
    return ["div", attrs, 0];
  },
  parseMarkdown: {
    match: (node) => node.type === CALLOUT_MDAST_TYPE,
    runner: (state: ParserState, node, type) => {
      const calloutType = normalizeCalloutType(node.calloutType) || DEFAULT_CALLOUT_TYPE;
      const fold = normalizeCalloutFold(node.fold);
      state.openNode(type, { type: calloutType, fold }).next(node.children ?? []).closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === CALLOUT_NODE_NAME,
    runner: (state: SerializerState, node) => {
      const type = normalizeCalloutType(node.attrs.type) || DEFAULT_CALLOUT_TYPE;
      const fold = normalizeCalloutFold(node.attrs.fold);
      const children: ProseNode[] = [];
      node.content.forEach((child) => { children.push(child); });
      const first = children[0];
      const titleParagraph = first && first.type.name === "paragraph" ? first : null;
      const bodyBlocks = titleParagraph ? children.slice(1) : children;

      state.openNode("blockquote");
      state.openNode("paragraph");
      state.addNode(CALLOUT_MARKER_MDAST_TYPE, undefined, undefined, { calloutType: type, fold });
      if (titleParagraph) serializeTitleInline(state, titleParagraph);
      state.closeNode();
      if (bodyBlocks.length > 0) state.next(Fragment.fromArray(bodyBlocks));
      state.closeNode();
    },
  },
}));

/* -------------------------------------------------------------------------- */
/* 类型徽标（Decoration.widget，不进文档）                                      */
/* -------------------------------------------------------------------------- */

const CALLOUT_BADGE_PLUGIN_KEY = new PluginKey("MDSTUDIO_CALLOUT_BADGE");
const SVG_NS = "http://www.w3.org/2000/svg";

function createFoldIcon(fold: "+" | "-"): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "mdstudio-callout-fold-icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("data-callout-fold-icon", fold);
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", fold === "-" ? "M9 6l6 6-6 6" : "M6 9l6 6 6-6");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function createCalloutBadge(type: string, fold: CalloutFold): HTMLElement {
  const badge = document.createElement("span");
  badge.className = "mdstudio-callout-badge";
  badge.contentEditable = "false";
  badge.setAttribute("data-callout-canonical", canonicalCalloutType(type));
  if (fold) badge.setAttribute("data-callout-fold", fold);
  if (fold) badge.appendChild(createFoldIcon(fold));
  const label = document.createElement("span");
  label.className = "mdstudio-callout-badge-label";
  label.textContent = calloutTypeLabel(type);
  badge.appendChild(label);
  badge.appendChild(document.createTextNode(" "));
  return badge;
}

function buildCalloutDecorations(doc: ProseNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== CALLOUT_NODE_NAME) return true;
    const type = normalizeCalloutType(node.attrs.type) || DEFAULT_CALLOUT_TYPE;
    const fold = normalizeCalloutFold(node.attrs.fold);
    const first = node.firstChild;
    const widgetPos = first && first.type.name === "paragraph" ? pos + 2 : pos + 1;
    decorations.push(
      Decoration.widget(widgetPos, () => createCalloutBadge(type, fold), {
        side: -1,
        key: "callout-badge:" + type + ":" + fold + ":" + calloutTypeLabel(type),
        ignoreSelection: true,
        stopEvent: () => true,
      })
    );
    return true;
  });
  return decorations.length > 0 ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

/** 在 Callout 标题前渲染类型徽标（纯装饰，不写回 Markdown）。 */
export const calloutBadgePlugin = $prose(() => {
  let cachedDoc: ProseNode | null = null;
  let cachedSet: DecorationSet = DecorationSet.empty;
  return new Plugin({
    key: CALLOUT_BADGE_PLUGIN_KEY,
    props: {
      decorations(state) {
        if (state.doc !== cachedDoc) {
          cachedDoc = state.doc;
          cachedSet = buildCalloutDecorations(state.doc);
        }
        return cachedSet;
      },
    },
  });
});

/* -------------------------------------------------------------------------- */
/* 选择/节点辅助                                                              */
/* -------------------------------------------------------------------------- */

interface CalloutHit {
  pos: number;
  node: ProseNode;
}

export interface CalloutAtSelection {
  node: ProseNode;
  /** Callout 节点在文档中的起始位置。 */
  pos: number;
  type: string;
  fold: CalloutFold;
  /** 别名归并后的类型（用于着色/工具栏当前项）。 */
  canonicalType: string;
  label: string;
}

function isCalloutNode(node: ProseNode): boolean {
  return node.type.name === CALLOUT_NODE_NAME;
}

function innermostCalloutAt($pos: ResolvedPos): CalloutHit | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (isCalloutNode(node)) return { node, pos: $pos.before(depth) };
  }
  return null;
}

/** 当前选区所在的 Callout（取最内层，用于工具栏状态/快捷切换）；不在 Callout 内返回 null。 */
export function getCalloutAtSelection(state: EditorState): CalloutAtSelection | null {
  const hit = innermostCalloutAt(state.selection.$from);
  if (!hit) return null;
  const type = normalizeCalloutType(hit.node.attrs.type) || DEFAULT_CALLOUT_TYPE;
  return {
    node: hit.node,
    pos: hit.pos,
    type,
    fold: normalizeCalloutFold(hit.node.attrs.fold),
    canonicalType: canonicalCalloutType(type),
    label: calloutTypeLabel(type),
  };
}

/** 选区涉及的 Callout：落在其中时取最内层；跨块选区取范围内（最外层的）Callout。 */
function calloutsTargetedBySelection(state: EditorState): CalloutHit[] {
  const { from, to, $from, $to } = state.selection;
  const hits = new Map<number, CalloutHit>();
  const addBoundary = ($pos: ResolvedPos) => {
    const hit = innermostCalloutAt($pos);
    if (hit) hits.set(hit.pos, hit);
  };
  addBoundary($from);
  addBoundary($to);
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!isCalloutNode(node)) return true;
    const end = pos + node.nodeSize;
    const containsBoundary = (from > pos && from < end) || (to > pos && to < end);
    if (containsBoundary) return false;
    hits.set(pos, { node, pos });
    return false;
  });
  return [...hits.values()].sort((a, b) => a.pos - b.pos);
}

function isCalloutTitleParagraph($pos: ResolvedPos): boolean {
  if ($pos.parent.type.name !== "paragraph") return false;
  const parentDepth = $pos.depth - 1;
  if (parentDepth < 1) return false;
  const parent = $pos.node(parentDepth);
  return isCalloutNode(parent) && $pos.index(parentDepth) === 0;
}

export interface InsertCalloutPayload {
  /** Callout 类型，默认 note；非法返回 false 不改文档。 */
  type?: string;
  /** 折叠标记 + / -，默认无标记。 */
  fold?: CalloutFold;
  /** 初始标题文本（可选）；不传则光标落在空标题里。 */
  title?: string;
}

/** 插入命令 payload：对象或直接传类型字符串。 */
export type InsertCalloutInput = InsertCalloutPayload | string | undefined;

function resolveInsertInput(input: InsertCalloutInput): { type: string; fold: CalloutFold; title: string } | null {
  if (input == null) return { type: DEFAULT_CALLOUT_TYPE, fold: "", title: "" };
  if (typeof input === "string") {
    const type = normalizeCalloutType(input);
    return type ? { type, fold: "", title: "" } : null;
  }
  const type = input.type == null ? DEFAULT_CALLOUT_TYPE : normalizeCalloutType(input.type);
  if (!type) return null;
  const foldInput = input.fold;
  if (foldInput != null && foldInput !== "" && foldInput !== "+" && foldInput !== "-") return null;
  const fold = normalizeCalloutFold(foldInput);
  const title = typeof input.title === "string" ? input.title.replace(/[\r\n]+/g, " ") : "";
  return { type, fold, title };
}

/* -------------------------------------------------------------------------- */
/* 命令                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * 插入 Callout（对齐 Obsidian 的 Insert callout 命令）：
 * - 顶层选区覆盖内容块 → 把所选块整体包成 Callout 正文，空标题在上，光标落在标题；
 * - 光标在空段落（且不是 Callout 标题）→ 直接把空段落替换成 Callout，光标落在标题；
 * - 其它情况（有内容的段落且无选区 / 表格内 / 嵌套容器里）→ 在当前顶层块之后插入新 Callout，
 *   光标落在标题；不改动原有内容。
 * payload: `{ type?, fold?, title? }` 或直接类型字符串；非法类型/折叠标记返回 false。
 */
export const insertCalloutCommand = $command<InsertCalloutInput, "InsertCallout">("InsertCallout", () => (payload) => (state, dispatch) => {
  const attrs = resolveInsertInput(payload);
  if (!attrs) return false;
  const schema = state.schema;
  const calloutType = schema.nodes[CALLOUT_NODE_NAME];
  const paragraphType = schema.nodes.paragraph;
  if (!calloutType || !paragraphType) return false;
  const titleText = attrs.title;
  const createTitle = () => paragraphType.create(null, titleText ? schema.text(titleText) : null);
  const selection = state.selection;
  const { $from, $to } = selection;
  const tr = state.tr;

  const canWrap = !selection.empty && $from.depth === 1 && $to.depth === 1;
  if (canWrap) {
    const start = $from.before(1);
    const end = $to.after(1);
    if (end > start) {
      const blocks: ProseNode[] = [];
      state.doc.slice(start, end).content.forEach((child) => { blocks.push(child); });
      if (blocks.length > 0) {
        const callout = calloutType.create({ type: attrs.type, fold: attrs.fold }, [createTitle(), ...blocks]);
        tr.replaceWith(start, end, callout);
        tr.setSelection(TextSelection.create(tr.doc, start + 2 + titleText.length));
        if (dispatch) dispatch(tr.scrollIntoView());
        return true;
      }
    }
  }

  const canReplaceEmpty = selection.empty && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0 && !isCalloutTitleParagraph($from);
  if (canReplaceEmpty) {
    const start = $from.before($from.depth);
    const end = $from.after($from.depth);
    const callout = calloutType.create({ type: attrs.type, fold: attrs.fold }, [createTitle()]);
    tr.replaceWith(start, end, callout);
    tr.setSelection(TextSelection.create(tr.doc, start + 2 + titleText.length));
  } else {
    const insertPos = $to.depth >= 1 ? $to.after(1) : state.doc.content.size;
    const callout = calloutType.create({ type: attrs.type, fold: attrs.fold }, [createTitle()]);
    tr.insert(insertPos, callout);
    tr.setSelection(TextSelection.create(tr.doc, insertPos + 2 + titleText.length));
  }
  if (dispatch) dispatch(tr.scrollIntoView());
  return true;
});

/** 修改选区涉及 Callout 的类型；不在 Callout 内或非法类型返回 false。 */
export const setCalloutTypeCommand = $command<string, "SetCalloutType">("SetCalloutType", () => (payload) => (state, dispatch) => {
  const type = normalizeCalloutType(payload);
  if (!type) return false;
  const targets = calloutsTargetedBySelection(state);
  if (targets.length === 0) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  for (const hit of targets) {
    if (normalizeCalloutType(hit.node.attrs.type) === type) continue;
    tr.setNodeMarkup(hit.pos, undefined, { ...hit.node.attrs, type });
  }
  if (tr.docChanged) dispatch(tr);
  return true;
});

/** 设置选区涉及 Callout 的折叠标记："" / "+" / "-"；非法值返回 false。 */
export const setCalloutFoldCommand = $command<CalloutFold, "SetCalloutFold">("SetCalloutFold", () => (payload) => (state, dispatch) => {
  if (payload !== "" && payload !== "+" && payload !== "-") return false;
  const fold: CalloutFold = payload;
  const targets = calloutsTargetedBySelection(state);
  if (targets.length === 0) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  for (const hit of targets) {
    if (normalizeCalloutFold(hit.node.attrs.fold) === fold) continue;
    tr.setNodeMarkup(hit.pos, undefined, { ...hit.node.attrs, fold });
  }
  if (tr.docChanged) dispatch(tr);
  return true;
});

/** 切换折叠标记：无标记/"+" → "-"（折叠），"-" → "+"（展开）。 */
export const toggleCalloutFoldCommand = $command<undefined, "ToggleCalloutFold">("ToggleCalloutFold", () => () => (state, dispatch) => {
  const targets = calloutsTargetedBySelection(state);
  if (targets.length === 0) return false;
  if (!dispatch) return true;
  const tr = state.tr;
  for (const hit of targets) {
    const current = normalizeCalloutFold(hit.node.attrs.fold);
    const next: CalloutFold = current === "-" ? "+" : "-";
    tr.setNodeMarkup(hit.pos, undefined, { ...hit.node.attrs, fold: next });
  }
  dispatch(tr);
  return true;
});

/** 取消 Callout 外壳（拆回普通块）：丢掉空的标题段落，保留标题文本与正文块。 */
export const unwrapCalloutCommand = $command<undefined, "UnwrapCallout">("UnwrapCallout", () => () => (state, dispatch) => {
  const targets = calloutsTargetedBySelection(state);
  if (targets.length === 0) return false;
  if (!dispatch) return true;
  const paragraphType = state.schema.nodes.paragraph;
  if (!paragraphType) return false;
  const tr = state.tr;
  let firstPos = -1;
  for (const hit of [...targets].sort((a, b) => b.pos - a.pos)) {
    const replacement: ProseNode[] = [];
    hit.node.forEach((child, _offset, index) => {
      if (index === 0 && child.type.name === "paragraph" && child.content.size === 0) return;
      replacement.push(child);
    });
    if (replacement.length === 0) replacement.push(paragraphType.create());
    tr.replaceWith(hit.pos, hit.pos + hit.node.nodeSize, Fragment.fromArray(replacement));
    firstPos = hit.pos;
  }
  if (firstPos >= 0) {
    const cursor = Math.min(firstPos + 1, tr.doc.content.size);
    if (cursor >= 0) tr.setSelection(TextSelection.near(tr.doc.resolve(cursor)));
  }
  dispatch(tr.scrollIntoView());
  return true;
});

/* -------------------------------------------------------------------------- */
/* 输入规则：在引用里输入 `[!type]± ` 自动变成 Callout                             */
/* -------------------------------------------------------------------------- */

const CALLOUT_INPUT_RULE_RE = /^\[!([^\s\[\]]{1,64})\]([+-]?)\s$/;

function trimInlineFragmentStart(fragment: Fragment, schema: EditorState["schema"]): Fragment {
  const nodes: ProseNode[] = [];
  let trimming = true;
  fragment.forEach((child) => {
    if (trimming && child.isText) {
      const text = (child.text ?? "").replace(/^[ \t]+/, "");
      if (!text) return;
      trimming = false;
      nodes.push(schema.text(text, child.marks));
      return;
    }
    trimming = false;
    nodes.push(child);
  });
  return Fragment.fromArray(nodes);
}

/** 在 blockquote 首段输入 `[!note] `（或 `[!tip]- `）后回车/空格触发，自动转成 Callout。 */
export const calloutInputRule = $inputRule((ctx) => {
  const calloutType = calloutSchema.type(ctx);
  const paragraphType = ctx.get(schemaCtx).nodes.paragraph;
  return new InputRule(CALLOUT_INPUT_RULE_RE, (state, match, start, end) => {
    const type = normalizeCalloutType(match[1]);
    if (!type) return null;
    const fold = normalizeCalloutFold(match[2]);
    const $start = state.doc.resolve(start);
    const blockquoteDepth = $start.depth - 1;
    if (blockquoteDepth < 1) return null;
    const blockquote = $start.node(blockquoteDepth);
    if (blockquote.type.name !== "blockquote") return null;
    if ($start.index(blockquoteDepth) !== 0) return null;
    const firstParagraph = blockquote.firstChild;
    if (!firstParagraph || firstParagraph.type.name !== "paragraph") return null;
    if ($start.parent !== firstParagraph) return null;
    // 触发器只匹配到光标前文本 + 本次输入的空白；本次输入尚未进文档。
    // 直接从文档首段光标前文本量出「文档内已有的标记」长度（Milkdown 的自定义 input-rules
    // 只给 handler 传 4 个参数、没有本次输入文本，不能用 match 长度反推）。
    const $end = state.doc.resolve(end);
    if ($end.parent !== firstParagraph) return null;
    const docPrefix = firstParagraph.textBetween(0, $end.parentOffset);
    const docMarker = CALLOUT_MARKER_PREFIX_RE.exec(docPrefix);
    if (!docMarker) return null;
    const markerLength = docMarker[0].length;
    if (firstParagraph.content.size < markerLength) return null;
    // 标记之后若已有文本/节点（在已有引用行首补 `[!type] `），保留为标题，不能丢内容。
    const remainder = firstParagraph.content.cut(markerLength);
    let hasLineBreak = false;
    remainder.forEach((child) => {
      if (child.type.name === "hardbreak" || (child.isText && /[\r\n]/.test(child.text ?? ""))) hasLineBreak = true;
    });
    // 跨行内容保持原引用不动（返回 null 让空格按普通输入落入文档，用户仍可切源码/用工具栏）。
    if (hasLineBreak) return null;
    const titleContent = remainder.size > 0 ? trimInlineFragmentStart(remainder, state.schema) : null;
    const blockquotePos = $start.before(blockquoteDepth);
    const body: ProseNode[] = [];
    blockquote.forEach((child, _offset, index) => {
      if (index > 0) body.push(child);
    });
    const titleParagraph = paragraphType.create(null, titleContent && titleContent.size > 0 ? titleContent : null);
    const callout = calloutType.create({ type, fold }, [titleParagraph, ...body]);
    const tr = state.tr.replaceWith(blockquotePos, blockquotePos + blockquote.nodeSize, callout);
    tr.setSelection(TextSelection.create(tr.doc, blockquotePos + 2 + titleParagraph.content.size));
    return tr;
  });
});

/* -------------------------------------------------------------------------- */
/* 导出插件数组                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * 交给 `crepe.editor.use(calloutBlock)` 的完整插件集：remark 解析/序列化、callout 节点、
 * 类型徽标装饰、5 个命令与输入规则。建议放在 obsidianSyntax / inlineFormatMarks 之后
 * （`[...obsidianSyntax, ...inlineFormatMarks, ...calloutBlock]`）：本模块对两者都已做顺序兼容，
 * 但 inlineFormatMarks 的 BLOCK_CHILD_PARENTS 尚不含 callout mdast，排在它之后更稳。
 */
export const calloutBlock = [
  ...remarkCalloutBlock,
  ...calloutSchema,
  calloutBadgePlugin,
  insertCalloutCommand,
  setCalloutTypeCommand,
  setCalloutFoldCommand,
  toggleCalloutFoldCommand,
  unwrapCalloutCommand,
  calloutInputRule,
];
