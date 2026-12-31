/**
 * `+` 插入面板（Lakex SearchCardMenu 同构，261229）。
 *
 * 结构：搜索框（自动聚焦）→ 最近使用（label chips，最多 3 项）→ 基础（两列）/ 布局和样式 / 程序员（单列）
 * → 高亮块二级视图（13 种 Callout 类型 + 移除高亮块）。`+` 面板只收录 Markdown 能落盘的 7 个工具，
 * Lakex 私有的画板 / 数据表 / 日历 / 附件 / 分栏 / 思维导图等不出现。
 *
 * 261231 第四轮：同一组件也服务 `/` 斜杠菜单（`groups` / `quickIcons` / `searchItems` / `recentCatalog`
 * 可覆盖；`+` 面板不传时保持原 7 项与最近使用）。斜杠菜单额外有 Lakex 同款顶部图标行（12 个
 * 作用在空块上的文本/标题/列表/链接/行内代码图标），搜索无结果时与 `+` 面板一样显示空态。
 * 关闭统一由外层 Overlay 负责（Esc / 点外）。
 *
 * DOM 复用 Lakex 的 `.ne-ui-search-card-menu` / `.ne-menu-item-*` / `.ne-icon` 类与图标 sprite，
 * 几何来自已加载的 Lakex CSS，本文件只补交互与在 localMarkdown.css 里用 `--lake-*` 令牌覆盖主题。
 */
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { CALLOUT_TYPES } from "./calloutBlock";
import { LakexIcon } from "./LakexIcon";
import { LOCAL_MD_REMOVE_CALLOUT_LABEL } from "./editorToolbar";
import {
  LAKEX_INSERT_GROUPS,
  LAKEX_INSERT_ITEM_BY_KEY,
  readRecentLakexInsertKeys,
  rememberRecentLakexInsertKey,
  searchLakexInsertItems,
  type LocalMdLakexInsertGroup,
  type LocalMdLakexInsertItem,
} from "./insertMenuData";

const SEARCH_PLACEHOLDER = "请输入搜索内容";
const SEARCH_EMPTY_TEXT = "暂无匹配的搜索结果";
const RECENT_TITLE = "最近使用";
const SEARCH_RESULT_TITLE = "搜索结果";

/** 高亮块二级列表的一行说明（中文，与 Lakex 卡片描述同一语气）。 */
const CALLOUT_TYPE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  note: "备注补充说明",
  abstract: "摘要与要点概括",
  info: "补充信息说明",
  todo: "待办事项清单",
  tip: "操作建议与提示",
  success: "成功结果与完成情况",
  question: "问题与待解决事项",
  warning: "注意事项与风险提醒",
  failure: "失败结果与错误原因",
  danger: "高风险操作警示",
  bug: "缺陷与已知问题",
  example: "示例与用法演示",
  quote: "引用他人内容",
};

type InsertView = "root" | "callout";
type NavMode = "hover" | "selected";

type InsertAction =
  | { readonly kind: "item"; readonly id: string; readonly item: LocalMdLakexInsertItem }
  | { readonly kind: "callout"; readonly id: string; readonly calloutId: string }
  | { readonly kind: "remove-callout"; readonly id: string };

export interface LocalMarkdownInsertPanelProps {
  /** frontmatter 内等场景禁用全部插入项。 */
  readonly disabled?: boolean;
  /** 浮层定位完成（非 visibility:hidden 占位帧）后才聚焦：占位帧 focus() 会被浏览器忽略。 */
  readonly autoFocusReady?: boolean;
  /** 当前选区所在 Callout 的类型（用于高亮已选项）。 */
  readonly activeCalloutType?: string | null;
  /** 当前选区在 Callout 内时给出标签，二级面板提供「移除高亮块」。 */
  readonly calloutLabel?: string | null;
  /** 分组数据；缺省 = `+` 面板 7 项。 */
  readonly groups?: readonly LocalMdLakexInsertGroup[];
  /** 顶部纯图标行（斜杠菜单）；缺省不显示。 */
  readonly quickIcons?: readonly LocalMdLakexInsertItem[];
  /** 搜索函数；缺省 `+` 面板搜索。 */
  readonly searchItems?: (query: string) => readonly LocalMdLakexInsertItem[];
  /** 最近使用只展示本菜单认识的条目；缺省 `+` 面板目录。 */
  readonly recentCatalog?: Readonly<Record<string, LocalMdLakexInsertItem>>;
  /** 初始高亮项（斜杠菜单默认选中第一个图标；`+` 面板保持不选中）。 */
  readonly initialActiveIndex?: number;
  readonly onInsert: (item: LocalMdLakexInsertItem) => void;
  readonly onSelectCallout: (typeId: string) => void;
  readonly onRemoveCallout: () => void;
}

