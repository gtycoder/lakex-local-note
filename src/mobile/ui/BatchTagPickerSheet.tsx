/**
 * 批量「打标签」选择器（261106 task-82）：只做**选择器**，不复用标签页的拖拽/管理模式。
 * - 支持搜索（按名称筛选）；
 * - 多选（已选、候选分组）；确认按钮显示将影响的条数（「确认（N 条）」）；
 * - 与 MobileQuickNoteTagSheet 同一套 mb-* / qn-tag-sheet 视觉；新建标签不在批量里做（避免在批量流程里分裂目录）。
 */
import { useEffect, useState } from "react";
import type { QuickNoteTagSummary } from "../../core/quickNoteTags";
import { toggleBatchTagSelection } from "../../core/batchTagging";
import { MobileSheet } from "./MobileSheet";
import { SheetFooter } from "./SheetFooter";
import { TagChoiceChips } from "./TagChoiceChips";
import { EmptyState } from "./EmptyState";

export interface BatchTagPickerSheetProps {
  open: boolean;
  /** 标签目录（含计数）。 */
  options: readonly QuickNoteTagSummary[];
  /** 将影响的条目条数（确认按钮显示「确认（N 条）」）。 */
  count: number;
  busy?: boolean;
  error?: string | null;
  onConfirm(tagIds: readonly string[]): void;
  onClose(): void;
}

export function BatchTagPickerSheet({ open, options, count, busy, error, onConfirm, onClose }: BatchTagPickerSheetProps) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setPicked([]);
  }, [open]);

  const toggle = (tagId: string): void => {
    setPicked((current) => toggleBatchTagSelection(current, tagId));
  };

  return (
    <MobileSheet
      open={open}
      title="打标签"
      onClose={() => { if (!busy) onClose(); }}
      className="qn-tag-sheet"
      bodyClassName="qn-tag-sheet__body mb-sheet__body--form"
      footer={<SheetFooter
        cancel={{ label: "取消", disabled: busy, onClick: onClose }}
        confirm={{ label: "确认（" + count + " 条）", disabled: picked.length === 0 || count === 0, busy, onClick: () => onConfirm(picked) }}
      />}
    >
      <span className="mb-input qn-tag-sheet__input">
        <input
          value={query}
          aria-label="搜索标签"
          placeholder="搜索标签…"
          onChange={(event) => setQuery(event.target.value)}
        />
      </span>
      <div className="qn-tag-sheet__section"><span>选择标签（已选 {picked.length}）</span></div>
      {error && <div className="qn-tag-sheet__error" role="alert">{error}</div>}
      {options.length === 0 ? (
        <EmptyState inset>还没有标签：先到「标签」页新建</EmptyState>
      ) : (
        <TagChoiceChips options={options} selected={picked} query={query} disabled={busy} onToggle={toggle} />
      )}
    </MobileSheet>
  );
}
