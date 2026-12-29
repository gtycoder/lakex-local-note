/**
 * 本地 Markdown 编辑器工具栏扩展（261229）。
 *
 * 在 Crepe 默认 TopBar / 选区浮栏的基础上，补 Lakex 文档里也有、Markdown/Obsidian 能较好支持的编辑能力：
 * - 撤销 / 重做（Crepe 默认只有快捷键，这里补按钮）；
 * - 下划线（<u>）、上标（<sup>）、下标（<sub>）；
 * - 文字颜色：从应用统一字色板 QUICK_TEXT_COLORS 选色，落盘 <span style="color:#rrggbb">；
 * - 高亮 / 背景色：使用 Obsidian 原生六色高亮（==🔴文字==），落盘仍是 Obsidian 语法，不在 md 里写自定义底色；
 * - 高亮块 / Callout：Obsidian `> [!type]` 语法，按当前选区插入或改类型、移除高亮块。
 *
 * 本模块只负责把命令接到 Crepe 的 UI 配置上；解析/序列化/命令实现分别在
 * obsidianSyntax.ts、inlineFormatMarks.ts、calloutBlock.ts。
 */
import type { Ctx } from "@milkdown/kit/ctx";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import { redoCommand, undoCommand } from "@milkdown/kit/plugin/history";
import { isMarkActive } from "@milkdown/kit/prose";
import { redoDepth, undoDepth } from "@milkdown/kit/prose/history";
import type { Mark, MarkType } from "@milkdown/kit/prose/model";
import { NodeSelection, type EditorState } from "@milkdown/kit/prose/state";
import type { TopBarFeatureConfig } from "@milkdown/crepe/feature/top-bar";
import type { ToolbarFeatureConfig } from "@milkdown/crepe/feature/toolbar";
import { QUICK_TEXT_COLORS } from "../../core/colorPalette";
import {
  CALLOUT_TYPES,
  getCalloutAtSelection,
  insertCalloutCommand,
  setCalloutTypeCommand,
  unwrapCalloutCommand,
} from "./calloutBlock";
import {
  normalizeInlineColor,
  setTextColorCommand,
  clearTextColorCommand,
  textColorSchema,
  toggleSubscriptCommand,
  toggleSuperscriptCommand,
  toggleUnderlineCommand,
  underlineSchema,
  superscriptSchema,
  subscriptSchema,
} from "./inlineFormatMarks";
import {
  HIGHLIGHT_COLOR_EMOJI,
  HIGHLIGHT_COLOR_IDS,
  HIGHLIGHT_COLOR_LABELS,
  highlightSchema,
  type HighlightColorId,
} from "./obsidianSyntax";

/* -------------------------------------------------------------------------- */
/* 图标（lucide，描边 1.75，与全仓图标口径一致；不新增依赖）                       */
/* -------------------------------------------------------------------------- */

function lucideIcon(body: string): string {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + "</svg>";
}

export const LOCAL_MD_TOOLBAR_ICONS = {
  undo: lucideIcon('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>'),
  redo: lucideIcon('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5 5.5 5.5 0 0 0 9.5 20H13"/>'),
  underline: lucideIcon('<path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" x2="20" y1="20" y2="20"/>'),
  superscript: lucideIcon('<path d="m4 19 8-8"/><path d="m12 19-8-8"/><path d="M20 12h-4c0-1.5.442-2 1.5-2.5S20 8.334 20 7.002c0-.472-.17-.93-.484-1.29a2.105 2.105 0 0 0-2.617-.436c-.42.239-.738.614-.899 1.06"/>'),
  subscript: lucideIcon('<path d="m4 5 8 8"/><path d="m12 5-8 8"/><path d="M20 19h-4c0-1.5.44-2 1.5-2.5S20 15.33 20 14c0-.47-.17-.93-.48-1.29a2.11 2.11 0 0 0-2.62-.44c-.42.24-.74.62-.9 1.07"/>'),
  highlighter: lucideIcon('<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>'),
} as const;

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
export const LOCAL_MD_HIGHLIGHT_LABEL = "高亮";
export const LOCAL_MD_CALLOUT_LABEL = "高亮块";
export const LOCAL_MD_DEFAULT_COLOR_LABEL = "默认颜色";
export const LOCAL_MD_DEFAULT_HIGHLIGHT_LABEL = "默认高亮";
export const LOCAL_MD_CLEAR_HIGHLIGHT_LABEL = "清除高亮";
export const LOCAL_MD_REMOVE_CALLOUT_LABEL = "移除高亮块";

