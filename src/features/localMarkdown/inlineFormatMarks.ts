/**
 * 本地 Markdown 行内格式扩展（261229）：文字颜色、字号、背景色、下划线、上标、下标。
 *
 * 设计：
 * - 解析：remark 插件把段落（含标题、列表项、引用、表格单元格、强调内部）里成对的行内
 *   HTML 标签改写为自定义 mdast 节点，经 mark schema 进入 ProseMirror；
 * - 序列化：mark schema 的 toMarkdown 写回自定义 mdast 节点，同一 remark 插件注册的
 *   toMarkdownExtensions handlers 输出 Obsidian 可识别的行内 HTML；
 * - 颜色：只接受可规范化为 #rrggbb / #rrggbbaa 的 CSS 颜色（hex、CSS 命名色、rgb/rgba），
 *   输出永远重新规范化；非法颜色不会被命令写入，也不会被解析成 mark；
 * - 安全：未配对 / 错位 / 带额外属性 / 带额外样式声明的目标标签，以及所有非目标标签，
 *   一律保留为原始 mdast html 节点；空标签也不改写，避免破坏用户原有内容；
 * - preserveSource：读取时保留原语法（如 <font color="red">）；未编辑的块按原文逐字节保留，
 *   只有真正编辑过的块才按 canonical 语法重写。
 *
 * 落盘语法（canonical）：
 *   文字颜色：<span style="color:#rrggbb">text</span>
 *   字号：    <span style="font-size:18px">text</span>（整数 px，8–96；工具栏用 Lakex 12–48 档位，默认 15px 不写标签）
 *   背景色：  <mark style="background-color:#rrggbb">text</mark>
 *   下划线：  <u>text</u>
 *   上标：    <sup>text</sup>
 *   下标：    <sub>text</sub>
 * 输入兼容：<font color="red">、<span style="background-color:#ff0">、<mark style="background-color:#ff0">、
 *   <span style="color:#f00; background-color:#ff0">（一个 span 同时多种声明）、
 *   <span style="color:#f00; font-size:18px">、<span style="font-size:18px"><u>text</u></span>；
 *   同类颜色/字号嵌套时按最内层优先拆分为相邻的 mark（ProseMirror 的 mark 不能同类嵌套）。
 *   字号只接受整数 px（8–96）：em/rem/%/pt 等其它单位与非整数 px 不做转换，保留原始 HTML 节点。
 *
 * 宿主接入：
 *   import { callCommand } from "@milkdown/kit/utils";
 *   import { isMarkActive, getMarkRange } from "@milkdown/kit/prose";
 *   editor.use(inlineFormatMarks); // 或 inlineFormatMarksWithoutKeymap（不带默认键位）
 *   editor.action(callCommand(setTextColorCommand.key, "#FF4D4F"));
 *   editor.action(callCommand(setBackgroundColorCommand.key, "#FFEC3D"));
 *   editor.action(callCommand(setTextColorCommand.key, null)); // 清除文字色
 *   editor.action(callCommand(setFontSizeCommand.key, 20)); // 字号 20px
 *   editor.action(callCommand(clearFontSizeCommand.key)); // 清除字号（回到默认）
 *   editor.action(callCommand(toggleUnderlineCommand.key));
 *   editor.action(callCommand(toggleSuperscriptCommand.key));
 *   editor.action(callCommand(toggleSubscriptCommand.key));
 *   editor.action(callCommand(clearInlineFormatCommand.key)); // 清本扩展 6 种 mark
 * 读取当前状态：isMarkActive(state, textColorSchema.type(ctx))；取当前颜色可对
 *   getMarkRange(state.selection.$from, textColorSchema.type(ctx))?.mark.attrs.color 做规范化。
 *   字号同理读 fontSizeSchema.type(ctx) 的 mark.attrs.size。
 */
import { commandsCtx } from "@milkdown/kit/core";
import { toggleMark } from "@milkdown/kit/prose/commands";
import type { Mark, MarkType } from "@milkdown/kit/prose/model";
import type { Command } from "@milkdown/kit/prose/state";
import type { MarkdownNode, ParserState, SerializerState } from "@milkdown/kit/transformer";
import { $command, $markSchema, $remark, $useKeymap } from "@milkdown/kit/utils";

/** mark id 同时用作 ProseMirror mark 类型名与自定义 mdast 节点类型名。 */
export const INLINE_MARK_IDS = {
  backgroundColor: "inline_background_color",
  textColor: "inline_text_color",
  fontSize: "inline_font_size",
  underline: "inline_underline",
  superscript: "inline_superscript",
  subscript: "inline_subscript",
} as const;

export type InlineMarkId = (typeof INLINE_MARK_IDS)[keyof typeof INLINE_MARK_IDS];

/** 外层 → 内层顺序；同时是序列化嵌套顺序与 DOM 包装顺序（小的在外）。 */
const MARK_ORDER: readonly InlineMarkId[] = [
  INLINE_MARK_IDS.backgroundColor,
  INLINE_MARK_IDS.textColor,
  INLINE_MARK_IDS.fontSize,
  INLINE_MARK_IDS.underline,
  INLINE_MARK_IDS.superscript,
  INLINE_MARK_IDS.subscript,
];

/**
 * 串行化时的 mark 优先级：必须低于内置 strong/emphasis/strike_through/link 的 50，
 * 这样 Markdown 标记（**、*、~~、[]()）始终落在外层，HTML 标签落在内层
 * （如 <span style="color:#ff0000">**粗体**</span>），不会因标签里的 "<" 触发
 * mdast-util-to-markdown 的 attention 字符转义；同时低于 inlineCode 的 100，
 * 保证颜色能包住行内代码而不是落到代码字面量里。
 */
const MARK_PRIORITY: Record<InlineMarkId, number> = {
  [INLINE_MARK_IDS.backgroundColor]: 30,
  [INLINE_MARK_IDS.textColor]: 35,
  [INLINE_MARK_IDS.fontSize]: 38,
  [INLINE_MARK_IDS.underline]: 40,
  [INLINE_MARK_IDS.superscript]: 45,
  [INLINE_MARK_IDS.subscript]: 45,
};

