/** 知识库最近打开接线护栏（源码级）：仅 App → DesktopLibrary → MultiTabEditor 空态；不进侧栏/搜索空态。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("知识库最近打开接线", () => {
  it("App 用 sidebarTreeNodes（已排除日记）投影 live 文档 + activeNoteId 驱动 hook，记录树/搜索/面包屑/恢复/切 tab", () => {
    const app = read("../../App.tsx");
    expect(app).toContain("import { useLibraryRecent } from \"./hooks/useLibraryRecent\";");
    expect(app).toContain("const libraryRecentDocuments = useMemo(");
    expect(app).toContain('(node) => node.nodeType === "note" && node.noteFileId');
    expect(app).toContain("useLibraryRecent({ documents: libraryRecentDocuments, treeLoaded, activeNoteId })");
    expect(app).toContain("recentNotes={libraryRecentNotes}");
    expect(app).toContain("onOpenRecentNote={(noteId) => { void openNote(noteId); }}");
    expect(app).toContain("onRemoveRecentNote={removeLibraryRecentNote}");
    expect(app).toContain("onClearRecentNotes={clearLibraryRecentNotes}");
  });

  it("DesktopLibrary → MultiTabEditor 透传；空态才渲染（tabs.length === 0 分支内）", () => {
    const library = read("../../desktop/DesktopLibrary.tsx");
    expect(library).toContain("recentNotes={recentNotes}");
    expect(library).toContain("onOpenRecentNote={onOpenRecentNote}");
    expect(library).toContain("onRemoveRecentNote={onRemoveRecentNote}");
    expect(library).toContain("onClearRecentNotes={onClearRecentNotes}");
    const multi = read("./MultiTabEditor.tsx");
    expect(multi).toContain("import { LibraryRecentList } from \"./LibraryRecentList\";");
    expect(multi).toContain("recentNotes && recentNotes.length > 0 && onOpenRecentNote");
    expect(multi).toContain("<LibraryRecentList");
    const emptyStart = multi.indexOf("tabs.length === 0 ?");
    const recentAt = multi.indexOf("<LibraryRecentList");
    const tabsMapAt = multi.indexOf("tabs.map((tab) =>", emptyStart);
    expect(emptyStart).toBeGreaterThanOrEqual(0);
    expect(recentAt).toBeGreaterThan(emptyStart);
    expect(recentAt).toBeLessThan(tabsMapAt);
  });

  it("只做空态最近：不加侧栏最近分区，也不加搜索空态 Recents", () => {
    const sidebar = read("../../components/app/Sidebar.tsx");
    expect(sidebar).not.toContain("libraryRecent");
    expect(sidebar).not.toContain("library-recent");
    expect(sidebar).not.toContain("最近打开");
    const search = read("../../components/app/SearchPanel.tsx");
    expect(search).not.toContain("libraryRecent");
    expect(search).not.toContain("library-recent");
    expect(search).not.toContain("最近打开");
  });

  it("存储只进 localStorage 固定键，不写 DB/S3/IPC；hook 只在树加载完后记录/裁剪", () => {
    const recent = read("./libraryRecent.ts");
    expect(recent).toContain('LIBRARY_RECENT_KEY = "lakex-local-notes-v3.library-recent"');
    expect(recent).toContain("MAX_LIBRARY_RECENT = 8");
    expect(recent).not.toContain("native");
    expect(recent).not.toContain("ipc");
    const hook = read("../../hooks/useLibraryRecent.ts");
    expect(hook).toContain("if (!treeLoaded || !activeNoteId)");
    expect(hook).toContain("if (!treeLoaded) return;");
    expect(hook).toContain("treeLoaded ? buildLibraryRecentNotes(entries, liveTitles) : []");
  });
});
