/**
 * 本地 Markdown 格式工具栏（261228）。灵感/命令集来自 MDnotes FormatBar（MIT，Copyright (c) 2026 liqiang）。
 * 交互沿用其鼠标按键保持编辑器选区，但浮层/提示/样式全部改用本仓 Overlay / Tooltip / ln-* 设计系统。
 */
import { useState, type ReactNode } from "react";
import {
  Baseline, Bold, ChevronDown, Code, Heading, Highlighter, IndentDecrease, IndentIncrease, Italic, Link,
  List, ListChecks, ListOrdered, Minus, Quote, Redo2, Strikethrough, Subscript, Superscript, Table2, Underline, Undo2,
} from "lucide-react";
import { Menu } from "../../components/ui/Overlay";
import { Tooltip } from "../../components/ui/Tooltip";
import { ColorPalette } from "../../components/ui/ColorPalette";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import { useHeldValue } from "../../hooks/useHeldValue";
import { HIGHLIGHT_COLORS, type HighlightColorId } from "./highlightColors";
import type { FormatCommand } from "./formatCommands";
import { EMPTY_INLINE_FORMAT_STATE, type InlineFormatState } from "./inlineFormatState";

interface MenuItem {
  label?: string;
  cmd?: FormatCommand;
  key?: string;
  /** 菜单项前的色块（颜色由内容色板提供，不新造色值）。 */
  swatch?: string;
  divider?: boolean;
}

const HIGHLIGHT_COLOR_COMMANDS: Record<HighlightColorId, FormatCommand> = {
  red: "highlightRed",
  orange: "highlightOrange",
  yellow: "highlightYellow",
  green: "highlightGreen",
  blue: "highlightBlue",
  purple: "highlightPurple",
};

const HIGHLIGHT_ITEMS: MenuItem[] = [
  { label: "切换高亮", cmd: "highlight" },
  { divider: true },
  { label: "默认（无颜色）", cmd: "highlightDefault" },
  ...HIGHLIGHT_COLORS.map((color) => ({ label: color.label, cmd: HIGHLIGHT_COLOR_COMMANDS[color.id], swatch: color.color })),
  { divider: true },
  { label: "清除高亮", cmd: "highlightRemove" },
];

function ToolbarMenu({ label, icon, hint, items, onFormat, active = false }: {
  label: string;
  icon: ReactNode;
  hint: string;
  items: MenuItem[];
  onFormat: (command: FormatCommand) => void;
  active?: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = anchor !== null;
  const { surfaceRef, style } = usePopoverPosition({ open, anchor, gap: 4, margin: 8 });
  const menuStyle = useHeldValue(style);
  return (
    <>
      <Tooltip label={hint}>
        <button
          type="button"
          className={"mdstudio-fmt-btn mdstudio-fmt-btn--menu" + (active ? " is-active" : "")}
          aria-label={hint}
          aria-haspopup="menu"
          aria-expanded={open}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => setAnchor((current) => (current ? null : e.currentTarget))}
        >
          {icon}<span className="mdstudio-fmt-menu-label">{label}</span><ChevronDown size={12} aria-hidden="true" />
        </button>
      </Tooltip>
      <Menu
        open={open}
        surfaceClassName="context-menu mdstudio-format-menu"
        onDismiss={() => setAnchor(null)}
        surfaceRef={surfaceRef}
        style={menuStyle ?? { visibility: "hidden" }}
      >
        {items.map((item, index) => item.divider ? (
          <div key={"sep-" + index} className="context-menu-sep" role="separator" />
        ) : (
          <button
            key={item.cmd}
            type="button"
            role="menuitem"
            className="ln-menu__item mdstudio-fmt-menu-item"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { setAnchor(null); if (item.cmd) onFormat(item.cmd); }}
          >
            <span className="mdstudio-fmt-menu-main">
              {item.swatch && (
                <svg className="mdstudio-fmt-swatch" viewBox="0 0 12 12" aria-hidden="true">
                  <circle cx="6" cy="6" r="5.75" fill={item.swatch} />
                </svg>
              )}
              <span>{item.label}</span>
            </span>
            {item.key && <span className="mdstudio-menu-key">{item.key}</span>}
          </button>
        ))}
      </Menu>
    </>
  );
}

