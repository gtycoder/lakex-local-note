/**
 * 261221 顶栏布局契约：左上 = 工作区菜单 + 云同步/磁盘键；右上 = 全文搜索（知识库前加分屏）。
 * 防止以后新增空间或重构顶栏时把菜单 / 云按钮 / 搜索入口丢掉，或把它们放回旧槽。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");
const APP = read("../App.tsx");
const QUICK = read("./DesktopQuickNotes.tsx");
const AIW = read("../features/aiWriting/AiWritingWorkspace.tsx");
const TOPBAR = read("./DesktopTopBar.tsx");
// 261227：日记顶栏槽位在独立组件里渲染（leading/trailing 由 App 传入）。
const DIARY_TABS = read("./DesktopDiaryTabStrip.tsx");
const SLOTS = ["library", "quick-notes", "ai-writing", "diary", "tags", "trash", "resources", "local-files"];

describe("桌面顶栏：左上工作区组 / 右上搜索", () => {
  it("App 只构造一份 left 元素；八空间通过 topBarLeadingFor 唯一模板接 provider", () => {
    expect(TOPBAR).toContain("export function DesktopTopBarSearch");
    expect(APP).toContain("<DesktopTopBarSearch onOpenSearch={() => sidebarOpenSearch()} />");
    expect(APP.match(/<DesktopTopBarLeading\b/g)?.length ?? 0).toBe(1);
    expect(APP.match(/<DesktopWorkspaceSlotProvider\b/g)?.length ?? 0).toBe(1);
    expect(APP).toContain("<DesktopWorkspaceSlotProvider workspace={workspace}>{topBarLeading}</DesktopWorkspaceSlotProvider>");
    expect(APP).toContain("const topBarLeadingFor = (workspace: DesktopWorkspace) =>");

    const wires = [...APP.matchAll(/topBarLeadingFor\("([a-z-]+)"\)/g)].map((match) => match[1]).sort();
    expect(wires).toEqual([...SLOTS].sort());
    expect(APP.match(/topbarLeading=\{topBarLeadingFor\("[a-z-]+"\)\}/g)?.length ?? 0).toBe(4);
    expect(APP.match(/<div className="tabbar-leading">\{topBarLeadingFor\("[a-z-]+"\)\}<\/div>/g)?.length ?? 0).toBe(3);
    expect(APP).toContain('leading={topBarLeadingFor("diary")}');
    expect(DIARY_TABS).toContain('<div className="tabbar-leading">{leading}</div>');

    // 槽位 provider 只在 lead 组模板里出现；trailing 不再包 provider / 云按钮。
    expect(APP.match(/const topBarTrailingFor = \(_workspace: DesktopWorkspace\) => topBarSearch;/g)?.length ?? 0).toBe(1);
    expect(APP).not.toMatch(/topBarTrailingFor[\s\S]{0,200}DesktopTopBarLeading/);
  });

  it("八个空间都接 topbarLeading；七个有顶栏的空间走 topbarTrailingFor，知识库用 topBarTrailing（分屏 → 搜索）", () => {
    for (const slot of ["quick-notes", "ai-writing"]) {
      expect(APP).toContain("topbarLeading={topBarLeadingFor(\"" + slot + "\")}");
      expect(APP).toContain("topbarTrailing={topBarTrailingFor(\"" + slot + "\")}");
    }
    for (const slot of ["trash", "resources", "tags"]) {
      expect(APP).toContain('<div className="tabbar-leading">{topBarLeadingFor("' + slot + '")}</div>');
      expect(APP).toContain('<div className="tabbar-trailing">{topBarTrailingFor("' + slot + '")}</div>');
    }
    expect(APP).toContain('topbarLeading={topBarLeadingFor("local-files")}');
    expect(APP).toContain('topbarTrailing={topBarTrailingFor("local-files")}');
    expect(APP).toContain('trailing={topBarTrailingFor("diary")}');
    expect(DIARY_TABS).toContain('<div className="tabbar-trailing">{trailing}</div>');
    expect(APP).toContain('topbarLeading={topBarLeadingFor("library")}');
    expect(APP).toContain("topbarTrailing={topBarTrailing}");

    const trailingAt = APP.indexOf("const topBarTrailing = (");
    const splitAt = APP.indexOf("<DesktopSplitButton", trailingAt);
    const searchAt = APP.indexOf("{topBarSearch}", trailingAt);
    expect(splitAt).toBeGreaterThan(trailingAt);
    expect(searchAt).toBeGreaterThan(splitAt);
    expect(APP.slice(trailingAt, trailingAt + 400)).not.toContain("DesktopTopBarLeading");
    expect(APP.match(/topBarTrailingFor\("[a-z-]+"\)/g)?.map((x) => x.slice(x.indexOf('"') + 1, -2)).sort()).toEqual(
      ["ai-writing", "diary", "local-files", "quick-notes", "resources", "tags", "trash"].sort(),
    );
  });

  it("小记 / AI 写作顶栏：tab-items 占位 + leading/trailing 双槽，顶层不嵌槽位 provider", () => {
    for (const src of [QUICK, AIW]) {
      expect(src).toContain('className="tab-bar desktop-only"');
      expect(src).toContain('className="tab-items"');
      expect(src).toContain('{topbarTrailing && <div className="tabbar-trailing">{topbarTrailing}</div>}');
      expect(src).toContain("topbarLeading?: ReactNode");
      expect(src).toContain('className="tabbar-leading"');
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
