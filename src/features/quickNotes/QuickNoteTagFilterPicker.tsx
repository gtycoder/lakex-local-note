/**
 * 小记标签**单选**选择器（261231 Q7）：可搜索、带计数、可滚动，当前条件始终可见。
 * 与 QuickNoteTagPicker（单条多选/可新建）是两个语义：这里只用来切换标签筛选，复用同一套
 * `.quick-note-tag-picker*` 视觉（不另起第二套标签选择器外观）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, Tag } from "lucide-react";
import { Popover } from "../../components/ui/Overlay";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import type { QuickNoteTagFilter, QuickNoteTagSummary } from "../../core/quickNoteTags";

export interface QuickNoteTagFilterPickerProps {
  anchor: HTMLElement;
  /** 有计数的标签（tagIndex.tags）。 */
  tags: readonly QuickNoteTagSummary[];
  untaggedCount: number;
  value: QuickNoteTagFilter;
  onSelect(next: QuickNoteTagFilter): void;
  onClose(): void;
}

export function QuickNoteTagFilterPicker({ anchor, tags, untaggedCount, value, onSelect, onClose }: QuickNoteTagFilterPickerProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const { surfaceRef, style, placed } = usePopoverPosition({ open: true, anchor, width: 320, gap: 6 });
  const needle = query.trim().toLowerCase();
  const visibleTags = useMemo(
    () => (needle ? tags.filter((tag) => tag.name.toLowerCase().includes(needle)) : tags),
    [tags, needle],
  );
  const showQuickOptions = !needle;
  const selectedTagId = value.kind === "tag" ? value.id : null;

  useEffect(() => { if (placed) inputRef.current?.focus(); }, [placed]);

  const choose = (next: QuickNoteTagFilter): void => { onSelect(next); onClose(); };

  return (
    <Popover
      open
      onDismiss={onClose}
      label="按标签筛选"
      surfaceRef={surfaceRef}
      style={style ?? { visibility: "hidden" }}
      className="quick-note-tag-picker quick-note-tag-filter-picker"
    >
      <div className="quick-note-tag-picker__head"><Tag size={14} /><strong>按标签筛选</strong></div>
      <span className="ln-input ln-input--search quick-note-tag-picker__input">
        <Search size={14} className="ln-input__icon" />
        <input
          ref={inputRef}
          className="ln-input__field"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索标签"
          aria-label="搜索标签"
        />
      </span>
      <div className="quick-note-tag-picker__list" role="listbox" aria-label="标签">
        {showQuickOptions && (
          <button type="button" role="option" aria-selected={value.kind === "all"} className={"ln-menu__item" + (value.kind === "all" ? " is-selected" : "")} onClick={() => choose({ kind: "all" })}>
            <span className="ln-ellipsis ln-menu__label">全部</span>{value.kind === "all" ? <Check size={13} /> : null}
          </button>
        )}
        {showQuickOptions && untaggedCount > 0 && (
          <button type="button" role="option" aria-selected={value.kind === "untagged"} className={"ln-menu__item" + (value.kind === "untagged" ? " is-selected" : "")} onClick={() => choose({ kind: "untagged" })}>
            <span className="ln-ellipsis ln-menu__label">无标签</span><span className="quick-note-tag-picker__count">{untaggedCount}</span>{value.kind === "untagged" ? <Check size={13} /> : null}
          </button>
        )}
        {visibleTags.map((tag) => {
          const selected = selectedTagId === tag.id;
          return (
            <button
              key={tag.id}
              type="button"
              role="option"
              aria-selected={selected}
              className={"ln-menu__item" + (selected ? " is-selected" : "")}
              onClick={() => choose({ kind: "tag", id: tag.id })}
            >
              <span className="ln-ellipsis ln-menu__label">{tag.name}</span>
              <span className="quick-note-tag-picker__count">{tag.count}</span>
              {selected ? <Check size={13} /> : null}
            </button>
          );
        })}
        {visibleTags.length === 0 && <div className="quick-note-tag-picker__empty">没有匹配的标签</div>}
      </div>
    </Popover>
  );
}