function TextColorButton({ onFormat, active, value }: { onFormat: (command: FormatCommand) => void; active: boolean; value?: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Tooltip label="文字颜色">
        <button
          type="button"
          className={"mdstudio-fmt-btn" + (active ? " is-active" : "")}
          aria-label="文字颜色"
          aria-haspopup="dialog"
          aria-expanded={anchor !== null}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => setAnchor((current) => (current ? null : e.currentTarget))}
        >
          <Baseline size={15} aria-hidden="true" />
        </button>
      </Tooltip>
      {anchor && (
        <ColorPalette
          anchor={anchor}
          value={value}
          recentKey="local-markdown-text-color"
          onPick={(color) => { onFormat(`textColor:${color}`); }}
          onClose={() => setAnchor(null)}
          onDefault={() => { onFormat("textColor:none"); }}
          defaultLabel="默认颜色"
          defaultKind="text"
        />
      )}
    </>
  );
}

const TOGGLE_COMMANDS = new Set<FormatCommand>([
  "bold", "italic", "strike", "underline", "superscript", "subscript", "inlineCode",
]);

export function FormatBar({ onFormat, state = EMPTY_INLINE_FORMAT_STATE }: {
  onFormat: (command: FormatCommand) => void;
  state?: InlineFormatState;
}) {
  const activeFor = (cmd: FormatCommand): boolean => {
    switch (cmd) {
      case "bold": return state.bold;
      case "italic": return state.italic;
      case "strike": return state.strike;
      case "underline": return state.underline;
      case "superscript": return state.superscript;
      case "subscript": return state.subscript;
      case "inlineCode": return state.inlineCode;
      case "highlight": return state.highlight;
      default: return false;
    }
  };
  const btn = (cmd: FormatCommand, label: string, content: ReactNode, cls = "") => (
    <Tooltip key={cmd} label={label}>
      <button
        type="button"
        className={"mdstudio-fmt-btn" + (cls ? " " + cls : "") + (activeFor(cmd) ? " is-active" : "")}
        aria-label={label}
        aria-pressed={TOGGLE_COMMANDS.has(cmd) ? activeFor(cmd) : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onFormat(cmd)}
      >{content}</button>
    </Tooltip>
  );
  return (
    <div className="mdstudio-format-bar" role="toolbar" aria-label="格式工具栏">
      <div className="mdstudio-fmt-group">
        {btn("undo", "撤销（Ctrl/⌘+Z）", <Undo2 size={15} aria-hidden="true" />)}
        {btn("redo", "重做（Ctrl/⌘+Shift+Z）", <Redo2 size={15} aria-hidden="true" />)}
      </div>
      <span className="mdstudio-fmt-sep" aria-hidden="true" />
      <div className="mdstudio-fmt-group">
        <ToolbarMenu
          label="样式"
          icon={<Heading size={15} aria-hidden="true" />}
          hint="段落样式与标题级别"
          onFormat={onFormat}
          items={[
            { label: "正文", cmd: "paragraph", key: "Ctrl/⌘+0" },
            { divider: true },
            { label: "标题 1", cmd: "h1", key: "Ctrl/⌘+1" },
            { label: "标题 2", cmd: "h2", key: "Ctrl/⌘+2" },
            { label: "标题 3", cmd: "h3", key: "Ctrl/⌘+3" },
            { label: "标题 4", cmd: "h4", key: "Ctrl/⌘+4" },
            { label: "标题 5", cmd: "h5", key: "Ctrl/⌘+5" },
            { label: "标题 6", cmd: "h6", key: "Ctrl/⌘+6" },
            { divider: true },
            { label: "提升标题级别", cmd: "headingUp" },
            { label: "降低标题级别", cmd: "headingDown" },
          ]}
        />
        {btn("h1", "一级标题（Ctrl/⌘+1）", "H1", "mdstudio-fmt-h")}
        {btn("h2", "二级标题（Ctrl/⌘+2）", "H2", "mdstudio-fmt-h")}
        {btn("h3", "三级标题（Ctrl/⌘+3）", "H3", "mdstudio-fmt-h")}
      </div>
      <span className="mdstudio-fmt-sep" aria-hidden="true" />
      <div className="mdstudio-fmt-group">
        {btn("bold", "加粗（Ctrl/⌘+B）", <Bold size={15} aria-hidden="true" />)}
        {btn("italic", "斜体（Ctrl/⌘+I）", <Italic size={15} aria-hidden="true" />)}
        {btn("underline", "下划线", <Underline size={15} aria-hidden="true" />)}
        {btn("strike", "删除线（Ctrl/⌘+Shift+X）", <Strikethrough size={15} aria-hidden="true" />)}
        <ToolbarMenu
          label="高亮"
          icon={<Highlighter size={15} aria-hidden="true" />}
          hint="高亮（Obsidian == 语法，可选六色）"
          onFormat={onFormat}
          items={HIGHLIGHT_ITEMS}
          active={state.highlight}
        />
        <TextColorButton onFormat={onFormat} active={state.hasTextColor} value={state.textColor ?? undefined} />
        {btn("superscript", "上标", <Superscript size={15} aria-hidden="true" />)}
        {btn("subscript", "下标", <Subscript size={15} aria-hidden="true" />)}
        {btn("inlineCode", "行内代码（Ctrl/⌘+E）", <Code size={15} aria-hidden="true" />)}
        {btn("link", "链接（Ctrl/⌘+K）", <Link size={15} aria-hidden="true" />)}
      </div>
      <span className="mdstudio-fmt-sep" aria-hidden="true" />
      <div className="mdstudio-fmt-group">
        {btn("quote", "引用（Ctrl/⌘+Shift+Q）", <Quote size={15} aria-hidden="true" />)}
        {btn("ul", "无序列表（Ctrl/⌘+Shift+8）", <List size={15} aria-hidden="true" />)}
        {btn("ol", "有序列表（Ctrl/⌘+Shift+7）", <ListOrdered size={15} aria-hidden="true" />)}
        {btn("todo", "待办事项（Ctrl/⌘+Shift+9）", <ListChecks size={15} aria-hidden="true" />)}
        {btn("codeblock", "代码块（Ctrl/⌘+Shift+C）", <span className="mdstudio-fmt-glyph">{'</>'}</span>)}
        {btn("hr", "分隔线", <Minus size={15} aria-hidden="true" />)}
      </div>
      <span className="mdstudio-fmt-sep" aria-hidden="true" />
      <div className="mdstudio-fmt-group">
        {btn("indent", "增加缩进", <IndentIncrease size={15} aria-hidden="true" />)}
        {btn("outdent", "减少缩进", <IndentDecrease size={15} aria-hidden="true" />)}
      </div>
      <span className="mdstudio-fmt-sep" aria-hidden="true" />
      <div className="mdstudio-fmt-group">
        <ToolbarMenu
          label="表格"
          icon={<Table2 size={15} aria-hidden="true" />}
          hint="表格：插入、增删行列"
          onFormat={onFormat}
          items={[
            { label: "插入表格（3 × 3）", cmd: "tableInsert" },
            { divider: true },
            { label: "上方插入行", cmd: "tableRowAbove" },
            { label: "下方插入行", cmd: "tableRowBelow" },
            { label: "左侧插入列", cmd: "tableColLeft" },
            { label: "右侧插入列", cmd: "tableColRight" },
            { divider: true },
            { label: "删除当前行", cmd: "tableDelRow" },
            { label: "删除当前列", cmd: "tableDelCol" },
            { divider: true },
            { label: "删除表格", cmd: "tableDelete" },
          ]}
        />
      </div>
    </div>
  );
}
