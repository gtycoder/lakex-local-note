/** K3 接线护栏（源码级）：祖先链只来自现有 treeNodes 父链；点祖先先过保存闸；日记不传即保持原样。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("K3 面包屑父文档链接线", () => {
  it("EditorTab 只渲染祖先文档段（不含当前标题），点祖先走 onOpenAncestor", () => {
    const editor = read("./EditorTab.tsx");
    expect(editor).toContain('className="protyle-breadcrumb"');
    expect(editor).toContain("protyle-breadcrumb__item--ancestor");
    expect(editor).toContain("ancestorSegments");
    expect(editor).toContain("onOpenAncestor?.(segment.noteId)");
    expect(editor).toContain("breadcrumbAncestorSegments(pathAncestors)");
    // 祖先点击只走回调；不在 EditorTab 里直接切 tab/写盘（保存闸在上层）。
    expect(editor).not.toContain("flushDirtyBeforeLifecycle");
    // 分屏下隐藏「更多」的既有语义不动。
    expect(editor).toContain("!split && (focused ?? visible) && moreMenuWrapRef && onToggleMoreMenu");
  });

  it("派生层用现有 treeNodePath 取父链：去掉笔记本与当前文档，只留 note 祖先", () => {
    const derived = read("../../hooks/desktopDerivedState.ts");
    expect(derived).toContain("notePathAncestors");
    expect(derived).toContain("path.slice(1, -1)");
    expect(derived).toContain('node.nodeType === "note" && node.noteFileId');
  });

  it("App 点祖先先走保存/冲突闸，失败或冲突中止；日记/本地文件不传 = 保持原行为", () => {
    const app = read("../../App.tsx");
    expect(app).toContain("const openBreadcrumbAncestor = useBreadcrumbAncestor({");
    expect(app).toContain('switchToLibrary: () => switchDesktopWorkspace("library")');
    expect(app).toContain("onOpenAncestor={(noteId) => { void openBreadcrumbAncestor(noteId); }}");
    const hook = read("../../hooks/useBreadcrumbAncestor.ts");
    expect(hook).toContain("flushDirtyBeforeLifecycle(currentTab, () => persistTab(activeNoteId!))");
    expect(hook).toContain('if (!proceed) {');
    expect(hook).toContain('showNotice("保存未完成，已留在当前文档。")');
    expect(hook).toContain("if (openTabsRef.current.some((tab) => tab.noteId === noteId))");
    // 日记空间的 EditorTab 由 DiaryWorkspace 自己挂载，不经 MultiTabEditor 的祖先链接线。
    expect(read("../diary/DiaryWorkspace.tsx")).not.toContain("onOpenAncestor");
  });

  it("DesktopLibrary → MultiTabEditor → EditorTab 透传祖先链与回调", () => {
    const library = read("../../desktop/DesktopLibrary.tsx");
    const multi = read("./MultiTabEditor.tsx");
    expect(library).toContain("notePathAncestors={notePathAncestors}");
    expect(library).toContain("onOpenAncestor={onOpenAncestor}");
    expect(multi).toContain("notePathAncestors?: (noteId: string)");
    expect(multi).toContain("onOpenAncestor?: (noteId: string) => void");
    expect(multi).toContain("pathAncestors={notePathAncestors?.(tab.noteId) ?? null}");
    expect(multi).toContain("onOpenAncestor={onOpenAncestor}");
  });
});
