// Adapted from MDnotes v0.4.3 (web/src/editor/livePreview.ts), MIT License, Copyright (c) 2026 liqiang.
// Source: https://gitee.com/lq-588/mdnotes — local Markdown editor adaptation (261228):
// image resolution goes through the isolated IPC asset reader instead of MDnotes HTTP server.

import { EditorState, Extension, Range, StateField } from '@codemirror/state';
import type { Text } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { highlightColorAt } from './highlightColors';
import { collectHtmlInlineStyles } from './htmlInlineStyles';

export type LivePreviewResolver = (url: string) => Promise<string | null>;

export interface LivePreviewOptions {
  /** 当前文件引用的本地图片 → data URL（经独立 IPC 读取；外部 URL 返回 null）。 */
  resolveImage: LivePreviewResolver;
}

function directChildren(node: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let ch = node.firstChild; ch; ch = ch.nextSibling) out.push(ch);
  return out;
}

// ============ Markdown 表格解析与只读渲染 ============

type TableAlign = 'left' | 'center' | 'right' | null;

interface TableModel {
  header: string[];
  aligns: TableAlign[];
  rows: string[][];
}

const INLINE_ESCAPABLE = new Set('\\`*_{}[]()#+-.!|~>'.split(''));

function endsWithUnescapedPipe(s: string): boolean {
  if (!s.endsWith('|')) return false;
  let backslashes = 0;
  for (let i = s.length - 2; i >= 0 && s[i] === '\\'; i--) backslashes++;
  return backslashes % 2 === 0;
}

/** 按未转义、且不在行内代码中的 `|` 拆分表格行 */
function splitTableRow(line: string): string[] {
  const s = line.trim();
  if (!s) return [];
  const cells: string[] = [];
  let cur = '';
  let i = 0;
  let codeTicks = 0;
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
      if (codeTicks === 0) codeTicks = run;
      else if (codeTicks === run) codeTicks = 0;
      cur += '`'.repeat(run);
      i += run;
      continue;
    }
    if (ch === '|' && codeTicks === 0) {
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
  if (endsWithUnescapedPipe(s)) cells.pop();
  return cells;
}

function parseTableModel(source: string): TableModel | null {
  const lines = source.split(/\r?\n/);
  if (lines.length < 2) return null;
  const header = splitTableRow(lines[0]);
  const delims = splitTableRow(lines[1]);
  if (header.length === 0 || delims.length !== header.length) return null;
  const aligns: TableAlign[] = [];
  for (const d of delims) {
    const c = d.replace(/\s+/g, '');
    if (!/^:?-+:?$/.test(c)) return null;
    const left = c.startsWith(':');
    const right = c.endsWith(':');
    aligns.push(left && right ? 'center' : right ? 'right' : left ? 'left' : null);
  }
  const rows = lines
    .slice(2)
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const cells = splitTableRow(l).slice(0, header.length);
      while (cells.length < header.length) cells.push('');
      return cells;
    });
  return { header, aligns, rows };
}

function findClosingMarker(text: string, marker: string, from: number): number {
  let i = from;
  while (i < text.length) {
    const idx = text.indexOf(marker, i);
    if (idx < 0) return -1;
    if (text[idx - 1] !== '\\') return idx;
    i = idx + marker.length;
  }
  return -1;
}

function findClosingSingle(text: string, ch: string, from: number): number {
  let i = from;
  while (i < text.length) {
    const idx = text.indexOf(ch, i);
    if (idx < 0) return -1;
    if (text[idx - 1] === '\\' || text[idx + 1] === ch) {
      i = idx + 1;
      continue;
    }
    return idx;
  }
  return -1;
}