/* -------------------------------------------------------------------------- */
/* 颜色                                                                        */
/* -------------------------------------------------------------------------- */

/** CSS 命名色（不含 transparent / currentcolor）。输入解析用，输出统一为 hex。 */
const NAMED_COLORS: Readonly<Record<string, string>> = {
  aliceblue: "#f0f8ff", antiquewhite: "#faebd7", aqua: "#00ffff", aquamarine: "#7fffd4",
  azure: "#f0ffff", beige: "#f5f5dc", bisque: "#ffe4c4", black: "#000000",
  blanchedalmond: "#ffebcd", blue: "#0000ff", blueviolet: "#8a2be2", brown: "#a52a2a",
  burlywood: "#deb887", cadetblue: "#5f9ea0", chartreuse: "#7fff00", chocolate: "#d2691e",
  coral: "#ff7f50", cornflowerblue: "#6495ed", cornsilk: "#fff8dc", crimson: "#dc143c",
  cyan: "#00ffff", darkblue: "#00008b", darkcyan: "#008b8b", darkgoldenrod: "#b8860b",
  darkgray: "#a9a9a9", darkgreen: "#006400", darkgrey: "#a9a9a9", darkkhaki: "#bdb76b",
  darkmagenta: "#8b008b", darkolivegreen: "#556b2f", darkorange: "#ff8c00", darkorchid: "#9932cc",
  darkred: "#8b0000", darksalmon: "#e9967a", darkseagreen: "#8fbc8f", darkslateblue: "#483d8b",
  darkslategray: "#2f4f4f", darkslategrey: "#2f4f4f", darkturquoise: "#00ced1", darkviolet: "#9400d3",
  deeppink: "#ff1493", deepskyblue: "#00bfff", dimgray: "#696969", dimgrey: "#696969",
  dodgerblue: "#1e90ff", firebrick: "#b22222", floralwhite: "#fffaf0", forestgreen: "#228b22",
  fuchsia: "#ff00ff", gainsboro: "#dcdcdc", ghostwhite: "#f8f8ff", gold: "#ffd700",
  goldenrod: "#daa520", gray: "#808080", green: "#008000", greenyellow: "#adff2f",
  grey: "#808080", honeydew: "#f0fff0", hotpink: "#ff69b4", indianred: "#cd5c5c",
  indigo: "#4b0082", ivory: "#fffff0", khaki: "#f0e68c", lavender: "#e6e6fa",
  lavenderblush: "#fff0f5", lawngreen: "#7cfc00", lemonchiffon: "#fffacd", lightblue: "#add8e6",
  lightcoral: "#f08080", lightcyan: "#e0ffff", lightgoldenrodyellow: "#fafad2", lightgray: "#d3d3d3",
  lightgreen: "#90ee90", lightgrey: "#d3d3d3", lightpink: "#ffb6c1", lightsalmon: "#ffa07a",
  lightseagreen: "#20b2aa", lightskyblue: "#87cefa", lightslategray: "#778899", lightslategrey: "#778899",
  lightsteelblue: "#b0c4de", lightyellow: "#ffffe0", lime: "#00ff00", limegreen: "#32cd32",
  linen: "#faf0e6", magenta: "#ff00ff", maroon: "#800000", mediumaquamarine: "#66cdaa",
  mediumblue: "#0000cd", mediumorchid: "#ba55d3", mediumpurple: "#9370db", mediumseagreen: "#3cb371",
  mediumslateblue: "#7b68ee", mediumspringgreen: "#00fa9a", mediumturquoise: "#48d1cc", mediumvioletred: "#c71585",
  midnightblue: "#191970", mintcream: "#f5fffa", mistyrose: "#ffe4e1", moccasin: "#ffe4b5",
  navajowhite: "#ffdead", navy: "#000080", oldlace: "#fdf5e6", olive: "#808000",
  olivedrab: "#6b8e23", orange: "#ffa500", orangered: "#ff4500", orchid: "#da70d6",
  palegoldenrod: "#eee8aa", palegreen: "#98fb98", paleturquoise: "#afeeee", palevioletred: "#db7093",
  papayawhip: "#ffefd5", peachpuff: "#ffdab9", peru: "#cd853f", pink: "#ffc0cb",
  plum: "#dda0dd", powderblue: "#b0e0e6", purple: "#800080", rebeccapurple: "#663399",
  red: "#ff0000", rosybrown: "#bc8f8f", royalblue: "#4169e1", saddlebrown: "#8b4513",
  salmon: "#fa8072", sandybrown: "#f4a460", seagreen: "#2e8b57", seashell: "#fff5ee",
  sienna: "#a0522d", silver: "#c0c0c0", skyblue: "#87ceeb", slateblue: "#6a5acd",
  slategray: "#708090", slategrey: "#708090", snow: "#fffafa", springgreen: "#00ff7f",
  steelblue: "#4682b4", tan: "#d2b48c", teal: "#008080", thistle: "#d8bfd8",
  tomato: "#ff6347", turquoise: "#40e0d0", violet: "#ee82ee", wheat: "#f5deb3",
  white: "#ffffff", whitesmoke: "#f5f5f5", yellow: "#ffff00", yellowgreen: "#9acd32",
};

function hexByteToHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
}

function canonicalHex(r: number, g: number, b: number, a: number): string {
  const base = "#" + hexByteToHex(r) + hexByteToHex(g) + hexByteToHex(b);
  return a >= 255 ? base : base + hexByteToHex(a);
}

function normalizeInlineHex(hex: string): string | null {
  const lower = hex.toLowerCase();
  const rgb = lower.slice(0, 6);
  const alpha = lower.length === 8 ? lower.slice(6) : "ff";
  return alpha === "ff" ? "#" + rgb : "#" + rgb + alpha;
}

/**
 * 把颜色规范化为 Obsidian / CSS 都认的 lowercase hex：
 * - #RGB、#RGBA、#RRGGBB、#RRGGBBAA；不透明 alpha 会省略；
 * - CSS 命名色（含 grey/gray 等全部标准名）；
 * - rgb(r, g, b) / rgba(r, g, b, a)（浏览器 CSSOM 读取内联 style 时返回这种形式）。
 * 其他任何值（var()/url()/!important/带分号的多余声明等）返回 null，不会进入输出。
 */
