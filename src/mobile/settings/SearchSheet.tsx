/**
 * 搜索 Sheet（Phase 3b；261105 增强：范围筛选 + 最近搜索 + 空态引导）。
 *
 * 与桌面同语义（FTS/摘要/小记合并都在 bridge.searchNotes 里，见 data/noteRepository），
 * UI 用移动端语汇：MobileSheet 外壳 + mb-segment 分段控件 + mb-chip 最近搜索 + mb-empty 空态。
 *
 * 范围筛选 = **设备本地视图**（只影响本次召回的字段，不写库、不进同步）：
 * 全部 / 标题 / 正文 / 标签 —— 定义与纯逻辑在 src/mobile/search/searchScope.ts。
 * 最近搜索 = localStorage 里「真正执行过」的查询（回车 / 点结果 / 点最近项），最多 8 条，可清空。
 *
 * 键盘与触摸不回归：
 * - 返回键/右滑/遮罩关闭仍由 MobileSheet 统一处理（本文件不手写 scrim/返回栈）；
 * - 输入框内 Esc 也直接关闭（桌面 SearchPanel 同口径）；Enter = 立即搜索并记入最近搜索；
 * - 结果行整行可点（旧行为不变），点完关闭面板并交给宿主打开文档/小记。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { AiSearchHit, MobileSearchHit, MobileSearchResult } from "../search/searchTypes";
import {
  DEFAULT_SEARCH_SPACE,
  SEARCH_SPACES,
  matchesSearchSpace,
  normalizeSearchSpace,
  searchSpaceHint,
  searchSpaceLabel,
  type SearchSpace,
} from "../search/searchSpace";
import { clearRecentSearches, readRecentSearches, recordRecentSearch } from "../search/recentSearches";
import { bridge } from "../bridge";
import { MobileSheet } from "../ui/MobileSheet";
import { reportMobileActionError } from "../lib/reportMobileActionError";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { EmptyState } from "../ui/EmptyState";
import { isImeConfirming } from "../../core/ime";

export interface SearchSheetProps {
  open: boolean;
  onClose: () => void;
  onOpenNote: (id: string) => void;
  onOpenQuickNote: (id: string) => void;
  /** @deprecated 261217：日记搜索改为 diaryNoteIds + 默认空间「日记」；保留可选 prop 兼容旧调用。 */
  scopeNoteIds?: ReadonlySet<string>;
  /** 261217：从哪个空间进入 → 默认空间筛选（all/library/quick/ai/diary）。 */
  initialSpace?: SearchSpace;
  /** 261217：日记条目 id 集合（空间=日记 时过滤；知识库空间排除）。 */
  diaryNoteIds?: ReadonlySet<string>;
  /** 261217：AI 写作空间历史对话检索（宿主注入 aiChatStore.listConversations；缺省 = 不搜 AI）。 */
  loadAiConversations?: (query: string) => Promise<Array<{ id: string; title: string; preview?: string; updatedAt: string }>>;
  /** 261217：点击 AI 写作搜索结果 → 宿主切 AI 页并打开该会话。 */
  onOpenAiConversation?: (id: string) => void;
  /** 面板标题（缺省「搜索」）。 */
  title?: string;
}

