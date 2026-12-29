// Adapted from MDnotes v0.4.3 (web/src/components/EditorPane.tsx format helpers), MIT License,
// Copyright (c) 2026 liqiang. Source: https://gitee.com/lq-588/mdnotes
// 261228 local Markdown editor: extracted table helpers + format commands (no server/paste/save coupling).
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { redo, undo } from '@codemirror/commands';
import { planHighlightColor, planInlineToggle, type HighlightColorChoice, type InlineStyleId, type InlineTogglePlan } from './inlineStyles';
import { planHtmlInlineToggle, planHtmlTextColor } from './htmlInlineStyles';

export type FormatCommand =
  | 'paragraph' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'headingUp' | 'headingDown'
  | 'bold' | 'italic' | 'strike' | 'highlight' | 'inlineCode' | 'codeblock' | 'quote'
  | 'underline' | 'superscript' | 'subscript'
  | `textColor:${string}`
  | 'highlightDefault' | 'highlightRed' | 'highlightOrange' | 'highlightYellow' | 'highlightGreen' | 'highlightBlue' | 'highlightPurple' | 'highlightRemove'
  | 'ul' | 'ol' | 'todo' | 'link' | 'hr' | 'indent' | 'outdent' | 'undo' | 'redo'
  | 'tableInsert' | 'tableRowAbove' | 'tableRowBelow' | 'tableColLeft' | 'tableColRight'
  | 'tableDelRow' | 'tableDelCol' | 'tableDelete';

const HIGHLIGHT_COLOR_COMMANDS: Partial<Record<FormatCommand, HighlightColorChoice>> = {
  highlightDefault: 'default',
  highlightRed: 'red',
  highlightOrange: 'orange',
  highlightYellow: 'yellow',
  highlightGreen: 'green',
  highlightBlue: 'blue',
  highlightPurple: 'purple',
  highlightRemove: null,
};

function splitMdTableRow(line: string): string[] {
  const s = line.trim();
  if (!s) return [];
  const cells: string[] = [];
  let cur = '';
  let i = 0;
  let ticks = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      cur += ch + s[i + 1];
      i += 2;
      continue;
    }
    if (ch === '`') {
      let run = 1;
      while (s[i + run] === '`') run++;
      if (ticks === 0) ticks = run;
      else if (ticks === run) ticks = 0;
      cur += '`'.repeat(run);
      i += run;
      continue;
    }
    if (ch === '|' && ticks === 0) {
      cells.push(cur.trim());
      cur = '';
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  cells.push(cur.trim());
  if (s.startsWith('|')) cells.shift();
  let trailing = s.endsWith('|');
  if (trailing) {
    let bs = 0;
    for (let j = s.length - 2; j >= 0 && s[j] === '\\'; j--) bs++;
    if (bs % 2 === 1) trailing = false;
  }
  if (trailing) cells.pop();
  return cells;
}

const joinMdTableRow = (cells: string[]) => '| ' + cells.map((c) => c.trim()).join(' | ') + ' |';
const isMdTableLine = (text: string) => {
  const t = text.trim();
  return t.startsWith('|') && t.length > 1;
};
const isMdDelimiterRow = (text: string) => {
  const cells = splitMdTableRow(text);
  return cells.length > 0 && cells.every((c) => /^:?-+:?$/.test(c.replace(/\s+/g, '')));
};

function columnAtOffset(lineText: string, offset: number): number {
  let pipes = 0;
  let ticks = 0;
  let i = 0;
  const limit = Math.min(offset, lineText.length);
  while (i < limit) {
    const ch = lineText[i];
    if (ch === '\\' && i + 1 < lineText.length) {
      i += 2;
      continue;
    }
    if (ch === '`') {
      let run = 1;
      while (lineText[i + run] === '`') run++;
      if (ticks === 0) ticks = run;
      else if (ticks === run) ticks = 0;
      i += run;
      continue;
    }
    if (ch === '|' && ticks === 0) pipes++;
    i++;
  }
  const leading = lineText.trim().startsWith('|') ? 1 : 0;
  return Math.max(0, pipes - leading);
}


interface MdTableInfo {
  startLine: number;
  endLine: number;
  lines: string[];
}

function findMdTable(doc: Text, pos: number): MdTableInfo | null {
  const lineNo = doc.lineAt(pos).number;
  if (!isMdTableLine(doc.line(lineNo).text)) return null;
  let start = lineNo;
  while (start > 1 && isMdTableLine(doc.line(start - 1).text)) start--;
  let end = lineNo;
  while (end < doc.lines && isMdTableLine(doc.line(end + 1).text)) end++;
  if (end - start + 1 < 2) return null;
  const lines: string[] = [];
  for (let n = start; n <= end; n++) lines.push(doc.line(n).text);
  if (!isMdDelimiterRow(lines[1])) return null;
  return { startLine: start, endLine: end, lines };
}

