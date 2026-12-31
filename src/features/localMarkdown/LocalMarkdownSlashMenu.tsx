/**
 * 本地 Markdown `/` 斜杠菜单面板（261231 第四轮）：Lakex SearchCardMenu 视觉/搜索/最近/分组/Lakex 图标/键盘。
 *
 * - 与 `+` 面板复用同一个 LocalMarkdownInsertPanel：顶部 12 个 Lakex 图标快捷项（正文 / H1–H6 / 无序 / 有序 /
 *   待办 / 链接 / 行内代码）+ 基础（图片/表格）/ 布局和样式（引用/分割线/高亮块）/ 程序员（代码块/公式）/ 文档（文档属性）。
 * - 触发由 `localSlashPlugin.ts` 负责（自有触发，替换 Crepe 默认 tabs 菜单）；本组件只渲染浮层并执行选中项：
 *   文本/标题/列表/引用/代码/公式/行内代码/链接改当前块或设置当前输入 mark；媒体（图片/表格/分割线/高亮块/文档属性）
 *   替换当前空块；图片走系统文件选择器直选（`onPickImages`），不先插空占位。
 * - Esc / 点外由 Overlay 关闭；搜索无结果与 `+` 面板一样显示「暂无匹配的搜索结果」，不残留 `/`。
 */
import { useEffect } from "react";
import type { Ctx } from "@milkdown/kit/ctx";
import { editorViewCtx, type Editor } from "@milkdown/kit/core";
import { Overlay } from "../../components/ui/Overlay";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import { LocalMarkdownInsertPanel } from "./LocalMarkdownInsertPanel";
import { applyCalloutType, runLocalMdCommand, type LocalMdCommand } from "./editorToolbar";
import {
  LAKEX_SLASH_GROUPS,
  LAKEX_SLASH_ITEM_BY_KEY,
  LAKEX_SLASH_QUICK_ITEMS,
  searchLakexSlashItems,
  type LocalMdLakexInsertItem,
} from "./insertMenuData";
import { ensureLocalMdLakexIconSprite } from "./lakexToolbarIcons";

export interface LocalMarkdownSlashMenuProps {
  readonly editor: Editor;
  readonly at: { readonly x: number; readonly y: number };
  readonly blockPos: number;
  /** 关闭菜单；refocus=true 时把焦点还给编辑器（选择命令时由命令自己聚焦）。 */
  readonly onClose: (refocus?: boolean) => void;
  /** 选择「图片」：由宿主弹系统选择器并把图片插入到 blockPos（替换空块）。 */
  readonly onPickImages: (blockPos: number) => void;
}

export function LocalMarkdownSlashMenu({ editor, at, blockPos, onClose, onPickImages }: LocalMarkdownSlashMenuProps) {
  const { surfaceRef, style, placed } = usePopoverPosition({ open: true, at, align: "start", gap: 4 });
  useEffect(() => { ensureLocalMdLakexIconSprite(); }, []);
  const focusEditor = (): void => {
    try { editor.action((ctx) => { ctx.get(editorViewCtx).focus(); }); } catch { /* 编辑器已销毁 */ }
  };
  const run = (fn: (ctx: Ctx) => void): void => {
    try { editor.action((ctx) => { fn(ctx); }); } catch { /* 编辑器销毁竞态 */ }
    focusEditor();
  };

  function selectItem(item: LocalMdLakexInsertItem): void {
    if (item.command === "image") {
      onClose(false);
      onPickImages(blockPos);
      return;
    }
    onClose(false);
    if (item.command) run((ctx) => { runLocalMdCommand(ctx, item.command as LocalMdCommand); });
    else focusEditor();
  }

  return (
    <Overlay
      open
      kind="popover"
      onDismiss={() => onClose(true)}
      label="斜杠命令"
      surfaceRef={surfaceRef}
      style={style ?? undefined}
      surfaceClassName="mdstudio-toolbar-popover lakex-default-theme mdstudio-toolbar-popover--insert mdstudio-slash-popover"
    >
      <LocalMarkdownInsertPanel
        autoFocusReady={placed}
        groups={LAKEX_SLASH_GROUPS}
        quickIcons={LAKEX_SLASH_QUICK_ITEMS}
        searchItems={searchLakexSlashItems}
        recentCatalog={LAKEX_SLASH_ITEM_BY_KEY}
        initialActiveIndex={0}
        onInsert={selectItem}
        onSelectCallout={(typeId) => { onClose(false); run((ctx) => { applyCalloutType(ctx, typeId); }); }}
        onRemoveCallout={() => onClose(true)}
      />
    </Overlay>
  );
}