function calloutDescription(id: string): string {
  return CALLOUT_TYPE_DESCRIPTIONS[id] ?? "高亮提示";
}

export function LocalMarkdownInsertPanel({
  disabled = false,
  autoFocusReady = true,
  activeCalloutType = null,
  calloutLabel = null,
  groups = LAKEX_INSERT_GROUPS,
  quickIcons = [],
  searchItems = searchLakexInsertItems,
  recentCatalog = LAKEX_INSERT_ITEM_BY_KEY,
  initialActiveIndex = -1,
  onInsert,
  onSelectCallout,
  onRemoveCallout,
}: LocalMarkdownInsertPanelProps) {
  const [view, setView] = useState<InsertView>("root");
  const [query, setQuery] = useState("");
  const [recentKeys, setRecentKeys] = useState<string[]>(() => readRecentLakexInsertKeys());
  const [activeIndex, setActiveIndex] = useState(initialActiveIndex);
  const [navMode, setNavMode] = useState<NavMode>(initialActiveIndex >= 0 ? "selected" : "hover");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef(new Map<string, HTMLButtonElement>());
  const viewRef = useRef<InsertView>(view);
  viewRef.current = view;

  // 高亮块二级面板：Esc 返回搜索根（根面板的 Esc 仍交给 Overlay 关闭整层）。
  // 必须用 document capture 且在 Overlay 的 Esc 监听之前注册（子组件 effect 先于父组件），
  // 否则 Overlay 的 capture 监听会先关闭整层。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      if (viewRef.current !== "callout") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setView("root");
      setActiveIndex(-1);
      setNavMode("hover");
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // 打开/切换视图时自动聚焦：根面板聚焦搜索框，二级面板聚焦返回按钮。
  useEffect(() => {
    if (!autoFocusReady) return;
    if (view === "root") inputRef.current?.focus({ preventScroll: true });
    else backRef.current?.focus({ preventScroll: true });
  }, [view, autoFocusReady]);

  const recentItems = useMemo(
    () => recentKeys
      .map((key) => recentCatalog[key])
      .filter((item): item is LocalMdLakexInsertItem => Boolean(item)),
    [recentKeys, recentCatalog],
  );
  const hasQuery = query.trim().length > 0;
  const searchResults = useMemo(() => (hasQuery ? searchItems(query) : []), [hasQuery, query, searchItems]);
  const showEmpty = view === "root" && hasQuery && searchResults.length === 0;

  const actions = useMemo<InsertAction[]>(() => {
    if (view === "callout") {
      const list: InsertAction[] = CALLOUT_TYPES.map((type) => ({ kind: "callout" as const, id: `callout:${type.id}`, calloutId: type.id }));
      if (calloutLabel) list.push({ kind: "remove-callout", id: "callout:remove" });
      return list;
    }
    if (hasQuery) {
      return searchResults.map((item) => ({ kind: "item" as const, id: `search:${item.key}`, item }));
    }
    return [
      ...quickIcons.map((item) => ({ kind: "item" as const, id: `quick:${item.key}`, item })),
      ...recentItems.map((item) => ({ kind: "item" as const, id: `recent:${item.key}`, item })),
      ...groups.flatMap((group) => group.items.map((item) => ({ kind: "item" as const, id: `group:${group.key}:${item.key}`, item }))),
    ];
  }, [view, hasQuery, searchResults, recentItems, calloutLabel, quickIcons, groups]);
  const selectedId = activeIndex >= 0 ? actions[activeIndex]?.id ?? null : null;

  useEffect(() => {
    if (activeIndex < 0) return;
    const id = actions[activeIndex]?.id;
    if (id) itemRefs.current.get(id)?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, actions]);

  function remember(key: string): void {
    setRecentKeys(rememberRecentLakexInsertKey(key));
  }

  function openCallout(): void {
    setView("callout");
    setActiveIndex(-1);
    setNavMode("hover");
  }

  function backToRoot(): void {
    setView("root");
    setActiveIndex(-1);
    setNavMode("hover");
  }

  function runAction(action: InsertAction): void {
    if (disabled) return;
    if (action.kind === "remove-callout") { onRemoveCallout(); return; }
    if (action.kind === "callout") {
      remember("callout");
      onSelectCallout(action.calloutId);
      return;
    }
    if (action.item.callout) { openCallout(); return; }
    remember(action.item.key);
    onInsert(action.item);
  }

  function updateQuery(value: string): void {
    setQuery(value);
    if (value.trim()) {
      setActiveIndex(0);
      setNavMode("selected");
    } else {
      setActiveIndex(-1);
      setNavMode("hover");
    }
  }

  function handleHover(actionId: string): void {
    const index = actions.findIndex((action) => action.id === actionId);
    if (index >= 0) setActiveIndex(index);
  }

  function handleMouseMove(): void {
    if (navMode !== "hover") setNavMode("hover");
  }

  function handleMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
    // 按钮不抢焦点，保持编辑器选区；搜索框仍可正常点入。
    if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (actions.length === 0) return;
      event.preventDefault();
      setNavMode("selected");
      setActiveIndex((current) => {
        if (current < 0 || current >= actions.length) return event.key === "ArrowDown" ? 0 : actions.length - 1;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        return (current + delta + actions.length) % actions.length;
      });
      return;
    }
    if (event.key === "Enter") {
      if (actions.length === 0) return;
      const fromInput = event.target instanceof HTMLInputElement;
      if (!fromInput && activeIndex < 0) return;
      event.preventDefault();
      const action = actions[activeIndex >= 0 && activeIndex < actions.length ? activeIndex : 0];
      if (action) runAction(action);
    }
  }

  function setActionRef(actionId: string, node: HTMLButtonElement | null): void {
    if (node) itemRefs.current.set(actionId, node);
    else itemRefs.current.delete(actionId);
  }

  function containerClass(base: string, selected: boolean): string {
    return base + (selected ? " selected" : "") + (disabled ? " disabled" : "");
  }

  function renderGroupTitle(title: string) {
    return (
      <div className="ne-menu-item-group-title">
        <div className="ne-ui-card-menu-group-title">{title}</div>
      </div>
    );
  }

  function renderItemButton(item: LocalMdLakexInsertItem, actionId: string) {
    const selected = selectedId === actionId;
    return (
      <button
        key={actionId}
        ref={(node) => setActionRef(actionId, node)}
        type="button"
        className={containerClass("ne-menu-item-container", selected)}
        data-insert-key={item.key}
        disabled={disabled}
        aria-haspopup={item.callout ? "menu" : undefined}
        onClick={() => runAction({ kind: "item", id: actionId, item })}
        onMouseEnter={() => handleHover(actionId)}
      >
        <span className="ne-menu-item-container-icon"><LakexIcon icon={item.icon} /></span>
        <span className="ne-menu-item-container-content">
          <span className="ne-menu-item-container-title">
            {item.callout ? (
              <span className="ne-menu-item-container-right" aria-hidden="true"><LakexIcon icon="arrow-right" /></span>
            ) : null}
            <span className={"ne-menu-item-container-key" + (item.callout ? " showRightArrow" : "")}>{item.markdownHint}</span>
            {item.label}
          </span>
          <span className="ne-menu-item-container-describe">{item.description}</span>
        </span>
      </button>
    );
  }

  const menuClass = "ne-ui-search-card-menu mdstudio-insert-menu " + (navMode === "selected" ? "show-selected" : "show-hover") + (showEmpty ? " empty" : "");

  return (
    <div
      className={menuClass}
      data-insert-view={view}
      onKeyDown={handleKeyDown}
      onMouseMove={handleMouseMove}
      onMouseDown={handleMouseDown}
    >
      {view === "root" ? (
        <div className="ne-menu-search mdstudio-insert-search">
          <span className="mdstudio-insert-search__icon" aria-hidden="true"><LakexIcon icon="search" /></span>
          <input
            ref={inputRef}
            className="mdstudio-insert-search__input"
            type="text"
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder={SEARCH_PLACEHOLDER}
            aria-label="搜索插入内容"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      ) : (
        <div className="mdstudio-insert-subheader">
          <button
            ref={backRef}
            type="button"
            className="mdstudio-insert-backbtn"
            aria-label="返回插入面板"
            onClick={backToRoot}
          >
            <LakexIcon icon="arrow-left" />
            <span>高亮块</span>
          </button>
        </div>
      )}

      {showEmpty ? (
        <div className="ne-ui-card-search-empty mdstudio-insert-empty" role="status">
          <div className="empty-result-text">{SEARCH_EMPTY_TEXT}</div>
        </div>
      ) : (
        <div className="ne-ui-card-menu-content">
          {view === "root" && !hasQuery && quickIcons.length > 0 ? (
            <div className="ne-menu-item-group icon" data-insert-group="quick">
              <div className="ne-menu-item-group-content">
                {quickIcons.map((item) => {
                  const actionId = `quick:${item.key}`;
                  const selected = selectedId === actionId;
                  return (
                    <button
                      key={actionId}
                      ref={(node) => setActionRef(actionId, node)}
                      type="button"
                      className={containerClass("ne-menu-item-container", selected)}
                      data-insert-key={item.key}
                      data-insert-quick="true"
                      title={item.label}
                      aria-label={item.label}
                      disabled={disabled}
                      onClick={() => runAction({ kind: "item", id: actionId, item })}
                      onMouseEnter={() => handleHover(actionId)}
                    >
                      <span className="ne-menu-item-container-icon"><LakexIcon icon={item.icon} /></span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {view === "root" && !hasQuery && recentItems.length > 0 ? (
            <div className="ne-menu-item-group label" data-insert-group="recent">
              {renderGroupTitle(RECENT_TITLE)}
              <div className="ne-menu-item-group-content">
                {recentItems.map((item) => {
                  const actionId = `recent:${item.key}`;
                  return (
                    <button
                      key={actionId}
                      ref={(node) => setActionRef(actionId, node)}
                      type="button"
                      className={containerClass("ne-menu-item-container mdstudio-insert-recent", selectedId === actionId)}
                      data-insert-key={item.key}
                      data-insert-recent="true"
                      disabled={disabled}
                      aria-label={`最近使用：${item.label}`}
                      onClick={() => runAction({ kind: "item", id: actionId, item })}
                      onMouseEnter={() => handleHover(actionId)}
                    >
                      <span className="ne-menu-item-container-title">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {view === "root" && hasQuery ? (
            <div className="ne-menu-item-group normal" data-insert-group="search">
              {renderGroupTitle(SEARCH_RESULT_TITLE)}
              <div className="ne-menu-item-group-content">
                {searchResults.map((item) => renderItemButton(item, `search:${item.key}`))}
              </div>
            </div>
          ) : null}

          {view === "root" && !hasQuery
            ? groups.map((group) => (
              <div key={group.key} className={`ne-menu-item-group ${group.type}`} data-insert-group={group.key}>
                {renderGroupTitle(group.title)}
                <div className="ne-menu-item-group-content">
                  {group.items.map((item) => renderItemButton(item, `group:${group.key}:${item.key}`))}
                </div>
              </div>
            ))
            : null}

          {view === "callout" ? (
            <>
              <div className="ne-menu-item-group normal mdstudio-insert-callout-group" data-insert-group="callout">
                <div className="ne-menu-item-group-content">
                  {CALLOUT_TYPES.map((type) => {
                    const actionId = `callout:${type.id}`;
                    const isActive = activeCalloutType === type.id;
                    const selected = selectedId === actionId;
                    return (
                      <button
                        key={type.id}
                        ref={(node) => setActionRef(actionId, node)}
                        type="button"
                        className={containerClass("ne-menu-item-container mdstudio-insert-callout-row", selected) + (isActive ? " is-active" : "")}
                        data-callout-id={type.id}
                        aria-pressed={isActive}
                        aria-label={`高亮块类型：${type.label}`}
                        disabled={disabled}
                        onClick={() => runAction({ kind: "callout", id: actionId, calloutId: type.id })}
                        onMouseEnter={() => handleHover(actionId)}
                      >
                        <span className="ne-menu-item-container-icon"><LakexIcon icon="editor-card" /></span>
                        <span className="ne-menu-item-container-content">
                          <span className="ne-menu-item-container-title">
                            <span className="ne-menu-item-container-key">{`[!${type.id}]`}</span>
                            {isActive ? (
                              <span className="mdstudio-insert-callout-check" aria-hidden="true"><LakexIcon icon="check" /></span>
                            ) : null}
                            {type.label}
                          </span>
                          <span className="ne-menu-item-container-describe">{calloutDescription(type.id)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {calloutLabel ? (
                <button
                  ref={(node) => setActionRef("callout:remove", node)}
                  type="button"
                  className="mdstudio-insert-remove"
                  data-insert-key="remove-callout"
                  disabled={disabled}
                  onClick={() => runAction({ kind: "remove-callout", id: "callout:remove" })}
                  onMouseEnter={() => handleHover("callout:remove")}
                >
                  <LakexIcon icon="action-delete" />
                  <span>{LOCAL_MD_REMOVE_CALLOUT_LABEL}</span>
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
