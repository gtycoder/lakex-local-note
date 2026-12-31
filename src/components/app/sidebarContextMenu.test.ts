import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 261112 R2 S6：Sidebar 的 7 个内部组件已搬到 ./sidebar/ ⇒ 源码级护栏按「组件 + 子件」聚合读
// （顺序有讲究：下面的 slice 断言依赖 ContextMenu → ConfirmDelete → TreeRow* → TreeRenameDialog → 创建件）。
const SIDEBAR_PARTS = ["./sidebar/ContextMenu.tsx", "./sidebar/ConfirmDelete.tsx", "./sidebar/TreeRow.tsx", "./sidebar/TreeRowFace.tsx", "./sidebar/TreeRenameDialog.tsx", "./sidebar/CreateChildItems.tsx", "./sidebar/CreateMenu.tsx", "./Sidebar.tsx"];
const SRC = SIDEBAR_PARTS.map((rel) => readFileSync(new URL(rel, import.meta.url), "utf8")).join("\n");
const APP = readFileSync(new URL("../../App.tsx", import.meta.url), "utf8");
const SHELL = readFileSync(new URL("../../desktop/useDesktopShell.ts", import.meta.url), "utf8");

/**
 * 目录栏右键菜单（用户口径）：
 * 1) **261120：右键菜单顶部恢复创建入口**（用户点单，推翻 261106「右键不再提供新建」）——
 *    最顶 = 在上方新建文档 / 在下方新建文档 + 分割线 + 「新建」二级菜单；
 * 2) 右键菜单去掉「打开文件位置」（属性弹窗 NoteInfoDialog 里仍保留）；
 * 3) 文档级锁定入口放这里（只读锁统一入口）；目录行显示小锁标识。
 * 这是结构护栏，真实鼠标操作/只读生效由 CDP 真实验收覆盖。
 */
