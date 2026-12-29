/**
 * 块句柄操作（261229）：块菜单的转化为 / 创建副本 / 删除 / 在下方添加，以及空块「+」的插入。
 *
 * 设计来源：quiet-md 的块操作逻辑（点击句柄开菜单、转化为网格、在下方添加、删除后光标落点）
 * + Lakex 宿主 BlockHoverHandle/BlockContextMenu 的交互口径；视觉走 Lakex 工具栏菜单。
 *
 * 所有写操作都用单次 ProseMirror 事务完成（一步撤销），不读写整篇 JSON；
 * 只改写目标顶层块，其余块仍由 preserveSource 逐字节保留。
 */
import type { Ctx } from "@milkdown/kit/ctx";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import { Fragment, type Node as ProseNode, type Schema } from "@milkdown/kit/prose/model";
import { NodeSelection, TextSelection, type Transaction } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { insertCalloutCommand } from "./calloutBlock";
import { runLocalMdCommand } from "./editorToolbar";
import type { LocalMdLakexIconKey } from "./lakexToolbarIcons";

/* -------------------------------------------------------------------------- */
/* 转化为目标                                                                 */
/* -------------------------------------------------------------------------- */

export type BlockTurnTarget =
  | "paragraph"
  | "heading1" | "heading2" | "heading3" | "heading4" | "heading5" | "heading6"
  | "orderedList" | "unorderedList" | "taskList"
  | "codeBlock" | "quote";

export interface BlockTurnItem {
  readonly key: BlockTurnTarget;
  readonly label: string;
  readonly icon: LocalMdLakexIconKey;
}

/** 顺序对齐 Lakex 宿主「转化为」网格 + quiet-md 的 Markdown 菜单：正文 → H1–H6 → 有序/无序/任务 → 代码 → 引用。 */
export const BLOCK_TURN_ITEMS: readonly BlockTurnItem[] = [
  { key: "paragraph", label: "正文", icon: "editor-paragraph" },
  { key: "heading1", label: "标题1", icon: "editor-h1" },
  { key: "heading2", label: "标题2", icon: "editor-h2" },
  { key: "heading3", label: "标题3", icon: "editor-h3" },
  { key: "heading4", label: "标题4", icon: "editor-h4" },
  { key: "heading5", label: "标题5", icon: "editor-h5" },
  { key: "heading6", label: "标题6", icon: "editor-h6" },
  { key: "orderedList", label: "有序列表", icon: "editor-orderedList" },
  { key: "unorderedList", label: "无序列表", icon: "editor-unorderedList" },
  { key: "taskList", label: "待办列表", icon: "editor-taskList" },
  { key: "codeBlock", label: "代码块", icon: "editor-codeblock" },
  { key: "quote", label: "引用", icon: "editor-quote" },
];

const LIST_TARGETS = new Set<BlockTurnTarget>(["orderedList", "unorderedList", "taskList"]);

/* -------------------------------------------------------------------------- */
/* 块识别                                                                     */
/* -------------------------------------------------------------------------- */

function checkedOf(node: ProseNode): boolean | null {
  const checked = (node.attrs as { checked?: unknown }).checked;
  return typeof checked === "boolean" ? checked : null;
}

function isTaskList(node: ProseNode): boolean {
  let sawChecked = false;
  node.forEach((child) => { if (checkedOf(child) !== null) sawChecked = true; });
  return sawChecked;
}

export function isListBlock(node: ProseNode): boolean {
  return node.type.name === "bullet_list" || node.type.name === "ordered_list";
}

export function isEmptyParagraph(node: ProseNode): boolean {
  return node.type.name === "paragraph" && node.content.size === 0;
}

