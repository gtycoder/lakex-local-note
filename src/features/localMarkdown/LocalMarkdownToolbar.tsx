/**
 * 本地 Markdown 工具栏（261229）：顶部固定栏 + 选区浮动栏。
 *
 * 视觉/顺序对齐 Lakex 文档工具栏：
 *  · 顶部：+ | 撤销 重做 格式刷 清除格式 | 正文▾ 加粗 斜体 删除线 下划线 更多文本样式▾ | 文字颜色 背景色 | 无序列表 有序列表 | 待办 链接 引用 分割线
 *    （Lakex 里 Markdown 不能承载的排版/校对/翻译/素材库等不渲染；查找与大纲由工作区自建，见 LOCAL-MARKDOWN.md；
 *      图片/表格/代码块/公式/高亮块等插入项按 Lakex 归入 + 面板：搜索框 + 最近使用 + 基础/布局和样式/程序员，
 *      只保留 Markdown 能落盘的 7 项，见 LocalMarkdownInsertPanel.tsx）；
 *  · 浮动（261231 与 Lakex 浮栏同构）：清除格式 | 正文/标题▾ | 加粗 斜体 删除线 下划线 |
 *    文字颜色 高亮 | 列表▾（无序/有序/待办）| 更多（字号›、上标/下标/行内代码、引用/链接）；
 *  · 复用 Lakex 的 .ne-ui-toolbar / .ne-ui-toolbar-* / .ne-icon 类与图标 sprite（lakexToolbarIcons.ts）。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from "react";
import { EditorStatus, editorViewCtx, type Editor } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { NodeSelection } from "@milkdown/kit/prose/state";
import { Overlay } from "../../components/ui/Overlay";
import { ColorPalette as AppColorPalette } from "../../components/ui/ColorPalette";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import { computeToolbarPosition, TOOLBAR_MARGIN } from "../editor/selectionToolbar/selectionToolbarModel";
import {
  LOCAL_MD_CLEAR_HIGHLIGHT_LABEL,
  LOCAL_MD_DEFAULT_COLOR_LABEL,
  LOCAL_MD_DEFAULT_FONT_SIZE,
  LOCAL_MD_DEFAULT_HIGHLIGHT_LABEL,
  LOCAL_MD_FONT_SIZES,
  LOCAL_MD_FONT_SIZE_LABEL,
  LOCAL_MD_HIGHLIGHT_COLORS,
  LOCAL_MD_HIGHLIGHT_LABEL,
  LOCAL_MD_TEXT_COLORS,
  LOCAL_MD_TEXT_COLOR_LABEL,
  applyCalloutType,
  applyFontSizeAtSelection,
  applyFormatPainterFormat,
  applyTextColorAtSelection,
  captureFormatPainterFormat,
  readLocalMdToolbarState,
  runLocalMdCommand,
  setHeadingAtSelection,
  setHighlightAtSelection,
  type HighlightChoice,
  type LocalMdCommand,
  type LocalMdPainterFormat,
  type LocalMdToolbarState,
} from "./editorToolbar";
import { LakexIcon } from "./LakexIcon";
import { LocalMarkdownInsertPanel } from "./LocalMarkdownInsertPanel";
import { ensureLocalMdLakexIconSprite, type LocalMdLakexIconKey } from "./lakexToolbarIcons";
import type { HighlightColorId } from "./obsidianSyntax";

/* -------------------------------------------------------------------------- */
/* 基础件                                                                     */
/* -------------------------------------------------------------------------- */

const BTN_BASE = "ant-btn ne-ui-toolbar-button ne-toolbar-widget ne-ui-t-button";
const BTN_TOGGLE = "ant-btn ant-btn-default ne-toolbar-widget ne-ui-toolbar-status-button ne-ui-toolbar-toggle-button ne-ui-t-button";
const BTN_LIST = "ant-btn ant-btn-default ne-toolbar-widget ne-ui-toolbar-status-button ne-ui-toolbar-list ne-ui-toolbar-toggle-button ne-ui-t-button";
const BTN_DBL = "ant-btn ant-btn-default ne-toolbar-widget ne-ui-toolbar-dbl-status-button ne-ui-toolbar-dbl-toggle-button ne-ui-t-button";
const BTN_CLEAR = "ant-btn ne-ui-toolbar-button ne-ui-toolbar-clear-format ne-toolbar-widget ne-ui-t-button";
const BTN_DROPDOWN = "ant-btn ant-dropdown-trigger ne-ui-toolbar-dropdown-button ne-toolbar-widget ne-ui-toolbar-arrow-button ne-ui-t-button";
const BTN_SELECT = "ant-btn ant-dropdown-trigger ne-ui-toolbar-select-button ne-toolbar-widget ne-ui-toolbar-arrow-button ne-ui-t-button";

function Arrow() {
  return <span className="ne-ui-toolbar-arrow-down" aria-hidden="true" />;
}

