import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { NativeDialog } from "../ui/Overlay";
import { Clock, File, Search, Sparkles, StickyNote, X } from "lucide-react";
import { native } from "../../lib/native";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { createRequestVersion } from "../../core/requestVersion";
import { isImeConfirming } from "../../core/ime";
import { formatMd } from "../../core/dateFormat";
import { initialSearchIndex, nextSearchIndex } from "../model/searchNavigation";
import { prefetchEditorKernelNow } from "../../features/editor/kernelPrefetch";
import {
  matchTagSearch,
  searchIdleHint,
  type SearchHit,
  type TagSearchIndex,
} from "../../features/search/searchScope";
import {
  SEARCH_SPACES,
  filterBySearchSpace,
  normalizeSearchSpace,
  searchSpaceNoResultHint,
  type SearchSpace,
} from "../../features/search/searchSpace";
import { loadAiWritingSearchConversations, matchAiWritingSearch, type AiWritingSearchConversation } from "../../features/search/aiWritingSearch";
import { clearRecentSearches, pushRecentSearch, readRecentSearches, writeRecentSearches } from "../../features/search/recentSearches";
import { loadTagSearchIndex } from "../../features/search/tagSearchIndex";

function formatUpdatedAt(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : formatMd(date);
}

/** 结果行元信息（复用既有 ln-row2__meta 文案位）：文档/小记/标签命中原口径，AI 写作补模式与命中字段。 */
function searchResultMeta(result: SearchHit): string {
  if (result.matchType === "tag") return "标签：" + (result.tagNames?.join("、") ?? "");
  const date = formatUpdatedAt(result.updatedAt);
  if (result.kind === "ai-writing") {
    const mode = result.aiWritingMode === "docs" ? "多文档推理" : "对话写作";
    const matched = result.matchType === "body" ? "提示词命中" : "标题命中";
    return [mode, matched, date].filter(Boolean).join("，");
  }
  const base = result.kind === "quick-note" ? "小记" : result.parentTitle || "个人笔记";
  return base + (date ? "，" + date : "");
}

/** 结果行尾徽标：种类优先（小记 / AI 写作），文档仍按命中类型（标签 / 正文 / 标题）。 */
function searchResultBadge(result: SearchHit): string {
  if (result.kind === "quick-note") return "小记";
  if (result.kind === "ai-writing") return "AI 写作";
  if (result.matchType === "tag") return "标签";
  if (result.matchType === "body") return "正文";
  return "标题";
}

/** 只有文档命中才值得预取编辑器内核（小记 / AI 会话不挂 Lake 编辑器）。 */
function isDocumentHit(result: SearchHit): boolean {
  return (result.kind ?? "note") === "note";
}