/** 顶层块当前对应的「转化为」目标；媒体/表格/高亮块等返回 null。 */
export function blockTurnTargetOf(node: ProseNode): BlockTurnTarget | null {
  switch (node.type.name) {
    case "paragraph": return "paragraph";
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(node.attrs.level) || 1));
      return ("heading" + level) as BlockTurnTarget;
    }
    case "bullet_list": return isTaskList(node) ? "taskList" : "unorderedList";
    case "ordered_list": return "orderedList";
    case "code_block": return "codeBlock";
    case "blockquote": return "quote";
    default: return null;
  }
}

export function blockStillAt(doc: { nodeAt(pos: number): ProseNode | null }, pos: number, node: ProseNode): boolean {
  return Boolean(doc.nodeAt(pos)?.eq(node));
}

/* -------------------------------------------------------------------------- */
/* 内容收集 / 目标构造                                                        */
/* -------------------------------------------------------------------------- */

interface InlineSegment { content: Fragment; text: string; }

function inlineText(content: Fragment): string {
  let out = "";
  content.forEach((child) => {
    if (child.isText) { out += child.text ?? ""; return; }
    if (child.type.name === "hard_break") { out += "\n"; return; }
    if (child.type.name === "image") {
      const alt = (child.attrs as { alt?: unknown }).alt;
      if (typeof alt === "string") out += alt;
      return;
    }
    if (child.content.size > 0) out += inlineText(child.content);
  });
  return out;
}

/** 把顶层块按「段落/标题/代码/引用/列表」递归拆成行内片段；遇到媒体/表格/Callout 返回 null（不做有损转换）。 */
function collectSegments(node: ProseNode): InlineSegment[] | null {
  switch (node.type.name) {
    case "paragraph":
    case "heading":
      return [{ content: node.content, text: inlineText(node.content) }];
    case "code_block":
      return [{ content: node.content, text: node.textContent }];
    case "blockquote": {
      const out: InlineSegment[] = [];
      let ok = true;
      node.forEach((child) => {
        if (!ok) return;
        const sub = collectSegments(child);
        if (!sub) { ok = false; return; }
        out.push(...sub);
      });
      return ok ? out : null;
    }
    case "bullet_list":
    case "ordered_list": {
      const out: InlineSegment[] = [];
      let ok = true;
      node.forEach((item) => {
        if (!ok) return;
        if (item.type.name !== "list_item") { ok = false; return; }
        item.forEach((child) => {
          if (!ok) return;
          const sub = collectSegments(child);
          if (!sub) { ok = false; return; }
          out.push(...sub);
        });
      });
      return ok ? out : null;
    }
    default:
      return null;
  }
}

/** 当前块可选的「转化为」目标：普通文本块全量；列表在可安全摊平时全量，否则至少保留列表互转与引用；引用仅当可摊平时提供网格。 */
export function blockTurnTargets(node: ProseNode): BlockTurnTarget[] {
  const name = node.type.name;
  if (name === "paragraph" || name === "heading" || name === "code_block") return BLOCK_TURN_ITEMS.map((item) => item.key);
  if (name === "bullet_list" || name === "ordered_list") {
    if (collectSegments(node)) return BLOCK_TURN_ITEMS.map((item) => item.key);
    return ["orderedList", "unorderedList", "taskList", "quote"];
  }
  if (name === "blockquote") return collectSegments(node) ? BLOCK_TURN_ITEMS.map((item) => item.key) : [];
  return [];
}

function listItemAttrs(source: ProseNode | undefined, index: number, target: BlockTurnTarget): Record<string, unknown> {
  const base = { ...(source?.attrs ?? {}) } as Record<string, unknown>;
  const spread = typeof base.spread === "boolean" ? base.spread : false;
  if (target === "orderedList") return { ...base, label: `${index + 1}.`, listType: "ordered", spread, checked: null };
  if (target === "taskList") return { ...base, label: "•", listType: "bullet", spread, checked: false };
  return { ...base, label: "•", listType: "bullet", spread, checked: null };
}