function parseLinkAt(text: string, start: number): { label: string; href: string; end: number } | null {
  if (text[start] !== '[') return null;
  let depth = 0;
  let i = start;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) break;
    }
  }
  if (i >= text.length || text[i] !== ']') return null;
  const label = text.slice(start + 1, i);
  i++;
  if (text[i] !== '(') return null;
  i++;
  let parens = 1;
  const hrefStart = i;
  let end = -1;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '(') parens++;
    else if (ch === ')') {
      parens--;
      if (parens === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return null;
  const dest = text.slice(hrefStart, end).trim();
  const m = /^<?([^\s>]+)>?(?:\s+["'(].*)?$/.exec(dest);
  const href = m ? m[1] : '';
  if (!href) return null;
  return { label, href, end: end + 1 };
}

/** 将单元格里的行内 Markdown（行内代码、粗体、斜体、删除线、链接、图片）渲染为安全 DOM（不使用 innerHTML） */
function appendInline(parent: HTMLElement, text: string, resolveImage: LivePreviewResolver): void {
  let i = 0;
  let buf = '';
  const flush = () => {
    if (buf) {
      parent.appendChild(document.createTextNode(buf));
      buf = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    if (ch === '\\' && i + 1 < text.length && INLINE_ESCAPABLE.has(text[i + 1])) {
      buf += text[i + 1];
      i += 2;
      continue;
    }

    if (ch === '`') {
      let run = 1;
      while (text[i + run] === '`') run++;
      const fence = '`'.repeat(run);
      let close = text.indexOf(fence, i + run);
      while (close >= 0 && text[close + run] === '`') {
        let r = run + 1;
        while (text[close + r] === '`') r++;
        close = text.indexOf(fence, close + r);
      }
      if (close > i + run) {
        flush();
        let code = text.slice(i + run, close).replace(/\n/g, ' ').replace(/\\\|/g, '|');
        if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '') {
          code = code.slice(1, -1);
        }
        const el = document.createElement('code');
        el.className = 'cm-lp-table-code';
        el.textContent = code;
        parent.appendChild(el);
        i = close + run;
        continue;
      }
    }

    if (ch === '!' && text[i + 1] === '[') {
      const link = parseLinkAt(text, i + 1);
      if (link) {
        flush();
        const img = document.createElement('img');
        img.className = 'cm-lp-table-img';
        img.dataset.mdSrc = link.href;
        img.alt = link.label;
        img.loading = 'lazy';
        img.draggable = false;
        void resolveImage(link.href).then((url) => {
          if (url) img.src = url;
          else img.classList.add('is-error');
        });
        parent.appendChild(img);
        i = link.end;
        continue;
      }
    }

    if (ch === '[') {
      const link = parseLinkAt(text, i);
      if (link) {
        flush();
        const span = document.createElement('span');
        span.className = 'cm-lp-table-link';
        span.dataset.href = link.href;
        span.title = link.href;
        appendInline(span, link.label, resolveImage);
        parent.appendChild(span);
        i = link.end;
        continue;
      }
    }

    if ((ch === '*' || ch === '_') && text[i + 1] === ch) {
      const marker = ch + ch;
      const close = findClosingMarker(text, marker, i + 2);
      if (close > i + 2) {
        flush();
        const el = document.createElement('strong');
        appendInline(el, text.slice(i + 2, close), resolveImage);
        parent.appendChild(el);
        i = close + 2;
        continue;
      }
    }

    if (ch === '~' && text[i + 1] === '~') {
      const close = findClosingMarker(text, '~~', i + 2);
      if (close > i + 2) {
        flush();
        const el = document.createElement('del');
        appendInline(el, text.slice(i + 2, close), resolveImage);
        parent.appendChild(el);
        i = close + 2;
        continue;
      }
    }

    if (
      ch === '*' ||
      (ch === '_' && !/[A-Za-z0-9]/.test(text[i - 1] || '') && !/[A-Za-z0-9]/.test(text[i + 1] || ''))
    ) {
      if (text[i + 1] && text[i + 1] !== ch && !/\s/.test(text[i + 1])) {
        const close = findClosingSingle(text, ch, i + 1);
        if (close > i + 1) {
          flush();
          const el = document.createElement('em');
          appendInline(el, text.slice(i + 1, close), resolveImage);
          parent.appendChild(el);
          i = close + 1;
          continue;
        }
      }
    }

    if (ch === '<') {
      const m = /^<(https?:\/\/[^>\s]+)>/.exec(text.slice(i));
      if (m) {
        flush();
        const span = document.createElement('span');
        span.className = 'cm-lp-table-link';
        span.title = m[1];
        span.textContent = m[1];
        parent.appendChild(span);
        i += m[0].length;
        continue;
      }
    }

    buf += ch;
    i++;
  }
  flush();
}

function serializeInline(node: Node): string {
  let out = '';
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = (child.textContent || '').replace(/\u200b/g, '').replace(/\u00a0/g, ' ');
      out += text
        .replace(/\\/g, '\\\\')
        .replace(/\|/g, '\\|')
        .replace(/[*_`\[\]~]/g, (m) => `\\${m}`);
      return;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return;
    const el = child as HTMLElement;
    const tag = el.tagName;
    if (tag === 'BR') {
      out += ' ';
    } else if (tag === 'STRONG' || tag === 'B') {
      const inner = serializeInline(el);
      out += inner.trim() ? `**${inner}**` : inner;
    } else if (tag === 'EM' || tag === 'I') {
      const inner = serializeInline(el);
      out += inner.trim() ? `*${inner}*` : inner;
    } else if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') {
      const inner = serializeInline(el);
      out += inner.trim() ? `~~${inner}~~` : inner;
    } else if (tag === 'CODE') {
      const code = (el.textContent || '')
        .replace(/\u200b/g, '')
        .replace(/`/g, '\\`')
        .replace(/\|/g, '\\|');
      out += `\`${code}\``;
    } else if (el.classList.contains('cm-lp-table-link')) {
      const href = (el.dataset.href || el.getAttribute('title') || '').replace(/\|/g, '\\|');
      out += `[${serializeInline(el)}](${href})`;
    } else if (tag === 'IMG') {
      const src = (el.dataset.mdSrc || el.getAttribute('src') || '').replace(/\|/g, '\\|');
      const alt = el.getAttribute('alt') || '';
      out += `![${alt}](${src})`;
    } else if (tag === 'DIV' || tag === 'P') {
      const inner = serializeInline(el);
      if (inner) out += (out && !/\s$/.test(out) ? ' ' : '') + inner;
    } else {
      out += serializeInline(el);
    }
  });
  return out;
}

function serializeTableModel(model: TableModel): string {
  const clean = (c: string) => c.replace(/\r?\n/g, ' ').trim();
  const row = (cells: string[]) => '| ' + cells.map(clean).join(' | ') + ' |';
  const delim = model.aligns.map((a) =>
    a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---',
  );
  return [row(model.header), row(delim), ...model.rows.map(row)].join('\n');
}

let tableWidgetSeq = 0;

class TableWidget extends WidgetType {
  constructor(
    private readonly source: string,
    private readonly model: TableModel,
    private readonly from: number,
    private readonly to: number,
    private readonly resolveImage: LivePreviewResolver,
  ) {
    super();
  }
  eq(other: TableWidget): boolean {
    return (
      other.source === this.source &&
      other.from === this.from &&
      other.to === this.to
    );
  }
  toDOM(view: EditorView): HTMLElement {
    const model: TableModel = {
      header: this.model.header.slice(),
      aligns: this.model.aligns.slice(),
      rows: this.model.rows.map((row) => row.slice()),
    };

    const root = document.createElement('div');
    root.className = 'cm-lp-table-block';
    root.dataset.tableId = `table-${++tableWidgetSeq}`;
    root.title = '点击单元格直接编辑 · Tab 切换 · Enter 下一行 · Esc 完成';

    const table = document.createElement('table');
    table.className = 'cm-lp-table-el';
    table.setAttribute('spellcheck', 'false');

    const cellRows: HTMLElement[][] = [];
    let lastRow = 0;
    let lastCol = 0;
    const buildCell = (tag: 'th' | 'td', text: string, row: number, col: number): HTMLElement => {
      const cell = document.createElement(tag) as HTMLElement;
      cell.className = 'cm-lp-table-cell';
      cell.contentEditable = 'true';
      cell.spellcheck = false;
      cell.dataset.row = String(row);
      cell.dataset.col = String(col);
      if (tag === 'th') cell.setAttribute('scope', 'col');
      const align = model.aligns[col];
      if (align) cell.style.textAlign = align;
      appendInline(cell, text, this.resolveImage);
      cell.addEventListener('focus', () => {
        lastRow = row;
        lastCol = col;
      });
      return cell;
    };

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const headerCells = model.header.map((text, col) => buildCell('th', text, 0, col));
    headerCells.forEach((cell) => headRow.appendChild(cell));
    cellRows.push(headerCells);
    thead.appendChild(headRow);
    table.appendChild(thead);

    if (model.rows.length > 0) {
      const tbody = document.createElement('tbody');
      model.rows.forEach((rowCells, r) => {
        const tr = document.createElement('tr');
        const cells = rowCells.map((text, col) => buildCell('td', text, r + 1, col));
        cells.forEach((cell) => tr.appendChild(cell));
        cellRows.push(cells);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
    }

    root.appendChild(table);

    let committed = false;
    const readCell = (cell: HTMLElement) => serializeInline(cell).replace(/\s+/g, ' ').trim();
    const commit = (focusEditor: boolean) => {
      if (committed) return;
      committed = true;
      const nextModel: TableModel = {
        header: cellRows[0].map(readCell),
        aligns: model.aligns.slice(),
        rows: cellRows.slice(1).map((row) => row.map(readCell)),
      };
      const nextSource = serializeTableModel(nextModel);
      const inSync = view.state.doc.sliceString(this.from, this.to) === this.source;
      if (inSync && nextSource !== this.source) {
        view.dispatch({ changes: { from: this.from, to: this.to, insert: nextSource } });
      }
      if (focusEditor) view.focus();
    };

    // 点击单元格直接落光标编辑；点击表格空白处则聚焦表头第一格。不再切回源码。
    root.addEventListener('mousedown', (e) => {
      const target = e.target as Element | null;
      if (target && target.closest('.cm-lp-table-cell')) return;
      e.preventDefault();
      e.stopPropagation();
      cellRows[0][0].focus();
    });

    root.addEventListener('keydown', (e) => {
      const target = (e.target as Element | null)?.closest('.cm-lp-table-cell') as HTMLElement | null;
      if (!target || e.isComposing) return;
      const r = Number(target.dataset.row);
      const c = Number(target.dataset.col);
      const totalRows = cellRows.length;
      const totalCols = model.header.length;
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const next = r * totalCols + c + (e.shiftKey ? -1 : 1);
        if (next >= 0 && next < totalRows * totalCols) {
          cellRows[Math.floor(next / totalCols)][next % totalCols].focus();
        } else {
          commit(true);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (r + 1 < totalRows) cellRows[r + 1][c].focus();
        else commit(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        commit(true);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        e.stopPropagation();
        commit(true);
        view.dom.dispatchEvent(new CustomEvent('mdnotes-toggle-mode', { bubbles: true }));
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        commit(true);
        view.dom.dispatchEvent(new CustomEvent('mdnotes-save-request', { bubbles: true }));
      }
    });

    // 手动保存时先提交当前单元格内容（Ctrl/⌘+S 或点击保存按钮）
    root.addEventListener('mdnotes-table-commit', () => {
      if (!committed && root.isConnected) commit(false);
    });

    root.addEventListener('paste', (e) => {
      const target = (e.target as Element | null)?.closest('.cm-lp-table-cell');
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      const text = (e.clipboardData?.getData('text/plain') || '').replace(/\r?\n/g, ' ');
      document.execCommand('insertText', false, text);
    });

    root.addEventListener('focusout', (e) => {
      const next = e.relatedTarget as Node | null;
      if (next) {
        if (!root.contains(next)) commit(false);
        return;
      }
      window.setTimeout(() => {
        if (committed) return;
        const active = document.activeElement;
        if (active && root.contains(active)) return;
        if (!root.isConnected) return;
        commit(false);
      }, 0);
    });

    // 工具栏「表格」菜单与原生右键菜单在渲染模式下操作当前表格
    root.addEventListener('mdnotes-table-command', (e) => {
      if (committed) return;
      const detail = (e as CustomEvent<string | { command?: string; row?: number; col?: number }>).detail;
      const cmd = typeof detail === 'string' ? detail : detail?.command;
      if (!cmd || !root.isConnected) return;
      const inSync = view.state.doc.sliceString(this.from, this.to) === this.source;
      if (!inSync) return;
      if (cmd === 'tableDelete') {
        committed = true;
        view.dispatch({ changes: { from: this.from, to: this.to, insert: '' } });
        view.focus();
        return;
      }
      const current: TableModel = {
        header: cellRows[0].map(readCell),
        aligns: model.aligns.slice(),
        rows: cellRows.slice(1).map((row) => row.map(readCell)),
      };
      const cellEl = document.activeElement?.closest?.('.cm-lp-table-cell') as HTMLElement | null;
      let r = cellEl ? Number(cellEl.dataset.row) : lastRow;
      let c = cellEl ? Number(cellEl.dataset.col) : lastCol;
      if (detail && typeof detail === 'object') {
        if (Number.isFinite(detail.row)) r = Number(detail.row);
        if (Number.isFinite(detail.col)) c = Number(detail.col);
      }
      const cols = current.header.length;
      r = Math.max(0, Math.min(r, current.rows.length));
      const col = Math.max(0, Math.min(c, cols - 1));
      if (cmd === 'tableRowAbove') {
        const at = r <= 0 ? 0 : Math.min(r - 1, current.rows.length);
        current.rows.splice(at, 0, Array(cols).fill(''));
      } else if (cmd === 'tableRowBelow') {
        const at = r <= 0 ? 0 : Math.min(r, current.rows.length);
        current.rows.splice(at, 0, Array(cols).fill(''));
      } else if (cmd === 'tableColLeft' || cmd === 'tableColRight') {
        const at = cmd === 'tableColLeft' ? col : col + 1;
        current.header.splice(at, 0, '');
        current.aligns.splice(at, 0, null);
        current.rows.forEach((row) => row.splice(at, 0, ''));
      } else if (cmd === 'tableDelRow') {
        if (r <= 0 || current.rows.length === 0) return;
        current.rows.splice(Math.min(r - 1, current.rows.length - 1), 1);
      } else if (cmd === 'tableDelCol') {
        if (cols <= 1) return;
        current.header.splice(col, 1);
        current.aligns.splice(col, 1);
        current.rows.forEach((row) => row.splice(col, 1));
      } else {
        return;
      }
      committed = true;
      const nextSource = serializeTableModel(current);
      view.dispatch({ changes: { from: this.from, to: this.to, insert: nextSource } });
      view.focus();
    });

    return root;
  }
  ignoreEvent(): boolean {
    return true;
  }
  ignoreMutation(): boolean {
    return true;
  }
}

/** 顶层表格在渲染模式下可渲染为可直接编辑的表格；返回整行替换装饰 */
function buildTableReplaceDecoration(
  doc: Text,
  fromPos: number,
  toPos: number,
  resolveImage: LivePreviewResolver,
): Range<Decoration> | null {
  const startLine = doc.lineAt(fromPos);
  // 嵌套在引用块里的表格保持源码显示，避免整行替换破坏引用前缀
  if (doc.sliceString(startLine.from, fromPos).trim() !== '') return null;
  const source = doc.sliceString(fromPos, toPos);
  const model = parseTableModel(source);
  if (!model) return null;
  const endLine = doc.lineAt(Math.max(fromPos, toPos - 1));
  const widget = new TableWidget(source, model, fromPos, toPos, resolveImage);
  return Decoration.replace({ widget, block: true }).range(startLine.from, endLine.to);
}

/**
 * 构建表格渲染装饰（渲染模式下始终渲染，不随光标切换为源码）。
 * 注意：跨行替换 / block 装饰只能由 StateField 提供，ViewPlugin 不允许。
 */
function buildTableDecorations(state: EditorState, resolveImage: LivePreviewResolver): DecorationSet {
  const doc = state.doc;
  const decos: Range<Decoration>[] = [];
  const frontmatter = frontmatterRange(doc);
  const tree = ensureSyntaxTree(state, doc.length, 80) ?? syntaxTree(state);
  tree.iterate({
    enter: (ref) => {
      if (frontmatter && ref.from >= frontmatter.from && ref.to <= frontmatter.to) return false;
      if (ref.name !== 'Table') return;
      const rep = buildTableReplaceDecoration(doc, ref.from, ref.to, resolveImage);
      if (rep) decos.push(rep);
      return false;
    },
  });
  return Decoration.set(decos, true);
}

class ImageWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly resolveImage: LivePreviewResolver,
  ) {
    super();
  }
  eq(other: ImageWidget): boolean {
    return other.src === this.src && other.alt === this.alt;
  }
  toDOM(): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'cm-lp-image';
    wrap.title = this.alt;
    const img = document.createElement('img');
    img.alt = this.alt;
    img.loading = 'lazy';
    img.draggable = false;
    const fail = () => {
      wrap.classList.add('cm-lp-image-error');
      wrap.textContent = `[图片无法加载] ${this.alt || this.src}`;
      img.remove();
    };
    img.addEventListener('error', fail);
    wrap.appendChild(img);
    void this.resolveImage(this.src).then((url) => {
      if (!wrap.isConnected) return;
      if (url) img.src = url;
      else fail();
    });
    return wrap;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

class TaskWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly from: number,
    private readonly to: number,
  ) {
    super();
  }
  eq(other: TaskWidget): boolean {
    return other.checked === this.checked && other.from === this.from && other.to === this.to;
  }
  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span');
    el.className = this.checked ? 'cm-lp-task is-checked' : 'cm-lp-task';
    el.textContent = this.checked ? '☑' : '☐';
    el.title = this.checked ? '点击标记为未完成' : '点击标记为已完成';
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: this.checked ? '[ ]' : '[x]' },
      });
    });
    return el;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