export function normalizeInlineColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;

  if (raw.startsWith("#")) {
    const hex = raw.slice(1);
    if (!/^[0-9a-fA-F]+$/.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      const expanded = hex.split("").map((ch) => ch + ch).join("");
      return normalizeInlineHex(expanded);
    }
    if (hex.length === 6 || hex.length === 8) return normalizeInlineHex(hex);
    return null;
  }

  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/i.exec(raw);
  if (rgb) {
    const r = Number(rgb[1]);
    const g = Number(rgb[2]);
    const b = Number(rgb[3]);
    if (r > 255 || g > 255 || b > 255) return null;
    let alpha = 255;
    if (rgb[4] !== undefined) {
      const parsed = Number(rgb[4]);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) return null;
      alpha = parsed * 255;
    }
    return canonicalHex(r, g, b, alpha);
  }

  return NAMED_COLORS[raw.toLowerCase()] ?? null;
}

/** 该值能否作为行内颜色写入文档（规范化后非空）。 */
export function isValidInlineColor(value: unknown): boolean {
  return normalizeInlineColor(value) !== null;
}

/* -------------------------------------------------------------------------- */
/* 字号                                                                        */
/* -------------------------------------------------------------------------- */

export const INLINE_FONT_SIZE_MIN = 8;
export const INLINE_FONT_SIZE_MAX = 96;
const INLINE_FONT_SIZE_PX = /^(\d{1,3})px$/i;

/**
 * 把字号规范化为「整数 px」：接受 18 / "18" / "18px" / "18 PX"，范围 8–96；
 * 其它单位（em/rem/%/pt）、小数、0、负数、CSS 表达式一律返回 null（保留原始 HTML，不进入 mark）。
 */
export function normalizeInlineFontSize(value: unknown): string | null {
  const raw = typeof value === "number"
    ? Number.isInteger(value) ? `${value}px` : ""
    : typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!raw) return null;
  const match = INLINE_FONT_SIZE_PX.exec(raw);
  if (!match) return null;
  const px = Number(match[1]);
  if (!Number.isInteger(px) || px < INLINE_FONT_SIZE_MIN || px > INLINE_FONT_SIZE_MAX) return null;
  return `${px}px`;
}

/** 该值能否作为行内字号写入文档（规范化后非空）。 */
export function isValidInlineFontSize(value: unknown): boolean {
  return normalizeInlineFontSize(value) !== null;
}

/* -------------------------------------------------------------------------- */
/* 行内 HTML 标签解析（严格；非目标一律返回 null 并保留原始 html 节点）          */
/* -------------------------------------------------------------------------- */

type TargetTagName = "span" | "mark" | "font" | "u" | "sup" | "sub";
const TARGET_TAG_NAMES: ReadonlySet<string> = new Set<TargetTagName>(["span", "mark", "font", "u", "sup", "sub"]);

interface ParsedTag {
  readonly closing: boolean;
  readonly selfClosing: boolean;
  readonly name: string;
  readonly attrs: ReadonlyMap<string, string | null>;
  readonly duplicateAttrs: boolean;
}

interface InlineStyleColors {
  color?: string;
  backgroundColor?: string;
  fontSize?: string;
}

/** 解析只由 color / background-color / font-size 声明组成的 style；有其它声明或非法值则整体放弃。 */
function parseInlineStyle(style: string): InlineStyleColors | null {
  const colors: InlineStyleColors = {};
  for (const part of style.split(";")) {
    const declaration = part.trim();
    if (!declaration) continue;
    const colon = declaration.indexOf(":");
    if (colon < 0) return null;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    if (property === "color" || property === "background-color") {
      const color = normalizeInlineColor(declaration.slice(colon + 1));
      if (!color) return null;
      if (property === "color") colors.color = color;
      else colors.backgroundColor = color;
    } else if (property === "font-size") {
      const size = normalizeInlineFontSize(declaration.slice(colon + 1));
      if (!size) return null;
      colors.fontSize = size;
    } else {
      return null;
    }
  }
  return colors.color || colors.backgroundColor || colors.fontSize ? colors : null;
}