/* -------------------------------------------------------------------------- */
/* 选区 / 状态辅助                                                             */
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
/* TopBar                                                                     */
/* -------------------------------------------------------------------------- */

type BuildTopBar = NonNullable<TopBarFeatureConfig["buildTopBar"]>;
type BuildToolbar = NonNullable<ToolbarFeatureConfig["buildToolbar"]>;

function isUndoDisabled(ctx: Ctx): boolean {
  return undoDepth(stateOf(ctx)) === 0;
}

function isRedoDisabled(ctx: Ctx): boolean {
  return redoDepth(stateOf(ctx)) === 0;
}

export const buildLocalMarkdownTopBar: BuildTopBar = (builder) => {
  // 标题组：标题选择器 + 撤销 / 重做（Crepe 默认只有快捷键）。
  const heading = builder.getGroup("heading");
  heading.addItem("undo", {
    icon: LOCAL_MD_TOOLBAR_ICONS.undo,
    label: "撤销",
    active: () => false,
    disabled: isUndoDisabled,
    onRun: (ctx) => { ctx.get(commandsCtx).call(undoCommand.key); },
  });
  heading.addItem("redo", {
    icon: LOCAL_MD_TOOLBAR_ICONS.redo,
    label: "重做",
    active: () => false,
    disabled: isRedoDisabled,
    onRun: (ctx) => { ctx.get(commandsCtx).call(redoCommand.key); },
  });

  // 格式组：原有 加粗/斜体/删除线/行内代码 + 下划线/上下标/文字颜色/高亮。
  const formatting = builder.getGroup("formatting");
  formatting.addItem("underline", {
    icon: LOCAL_MD_TOOLBAR_ICONS.underline,
    label: "下划线",
    active: (ctx) => isMarkActive(stateOf(ctx), underlineSchema.type(ctx)),
    disabled: selectionInFrontmatter,
    onRun: (ctx) => { ctx.get(commandsCtx).call(toggleUnderlineCommand.key); },
  });
  formatting.addItem("superscript", {
    icon: LOCAL_MD_TOOLBAR_ICONS.superscript,
    label: "上标",
    active: (ctx) => isMarkActive(stateOf(ctx), superscriptSchema.type(ctx)),
    disabled: selectionInFrontmatter,
    onRun: (ctx) => { ctx.get(commandsCtx).call(toggleSuperscriptCommand.key); },
  });
  formatting.addItem("subscript", {
    icon: LOCAL_MD_TOOLBAR_ICONS.subscript,
    label: "下标",
    active: (ctx) => isMarkActive(stateOf(ctx), subscriptSchema.type(ctx)),
    disabled: selectionInFrontmatter,
    onRun: (ctx) => { ctx.get(commandsCtx).call(toggleSubscriptCommand.key); },
  });
  formatting.addItem("text-color", {
    icon: "",
    label: LOCAL_MD_TEXT_COLOR_LABEL,
    active: (ctx) => isMarkActive(stateOf(ctx), textColorSchema.type(ctx)),
    disabled: selectionInFrontmatter,
    selector: {
      activeLabel: (ctx) => activeTextColorLabel(stateOf(ctx), textColorSchema.type(ctx)) ?? LOCAL_MD_TEXT_COLOR_LABEL,
      options: [
        {
          label: LOCAL_MD_DEFAULT_COLOR_LABEL,
          onSelect: (ctx) => { ctx.get(commandsCtx).call(clearTextColorCommand.key); },
        },
        ...LOCAL_MD_TEXT_COLORS.map((item) => ({
          label: item.label,
          onSelect: (ctx: Ctx) => { ctx.get(commandsCtx).call(setTextColorCommand.key, item.color); },
        })),
      ],
    },
  });
  formatting.addItem("highlight", {
    icon: "",
    label: LOCAL_MD_HIGHLIGHT_LABEL,
    active: (ctx) => isMarkActive(stateOf(ctx), highlightSchema.type(ctx)),
    disabled: selectionInFrontmatter,
    selector: {
      activeLabel: (ctx) => {
        const color = activeHighlightColor(stateOf(ctx), highlightSchema.type(ctx));
        if (color === undefined || color === null) return LOCAL_MD_HIGHLIGHT_LABEL;
        return HIGHLIGHT_COLOR_LABELS[color] + "高亮";
      },
      options: [
        {
          label: LOCAL_MD_DEFAULT_HIGHLIGHT_LABEL,
          onSelect: (ctx) => { setHighlightAtSelection(ctx, "default"); },
        },
        ...LOCAL_MD_HIGHLIGHT_COLORS.map((item) => ({
          label: item.label,
          onSelect: (ctx: Ctx) => { setHighlightAtSelection(ctx, item.id); },
        })),
        {
          label: LOCAL_MD_CLEAR_HIGHLIGHT_LABEL,
          onSelect: (ctx) => { setHighlightAtSelection(ctx, "clear"); },
        },
      ],
    },
  });

  // 插入组：原有 链接/图片/表格/脚注 + 高亮块（Callout）。
  const insert = builder.getGroup("insert");
  insert.addItem("callout", {
    icon: "",
    label: LOCAL_MD_CALLOUT_LABEL,
    active: (ctx) => Boolean(getCalloutAtSelection(stateOf(ctx))),
    disabled: selectionTouchesFrontmatter,
    selector: {
      activeLabel: (ctx) => {
        const info = getCalloutAtSelection(stateOf(ctx));
        return info ? info.label + LOCAL_MD_CALLOUT_LABEL : LOCAL_MD_CALLOUT_LABEL;
      },
      options: [
        ...CALLOUT_TYPES.map((type) => ({
          label: type.label,
          onSelect: (ctx: Ctx) => {
            const commands = ctx.get(commandsCtx);
            if (getCalloutAtSelection(stateOf(ctx))) commands.call(setCalloutTypeCommand.key, type.id);
            else commands.call(insertCalloutCommand.key, { type: type.id });
          },
        })),
        {
          label: LOCAL_MD_REMOVE_CALLOUT_LABEL,
          onSelect: (ctx) => {
            if (!getCalloutAtSelection(stateOf(ctx))) return;
            ctx.get(commandsCtx).call(unwrapCalloutCommand.key);
          },
        },
      ],
    },
  });
};

/* -------------------------------------------------------------------------- */
/* 选区浮栏                                                                    */
/* -------------------------------------------------------------------------- */

export const buildLocalMarkdownToolbar: BuildToolbar = (builder) => {
  const formatting = builder.getGroup("formatting");
  formatting.addItem("underline", {
    icon: LOCAL_MD_TOOLBAR_ICONS.underline,
    label: "下划线",
    active: (ctx) => isMarkActive(stateOf(ctx), underlineSchema.type(ctx)),
    onRun: (ctx) => { ctx.get(commandsCtx).call(toggleUnderlineCommand.key); },
  });
  formatting.addItem("highlight", {
    icon: LOCAL_MD_TOOLBAR_ICONS.highlighter,
    label: "高亮",
    active: (ctx) => isMarkActive(stateOf(ctx), highlightSchema.type(ctx)),
    onRun: (ctx) => {
      const state = stateOf(ctx);
      const active = isMarkActive(state, highlightSchema.type(ctx));
      setHighlightAtSelection(ctx, active ? "clear" : "default");
    },
  });
};
