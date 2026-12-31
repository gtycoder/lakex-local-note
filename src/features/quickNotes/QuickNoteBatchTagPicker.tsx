/**
 * 小记多选批量加 / 移标签（261231 Q2）：**独立于 QuickNoteTagPicker** 的批量模式——
 * 禁新建、全有 / 部分有 / 全无三态、确认 / 取消。只产出「加哪些 / 移哪些」，写入由工作区逐条串行
 * 调用 setQuickNoteTags（只改关系、不重写正文），部分失败按条汇总。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Minus, Tag } from "lucide-react";
import { Popover } from "../../components/ui/Overlay";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import type { QuickNoteTagSummary } from "../../core/quickNoteTags";

type TagBatchState = "all" | "some" | "none";

export interface QuickNoteBatchTagChanges {
  add: string[];
  remove: string[];
}

export interface QuickNoteBatchTagPickerProps {
  anchor: HTMLElement;
  /** 完整标签目录（含 0 条小记的标签），批量加标签不自动新建。 */
  options: readonly QuickNoteTagSummary[];
  /** 所选小记各自的标签 ID（派生三态用）。 */
  selectedTagSets: readonly (readonly string[])[];
  onConfirm(changes: QuickNoteBatchTagChanges): void;
  onClose(): void;
  disabled?: boolean;
}

export function QuickNoteBatchTagPicker({ anchor, options, selectedTagSets, onConfirm, onClose, disabled = false }: QuickNoteBatchTagPickerProps) {
  const [query, setQuery] = useState("");
  const [toggled, setToggled] = useState<Record<string, "all" | "none">>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const { surfaceRef, style, placed } = usePopoverPosition({ open: true, anchor, width: 320, gap: 6 });

  const initial = useMemo(() => {
    const map = new Map<string, TagBatchState>();
    const noteCount = selectedTagSets.length;
    for (const option of options) {
      if (noteCount === 0) { map.set(option.id, "none"); continue; }
      const withTag = selectedTagSets.reduce((count, tagIds) => count + (tagIds.includes(option.id) ? 1 : 0), 0);
      map.set(option.id, withTag === 0 ? "none" : withTag === noteCount ? "all" : "some");
    }
    return map;
  }, [options, selectedTagSets]);

  const visibleOptions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) => option.name.toLowerCase().includes(needle));
  }, [options, query]);

  useEffect(() => { if (placed) inputRef.current?.focus(); }, [placed]);

  const stateOf = (tagId: string): TagBatchState => toggled[tagId] ?? initial.get(tagId) ?? "none";
  const toggle = (tagId: string): void => {
    if (disabled) return;
    const current = stateOf(tagId);
    setToggled((prev) => ({ ...prev, [tagId]: current === "all" ? "none" : "all" }));
  };

  const { add, remove } = useMemo(() => {
    const add: string[] = [];
    const remove: string[] = [];
    for (const option of options) {
      const before = initial.get(option.id) ?? "none";
      const after = toggled[option.id] ?? before;
      if (after === before) continue;
      if (after === "all") add.push(option.id); else remove.push(option.id);
    }
    return { add, remove };
  }, [options, initial, toggled]);
  const changed = add.length > 0 || remove.length > 0;

  return (
    <Popover
      open
      onDismiss={() => { if (!disabled) onClose(); }}
      label="批量设置标签"
      surfaceRef={surfaceRef}
      style={style ?? { visibility: "hidden" }}
      className="quick-note-tag-picker quick-note-batch-tag-picker"
    >
      <div className="quick-note-tag-picker__head">
        <Tag size={14} /><strong>批量设置标签</strong>
        <span className="quick-note-batch-tag-picker__hint">已选 {selectedTagSets.length} 条</span>
      </div>
      <span className="ln-input ln-input--search quick-note-tag-picker__input">
        <input
          ref={inputRef}
          className="ln-input__field"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索标签"
          aria-label="搜索标签"
        />
      </span>
      <div className="quick-note-tag-picker__section">标签（{options.length}）</div>
      <div className="quick-note-tag-picker__list" role="group" aria-label="标签">
        {visibleOptions.map((option) => {
          const state = stateOf(option.id);
          return (
            <button
              key={option.id}
              type="button"
              role="checkbox"
              aria-checked={state === "all" ? true : state === "some" ? "mixed" : false}
              disabled={disabled}
              className="ln-menu__item quick-note-batch-tag-picker__row"
              onClick={() => toggle(option.id)}
            >
              <span className={"ln-check" + (state !== "none" ? " is-on" : "")} aria-hidden="true">
                {state === "all" ? <Check size={13} /> : state === "some" ? <Minus size={13} /> : null}
              </span>
              <span className="ln-ellipsis ln-menu__label">{option.name}</span>
              <span className="quick-note-batch-tag-picker__state">{state === "all" ? "全有" : state === "some" ? "部分有" : "全无"}</span>
              <span className="quick-note-tag-picker__count">{option.count}</span>
            </button>
          );
        })}
        {visibleOptions.length === 0 && (
          <div className="quick-note-tag-picker__empty">{options.length === 0 ? "还没有标签" : "没有匹配的标签"}</div>
        )}
      </div>
      <div className="quick-note-batch-tag-picker__footer">
        <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" disabled={disabled} onClick={onClose}>取消</button>
        <button
          type="button"
          className="ln-btn ln-btn--primary ln-btn--compact"
          disabled={disabled || !changed}
          onClick={() => { if (!disabled && changed) onConfirm({ add, remove }); }}
        >确认</button>
      </div>
    </Popover>
  );
}