/** 只有一个完整 HTML 标签（无包围文本）时返回解析结果；注释/声明/多标签/畸形返回 null。 */
function parseSingleHtmlTag(raw: string): ParsedTag | null {
  if (raw.length < 3 || raw[0] !== "<" || raw[raw.length - 1] !== ">") return null;
  let index = 1;
  let closing = false;
  if (raw[index] === "/") {
    closing = true;
    index++;
  }
  const nameStart = index;
  while (index < raw.length && /[A-Za-z0-9-]/.test(raw[index]!)) index++;
  const name = raw.slice(nameStart, index);
  if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(name)) return null;

  if (closing) {
    if (raw.slice(index, raw.length - 1).trim() !== "") return null;
    return { closing: true, selfClosing: false, name: name.toLowerCase(), attrs: new Map(), duplicateAttrs: false };
  }

  const attrs = new Map<string, string | null>();
  let duplicateAttrs = false;
  let selfClosing = false;
  let ended = false;
  while (index < raw.length) {
    while (index < raw.length && /\s/.test(raw[index]!)) index++;
    if (index >= raw.length) break;
    if (raw[index] === ">") {
      ended = true;
      index++;
      break;
    }
    if (raw[index] === "/" && raw[index + 1] === ">") {
      selfClosing = true;
      ended = true;
      index += 2;
      break;
    }
    const attrStart = index;
    while (index < raw.length && !/[\s"'=<>\x60/]/.test(raw[index]!)) index++;
    if (index === attrStart) return null;
    const attrName = raw.slice(attrStart, index).toLowerCase();
    while (index < raw.length && /\s/.test(raw[index]!)) index++;
    let value: string | null = null;
    if (raw[index] === "=") {
      index++;
      while (index < raw.length && /\s/.test(raw[index]!)) index++;
      if (index >= raw.length) return null;
      if (raw[index] === '"' || raw[index] === "'") {
        const quote = raw[index]!;
        index++;
        const valueStart = index;
        while (index < raw.length && raw[index] !== quote) index++;
        if (index >= raw.length) return null;
        value = raw.slice(valueStart, index);
        index++;
      } else {
        const valueStart = index;
        while (index < raw.length && !/[\s>]/.test(raw[index]!)) index++;
        value = raw.slice(valueStart, index);
        if (!value) return null;
      }
    }
    if (attrs.has(attrName)) duplicateAttrs = true;
    attrs.set(attrName, value);
  }
  if (!ended || index !== raw.length) return null;
  return { closing: false, selfClosing, name: name.toLowerCase(), attrs, duplicateAttrs };
}

/* -------------------------------------------------------------------------- */
/* mdast：收集颜色标记并配对成 wrapper 节点                                     */
/* -------------------------------------------------------------------------- */

interface TextColorMark {
  readonly type: typeof INLINE_MARK_IDS.textColor;
  readonly color: string;
}
interface BackgroundColorMark {
  readonly type: typeof INLINE_MARK_IDS.backgroundColor;
  readonly color: string;
}
interface FontSizeMark {
  readonly type: typeof INLINE_MARK_IDS.fontSize;
  readonly size: string;
}
interface PlainMark {
  readonly type:
    | typeof INLINE_MARK_IDS.underline
    | typeof INLINE_MARK_IDS.superscript
    | typeof INLINE_MARK_IDS.subscript;
}
type ParsedMark = TextColorMark | BackgroundColorMark | FontSizeMark | PlainMark;

interface OpenTarget {
  readonly family: TargetTagName;
  readonly marks: readonly ParsedMark[];
}
interface CloseTarget {
  readonly family: TargetTagName;
}

function marksOfColors(colors: InlineStyleColors): ParsedMark[] {
  const marks: ParsedMark[] = [];
  if (colors.backgroundColor) marks.push({ type: INLINE_MARK_IDS.backgroundColor, color: colors.backgroundColor });
  if (colors.color) marks.push({ type: INLINE_MARK_IDS.textColor, color: colors.color });
  if (colors.fontSize) marks.push({ type: INLINE_MARK_IDS.fontSize, size: colors.fontSize });
  return marks;
}

function classifyOpenTag(tag: ParsedTag): OpenTarget | null {
  if (tag.closing || tag.selfClosing || tag.duplicateAttrs) return null;
  switch (tag.name) {
    case "span":
    case "mark": {
      if (tag.attrs.size !== 1) return null;
      const style = tag.attrs.get("style");
      if (typeof style !== "string") return null;
      const colors = parseInlineStyle(style);
      if (!colors) return null;
      return { family: tag.name, marks: marksOfColors(colors) };
    }
    case "font": {
      if (tag.attrs.size !== 1) return null;
      const color = normalizeInlineColor(tag.attrs.get("color"));
      if (!color) return null;
      return { family: "font", marks: [{ type: INLINE_MARK_IDS.textColor, color }] };
    }
    case "u":
      return tag.attrs.size === 0 ? { family: "u", marks: [{ type: INLINE_MARK_IDS.underline }] } : null;
    case "sup":
      return tag.attrs.size === 0 ? { family: "sup", marks: [{ type: INLINE_MARK_IDS.superscript }] } : null;
    case "sub":
      return tag.attrs.size === 0 ? { family: "sub", marks: [{ type: INLINE_MARK_IDS.subscript }] } : null;
    default:
      return null;
  }
}

function classifyCloseTag(tag: ParsedTag): CloseTarget | null {
  if (!tag.closing || tag.duplicateAttrs) return null;
  if (!TARGET_TAG_NAMES.has(tag.name)) return null;
  return { family: tag.name as TargetTagName };
}

function isScriptMark(mark: ParsedMark): boolean {
  return mark.type === INLINE_MARK_IDS.superscript || mark.type === INLINE_MARK_IDS.subscript;
}

function marksConflict(a: ParsedMark, b: ParsedMark): boolean {
  if (a.type === b.type) return true;
  return isScriptMark(a) && isScriptMark(b);
}

/**
 * 把当前打开的目标标签栈解析成「生效 mark 列表」：
 * - 同类 mark 内层覆盖外层；
 * - sup / sub 互斥，内层覆盖外层；
 * - 按 MARK_ORDER 排序，保证嵌套顺序稳定。
 */
function resolveEffectiveMarks(frames: readonly (readonly ParsedMark[])[]): ParsedMark[] {
  const active: ParsedMark[] = [];
  for (const frame of frames) {
    for (const mark of frame) {
      for (let i = active.length - 1; i >= 0; i--) {
        if (marksConflict(active[i]!, mark)) active.splice(i, 1);
      }
      active.push(mark);
    }
  }
  active.sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
  return active;
}

function markKey(mark: ParsedMark): string {
  if ("color" in mark) return mark.type + ":" + mark.color;
  if ("size" in mark) return mark.type + ":" + mark.size;
  return mark.type;
}

interface MdastNode {
  type: string;
  value?: string;
  color?: unknown;
  children?: MdastNode[];
  position?: unknown;
  [key: string]: unknown;
}

interface MarkAtom {
  readonly node: MdastNode;
  readonly marks: readonly ParsedMark[];
}

/**
 * 仅处理「兄弟节点之间」的成对标签：把单个 html 标签节点分类为 open / close / 普通节点。
 * 配对失败的标签保持普通 html 节点（原样保留）；非目标节点保持不变。
 */
function transformChildren(children: MdastNode[]): MdastNode[] {
  const opens = new Map<number, OpenTarget>();
  const closes = new Map<number, CloseTarget>();
  const frameByOpen = new Map<number, ParsedMark[]>();

  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    if (child.type !== "html" || typeof child.value !== "string") continue;
    const tag = parseSingleHtmlTag(child.value);
    if (!tag) continue;
    if (tag.closing) {
      const close = classifyCloseTag(tag);
      if (close) closes.set(i, close);
    } else if (!tag.selfClosing) {
      const open = classifyOpenTag(tag);
      if (open) opens.set(i, open);
    }
  }
  if (opens.size === 0 && closes.size === 0) return children;

  const openStack: number[] = [];
  const pairOfOpen = new Map<number, number>();
  const pairOfClose = new Map<number, number>();
  for (let i = 0; i < children.length; i++) {
    if (opens.has(i)) {
      openStack.push(i);
      continue;
    }
    const close = closes.get(i);
    if (!close) continue;
    const top = openStack[openStack.length - 1];
    const topOpen = top === undefined ? undefined : opens.get(top);
    if (top !== undefined && topOpen && topOpen.family === close.family) {
      openStack.pop();
      pairOfOpen.set(top, i);
      pairOfClose.set(i, top);
    }
  }
  if (pairOfOpen.size === 0) return children;

  const activeFrames: ParsedMark[][] = [];
  const atoms: MarkAtom[] = [];
  for (let i = 0; i < children.length; i++) {
    const open = opens.get(i);
    if (open && pairOfOpen.has(i)) {
      const frame = [...open.marks];
      frameByOpen.set(i, frame);
      activeFrames.push(frame);
      continue;
    }
    if (closes.has(i) && pairOfClose.has(i)) {
      const openIndex = pairOfClose.get(i)!;
      const frame = frameByOpen.get(openIndex);
      if (frame) {
        const at = activeFrames.lastIndexOf(frame);
        if (at >= 0) activeFrames.splice(at, 1);
        frameByOpen.delete(openIndex);
      }
      continue;
    }
    atoms.push({ node: children[i]!, marks: resolveEffectiveMarks(activeFrames) });
  }
  if (atoms.length === 0) return children;

  const result: MdastNode[] = [];
  const wrappers: Array<{ mark: ParsedMark; node: MdastNode }> = [];
  const append = (node: MdastNode) => {
    if (wrappers.length === 0) result.push(node);
    else wrappers[wrappers.length - 1]!.node.children!.push(node);
  };

  for (const atom of atoms) {
    let keep = 0;
    while (
      keep < wrappers.length &&
      keep < atom.marks.length &&
      markKey(wrappers[keep]!.mark) === markKey(atom.marks[keep]!)
    ) {
      keep++;
    }
    wrappers.length = keep;
    for (let m = keep; m < atom.marks.length; m++) {
      const mark = atom.marks[m]!;
      const wrapper: MdastNode =
        "color" in mark
          ? { type: mark.type, color: mark.color, children: [] }
          : "size" in mark
            ? { type: mark.type, size: mark.size, children: [] }
            : { type: mark.type, children: [] };
      append(wrapper);
      wrappers.push({ mark, node: wrapper });
    }
    append(atom.node);
  }
  return result;
}

