/**
 * AI 写作 · 左栏（新对话 + 搜索 + 置顶 + 历史记录）。
 *
 * 261110 用户定稿：左侧字号 14px；**做对话搜索和置顶，不做对话分组**。
 * 261231 A1/A9：有草稿的会话行给「草稿」小标记；日期组可折叠 + 粘性日期头；
 * A9 搜索：标题本地同步过滤 + 完整首条用户提问走 IPC（native.aiWritingSearch，防抖 + 旧响应不覆盖）；
 * 首条提问命中但标题不含关键词的行给「提问命中」小标记（tooltip = 命中片段）。
 * 菜单/重命名/删除确认使用 AiWritingConversationMenu（行 ⋯ / 右键；删除确认写清后果）。
 * 261231 第三轮反馈：主区顶行不再有当前会话标题 / ⋯，会话标题与操作只在左栏。
 *
 * 交互仍收敛在既有原语上：搜索 = ln-input--search；行 = ln-row；行尾 ⋯ = ln-iconbtn--compact；
 * 重命名 = NamePromptDialog；菜单/确认 = Overlay 的 Menu/Popover + usePopoverPosition。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, MoreHorizontal, Pin, Plus, Search } from "lucide-react";
import { SpaceHeader } from "../../components/app/SpaceHeader";
import { groupAiWritingHistory, splitPinnedConversations, type AiWritingConversation, type AiWritingQuestionMatch } from "../../core/aiWriting";
import { AiWritingConversationMenu, type AiWritingConversationMenuTarget } from "./AiWritingConversationMenu";

/** A9：搜索输入的防抖（本地 IPC 很快，250ms 足够避免逐键查询；空查询不触发）。 */
export const AI_WRITING_SIDEBAR_SEARCH_DEBOUNCE_MS = 250;

export interface AiWritingSidebarProps {
  id?: string;
  hidden?: boolean;
  headerAction?: ReactNode;
  conversations: readonly AiWritingConversation[];
  activeId: string | null;
  /** 置顶会话 id（有序，最新置顶在前；设备本地）。 */
  pinnedIds: readonly string[];
  /** A1：有草稿的会话 id（历史行显示小「草稿」标记；设备本地）。 */
  draftIds?: readonly string[];
  /** A9：按完整首条用户提问检索（IPC 提问检索 / native.aiWritingSearch）；返回命中会话 id + 片段。 */
  searchQuestions: (query: string) => Promise<AiWritingQuestionMatch[]>;
  onNew: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onTogglePin: (id: string) => void;
}