/** 源码模式：对光标所在的 Markdown 表格执行增删行列 / 删除表格 */
function applySourceTableCommand(view: EditorView, command: FormatCommand): boolean {
  const { state } = view;
  const doc = state.doc;
  const sel = state.selection.main;
  const table = findMdTable(doc, sel.from);
  if (!table) return false;
  const startLine = doc.line(table.startLine);
  const endLine = doc.line(table.endLine);
  const header = splitMdTableRow(table.lines[0]);
  const aligns = splitMdTableRow(table.lines[1]);
  while (aligns.length < header.length) aligns.push('---');
  aligns.length = header.length;
  const rows = table.lines.slice(2).map((line) => {
    const cells = splitMdTableRow(line);
    while (cells.length < header.length) cells.push('');
    return cells.slice(0, header.length);
  });
  const curLine = doc.lineAt(sel.from);
  const relLine = curLine.number - table.startLine;
  const rowIndex = relLine <= 1 ? 0 : relLine - 1; // 0 = 表头，1 = 第一行数据
  const cols = header.length;
  const col = Math.max(0, Math.min(columnAtOffset(curLine.text, sel.from - curLine.from), cols - 1));

  if (command === 'tableDelete') {
    view.dispatch({
      changes: { from: startLine.from, to: endLine.to, insert: '' },
      selection: { anchor: startLine.from },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  let nextLines: string[] | null = null;
  if (command === 'tableRowAbove') {
    const at = rowIndex <= 0 ? 0 : Math.min(rowIndex - 1, rows.length);
    rows.splice(at, 0, Array(cols).fill(''));
  } else if (command === 'tableRowBelow') {
    const at = rowIndex <= 0 ? 0 : Math.min(rowIndex, rows.length);
    rows.splice(at, 0, Array(cols).fill(''));
  } else if (command === 'tableColLeft' || command === 'tableColRight') {
    const at = command === 'tableColLeft' ? col : col + 1;
    header.splice(at, 0, '');
    aligns.splice(at, 0, '---');
    rows.forEach((row) => row.splice(at, 0, ''));
  } else if (command === 'tableDelRow') {
    if (rowIndex <= 0 || rows.length === 0) return true;
    rows.splice(Math.min(rowIndex - 1, rows.length - 1), 1);
  } else if (command === 'tableDelCol') {
    if (cols <= 1) return true;
    header.splice(col, 1);
    aligns.splice(col, 1);
    rows.forEach((row) => row.splice(col, 1));
  } else {
    return false;
  }
  nextLines = [joinMdTableRow(header), joinMdTableRow(aligns), ...rows.map(joinMdTableRow)];
  view.dispatch({
    changes: { from: startLine.from, to: endLine.to, insert: nextLines.join('\n') },
    selection: { anchor: startLine.from },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export interface ApplyFormatOptions {
  /** 当前是否源码模式（渲染表格里的结构命令交给 Widget）。 */
  sourceMode: boolean;
  /** 表格内插入新表格前先失焦提交当前单元格，延迟后重入。 */
  reinvoke?: (command: FormatCommand) => void;
}

export function applyFormatCommand(view: EditorView, command: FormatCommand, opts: ApplyFormatOptions): void {
  const sourceMode = opts.sourceMode;
  const reinvoke = opts.reinvoke;
  const { state } = view;
    const doc = state.doc;
    const sel = state.selection.main;
    const { from, to } = sel;

    // 表格结构命令：渲染模式交给当前单元格所在的表格 Widget；源码模式直接改 Markdown 行
    if (command.startsWith('table') && command !== 'tableInsert') {
      const active = document.activeElement as Element | null;
      const tableRoot = active?.closest?.('.cm-lp-table-block') as HTMLElement | null;
      if (tableRoot && !sourceMode) {
        tableRoot.dispatchEvent(new CustomEvent('mdnotes-table-command', { detail: command }));
        return;
      }
      if (applySourceTableCommand(view, command)) return;
      view.focus();
      return;
    }

    /**
     * 行内样式切换统一走底层引擎（261229）：范围感知、语法树校验、嵌套/交叉/拆分/选区映射。
     * 一次事务写入，userEvent = input.format，避免和普通输入合并成同一步撤销。
     */
    type InlineDispatchPlan = Pick<InlineTogglePlan, 'from' | 'to' | 'insert' | 'anchor' | 'head'>;
    const dispatchInlinePlan = (plan: InlineDispatchPlan | null) => {
      if (!plan) {
        view.focus();
        return;
      }
      const spec: Parameters<EditorView['dispatch']>[0] = {
        selection: { anchor: plan.anchor, head: plan.head },
        scrollIntoView: true,
        userEvent: 'input.format',
      };
      if (plan.from !== plan.to || plan.insert.length > 0) {
        spec.changes = { from: plan.from, to: plan.to, insert: plan.insert };
      }
      view.dispatch(spec);
      view.focus();
    };

    const applyInlineStyle = (style: InlineStyleId) => {
      dispatchInlinePlan(planInlineToggle(doc.toString(), { anchor: sel.anchor, head: sel.head }, style));
    };

    const applyHighlightColor = (color: HighlightColorChoice) => {
      dispatchInlinePlan(planHighlightColor(doc.toString(), { anchor: sel.anchor, head: sel.head }, color));
    };

    const applyHtmlToggle = (style: 'underline' | 'superscript' | 'subscript') => {
      dispatchInlinePlan(planHtmlInlineToggle(doc.toString(), { anchor: sel.anchor, head: sel.head }, style));
    };

    const applyHtmlTextColor = (color: string | null) => {
      dispatchInlinePlan(planHtmlTextColor(doc.toString(), { anchor: sel.anchor, head: sel.head }, color));
    };

    if (command.startsWith('highlight') && command !== 'highlight' && Object.prototype.hasOwnProperty.call(HIGHLIGHT_COLOR_COMMANDS, command)) {
      applyHighlightColor(HIGHLIGHT_COLOR_COMMANDS[command] ?? null);
      return;
    }

    if (command.startsWith('textColor:')) {
      const color = command.slice('textColor:'.length);
      applyHtmlTextColor(color === 'none' ? null : color);
      return;
    }

    const mapLines = (
      transform: (text: string, lineFrom: number, index: number) => { from: number; to: number; insert: string } | null,
    ) => {
      const startLine = doc.lineAt(from).number;
      const endLine = doc.lineAt(to).number;
      const changes: { from: number; to: number; insert: string }[] = [];
      for (let n = startLine; n <= endLine; n++) {
        const ln = doc.line(n);
        const change = transform(ln.text, ln.from, n - startLine);
        if (change) changes.push(change);
      }
      if (!changes.length) return;
      const changeSet = state.changes(changes);
      const main = state.selection.main;
      view.dispatch({
        changes: changeSet,
        selection: { anchor: changeSet.mapPos(main.anchor, 1), head: changeSet.mapPos(main.head, 1) },
        scrollIntoView: true,
      });
      view.focus();
    };

    switch (command) {
      case 'bold':
        applyInlineStyle('bold');
        return;
      case 'italic':
        applyInlineStyle('italic');
        return;
      case 'strike':
        applyInlineStyle('strike');
        return;
      case 'highlight':
        applyInlineStyle('highlight');
        return;
      case 'inlineCode':
        applyInlineStyle('inlineCode');
        return;
      case 'underline':
        applyHtmlToggle('underline');
        return;
      case 'superscript':
        applyHtmlToggle('superscript');
        return;
      case 'subscript':
        applyHtmlToggle('subscript');
        return;
      case 'paragraph':
        mapLines((text, lineFrom) => {
          const m = /^(#{1,6})\s+/.exec(text);
          if (!m) return null;
          return { from: lineFrom, to: lineFrom + m[0].length, insert: '' };
        });
        return;
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        const prefix = '#'.repeat(Number(command[1])) + ' ';
        mapLines((text, lineFrom) => {
          const m = /^(#{1,6})\s+/.exec(text);
          if (m) {
            if (m[0] === prefix) return null;
            return { from: lineFrom, to: lineFrom + m[0].length, insert: prefix };
          }
          return { from: lineFrom, to: lineFrom, insert: prefix };
        });
        return;
      }
      case 'headingUp':
        mapLines((text, lineFrom) => {
          const m = /^(#{1,6})\s+/.exec(text);
          if (!m) return { from: lineFrom, to: lineFrom, insert: '# ' };
          const level = Math.max(1, m[1].length - 1);
          const prefix = '#'.repeat(level) + ' ';
          if (m[0] === prefix) return null;
          return { from: lineFrom, to: lineFrom + m[0].length, insert: prefix };
        });
        return;
      case 'headingDown':
        mapLines((text, lineFrom) => {
          const m = /^(#{1,6})\s+/.exec(text);
          if (!m) return null;
          const level = m[1].length;
          if (level >= 6) return { from: lineFrom, to: lineFrom + m[0].length, insert: '' };
          return { from: lineFrom, to: lineFrom + m[0].length, insert: '#'.repeat(level + 1) + ' ' };
        });
        return;
      case 'quote':
        mapLines((text, lineFrom) => {
          const m = /^>\s?/.exec(text);
          if (m) return { from: lineFrom, to: lineFrom + m[0].length, insert: '' };
          return { from: lineFrom, to: lineFrom, insert: '> ' };
        });
        return;
      case 'ul':
        mapLines((text, lineFrom) => {
          const todo = /^[-*+]\s+\[[ xX]\]\s+/.exec(text);
          if (todo) return { from: lineFrom, to: lineFrom + todo[0].length, insert: '- ' };
          const m = /^[-*+]\s+/.exec(text);
          if (m) return { from: lineFrom, to: lineFrom + m[0].length, insert: '' };
          return { from: lineFrom, to: lineFrom, insert: '- ' };
        });
        return;
      case 'todo':
        mapLines((text, lineFrom) => {
          const todo = /^[-*+]\s+\[[ xX]\]\s+/.exec(text);
          if (todo) return { from: lineFrom, to: lineFrom + todo[0].length, insert: '' };
          const m = /^[-*+]\s+/.exec(text);
          if (m) return { from: lineFrom, to: lineFrom + m[0].length, insert: '- [ ] ' };
          return { from: lineFrom, to: lineFrom, insert: '- [ ] ' };
        });
        return;
      case 'ol':
        mapLines((text, lineFrom, index) => {
          const m = /^\d+\.\s+/.exec(text);
          if (m) return { from: lineFrom, to: lineFrom + m[0].length, insert: '' };
          return { from: lineFrom, to: lineFrom, insert: `${index + 1}. ` };
        });
        return;
      case 'indent':
        mapLines((text, lineFrom) => (text.trim() === '' ? null : { from: lineFrom, to: lineFrom, insert: '  ' }));
        return;
      case 'outdent':
        mapLines((text, lineFrom) => {
          const m = /^( {1,2}|\t)/.exec(text);
          if (!m) return null;
          return { from: lineFrom, to: lineFrom + m[0].length, insert: '' };
        });
        return;
      case 'hr': {
        const line = doc.lineAt(from);
        const replaceEmpty = from === to && line.text.trim() === '';
        if (replaceEmpty) {
          view.dispatch({
            changes: { from: line.from, to: line.to, insert: '---' },
            selection: { anchor: line.from + 3 },
            scrollIntoView: true,
          });
        } else {
          const prev = from > 0 ? doc.sliceString(from - 1, from) : '\n';
          const next = to < doc.length ? doc.sliceString(to, to + 1) : '\n';
          const insert = (from === 0 || prev === '\n' ? '' : '\n\n') + '---' + (next === '\n' ? '\n' : '\n\n');
          view.dispatch({
            changes: { from, to, insert },
            selection: { anchor: from + insert.length },
            scrollIntoView: true,
          });
        }
        view.focus();
        return;
      }
      case 'tableInsert': {
        // 若正在渲染表格单元格中编辑，先失焦提交，再在光标处插入新表格
        const active = document.activeElement as HTMLElement | null;
        if (active?.closest?.('.cm-lp-table-block')) {
          active.blur();
          window.setTimeout(() => reinvoke?.('tableInsert'), 0);
          return;
        }
        const skeleton = [
          '| 列 1 | 列 2 | 列 3 |',
          '| --- | --- | --- |',
          '|  |  |  |',
          '|  |  |  |',
        ].join('\n');
        const prev = from > 0 ? doc.sliceString(from - 1, from) : '\n';
        const next = to < doc.length ? doc.sliceString(to, to + 1) : '\n';
        const prefix = prev === '\n' ? '' : '\n\n';
        const suffix = next === '\n' ? '\n' : '\n\n';
        const insert = prefix + skeleton + suffix;
        const start = from + prefix.length + 2;
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: start, head: start + 3 },
          scrollIntoView: true,
        });
        view.focus();
        return;
      }
      case 'undo':
        undo(view);
        view.focus();
        return;
      case 'redo':
        redo(view);
        view.focus();
        return;
      case 'codeblock': {
        const startLine = doc.lineAt(from);
        const endLine = doc.lineAt(to);
        const blockFrom = startLine.from;
        const blockTo = endLine.to;
        const blockText = doc.sliceString(blockFrom, blockTo);
        if (to > from || blockText.trim().length > 0) {
          const insert = '```\n' + blockText + '\n```';
          view.dispatch({
            changes: { from: blockFrom, to: blockTo, insert },
            selection: { anchor: blockFrom + 4, head: blockFrom + 4 + blockText.length },
            scrollIntoView: true,
          });
        } else {
          const insert = '```\n\n```';
          view.dispatch({
            changes: { from: blockFrom, to: blockTo, insert },
            selection: { anchor: blockFrom + 4 },
            scrollIntoView: true,
          });
        }
        view.focus();
        return;
      }
      case 'link': {
        const selected = doc.sliceString(from, to) || '链接文字';
        const insert = `[${selected}](url)`;
        const urlStart = from + 1 + selected.length + 2;
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: urlStart, head: urlStart + 3 },
          scrollIntoView: true,
        });
        view.focus();
        return;
      }
      default:
        return;
    }

}