/** 块级容器（其直接子节点是块而不是行内内容）不参与兄弟层配对，只递归处理内部。 */
const BLOCK_CHILD_PARENTS: ReadonlySet<string> = new Set([
  "root",
  "blockquote",
  "list",
  "listItem",
  "footnoteDefinition",
  "table",
  "tableRow",
]);

function transformInlineFormatTree(node: MdastNode): void {
  const children = node.children;
  if (!Array.isArray(children)) return;
  for (const child of children) transformInlineFormatTree(child);
  if (BLOCK_CHILD_PARENTS.has(node.type)) return;
  const next = transformChildren(children);
  if (next !== children) node.children = next;
}


/* -------------------------------------------------------------------------- */
/* 序列化：自定义 mdast 节点 → 行内 HTML                                        */
/* -------------------------------------------------------------------------- */

interface SerializerInfo {
  before?: string;
  after?: string;
  [key: string]: unknown;
}

interface MarkdownSerializerStateLike {
  containerPhrasing(node: MdastNode, info: SerializerInfo): string;
}

type InlineMarkHandler = ((
  node: MdastNode,
  parent: unknown,
  state: MarkdownSerializerStateLike,
  info: SerializerInfo
) => string) & { peek?: () => string };

function markTags(node: MdastNode): { open: string; close: string } | null {
  switch (node.type) {
    case INLINE_MARK_IDS.textColor: {
      const color = normalizeInlineColor(node.color);
      return color ? { open: '<span style="color:' + color + '">', close: "</span>" } : null;
    }
    case INLINE_MARK_IDS.fontSize: {
      const size = normalizeInlineFontSize(node.size);
      return size ? { open: '<span style="font-size:' + size + '">', close: "</span>" } : null;
    }
    case INLINE_MARK_IDS.backgroundColor: {
      const color = normalizeInlineColor(node.color);
      return color ? { open: '<mark style="background-color:' + color + '">', close: "</mark>" } : null;
    }
    case INLINE_MARK_IDS.underline:
      return { open: "<u>", close: "</u>" };
    case INLINE_MARK_IDS.superscript:
      return { open: "<sup>", close: "</sup>" };
    case INLINE_MARK_IDS.subscript:
      return { open: "<sub>", close: "</sub>" };
    default:
      return null;
  }
}

const handleInlineMark: InlineMarkHandler = (node, _parent, state, info) => {
  if (!Array.isArray(node.children) || node.children.length === 0) return "";
  const tag = markTags(node);
  if (!tag) return state.containerPhrasing(node, info);
  const inner = state.containerPhrasing(node, { ...info, before: tag.open, after: tag.close });
  return tag.open + inner + tag.close;
};
// mdast-util-to-markdown 在计算相邻节点边界（attention flanking 等）时会读 handler.peek。
handleInlineMark.peek = () => "<";

const inlineMarkdownHandlers: Record<string, InlineMarkHandler> = {
  [INLINE_MARK_IDS.textColor]: handleInlineMark,
  [INLINE_MARK_IDS.fontSize]: handleInlineMark,
  [INLINE_MARK_IDS.backgroundColor]: handleInlineMark,
  [INLINE_MARK_IDS.underline]: handleInlineMark,
  [INLINE_MARK_IDS.superscript]: handleInlineMark,
  [INLINE_MARK_IDS.subscript]: handleInlineMark,
};

/* -------------------------------------------------------------------------- */
/* remark 插件                                                                 */
/* -------------------------------------------------------------------------- */

