/**
 * 本地 Markdown 源码态（CodeMirror 6）文内查找（F3）：
 * 自建 StateField + decoration（不新增依赖、不改正文）：命中高亮、当前命中另一档、文档变更重算。
 */
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { findMatchRanges, MAX_FIND_MATCHES, reconcileFindIndex, type FindMatch, type FindMatchReport } from "./find";

export interface SourceFindState {
  query: string;
  activeIndex: number;
  matches: FindMatch[];
  truncated: boolean;
  decorations: DecorationSet;
}

export interface SourceFindUpdate {
  query: string;
  activeIndex: number;
}

export const setSourceFindEffect = StateEffect.define<SourceFindUpdate>();

export function computeSourceFindState(doc: string, query: string, activeIndex: number): SourceFindState {
  if (!query) return { query: "", activeIndex: 0, matches: [], truncated: false, decorations: Decoration.none };
  const { matches, truncated } = findMatchRanges(doc, query, MAX_FIND_MATCHES);
  const active = reconcileFindIndex(activeIndex, matches.length);
  const ranges = matches.map((match, index) => Decoration.mark({
    class: index === active ? "mdstudio-find-match mdstudio-find-match--current" : "mdstudio-find-match",
  }).range(match.from, match.to));
  return { query, activeIndex: active, matches, truncated, decorations: ranges.length > 0 ? Decoration.set(ranges, true) : Decoration.none };
}

export const sourceFindField = StateField.define<SourceFindState>({
  create: () => ({ query: "", activeIndex: 0, matches: [], truncated: false, decorations: Decoration.none }),
  update(value, tr) {
    const effect = tr.effects.find((item) => item.is(setSourceFindEffect));
    const update = effect ? (effect.value as SourceFindUpdate) : null;
    if (!update && !tr.docChanged) return value;
    if (update) return computeSourceFindState(tr.state.doc.toString(), update.query, update.activeIndex);
    return computeSourceFindState(tr.state.doc.toString(), value.query, value.activeIndex);
  },
});

export const sourceFindExtensions = [
  sourceFindField,
  EditorView.decorations.from(sourceFindField, (state) => state.decorations),
];

/** 用事务更新查找状态（query 为空即清除高亮）；返回新状态。 */
export function updateSourceFind(view: EditorView, update: SourceFindUpdate): SourceFindState {
  view.dispatch({ effects: setSourceFindEffect.of(update) });
  return view.state.field(sourceFindField);
}

export function sourceFindReport(state: SourceFindState | null | undefined): FindMatchReport {
  return { count: state?.matches.length ?? 0, truncated: state?.truncated ?? false };
}