describe("目录栏右键菜单", () => {
  it("顶部 = 两个二级菜单「在上方新建 / 在下方新建」，子项复用我们自己的新建清单", () => {
    const start = SRC.indexOf("const ContextMenu =");
    const end = SRC.indexOf("interface ConfirmDeleteProps");
    const menu = SRC.slice(start, end);
    // 两个二级菜单触发器（用户 261120：上方新建然后拉二级菜单，接入我们自己的新建）
    const above = menu.indexOf("<span>在上方新建</span>");
    const below = menu.indexOf("<span>在下方新建</span>");
    expect(above).toBeGreaterThanOrEqual(0);
    expect(below).toBeGreaterThan(above);
    // 两个子菜单都用同一份 CREATE_CHILD_ITEMS（不复制第二套动作清单）
    const childUses = menu.match(/<CreateChildItems onNewChild=/g) ?? [];
    expect(childUses.length).toBe(2);
    expect(menu).toContain('onCreateSibling("above", kind)');
    expect(menu).toContain('onCreateSibling("below", kind)');
    // 261120 用户点单：**不要第三个「新建」**（子菜单只有上下方两个）
    expect(menu).not.toContain("<span>新建</span>");
    expect(menu).not.toContain("onNewChild={onNewChild}");
    // 只有文档行给「在上方/在下方新建」（分组/笔记本没有"文档兄弟"语义）
    expect(menu).toContain('node.nodeType === "note"');
    expect(SRC).toContain("const CREATE_CHILD_ITEMS");
    // 261022 用户点单：创建项文案 = 文档类型名「多维表」（表内层级才叫「数据表」）
    expect(SRC).toContain('label: "新建多维表"');
    expect(SRC).not.toContain('label: "新建数据表"');
  });

  it("目录行「＋」弹「新建子项」快捷菜单（在 ⋯ 右侧），动作单一来源", () => {
    const start = SRC.indexOf('<span className="tree-row-actions">');
    const actions = SRC.slice(start, SRC.indexOf("</span>", start));
    // 用户 261006：＋ 放在 ⋯ 右侧
    expect(actions.indexOf('aria-label="更多操作"')).toBeGreaterThanOrEqual(0);
    expect(actions.indexOf('aria-label="新建子项"')).toBeGreaterThan(actions.indexOf('aria-label="更多操作"'));
    expect(SRC).toContain("props.onCreateMenu(event, props.node)");
    // 六个动作只声明一处（CreateChildItems / CREATE_CHILD_ITEMS），由「＋」菜单引用（261106 起右键菜单不再引用）
    expect(SRC).toContain("const CREATE_CHILD_ITEMS");
    expect(SRC).toContain("<CreateChildItems onNewChild={onNewChild} onClose={onClose} />");
    expect(SRC).toContain("<CreateMenu anchor={createMenu.anchor}");
  });

  it("重命名 = 弹窗（不再内联）；打开期间目录栏保持展开（用户 261006）", () => {
    expect(SRC).not.toContain("tree-rename-input");
    expect(SRC).toContain("function TreeRenameDialog");
    expect(SRC).toContain("<TreeRenameDialog key={editingId}");
    expect(SRC).toMatch(/const holdSidebar = Boolean\(props.holdForDialog \|\| contextMenu[^;]+editingId[^;]+confirmElement/);
    expect(SRC).toContain("props.onSidebarHold?.(holdSidebar)");
    expect(APP).toContain("!!(confirmDelete || infoNote || historyOpen)");
    // 悬浮态下钉住：hideSidebarPreview 先看 hold
    expect(SHELL).toContain("sidebarHoldRef");
    expect(SHELL).toMatch(/if \(sidebarHoldRef\.current\) return;/);
    expect(SHELL).toContain("holdSidebarExpanded");
    expect(APP).toContain("onSidebarHold={holdSidebarExpanded}");
  });

  it("重命名弹窗允许接受默认名/原名称，只有空名不能确认", () => {
    const start = SRC.indexOf("function TreeRenameDialog");
    const dialog = SRC.slice(start, SRC.indexOf("type CreateChildKind", start));
    expect(dialog).toContain("const canConfirm = trimmed.length > 0;");
    expect(dialog).not.toContain("trimmed !== initial.trim()");
    expect(dialog).toContain('disabled={!canConfirm}');
  });

  it("右键菜单不再有「打开文件位置」及其接线", () => {
    const start = SRC.indexOf("const ContextMenu =");
    const end = SRC.indexOf("interface ConfirmDeleteProps");
    const menu = SRC.slice(start, end);
    expect(menu).not.toContain("打开文件位置");
    expect(menu).not.toContain("onRevealNoteFile");
  });

  it("右键菜单有「锁定（只读）/解锁」入口，App 按 nodeFileId 调用", () => {
    const start = SRC.indexOf("const ContextMenu =");
    const end = SRC.indexOf("interface ConfirmDeleteProps");
    const menu = SRC.slice(start, end);
    expect(menu).toContain("锁定（只读）");
    expect(menu).toContain("解锁");
    expect(menu).toContain("onToggleLock");
    expect(APP).toContain("onToggleLockNote");
    expect(APP).toContain("toggleNoteLock(node.noteFileId)");
  });

  it("已锁定文档在目录行显示小锁（由 lockedNoteIds 驱动）", () => {
    expect(SRC).toContain('className="tree-row-lock"');
    expect(SRC).toContain("lockedNoteIds");
    expect(SRC).toContain("props.lockedNoteIds.has(props.node.noteFileId)");
  });
});

/** K5（261231）：置顶文档 / 钉住页签两套概念用词与 tooltip 互指（只改文案，不改行为）。 */
describe("K5 置顶 / 钉住术语与 tooltip", () => {
  it("目录右键：置顶 / 取消置顶 + 「置顶到目录顶部（仅本机）」", () => {
    const menu = SRC.slice(SRC.indexOf("const ContextMenu ="), SRC.indexOf("interface ConfirmDeleteProps"));
    expect(menu).toContain('pinned ? "取消置顶" : "置顶"');
    expect(menu).toContain("置顶到目录顶部（仅本机）");
    expect(menu).toContain("取消置顶（仅本机）");
    // 内容置顶仍用 Pin（不占用「在上方新建」的 ArrowUpToLine）。
    const pinButtons = menu.split("\n").filter((line) => line.includes('onClick={() => { onTogglePin(); onClose(); }}'));
    expect(pinButtons.length).toBe(2);
    for (const line of pinButtons) {
      expect(line).toContain("<Pin size={15}");
      expect(line).not.toContain("ArrowUpToLine");
    }
  });

  it("置顶区标题写「置顶文档」；多选置顶沿用同一 tooltip", () => {
    const pinned = readFileSync(new URL("./SidebarPinnedSection.tsx", import.meta.url), "utf8");
    expect(pinned).toContain("<strong>置顶文档</strong>");
    expect(pinned).toContain('title="置顶文档（仅本机）"');
    const selection = readFileSync(new URL("./TreeSelectionContextMenu.tsx", import.meta.url), "utf8");
    expect(selection).toContain("置顶到目录顶部（仅本机）");
    expect(selection).toContain('pinnedAll ? "取消置顶" : "置顶"');
  });

  it("页签右键继续「钉住 / 取消钉住」并保留图钉；tooltip 写「钉住页签，关闭其他时保留」", () => {
    const tabMenu = readFileSync(new URL("../../features/editor/TabContextMenu.tsx", import.meta.url), "utf8");
    expect(tabMenu).toContain('pinned ? "取消钉住" : "钉住"');
    expect(tabMenu).toContain("钉住页签，关闭其他时保留");
    expect(tabMenu).toContain("<Pin size={15}");
    const visual = readFileSync(new URL("../../features/editor/TabItemVisual.tsx", import.meta.url), "utf8");
    expect(visual).toContain("钉住页签，关闭其他时保留");
    // 不把内容置顶/页签钉住统一成 ArrowUpToLine（目录「在上方新建」已占用）。
    expect(tabMenu).not.toContain("ArrowUpToLine");
  });
});