export function SearchPanel({
  open,
  initialQuery,
  onOpenNote,
  onOpenQuickNote,
  onOpenAiConversation,
  onClose,
  initialSpace,
  diaryNoteIds,
}: {
  open: boolean;
  initialQuery: string;
  onOpenNote: (id: string, query: string) => void;
  onOpenQuickNote: (id: string) => void;
  /** 261217：AI 写作会话命中 → 宿主切到 AI 写作并打开该会话。 */
  onOpenAiConversation?: (id: string) => void;
  onClose: () => void;
  /** 261217：从哪个空间打开搜索 ⇒ 默认空间筛选（每次打开按当前空间重置；缺省 all）。 */
  initialSpace?: SearchSpace;
  /**
   * 261217：日记条目文档 id 集合（App 始终传入，来自 diaryEntryIds(treeNodes)）。
   * 纯显示层过滤 —— 不改 FTS/索引、不改主进程 search_notes（日记就是普通文档，本来就在索引里）。
   * 空集合 = 一篇都没有（不要当成"不过滤"）；不给 ⇒ 日记筛选为空、知识库不排除。
   */
  diaryNoteIds?: ReadonlySet<string> | null;
}) {
  /** 空间筛选（261217 二改：5 个一级空间；无「全部」/无第二行字段范围）。只属于本次打开，每次 open 按 initialSpace 重置。 */
  const [space, setSpace] = useState<SearchSpace>(() => normalizeSearchSpace(initialSpace));
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SearchHit[]>([]);
  /** 最近搜索（localStorage；空查询时展示，点一下直接执行）。 */
  const [recent, setRecent] = useState<string[]>([]);
  /** 标签命中用索引（既有 IPC 拼接，不新增索引）；null = 不可用/未就绪。 */
  const [tagIndex, setTagIndex] = useState<TagSearchIndex | null>(null);
  const [tagIndexLoading, setTagIndexLoading] = useState(false);
  /** AI 写作会话命中：复用 aiWritingList（与 AI 写作左栏搜索同一数据源），仅按标题 / 提示词匹配。 */
  const [aiWritingConversations, setAiWritingConversations] = useState<AiWritingSearchConversation[]>([]);
  const [aiWritingLoading, setAiWritingLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const requestVersionRef = useRef(createRequestVersion());

  useEffect(() => {
    if (open) {
      setQuery(initialQuery);
      setActiveIndex(-1);
      setRecent(readRecentSearches());
      // 每次打开都按当前所在空间重置空间筛选（不沿用上次手选的）。
      setSpace(normalizeSearchSpace(initialSpace));
    }
  }, [open, initialQuery, initialSpace]);

  // 标签命中索引：每次打开装载一次（用户可能刚改过标签）；不可用 ⇒ null，标签结果为空但搜索照常。
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setTagIndex(null);
    setTagIndexLoading(true);
    void loadTagSearchIndex()
      .then((index) => { if (alive) setTagIndex(index); })
      .finally(() => { if (alive) setTagIndexLoading(false); });
    return () => { alive = false; };
  }, [open]);

  // AI 写作会话装载：每次打开装载一次（与 AI 写作左栏搜索同一 IPC）。不可用/失败 ⇒ 空，不影响其它搜索。
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setAiWritingConversations([]);
    setAiWritingLoading(true);
    void loadAiWritingSearchConversations()
      .then((conversations) => { if (alive) setAiWritingConversations(conversations); })
      .finally(() => { if (alive) setAiWritingLoading(false); });
    return () => { alive = false; };
  }, [open]);

  useEffect(() => {
    const version = requestVersionRef.current.next();
    setSearchError(null);
    if (!open) {
      setSearching(false);
      return () => requestVersionRef.current.invalidate();
    }
    const q = query.trim();
    if (!q) {
      setResults([]);
      setActiveIndex(-1);
      setSearching(false);
      return () => requestVersionRef.current.invalidate();
    }
    setSearching(true);
    // 261228：查询已变，上一关键词的结果不能继续显示/可打开（等新结果回来再填充）。
    setResults([]);
    setActiveIndex(-1);
    if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(async () => {
      try {
        const nextResults = await native.searchNotes(q, 50);
        if (requestVersionRef.current.isCurrent(version)) {
          setResults(nextResults as SearchHit[]);
          setActiveIndex(initialSearchIndex(nextResults.length));
        }
      } catch (error) {
        if (requestVersionRef.current.isCurrent(version)) {
          setResults([]); setActiveIndex(-1);
          setSearchError(getNativeErrorMessage(error) || "无法完成搜索");
        }
      } finally {
        if (requestVersionRef.current.isCurrent(version)) setSearching(false);
      }
    }, 120);
    return () => {
      if (timerRef.current !== undefined) { window.clearTimeout(timerRef.current); timerRef.current = undefined; }
      requestVersionRef.current.invalidate();
    };
  }, [query, open, retry]);

  const trimmedQuery = query.trim();
  /** 标签空间：按标签名匹配文档 + 小记（既有 tag 索引纯函数）。 */
  const tagHits = useMemo(
    () => (space === "tags" && tagIndex && trimmedQuery ? matchTagSearch(tagIndex, trimmedQuery) : []),
    [space, tagIndex, trimmedQuery],
  );
  /** AI 写作空间：既有 aiWritingList；按标题 / 提示词，不读消息正文。 */
  const aiHits = useMemo(
    () => (space === "ai" ? matchAiWritingSearch(aiWritingConversations, trimmedQuery) : []),
    [space, aiWritingConversations, trimmedQuery],
  );
  /**
   * 261217 二改：每个空间自己的搜索能力（无字段范围页签）——
   * 知识库/小记/日记 = 主进程标题+正文命中（filterBySearchSpace 收窄）；
   * 标签 = 按标签名；AI 写作 = 会话标题/提示词。
   */
  const visibleResults = useMemo(() => {
    if (space === "ai") return aiHits;
    if (space === "tags") return tagHits;
    return filterBySearchSpace(results, space, diaryNoteIds);
  }, [space, aiHits, tagHits, results, diaryNoteIds]);
  /** 键盘导航目标：有关键词 = 结果列表；空查询 = 最近搜索。 */
  const navigable = trimmedQuery ? visibleResults : recent;
  const idleHint = searchIdleHint(space);
  const noResultHint = searchSpaceNoResultHint(space);
  /** 标签空间 / AI 写作空间的数据还在装载 ⇒ 先不给「没有匹配结果」（避免误导）。 */
  const tagIndexPending = space === "tags" && tagIndexLoading;
  const aiWritingPending = space === "ai" && aiWritingLoading;
  const indexPending = tagIndexPending || aiWritingPending;
  const indexPendingText = tagIndexPending ? "正在载入标签索引…" : "正在载入 AI 写作会话…";

  if (!open) return null;

  const commitQuery = (value: string) => {
    const next = pushRecentSearch(recent, value);
    if (next.length === recent.length && next.every((item, index) => item === recent[index])) return;
    setRecent(next);
    writeRecentSearches(next);
  };
  const openResult = (result: SearchHit) => {
    commitQuery(trimmedQuery);
    if (result.kind === "ai-writing") onOpenAiConversation?.(result.id);
    else if (result.kind === "quick-note") onOpenQuickNote(result.id);
    else onOpenNote(result.id, result.matchType === "body" ? trimmedQuery : "");
    onClose();
  };
  const openActive = () => {
    if (!trimmedQuery) {
      const recentQuery = recent[activeIndex];
      if (recentQuery) { setQuery(recentQuery); setActiveIndex(-1); }
      return;
    }
    const result = visibleResults[activeIndex];
    if (result) openResult(result);
  };
  /** 键盘步进：还没选中时 ↓ 落到第一条、↑ 落到最后一条；其余沿搜索面板原有的环形步进。 */
  const stepSelection = (delta: 1 | -1) => {
    setActiveIndex((index) => {
      if (navigable.length === 0) return -1;
      if (index < 0) return delta > 0 ? 0 : navigable.length - 1;
      return nextSearchIndex(index, delta, navigable.length);
    });
  };
  const changeSpace = (next: SearchSpace) => {
    setSpace(next);
    setActiveIndex(-1);
  };
  const clearRecents = () => {
    clearRecentSearches();
    setRecent([]);
    setActiveIndex(-1);
  };
  const firstQuickIndex = visibleResults.findIndex((result) => result.kind === "quick-note");
  const firstAiIndex = visibleResults.findIndex((result) => result.kind === "ai-writing");

  return (
    <NativeDialog open onDismiss={onClose} label="搜索标题、正文和标签" surfaceClassName="search-panel search-command-panel" align="top" initialFocus={inputRef}>
        {/* 261115 A29：搜索地标。不用 search 标签——React 18 的已知标签表里没有它，
            会打 "unrecognized tag" 告警且**不产生隐式 role=search**；显式 role 才是等价物。 */}
        <div className="search-panel-input-row" role="search">
          <Search size={16} className="search-panel-search-icon" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") { onClose(); return; }
              if (event.key === "ArrowDown") { event.preventDefault(); stepSelection(1); return; }
              if (event.key === "ArrowUp") { event.preventDefault(); stepSelection(-1); return; }
              if (event.key === "Enter" && !isImeConfirming(event)) { event.preventDefault(); openActive(); }
            }}
            placeholder="搜索标题、正文、标签、小记和 AI 写作（⌘K）"
            aria-describedby="search-panel-help"
          />
          {searching && <span className="search-panel-spinner" aria-label="搜索中" />}
          <button className="ln-iconbtn ln-iconbtn--compact" onClick={onClose} title="关闭（Esc）" aria-label="关闭搜索"><X size={15} /></button>
        </div>
        {/* 261217 空间筛选：从哪个空间打开就默认筛哪个空间；每次打开重置（内部状态，不持久化）。 */}
        <div className="ln-tabs search-scope-tabs search-space-tabs">
          <div className="ln-tabs__track" role="tablist" aria-label="搜索空间">
            {SEARCH_SPACES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={space === item.id}
                className={`ln-tabs__item${space === item.id ? " is-active" : ""}`}
                onClick={() => changeSpace(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div id="search-panel-help" className="search-panel-help">按空间筛选；标题优先；标签空间按标签名匹配；↑↓ 选择，Enter 打开</div>
        {searchError && <div className="ln-empty" role="alert">
          <strong>搜索失败</strong><span>{searchError}</span>
          <button className="ln-btn ln-btn--secondary" onClick={() => setRetry((value) => value + 1)}>重试搜索</button>
        </div>}
        <div className="search-panel-results ln-list-panel ln-list-panel--background" role="listbox" aria-label={trimmedQuery ? "搜索结果" : "最近搜索"} aria-busy={searching}>
          {!trimmedQuery && (
            <div className="ln-empty ln-empty--idle search-panel-idle">
              <Search size={18} />
              <strong>{idleHint.title}</strong>
              <small>{idleHint.detail}</small>
            </div>
          )}
          {!trimmedQuery && recent.length > 0 && (
            <section className="search-recent" aria-label="最近搜索">
              <div className="search-recent__head">
                <span><Clock size={12} />最近搜索</span>
                <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact search-recent__clear" onClick={clearRecents}>清空</button>
              </div>
              <div className="search-recent__list">
                {recent.map((item, index) => (
                  <button
                    key={item}
                    type="button"
                    role="option"
                    aria-selected={index === activeIndex}
                    className={`ln-list-item ln-row2 search-recent__item${index === activeIndex ? " ln-list-item--focus" : ""}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => { setQuery(item); setActiveIndex(-1); }}
                  >
                    <span className="ln-list-item__graphic"><Clock size={14} /></span>
                    <span className="ln-list-item__text ln-ellipsis">{item}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {trimmedQuery && indexPending && visibleResults.length === 0 && !searchError && (
            <div className="ln-empty"><small>{indexPendingText}</small></div>
          )}
          {trimmedQuery && visibleResults.length === 0 && !searching && !searchError && !indexPending && (
            <div className="ln-empty search-panel-empty">
              <strong>{noResultHint.title}</strong>
              <span>{noResultHint.detail}</span>
            </div>
          )}
          {visibleResults.map((result, index) => (
            <Fragment key={result.kind + ":" + result.id}>
              {index === firstQuickIndex && firstQuickIndex > 0 && <div className="search-panel-section">小记</div>}
              {index === firstAiIndex && firstAiIndex > 0 && <div className="search-panel-section">AI 写作</div>}
              <button
                className={`ln-list-item ln-row2${index === activeIndex ? " ln-list-item--focus" : ""}`}
                role="option"
                aria-selected={index === activeIndex}
                onMouseEnter={() => { setActiveIndex(index); if (isDocumentHit(result)) prefetchEditorKernelNow(); }}
                onFocus={() => { if (isDocumentHit(result)) prefetchEditorKernelNow(); }}
                onClick={() => { setActiveIndex(index); openResult(result); }}
              >
                <span className="ln-list-item__graphic">{result.kind === "quick-note" ? <StickyNote size={14} /> : result.kind === "ai-writing" ? <Sparkles size={14} /> : <File size={14} />}</span>
                <span className="ln-list-item__text ln-row2__main ln-ellipsis">
                  <span className="ln-row2__title">{result.title || (result.kind === "quick-note" ? "小记" : result.kind === "ai-writing" ? "新的对话" : "无标题")}</span>
                  {/* snippet 由 buildSnippet 全量 HTML 转义、只含 <mark>（W-10：不需要 dompurify，见 snippet.test.ts） */}
                  {result.snippet && <span className="search-snippet" dangerouslySetInnerHTML={{ __html: result.snippet }} />}
                  <span className="ln-row2__meta">{searchResultMeta(result)}</span>
                </span>
                <span className={`badge ${result.kind === "quick-note" || result.kind === "ai-writing" || result.matchType !== "title" ? "badge--accent" : "badge--muted"}`}>{searchResultBadge(result)}</span>
              </button>
            </Fragment>
          ))}
        </div>
    </NativeDialog>
  );
}
