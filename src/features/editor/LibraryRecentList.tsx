/** 知识库空态「最近打开」（261231 第四轮）：最多 8 条；文档图标 + 当前标题 + 相对时间 + 移除 ×；清空记录。 */
import { useEffect, useState } from "react";
import { FileText, X } from "lucide-react";
import { Tooltip } from "../../components/ui/Tooltip";
import { formatLibraryRecentTime, type LibraryRecentNote } from "./libraryRecent";

export interface LibraryRecentListProps {
  items: readonly LibraryRecentNote[];
  onOpen: (noteId: string) => void;
  onRemove?: (noteId: string) => void;
  onClear?: () => void;
}

export function LibraryRecentList({ items, onOpen, onRemove, onClear }: LibraryRecentListProps) {
  /** 相对时间每 30s 刷新一次（与本地文件 F6 同口径）；列表为空时直接不渲染（不占位）。 */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  if (items.length === 0) return null;
  return (
    <section className="library-recent" aria-label="最近打开">
      <div className="library-recent__head">
        <h3 className="library-recent__title">最近打开</h3>
        {onClear && <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" aria-label="清空最近记录" onClick={onClear}>清空记录</button>}
      </div>
      <ul className="library-recent__list">
        {items.map((note) => (
          <li key={note.noteId} className="library-recent__item">
            <button
              type="button"
              className="ln-row library-recent__row"
              aria-label={"打开 " + note.title}
              title={note.title}
              onClick={() => onOpen(note.noteId)}
            >
              <span className="ln-row__icon" aria-hidden="true"><FileText size={15} /></span>
              <span className="ln-row__title library-recent__name">{note.title}</span>
              <span className="library-recent__time">{formatLibraryRecentTime(note.openedAt, now)}</span>
            </button>
            {onRemove && (
              <Tooltip label="移除最近记录">
                <button
                  type="button"
                  className="ln-iconbtn ln-iconbtn--compact library-recent__remove"
                  aria-label={"移除最近记录 " + note.title}
                  onClick={() => onRemove(note.noteId)}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </Tooltip>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