export function AiWritingSidebar({ id, hidden, headerAction, conversations, activeId, pinnedIds, draftIds = [], searchQuestions, onNew, onSelect, onRename, onDelete, onTogglePin }: AiWritingSidebarProps) {
  const [query, setQuery] = useState("");
  /**
   * A9：完整首条提问命中（会话 id → 片段）。异步结果只认最新一次查询：
   * 序列号 + 取消标记双保险；查询变化先清旧命中，避免旧结果套在新关键词上。
   */
  const [questionHits, setQuestionHits] = useState<ReadonlyMap<string, AiWritingQuestionMatch>>(() => new Map());
  const [questionSearchError, setQuestionSearchError] = useState(false);
  /**
   * A9：提问检索是否仍在途（防抖等待 + IPC 未返回）。仅用于空态文案：
   * 待返回时显示「正在检索提问…」，不把「没有匹配的对话」当最终结果。
   */
  const [questionSearching, setQuestionSearching] = useState(false);
  const searchSeqRef = useRef(0);
  /**
   * 行操作菜单（用户 261111：**用与知识库目录右键一模一样的形式**——context-menu 表面、
   * 每项 15px lucide + span、分组分隔线、危险项走 className="danger"）。
   * 位置也照右键口径：按**触发点坐标**（点 ⋯ = 按钮左下角；右键行 = 指针位置）展开。
   */
  const [menu, setMenu] = useState<AiWritingConversationMenuTarget | null>(null);
  /** A9：日期组折叠（本地视图状态；默认展开，所有日期组都可收起）。 */
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (!hidden) return;
    setMenu(null);
  }, [hidden]);

  const trimmedQuery = query.trim();
  const keyword = trimmedQuery.toLowerCase();

  /**
   * A9：完整首条提问检索（不建 FTS/索引、不拆多词；空查询不请求）。
   * 防抖 + 最新序列号守卫：旧响应晚到不会覆盖新查询的结果。
   */
  useEffect(() => {
    const seq = searchSeqRef.current + 1;
    searchSeqRef.current = seq;
    setQuestionHits((prev) => (prev.size === 0 ? prev : new Map()));
    setQuestionSearchError(false);
    setQuestionSearching(trimmedQuery.length > 0);
    if (!trimmedQuery) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void Promise.resolve()
        .then(() => searchQuestions(trimmedQuery))
        .then((matches) => {
          if (cancelled || seq !== searchSeqRef.current) return;
          const next = new Map<string, AiWritingQuestionMatch>();
          for (const match of Array.isArray(matches) ? matches : []) {
            if (!match || typeof match.conversationId !== "string" || typeof match.snippet !== "string") continue;
            next.set(match.conversationId, match);
          }
          setQuestionHits(next);
          setQuestionSearchError(false);
          setQuestionSearching(false);
        })
        .catch(() => {
          if (cancelled || seq !== searchSeqRef.current) return;
          setQuestionHits(new Map());
          setQuestionSearchError(true);
          setQuestionSearching(false);
        });
    }, AI_WRITING_SIDEBAR_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery, searchQuestions]);

  /** 标题同步过滤（沿用既有口径）；首条提问命中由 IPC 异步补进来，两者取并集（保持会话原顺序）。 */
  const titleMatches = useMemo(() => {
    if (!keyword) return conversations;
    return conversations.filter((conversation) => conversation.title.toLowerCase().includes(keyword));
  }, [conversations, keyword]);
  const filtered = useMemo(() => {
    if (!keyword || questionHits.size === 0) return titleMatches;
    return conversations.filter((conversation) => conversation.title.toLowerCase().includes(keyword) || questionHits.has(conversation.id));
  }, [conversations, keyword, questionHits, titleMatches]);
  const { pinned, rest } = useMemo(() => splitPinnedConversations(filtered, pinnedIds), [filtered, pinnedIds]);
  const groups = useMemo(() => groupAiWritingHistory(rest, new Date()), [rest]);
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const draftSet = useMemo(() => new Set(draftIds), [draftIds]);

  /**
   * A9：输入变化时**同步**进入检索中（不等 effect 在绘制后跑），避免先闪一帧空结果文案；
   * 只有 trim 后真正变了才清旧命中 / 置检索中（避免 "abc" → "abc " 这种同词尾随空格把已得结果清掉）。
   */
  const handleQueryChange = (value: string) => {
    setQuery(value);
    const next = value.trim();
    if (next === trimmedQuery) return;
    setQuestionSearching(next.length > 0);
    setQuestionSearchError(false);
    setQuestionHits((prev) => (prev.size === 0 ? prev : new Map()));
  };

  const toggleGroup = (label: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  };

  /** 一行 = ln-row（选中 is-selected）；置顶行在标题前加一枚图钉；有草稿的行尾给小「草稿」标记。 */
  const renderRow = (conversation: AiWritingConversation, isPinned: boolean) => {
    const questionHit = questionHits.get(conversation.id);
    /** 首条提问命中但标题不含关键词 ⇒ 才需要「提问命中」标记（标题本身命中一眼可见）。 */
    const showQuestionHit = Boolean(questionHit) && keyword.length > 0 && !conversation.title.toLowerCase().includes(keyword);
    return (
      <div
        key={conversation.id}
        className={"ln-row" + (conversation.id === activeId ? " is-selected" : "")}
        role="listitem"
        /* 右键 = 与知识库目录右键同一入口（指针处展开同一个菜单） */
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ id: conversation.id, title: conversation.title, at: { x: event.clientX, y: event.clientY } });
        }}
      >
        <button type="button" className="ln-row__main aiw-hist__title" title={conversation.title} onClick={() => onSelect(conversation.id)}>
          {isPinned && <Pin size={12} className="aiw-hist__pin" aria-hidden="true" />}
          <span className="ln-ellipsis">{conversation.title}</span>
          {showQuestionHit && (
            <span
              className="aiw-hist__hit"
              title={questionHit?.snippet ? "首条提问命中：" + questionHit.snippet : "首条提问命中"}
            >
              提问命中
            </span>
          )}
          {draftSet.has(conversation.id) && <span className="aiw-hist__draft" title="有未发送的草稿">草稿</span>}
        </button>
        <button
          type="button"
          className="ln-iconbtn ln-iconbtn--compact ln-row__actions"
          aria-label="对话操作"
          onClick={(event) => {
            event.stopPropagation();
            const rect = event.currentTarget.getBoundingClientRect();
            setMenu({ id: conversation.id, title: conversation.title, at: { x: rect.left, y: rect.bottom } });
          }}
        >
          <MoreHorizontal size={14} aria-hidden="true" />
        </button>
      </div>
    );
  };

  return (
    <aside id={id} className="aiw-side" aria-label="AI 写作" hidden={hidden}>
      <SpaceHeader glyph="ai" name="AI 写作" className="aiw-side__head">
        {headerAction}
      </SpaceHeader>
      <div className="aiw-side__body">
        <button type="button" className="ln-btn ln-btn--primary aiw-new" onClick={onNew}>
          <Plus size={15} aria-hidden="true" />
          <span>新对话</span>
        </button>
        <label className="ln-input ln-input--search aiw-search">
          <Search size={14} aria-hidden="true" />
          <input
            className="ln-input__field aiw-search__field"
            type="search"
            placeholder="搜索标题或提问"
            aria-label="搜索对话"
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
          />
        </label>
        <div className="aiw-side__history-head">
          <span className="aiw-side__history-title">历史记录</span>
        </div>
        <div className="aiw-hist" role="list">
          {questionSearchError && keyword.length > 0 && (
            <p className="aiw-hist__search-error" role="status">提问检索失败，当前仅按标题匹配</p>
          )}
          {pinned.length === 0 && groups.length === 0 && (
            questionSearching ? (
              <p className="aiw-hist__empty" role="status">正在检索提问…</p>
            ) : (
              <p className="aiw-hist__empty">{query.trim() ? "没有匹配的对话" : "还没有对话"}</p>
            )
          )}
          {pinned.length > 0 && (
            <section className="aiw-hist__group" aria-label="置顶">
              <p className="aiw-hist__label">置顶</p>
              {pinned.map((conversation) => renderRow(conversation, true))}
            </section>
          )}
          {groups.map((group) => {
            const collapsed = collapsedGroups.has(group.label);
            const listId = "aiw-hist-group-" + group.label;
            return (
              <section key={group.label} className="aiw-hist__group" aria-label={group.label}>
                <button
                  type="button"
                  className="aiw-hist__label aiw-hist__label--toggle"
                  aria-expanded={!collapsed}
                  aria-controls={listId}
                  onClick={() => toggleGroup(group.label)}
                >
                  <span>{group.label}</span>
                  {collapsed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
                </button>
                {!collapsed && (
                  <div id={listId}>
                    {group.conversations.map((conversation) => renderRow(conversation, pinnedSet.has(conversation.id)))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>

      {/* 与知识库目录右键**同一套表面与项规格**（用户 261111 点单）；删除确认写清后果（A9/X3）。 */}
      <AiWritingConversationMenu
        target={hidden ? null : menu}
        pinned={menu ? pinnedSet.has(menu.id) : false}
        hidden={hidden}
        onDismissMenu={() => setMenu(null)}
        onTogglePin={onTogglePin}
        onRename={onRename}
        onDelete={onDelete}
      />
    </aside>
  );
}
