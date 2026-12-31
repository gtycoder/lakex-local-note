/**
 * 本地 Markdown 右侧只读大纲（F4，261231）：模仿知识库自建大纲（OutlineSidebar / OutlineList）的几何、行样式与交互：
 * 复用全局 outline.css 的 .outline-list / .outline-item / 级别徽标 / 折叠箭头 / 空态 .ln-empty，以及 dock 头部的筛选行。
 * 只读导航：点击跳转、当前标题高亮、折叠 / 展开、筛选、无标题空态；不写 Markdown、不加载 Lakex 内核。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Filter } from "lucide-react";
import { DockFilterRow, useDockFilter } from "../../components/ui/DockFilterBar";
import { Tooltip } from "../../components/ui/Tooltip";
import { collapsedOutlineIds, visibleOutlineHeadings, type LocalMarkdownOutlineHeading } from "./outline";

export interface LocalMarkdownOutlineProps {
  headings: readonly LocalMarkdownOutlineHeading[];
  truncated: boolean;
  activeId: string | null;
  onSelect: (heading: LocalMarkdownOutlineHeading) => void;
}

export function LocalMarkdownOutline({ headings, truncated, activeId, onSelect }: LocalMarkdownOutlineProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [filterDraft, setFilterDraft] = useState("");
  const filter = useDockFilter(filterDraft, setFilterDraft);
  const filterQuery = filterDraft.trim().toLowerCase();
  const visible = useMemo(() => visibleOutlineHeadings(headings, collapsed, filterQuery), [headings, collapsed, filterQuery]);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activeId) return;
    const row = listRef.current?.querySelector<HTMLElement>("[data-outline-id=\"" + activeId + "\"]");
    row?.scrollIntoView?.({ block: "nearest" });
  }, [activeId, visible.length]);

  const toggleCollapsed = (id: string): void => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <aside className="mdstudio-outline" aria-label="大纲">
      <div className="sidebar-toolbar-row outline-sidebar__header">
        <span className="sidebar-toolbar-title">大纲</span>
        <div className="list-heading">
          <Tooltip label="筛选大纲">
            <button
              type="button"
              className={"dock-icon-btn ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent filter-btn" + (filter.active ? " is-active" : "")}
              aria-label="筛选大纲"
              aria-pressed={filter.open}
              onClick={filter.toggle}
            ><Filter size={14} aria-hidden="true" /></button>
          </Tooltip>
          <Tooltip label="展开全部">
            <button type="button" className="dock-icon-btn ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent" aria-label="展开全部大纲" onClick={() => setCollapsed(new Set())}><ChevronsUpDown size={14} aria-hidden="true" /></button>
          </Tooltip>
          <Tooltip label="折叠全部">
            <button type="button" className="dock-icon-btn ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent" aria-label="折叠全部大纲" onClick={() => setCollapsed(collapsedOutlineIds(headings))}><ChevronsDownUp size={14} aria-hidden="true" /></button>
          </Tooltip>
        </div>
      </div>
      <DockFilterRow filter={filter} placeholder="筛选大纲" />
      <div ref={listRef} className="outline-list mdstudio-outline__list" role="tree" aria-label="文档大纲">
        {headings.length === 0 && !filterQuery ? (
          <div className="ln-empty">本文没有标题</div>
        ) : visible.length === 0 ? (
          <div className="ln-empty">无匹配条目</div>
        ) : (
          visible.map((node) => {
            const isCollapsed = collapsed.has(node.id);
            const showChildGuide = node.hasChildren && !isCollapsed && !filterQuery;
            const active = node.id === activeId;
            const guides: number[] = [];
            for (let d = 2; d <= node.depth; d += 1) guides.push(d);
            return (
              <div
                key={node.id}
                className={"outline-item" + (active ? " outline-item--selected" : "") + (node.hasChildren ? " has-children" : "")}
                role="treeitem"
                tabIndex={0}
                aria-level={node.depth}
                aria-expanded={node.hasChildren ? !isCollapsed : undefined}
                aria-current={active ? "location" : undefined}
                data-outline-id={node.id}
                data-depth={node.depth}
                data-outline-level={node.level}
                title={node.text}
                onClick={() => onSelect(node)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onSelect(node);
                }}
              >
                {guides.map((level) => (
                  <span key={"g" + level} className="mdstudio-outline__guide" data-guide-level={level} aria-hidden="true" />
                ))}
                {showChildGuide && <span className="mdstudio-outline__guide mdstudio-outline__guide--bottom" data-guide-level={Math.min(7, node.depth + 1)} aria-hidden="true" />}
                {node.hasChildren ? (
                  <button
                    type="button"
                    className={"outline-item__fold" + (isCollapsed ? " is-collapsed" : "")}
                    tabIndex={-1}
                    aria-label={isCollapsed ? "展开" : "折叠"}
                    onClick={(event) => { event.stopPropagation(); toggleCollapsed(node.id); }}
                  ><ChevronRight size={13} aria-hidden="true" /></button>
                ) : (
                  <span className="outline-item__fold-slot" aria-hidden="true" />
                )}
                <span className={"outline-item__level outline-item__level--" + Math.min(6, Math.max(1, node.level))}>H{node.level}</span>
                <span className="outline-item__text">{node.text || "\u00a0"}</span>
              </div>
            );
          })
        )}
        {truncated && headings.length > 0 && (
          <p className="mdstudio-outline__hint">标题较多，仅显示前 {headings.length} 个</p>
        )}
      </div>
    </aside>
  );
}
