/** K1/K2 接线护栏（源码级）：空态分型等待目录树加载；关闭栈覆盖所有关闭路径；⌘⇧T 接壳层。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("K1 空态分型接线", () => {
  it("目录树读回后置 treeLoaded；App 按活跃文档吐出 true/false/null 并传给空态", () => {
    const app = read("../../App.tsx");
    expect(app).toContain("onTreeLoaded: () => setTreeLoaded(true)");
    expect(read("../../hooks/useBootstrap.ts")).toContain("onTreeLoaded?.()");
    expect(app).toContain("const libraryHasDocs = treeLoaded ? sidebarTreeNodes.some((node) => node.nodeType === \"note\") : null;");
    expect(app).toContain("libraryHasDocs={libraryHasDocs}");
    expect(app).toContain("onOpenSearch={sidebarOpenSearch}");
    const library = read("../../desktop/DesktopLibrary.tsx");
    expect(library).toContain("libraryHasDocs={libraryHasDocs}");
    expect(library).toContain("onOpenSearch={onOpenSearch}");
    // 空态分型只负责 true/false/null；「最近打开」由第四轮独立 props/module 提供（见 libraryRecentWiring.test）。
    const multi = read("./MultiTabEditor.tsx");
    expect(multi).toContain("libraryHasDocs === null");
  });
});

describe("K2 重开页签接线", () => {
  it("App 用闭合栈包装所有关闭入口（⌘W / 标签条 / 日记条），保存闸拦下时撤回记录", () => {
    const app = read("../../App.tsx");
    expect(app).toContain("const { rememberClosedTab, forgetClosedTab, reopenLastClosedTab, closedTabCount } = useClosedLibraryTabs({");
    expect(app).toContain("isLibraryClosedTab(tab!, diaryNoteIds)");
    expect(app).toContain("if (!closed && remember) forgetClosedTab(noteId);");
    expect(app).toContain("\"close-tab\": () => { if (activeNoteId) void closeTabAndRemember(activeNoteId); }");
    expect(app).toContain("onTabClose={closeTabAndRemember}");
    expect(app).toContain("onCloseTab={closeTabAndRemember}");
    expect(app).toContain("onReopenClosedTab={() => { void reopenLastClosedTab(); }}");
    expect(app).toContain("closedTabCount={closedTabCount}");
  });

  it("⌘⇧T 走壳层快捷键注册表；日记/本地文件标签条不传重开回调（不混入知识库栈）", () => {
    const app = read("../../App.tsx");
    expect(app).toContain("\"reopen-closed-tab\": () => { void reopenLastClosedTab(); }");
    expect(read("../../lib/shortcuts/registry.ts")).toContain('chords: ["Mod+Shift+KeyT"]');
    const library = read("../../desktop/DesktopLibrary.tsx");
    expect(library).toContain("closedTabCount={closedTabCount}");
    expect(library).toContain("onReopenClosedTab={onReopenClosedTab}");
    const diary = read("../../desktop/DesktopDiaryTabStrip.tsx");
    expect(diary).not.toContain("onReopenClosedTab");
    expect(diary).not.toContain("closedTabCount");
  });
});