export const inlineFormatRemark = $remark("inlineFormatMarks", () =>
  (function inlineFormatMarks(this: unknown) {
    const data = (this as { data?: () => { toMarkdownExtensions?: unknown[] } }).data?.();
    if (data) {
      data.toMarkdownExtensions ??= [];
      data.toMarkdownExtensions.push({ handlers: inlineMarkdownHandlers });
    }
    return (tree: MdastNode) => {
      transformInlineFormatTree(tree);
    };
  }) as never
);

/* -------------------------------------------------------------------------- */
/* mark schemas                                                                */
/* -------------------------------------------------------------------------- */

function parseColorMarkdown(state: ParserState, node: MarkdownNode, markType: MarkType): void {
  const children = (node.children ?? []) as MarkdownNode[];
  const color = normalizeInlineColor(node.color);
  // 同类嵌套已由 remark 转换拆平；这里再做一次防御，避免覆盖外层 mark 后无法恢复。
  if (!color || state.hasMark(markType)) {
    state.next(children);
    return;
  }
  state.openMark(markType, { color });
  state.next(children);
  state.closeMark(markType);
}

function parsePlainMarkdown(state: ParserState, node: MarkdownNode, markType: MarkType): void {
  const children = (node.children ?? []) as MarkdownNode[];
  if (state.hasMark(markType)) {
    state.next(children);
    return;
  }
  state.openMark(markType);
  state.next(children);
  state.closeMark(markType);
}

function parseFontSizeMarkdown(state: ParserState, node: MarkdownNode, markType: MarkType): void {
  const children = (node.children ?? []) as MarkdownNode[];
  const size = normalizeInlineFontSize(node.size);
  if (!size || state.hasMark(markType)) {
    state.next(children);
    return;
  }
  state.openMark(markType, { size });
  state.next(children);
  state.closeMark(markType);
}

function serializeColorMark(state: SerializerState, mark: Mark, type: InlineMarkId): void {
  const color = normalizeInlineColor(mark.attrs.color);
  // 非法颜色绝不写进 Markdown；退化为只输出子内容。
  if (!color) return;
  state.withMark(mark, type, undefined, { color });
}

function serializePlainMark(state: SerializerState, mark: Mark, type: InlineMarkId): void {
  state.withMark(mark, type);
}

function serializeFontSizeMark(state: SerializerState, mark: Mark, type: InlineMarkId): void {
  const size = normalizeInlineFontSize(mark.attrs.size);
  // 非法字号绝不写进 Markdown；退化为只输出子内容。
  if (!size) return;
  state.withMark(mark, type, undefined, { size });
}

function parseSpanColor(dom: unknown, key: keyof InlineStyleColors): { color: string } | false {
  if (typeof dom === "string" || !dom || typeof dom !== "object") return false;
  const element = dom as { getAttribute?: (name: string) => string | null };
  const style = element.getAttribute?.("style");
  const colors = style ? parseInlineStyle(style) : null;
  const color = colors?.[key];
  return color ? { color } : false;
}

export const backgroundColorSchema = $markSchema(INLINE_MARK_IDS.backgroundColor, () => ({
  priority: MARK_PRIORITY[INLINE_MARK_IDS.backgroundColor],
  attrs: { color: { default: "" } },
  parseDOM: [
    {
      // 只认 span[style]（避开 obsidianSyntax 的 highlight mark 认领 <mark>，避免粘贴时双重加 mark）。
      tag: "span[style]",
      getAttrs: (dom) => parseSpanColor(dom, "backgroundColor"),
    },
  ],
  toDOM: (mark) => {
    const color = normalizeInlineColor(mark.attrs.color);
    // 用 span 而不是 mark：编辑器内复制/粘贴时不会与 obsidianSyntax 的 <mark> → highlight 冲突。
    return color
      ? ["span", { class: "mdstudio-inline-background-color", style: "background-color:" + color }, 0]
      : ["span", 0];
  },
  parseMarkdown: {
    match: (node) => node.type === INLINE_MARK_IDS.backgroundColor,
    runner: (state, node, markType) => parseColorMarkdown(state, node, markType),
  },
  toMarkdown: {
    match: (mark) => mark.type.name === INLINE_MARK_IDS.backgroundColor,
    runner: (state, mark) => serializeColorMark(state, mark, INLINE_MARK_IDS.backgroundColor),
  },
}));

export const textColorSchema = $markSchema(INLINE_MARK_IDS.textColor, () => ({
  priority: MARK_PRIORITY[INLINE_MARK_IDS.textColor],
  attrs: { color: { default: "" } },
  parseDOM: [
    {
      // 浏览器 CSSOM 通常把内联颜色规范成 rgb()/rgba()，normalizeInlineColor 同时兼容 hex 与 rgb()。
      style: "color",
      getAttrs: (value) => {
        const color = normalizeInlineColor(value);
        return color ? { color } : false;
      },
    },
    {
      tag: "font[color]",
      getAttrs: (dom) => {
        if (typeof dom === "string") return false;
        const color = normalizeInlineColor(dom.getAttribute("color"));
        return color ? { color } : false;
      },
    },
  ],
  toDOM: (mark) => {
    const color = normalizeInlineColor(mark.attrs.color);
    return color
      ? ["span", { class: "mdstudio-inline-text-color", style: "color:" + color }, 0]
      : ["span", 0];
  },
  parseMarkdown: {
    match: (node) => node.type === INLINE_MARK_IDS.textColor,
    runner: (state, node, markType) => parseColorMarkdown(state, node, markType),
  },
  toMarkdown: {
    match: (mark) => mark.type.name === INLINE_MARK_IDS.textColor,
    runner: (state, mark) => serializeColorMark(state, mark, INLINE_MARK_IDS.textColor),
  },
}));