function buildListNode(schema: Schema, target: BlockTurnTarget, sourceList: ProseNode | null, segments: readonly InlineSegment[]): ProseNode[] {
  const listItemType = schema.nodes.list_item;
  const paragraphType = schema.nodes.paragraph;
  if (!listItemType || !paragraphType) return [];
  const items: ProseNode[] = [];
  if (sourceList) {
    let index = 0;
    sourceList.forEach((item) => {
      if (item.type.name !== "list_item") return;
      const attrs = listItemAttrs(item, index, target);
      items.push(item.type.create(attrs, item.content));
      index += 1;
    });
  } else {
    const parts = segments.length > 0 ? segments : [{ content: Fragment.empty, text: "" }];
    parts.forEach((segment, index) => {
      const paragraph = paragraphType.create(null, segment.content);
      items.push(listItemType.create(listItemAttrs(undefined, index, target), paragraph));
    });
  }
  if (items.length === 0) {
    const paragraph = paragraphType.create();
    items.push(listItemType.create(listItemAttrs(undefined, 0, target), paragraph));
  }
  if (target === "orderedList") {
    const ordered = schema.nodes.ordered_list;
    if (!ordered) return [];
    return [ordered.create({ order: 1, spread: false, delimiter: null }, items)];
  }
  const bullet = schema.nodes.bullet_list;
  if (!bullet) return [];
  return [bullet.create({ spread: false, marker: null }, items)];
}

function buildTurnNodes(schema: Schema, source: ProseNode, target: BlockTurnTarget, segments: readonly InlineSegment[]): ProseNode[] {
  if (target === "paragraph") {
    const paragraphType = schema.nodes.paragraph;
    if (!paragraphType) return [];
    const parts = segments.length > 0 ? segments : [{ content: Fragment.empty, text: "" }];
    return parts.map((segment) => paragraphType.create(null, segment.content));
  }
  if (target.startsWith("heading")) {
    const headingType = schema.nodes.heading;
    if (!headingType) return [];
    const level = Math.min(6, Math.max(1, Number(target.slice("heading".length)) || 1));
    const parts = segments.length > 0 ? segments : [{ content: Fragment.empty, text: "" }];
    return parts.map((segment) => headingType.create({ level }, segment.content));
  }
  if (target === "codeBlock") {
    const codeType = schema.nodes.code_block;
    if (!codeType) return [];
    const text = segments.map((segment) => segment.text).join("\n");
    const language = source.type.name === "code_block" && typeof source.attrs.language === "string" ? source.attrs.language : "";
    return [codeType.create({ language }, text ? schema.text(text) : null)];
  }
  if (LIST_TARGETS.has(target)) {
    return buildListNode(schema, target, isListBlock(source) ? source : null, segments);
  }
  return [];
}

function setCaretAtFirstTextEnd(tr: Transaction, from: number, to: number): void {
  let target: number | null = null;
  tr.doc.nodesBetween(Math.max(0, from), Math.min(tr.doc.content.size, to), (node, pos) => {
    if (target !== null) return false;
    if (node.isTextblock) {
      target = pos + 1 + node.content.size;
      return false;
    }
    return true;
  });
  if (target !== null) {
    tr.setSelection(TextSelection.create(tr.doc, Math.min(target, tr.doc.content.size)));
    return;
  }
  const nearPos = Math.max(0, Math.min(from + 1, tr.doc.content.size));
  tr.setSelection(TextSelection.near(tr.doc.resolve(nearPos), 1));
}

