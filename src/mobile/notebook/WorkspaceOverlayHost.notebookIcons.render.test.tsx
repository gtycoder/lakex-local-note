// @vitest-environment jsdom
/**
 * 工作区「切换笔记本」sheet 的笔记本图标（task-2）。
 *  · 每个笔记本用自己的 TreeNode.icon 渲染 MobileNodeIconGlyph（emoji / 语雀笔记本插画）——
 *    不再统一 FolderOpen；
 *  · 无 icon 时回落 lucide Book（18px，与别处笔记本默认图标一致）；
 *  · MobileSheetMenu 的 iconNode 优先于旧 icon，原有 icon 行为不变。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Star } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TreeNode } from "../../lib/types";

vi.mock("../bridge", () => ({ bridge: {} }));
vi.mock("../../features/editor/LakeEditor", () => ({ LAKE_PREVIEW_FONT_SIZE: 16, LakeEditor: () => null }));
vi.mock("../ui/MobileSheet", () => ({ MobileSheet: () => null }));
vi.mock("../ui/NodeIconPicker", () => ({ MobileNodeIconPicker: () => null }));
vi.mock("../ui/NoteInfoSheet", () => ({ NoteInfoSheet: () => null }));
vi.mock("./NoteTagsSheet", () => ({ NoteTagsSheet: () => null }));

import { MobileSheetMenu } from "../ui/MobileSheetMenu";
import { WorkspaceOverlayHost } from "./WorkspaceOverlayHost";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TS = "2026-01-01T00:00:00.000Z";
const notebook = (id: string, title: string, icon: string | null): TreeNode => ({
  id, workspaceId: "ws1", parentId: null, nodeType: "notebook", title,
  noteFileId: null, sortOrder: 0, createdAt: TS, updatedAt: TS, isConflict: false, icon,
});
const NOTEBOOKS = [
  notebook("nb-emoji", "表情图标", "🍏"),
  notebook("nb-illustration", "插画图标", "n:sheet"),
  notebook("nb-default", "默认图标", null),
];

function baseProps() {
  return {
    createOpen: false, onCreateSelect: vi.fn(), onCloseCreate: vi.fn(),
    tabsOpen: false, tabs: [], activeId: null, tabIconOf: () => null,
    onOpenTab: vi.fn(), onCloseTab: vi.fn(), onCloseAllTabs: vi.fn(), onCloseTabs: vi.fn(), onOpenDocPicker: vi.fn(),
    notebookSwitchOpen: true, notebooks: NOTEBOOKS, notebookId: "nb-emoji",
    onSwitchNotebook: vi.fn(), onCloseNotebookSwitch: vi.fn(),
    menuFor: null, treeMenuItemsFor: () => [], onTreeMenuSelect: vi.fn(), onCloseMenu: vi.fn(),
    infoFor: null, onCloseInfo: vi.fn(), onOpenHistoryFromInfo: vi.fn(),
    iconFor: null, onPickIcon: vi.fn(), onCloseIcon: vi.fn(),
    noteTagsFor: null, onCloseNoteTags: vi.fn(),
    historyFor: null, historyList: [], onRestoreHistory: vi.fn(), onDeleteHistory: vi.fn(), onCloseHistory: vi.fn(),
  };
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

function itemByLabel(label: string): HTMLButtonElement {
  const el = [...host.querySelectorAll<HTMLButtonElement>(".mb-menusheet__item")]
    .find((item) => item.querySelector(".mb-menusheet__label")?.textContent === label);
  if (!el) throw new Error("未找到菜单项：" + label);
  return el;
}

describe("切换笔记本 sheet 的笔记本图标", () => {
  it("有 TreeNode.icon 的用 glyph（emoji / 语雀插画），无 icon 的用默认 Book（18px），不再统一 FolderOpen", async () => {
    await act(async () => { root.render(<WorkspaceOverlayHost {...baseProps()} />); });

    const emoji = itemByLabel("表情图标");
    expect(emoji.querySelector(".mb-node-glyph__emoji")?.textContent).toBe("🍏");
    expect(emoji.querySelector("svg.lucide-book")).toBeNull();

    const illustration = itemByLabel("插画图标");
    expect(illustration.querySelector(".mb-node-glyph--notebook svg")).not.toBeNull();
    expect(illustration.querySelector("svg.lucide-book")).toBeNull();

    const fallback = itemByLabel("默认图标");
    expect(fallback.querySelector(".mb-node-glyph")).toBeNull();
    const book = fallback.querySelector("svg.lucide-book");
    expect(book).not.toBeNull();
    expect(book?.getAttribute("width")).toBe("18");
    expect(book?.getAttribute("height")).toBe("18");

    expect(host.querySelector("svg.lucide-folder-open")).toBeNull();
    expect(emoji.querySelector(".mb-menu-note")?.textContent).toBe("当前");
  });

  it("MobileSheetMenu：iconNode 优先于旧 icon，旧 icon 仍按原样（18px）渲染", async () => {
    await act(async () => {
      root.render(
        <MobileSheetMenu
          open
          onClose={() => undefined}
          onSelect={() => undefined}
          items={[
            { id: "node", label: "自定义图标", icon: Star, iconNode: <span data-testid="custom-icon">🍏</span> },
            { id: "legacy", label: "旧 icon", icon: Star },
            { id: "none", label: "无图标" },
          ]}
        />,
      );
    });

    const custom = itemByLabel("自定义图标");
    expect(custom.querySelector("[data-testid='custom-icon']")).not.toBeNull();
    expect(custom.querySelector("svg.lucide-star")).toBeNull();

    const legacy = itemByLabel("旧 icon");
    expect(legacy.querySelector("svg.lucide-star")?.getAttribute("width")).toBe("18");

    const none = itemByLabel("无图标");
    expect(none.querySelector(".mb-menusheet__icon svg")).toBeNull();
  });
});