export const fontSizeSchema = $markSchema(INLINE_MARK_IDS.fontSize, () => ({
  priority: MARK_PRIORITY[INLINE_MARK_IDS.fontSize],
  attrs: { size: { default: "" } },
  parseDOM: [
    {
      // 浏览器 CSSOM 把内联 font-size 规范成 px 字符串；normalizeInlineFontSize 做范围与整数校验。
      style: "font-size",
      getAttrs: (value) => {
        const size = normalizeInlineFontSize(value);
        return size ? { size } : false;
      },
    },
    {
      // 兼容从其它 HTML/页面粘贴进来的 span（style 里同时带 color/background 等其它声明时也能识别字号）。
      tag: "span[style]",
      getAttrs: (dom) => {
        if (typeof dom === "string" || !dom || typeof dom !== "object") return false;
        const style = (dom as { getAttribute?: (name: string) => string | null }).getAttribute?.("style");
        if (!style) return false;
        const match = /(?:^|;)\s*font-size\s*:\s*([^;]+)/i.exec(style);
        const size = match ? normalizeInlineFontSize(match[1]) : null;
        return size ? { size } : false;
      },
    },
  ],
  toDOM: (mark) => {
    const size = normalizeInlineFontSize(mark.attrs.size);
    return size
      ? ["span", { class: "mdstudio-inline-font-size", style: "font-size:" + size }, 0]
      : ["span", 0];
  },
  parseMarkdown: {
    match: (node) => node.type === INLINE_MARK_IDS.fontSize,
    runner: (state, node, markType) => parseFontSizeMarkdown(state, node, markType),
  },
  toMarkdown: {
    match: (mark) => mark.type.name === INLINE_MARK_IDS.fontSize,
    runner: (state, mark) => serializeFontSizeMark(state, mark, INLINE_MARK_IDS.fontSize),
  },
}));

export const underlineSchema = $markSchema(INLINE_MARK_IDS.underline, () => ({
  priority: MARK_PRIORITY[INLINE_MARK_IDS.underline],
  parseDOM: [{ tag: "u" }],
  toDOM: () => ["u", { class: "mdstudio-inline-underline" }, 0],
  parseMarkdown: {
    match: (node) => node.type === INLINE_MARK_IDS.underline,
    runner: (state, node, markType) => parsePlainMarkdown(state, node, markType),
  },
  toMarkdown: {
    match: (mark) => mark.type.name === INLINE_MARK_IDS.underline,
    runner: (state, mark) => serializePlainMark(state, mark, INLINE_MARK_IDS.underline),
  },
}));

export const superscriptSchema = $markSchema(INLINE_MARK_IDS.superscript, () => ({
  priority: MARK_PRIORITY[INLINE_MARK_IDS.superscript],
  excludes: INLINE_MARK_IDS.subscript + " " + INLINE_MARK_IDS.superscript,
  inclusive: false,
  parseDOM: [{ tag: "sup" }],
  toDOM: () => ["sup", { class: "mdstudio-inline-superscript" }, 0],
  parseMarkdown: {
    match: (node) => node.type === INLINE_MARK_IDS.superscript,
    runner: (state, node, markType) => parsePlainMarkdown(state, node, markType),
  },
  toMarkdown: {
    match: (mark) => mark.type.name === INLINE_MARK_IDS.superscript,
    runner: (state, mark) => serializePlainMark(state, mark, INLINE_MARK_IDS.superscript),
  },
}));

export const subscriptSchema = $markSchema(INLINE_MARK_IDS.subscript, () => ({
  priority: MARK_PRIORITY[INLINE_MARK_IDS.subscript],
  excludes: INLINE_MARK_IDS.superscript + " " + INLINE_MARK_IDS.subscript,
  inclusive: false,
  parseDOM: [{ tag: "sub" }],
  toDOM: () => ["sub", { class: "mdstudio-inline-subscript" }, 0],
  parseMarkdown: {
    match: (node) => node.type === INLINE_MARK_IDS.subscript,
    runner: (state, node, markType) => parsePlainMarkdown(state, node, markType),
  },
  toMarkdown: {
    match: (mark) => mark.type.name === INLINE_MARK_IDS.subscript,
    runner: (state, mark) => serializePlainMark(state, mark, INLINE_MARK_IDS.subscript),
  },
}));

/* -------------------------------------------------------------------------- */
/* 命令                                                                        */
/* -------------------------------------------------------------------------- */

function colorCommand(markType: MarkType, payload: string | null | undefined): Command {
  return (state, dispatch) => {
    const clearing = payload == null;
    let attrs: { color: string } | null = null;
    if (!clearing) {
      const color = normalizeInlineColor(payload);
      if (!color) return false;
      attrs = { color };
    }
    const { selection, tr } = state;
    if (selection.empty) {
      if (!selection.$from.parent.type.allowsMarkType(markType)) return false;
      if (!dispatch) return true;
      if (attrs) tr.addStoredMark(markType.create(attrs));
      else tr.removeStoredMark(markType);
      dispatch(tr);
      return true;
    }
    if (attrs) {
      for (const range of selection.ranges) {
        tr.addMark(range.$from.pos, range.$to.pos, markType.create(attrs));
      }
      dispatch?.(tr.scrollIntoView());
      return true;
    }
    let changed = false;
    for (const range of selection.ranges) {
      if (state.doc.rangeHasMark(range.$from.pos, range.$to.pos, markType)) {
        tr.removeMark(range.$from.pos, range.$to.pos, markType);
        changed = true;
      }
    }
    if (changed) dispatch?.(tr.scrollIntoView());
    return true;
  };
}

/** 设置文字颜色；payload 为 null/undefined 时清除。非法颜色返回 false 且不改文档。 */
export const setTextColorCommand = $command<string | null, "SetInlineTextColor">("SetInlineTextColor", (ctx) => (color) =>
  colorCommand(textColorSchema.type(ctx), color)
);

/** 设置背景色；payload 为 null/undefined 时清除。非法颜色返回 false 且不改文档。 */
export const setBackgroundColorCommand = $command<string | null, "SetInlineBackgroundColor">("SetInlineBackgroundColor", (ctx) => (color) =>
  colorCommand(backgroundColorSchema.type(ctx), color)
);

/** 清除文字颜色（无 payload）。 */
export const clearTextColorCommand = $command("ClearInlineTextColor", (ctx) => () =>
  colorCommand(textColorSchema.type(ctx), null)
);

