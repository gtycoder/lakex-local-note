/** 本地文件空态「最近打开」列表（F6）：最多 8 条；只显示名称 / 路径 / 相对时间；失效项置灰并可重新授权。 */
import { useEffect, useState } from "react";
import { FileText, Folder, X } from "lucide-react";
import { Tooltip } from "../../components/ui/Tooltip";
import { formatRelativeTime, type LocalMarkdownRecentEntry, type ResolvedLocalMarkdownRecent } from "./recent";

export interface LocalMarkdownRecentProps {
  items: readonly ResolvedLocalMarkdownRecent[];
  onOpen: (item: ResolvedLocalMarkdownRecent) => void;
  onRemove: (entry: LocalMarkdownRecentEntry) => void;
  onClear: () => void;
}

export function LocalMarkdownRecent({ items, onOpen, onRemove, onClear }: LocalMarkdownRecentProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  if (items.length === 0) return null;
  return (
    <section className="mdstudio-recent" aria-label="最近打开">
      <div className="mdstudio-recent__head">
        <h4 className="mdstudio-recent__title">最近打开</h4>
        <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" aria-label="清空最近记录" onClick={onClear}>清空记录</button>
      </div>
      <ul className="mdstudio-recent__list">
        {items.map((item) => {
          const entry = item.entry;
          const invalid = item.status === "invalid";
          const kindLabel = entry.kind === "directory" ? "目录" : "文件";
          const actionLabel = invalid ? "重新选择 " : "打开 ";
          return (
            <li key={entry.kind + ":" + entry.path} className="mdstudio-recent__item">
              <button
                type="button"
                className={"ln-row mdstudio-recent__row" + (invalid ? " is-stale" : "")}
                aria-label={actionLabel + kindLabel + " " + entry.name}
                title={entry.path}
                onClick={() => onOpen(item)}
              >
                <span className="ln-row__icon">{entry.kind === "directory" ? <Folder size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}</span>
                <span className="mdstudio-recent__main">
                  <span className="mdstudio-recent__name">{entry.name}</span>
                  <span className="mdstudio-recent__meta">{entry.path}</span>
                  {invalid && (
                    <span className="mdstudio-recent__status">{item.reason === "file-missing" ? "文件已移动或删除，点击重新选择" : "目录或记录已失效，点击重新选择"}</span>
                  )}
                </span>
                <span className="mdstudio-recent__time">{formatRelativeTime(entry.openedAt, now)}</span>
              </button>
              <Tooltip label="移除最近记录">
                <button type="button" className="ln-iconbtn ln-iconbtn--compact mdstudio-recent__remove" aria-label={"移除最近记录 " + entry.name} onClick={() => onRemove(entry)}>
                  <X size={13} aria-hidden="true" />
                </button>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
