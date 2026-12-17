/**
 * 261217 顶栏右上角搜索入口：所有桌面空间都有（知识库 / 小记 / 标签 / AI 写作 / 日记 / 回收站 / 资源）。
 * 防止以后新增空间或重构顶栏时把 quick-notes / ai-writing 的入口丢掉。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");
const APP = read("../App.tsx");
const QUICK = read("./DesktopQuickNotes.tsx");
const AIW = read("../features/aiWriting/AiWritingWorkspace.tsx");
const TOPBAR = read("./DesktopTopBar.tsx");

describe("桌面顶栏右上角搜索：所有空间都有入口（261217）", () => {
  it("App 只构造一份 topBarSearch，并接到所有空间的 trailing 槽位", () => {
    expect(TOPBAR).toContain("export function DesktopTopBarSearch");
    expect(APP).toContain("<DesktopTopBarSearch onOpenSearch={() => sidebarOpenSearch()} />");
    // 知识库：topbarTrailing（分屏 + 搜索）透传到 TabStrip。
    expect(APP).toContain("topbarTrailing={topBarTrailing}");
    // 小记 / AI 写作：本次补的两个 trailing 入口。
    expect(APP).toMatch(/<DesktopQuickNotes[\s\S]{0,600}topbarTrailing=\{topBarSearch\}/);
    expect(APP).toMatch(/<AiWritingWorkspace[\s\S]{0,900}topbarTrailing=\{topBarSearch\}/);
    // 回收站 / 资源 / 标签 / 日记：各自 header 的 tabbar-trailing。
    expect(APP.match(/<div className="tabbar-trailing">\{topBarSearch\}<\/div>/g)?.length).toBe(4);
  });

  it("小记 / AI 写作顶栏：leading + tab-items 占位 + tabbar-trailing 布局；两者 props 都接 trailing", () => {
    for (const src of [QUICK, AIW]) {
      expect(src).toContain('className="tab-bar desktop-only"');
      expect(src).toContain('className="tab-items"');
      expect(src).toContain('{topbarTrailing && <div className="tabbar-trailing">{topbarTrailing}</div>}');
      expect(src).toContain("topbarTrailing?: ReactNode");
    }
  });

  it("搜索面板接线：默认空间来自 desktopWorkspace；diaryNoteIds 常传；AI 会话命中可切空间打开", () => {
    expect(APP).toContain("searchInitialSpace={searchSpaceForWorkspace(desktopWorkspace)}");
    expect(APP).toContain("searchDiaryNoteIds={diaryNoteIds}");
    expect(APP).toContain("onOpenAiConversationFromSearch=");
    expect(APP).toContain("pendingOpenConversationId={pendingAiWritingConversationId}");
    expect(APP).toContain("onPendingOpenConversationConsumed={clearPendingAiWritingConversation}");
    expect(APP).toContain('await switchDesktopWorkspace("ai-writing")');
    expect(APP).toContain("searchSpaceForWorkspace");
  });
});