/** 清除背景色（无 payload）。 */
export const clearBackgroundColorCommand = $command("ClearInlineBackgroundColor", (ctx) => () =>
  colorCommand(backgroundColorSchema.type(ctx), null)
);

function fontSizeCommand(markType: MarkType, payload: string | number | null | undefined): Command {
  return (state, dispatch) => {
    const clearing = payload == null;
    let attrs: { size: string } | null = null;
    if (!clearing) {
      const size = normalizeInlineFontSize(payload);
      if (!size) return false;
      attrs = { size };
    }
    const { selection, tr } = state;
    if (selection.empty) {
      if (!selection.$from.parent.type.allowsMarkType(markType)) return false;
      if (!dispatch) return true;
      if (attrs) tr.addStoredMark(markType.create(attrs));
      else tr.removeStoredMark(markType);
      dispatch(tr);
      return true;
    }
    if (attrs) {
      for (const range of selection.ranges) {
        tr.addMark(range.$from.pos, range.$to.pos, markType.create(attrs));
      }
      dispatch?.(tr.scrollIntoView());
      return true;
    }
    let changed = false;
    for (const range of selection.ranges) {
      if (state.doc.rangeHasMark(range.$from.pos, range.$to.pos, markType)) {
        tr.removeMark(range.$from.pos, range.$to.pos, markType);
        changed = true;
      }
    }
    if (changed) dispatch?.(tr.scrollIntoView());
    return true;
  };
}

/** 设置行内字号（整数 px，8–96）；payload 为 null/undefined 时清除。非法字号返回 false 且不改文档。 */
export const setFontSizeCommand = $command<string | number | null, "SetInlineFontSize">("SetInlineFontSize", (ctx) => (size) =>
  fontSizeCommand(fontSizeSchema.type(ctx), size)
);

/** 清除行内字号（无 payload）。 */
export const clearFontSizeCommand = $command("ClearInlineFontSize", (ctx) => () =>
  fontSizeCommand(fontSizeSchema.type(ctx), null)
);

export const toggleUnderlineCommand = $command("ToggleInlineUnderline", (ctx) => () =>
  toggleMark(underlineSchema.type(ctx))
);

export const toggleSuperscriptCommand = $command("ToggleInlineSuperscript", (ctx) => () =>
  toggleMark(superscriptSchema.type(ctx))
);

export const toggleSubscriptCommand = $command("ToggleInlineSubscript", (ctx) => () =>
  toggleMark(subscriptSchema.type(ctx))
);

/** 清除选区上的六种行内格式（颜色 / 字号 / 背景 / 下划线 / 上标 / 下标；空光标时清 stored marks）。 */
export const clearInlineFormatCommand = $command("ClearInlineFormat", (ctx) => () => (state, dispatch) => {
  const types = [
    textColorSchema.type(ctx),
    backgroundColorSchema.type(ctx),
    fontSizeSchema.type(ctx),
    underlineSchema.type(ctx),
    superscriptSchema.type(ctx),
    subscriptSchema.type(ctx),
  ];
  const { selection, tr } = state;
  if (selection.empty) {
    if (!dispatch) return true;
    for (const type of types) tr.removeStoredMark(type);
    dispatch(tr);
    return true;
  }
  let changed = false;
  for (const range of selection.ranges) {
    for (const type of types) {
      if (state.doc.rangeHasMark(range.$from.pos, range.$to.pos, type)) {
        tr.removeMark(range.$from.pos, range.$to.pos, type);
        changed = true;
      }
    }
  }
  if (changed) dispatch?.(tr.scrollIntoView());
  return true;
});

/* -------------------------------------------------------------------------- */
/* 键位（可选；通过 inlineFormatKeymap 的 key slice 可覆盖）                     */
/* -------------------------------------------------------------------------- */

/**
 * - Mod-u：下划线
 * - Mod-.：上标
 * - Mod-Shift-.：下标（避免 Mod-, 与桌面端「设置 ⌘,」冲突）
 * 颜色没有默认键位（由工具栏/色板调用命令）。
 */
export const inlineFormatKeymap = $useKeymap("inlineFormatKeymap", {
  ToggleUnderline: {
    shortcuts: "Mod-u",
    command: (ctx) => {
      const commands = ctx.get(commandsCtx);
      return () => commands.call(toggleUnderlineCommand.key);
    },
  },
  ToggleSuperscript: {
    shortcuts: "Mod-.",
    command: (ctx) => {
      const commands = ctx.get(commandsCtx);
      return () => commands.call(toggleSuperscriptCommand.key);
    },
  },
  ToggleSubscript: {
    shortcuts: "Mod-Shift-.",
    command: (ctx) => {
      const commands = ctx.get(commandsCtx);
      return () => commands.call(toggleSubscriptCommand.key);
    },
  },
});

/* -------------------------------------------------------------------------- */
/* 导出插件数组                                                                 */
/* -------------------------------------------------------------------------- */

/** 不含默认键位的插件集：remark 解析/序列化、6 个 mark schema、10 个命令。 */
export const inlineFormatMarksWithoutKeymap = [
  ...inlineFormatRemark,
  ...backgroundColorSchema,
  ...textColorSchema,
  ...fontSizeSchema,
  ...underlineSchema,
  ...superscriptSchema,
  ...subscriptSchema,
  setTextColorCommand,
  setBackgroundColorCommand,
  clearTextColorCommand,
  clearBackgroundColorCommand,
  setFontSizeCommand,
  clearFontSizeCommand,
  toggleUnderlineCommand,
  toggleSuperscriptCommand,
  toggleSubscriptCommand,
  clearInlineFormatCommand,
];

/**
 * 交给 editor.use(...) 的完整插件集：inlineFormatMarksWithoutKeymap + 默认键位。
 * 不想绑定默认键位时 use inlineFormatMarksWithoutKeymap；想改键位可覆盖
 * inlineFormatKeymap 的配置（ctx.update(inlineFormatKeymap.key, ...)）
 * 或直接用 inlineFormatMarksWithoutKeymap 自行加 $shortcut / $useKeymap。
 */
export const inlineFormatMarks = [...inlineFormatMarksWithoutKeymap, ...inlineFormatKeymap];
