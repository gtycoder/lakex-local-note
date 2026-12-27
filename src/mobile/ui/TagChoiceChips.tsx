import { Check } from "lucide-react";
import { filterBatchTagOptions } from "../../core/batchTagging";
import { EmptyState } from "./EmptyState";

interface TagChoiceChipsProps {
  options: readonly { id: string; name: string }[];
  selected: readonly string[];
  query: string;
  disabled?: boolean;
  onToggle: (id: string) => void;
}

export function TagChoiceChips({ options, selected, query, disabled, onToggle }: TagChoiceChipsProps) {
  const picked = new Set(selected);
  const needle = query.trim();
  const chosen = options.filter((option) => picked.has(option.id));
  const candidates = filterBatchTagOptions(options.filter((option) => !picked.has(option.id)), needle);

  const chip = (option: (typeof options)[number], checked: boolean) => (
    <button type="button" key={option.id}
      className={"mb-chip mb-chip--shrink" + (checked ? " is-on" : "")}
      aria-pressed={checked} disabled={disabled} onClick={() => onToggle(option.id)}>
      {checked && <Check size={13} aria-hidden="true" />}
      <span className="mb-ellipsis">{option.name}</span>
    </button>
  );

  return (
    <>
      {chosen.length > 0 && (
        <div className="mb-chip-row" role="group" aria-label={"已选标签（" + selected.length + "）"}>
          {chosen.map((option) => chip(option, true))}
        </div>
      )}
      {candidates.length > 0 && (
        <div className={"mb-chip-row" + (chosen.length > 0 ? " mb-chip-row--separated" : "")}
          role="group" aria-label="可选标签">
          {candidates.map((option) => chip(option, false))}
        </div>
      )}
      {candidates.length === 0 && (!chosen.length || needle) && (
        <EmptyState inset>{needle ? "没有匹配的可选标签" : "暂无可选标签"}</EmptyState>
      )}
    </>
  );
}
