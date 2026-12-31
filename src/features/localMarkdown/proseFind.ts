/**
 * 本地 Markdown 渲染态（Milkdown / ProseMirror）文内查找（F3）：
 * 以 ProseMirror decoration 高亮命中（当前命中另一档样式），文档变更时自动重算；不修改正文、不做替换。
 */
import { Plugin, PluginKey, type EditorState } from "@milkdown/kit/prose/state";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { findMatchRanges, MAX_FIND_MATCHES, reconcileFindIndex, type FindMatch, type FindMatchReport } from "./find";

export interface LocalMdFindPluginState {
  query: string;
  activeIndex: number;
  matches: FindMatch[];
  truncated: boolean;
  decorations: DecorationSet;
}

export interface LocalMdFindUpdate {
  query: string;
  activeIndex: number;
}

export const localMdFindPluginKey = new PluginKey<LocalMdFindPluginState>("localMdFind");

interface TextSegment { start: number; joinedStart: number; text: string; }

/** 把拼接口径里的偏移映射回 ProseMirror 文档位置（起点 / 终点两种边界规则）。 */
function docPositionAt(segments: readonly TextSegment[], offset: number, isEnd: boolean): number | null {
  for (const segment of segments) {
    const start = segment.joinedStart;
    const end = start + segment.text.length;
    if (isEnd) {
      if (offset > start && offset <= end) return segment.start + (offset - start);
    } else if (offset >= start && offset < end) {
      return segment.start + (offset - start);
    }
  }
  return null;
}

/** 遍历文本块，把同一块内相邻文本节点拼接后匹配（可跨 mark 边界），再映射为文档位置。 */
export function findProseMatches(doc: ProseNode, query: string, limit = MAX_FIND_MATCHES): { matches: FindMatch[]; truncated: boolean } {
  if (!query || limit < 0) return { matches: [], truncated: false };
  const matches: FindMatch[] = [];
  let truncated = false;
  doc.descendants((node, pos) => {
    if (truncated) return false;
    if (!node.isTextblock) return true;
    const segments: TextSegment[] = [];
    let joined = "";
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText && child.text) {
        segments.push({ start, joinedStart: joined.length, text: child.text });
        joined += child.text;
      } else if (child.isInline) {
        const placeholder = child.type.name === "hard_break" || child.type.name === "hardBreak" ? "\n" : "\uFFFC";
        segments.push({ start, joinedStart: joined.length, text: placeholder });
        joined += placeholder;
      }
    });
    if (!joined) return false;
    if (matches.length >= limit) {
      if (findMatchRanges(joined, query, 0).truncated) truncated = true;
      return false;
    }
    const local = findMatchRanges(joined, query, limit - matches.length);
    if (local.truncated) truncated = true;
    for (const match of local.matches) {
      const from = docPositionAt(segments, match.from, false);
      const to = docPositionAt(segments, match.to, true);
      if (from == null || to == null || to <= from) continue;
      matches.push({ from, to });
    }
    return false;
  });
  return { matches, truncated };
}

export function computeProseFindState(doc: ProseNode, query: string, activeIndex: number): LocalMdFindPluginState {
  if (!query) return { query: "", activeIndex: 0, matches: [], truncated: false, decorations: DecorationSet.empty };
  const { matches, truncated } = findProseMatches(doc, query);
  const active = reconcileFindIndex(activeIndex, matches.length);
  const decorations = matches.length > 0
    ? DecorationSet.create(doc, matches.map((match, index) => Decoration.inline(match.from, match.to, {
        class: index === active ? "mdstudio-find-match mdstudio-find-match--current" : "mdstudio-find-match",
      })))
    : DecorationSet.empty;
  return { query, activeIndex: active, matches, truncated, decorations };
}

/** 查找插件：初始状态来自挂载时的查询；之后用 updateLocalMdFind 事务更新；正文变更时自动重算。 */
export function createLocalMdFindPlugin(initial: LocalMdFindUpdate) {
  const seed = { query: initial.query, activeIndex: initial.activeIndex };
  return $prose(() => new Plugin<LocalMdFindPluginState>({
    key: localMdFindPluginKey,
    state: {
      init: (_config, state) => computeProseFindState(state.doc, seed.query, seed.activeIndex),
      apply: (tr, prev, _old, newState) => {
        const meta = tr.getMeta(localMdFindPluginKey) as LocalMdFindUpdate | undefined;
        if (!meta && !tr.docChanged) return prev;
        const query = meta ? meta.query : prev.query;
        if (!query) return computeProseFindState(newState.doc, "", 0);
        if (meta) return computeProseFindState(newState.doc, meta.query, meta.activeIndex);
        return computeProseFindState(newState.doc, prev.query, prev.activeIndex);
      },
    },
    props: {
      decorations: (state) => localMdFindPluginKey.getState(state)?.decorations ?? DecorationSet.empty,
    },
  }));
}

/** 用事务把查找状态推给编辑器；返回新状态（编辑器未就绪时返回 null）。 */
export function updateLocalMdFind(view: EditorView, update: LocalMdFindUpdate): LocalMdFindPluginState | null {
  try {
    view.dispatch(view.state.tr.setMeta(localMdFindPluginKey, update));
  } catch {
    return null;
  }
  return localMdFindPluginKey.getState(view.state) ?? null;
}

export function readLocalMdFind(state: EditorState): LocalMdFindPluginState | null {
  return localMdFindPluginKey.getState(state) ?? null;
}

export function localMdFindReport(state: LocalMdFindPluginState | null): FindMatchReport {
  return { count: state?.matches.length ?? 0, truncated: state?.truncated ?? false };
}
