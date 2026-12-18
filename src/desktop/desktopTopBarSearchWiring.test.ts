/**
 * 261217 顶栏右上角搜索入口：所有桌面空间都有（知识库 / 小记 / 标签 / AI 写作 / 日记 / 回收站 / 资源）。
 * 261218 用户点单：云同步图标也移到搜索右侧（trailing 末尾），所有 7 个空间都展示。
 * 防止以后新增空间或重构顶栏时把入口/云图标丢掉或再放回 leading。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");
const APP = read("../App.tsx");
const QUICK = read("./DesktopQuickNotes.tsx");
const AIW = read("../features/aiWriting/AiWritingWorkspace.tsx");
const TOPBAR = read("./DesktopTopBar.tsx");
const SLOTS = ["library", "quick-notes", "ai-writing", "diary", "tags", "trash", "resources"];

describe("桌面顶栏右上角：搜索 + 云同步图标（全空间）", () => {
  it("App 只构造一份 topBarSearch / topBarLeading；七个空间都走 topBarTrailingFor（搜索 → 云）", () => {
    expect(TOPBAR).toContain("export function DesktopTopBarSearch");
    expect(APP).toContain("<DesktopTopBarSearch onOpenSearch={() => sidebarOpenSearch()} />");
    expect(APP.match(/<DesktopTopBarLeading\b/g)?.length ?? 0).toBe(1);
    expect(APP.match(/\{topBarSearch\}/g)?.length ?? 0).toBe(1);

    const wired = [...APP.matchAll(/topBarTrailingFor\("([a-z-]+)"\)/g)].map((match) => match[1]).sort();
    expect(wired).toEqual([...SLOTS].sort());

    // 公共尾段内部：搜索在前、槽位 provider 包的云元素在后（同一个 topBarLeading 元素）
    expect(APP).toMatch(/const topBarTrailingFor = \(workspace: DesktopWorkspace\) => \([\s\S]{0,250}\{topBarSearch\}[\s\S]{0,200}<DesktopWorkspaceSlotProvider workspace=\{workspace\}>\{topBarLeading\}<\/DesktopWorkspaceSlotProvider>/);
    // leading 槽不再放云：App 不传 topbarLeading，也不再有 tabbar-leading 结构
    expect(APP).not.toMatch(/topbarLeading=/);
    expect(APP).not.toContain('className="tabbar-leading"');
    // 槽位 provider 只在公共尾段出现一次（七份副本由 workspace 参数化）
    expect(APP.match(/<DesktopWorkspaceSlotProvider\b/g)?.length ?? 0).toBe(1);
  });

  it("library 顺序 = 分屏 → 搜索 → 云；其它 6 个空间的 trailing 都调用同一 helper", () => {
    expect(APP).toContain("topbarTrailing={topBarTrailing}");
    const splitAt = APP.indexOf("<DesktopSplitButton");
    const libraryAt = APP.indexOf('topBarTrailingFor("library")');
    expect(splitAt).toBeGreaterThan(-1);
    expect(libraryAt).toBeGreaterThan(splitAt);
    expect(APP).toMatch(/<DesktopQuickNotes[\s\S]{0,900}topbarTrailing=\{topBarTrailingFor\("quick-notes"\)\}/);
    expect(APP).toMatch(/<AiWritingWorkspace[\s\S]{0,900}topbarTrailing=\{topBarTrailingFor\("ai-writing"\)\}/);
    for (const workspace of ["trash", "resources", "tags", "diary"]) {
      expect(APP).toContain('<div className="tabbar-trailing">{topBarTrailingFor("' + workspace + '")}</div>');
    }
    expect(APP.match(/<div className="tabbar-trailing">\{topBarSearch\}<\/div>/g)?.length ?? 0).toBe(0);
  });

  it("小记 / AI 写作顶栏：tab-items 占位 + tabbar-trailing 布局；两者 props 都接 trailing，leading 不再被注入云", () => {
    for (const src of [QUICK, AIW]) {
      expect(src).toContain('className="tab-bar desktop-only"');
      expect(src).toContain('className="tab-items"');
      expect(src).toContain('{topbarTrailing && <div className="tabbar-trailing">{topbarTrailing}</div>}');
      expect(src).toContain("topbarTrailing?: ReactNode");
      expect(src).not.toContain("DesktopWorkspaceSlotProvider");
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
