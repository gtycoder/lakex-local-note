/** 本地 Markdown 文内查找条（F3）：渲染态与源码态共用；只查找不替换。 */
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { Tooltip } from "../../components/ui/Tooltip";

export interface LocalMarkdownFindBarProps {
  query: string;
  matchCount: number;
  truncated: boolean;
  activeIndex: number;
  inputRef: RefObject<HTMLInputElement>;
  onQueryChange: (value: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

export function LocalMarkdownFindBar({ query, matchCount, truncated, activeIndex, inputRef, onQueryChange, onPrev, onNext, onClose }: LocalMarkdownFindBarProps) {
  const hasMatches = matchCount > 0 && query.length > 0;
  const position = hasMatches ? Math.min(activeIndex + 1, matchCount) : 0;
  const countText = hasMatches ? position + "/" + matchCount + (truncated ? "+" : "") : (query.length > 0 ? "0/0" : "0/0");
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.shiftKey) onPrev();
      else onNext();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };
  return (
    <div className="mdstudio-findbar" role="search" aria-label="文内查找">
      <span className="ln-input mdstudio-findbar__field">
        <Search size={14} className="ln-input__icon" aria-hidden="true" />
        <input
          ref={inputRef}
          className="ln-input__field"
          type="search"
          value={query}
          placeholder="在文档中查找"
          aria-label="在文档中查找"
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </span>
      <span className="mdstudio-findbar__count" aria-live="polite" data-find-count={countText}>{countText}</span>
      <Tooltip label="上一个（Shift+Enter）">
        <button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="上一个匹配" disabled={!hasMatches} onClick={onPrev}>
          <ChevronUp size={15} aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label="下一个（Enter）">
        <button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="下一个匹配" disabled={!hasMatches} onClick={onNext}>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label="关闭查找（Esc）">
        <button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="关闭查找" onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  );
}
