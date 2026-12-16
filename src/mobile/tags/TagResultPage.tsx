import { useEffect, useRef, useState, type ReactNode } from "react";
import { EmptyState } from "../ui/EmptyState";
import type { TagAggregateRow } from "./tagAggregate";

const PAGE_SIZE = 50;

export function TagResultPage({ title, empty, rows, autoLoad, separateCards = false, renderRow }: {
  title: string;
  empty: string;
  rows: readonly TagAggregateRow[];
  autoLoad: boolean;
  separateCards?: boolean;
  renderRow: (row: TagAggregateRow) => ReactNode;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const moreRef = useRef<HTMLButtonElement>(null);
  const hasMore = limit < rows.length;

  useEffect(() => {
    const button = moreRef.current;
    if (!hasMore || !autoLoad || !button || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || button === document.activeElement) return;
      observer.disconnect();
      setLimit(current => current === limit ? current + PAGE_SIZE : current);
    }, { root: button.closest(".mobile-scroll"), rootMargin: "0px 0px 160px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, [autoLoad, hasMore, limit]);

  const separate = separateCards && rows.length > 0;
  return (
    <div className={separate ? "mb-set-items" : "mb-set-section"} role="group" aria-label={title}>
      <div className="mb-set-section__title">{title}（{rows.length}）</div>
      {rows.length === 0 ? <EmptyState inset>{empty}</EmptyState> : rows.slice(0, limit).map(renderRow)}
      {hasMore && (
        <div className="mb-set-item">
          <button ref={moreRef} type="button" className="mb-btn mb-btn--secondary"
            onClick={() => setLimit(current => current + PAGE_SIZE)}>
            加载更多{title}（{limit} / {rows.length}）
          </button>
        </div>
      )}
    </div>
  );
}