function IconButton({ icon, label, hotkey, active, disabled, className, iconSize, onClick }: {
  icon: LocalMdLakexIconKey;
  label: string;
  hotkey?: string;
  active?: boolean;
  disabled?: boolean;
  className: string;
  iconSize?: 18;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      className={className + (active ? " checked" : "")}
      title={hotkey ? label + " " + hotkey : label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onClick={onClick}
    >
      <LakexIcon icon={icon} size={iconSize} />
    </button>
  );
}

function ToolbarMenu({ children, ariaLabel }: { children: ReactNode; ariaLabel?: string }) {
  return (
    <ul className="ant-dropdown-menu ant-dropdown-menu-root ant-dropdown-menu-vertical ant-dropdown-menu-light ne-ui-select-menu mdstudio-toolbar-menu" role="menu" aria-label={ariaLabel} onMouseDown={(event) => event.preventDefault()}>
      {children}
    </ul>
  );
}

function MenuItem({ icon, label, shortcut, selected, disabled, onClick }: {
  icon?: LocalMdLakexIconKey;
  label: string;
  shortcut?: string;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <li
      role="menuitem"
      aria-disabled={disabled || undefined}
      className={"ant-dropdown-menu-item ne-ui-select-item mdstudio-toolbar-menu__item" + (selected ? " ant-dropdown-menu-item-selected" : "") + (disabled ? " mdstudio-toolbar-menu__item--disabled" : "")}
      onClick={() => { if (!disabled) onClick(); }}
    >
      <span className="mdstudio-toolbar-menu__check">{selected ? <LakexIcon icon="check" /> : null}</span>
      {icon ? <span className="mdstudio-toolbar-menu__icon"><LakexIcon icon={icon} /></span> : null}
      <span className="mdstudio-toolbar-menu__label">{label}</span>
      {shortcut ? <span className="ne-ui-command-style">{shortcut}</span> : null}
    </li>
  );
}

function fontSizeLabel(size: number | null): string {
  return `${size ?? LOCAL_MD_DEFAULT_FONT_SIZE}px`;
}

/** 字号下拉：Lakex 档位 12–48px；当前无行内字号时视为默认 15px（选中它等价于清除行内字号）。 */
function FontSizeMenu({ activeSize, disabled, onPick }: {
  activeSize: number | null;
  disabled?: boolean;
  onPick: (size: number) => void;
}) {
  const selectedSize = activeSize ?? LOCAL_MD_DEFAULT_FONT_SIZE;
  return (
    <ToolbarMenu ariaLabel={LOCAL_MD_FONT_SIZE_LABEL}>
      {LOCAL_MD_FONT_SIZES.map((size) => (
        <MenuItem
          key={size}
          label={`${size}px`}
          selected={selectedSize === size}
          disabled={disabled}
          onClick={() => onPick(size)}
        />
      ))}
    </ToolbarMenu>
  );
}

function ToolbarPopover({ open, anchor, onDismiss, children, className, label, side = "below" }: {
  open: boolean;
  anchor: HTMLElement | null;
  onDismiss: () => void;
  children: ReactNode | ((state: { placed: boolean }) => ReactNode);
  className?: string;
  label?: string;
  side?: "below" | "right";
}) {
  const { surfaceRef, style, placed } = usePopoverPosition({ open, anchor, align: "start", side, gap: 4 });
  if (!open) return null;
  return (
    <Overlay
      open
      kind="popover"
      onDismiss={onDismiss}
      label={label}
      surfaceRef={surfaceRef}
      style={style ?? undefined}
      surfaceClassName={"mdstudio-toolbar-popover lakex-default-theme " + (className ?? "")}
    >
      {typeof children === "function" ? children({ placed }) : children}
    </Overlay>
  );
}

/* -------------------------------------------------------------------------- */
/* 状态 / 命令辅助                                                            */
/* -------------------------------------------------------------------------- */

function useToolbarState(editor: Editor | null, version: number): LocalMdToolbarState | null {
  return useMemo(() => {
    if (!editor || editor.status !== EditorStatus.Created) return null;
    try { return editor.action((ctx) => readLocalMdToolbarState(ctx)); } catch { return null; }
  }, [editor, version]);
}

function exec(editor: Editor, command: LocalMdCommand): void {
  try { editor.action((ctx) => { runLocalMdCommand(ctx, command); }); } catch { /* 编辑器销毁竞态 */ }
}

function execAction(editor: Editor, action: (ctx: Ctx) => void): void {
  try { editor.action(action); } catch { /* 编辑器销毁竞态 */ }
}

const HEADING_OPTIONS: readonly { readonly level: number | null; readonly label: string; readonly icon: LocalMdLakexIconKey }[] = [
  { level: null, label: "正文", icon: "editor-paragraph" },
  { level: 1, label: "标题1", icon: "editor-h1" },
  { level: 2, label: "标题2", icon: "editor-h2" },
  { level: 3, label: "标题3", icon: "editor-h3" },
  { level: 4, label: "标题4", icon: "editor-h4" },
  { level: 5, label: "标题5", icon: "editor-h5" },
  { level: 6, label: "标题6", icon: "editor-h6" },
];

/** 浮栏「列表」下拉：无序第一位（261231 用户定稿，与 Lakex 同序）。 */
const FLOAT_LIST_ITEMS: readonly { readonly key: "unorderedList" | "orderedList" | "taskList"; readonly label: string; readonly icon: LocalMdLakexIconKey }[] = [
  { key: "unorderedList", label: "无序列表", icon: "editor-unorderedList" },
  { key: "orderedList", label: "有序列表", icon: "editor-orderedList" },
  { key: "taskList", label: "待办列表", icon: "editor-taskList" },
];

/** 浮栏「更多」行内组：与 Lakex 固定栏「更多文本样式」同组同序（上标/下标/行内代码）。 */
const FLOAT_MORE_INLINE_ITEMS: readonly { readonly key: "superscript" | "subscript" | "inlineCode"; readonly label: string; readonly icon: LocalMdLakexIconKey }[] = [
  { key: "superscript", label: "上标", icon: "t-superscript" },
  { key: "subscript", label: "下标", icon: "t-subscript" },
  { key: "inlineCode", label: "行内代码", icon: "t-code" },
];

/** 浮栏「更多」其余组：引用/链接（低频，收进更多）。 */
const FLOAT_MORE_OTHER_ITEMS: readonly { readonly key: "quote" | "link"; readonly label: string; readonly icon: LocalMdLakexIconKey }[] = [
  { key: "quote", label: "引用", icon: "editor-quote" },
  { key: "link", label: "链接", icon: "editor-link" },
];

/* -------------------------------------------------------------------------- */
/* 颜色按钮 / 面板                                                            */
/* -------------------------------------------------------------------------- */

type ColorVariant = "text" | "bg";
type HighlightGlyphTone = HighlightColorId | "default";

/** Lakex 工具栏的「反显」颜色图标：A 下划线（文字色）/ 高亮条（背景色）跟随当前生效色，而非固定红/黄。 */
function ColorGlyph({ variant, textColor, highlightTone }: { variant: ColorVariant; textColor?: string; highlightTone?: HighlightGlyphTone }) {
  if (variant === "text") {
    return (
      <svg className="mdstudio-color-glyph" data-color-glyph="text" width="18" height="18" viewBox="0 0 256 257" aria-hidden="true">
        <g fill="none">
          <path className="mdstudio-color-glyph__tone" fill={textColor ?? "currentColor"} d="M50 219h156c6.075 0 11 4.925 11 11 0 6.076-4.925 11-11 11H50c-6.075 0-11-4.924-11-11 0-6.075 4.925-11 11-11Z" />
          <path fill="currentColor" d="M111.343 34.684c3.456-9.321 13.815-14.075 23.136-10.618a18 18 0 0 1 10.49 10.285l.144.378 53.272 144.82c1.907 5.182-.75 10.93-5.933 12.837-5.094 1.873-10.732-.66-12.735-5.667l-.102-.266L128.21 46.714 76.376 186.478c-1.887 5.089-7.478 7.727-12.585 5.994l-.268-.096c-5.09-1.887-7.728-7.477-5.994-12.585l.095-.268 53.719-144.839Z" />
          <path fill="currentColor" d="M160 121c5.523 0 10 4.478 10 10 0 5.43-4.327 9.848-9.72 9.997L160 141H94c-5.523 0-10-4.477-10-10 0-5.429 4.327-9.847 9.72-9.996L94 121h66Z" />
        </g>
      </svg>
    );
  }
  return (
    <svg className="mdstudio-color-glyph" data-color-glyph="bg" data-highlight={highlightTone ?? "yellow"} width="18" height="18" viewBox="0 0 256 256" aria-hidden="true">
      <g fill="none">
        <g fill="currentColor">
          <path d="m66.639 149.097 40.446 40.446c4.57 4.57 11.978 4.57 16.546 0l32.669-32.668c4.569-4.57 4.569-11.977 0-16.546l-40.447-40.447c-4.57-4.569-11.977-4.569-16.546 0l-32.668 32.669c-4.57 4.568-4.57 11.977 0 16.546Zm18.597-8.272 22.345-22.345 30.122 30.123-22.344 22.344-30.123-30.122Z" />
          <path d="m44.797 189.337 36.28-36.255a2.202 2.202 0 0 1 3.112 0l20.348 20.349a2.2 2.2 0 0 1 0 3.11l-20.32 20.322a8.8 8.8 0 0 1-5.865 2.569l-28.62 1.17a6.6 6.6 0 0 1-4.935-11.264Z" />
          <path d="m80.837 91.973 84.57 84.57c4.57 4.569 11.977 4.569 16.546 0l54.872-54.872c4.57-4.57 4.57-11.977 0-16.546l-84.57-84.57c-4.57-4.57-11.977-4.57-16.546 0L80.837 75.426c-4.57 4.57-4.57 11.977 0 16.547Zm18.597-8.274 44.548-44.547 74.246 74.246-44.548 44.548-74.246-74.247Z" />
        </g>
        <path className="mdstudio-color-glyph__tone" d="M51 218h154c6.075 0 11 4.925 11 11s-4.925 11-11 11H51c-6.075 0-11-4.925-11-11s4.925-11 11-11Z" />
      </g>
    </svg>
  );
}

function ColorSplitButton({ variant, open, onApply, onOpen, label, hotkey, compact, glyphColor, highlightTone }: {
  variant: ColorVariant;
  open: boolean;
  onApply: () => void;
  onOpen: (anchor: HTMLElement) => void;
  label: string;
  hotkey?: string;
  compact?: boolean;
  glyphColor?: string;
  highlightTone?: HighlightGlyphTone;
}) {
  return (
    <div className={"ne-ui-toolbar-color ne-toolbar-widget" + (compact ? " mdstudio-color-split--float" : " ne-ui-toolbar-color-button") + (variant === "bg" ? " ne-ui-toolbar-bg-color" : "") + (open ? " ne-ui-dropdown-open" : "")} data-ne-button-arrow="true">
      <button type="button" className="ant-btn ne-ui-toolbar-color-show-button ne-ui-t-button" title={hotkey ? label + " " + hotkey : label} aria-label={label} onClick={onApply}>
        <ColorGlyph variant={variant} textColor={glyphColor} highlightTone={highlightTone} />
      </button>
      <button type="button" className="ant-btn ne-ui-toolbar-color-dropdown-button ant-dropdown-trigger ne-ui-t-button" title={`选择${label}`} aria-label={`选择${label}`} aria-expanded={open} onClick={(event) => onOpen(event.currentTarget)}>
        <span className="mdstudio-color-caret" aria-hidden="true" />
      </button>
    </div>
  );
}

/** 高亮色板：只保留 Obsidian 原生六色 + 默认/清除；色块取实际渲染用的同一组高亮底色（不再用与实际不符的 emoji）。 */
function HighlightPalette({ activeColor, onPick }: { activeColor: string | null; onPick: (choice: HighlightChoice | string | null) => void }) {
  return (
    <div className="mdstudio-color-palette" role="group" aria-label="背景颜色">
      <button type="button" className={"mdstudio-color-row" + (activeColor === "default" ? " is-active" : "")} aria-pressed={activeColor === "default"} onClick={() => onPick("default")}>
        <span className={"mdstudio-color-option__swatch mdstudio-color-option__swatch--highlight-default" + (activeColor === "default" ? " is-active" : "")} aria-hidden="true">
          {activeColor === "default" ? <span className="mdstudio-color-highlight-check" aria-hidden="true"><LakexIcon icon="check" /></span> : null}
        </span>
        <span>{LOCAL_MD_DEFAULT_HIGHLIGHT_LABEL}</span>
      </button>
      <div className="mdstudio-color-grid">
        {LOCAL_MD_HIGHLIGHT_COLORS.map((item) => {
          const active = activeColor === item.id;
          return (
            <button key={item.id} type="button" className={"mdstudio-color-swatch-btn" + (active ? " is-active" : "")} title={item.label} aria-label={item.label} aria-pressed={active} onClick={() => onPick(item.id)}>
              <span className={`mdstudio-color-option__swatch mdstudio-color-option__swatch--highlight-${item.id}`} aria-hidden="true">
                {active ? <span className="mdstudio-color-highlight-check" aria-hidden="true"><LakexIcon icon="check" /></span> : null}
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" className="mdstudio-color-row" onClick={() => onPick("clear")}>
        <span>{LOCAL_MD_CLEAR_HIGHLIGHT_LABEL}</span>
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 顶部工具栏                                                                 */
/* -------------------------------------------------------------------------- */

type TopMenuKind = "insert" | "style" | "fontSize" | "more" | "color" | "bg";

export interface LocalMarkdownTopBarProps {
  editor: Editor | null;
  version: number;
  hostRef: RefObject<HTMLDivElement | null>;
  /** 261231 第四轮：`+` 面板「图片」直接弹系统文件选择器（缺省时退回旧空图片块占位，供既有嵌入/测试）。 */
  onPickImages?: () => void;
}

export function LocalMarkdownTopBar({ editor, version, hostRef, onPickImages }: LocalMarkdownTopBarProps) {
  const state = useToolbarState(editor, version);
  const [openMenu, setOpenMenu] = useState<{ kind: TopMenuKind; anchor: HTMLElement } | null>(null);
  const [lastTextColor, setLastTextColor] = useState<string>(LOCAL_MD_TEXT_COLORS[1]?.color ?? LOCAL_MD_TEXT_COLORS[0]?.color ?? "#ff4d4f");
  const [lastHighlight, setLastHighlight] = useState<HighlightColorId>("yellow");
  const [painterFormat, setPainterFormat] = useState<LocalMdPainterFormat | null>(null);
  const painterRef = useRef<LocalMdPainterFormat | null>(null);
  painterRef.current = painterFormat;

  useEffect(() => { ensureLocalMdLakexIconSprite(); }, []);
  useEffect(() => { setOpenMenu(null); setPainterFormat(null); }, [editor]);

  // 格式刷：开启后，下一次在编辑器内的鼠标释放（完成选区）应用记录的格式并退出刷形态。
  useEffect(() => {
    if (!painterFormat || !editor) return;
    const onMouseUp = (event: MouseEvent) => {
      const host = hostRef.current;
      const target = event.target;
      if (!host || !(target instanceof Node) || !host.contains(target)) return;
      const format = painterRef.current;
      if (!format) return;
      execAction(editor, (ctx) => { applyFormatPainterFormat(ctx, format); });
      setPainterFormat(null);
    };
    document.addEventListener("mouseup", onMouseUp, true);
    return () => document.removeEventListener("mouseup", onMouseUp, true);
  }, [painterFormat, editor, hostRef]);

  const closeMenu = useCallback(() => { setOpenMenu(null); }, []);
  const toggleMenu = useCallback((kind: TopMenuKind, anchor: HTMLElement) => {
    setOpenMenu((current) => current?.kind === kind && current.anchor === anchor ? null : { kind, anchor });
  }, []);

  if (!editor || !state) return null;

  const headingLabel = state.headingLevel === null ? "正文" : "标题" + state.headingLevel;
  const formatDisabled = state.inFrontmatter;
  const blockDisabled = state.touchesFrontmatter;
  const moreActive = state.superscript || state.subscript || state.inlineCode;

  const onPickHighlight = (choice: HighlightChoice | string | null) => {
    const next: HighlightChoice = choice === null || choice === "default" ? "default" : (choice as HighlightChoice);
    execAction(editor, (ctx) => { setHighlightAtSelection(ctx, next); });
    if (next !== "clear" && next !== "default") setLastHighlight(next);
    closeMenu();
  };

  const activeTextColor = state.textColor;
  const activeHighlightId = state.highlight === undefined ? null : state.highlight === null ? "default" : state.highlight;

  return (
    <>
      <div className="mdstudio-lakex-topbar" onMouseDown={(event) => event.preventDefault()}>
        <div className="ne-ui-toolbar mdstudio-lakex-toolbar lakex-default-theme" role="toolbar" aria-label="Markdown 编辑工具栏">
          <div className="ne-ui-inner-toolbar">
            <div className="ne-ui-toolbar-content">
              <span className="ne-toolbar-widget">
                <button
                  type="button"
                  data-testid="md-toolbar-insert"
                  className={"ant-btn ne-ui-toolbar-card-select-button ne-ui-toolbar-button ne-ui-toolbar-insert-card" + (openMenu?.kind === "insert" ? " ne-ui-menu-open" : "")}
                  aria-label="插入" title="插入" aria-haspopup="menu" aria-expanded={openMenu?.kind === "insert"}
                  onClick={(event) => toggleMenu("insert", event.currentTarget)}
                >
                  <LakexIcon icon="t-insert-card" size={18} />
                </button>
              </span>
              <div className="ne-toolbar-widget ne-ui-divider" />
              <IconButton icon="editor-undo" label="撤销" hotkey="⌘Z" className={BTN_BASE} disabled={!state.canUndo} onClick={() => exec(editor, "undo")} />
              <IconButton icon="editor-redo" label="重做" hotkey="⌘⇧Z" className={BTN_BASE} disabled={!state.canRedo} onClick={() => exec(editor, "redo")} />
              <IconButton
                icon="editor-formatPainter" label="格式刷" className={BTN_DBL}
                active={painterFormat !== null} disabled={formatDisabled}
                onClick={() => {
                  if (painterFormat) { setPainterFormat(null); return; }
                  try {
                    const format = editor.action((ctx) => captureFormatPainterFormat(ctx));
                    setPainterFormat(format);
                  } catch { /* ignore */ }
                }}
              />
              <IconButton icon="editor-clearFormat" label="清除格式" className={BTN_CLEAR} disabled={formatDisabled} onClick={() => exec(editor, "clearFormat")} />
              <div className="ne-toolbar-widget ne-ui-divider" />
              <button
                type="button"
                data-ne-button-arrow="true"
                title="正文与标题" aria-label="正文与标题" aria-haspopup="menu" aria-expanded={openMenu?.kind === "style"}
                className={BTN_SELECT + " ne-ui-toolbar-format" + (openMenu?.kind === "style" ? " ant-dropdown-open" : "")}
                disabled={blockDisabled}
                onClick={(event) => toggleMenu("style", event.currentTarget)}
              >
                <div className="ne-ui-toolbar-select-value">{headingLabel}</div>
                <Arrow />
              </button>
              <button
                type="button"
                data-ne-button-arrow="true"
                title={LOCAL_MD_FONT_SIZE_LABEL} aria-label={LOCAL_MD_FONT_SIZE_LABEL} aria-haspopup="menu" aria-expanded={openMenu?.kind === "fontSize"}
                className={BTN_SELECT + " ne-ui-toolbar-fontsize" + (openMenu?.kind === "fontSize" ? " ant-dropdown-open" : "")}
                disabled={formatDisabled}
                onClick={(event) => toggleMenu("fontSize", event.currentTarget)}
              >
                <div className="ne-ui-toolbar-select-value">{fontSizeLabel(state.fontSize)}</div>
                <Arrow />
              </button>
              <IconButton icon="t-bold" label="加粗" hotkey="⌘B" className={BTN_TOGGLE} active={state.bold} disabled={formatDisabled} onClick={() => exec(editor, "bold")} />
              <IconButton icon="t-italic" label="斜体" hotkey="⌘I" className={BTN_TOGGLE} active={state.italic} disabled={formatDisabled} onClick={() => exec(editor, "italic")} />
              <IconButton icon="t-strikethrough" label="删除线" className={BTN_TOGGLE} active={state.strikethrough} disabled={formatDisabled} onClick={() => exec(editor, "strikethrough")} />
              <IconButton icon="t-underline" label="下划线" hotkey="⌘U" className={BTN_TOGGLE} active={state.underline} disabled={formatDisabled} onClick={() => exec(editor, "underline")} />
              <button
                type="button"
                title="更多文本样式" aria-label="更多文本样式" aria-haspopup="menu" aria-expanded={openMenu?.kind === "more"}
                className={BTN_DROPDOWN + (openMenu?.kind === "more" ? " ant-dropdown-open" : "") + (moreActive ? " checked" : "")}
                disabled={formatDisabled}
                onClick={(event) => toggleMenu("more", event.currentTarget)}
              >
                <LakexIcon icon="t-moremark" />
                <Arrow />
              </button>
              <div className="ne-toolbar-widget ne-ui-divider" />
              <ColorSplitButton
                variant="text" label={LOCAL_MD_TEXT_COLOR_LABEL} hotkey="⌘⇧C"
                glyphColor={state.textColor ?? lastTextColor}
                open={openMenu?.kind === "color"}
                onApply={() => {
                  if (activeTextColor) execAction(editor, (ctx) => { applyTextColorAtSelection(ctx, null); });
                  else execAction(editor, (ctx) => { applyTextColorAtSelection(ctx, lastTextColor); });
                }}
                onOpen={(anchor) => toggleMenu("color", anchor)}
              />
              <ColorSplitButton
                variant="bg" label={LOCAL_MD_HIGHLIGHT_LABEL}
                highlightTone={state.highlight === undefined ? lastHighlight : (state.highlight ?? "default")}
                open={openMenu?.kind === "bg"}
                onApply={() => {
                  if (state.highlight !== undefined) execAction(editor, (ctx) => { setHighlightAtSelection(ctx, "clear"); });
                  else execAction(editor, (ctx) => { setHighlightAtSelection(ctx, lastHighlight); });
                }}
                onOpen={(anchor) => toggleMenu("bg", anchor)}
              />
              <div className="ne-toolbar-widget ne-ui-divider" />
              <IconButton icon="editor-unorderedList" label="无序列表" className={BTN_LIST} active={state.unorderedList} disabled={blockDisabled} onClick={() => exec(editor, "unorderedList")} />
              <IconButton icon="editor-orderedList" label="有序列表" className={BTN_LIST} active={state.orderedList} disabled={blockDisabled} onClick={() => exec(editor, "orderedList")} />
              <div className="ne-toolbar-widget ne-ui-divider" />
              <IconButton icon="editor-taskList" label="待办列表" className={BTN_TOGGLE} active={state.taskList} disabled={blockDisabled} onClick={() => exec(editor, "taskList")} />
              <IconButton icon="editor-link" label="链接" className={BTN_TOGGLE} active={state.link} disabled={formatDisabled} onClick={() => exec(editor, "link")} />
              <IconButton icon="editor-quote" label="引用" className={BTN_TOGGLE} active={state.quote} disabled={blockDisabled} onClick={() => exec(editor, "quote")} />
              <IconButton icon="editor-hr" label="分割线" className={BTN_TOGGLE} disabled={blockDisabled} onClick={() => exec(editor, "hr")} />
            </div>
          </div>
        </div>
      </div>

      <ToolbarPopover open={openMenu?.kind === "insert"} anchor={openMenu?.anchor ?? null} onDismiss={closeMenu} className="mdstudio-toolbar-popover--insert" label="插入">
        {({ placed }) => (
          <LocalMarkdownInsertPanel
            autoFocusReady={placed}
            disabled={blockDisabled}
            activeCalloutType={state.calloutType}
            calloutLabel={state.calloutLabel}
            onInsert={(item) => {
              if (item.key === "image" && onPickImages) {
                onPickImages();
                closeMenu();
                return;
              }
              if (item.command) exec(editor, item.command);
              closeMenu();
            }}
            onSelectCallout={(typeId) => {
              execAction(editor, (ctx) => { applyCalloutType(ctx, typeId); });
              closeMenu();
            }}
            onRemoveCallout={() => {
              execAction(editor, (ctx) => { applyCalloutType(ctx, null); });
              closeMenu();
            }}
          />
        )}
      </ToolbarPopover>

      <ToolbarPopover open={openMenu?.kind === "style"} anchor={openMenu?.anchor ?? null} onDismiss={closeMenu} className="mdstudio-toolbar-popover--menu" label="正文与标题">
        <ToolbarMenu ariaLabel="正文与标题">
          {HEADING_OPTIONS.map((option) => (
            <MenuItem
              key={option.label}
              icon={option.icon}
              label={option.label}
              selected={state.headingLevel === option.level}
              disabled={blockDisabled}
              onClick={() => { execAction(editor, (ctx) => { setHeadingAtSelection(ctx, option.level); }); closeMenu(); }}
            />
          ))}
        </ToolbarMenu>
      </ToolbarPopover>

      <ToolbarPopover open={openMenu?.kind === "fontSize"} anchor={openMenu?.anchor ?? null} onDismiss={closeMenu} className="mdstudio-toolbar-popover--menu mdstudio-toolbar-popover--fontsize" label={LOCAL_MD_FONT_SIZE_LABEL}>
        <FontSizeMenu
          activeSize={state.fontSize}
          disabled={formatDisabled}
          onPick={(size) => {
            execAction(editor, (ctx) => { applyFontSizeAtSelection(ctx, size); });
            closeMenu();
          }}
        />
      </ToolbarPopover>

      <ToolbarPopover open={openMenu?.kind === "more"} anchor={openMenu?.anchor ?? null} onDismiss={closeMenu} className="mdstudio-toolbar-popover--menu" label="更多文本样式">
        <ToolbarMenu ariaLabel="更多文本样式">
          <MenuItem icon="t-superscript" label="上标" selected={state.superscript} disabled={formatDisabled} onClick={() => { exec(editor, "superscript"); closeMenu(); }} />
          <MenuItem icon="t-subscript" label="下标" selected={state.subscript} disabled={formatDisabled} onClick={() => { exec(editor, "subscript"); closeMenu(); }} />
          <MenuItem icon="t-code" label="行内代码" selected={state.inlineCode} disabled={formatDisabled} onClick={() => { exec(editor, "inlineCode"); closeMenu(); }} />
        </ToolbarMenu>
      </ToolbarPopover>

      {openMenu?.kind === "color" ? (
        <AppColorPalette
          anchor={openMenu.anchor}
          value={state.textColor ?? undefined}
          recentKey="local-markdown-text-color"
          defaultLabel={LOCAL_MD_DEFAULT_COLOR_LABEL}
          defaultKind="text"
          onDefault={() => {
            execAction(editor, (ctx) => { applyTextColorAtSelection(ctx, null); });
            closeMenu();
          }}
          onPick={(color) => {
            execAction(editor, (ctx) => { applyTextColorAtSelection(ctx, color); });
            setLastTextColor(color);
            closeMenu();
          }}
          onClose={closeMenu}
        />
      ) : null}
      <ToolbarPopover open={openMenu?.kind === "bg"} anchor={openMenu?.anchor ?? null} onDismiss={closeMenu} className="mdstudio-toolbar-popover--palette" label="背景颜色">
        <HighlightPalette activeColor={activeHighlightId} onPick={onPickHighlight} />
      </ToolbarPopover>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* 选区浮动工具栏                                                             */
/* -------------------------------------------------------------------------- */

type FloatMenuKind = "style" | "list" | "more" | "color" | "bg";

export interface LocalMarkdownFloatingToolbarProps {
  editor: Editor | null;
  version: number;
  hostRef: RefObject<HTMLDivElement | null>;
}

interface SelectionAnchor { left: number; top: number; width: number; height: number; }

function sameSelectionAnchor(a: SelectionAnchor | null, b: SelectionAnchor | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;
}

export function LocalMarkdownFloatingToolbar({ editor, version, hostRef }: LocalMarkdownFloatingToolbarProps) {
  const state = useToolbarState(editor, version);
  const [openMenu, setOpenMenu] = useState<{ kind: FloatMenuKind; anchor: HTMLElement } | null>(null);
  const [anchor, setAnchor] = useState<SelectionAnchor | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const [lastTextColor, setLastTextColor] = useState<string>(LOCAL_MD_TEXT_COLORS[1]?.color ?? "#ff4d4f");
  const [lastHighlight, setLastHighlight] = useState<HighlightColorId>("yellow");
  const [reposition, setReposition] = useState(0);
  /** 「更多」里的字号二级菜单（anchor = 字号行）；关闭/切换主菜单时一并清理。 */
  const [moreSub, setMoreSub] = useState<{ anchor: HTMLElement } | null>(null);
  const moreSubTimer = useRef<number | null>(null);
  /** 指针按住/拖选过程中不显示浮栏：与 Lakex 选区浮栏同口径，等松开再出现（261231 用户报）。 */
  const pressingRef = useRef(false);
  const [selectionTick, setSelectionTick] = useState(0);
  const cancelMoreSubTimer = useCallback(() => {
    if (moreSubTimer.current !== null) { window.clearTimeout(moreSubTimer.current); moreSubTimer.current = null; }
  }, []);
  const closeMoreSub = useCallback(() => { cancelMoreSubTimer(); setMoreSub(null); }, [cancelMoreSubTimer]);
  const closeMenu = useCallback(() => { cancelMoreSubTimer(); setMoreSub(null); setOpenMenu(null); }, [cancelMoreSubTimer]);
  const openMoreSub = useCallback((anchorEl: HTMLElement) => { cancelMoreSubTimer(); setMoreSub({ anchor: anchorEl }); }, [cancelMoreSubTimer]);
  const scheduleMoreSubClose = useCallback(() => {
    cancelMoreSubTimer();
    moreSubTimer.current = window.setTimeout(() => { moreSubTimer.current = null; setMoreSub(null); }, 140);
  }, [cancelMoreSubTimer]);
  const toggleMoreSub = (anchorEl: HTMLElement) => { if (moreSub) closeMoreSub(); else openMoreSub(anchorEl); };
  const toggleFloatMenu = (kind: FloatMenuKind, anchorEl: HTMLElement) => {
    cancelMoreSubTimer(); setMoreSub(null);
    setOpenMenu((current) => current?.kind === kind && current.anchor === anchorEl ? null : { kind, anchor: anchorEl });
  };

  useEffect(() => { ensureLocalMdLakexIconSprite(); }, []);
  useEffect(() => { closeMenu(); setAnchor(null); setPos(null); }, [closeMenu, editor]);
  useEffect(() => () => cancelMoreSubTimer(), [cancelMoreSubTimer]);

  const readSelectionAnchor = useCallback((): SelectionAnchor | null => {
    if (!editor || editor.status !== EditorStatus.Created) return null;
    const host = hostRef.current;
    if (!host) return null;
    if (pressingRef.current) return null;
    try {
      const editable = editor.action((ctx) => ctx.get(editorViewCtx).editable);
      if (!editable) return null;
      // 块句柄点击/菜单打开时是整块 NodeSelection：浮栏只服务文字选区，此时隐藏，避免与块菜单重叠。
      const blockSelected = editor.action((ctx) => ctx.get(editorViewCtx).state.selection instanceof NodeSelection);
      if (blockSelected) return null;
    } catch { return null; }
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const node = range.commonAncestorContainer;
    if (!(node instanceof Node) || !host.contains(node)) return null;
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;
    // 选区滚出编辑区（或滚到固定工具栏后面）时不显示，避免浮栏贴在顶栏上。
    const hostRect = host.getBoundingClientRect();
    if (rect.bottom < hostRect.top || rect.top > hostRect.bottom || rect.right < hostRect.left || rect.left > hostRect.right) return null;
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }, [editor, hostRef]);

  useEffect(() => {
    const onPointerDown = (event: Event) => {
      const host = hostRef.current;
      const target = event.target as Node | null;
      if (!host || !target || !host.contains(target)) return;
      pressingRef.current = true;
      setAnchor(null);
    };
    const endPress = () => {
      if (!pressingRef.current) return;
      pressingRef.current = false;
      setSelectionTick((value) => value + 1);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", endPress, true);
    document.addEventListener("pointercancel", endPress, true);
    document.addEventListener("mouseup", endPress, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", endPress, true);
      document.removeEventListener("pointercancel", endPress, true);
      document.removeEventListener("mouseup", endPress, true);
      pressingRef.current = false;
    };
  }, [hostRef]);

  useEffect(() => {
    const next = openMenu ? anchor : readSelectionAnchor();
    setAnchor((current) => {
      if (!next) return current === null ? current : null;
      if (sameSelectionAnchor(current, next)) return current;
      return next;
    });
  }, [editor, version, openMenu, anchor, readSelectionAnchor, selectionTick]);

  useEffect(() => {
    if (!anchor) return;
    let frame = 0;
    // 浮栏是 fixed：滚动时必须用当前 DOM 选区重新量 rect（否则选区滚走了浮栏还留在原处）。
    const update = () => {
      frame = 0;
      if (openMenu) return;
      const next = readSelectionAnchor();
      setAnchor((current) => sameSelectionAnchor(current, next) ? current : next);
      setReposition((value) => value + 1);
    };
    const schedule = () => { if (frame) return; frame = window.requestAnimationFrame(update); };
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [anchor, openMenu, readSelectionAnchor]);

  useLayoutEffect(() => {
    if (!anchor) { if (pos) setPos(null); return; }
    const bar = barRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const width = rect.width || 300;
    const height = rect.height || 36;
    const host = hostRef.current;
    const hostRect = host ? host.getBoundingClientRect() : null;
    const chrome = host?.parentElement?.querySelector<HTMLElement>(".mdstudio-lakex-topbar") ?? null;
    // 与 Lakex 选区浮栏同一套：上方优先、贴顶时避免钻到固定工具栏后面；再夹进编辑区（不压侧栏）。
    const topLimit = Math.max(hostRect?.top ?? 0, chrome ? chrome.getBoundingClientRect().bottom : 0) + TOOLBAR_MARGIN;
    const placed = computeToolbarPosition(
      { left: anchor.left, top: anchor.top, right: anchor.left + anchor.width, bottom: anchor.top + anchor.height, width: anchor.width, height: anchor.height },
      { width, height },
      { width: window.innerWidth, height: window.innerHeight },
      topLimit,
      true,
    );
    const minLeft = (hostRect?.left ?? 0) + TOOLBAR_MARGIN;
    const maxLeft = Math.max(minLeft, Math.min(window.innerWidth, hostRect?.right ?? window.innerWidth) - width - TOOLBAR_MARGIN);
    let left = Math.min(Math.max(placed.left, minLeft), maxLeft);
    left = Math.min(Math.max(left, TOOLBAR_MARGIN), Math.max(TOOLBAR_MARGIN, window.innerWidth - width - TOOLBAR_MARGIN));
    const maxTop = Math.max(topLimit, Math.min(window.innerHeight, hostRect?.bottom ?? window.innerHeight) - height - TOOLBAR_MARGIN);
    const top = Math.min(Math.max(placed.top, topLimit), maxTop);
    setPos((current) => current && Math.abs(current.left - left) < 0.5 && Math.abs(current.top - top) < 0.5 ? current : { left, top });
  }, [anchor, anchor?.left, anchor?.top, anchor?.width, anchor?.height, version, openMenu, reposition, hostRef]);

  if (!editor || !state || !anchor) return null;

  const formatDisabled = state.inFrontmatter;
  const blockDisabled = state.touchesFrontmatter;
  const style: CSSProperties = pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 };
  const styleIcon: LocalMdLakexIconKey = state.headingLevel === null ? "editor-paragraph" : (`editor-h${state.headingLevel}` as LocalMdLakexIconKey);
  const styleTitle = state.headingLevel === null ? "正文/标题" : `正文/标题：标题${state.headingLevel}`;
  const activeList = state.unorderedList ? "unorderedList" : state.orderedList ? "orderedList" : state.taskList ? "taskList" : null;
  const activeListItem = activeList ? FLOAT_LIST_ITEMS.find((item) => item.key === activeList) : undefined;
  const listIcon: LocalMdLakexIconKey = activeListItem?.icon ?? "editor-unorderedList";
  const listTitle = activeListItem ? "列表：" + activeListItem.label : "列表";
  const moreActive = state.quote || state.superscript || state.subscript || state.inlineCode || state.link;

  return (
    <>
      <div ref={barRef} style={style} className="mdstudio-float-toolbar lakex-default-theme" role="toolbar" aria-label="文字格式工具栏" onMouseDown={(event) => event.preventDefault()}>
        <IconButton icon="editor-clearFormat" label="清除格式" className={BTN_CLEAR} disabled={formatDisabled} onClick={() => exec(editor, "clearFormat")} />
        <span className="mdstudio-float-toolbar__sep" />
        <button
          type="button"
          className={BTN_SELECT + " mdstudio-float-toolbar__fmtbtn" + (state.headingLevel !== null ? " checked" : "") + (openMenu?.kind === "style" ? " ant-dropdown-open" : "")}
          title={styleTitle} aria-label="正文/标题" aria-haspopup="menu" aria-expanded={openMenu?.kind === "style"}
          disabled={blockDisabled}
          onClick={(event) => toggleFloatMenu("style", event.currentTarget)}
        >
          <LakexIcon icon={styleIcon} />
          <Arrow />
        </button>
        <span className="mdstudio-float-toolbar__sep" />
        <IconButton icon="t-bold" label="加粗" hotkey="⌘B" className={BTN_TOGGLE} active={state.bold} disabled={formatDisabled} onClick={() => exec(editor, "bold")} />
        <IconButton icon="t-italic" label="斜体" hotkey="⌘I" className={BTN_TOGGLE} active={state.italic} disabled={formatDisabled} onClick={() => exec(editor, "italic")} />
        <IconButton icon="t-strikethrough" label="删除线" className={BTN_TOGGLE} active={state.strikethrough} disabled={formatDisabled} onClick={() => exec(editor, "strikethrough")} />
        <IconButton icon="t-underline" label="下划线" hotkey="⌘U" className={BTN_TOGGLE} active={state.underline} disabled={formatDisabled} onClick={() => exec(editor, "underline")} />
        <span className="mdstudio-float-toolbar__sep" />
        <ColorSplitButton
          variant="text" label={LOCAL_MD_TEXT_COLOR_LABEL}
          compact
          glyphColor={state.textColor ?? lastTextColor}
          open={openMenu?.kind === "color"}
          onApply={() => {
            if (state.textColor) execAction(editor, (ctx) => { applyTextColorAtSelection(ctx, null); });
            else execAction(editor, (ctx) => { applyTextColorAtSelection(ctx, lastTextColor); });
          }}
          onOpen={(anchorEl) => toggleFloatMenu("color", anchorEl)}
        />
        <ColorSplitButton
          variant="bg" label={LOCAL_MD_HIGHLIGHT_LABEL}
          compact
          highlightTone={state.highlight === undefined ? lastHighlight : (state.highlight ?? "default")}
          open={openMenu?.kind === "bg"}
          onApply={() => {
            if (state.highlight !== undefined) execAction(editor, (ctx) => { setHighlightAtSelection(ctx, "clear"); });
            else execAction(editor, (ctx) => { setHighlightAtSelection(ctx, lastHighlight); });
          }}
          onOpen={(anchorEl) => toggleFloatMenu("bg", anchorEl)}
        />
        <span className="mdstudio-float-toolbar__sep" />
        <button
          type="button"
          className={BTN_SELECT + " mdstudio-float-toolbar__fmtbtn" + (activeListItem ? " checked" : "") + (openMenu?.kind === "list" ? " ant-dropdown-open" : "")}
          title={listTitle} aria-label="列表" aria-haspopup="menu" aria-expanded={openMenu?.kind === "list"}
          disabled={blockDisabled}
          onClick={(event) => toggleFloatMenu("list", event.currentTarget)}
        >
          <LakexIcon icon={listIcon} />
          <Arrow />
        </button>
        <span className="mdstudio-float-toolbar__sep" />
        <button
          type="button"
          className={BTN_TOGGLE + " mdstudio-float-toolbar__fmtbtn" + (moreActive || openMenu?.kind === "more" ? " checked" : "") + (openMenu?.kind === "more" ? " ant-dropdown-open" : "")}
          title="更多" aria-label="更多" aria-haspopup="menu" aria-expanded={openMenu?.kind === "more"}
          onClick={(event) => toggleFloatMenu("more", event.currentTarget)}
        >
          <LakexIcon icon="more-horizontal" />
        </button>
      </div>
      <ToolbarPopover open={openMenu?.kind === "style"} anchor={openMenu?.anchor ?? null} onDismiss={closeMenu} className="mdstudio-toolbar-popover--menu" label="正文/标题">
        <ToolbarMenu ariaLabel="正文/标题">
          {HEADING_OPTIONS.map((option) => (
            <MenuItem
              key={option.label}
              icon={option.icon}
              label={option.label}
              selected={state.headingLevel === option.level}
              disabled={blockDisabled}
              onClick={() => { execAction(editor, (ctx) => { setHeadingAtSelection(ctx, option.level); }); closeMenu(); }}
            />
          ))}
        </ToolbarMenu>
      </ToolbarPopover>
      <ToolbarPopover open={openMenu?.kind === "list"} anchor={openMenu?.anchor ?? null} onDismiss={closeMenu} className="mdstudio-toolbar-popover--menu" label="列表">
        <ToolbarMenu ariaLabel="列表">
          {FLOAT_LIST_ITEMS.map((item) => (
            <MenuItem
              key={item.key}
              icon={item.icon}
              label={item.label}
              selected={state[item.key]}
              disabled={blockDisabled}
              onClick={() => { exec(editor, item.key); closeMenu(); }}
            />
          ))}
        </ToolbarMenu>
      </ToolbarPopover>
      <ToolbarPopover open={openMenu?.kind === "more"} anchor={openMenu?.anchor ?? null} onDismiss={closeMenu} className="mdstudio-toolbar-popover--menu" label="更多">
        <ToolbarMenu ariaLabel="更多">
          <li
            role="menuitem"
            aria-label={LOCAL_MD_FONT_SIZE_LABEL}
            aria-haspopup="menu"
            aria-expanded={moreSub !== null}
            aria-disabled={formatDisabled || undefined}
            className={"ant-dropdown-menu-item ne-ui-select-item mdstudio-toolbar-menu__item mdstudio-toolbar-menu__item--sub" + (formatDisabled ? " mdstudio-toolbar-menu__item--disabled" : "") + (moreSub ? " is-open" : "")}
            onMouseEnter={(event) => { if (!formatDisabled) openMoreSub(event.currentTarget); }}
            onMouseLeave={scheduleMoreSubClose}
            onClick={(event) => { event.stopPropagation(); if (!formatDisabled) toggleMoreSub(event.currentTarget); }}
          >
            <span className="mdstudio-toolbar-menu__check" />
            <span className="mdstudio-toolbar-menu__icon"><LakexIcon icon="editor-fontsize" /></span>
            <span className="mdstudio-toolbar-menu__label">{LOCAL_MD_FONT_SIZE_LABEL}</span>
            <span className="mdstudio-toolbar-menu__value">{fontSizeLabel(state.fontSize)}</span>
            <span className="mdstudio-toolbar-menu__arrow"><LakexIcon icon="arrow-right" /></span>
          </li>
          <li className="ant-dropdown-menu-item-divider mdstudio-toolbar-menu__divider" role="separator" />
          {FLOAT_MORE_INLINE_ITEMS.map((item) => (
            <MenuItem
              key={item.key}
              icon={item.icon}
              label={item.label}
              selected={state[item.key]}
              disabled={formatDisabled}
              onClick={() => { exec(editor, item.key); closeMenu(); }}
            />
          ))}
          <li className="ant-dropdown-menu-item-divider mdstudio-toolbar-menu__divider" role="separator" />
          {FLOAT_MORE_OTHER_ITEMS.map((item) => (
            <MenuItem
              key={item.key}
              icon={item.icon}
              label={item.label}
              selected={state[item.key]}
              disabled={item.key === "quote" ? blockDisabled : formatDisabled}
              onClick={() => { exec(editor, item.key); closeMenu(); }}
            />
          ))}
        </ToolbarMenu>
      </ToolbarPopover>
      <ToolbarPopover open={openMenu?.kind === "more" && moreSub !== null} anchor={moreSub?.anchor ?? null} onDismiss={closeMoreSub} side="right" className="mdstudio-toolbar-popover--menu mdstudio-toolbar-popover--fontsize" label={LOCAL_MD_FONT_SIZE_LABEL}>
        <div onMouseEnter={cancelMoreSubTimer} onMouseLeave={scheduleMoreSubClose}>
          <FontSizeMenu
            activeSize={state.fontSize}
            disabled={formatDisabled}
            onPick={(size) => {
              execAction(editor, (ctx) => { applyFontSizeAtSelection(ctx, size); });
              closeMenu();
            }}
          />
        </div>
      </ToolbarPopover>
      {openMenu?.kind === "color" ? (
        <AppColorPalette
          anchor={openMenu.anchor}
          value={state.textColor ?? undefined}
          recentKey="local-markdown-text-color"
          defaultLabel={LOCAL_MD_DEFAULT_COLOR_LABEL}
          defaultKind="text"
          onDefault={() => {
            execAction(editor, (ctx) => { applyTextColorAtSelection(ctx, null); });
            closeMenu();
          }}
          onPick={(color) => {
            execAction(editor, (ctx) => { applyTextColorAtSelection(ctx, color); });
            setLastTextColor(color);
            closeMenu();
          }}
          onClose={closeMenu}
        />
      ) : null}
      <ToolbarPopover open={openMenu?.kind === "bg"} anchor={openMenu?.anchor ?? null} onDismiss={closeMenu} className="mdstudio-toolbar-popover--palette" label="背景颜色">
        <HighlightPalette
          activeColor={state.highlight === undefined ? null : state.highlight === null ? "default" : state.highlight}
          onPick={(choice) => {
            const next: HighlightChoice = choice === null || choice === "default" ? "default" : (choice as HighlightChoice);
            execAction(editor, (ctx) => { setHighlightAtSelection(ctx, next); });
            if (next !== "clear" && next !== "default") setLastHighlight(next);
            closeMenu();
          }}
        />
      </ToolbarPopover>
    </>
  );
}
