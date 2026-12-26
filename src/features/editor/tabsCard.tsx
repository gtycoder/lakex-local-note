/**
 * 「页签卡」（lake-tabs）React 组件 —— 复刻思源页签块的核心交互（261226 用户点单）。
 *
 * 交互：顶部页签切换 / 双击标题改名（Enter 提交、Esc 取消）/ ＋ 新增页签（追加并立刻进入标题编辑，
 * 空标题显示思源同款占位「页签项块」）/ 标题栏滚轮可横向滚动 / ←→ Home End 键盘切页。
 * 内容缺省为多行纯文本（textarea，300ms 防抖 + 失焦/切页/卸载 flush 写入卡值）；切页写 active 下标（随文档同步）。
 * 261226 试验：tab.format === 'lake' 时改挂 EmbeddedLakeEditor（独立 .lake 子文档）；缺省旧数据仍走 textarea。
 * 卡值结构 = core/tabsCard.ts 的 TabsCardValue；所有写操作走那边的纯函数。
 */
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import {
  addTabsCardTab,
  decodeTabsCardValue,
  removeTabsCardTab,
  renameTabsCardTab,
  selectTabsCard,
  setTabsCardTabContent,
  tabsCardTitle,
  type TabsCardValue,
} from "../../core/tabsCard";
import "./tabsCard.css";
import { isCapacitorNativePlatform } from "../../lib/native";
import { TABS_INSERT_FORBIDDEN_CARD_NAMES } from "./liteCardProfile";

export const TABS_COMMIT_DEBOUNCE_MS = 300;

/** 261226 试验：页签富文本内容 = 精简 Lake 实例（单独 chunk，纯文本测试不加载内核）。 */
const LazyEmbeddedLakeEditor = lazy(() => import("./embeddedLakeEditor"));

export interface TabsCardProps {
  editor?: unknown;
  cardValue?: unknown;
  updateCardValue?: (value: TabsCardValue) => void;
}

/** 内核传给自定义卡的编辑器面（闭源；全可选，缺任何一个都静默降级）。只用于撤销/重做等外部改动跟随。 */
interface KernelCardEditor {
  on?(event: string, listener: () => void): unknown;
  off?(event: string, listener: () => void): unknown;
  kernel?: { document?: { getNodeById?(id: string): { attrs?: { value?: unknown } } | null } };
}

