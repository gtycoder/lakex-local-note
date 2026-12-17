/** 全局搜索面板：文档 + 小记分组/图标/点击分流（261021）。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SRC = readFileSync(new URL("./SearchPanel.tsx", import.meta.url), "utf8");

describe("全局搜索：小记结果", () => {
  it("按 kind 分组并区分图标/徽标", () => {
    // 结果形状收敛到 features/search（SearchHit）：kind 区分 note / quick-note / ai-writing（261217）
    expect(SRC).toContain("type SearchHit");
    expect(readFileSync(new URL("../../features/search/searchScope.ts", import.meta.url), "utf8")).toContain('kind?: "note" | "quick-note" | "ai-writing"');
    expect(SRC).toContain("firstQuickIndex");
    expect(SRC).toContain("search-panel-section");
    expect(SRC).toContain("<StickyNote size={14} />");
  });

  it("小记结果走 onOpenQuickNote，不当作文档 openNote", () => {
    expect(SRC).toMatch(/if \(result\.kind === "quick-note"\) onOpenQuickNote\(result\.id\)/);
    expect(SRC).toContain("onOpenQuickNote: (id: string) => void");
    expect(SRC).toContain("搜索标题、正文、标签、小记和 AI 写作");
  });
});
/**
 * 261106 搜索增强：范围筛选（全部/标题/正文/标签）、最近搜索、空态/无结果引导。
 * 逻辑本身由 features/search/*.test.ts 与 searchPanelEnhancements.render.test.tsx 覆盖，
 * 这里只钉「面板确实接了这些能力」（避免以后改回只有关键词的搜索框）。
 */
describe("全局搜索：范围筛选 / 最近搜索 / 空态引导", () => {
  it("261217 二改：只剩一行「搜索空间」页签（SEARCH_SPACES 单一来源），无第二行搜索范围", () => {
    expect(SRC).toContain("SEARCH_SPACES");
    expect(SRC).toContain('aria-label="搜索空间"');
    expect(SRC).toContain("aria-selected={space === item.id}");
    expect(SRC).not.toContain('aria-label="搜索范围"');
    expect(SRC).not.toContain("SEARCH_SCOPES");
    expect(SRC).not.toContain("filterByScope(");
    expect(SRC).not.toContain("SEARCH_SCOPE_STORAGE_KEY");
    expect(SRC).toContain("filterBySearchSpace(results, space, diaryNoteIds)");
    expect(SRC).toContain("normalizeSearchSpace(initialSpace)");
  });

  it("标签空间命中用既有 IPC 拼接（不新增索引）；标签命中匹配由 matchTagSearch 产出", () => {
    expect(SRC).toContain("loadTagSearchIndex");
    expect(SRC).toContain("matchTagSearch(tagIndex, trimmedQuery)");
    expect(SRC).toContain("space === \"tags\"");
    expect(SRC).toContain("result.matchType === \"tag\"");
  });

  it("最近搜索：空查询展示、点击执行、可清空（localStorage）", () => {
    expect(SRC).toContain("readRecentSearches()");
    expect(SRC).toContain("pushRecentSearch(recent, value)");
    expect(SRC).toContain("writeRecentSearches(next)");
    expect(SRC).toContain("clearRecentSearches()");
    expect(SRC).toContain("最近搜索");
  });

  it("空态/无结果引导：无关键词给当前空间说明 + ⌘K；无结果只用 searchSpaceNoResultHint（无放宽按钮）", () => {
    expect(SRC).toContain("searchIdleHint(space)");
    expect(SRC).toContain("searchSpaceNoResultHint(space)");
    expect(SRC).not.toContain("搜索全部范围");
    expect(SRC).not.toContain("broadenToAll");
  });

  it("261217 二改空间筛选：SEARCH_SPACES 单一来源 + 默认空间来自 initialSpace + aria", () => {
    expect(SRC).toContain("SEARCH_SPACES");
    expect(SRC).toContain('aria-label="搜索空间"');
    expect(SRC).toContain("aria-selected={space === item.id}");
    expect(SRC).toContain("initialSpace");
    expect(SRC).toContain("normalizeSearchSpace(initialSpace)");
    expect(SRC).toContain("diaryNoteIds");
    expect(SRC).toContain("changeSpace");
    expect(SRC).not.toContain("SearchScope");
  });

  it("261217 AI 写作命中：复用 aiWritingList / matchAiWritingSearch，点击走 onOpenAiConversation，图标/徽标/元信息", () => {
    expect(SRC).toContain("loadAiWritingSearchConversations");
    expect(SRC).toContain("matchAiWritingSearch");
    expect(SRC).toContain("onOpenAiConversation");
    expect(SRC).toContain("onOpenAiConversation?.(result.id)");
    expect(SRC).toContain("<Sparkles size={14} />");
    expect(SRC).toContain('result.kind === "ai-writing"');
    expect(SRC).toContain("aiWritingMode");
    expect(SRC).toContain("searchResultBadge");
    expect(SRC).toContain("searchResultMeta");
    expect(SRC).toContain("firstAiIndex");
  });

  it("键盘与 Esc 不回归：↑↓ 步进（还没选时 ↓ 落第一条）+ Enter 打开 + Esc 关闭", () => {
    expect(SRC).toContain("stepSelection(1)");
    expect(SRC).toContain("stepSelection(-1)");
    expect(SRC).toMatch(/const stepSelection = \(delta: 1 \| -1\)/);
    expect(SRC).toContain("if (index < 0) return delta > 0 ? 0 : navigable.length - 1;");
    expect(SRC).toContain("nextSearchIndex(index, delta, navigable.length)");
    expect(SRC).toMatch(/event\.key === "Escape"\s*\)? *\{ onClose\(\); return; \}/);
  });
});

describe("测试/断言与最新 UI 对齐", () => {
  it("打包冒烟的搜索无障碍名与 SearchPanel 的 Dialog label 一致", () => {
    // 261115：SearchPanel 已迁到原生 <dialog>（NativeDialog）；匹配两者以保留原意图（label 与冒烟脚本一致）。
    const label = /<(?:Native)?Dialog[^>]*label="([^"]+)"/.exec(SRC)?.[1];
    expect(label).toBeTruthy();
    const smoke = readFileSync(new URL("../../../scripts/e2e-electron-smoke.mjs", import.meta.url), "utf8");
    expect(smoke).toContain(`result.search.dialogLabel !== "${label}"`);
  });
});