function dispatchAndFocus(view: EditorView, tr: Transaction): void {
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

/* -------------------------------------------------------------------------- */
/* 写操作                                                                     */
/* -------------------------------------------------------------------------- */

/** 转化为指定块类型。单事务；成功返回 true。 */
export function turnBlockTo(ctx: Ctx, pos: number, node: ProseNode, target: BlockTurnTarget): boolean {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  if (!blockStillAt(state.doc, pos, node)) return false;
  if (blockTurnTargetOf(node) === target) return false;
  if (!blockTurnTargets(node).includes(target)) return false;
  let replacements: ProseNode[];
  if (target === "quote") {
    const blockquote = state.schema.nodes.blockquote;
    if (!blockquote) return false;
    replacements = [blockquote.create(null, node)];
  } else {
    const segments = collectSegments(node);
    if (!segments) return false;
    replacements = buildTurnNodes(state.schema, node, target, segments);
  }
  if (replacements.length === 0) return false;
  const tr = state.tr;
  tr.replaceWith(pos, pos + node.nodeSize, replacements);
  const end = pos + replacements.reduce((sum, child) => sum + child.nodeSize, 0);
  setCaretAtFirstTextEnd(tr, pos, end);
  dispatchAndFocus(view, tr);
  return true;
}

/** 创建副本：在块后插入一份拷贝，光标落到副本第一个文字块末尾。 */
export function duplicateBlock(ctx: Ctx, pos: number, node: ProseNode): boolean {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  if (!blockStillAt(state.doc, pos, node)) return false;
  const insertPos = pos + node.nodeSize;
  const tr = state.tr.insert(insertPos, node.copy(node.content));
  setCaretAtFirstTextEnd(tr, insertPos, insertPos + node.nodeSize);
  dispatchAndFocus(view, tr);
  return true;
}

/** 删除块：单事务；只剩这一块时留空段落；光标按 quiet-md 口径偏向删除处之前的文字块。 */
export function deleteBlock(ctx: Ctx, pos: number, node: ProseNode): boolean {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  if (!blockStillAt(state.doc, pos, node)) return false;
  const tr = state.tr;
  if (state.doc.childCount <= 1) {
    const paragraph = state.schema.nodes.paragraph;
    if (!paragraph) return false;
    tr.replaceWith(pos, pos + node.nodeSize, paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, pos + 1));
  } else {
    tr.delete(pos, pos + node.nodeSize);
    const near = Math.max(0, Math.min(pos, tr.doc.content.size));
    tr.setSelection(TextSelection.near(tr.doc.resolve(near), -1));
  }
  dispatchAndFocus(view, tr);
  return true;
}

/** 键盘/测试入口：把选区设成某个顶层块的 NodeSelection（供拖拽/菜单动作使用）。 */
export function selectBlockAt(ctx: Ctx, pos: number, node: ProseNode): boolean {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  if (!blockStillAt(state.doc, pos, node)) return false;
  try {
    const selection = NodeSelection.create(state.doc, pos);
    view.dispatch(state.tr.setSelection(selection));
    view.focus();
    return true;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* 插入（块菜单「在下方添加」/ 空块「+」）                                     */
/* -------------------------------------------------------------------------- */

export type BlockInsertKind = BlockTurnTarget | "image" | "table" | "hr" | "callout" | "mathBlock";
export interface BlockInsertSpec { kind: BlockInsertKind; calloutType?: string; }

const TURN_TARGET_SET = new Set<string>(BLOCK_TURN_ITEMS.map((item) => item.key));

/** 顶栏插入面板 / 块菜单共用的 key → 插入规格。 */
export function insertSpecForMenuKey(key: string, calloutType?: string): BlockInsertSpec | null {
  if (key === "image" || key === "table" || key === "hr" || key === "callout" || key === "mathBlock") {
    return { kind: key, calloutType: key === "callout" ? calloutType ?? "note" : undefined };
  }
  if (TURN_TARGET_SET.has(key)) return { kind: key as BlockTurnTarget };
  return null;
}

function buildEmptyTurnBlock(schema: Schema, kind: BlockTurnTarget): ProseNode | null {
  if (kind === "paragraph") return schema.nodes.paragraph?.create() ?? null;
  if (kind.startsWith("heading")) {
    const heading = schema.nodes.heading;
    if (!heading) return null;
    return heading.create({ level: Math.min(6, Math.max(1, Number(kind.slice("heading".length)) || 1)) });
  }
  if (kind === "quote") {
    const blockquote = schema.nodes.blockquote;
    const paragraph = schema.nodes.paragraph;
    if (!blockquote || !paragraph) return null;
    return blockquote.create(null, paragraph.create());
  }
  if (kind === "codeBlock") return schema.nodes.code_block?.create({ language: "" }) ?? null;
  if (LIST_TARGETS.has(kind)) return buildListNode(schema, kind, null, [])[0] ?? null;
  return null;
}

/** 对空块执行插入操作：文本类原地转换；媒体类交给既有命令替换空段落。 */
export function fillEmptyBlock(ctx: Ctx, pos: number, node: ProseNode, spec: BlockInsertSpec): boolean {
  const view = ctx.get(editorViewCtx);
  if (!blockStillAt(view.state.doc, pos, node)) return false;
  if (TURN_TARGET_SET.has(spec.kind)) {
    if (spec.kind === "paragraph" && isEmptyParagraph(node)) { view.focus(); return true; }
    return turnBlockTo(ctx, pos, node, spec.kind as BlockTurnTarget);
  }
  if (node.type.name !== "paragraph" || node.content.size > 0) return false;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1)));
  const commands = ctx.get(commandsCtx);
  if (spec.kind === "callout") {
    commands.call(insertCalloutCommand.key, { type: spec.calloutType ?? "note" });
  } else if (spec.kind === "mathBlock") {
    runLocalMdCommand(ctx, "mathBlock");
  } else if (spec.kind === "image" || spec.kind === "table" || spec.kind === "hr") {
    runLocalMdCommand(ctx, spec.kind);
  } else {
    return false;
  }
  view.focus();
  return true;
}