export function SearchSheet(props: SearchSheetProps) {
  const { open, onClose, onOpenNote, onOpenQuickNote, title, initialSpace, diaryNoteIds, loadAiConversations, onOpenAiConversation } = props;
  const [query, setQuery] = useState("");
  const [space, setSpace] = useState<SearchSpace>(DEFAULT_SEARCH_SPACE);
  const [results, setResults] = useState<MobileSearchResult[]>([]);
  const [aiHits, setAiHits] = useState<AiSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  // 请求版本守卫：快速输入/切范围时旧响应不得覆盖新结果（防竞态）
  const requestSeq = useRef(0);

  const run = useCallback(async (text: string, nextSpace: SearchSpace) => {
    const trimmed = text.trim();
    if (!trimmed) { setResults([]); setAiHits([]); setSearching(false); return; }
    const seq = ++requestSeq.current;
    setSearching(true);
    try {
      let hits: MobileSearchResult[] = [];
      let conversations: Array<{ id: string; title: string; preview?: string; updatedAt: string }> = [];
      if (nextSpace === "ai") {
        // AI 历史搜索复用 aiChatStore.listConversations(query)（title/preview LIKE）；宿主没注入 ⇒ 不搜 AI。
        conversations = loadAiConversations ? await loadAiConversations(trimmed).catch(() => []) : [];
      } else if (nextSpace === "tags") {
        // 标签空间 = 按标签名匹配文档 + 小记（bridge 的 tags 范围）。
        hits = await bridge.searchNotes(trimmed, "tags");
      } else {
        // 知识库/小记/日记：标题优先 + 正文补后（都走既有字段范围；标签命中专属「标签」空间）。
        const [titleHits, bodyHits] = await Promise.all([
          bridge.searchNotes(trimmed, "title"),
          bridge.searchNotes(trimmed, "body"),
        ]);
        const seen = new Set<string>();
        for (const hit of [...titleHits, ...bodyHits]) {
          const key = (hit.kind ?? "note") + ":" + hit.id;
          if (seen.has(key)) continue;
          seen.add(key);
          hits.push(hit);
        }
      }
      if (seq !== requestSeq.current) return; // 已有更新请求，丢弃旧响应
      setResults(hits);
      setAiHits(conversations.map((c): AiSearchHit => ({
        id: c.id, kind: "ai-writing", title: c.title, snippet: c.preview ?? "",
        matchType: "title", updatedAt: c.updatedAt, parentTitle: "AI 写作",
      })));
    } catch (error) {
      reportMobileActionError("搜索", error);
      if (seq === requestSeq.current) {
        setResults([]); setAiHits([]); setSearchError(getNativeErrorMessage(error) || "无法完成搜索");
      }
    } finally {
      if (seq === requestSeq.current) setSearching(false);
    }
  }, [loadAiConversations]);

  // 打开时读一次最近搜索：输入过程中不再碰存储（每次按键都读会白耗 IO）。
  useEffect(() => {
    if (!open) return;
    setRecent(readRecentSearches());
    // 261217：从哪个空间进入 → 默认空间筛选（知识库/小记/AI 写作/日记；其它 = 全部）。
    setSpace(normalizeSearchSpace(initialSpace));
  }, [open, initialSpace]);

  useEffect(() => {
    ++requestSeq.current;
    setSearchError(null);
    if (!open) { setQuery(""); setResults([]); setAiHits([]); setSearching(false); setSpace(DEFAULT_SEARCH_SPACE); return; }
    if (!query.trim()) { setResults([]); setAiHits([]); setSearching(false); return; }
    setSearching(true);
    const timer = window.setTimeout(() => { void run(query, space); }, 200);
    return () => { window.clearTimeout(timer); ++requestSeq.current; };
    // run 随 loadAiConversations 变化；space 变化要按新空间重搜，故进依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open, space, retry]);

  if (!open) return null;

  /** 真正「执行过」才算一次最近搜索（回车/点结果/点最近项），不记输入中间态。 */
  const commitRecent = (text: string): void => {
    if (!text.trim()) return;
    setRecent(recordRecentSearch(text));
  };

  const applyRecent = (text: string): void => {
    setQuery(text);
    commitRecent(text);
  };

  const openResult = (result: MobileSearchHit): void => {
    commitRecent(query);
    if (result.kind === "quick-note") onOpenQuickNote(result.id);
    else if (result.kind === "ai-writing") onOpenAiConversation?.(result.id);
    else onOpenNote(result.id);
    onClose();
  };

  // 261217 二改：5 个空间 = 小记 / 知识库 / 标签 / AI 写作 / 日记；不再有第二行字段范围。
  // 每个空间的召回已在 run() 里按能力取好；这里只按空间做最后收窄（日记用 diaryNoteIds）。
  const visibleResults: MobileSearchHit[] = space === "ai"
    ? aiHits
    : results.filter((result) => matchesSearchSpace(result, space, diaryNoteIds));
  const showIdleEmpty = !query.trim() && recent.length === 0;
  const showNoResults = Boolean(query.trim()) && visibleResults.length === 0 && !searching && !searchError;

  // MOB-11：scrim / 右滑 / 返回栈 / 焦点与滚动锁统一由 MobileSheet 负责；
  // 类名与 DOM 结构沿用原手写版（.mb-scrim + .mb-sheet，视觉快照不变）。
  return (
    <MobileSheet open title={title ?? "搜索"} className="mb-sheet--search" onClose={onClose}>
      {/* 261115 A29：搜索地标（显式 role，理由同桌面 SearchPanel）。 */}
      <div className="mb-input mobile-search-input-row" role="search">
        <Search size={17} aria-hidden="true" />
        <input
          className="mobile-search-input"
          aria-label="搜索"
          enterKeyHint="search"
          placeholder={"搜索" + searchSpaceLabel(space) + "…"}
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
            if (event.key === "Enter" && !isImeConfirming(event)) {
              event.preventDefault();
              commitRecent(query);
              if (query.trim()) void run(query, space);
            }
          }}
        />
      </div>
      {/* 261217 二改（用户）：只保留 5 个一级空间（顺序 = 底部 Dock），第二行字段范围已去掉。 */}
      <div className="mobile-search-scope">
        <div className="mb-segment" role="group" aria-label="搜索空间">
          {SEARCH_SPACES.map((option) => (
            <button
              key={option.id}
              type="button"
              className={"mb-segment__item" + (space === option.id ? " is-active" : "")}
              aria-pressed={space === option.id}
              onClick={() => setSpace(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mobile-search-hint">{searchSpaceHint(space)}</p>
      <div className="mobile-search-results" aria-busy={searching}>
        {searching && <EmptyState role="status">搜索中…</EmptyState>}
        {searchError && <div className="mb-empty" role="alert">
          <div>搜索失败：{searchError}</div>
          <button className="mb-btn mb-btn--secondary" onClick={() => setRetry((value) => value + 1)}>重试搜索</button>
        </div>}
        {/* 空查询：最近搜索（可直接执行）或引导文案（只显示其中一个，避免两段提示叠着）。 */}
        {!query.trim() && recent.length > 0 && (
          <div className="mobile-search-recent">
            <div className="mobile-search-recent__head">
              <span>最近搜索</span>
              <button
                type="button"
                className="mb-btn mb-btn--ghost mb-btn--sm"
                onClick={() => { clearRecentSearches(); setRecent([]); }}
              >清空</button>
            </div>
            <div className="mb-chip-row">
              {recent.map((text) => (
                <button type="button" key={text} className="mb-chip" onClick={() => applyRecent(text)}>{text}</button>
              ))}
            </div>
          </div>
        )}
        {showIdleEmpty && <EmptyState>{searchSpaceHint(space)}</EmptyState>}
        {showNoResults && (
          <div className="mb-empty">
            <div>当前空间（{searchSpaceLabel(space)}）没有匹配结果，换个关键词或切换上方空间</div>
          </div>
        )}
        {visibleResults.map((r) => (
          <button type="button" key={`${r.kind ?? "note"}:${r.id}`} className="mobile-doc-row" onClick={() => openResult(r)}>
            <span className="mobile-search-main">
              <span className="mobile-search-title mb-ellipsis">{r.title || (r.kind === "quick-note" ? "小记" : r.kind === "ai-writing" ? "无标题对话" : "")}</span>
              {/* snippet 由 buildSnippet 全量转义、只含 <mark>（W-10；同桌面 SearchPanel）。AI 命中是纯文本，不走 innerHTML。 */}
              {r.snippet && (r.kind === "ai-writing"
                ? <span className="mobile-search-snippet">{r.snippet}</span>
                : <span className="mobile-search-snippet" dangerouslySetInnerHTML={{ __html: r.snippet }} />)}
            </span>
            {r.kind === "ai-writing"
              ? <span className="mobile-search-parent">AI 写作</span>
              : "matchedTags" in r && r.matchedTags && r.matchedTags.length > 0
                ? <span className="mobile-search-parent">标签：{r.matchedTags.join("、")}</span>
                : r.kind === "quick-note"
                  ? <span className="mobile-search-parent">小记</span>
                  : r.parentTitle && <span className="mobile-search-parent">{r.parentTitle}</span>}
          </button>
        ))}
      </div>
    </MobileSheet>
  );
}
