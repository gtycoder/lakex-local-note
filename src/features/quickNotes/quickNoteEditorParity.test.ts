import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 小记编辑器「文档级交互」接线护栏（261218）。
 * 本轮：桌面接 blockHandle + 同款右键菜单（共用 EditorTab 的 useEditorContextMenu）；
 * 移动端不接（移动文档编辑器也没有 blockHandle / onContextMenu）；floatingToolbar 刻意暂缓。
 */
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const EDITOR_SRC = read("./QuickNoteEditor.tsx");
const EDITOR_CODE = strip(EDITOR_SRC);
const EDITOR_TAB = read("../editor/EditorTab.tsx");
const IMAGE_COPY_BRIDGE = read("../editor/imageCopyBridge.ts");
const BLOCK_COPY_BRIDGE = read("../editor/blockCopyBridge.ts");

describe("小记编辑器文档级交互接线（261218）", () => {
  it("桌面小记传 blockHandle:true（块手柄+块右键菜单）；移动端不传", () => {
    expect(EDITOR_CODE).toMatch(/isDesktop\(\)\s*\?\s*\{ blockHandle: true \}\s*:\s*\{\}/);
    // blockHandle 只在这个 isDesktop 门里出现一次（不存在移动端也生效的无条件值）。
    expect((EDITOR_CODE.match(/blockHandle/g) ?? []).length).toBe(1);
  });

  it("onContextMenu 复用 EditorTab 同一份 useEditorContextMenu，且仅桌面启用", () => {
    expect(EDITOR_SRC).toContain('import { useEditorContextMenu } from "../editor/editorContextMenu"');
    expect(EDITOR_CODE).toContain("const editorContextMenu = useEditorContextMenu();");
    expect(EDITOR_CODE).toMatch(/const onContextMenu = isDesktop\(\) \? editorContextMenu\.onContextMenu : undefined;/);
    expect(EDITOR_SRC).toContain("onContextMenu={onContextMenu}");
    expect(EDITOR_SRC).toContain("{editorContextMenu.menu}");
  });

  it("EditorTab 与 QuickNoteEditor 共用同一份菜单层（不是各写一套）", () => {
    expect(EDITOR_TAB).toContain('import { useEditorContextMenu } from "./editorContextMenu"');
    expect(EDITOR_TAB).toContain("onContextMenu={editorContextMenu.onContextMenu}");
    expect(EDITOR_TAB).toContain("{editorContextMenu.menu}");
    expect(EDITOR_TAB).not.toContain("<CardContextMenu");
    expect(EDITOR_TAB).not.toContain("<TextContextMenu");
  });

  it("261224：桌面小记接文档同一份字体/工具条/浮动工具栏设置 + 同一套交互面", () => {
    expect(EDITOR_CODE).toContain("floatingToolbar");
    expect(EDITOR_CODE).toContain("fontSize");
    expect(EDITOR_CODE).toContain("attachEditorHostSurface({");
    for (const name of ["attachImagePreviewClick", "attachFileCardClick", "createCardHoverResidueCleaner", "attachTableCopy", "upgradePastedHtml"]) {
      expect(read("../editor/editorHostSurface.ts")).toContain(name);
    }
    // 浮动工具栏里只有 AI 暂关（quick-notes 的 AiAssetRef space）；其它宽高/对齐/样式全同文档。
    expect(read("../editor/lakeRuntime.ts")).toContain("allowAi: !quickNoteUi");
  });

  it("图片复制链按空间寻址：imageCopyBridge / blockCopyBridge 用 parseLocalAssetUrl + assetIpcSpace", () => {
    expect(IMAGE_COPY_BRIDGE).toContain("parseLocalAssetUrl");
    expect(IMAGE_COPY_BRIDGE).toContain("assetIpcSpace(ref)");
    expect(IMAGE_COPY_BRIDGE).not.toMatch(/parseAssetRef\(/);
    expect(BLOCK_COPY_BRIDGE).toContain("parseLocalAssetUrl");
    expect(BLOCK_COPY_BRIDGE).toContain("assetIpcSpace(imageRef)");
  });

  it("261224 review：恢复 DOM input 兜底监听；quick-notes 图片工具条的 AI 门不误伤另存为", () => {
    expect(EDITOR_SRC).toContain('host.addEventListener("input", emitText, true);');
    expect(EDITOR_SRC).toContain('host.removeEventListener("input", emitText, true);');
    const toolbar = read("../editor/selectionToolbar/SelectionToolbar.tsx");
    expect(toolbar).toMatch(/<CardItem tip="另存为"[\s\S]{0,700}allowAi &&[\s\S]{0,400}<CardItem tip="AI"/);
  });
});
