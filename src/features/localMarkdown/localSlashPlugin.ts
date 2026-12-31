/**
 * 本地 Markdown `/` 触发插件（261231 第四轮；与界面组件拆开，避免 HMR 因混合导出整文件重载）。
 *
 * - 正常键入：顶层空正文/标题块里输入 `/` → `handleTextInput` 直接消费该字符（不写文档、不进撤销历史），
 *   通知宿主打开 Lakex SearchCardMenu 风格的斜杠面板，由搜索框接管后续输入；不残留 `/`。
 * - IME / 粘贴兜底：`/` 已进入空块（块文本恰好为 `/` 且光标在末尾）→ `appendTransaction` 删除（addToHistory=false）并打开。
 * - 列表 / 引用 / 表格 / 代码块 / Callout 等嵌套块内不触发；非空块内按普通字符插入 `/`。
 */
import { Plugin, PluginKey, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

export interface LocalMdSlashTrigger {
  /** 触发斜杠的顶层块位置（空段落/标题）。 */
  readonly blockPos: number;
  /** 菜单锚点（光标左下角，viewport 坐标）。 */
  readonly at: { readonly x: number; readonly y: number };
}

const slashPluginKey = new PluginKey("local-md-slash-menu");

function isSlashTextblock(name: string): boolean {
  return name === "paragraph" || name === "heading";
}

/** 顶层空正文/标题块（`/` 还没写入文档）。 */
export function emptySlashBlockAtSelection(state: EditorState): { blockPos: number; at: number } | null {
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection;
  if ($from.depth !== 1 || !isSlashTextblock($from.parent.type.name)) return null;
  if ($from.parent.content.size !== 0 || $from.parentOffset !== 0) return null;
  return { blockPos: $from.before(1), at: $from.pos };
}

/** 顶层块文本恰好为 `/` 且光标在末尾（IME / 粘贴兜底路径）。 */
export function slashOnlyBlockAtSelection(state: EditorState): { blockPos: number; from: number; at: number } | null {
  const selection = state.selection;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection;
  if ($from.depth !== 1 || !isSlashTextblock($from.parent.type.name)) return null;
  if ($from.parent.textContent !== "/" || $from.parentOffset !== 1) return null;
  return { blockPos: $from.before(1), from: $from.pos, at: $from.pos };
}

function caretPointAt(view: EditorView, pos: number, blockPos: number): { x: number; y: number } {
  try {
    const coords = view.coordsAtPos(pos);
    return { x: Math.round(coords.left), y: Math.round(coords.bottom) };
  } catch { /* jsdom：没有布局信息 */ }
  try {
    const dom = view.nodeDOM(blockPos);
    if (dom instanceof HTMLElement) {
      const rect = dom.getBoundingClientRect();
      return { x: Math.round(rect.left), y: Math.round(rect.bottom) };
    }
  } catch { /* ignore */ }
  return { x: 0, y: 0 };
}

/** `/` 触发插件：消费键入的 `/`（或兜底删除已落入空块的 `/`）并通知宿主打开菜单。 */
export function createLocalMdSlashPlugin(onOpen: (trigger: LocalMdSlashTrigger) => void) {
  let liveView: EditorView | null = null;
  return $prose(() => new Plugin({
    key: slashPluginKey,
    view: (editorView) => {
      liveView = editorView;
      return {
        update: () => { /* 触发只依赖 handleTextInput / appendTransaction */ },
        destroy: () => { if (liveView === editorView) liveView = null; },
      };
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (text !== "/" || from !== to || !view.editable) return false;
        const target = emptySlashBlockAtSelection(view.state);
        if (!target) return false;
        onOpen({ blockPos: target.blockPos, at: caretPointAt(view, target.at, target.blockPos) });
        return true;
      },
    },
    appendTransaction(transactions, _oldState, newState) {
      const view = liveView;
      if (!view || !view.editable) return null;
      if (!transactions.some((tr) => tr.docChanged)) return null;
      const target = slashOnlyBlockAtSelection(newState);
      if (!target) return null;
      onOpen({ blockPos: target.blockPos, at: caretPointAt(view, target.at, target.blockPos) });
      return newState.tr.delete(target.from - 1, target.from).setMeta("addToHistory", false);
    },
  }));
}
