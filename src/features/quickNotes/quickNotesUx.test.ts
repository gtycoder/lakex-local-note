/**
 * 小记空间 261231 版式/样式护栏（Q3/Q5/Q6/Q7/Q8/Q9）：只做源码与令牌级断言，视觉几何需实机复核。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");
const CSS = read("../../styles/app/quick-notes.css");
const WORKSPACE = read("./QuickNotesWorkspace.tsx");
const FILTER_BAR = read("../../components/app/QuickNoteFilterBar.tsx");

describe("小记空间版式/令牌护栏（261231）", () => {
  it("Q1 全选 / 批量转换 / 批量删除 / 批量标签 / 计数统一取当前展示结果（listItems ∩ selected），不再按 items 取数", () => {
    expect(WORKSPACE).toContain("const selectedVisible = useMemo(() => listItems.filter((item) => selected.has(item.id))");
    expect(WORKSPACE).toContain("setConvertItems(selectedVisible)");
    expect(WORKSPACE).not.toContain("items.filter((item) => selected.has(item.id))");
    expect(WORKSPACE).not.toContain("items.map((item) => item.id)");
    expect(WORKSPACE).not.toContain("selected.size === items.length");
    expect(WORKSPACE).toContain("const targets = selectedVisible");
    expect(WORKSPACE).toContain("已选 {selectedVisible.length} 条");
    expect(WORKSPACE).toContain("删除选中的 ${ids.length} 条小记？");
    expect(WORKSPACE).not.toContain("共选择了");
    expect(WORKSPACE).not.toContain("篇小记将");
    expect(WORKSPACE).not.toContain("} 篇");
    // 收敛：listItems 变化时把选区收窄到可见集；空则退出多选态
    expect(WORKSPACE).toContain("setSelected((current) => {");
    expect(WORKSPACE).toContain("if (selecting && selected.size > 0 && selectedVisible.length === 0) { setSelecting(false); setSelected(new Set()); }");
    // 默认打开第一条走 listItems
    expect(WORKSPACE).toContain("const first = listItems[0];");
    expect(WORKSPACE).not.toContain("const first = visibleItems[0];");
  });

  it("Q3+Q7 筛选摘要栏：横向滚动 + 两端渐隐（复用 --lake-scroll-fade-* 遮罩令牌）；旧 tagbar/计数胶囊/下拉菜单已删", () => {
    expect(CSS).toMatch(/\.quick-notes-filterbar__scroll \{[^}]*overflow-x: auto[^}]*mask-image: linear-gradient\(to right, transparent, var\(--lake-scroll-fade-100\)/);
    expect(CSS).toMatch(/\.quick-notes-filterbar__count \{[^}]*font-variant-numeric: tabular-nums/);
    expect(CSS).not.toContain(".quick-notes-tagbar");
    expect(CSS).not.toContain(".quick-notes-count {");
    expect(CSS).not.toContain(".quick-notes-index-tools");
    expect(FILTER_BAR).toContain("quick-notes-filterbar__scroll");
    expect(FILTER_BAR).toContain("清除全部");
    expect(FILTER_BAR).toContain("更多标签…");
  });

  it("Q9 列表行元信息：最多 2 个标签 chip（复用 .ln-chip）+ 计数；窄栏用容器查询隐藏标签只留图标", () => {
    expect(WORKSPACE).toContain("item.tags.slice(0, 2)");
    expect(WORKSPACE).toContain("ln-chip ln-chip--compact ln-chip--strong quick-note-index-tag");
    expect(WORKSPACE).toContain("quick-note-index-stat");
    expect(CSS).toMatch(/\.quick-notes-index-wrap \{[^}]*container-type: inline-size/);
    expect(CSS).toMatch(/@container \(max-width: 240px\) \{\s*\.quick-note-index-tag, \.quick-note-index-tag-more \{ display: none; \}/);
    expect(CSS).toMatch(/\.quick-note-index-meta \{[^}]*--ln-chip-max: 88px/);
  });

  it("Q8 日期分段：时间线为 flex 列（组头 sticky 可跨兄弟吸顶）+ 窗口化零高 sticky 覆盖层", () => {
    expect(CSS).toMatch(/\.quick-notes-timeline \{[^}]*display: flex;[^}]*flex-direction: column;/);
    expect(CSS).toMatch(/\.quick-notes-group-head \{[^}]*position: sticky; top: 0;/);
    expect(CSS).toMatch(/\.quick-notes-group-sticky \{[^}]*position: sticky; top: 0;[^}]*height: 0;/);
    expect(CSS).not.toMatch(/\.quick-notes-timeline \{[^}]*display: grid;/);
  });

  it("Q5/Q6/Q4 只用 --lake-* 令牌：placeholder 颜色、命中高亮底、置顶标记色、保存提示", () => {
    expect(CSS).toMatch(/\.quick-note-editor \[data-placeholder\]::before \{ color: var\(--lake-text-4\); \}/);
    expect(CSS).toMatch(/\.quick-note-hit \{[^}]*background: var\(--lake-accent-tint\); color: inherit;/);
    expect(CSS).toMatch(/\.quick-note-pin \{[^}]*color: var\(--lake-text-3\)/);
    expect(CSS).toMatch(/\.quick-note-saved-hint \{[^}]*color: var\(--lake-text-3\)[^}]*font-variant-numeric: tabular-nums/);
    expect(CSS).toMatch(/\.quick-note-batch-tag-picker__state \{[^}]*color: var\(--lake-text-3\)/);
  });

  it("Q2/Q4/Q5 接线：批量标签不新建、卡片/列表行都带置顶入口与标记、写作卡保存走行内提示", () => {
    expect(WORKSPACE).toContain("<QuickNoteBatchTagPicker");
    expect(WORKSPACE).toContain("pinned={pinned.has(item.id)}");
    expect(WORKSPACE).toContain("onTogglePin={() => togglePin(item.id)}");
    expect(WORKSPACE).toContain("savedHint={savedHint}");
    expect(read("../../components/app/QuickNoteCard.tsx")).toContain("quick-note-pin");
    expect(read("../../components/app/QuickNoteCard.tsx")).toContain("onTogglePin");
    expect(read("./QuickNoteBatchTagPicker.tsx")).not.toContain("onCreate");
  });
});

describe("小记空间 Q4b/Q6b 护栏（261231 后续）", () => {
  const VIRTUAL_LIST = read("../../components/app/QuickNotesVirtualList.tsx");
  const FILTERS = read("./useQuickNoteFilters.ts");
  const BODY_SEARCH = read("./useQuickNoteBodySearch.ts");
  const SEARCH_INDEX = read("../../../electron/quickNotes/searchIndex.ts");
  const REGISTER = read("../../../electron/ipc/registerQuickNotes.ts");
  const PRELOAD = read("../../../electron/preload.cjs");

  it("Q4b 置顶组可折叠：组头按钮 aria-expanded + 仅置顶组可交互；折叠是会话内本地状态（不落盘/不进库/S3）", () => {
    expect(VIRTUAL_LIST).toContain("aria-expanded={!collapsed}");
    // 仅 leadingGroup 行 collapsible:true；日期组信息固定 collapsible:false（静态头）
    expect(VIRTUAL_LIST).toContain("collapsible: true, collapsed: leading.collapsed");
    expect(VIRTUAL_LIST).toContain("collapsible: false, collapsed: false");
    // 行号映射/键盘/keep/reveal 只按传入 items（= 可见集）建立，不含被折叠项
    expect(VIRTUAL_LIST).toContain("rows.forEach((row, index) => { if (row.kind === \"item\") map.set(row.item.id, index); });");
    expect(WORKSPACE).toContain("const [pinnedCollapsed, setPinnedCollapsed] = useState(false);");
    expect(WORKSPACE).toContain("if (pinned.has(id)) setPinnedCollapsed(false);");
    expect(WORKSPACE).not.toContain("quick-notes-pinned-collapsed");
    expect(FILTERS).not.toContain("quick-notes-pinned-collapsed");
    expect(FILTERS).toContain("const pinnedCollapseActive = pinnedCollapsed && viewMode === \"note\" && pinnedTotal > 0;");
    expect(FILTERS).toContain("() => (pinnedCollapseActive ? items.filter((item) => !pinned.has(item.id)) : items),");
    // 折叠不改变筛选条件：自动复位/目录计数看整库索引；选中标签即使只落在置顶组也保留在标签条/选择器里
    expect(FILTERS).toContain("const libraryTagIndex = useMemo(");
    expect(FILTERS).toContain("if (tagFilter.kind === \"tag\" && !libraryTagIndex.tags.some((tag) => tag.id === tagFilter.id)) {");
    expect(FILTERS).toContain("buildQuickNoteTagOptions(tagDirectory, libraryTagIndex.tags)");
    expect(FILTERS).toContain("visibleTagIndex.tags.some((tag) => tag.id === tagFilter.id)");
    expect(WORKSPACE).toContain("const selectedVisible = useMemo(() => listItems.filter((item) => selected.has(item.id))");
    expect(CSS).toContain(".quick-notes-group-head--toggle { width: 100%; border: 0; font-family: inherit; text-align: left; cursor: pointer; }");
    expect(CSS).toContain(".quick-notes-group-head--toggle:focus-visible { outline: var(--lake-focus-ring-width) solid var(--lake-accent); outline-offset: -2px; }");
  });

  it("Q6b 正文搜索：复用 quick_notes_fts 不建第二索引；整条查询按短语（不拆词 AND）；通道 search_quick_notes 五处接线", () => {
    // 复用既有 FTS：索引模块没有任何 CREATE VIRTUAL TABLE（建表在 shared DDL），两个入口共用同一张表/账本
    expect(SEARCH_INDEX).not.toContain("CREATE VIRTUAL TABLE");
    expect(SEARCH_INDEX).toContain("FROM quick_notes_fts f");
    expect(SEARCH_INDEX).toContain("QUICK_NOTES_SEARCH_LEDGER_TABLE");
    expect(SEARCH_INDEX).toContain("export function searchQuickNotesPhrase");
    expect(SEARCH_INDEX).toContain("buildPhraseMatchExpression(normalized)");
    // 全局搜索入口仍是多词 AND 口径（未改）
    expect(SEARCH_INDEX).toContain("buildMatchExpression(normalized)");
    expect(read("../../../src/core/search/query.ts")).toContain("export function buildPhraseMatchExpression");
    // 新通道接线：register + preload.cjs + webApiServer.ts + argValidation.ts + native.ts（通道计数由 parity 测试统一钉）
    expect(REGISTER).toContain("ipc.handle(\"search_quick_notes\"");
    expect(PRELOAD).toContain("searchQuickNotes: (query, limit) => invoke(\"search_quick_notes\", query, limit)");
    expect(read("../../../electron/webApiServer.ts")).toContain("searchQuickNotes: \"search_quick_notes\"");
    expect(read("../../../electron/ipc/argValidation.ts")).toContain("search_quick_notes: (args) => {");
    expect(read("../../lib/native.ts")).toContain("searchQuickNotes(query: string, limit?: number): Promise<QuickNoteBodySearchHit[]>");
    // 渲染层：并集 + 状态机（pending 不误报无结果 / 过期响应作废 / 失败降级重试 / 超长跳过）
    expect(WORKSPACE).toContain("useQuickNoteBodySearch(searchQuery)");
    expect(FILTERS).toContain("filterQuickNotesBySearch(visibleItems, searchQuery, bodyHitIds)");
    expect(BODY_SEARCH).toContain("native.searchQuickNotes(normalized, QUICK_NOTE_BODY_SEARCH_LIMIT)");
    expect(BODY_SEARCH).toContain("status: \"skipped\"");
    expect(BODY_SEARCH).toContain("const pending = normalized.length > 0 && (!current || state.status === \"loading\");");
    expect(WORKSPACE).toContain("正文搜索失败，已降级为标题/标签搜索");
    expect(WORKSPACE).toContain("正在搜索正文…");
    // snippet 只来自 buildSnippet 产物（后端已全量转义、只含 <mark>）
    expect(WORKSPACE).toContain("const snippet = bodySearch.hits.get(item.id) ?? null;");
    expect(CSS).toContain(".quick-note-index-snippet, .quick-note-card-snippet {");
    expect(CSS).toContain(".quick-notes-search-status--error { color: var(--lake-status-error); }");
  });
});
