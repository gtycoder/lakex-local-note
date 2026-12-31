/**
 * 本地 Markdown 工具栏命令与状态（261229；261229 晚改为 Lakex 工具栏对齐）。
 *
 * 工具栏 UI 在 LocalMarkdownToolbar.tsx（DOM/图标/顺序对齐 Lakex），本文件只放：
 * - 工具栏状态读取（active / disabled / 当前标题、颜色、高亮、Callout）；
 * - 命令执行（Markdown/Obsidian 能承载的 Lakex 工具项：撤销重做、格式刷、清除格式、标题、加粗/斜体/删除线/下划线/上下标/行内代码、字号、文字色、高亮、列表/待办/引用/链接/分割线、图片/表格/代码块/公式/高亮块）；
 * - 格式刷（记录选区格式 → 下一次选区应用，Lakex 两步式同口径，只复制行内 marks + 段落样式）。
 *
 * 不引入 Lakex 内核：图标走本地抽取的 Lakex sprite（lakexToolbarIcons.ts），样式复用全局 Lakex CSS 类。
 */
import type { Ctx } from "@milkdown/kit/ctx";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import { redoCommand, undoCommand } from "@milkdown/kit/plugin/history";
import { isMarkActive } from "@milkdown/kit/prose";
import { redoDepth, undoDepth } from "@milkdown/kit/prose/history";
import type { Mark, MarkType } from "@milkdown/kit/prose/model";
import { NodeSelection, TextSelection, type EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { imageBlockSchema } from "@milkdown/kit/component/image-block";
import { toggleLinkCommand } from "@milkdown/kit/component/link-tooltip";
import {
  addBlockTypeCommand,
  blockquoteSchema,
  codeBlockSchema,
  headingSchema,
  hrSchema,
  inlineCodeSchema,
  linkSchema,
  paragraphSchema,
  selectTextNearPosCommand,
  setBlockTypeCommand,
  toggleBlockquoteCommand,
  toggleBulletListCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleOrderedListCommand,
  toggleStrongCommand,
} from "@milkdown/kit/preset/commonmark";
import {
  createTable,
  getGfmFormat,
  insertFootnoteCommand,
  toggleStrikethroughCommand,
  toggleTaskListCommand,
} from "@milkdown/kit/preset/gfm";
import { QUICK_TEXT_COLORS } from "../../core/colorPalette";
import {
  CALLOUT_TYPES,
  CALLOUT_NODE_NAME,
  calloutTypeLabel,
  getCalloutAtSelection,
  insertCalloutCommand,
  setCalloutTypeCommand,
  unwrapCalloutCommand,
} from "./calloutBlock";
import {
  clearTextColorCommand,
  clearFontSizeCommand,
  normalizeInlineColor,
  normalizeInlineFontSize,
  fontSizeSchema,
  setTextColorCommand,
  setFontSizeCommand,
  subscriptSchema,
  superscriptSchema,
  textColorSchema,
  toggleSubscriptCommand,
  toggleSuperscriptCommand,
  toggleUnderlineCommand,
  underlineSchema,
} from "./inlineFormatMarks";
import {
  HIGHLIGHT_COLOR_EMOJI,
  HIGHLIGHT_COLOR_IDS,
  HIGHLIGHT_COLOR_LABELS,
  highlightSchema,
  type HighlightColorId,
} from "./obsidianSyntax";

/* -------------------------------------------------------------------------- */
/* 色板 / 文案常量                                                             */
/* -------------------------------------------------------------------------- */

export interface LocalMdTextColor { readonly color: string; readonly label: string; }

/** 字色选项 = Lakex 文档工具栏的「字色」快捷行（灰/红/琥珀/绿/蓝），颜色取自统一色板。 */
const TEXT_COLOR_LABELS = ["灰色", "红色", "琥珀色", "绿色", "蓝色"] as const;
export const LOCAL_MD_TEXT_COLORS: readonly LocalMdTextColor[] = QUICK_TEXT_COLORS.map((color, index) => ({
  color,
  label: TEXT_COLOR_LABELS[index] ?? color,
}));

/** 高亮选项 = Obsidian 原生六色（落盘用 emoji 前缀，Obsidian 直接识别）。 */
export const LOCAL_MD_HIGHLIGHT_COLORS: readonly { readonly id: HighlightColorId; readonly emoji: string; readonly label: string }[] = HIGHLIGHT_COLOR_IDS.map((id) => ({
  id,
  emoji: HIGHLIGHT_COLOR_EMOJI[id],
  label: HIGHLIGHT_COLOR_LABELS[id] + "高亮",
}));

export const LOCAL_MD_TEXT_COLOR_LABEL = "文字颜色";
/** 字号档位与 Lakex 字体大小插件一致（px）；默认 15px 对应编辑器正文字号，选择它等价于清除行内字号。 */
export const LOCAL_MD_FONT_SIZES = [12, 13, 14, 15, 16, 19, 22, 24, 29, 32, 40, 48] as const;
export const LOCAL_MD_DEFAULT_FONT_SIZE = 15;
export const LOCAL_MD_FONT_SIZE_LABEL = "字号";
export const LOCAL_MD_HIGHLIGHT_LABEL = "高亮";
export const LOCAL_MD_CALLOUT_LABEL = "高亮块";
export const LOCAL_MD_DEFAULT_COLOR_LABEL = "默认颜色";
export const LOCAL_MD_DEFAULT_HIGHLIGHT_LABEL = "默认高亮";
export const LOCAL_MD_CLEAR_HIGHLIGHT_LABEL = "清除高亮";
export const LOCAL_MD_REMOVE_CALLOUT_LABEL = "移除高亮块";

/* -------------------------------------------------------------------------- */
/* 状态辅助                                                                   */
/* -------------------------------------------------------------------------- */

function stateOf(ctx: Ctx): EditorState {
  return ctx.get(editorViewCtx).state;
}

/** 与 Crepe 内置项一致：选区落在 frontmatter 内时禁用行内格式。 */
function selectionInFrontmatter(ctx: Ctx): boolean {
  const selection = stateOf(ctx).selection;
  const node = selection instanceof NodeSelection ? selection.node : selection.$from.parent;
  return node.type.name === "frontmatter";
}

/** 与 Crepe 内置项一致：块级操作在选区覆盖 frontmatter（如全选）时禁用。 */
function selectionTouchesFrontmatter(ctx: Ctx): boolean {
  const selection = stateOf(ctx).selection;
  const first = selection.$from.doc.firstChild;
  return first?.type.name === "frontmatter" && selection.from < first.nodeSize;
}

/** 取选区内第一个指定类型的 mark；空选区按 storedMarks → 光标处 marks（与 isMarkActive 同口径）。 */
function findActiveMark(state: EditorState, type: MarkType): Mark | null {
  const { selection } = state;
  if (selection.empty) return type.isInSet(state.storedMarks ?? selection.$from.marks()) ?? null;
  const hits: Mark[] = [];
  for (const range of selection.ranges) {
    state.doc.nodesBetween(range.$from.pos, range.$to.pos, (node) => {
      const mark = type.isInSet(node.marks);
      if (mark) { hits.push(mark); return false; }
      return hits.length === 0;
    });
    if (hits.length > 0) break;
  }
  return hits[0] ?? null;
}

/** 当前文字色在色板内的名称；未激活返回 null，色板外颜色返回"自定义"。 */
function activeTextColorLabel(state: EditorState, markType: MarkType): string | null {
  const mark = findActiveMark(state, markType);
  if (!mark) return null;
  const color = normalizeInlineColor(mark.attrs.color);
  if (!color) return null;
  const option = LOCAL_MD_TEXT_COLORS.find((item) => normalizeInlineColor(item.color) === color);
  return option ? option.label : "自定义";
}

/** 当前文字色 hex（无则 null）。 */
function activeTextColorHex(state: EditorState, markType: MarkType): string | null {
  const mark = findActiveMark(state, markType);
  if (!mark) return null;
  return normalizeInlineColor(mark.attrs.color);
}

/** 当前行内字号（px；无则 null 表示使用默认 15px）。 */
function activeFontSizePx(state: EditorState, markType: MarkType): number | null {
  const mark = findActiveMark(state, markType);
  if (!mark) return null;
  const size = normalizeInlineFontSize(mark.attrs.size);
  if (!size) return null;
  const px = Number.parseFloat(size);
  return Number.isFinite(px) ? px : null;
}

/** 当前高亮颜色（默认高亮返回 null）；未激活高亮返回 undefined。 */
function activeHighlightColor(state: EditorState, markType: MarkType): HighlightColorId | null | undefined {
  const mark = findActiveMark(state, markType);
  if (!mark) return undefined;
  const color = mark.attrs.color;
  return typeof color === "string" && (HIGHLIGHT_COLOR_IDS as readonly string[]).includes(color)
    ? (color as HighlightColorId)
    : null;
}

/* -------------------------------------------------------------------------- */
/* 高亮（Obsidian 六色）                                                       */
/* -------------------------------------------------------------------------- */

export type HighlightChoice = "default" | "clear" | HighlightColorId;

/**
 * 给当前选区内联高亮写入颜色；空选区写入 storedMarks（下一次输入生效）。
 * - "default"：默认高亮（==文字==）；
 * - "clear"：清除高亮；
 * - 六色 id：==🔴文字== 等。
 * 返回是否成功派发事务。
 */
export function setHighlightAtSelection(ctx: Ctx, choice: HighlightChoice): boolean {
  const view = ctx.get(editorViewCtx);
  const type = highlightSchema.type(ctx);
  const { state } = view;
  const { selection } = state;
  const clearing = choice === "clear";
  const color = clearing || choice === "default" ? null : choice;
  if (selection.empty) {
    if (!clearing && !selection.$from.parent.type.allowsMarkType(type)) return false;
    const tr = state.tr;
    if (clearing) tr.removeStoredMark(type);
    else tr.addStoredMark(type.create({ color }));
    view.dispatch(tr);
    view.focus();
    return true;
  }
  const tr = state.tr;
  for (const range of selection.ranges) {
    tr.removeMark(range.$from.pos, range.$to.pos, type);
    if (!clearing) tr.addMark(range.$from.pos, range.$to.pos, type.create({ color }));
  }
  view.dispatch(tr);
  view.focus();
  return true;
}

/* -------------------------------------------------------------------------- */
/* 工具栏状态                                                                 */
/* -------------------------------------------------------------------------- */

export interface LocalMdToolbarState {
  canUndo: boolean;
  canRedo: boolean;
  headingLevel: number | null;
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
  underline: boolean;
  inlineCode: boolean;
  superscript: boolean;
  subscript: boolean;
  unorderedList: boolean;
  orderedList: boolean;
  taskList: boolean;
  quote: boolean;
  link: boolean;
  textColor: string | null;
  textColorLabel: string | null;
  fontSize: number | null;
  highlight: HighlightColorId | null | undefined;
  calloutLabel: string | null;
  calloutType: string | null;
  inFrontmatter: boolean;
  touchesFrontmatter: boolean;
}

export function readLocalMdToolbarState(ctx: Ctx): LocalMdToolbarState {
  const state = stateOf(ctx);
  const format = getGfmFormat(ctx);
  const parent = state.selection.$from.parent;
  // 块句柄点击后选区是块级 NodeSelection（整块高亮）：块级状态从选中块读，行内状态仍按选区读。
  const selectedBlock = state.selection instanceof NodeSelection ? state.selection.node : null;
  const blockParent = selectedBlock ?? parent;
  const headingLevel = blockParent.type.name === "heading" ? Number(blockParent.attrs.level) || 1 : null;
  const selectedListTask = selectedBlock?.type.name === "bullet_list" && (() => {
    let task = false;
    selectedBlock.forEach((item) => { if (typeof (item.attrs as { checked?: unknown }).checked === "boolean") task = true; });
    return task;
  })();
  const callout = getCalloutAtSelection(state);
  const selectedCallout = selectedBlock?.type.name === CALLOUT_NODE_NAME ? selectedBlock : null;
  const textColorMark = textColorSchema.type(ctx);
  return {
    canUndo: undoDepth(state) > 0,
    canRedo: redoDepth(state) > 0,
    headingLevel,
    bold: format.strong,
    italic: format.emphasis,
    strikethrough: format.strikethrough,
    underline: isMarkActive(state, underlineSchema.type(ctx)),
    inlineCode: format.inlineCode,
    superscript: isMarkActive(state, superscriptSchema.type(ctx)),
    subscript: isMarkActive(state, subscriptSchema.type(ctx)),
    unorderedList: selectedBlock ? selectedBlock.type.name === "bullet_list" && !selectedListTask : format.list === "bullet",
    orderedList: selectedBlock ? selectedBlock.type.name === "ordered_list" : format.list === "ordered",
    taskList: selectedBlock ? selectedListTask : format.list === "task",
    quote: selectedBlock ? selectedBlock.type.name === "blockquote" : format.blockquote,
    link: isMarkActive(state, linkSchema.type(ctx)),
    textColor: activeTextColorHex(state, textColorMark),
    textColorLabel: activeTextColorLabel(state, textColorMark),
    fontSize: activeFontSizePx(state, fontSizeSchema.type(ctx)),
    highlight: activeHighlightColor(state, highlightSchema.type(ctx)),
    calloutLabel: callout ? callout.label : selectedCallout ? calloutTypeLabel(selectedCallout.attrs.type) : null,
    calloutType: callout ? callout.type : selectedCallout ? (typeof selectedCallout.attrs.type === "string" ? selectedCallout.attrs.type : null) : null,
    inFrontmatter: selectionInFrontmatter(ctx),
    touchesFrontmatter: selectionTouchesFrontmatter(ctx),
  };
}

/* -------------------------------------------------------------------------- */
/* 命令执行                                                                   */
/* -------------------------------------------------------------------------- */

export type LocalMdCommand =
  | "undo" | "redo"
  | "bold" | "italic" | "strikethrough" | "underline" | "inlineCode" | "superscript" | "subscript"
  | "clearFormat"
  | "unorderedList" | "orderedList" | "taskList" | "quote" | "link" | "hr"
  | "image" | "table" | "codeBlock" | "mathBlock" | "footnote"
  /** 261231 第四轮：斜杠菜单的文本块命令（作用于当前块）。 */
  | "paragraph" | "heading1" | "heading2" | "heading3" | "heading4" | "heading5" | "heading6"
  | "frontmatter";

/** 清除选区行内格式（Lakex clearFormat 同口径：只清行内 marks，不动块级样式）；空选区清 storedMarks。 */
export function clearFormatAtSelection(ctx: Ctx): boolean {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  const { selection, storedMarks, schema } = state;
  if (selection.empty) {
    const tr = state.tr;
    const marks = storedMarks ?? selection.$from.marks();
    for (const mark of marks) tr.removeStoredMark(mark.type);
    if (marks.length === 0) return true;
    view.dispatch(tr);
    view.focus();
    return true;
  }
  const tr = state.tr;
  for (const range of selection.ranges) tr.removeMark(range.$from.pos, range.$to.pos);
  // 清理空 storedMarks（避免下一次输入沿用旧格式）。
  if (tr.storedMarks) tr.setStoredMarks([]);
  void schema;
  view.dispatch(tr);
  view.focus();
  return true;
}

/** 设置段落样式（level=null → 正文；1–6 → 标题）。 */
export function setHeadingAtSelection(ctx: Ctx, level: number | null): boolean {
  const commands = ctx.get(commandsCtx);
  if (level === null) commands.call(setBlockTypeCommand.key, { nodeType: paragraphSchema.type(ctx) });
  else commands.call(setBlockTypeCommand.key, { nodeType: headingSchema.type(ctx), attrs: { level } });
  ctx.get(editorViewCtx).focus();
  return true;
}

/**
 * 在文档开头插入 Frontmatter（文档属性）并删除触发斜杠的空段落；单事务，可撤销。
 * 复用 Crepe / plugin-frontmatter 的 `InsertFrontmatter` 命令（不重写 YAML 解析）；已有 frontmatter 时不做。
 */
export function insertFrontmatterAtSelection(ctx: Ctx): boolean {
  const view = ctx.get(editorViewCtx);
  const state = view.state;
  if (state.doc.firstChild?.type.name === "frontmatter") return false;
  const { $from } = state.selection;
  if (!($from.depth === 1 && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0)) return false;
  // 先删掉当前的斜杠空段落；命令会在文档头插入 frontmatter 并把选区放进属性里。
  const tr = state.tr.delete($from.before(1), $from.after(1));
  const commands = ctx.get(commandsCtx);
  // commands.get("InsertFrontmatter") 返回命令工厂（与 Crepe insertFrontmatterFromSlash 同口径：.get("InsertFrontmatter")()），
  // 再以 (state, dispatch) 调用；不能用 SliceType 对象（key 是 { name }，get 只认字符串名）。
  const factory = commands.get("InsertFrontmatter") as unknown as
    | ((payload?: unknown) => (state: EditorState, dispatch?: (transaction: Transaction) => void) => boolean)
    | undefined;
  if (typeof factory !== "function") return false;
  const insert = factory();
  if (typeof insert !== "function") return false;
  let inserted: Transaction | null = null;
  const ok = insert(state.apply(tr), (transaction) => { inserted = transaction; });
  if (!ok || !inserted) return false;
  const result: Transaction = inserted;
  result.steps.forEach((step) => { tr.step(step); });
  tr.setSelection(TextSelection.create(tr.doc, result.selection.from));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

/** 执行 Lakex 工具栏同名的 Markdown/Obsidian 可承载命令。 */
export function runLocalMdCommand(ctx: Ctx, command: LocalMdCommand): boolean {
  const commands = ctx.get(commandsCtx);
  switch (command) {
    case "undo": commands.call(undoCommand.key); return true;
    case "redo": commands.call(redoCommand.key); return true;
    case "bold": commands.call(toggleStrongCommand.key); return true;
    case "italic": commands.call(toggleEmphasisCommand.key); return true;
    case "strikethrough": commands.call(toggleStrikethroughCommand.key); return true;
    case "underline": commands.call(toggleUnderlineCommand.key); return true;
    case "inlineCode": commands.call(toggleInlineCodeCommand.key); return true;
    case "superscript": commands.call(toggleSuperscriptCommand.key); return true;
    case "subscript": commands.call(toggleSubscriptCommand.key); return true;
    case "clearFormat": return clearFormatAtSelection(ctx);
    case "unorderedList": commands.call(toggleBulletListCommand.key); return true;
    case "orderedList": commands.call(toggleOrderedListCommand.key); return true;
    case "taskList": commands.call(toggleTaskListCommand.key); return true;
    case "quote": commands.call(toggleBlockquoteCommand.key); return true;
    case "link": commands.call(toggleLinkCommand.key); return true;
    case "hr": commands.call(addBlockTypeCommand.key, { nodeType: hrSchema.type(ctx) }); return true;
    case "image": commands.call(addBlockTypeCommand.key, { nodeType: imageBlockSchema.type(ctx) }); return true;
    case "table": {
      const view = ctx.get(editorViewCtx);
      const { from } = view.state.selection;
      commands.call(addBlockTypeCommand.key, { nodeType: createTable(ctx, 3, 3) });
      commands.call(selectTextNearPosCommand.key, { pos: from });
      return true;
    }
    case "codeBlock": commands.call(setBlockTypeCommand.key, { nodeType: codeBlockSchema.type(ctx) }); return true;
    case "mathBlock": commands.call(addBlockTypeCommand.key, { nodeType: codeBlockSchema.type(ctx), attrs: { language: "LaTeX" } }); return true;
    case "footnote": commands.call(insertFootnoteCommand.key); return true;
    case "paragraph": commands.call(setBlockTypeCommand.key, { nodeType: paragraphSchema.type(ctx) }); return true;
    case "heading1": commands.call(setBlockTypeCommand.key, { nodeType: headingSchema.type(ctx), attrs: { level: 1 } }); return true;
    case "heading2": commands.call(setBlockTypeCommand.key, { nodeType: headingSchema.type(ctx), attrs: { level: 2 } }); return true;
    case "heading3": commands.call(setBlockTypeCommand.key, { nodeType: headingSchema.type(ctx), attrs: { level: 3 } }); return true;
    case "heading4": commands.call(setBlockTypeCommand.key, { nodeType: headingSchema.type(ctx), attrs: { level: 4 } }); return true;
    case "heading5": commands.call(setBlockTypeCommand.key, { nodeType: headingSchema.type(ctx), attrs: { level: 5 } }); return true;
    case "heading6": commands.call(setBlockTypeCommand.key, { nodeType: headingSchema.type(ctx), attrs: { level: 6 } }); return true;
    case "frontmatter": return insertFrontmatterAtSelection(ctx);
    default: return false;
  }
}

/** 应用文字色（null = 清除）。 */
export function applyTextColorAtSelection(ctx: Ctx, color: string | null): boolean {
  const commands = ctx.get(commandsCtx);
  if (color) commands.call(setTextColorCommand.key, color);
  else commands.call(clearTextColorCommand.key);
  ctx.get(editorViewCtx).focus();
  return true;
}

/** 应用字号（px）；null 或默认 15px 清除行内字号（Lakex 同口径：选默认档 = 清除属性）。 */
export function applyFontSizeAtSelection(ctx: Ctx, size: number | null): boolean {
  const commands = ctx.get(commandsCtx);
  if (size === null || size === LOCAL_MD_DEFAULT_FONT_SIZE) {
    commands.call(clearFontSizeCommand.key);
  } else {
    const normalized = normalizeInlineFontSize(size);
    if (!normalized) return false;
    commands.call(setFontSizeCommand.key, normalized);
  }
  ctx.get(editorViewCtx).focus();
  return true;
}

/** 高亮块：已有则改类型，无则插入指定类型；`null` 表示移除。 */
export function applyCalloutType(ctx: Ctx, typeId: string | null): boolean {
  const commands = ctx.get(commandsCtx);
  const state = stateOf(ctx);
  if (typeId === null) {
    if (getCalloutAtSelection(state)) commands.call(unwrapCalloutCommand.key);
    return true;
  }
  if (getCalloutAtSelection(state)) commands.call(setCalloutTypeCommand.key, typeId);
  else if (CALLOUT_TYPES.some((type) => type.id === typeId)) commands.call(insertCalloutCommand.key, { type: typeId });
  return true;
}

/* -------------------------------------------------------------------------- */
/* 格式刷                                                                     */
/* -------------------------------------------------------------------------- */

export interface LocalMdPainterFormat {
  /** 行内 marks（不含 link；Lakex 格式刷复制的是文本样式）。 */
  marks: readonly { type: MarkType; attrs: Record<string, unknown> }[];
  /** 段落样式：标题级别；null = 正文；undefined = 来源既不是标题也不是正文（不复制块级）。 */
  headingLevel: number | null | undefined;
}

/** 记录当前选区（或光标处）的格式：行内 marks + 段落样式（标题/正文）。 */
export function captureFormatPainterFormat(ctx: Ctx): LocalMdPainterFormat {
  const state = stateOf(ctx);
  const { selection } = state;
  let marks: readonly Mark[] = [];
  if (selection.empty) {
    marks = state.storedMarks ?? selection.$from.marks();
  } else {
    let found = false;
    state.doc.nodesBetween(selection.from, selection.to, (node) => {
      if (node.isText) { marks = node.marks; found = true; return false; }
      return !found;
    });
    if (!found) marks = selection.$from.marks();
  }
  const copyMarks = marks
    .filter((mark) => mark.type.name !== "link")
    .map((mark) => ({ type: mark.type, attrs: { ...mark.attrs } }));
  const parent = selection.$from.parent;
  let headingLevel: number | null | undefined;
  if (parent.type.name === "heading") headingLevel = Number(parent.attrs.level) || 1;
  else if (parent.type.name === "paragraph") headingLevel = null;
  return { marks: copyMarks, headingLevel };
}

/** 把记录的格式应用到当前选区（空选区写 storedMarks）。 */
export function applyFormatPainterFormat(ctx: Ctx, format: LocalMdPainterFormat): boolean {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  const { selection } = state;
  const tr = state.tr;
  if (selection.empty) {
    for (const markType of Object.values(state.schema.marks)) tr.removeStoredMark(markType);
    for (const mark of format.marks) {
      const type = state.schema.marks[mark.type.name] ?? mark.type;
      tr.addStoredMark(type.create(mark.attrs));
    }
    view.dispatch(tr);
  } else {
    for (const range of selection.ranges) {
      tr.removeMark(range.$from.pos, range.$to.pos);
      for (const mark of format.marks) {
        const type = state.schema.marks[mark.type.name] ?? mark.type;
        tr.addMark(range.$from.pos, range.$to.pos, type.create(mark.attrs));
      }
    }
    view.dispatch(tr);
  }
  if (format.headingLevel !== undefined) setHeadingAtSelection(ctx, format.headingLevel);
  view.focus();
  return true;
}

/** 供测试/浮栏使用：color 是否在快捷色板内。 */
export function textColorLabel(color: string | null): string {
  if (!color) return LOCAL_MD_TEXT_COLOR_LABEL;
  const option = LOCAL_MD_TEXT_COLORS.find((item) => normalizeInlineColor(item.color) === color);
  return option ? option.label : "自定义颜色";
}

/** 供浮栏格式下拉使用：当前块类型图标（与 Lakex 浮栏一致，按当前生效块类型取图标）。 */
export function activeBlockIcon(state: LocalMdToolbarState): string {
  if (state.headingLevel !== null) return "editor-h" + state.headingLevel;
  if (state.unorderedList) return "editor-unorderedList";
  if (state.orderedList) return "editor-orderedList";
  if (state.taskList) return "editor-taskList";
  if (state.quote) return "editor-quote";
  if (state.inlineCode) return "t-code";
  return "editor-paragraph";
}

/** 未使用但保留：blockquote/codeBlock schema 供未来扩展判定引用。 */
export const LOCAL_MD_BLOCK_SCHEMAS = { blockquoteSchema, codeBlockSchema, hrSchema, paragraphSchema, linkSchema, inlineCodeSchema };