/** 在块下方添加指定类型：文本类直接插入目标块；媒体类插入空段落再执行既有命令。 */
export function insertBlockBelow(ctx: Ctx, pos: number, node: ProseNode, spec: BlockInsertSpec): boolean {
  const view = ctx.get(editorViewCtx);
  const { state } = view;
  if (!blockStillAt(state.doc, pos, node)) return false;
  const insertPos = pos + node.nodeSize;
  if (TURN_TARGET_SET.has(spec.kind)) {
    const target = buildEmptyTurnBlock(state.schema, spec.kind as BlockTurnTarget);
    if (!target) return false;
    const tr = state.tr.insert(insertPos, target);
    setCaretAtFirstTextEnd(tr, insertPos, insertPos + target.nodeSize);
    dispatchAndFocus(view, tr);
    return true;
  }
  const placeholder = state.schema.nodes.paragraph?.create();
  if (!placeholder) return false;
  const tr = state.tr.insert(insertPos, placeholder);
  tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
  view.dispatch(tr);
  const commands = ctx.get(commandsCtx);
  if (spec.kind === "callout") {
    commands.call(insertCalloutCommand.key, { type: spec.calloutType ?? "note" });
  } else if (spec.kind === "mathBlock") {
    runLocalMdCommand(ctx, "mathBlock");
  } else if (spec.kind === "image" || spec.kind === "table" || spec.kind === "hr") {
    runLocalMdCommand(ctx, spec.kind);
  } else {
    return false;
  }
  view.focus();
  return true;
}

/** 从菜单 key 在块下方添加；空块则由调用方选 fillEmptyBlock。 */
export function insertMenuKeyBelow(ctx: Ctx, pos: number, node: ProseNode, key: string, calloutType?: string): boolean {
  const spec = insertSpecForMenuKey(key, calloutType);
  if (!spec) return false;
  return insertBlockBelow(ctx, pos, node, spec);
}

/** 从菜单 key 填充空块。 */
export function fillEmptyBlockByKey(ctx: Ctx, pos: number, node: ProseNode, key: string, calloutType?: string): boolean {
  const spec = insertSpecForMenuKey(key, calloutType);
  if (!spec) return false;
  return fillEmptyBlock(ctx, pos, node, spec);
}