class HrWidget extends WidgetType {
  eq(): boolean {
    return true;
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-lp-hr';
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

class BulletWidget extends WidgetType {
  eq(): boolean {
    return true;
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-lp-bullet';
    el.textContent = '•';
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

/** 文档开头的 YAML frontmatter 范围（若存在） */
function frontmatterRange(doc: Text): { from: number; to: number } | null {
  if (doc.lines < 2) return null;
  const first = doc.line(1);
  if (first.text.trim() !== '---') return null;
  const maxLine = Math.min(doc.lines, 200);
  for (let n = 2; n <= maxLine; n++) {
    const ln = doc.line(n);
    const t = ln.text.trim();
    if (t === '---' || t === '...') return { from: first.from, to: ln.to };
  }
  return null;
}

function buildDecorations(view: EditorView, opts: LivePreviewOptions): DecorationSet {
  const state = view.state;
  const doc = state.doc;
  const decos: Range<Decoration>[] = [];

  const lineClassesIn = (from: number, to: number, cls: string) => {
    const start = doc.lineAt(from).number;
    const end = doc.lineAt(Math.max(from, to - 1)).number;
    for (let n = start; n <= end; n++) {
      decos.push(Decoration.line({ class: cls }).range(doc.line(n).from));
    }
  };
  const mark = (from: number, to: number, cls: string, attrs?: Record<string, string>) => {
    if (to > from) decos.push(Decoration.mark({ class: cls, attributes: attrs }).range(from, to));
  };
  const hide = (from: number, to: number) => {
    if (to > from) decos.push(Decoration.replace({}).range(from, to));
  };
  const hideWithSpace = (from: number, to: number) => {
    let end = to;
    const next = doc.sliceString(to, Math.min(doc.length, to + 1));
    if (next === ' ') end = to + 1;
    hide(from, end);
  };

  const frontmatter = frontmatterRange(doc);
  if (frontmatter) lineClassesIn(frontmatter.from, frontmatter.to, 'cm-lp-frontmatter');

  const handleWrap = (node: SyntaxNode, cls: string, markName: string) => {
    const marks = directChildren(node).filter((c) => c.name === markName);
    if (marks.length < 2) return;
    const first = marks[0];
    const last = marks[marks.length - 1];
    mark(first.to, last.from, cls);
    hide(first.from, first.to);
    hide(last.from, last.to);
  };

  const handleLink = (node: SyntaxNode) => {
    const children = directChildren(node);
    const marks = children.filter((c) => c.name === 'LinkMark');
    const urlNode = children.find((c) => c.name === 'URL');
    if (marks.length < 2) return;
    const textFrom = marks[0].to;
    const textTo = marks[1].from;
    if (textTo > textFrom) {
      const attrs: Record<string, string> = {};
      if (urlNode) attrs.title = doc.sliceString(urlNode.from, urlNode.to);
      decos.push(Decoration.mark({ class: 'cm-lp-link', attributes: attrs }).range(textFrom, textTo));
    }
    hide(marks[0].from, marks[0].to);
    if (marks.length >= 3) hide(marks[1].from, node.to);
    else hide(marks[1].from, marks[1].to);
  };

  for (const { from, to } of view.visibleRanges) {
    const tree = ensureSyntaxTree(state, Math.min(doc.length, to + 2000), 60) ?? syntaxTree(state);
    tree.iterate({
      from,
      to,
      enter: (ref) => {
        if (frontmatter && ref.from >= frontmatter.from && ref.to <= frontmatter.to) return false;
        const name = ref.name;
        const node = ref.node;
        const fromPos = ref.from;
        const toPos = ref.to;
        const headingMatch = /^(ATXHeading|SetextHeading)([1-6])$/.exec(name);
        if (headingMatch) {
          const level = Number(headingMatch[2]);
          const firstLine = doc.lineAt(fromPos);
          decos.push(Decoration.line({ class: `cm-lp-h${level}` }).range(firstLine.from));
          if (name.startsWith('Setext')) {
            const lastLine = doc.lineAt(Math.max(fromPos, toPos - 1));
            if (lastLine.number !== firstLine.number) {
              decos.push(Decoration.line({ class: 'cm-lp-setext-underline' }).range(lastLine.from));
            }
          }
          return;
        }

        switch (name) {
          case 'HeaderMark': {
            hideWithSpace(fromPos, toPos);
            return false;
          }
          case 'QuoteMark': {
            hideWithSpace(fromPos, toPos);
            return false;
          }
          case 'Highlight': {
            const marks = directChildren(node).filter((c) => c.name === 'HighlightMark');
            if (marks.length >= 2 && marks[0].to <= marks[marks.length - 1].from) {
              const first = marks[0];
              const last = marks[marks.length - 1];
              let contentFrom = first.to;
              let attrs: Record<string, string> | undefined;
              const color = highlightColorAt(doc.sliceString(contentFrom, last.from), 0);
              if (color && contentFrom + color.emoji.length <= last.from) {
                hide(contentFrom, contentFrom + color.emoji.length);
                contentFrom += color.emoji.length;
                attrs = { style: 'background-color: color-mix(in srgb, ' + color.color + ' 32%, transparent)' };
              }
              mark(contentFrom, last.from, 'cm-lp-highlight', attrs);
              hide(first.from, first.to);
              hide(last.from, last.to);
            }
            // 继续下钻，渲染高亮内部的粗体/斜体/行内代码等。
            return;
          }
          case 'StrongEmphasis': {
            handleWrap(node, 'cm-lp-strong', 'EmphasisMark');
            // 继续下钻：嵌套的斜体/删除线/链接/行内代码都要处理，不能停在最外层（否则内层标记漏成源码）。
            return;
          }
          case 'Emphasis': {
            handleWrap(node, 'cm-lp-em', 'EmphasisMark');
            return;
          }
          case 'Strikethrough': {
            handleWrap(node, 'cm-lp-strike', 'StrikethroughMark');
            return;
          }
          case 'InlineCode': {
            const marks = directChildren(node).filter((c) => c.name === 'CodeMark');
            if (marks.length >= 2) {
              const first = marks[0];
              const last = marks[marks.length - 1];
              mark(first.to, last.from, 'cm-lp-code-inline');
              hide(first.from, first.to);
              hide(last.from, last.to);
            }
            return false;
          }
          case 'Link': {
            handleLink(node);
            // 链接文字内部还可以有加粗/斜体/行内代码等行内标记。
            return;
          }
          case 'Image': {
            const children = directChildren(node);
            const marks = children.filter((c) => c.name === 'LinkMark');
            const urlNode = children.find((c) => c.name === 'URL');
            if (marks.length >= 2 && urlNode) {
              const url = doc.sliceString(urlNode.from, urlNode.to);
              const alt = marks[0].to <= marks[1].from ? doc.sliceString(marks[0].to, marks[1].from) : '';
              decos.push(Decoration.replace({ widget: new ImageWidget(url, alt, opts.resolveImage) }).range(fromPos, toPos));
            }
            return false;
          }
          case 'FencedCode': {
            lineClassesIn(fromPos, toPos, 'cm-lp-codeblock');
            const startLine = doc.lineAt(fromPos);
            const endLine = doc.lineAt(Math.max(fromPos, toPos - 1));
            if (startLine.number !== endLine.number) {
              // 收起首尾围栏（```），首尾留出圆角与内边距，看起来像真正的代码块
              if (startLine.from < startLine.to) {
                decos.push(Decoration.replace({}).range(startLine.from, startLine.to));
              }
              decos.push(Decoration.line({ class: 'cm-lp-code-start' }).range(startLine.from));
              if (endLine.from < endLine.to) {
                decos.push(Decoration.replace({}).range(endLine.from, endLine.to));
              }
              decos.push(Decoration.line({ class: 'cm-lp-code-end' }).range(endLine.from));
            }
            return false;
          }
          case 'CodeBlock': {
            lineClassesIn(fromPos, toPos, 'cm-lp-codeblock');
            return false;
          }
          case 'Blockquote': {
            lineClassesIn(fromPos, toPos, 'cm-lp-quote');
            return;
          }
          case 'Callout': {
            // 解析器把 Obsidian callout 从 Blockquote 中独立出来；在实现 callout 专属样式前先保留引用外观。
            lineClassesIn(fromPos, toPos, 'cm-lp-quote');
            return;
          }
          case 'TaskMarker': {
            const text = doc.sliceString(fromPos, toPos);
            decos.push(
              Decoration.replace({ widget: new TaskWidget(/x/i.test(text), fromPos, toPos) }).range(fromPos, toPos),
            );
            return false;
          }
          case 'HorizontalRule': {
            decos.push(Decoration.replace({ widget: new HrWidget() }).range(fromPos, toPos));
            return false;
          }
          case 'ListMark': {
            if (node.parent?.parent?.name === 'BulletList') {
              let end = toPos;
              if (doc.sliceString(toPos, Math.min(doc.length, toPos + 1)) === ' ') end = toPos + 1;
              decos.push(Decoration.replace({ widget: new BulletWidget() }).range(fromPos, end));
            }
            return false;
          }
          case 'Table': {
            const startLine = doc.lineAt(fromPos);
            if (
              doc.sliceString(startLine.from, fromPos).trim() === '' &&
              parseTableModel(doc.sliceString(fromPos, toPos))
            ) {
              // 由 tablePreviewField 提供整表渲染与单元格编辑
              return false;
            }
            lineClassesIn(fromPos, toPos, 'cm-lp-table');
            return;
          }
          default:
            return;
        }
      },
    });
  }

  // Obsidian 接受的 sanitized inline HTML：下划线 / 上标 / 下标 / 文字颜色。
  // 只隐藏受支持标签、在内容上叠加样式；不支持的 HTML 保持原样显示。
  for (const span of collectHtmlInlineStyles(doc.toString())) {
    hide(span.openFrom, span.openTo);
    hide(span.closeFrom, span.closeTo);
    if (span.style === 'underline') {
      mark(span.contentFrom, span.contentTo, 'cm-lp-underline');
    } else if (span.style === 'superscript') {
      mark(span.contentFrom, span.contentTo, 'cm-lp-sup');
    } else if (span.style === 'subscript') {
      mark(span.contentFrom, span.contentTo, 'cm-lp-sub');
    } else if (span.color) {
      mark(span.contentFrom, span.contentTo, 'cm-lp-color', { style: 'color:' + span.color });
    }
  }

  return Decoration.set(decos, true);
}

export function livePreview(opts: LivePreviewOptions): Extension {
  const tablePreviewField = StateField.define<number>({
    create: () => 0,
    update(version, tr) {
      return tr.docChanged ? version + 1 : version;
    },
  });

  return [
    tablePreviewField,
    EditorView.decorations.compute([tablePreviewField], (state) =>
      buildTableDecorations(state, opts.resolveImage),
    ),
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = buildDecorations(view, opts);
        }
        update(u: ViewUpdate) {
          if (u.docChanged || u.viewportChanged) {
            this.decorations = buildDecorations(u.view, opts);
          }
        }
      },
      {
        decorations: (v) => v.decorations,
      },
    ),
  ];
}
