/**
 * 小记筛选摘要栏（261231 Q3+Q7 合并为同一条工具行）：
 * - 默认态：全部 / 无标签 / 当前选中 / 按关联数前 4 个标签 +「更多标签…」（Q7 快筛）；
 * - 摘要态：搜索 / 时间 / 类型 / 无标签 / 标签包含排除 / 那年今日 → .ln-chip 条件（每个可单删）
 *   +「清除全部」+ 结果计数「显示 n / 共 m 条」；
 * - 默认态计数：无筛选「共 m 条」，单个标签筛选「显示 n / 共 m 条」。
 * 只负责展示与回调；筛选状态仍由 useQuickNoteFilters / useQuickNoteSearch 持有（单一来源）。
 */
import { ChevronDown, X } from "lucide-react";
import type { QuickNoteTagFilter, QuickNoteTagSummary } from "../../core/quickNoteTags";
import {
  buildQuickNoteFilterChips,
  hasActiveQuickNoteFilters,
  isQuickNoteFilterSummaryActive,
  quickNoteFilterCountLabel,
  quickNoteQuickTags,
  type QuickNoteFilterChip,
  type QuickNoteFiltersSnapshot,
} from "../../features/quickNotes/quickNoteFilterSummary";

export interface QuickNoteFilterBarProps {
  state: QuickNoteFiltersSnapshot;
  /** 标签条快筛用（有计数的标签，口径 = tagIndex.tags）。 */
  tags: readonly QuickNoteTagSummary[];
  /** chips 名称反查用完整目录（含 0 条小记的标签，口径 = tagOptions）。 */
  tagOptions: readonly QuickNoteTagSummary[];
  untaggedCount: number;
  totalCount: number;
  visibleCount: number;
  /** 点快筛标签（全部 / 无标签 / 某个标签；已选中的标签再点 = 回到全部）。 */
  onSelectTag(next: QuickNoteTagFilter): void;
  onRemoveChip(chip: QuickNoteFilterChip): void;
  onClearAll(): void;
  /** 「更多标签…」：打开可搜索的单选标签选择器（锚点 = 该按钮）。 */
  onMoreTags(anchor: HTMLElement): void;
}

export function QuickNoteFilterBar({ state, tags, tagOptions, untaggedCount, totalCount, visibleCount, onSelectTag, onRemoveChip, onClearAll, onMoreTags }: QuickNoteFilterBarProps) {
  const active = isQuickNoteFilterSummaryActive(state);
  const filtered = hasActiveQuickNoteFilters(state);
  const countLabel = quickNoteFilterCountLabel(visibleCount, totalCount, filtered);
  const tagNameOf = (tagId: string): string => tagOptions.find((tag) => tag.id === tagId)?.name ?? "已删除标签";
  const chips = active ? buildQuickNoteFilterChips(state, tagNameOf) : [];
  const quick = quickNoteQuickTags(tags, state.tagFilter.kind === "tag" ? state.tagFilter.id : null);
  const selectedTagId = state.tagFilter.kind === "tag" ? state.tagFilter.id : null;

  return (
    <div className="quick-notes-filterbar" data-active={active ? "1" : "0"}>
      <div className="quick-notes-filterbar__scroll" role="group" aria-label={active ? "当前筛选条件" : "按标签筛选小记"}>
        {active ? <>
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className="ln-chip quick-notes-filterbar__chip"
              aria-label={`移除筛选：${chip.label}`}
              onClick={() => onRemoveChip(chip)}
            >
              <span className="ln-ellipsis">{chip.label}</span><X size={11} aria-hidden="true" />
            </button>
          ))}
          <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact quick-notes-filterbar__clear" onClick={onClearAll}>清除全部</button>
        </> : <>
          <button
            type="button"
            className={"ln-chip" + (state.tagFilter.kind === "all" ? " is-selected" : "")}
            aria-pressed={state.tagFilter.kind === "all"}
            onClick={() => onSelectTag({ kind: "all" })}
          ><span>全部</span><span className="ln-chip__count">({totalCount})</span></button>
          {untaggedCount > 0 && (
            <button type="button" className="ln-chip" aria-pressed={false} onClick={() => onSelectTag({ kind: "untagged" })}>
              <span>无标签</span><span className="ln-chip__count">({untaggedCount})</span>
            </button>
          )}
          {quick.selected && (
            <button
              type="button"
              className="ln-chip is-selected"
              aria-pressed={true}
              onClick={() => onSelectTag({ kind: "all" })}
            ><span className="ln-ellipsis">{quick.selected.name}</span><span className="ln-chip__count">({quick.selected.count})</span></button>
          )}
          {quick.top.map((tag) => {
            const selected = selectedTagId === tag.id;
            return (
              <button
                key={tag.id}
                type="button"
                className={"ln-chip" + (selected ? " is-selected" : "")}
                aria-pressed={selected}
                onClick={() => onSelectTag(selected ? { kind: "all" } : { kind: "tag", id: tag.id })}
              ><span className="ln-ellipsis">{tag.name}</span><span className="ln-chip__count">({tag.count})</span></button>
            );
          })}
          {quick.hasMore && (
            <button
              type="button"
              className="ln-chip quick-notes-filterbar__more"
              aria-haspopup="listbox"
              onClick={(event) => onMoreTags(event.currentTarget)}
            ><span>更多标签…</span><ChevronDown size={12} aria-hidden="true" /></button>
          )}
        </>}
      </div>
      <span className="quick-notes-filterbar__count">{countLabel}</span>
    </div>
  );
}
