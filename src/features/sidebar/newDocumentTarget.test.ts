import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { TreeNode } from "../../lib/types";
import { resolveNewNoteParent } from "./newDocumentTarget";

const node = (id: string, nodeType: TreeNode["nodeType"], parentId: string | null, noteFileId: string | null = null): TreeNode => ({
  id, workspaceId: "default", parentId, nodeType, title: id, noteFileId, sortOrder: 0, createdAt: "t", updatedAt: "t", isConflict: false,
});
const TREE = [
  node("nb", "notebook", null),
  node("g1", "group", "nb"),
  node("n1-node", "note", "g1", "n1"),
  node("n2-node", "note", "nb", "n2"),
  node("p-node", "note", "nb", "parent"),
  node("child-node", "note", "p-node", "child"),
];

describe("K8 新建文档落点（当前活动文档父级规则）", () => {
  it("活动文档在分组下 ⇒ 同父级（分组）；在笔记本下 ⇒ 同父级（笔记本）", () => {
    expect(resolveNewNoteParent(TREE, "n1")).toBe("g1");
    expect(resolveNewNoteParent(TREE, "n2")).toBe("nb");
  });

  it("活动文档本身是父文档 ⇒ 新文档落在同一父级（不是文档内）", () => {
    expect(resolveNewNoteParent(TREE, "child")).toBe("p-node");
  });

  it("无活动文档 / 不在文档树里（日记、未知 id）⇒ null（主进程回落默认笔记本 / 未分类）", () => {
    expect(resolveNewNoteParent(TREE, null)).toBeNull();
    expect(resolveNewNoteParent(TREE, "missing")).toBeNull();
    expect(resolveNewNoteParent(TREE, "g1")).toBeNull();
  });
});

describe("K8 新建入口接线", () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
  it("App 统一新建弹窗用当前活动文档父级；＋ 菜单二选一复用同一弹窗与新建位置设置", () => {
    const app = read("../../App.tsx");
    expect(app).toContain("const parentId = resolveNewNoteParent(sidebarTreeNodes, activeNoteId);");
    expect(app).toContain("const id = await createNoteIn(parentId, title);");
    expect(app).toContain("onCreateDocument={() => { setNewNoteError(null); setNewNoteOpen(true); }}");
    // 位置仍走 createNoteIn → native.createNote(..., newNotePosition)（不改既有设置接线）。
    expect(read("../../hooks/useNoteLifecycle.ts")).toContain("await native.createNote(title, newNotePosition)");
    const sidebar = read("../../components/app/Sidebar.tsx");
    expect(sidebar).toContain("onCreateDocument?: () => void");
    expect(sidebar).toContain("const openNewDocumentDialog = useCallback");
    expect(sidebar).toContain("<span>新建文档</span>");
    expect(sidebar).toContain("<span>新建笔记本</span>");
    // 首项必须是新建文档（K8：二选一）。
    expect(sidebar.indexOf("<span>新建文档</span>")).toBeLessThan(sidebar.indexOf("<span>新建笔记本</span>"));
  });
});