export function TabsCardEditor({ editor, cardValue, updateCardValue }: TabsCardProps) {
  const [value, setValue] = useState<TabsCardValue>(() => decodeTabsCardValue(cardValue));
  const valueRef = useRef(value);
  const updateRef = useRef(updateCardValue);
  updateRef.current = updateCardValue;
  const rootRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<TabsCardValue | null>(null);
  const lastWrittenRef = useRef<string | null>(null);
  const lastModelValueRef = useRef<unknown>(null);
  const composingRef = useRef(false);
  const cancelRenameRef = useRef(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const instanceId = useId();

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
  }, []);

  const flush = useCallback(() => {
    clearTimer();
    const next = pendingRef.current;
    pendingRef.current = null;
    if (!next) return;
    lastWrittenRef.current = JSON.stringify(next);
    try { updateRef.current?.(next); } catch { lastWrittenRef.current = null; }
  }, [clearTimer]);

  const scheduleFlush = useCallback(() => {
    clearTimer();
    timerRef.current = window.setTimeout(() => { timerRef.current = null; flush(); }, TABS_COMMIT_DEBOUNCE_MS);
  }, [clearTimer, flush]);

  /** 唯一写入口：立即写（结构动作）或防抖写（输入）。 */
  const apply = useCallback((next: TabsCardValue, immediate: boolean): void => {
    if (next === valueRef.current) return;
    if (JSON.stringify(next) === JSON.stringify(valueRef.current)) return;
    valueRef.current = next;
    setValue(next);
    pendingRef.current = next;
    if (immediate) { flush(); return; }
    if (composingRef.current) { clearTimer(); return; } // 输入法组合中只记待写值，compositionend 再排落盘
    scheduleFlush();
  }, [clearTimer, flush, scheduleFlush]);

  const adoptExternal = useCallback((external: unknown) => {
    const next = decodeTabsCardValue(external);
    const nextJson = JSON.stringify(next);
    if (nextJson === JSON.stringify(valueRef.current)) return;
    if (lastWrittenRef.current !== null && nextJson === lastWrittenRef.current) return;
    if (pendingRef.current) return; // 本地还有没写出去的输入，不拿旧模型值覆盖它
    clearTimer();
    lastWrittenRef.current = null;
    valueRef.current = next;
    setValue(next);
    setEditing(null);
  }, [clearTimer]);

  useEffect(() => { adoptExternal(cardValue); }, [cardValue, adoptExternal]);

  // 撤销/重做不会把新 cardValue 推给自定义卡（与 DataTableCard 同一实测）⇒ 从模型节点读回。
  useEffect(() => {
    const ed = editor as KernelCardEditor | undefined;
    if (typeof ed?.on !== "function") return;
    const syncFromModel = () => {
      const cardEl = rootRef.current?.closest("ne-card") as (HTMLElement & { id?: string }) | null;
      const nodeId = cardEl?.id;
      const documentModel = ed.kernel?.document;
      const getNodeById = documentModel?.getNodeById;
      if (!nodeId || typeof getNodeById !== "function") return;
      let raw: unknown;
      try { raw = getNodeById.call(documentModel, nodeId)?.attrs?.value; } catch { return; }
      if (!raw || raw === lastModelValueRef.current) return;
      lastModelValueRef.current = raw;
      adoptExternal(raw);
    };
    ed.on("contentchange", syncFromModel);
    return () => { ed.off?.("contentchange", syncFromModel); };
  }, [adoptExternal, editor]);

  // 卸载（切换文档/关标签）补写最后一个防抖窗口里的输入。
  useEffect(() => () => { flush(); }, [flush]);

  useEffect(() => {
    if (editing === null) return;
    const input = titleRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [editing]);

  const activeIndex = Math.max(0, Math.min(value.active, value.tabs.length - 1));
  const activeTab = value.tabs[activeIndex] ?? value.tabs[0];

  function beginRename(index: number): void {
    cancelRenameRef.current = false;
    setTitleDraft(valueRef.current.tabs[index]?.title ?? "");
    setEditing(index);
  }

  function finishRename(commit: boolean): void {
    if (editing === null) return;
    const index = editing;
    setEditing(null);
    if (!commit) return;
    apply(renameTabsCardTab(valueRef.current, index, titleDraft.trim()), true);
  }

  function selectTab(index: number): void {
    if (editing !== null) finishRename(true);
    apply(selectTabsCard(valueRef.current, index), true);
  }

  function addTab(): void {
    if (editing !== null) finishRename(true);
    const index = valueRef.current.tabs.length;
    apply(addTabsCardTab(valueRef.current), true);
    cancelRenameRef.current = false;
    setTitleDraft("");
    setEditing(index);
  }

  function removeTab(index: number): void {
    if (valueRef.current.tabs.length <= 1) return;
    if (editing !== null) setEditing(null);
    apply(removeTabsCardTab(valueRef.current, index), true);
  }

  function onTabListKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (editing !== null) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-tabs-card-tab]");
    if (!target) return;
    const current = Number(target.getAttribute("data-tabs-card-tab"));
    if (!Number.isInteger(current)) return;
    const count = valueRef.current.tabs.length;
    let next = -1;
    if (event.key === "ArrowRight") next = (current + 1) % count;
    else if (event.key === "ArrowLeft") next = (current - 1 + count) % count;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    if (next < 0) return;
    event.preventDefault();
    apply(selectTabsCard(valueRef.current, next), true);
    window.requestAnimationFrame(() => {
      rootRef.current?.querySelector<HTMLElement>(`[data-tabs-card-tab="${next}"]`)?.focus();
    });
  }

  // 261226 用户定：移动端页签卡只读（也不能从 dock 插入）。editorComponent 在 Capacitor 端直接渲染 Viewer。
  if (isCapacitorNativePlatform()) return <TabsCardViewer cardValue={cardValue} />;

  return (
    <div className="lake-tabs-card" ref={rootRef} data-tabs-card="true">
      <div className="lake-tabs-card__bar">
        <div className="lake-tabs-card__list" role="tablist" aria-label="页签" onKeyDown={onTabListKeyDown}>
          {value.tabs.map((tab, index) => editing === index ? (
            <span key={index} className="lake-tabs-card__tab-slot lake-tabs-card__tab-slot--editing">
              <input
                ref={titleRef}
                className="lake-tabs-card__title-input"
                type="text"
                aria-label="页签标题"
                value={titleDraft}
                maxLength={80}
                spellCheck={false}
                onChange={(event) => setTitleDraft(event.target.value)}
                onBlur={() => {
                  const cancel = cancelRenameRef.current;
                  cancelRenameRef.current = false;
                  finishRename(!cancel);
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                  if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                  else if (event.key === "Escape") { event.preventDefault(); cancelRenameRef.current = true; event.currentTarget.blur(); }
                }}
              />
            </span>
          ) : (
            <span key={index} className="lake-tabs-card__tab-slot">
              <button
                type="button"
                role="tab"
                id={`${instanceId}-tab-${index}`}
                aria-selected={index === activeIndex}
                aria-controls={`${instanceId}-panel-${index}`}
                tabIndex={index === activeIndex ? 0 : -1}
                data-tabs-card-tab={index}
                className={`lake-tabs-card__tab${index === activeIndex ? " is-active" : ""}`}
                onClick={() => selectTab(index)}
                onDoubleClick={() => beginRename(index)}
                title={tabsCardTitle(tab)}
              >
                <span className="lake-tabs-card__tab-label">{tabsCardTitle(tab)}</span>
              </button>
              {value.tabs.length > 1 && (
                <button
                  type="button"
                  className="lake-tabs-card__tab-remove"
                  aria-label={`删除页签 ${tabsCardTitle(tab)}`}
                  title="删除页签"
                  onClick={(event) => { event.stopPropagation(); removeTab(index); }}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </span>
          ))}
          <button type="button" className="lake-tabs-card__add" aria-label="添加页签" title="添加页签" onClick={addTab}>
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        className="lake-tabs-card__panel"
        id={`${instanceId}-panel-${activeIndex}`}
        role="tabpanel"
        aria-labelledby={`${instanceId}-tab-${activeIndex}`}
      >
        {activeTab.format === "lake" ? (
          <Suspense fallback={<div className="lake-tabs-card__lake-loading" role="status">正在加载页签内容…</div>}>
            <LazyEmbeddedLakeEditor
              key={activeIndex}
              body={activeTab.content}
              outerEditor={editor}
              className="lake-tabs-card__lake"
              forbiddenCardNames={TABS_INSERT_FORBIDDEN_CARD_NAMES}
              onChange={(next) => apply(setTabsCardTabContent(valueRef.current, activeIndex, next), false)}
            />
          </Suspense>
        ) : (
          <textarea
            className="lake-tabs-card__content"
            aria-label={`${tabsCardTitle(activeTab)}内容`}
            placeholder="输入页签内容…"
            value={activeTab.content}
            rows={4}
            spellCheck={false}
            onChange={(event) => apply(setTabsCardTabContent(valueRef.current, activeIndex, event.target.value), false)}
            onCompositionStart={() => { composingRef.current = true; clearTimer(); }}
            onCompositionEnd={(event) => {
              composingRef.current = false;
              const next = setTabsCardTabContent(valueRef.current, activeIndex, event.currentTarget.value);
              if (next !== valueRef.current) { valueRef.current = next; setValue(next); pendingRef.current = next; }
              if (pendingRef.current) scheduleFlush();
            }}
            onBlur={() => { if (pendingRef.current) flush(); }}
          />
        )}
      </div>
    </div>
  );
}

/** 阅读态（锁定文档 Viewer）：可临时切页（不写回），无标题编辑/新增/删除/输入框。 */
export function TabsCardViewer({ cardValue }: TabsCardProps) {
  const value = useMemo(() => decodeTabsCardValue(cardValue), [cardValue]);
  const [localActive, setLocalActive] = useState(value.active);
  const instanceId = useId();
  useEffect(() => { setLocalActive((current) => Math.min(Math.max(0, current), value.tabs.length - 1)); }, [value]);
  useEffect(() => { setLocalActive(value.active); }, [value.active]);
  const activeIndex = Math.max(0, Math.min(localActive, value.tabs.length - 1));
  const activeTab = value.tabs[activeIndex] ?? value.tabs[0];
  return (
    <div className="lake-tabs-card lake-tabs-card--readonly" data-tabs-card="true">
      <div className="lake-tabs-card__bar">
        <div className="lake-tabs-card__list" role="tablist" aria-label="页签">
          {value.tabs.map((tab, index) => (
            <button
              key={index}
              type="button"
              role="tab"
              id={`${instanceId}-tab-${index}`}
              aria-selected={index === activeIndex}
              aria-controls={`${instanceId}-panel-${index}`}
              tabIndex={index === activeIndex ? 0 : -1}
              className={`lake-tabs-card__tab${index === activeIndex ? " is-active" : ""}`}
              onClick={() => setLocalActive(index)}
            >
              <span className="lake-tabs-card__tab-label">{tabsCardTitle(tab)}</span>
            </button>
          ))}
        </div>
      </div>
      <div
        className="lake-tabs-card__panel"
        id={`${instanceId}-panel-${activeIndex}`}
        role="tabpanel"
        aria-labelledby={`${instanceId}-tab-${activeIndex}`}
      >
        {activeTab.format === "lake" ? (
          activeTab.content.trim() ? (
            <Suspense fallback={<div className="lake-tabs-card__lake-loading" role="status">正在加载页签内容…</div>}>
              <LazyEmbeddedLakeEditor key={activeIndex} body={activeTab.content} readOnly forbiddenCardNames={TABS_INSERT_FORBIDDEN_CARD_NAMES} onChange={() => { /* viewer 不写回 */ }} />
            </Suspense>
          ) : (
            <div className="lake-tabs-card__empty">暂无内容</div>
          )
        ) : activeTab.content ? (
          <div className="lake-tabs-card__read">{activeTab.content}</div>
        ) : (
          <div className="lake-tabs-card__empty">暂无内容</div>
        )}
      </div>
    </div>
  );
}
