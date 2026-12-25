/**
 * 261224 · 编辑器宿主「交互面接线」唯一挂载器（D-03）。
 *
 * EditorTab / LakeEditor / QuickNoteEditor 三处历史上各写一遍同一批 attach，结果反复漏挂：
 * 图片预览漏过 EditorTab、书签条漏挂成死卡、小记补 floatingToolbar 前只有文档有宽高/对齐。
 * 本文件只收**跨宿主共用**的宿主事件接线，生命周期、保存、草稿、大纲等仍留各宿主。
 * 差异必须是显式 options（tapToPreview / selectionClipboard / withPasteUpgrade…），
 * 不再复制出第二份实现。返回一次性 cleanup（逆序、各段 try 互不连坐）。
 */
import { attachFileCardClick, createCardHoverResidueCleaner } from "../attachment/attachmentPreviewController";
import { openAssetEntry } from "../attachment/openAssetEntry";
import { upgradePastedHtml } from "./clipboardHtml";
import { attachImagePreviewClick, extractImagesFromContent } from "./imagePreview";
import { installMediaCardCategoryRouter } from "./mediaCardRouting";
import { attachSelectionClipboard, attachTableCopy } from "./selectionClipboard";
import type { LakeEditorInstance } from "./lakeRuntime";

export interface EditorHostSurfaceOptions {
  host: HTMLElement;
  /** 已创建的 Lake 实例；传了才挂附件分类路由（createLakeDocument 不负责宿主级路由）。 */
  editor?: LakeEditorInstance | null;
  /** live 正文：表格复制等需要全量；缺省时图片预览仍走 DOM 回退。 */
  getDocument?: () => string | null;
  /** 移动端单击预览；桌面留双击给图片选中/缩放（与 EditorTab/LakeEditor 同口径）。 */
  tapToPreview?: boolean;
  withImagePreview?: boolean;
  withFileCard?: boolean;
  withTableCopy?: boolean;
  withHoverCleaner?: boolean;
  /** 传了才挂复制/剪切共享桥（EditorTab 有自己的一套 copy/cut 管线，不传）。 */
  selectionClipboard?: { deleteSelection: () => void } | null;
  /** 默认 true：粘贴 HTML 先跑同一份 upgradePastedHtml（EditorTab 自带 pasteHandler，传 false）。 */
  withPasteUpgrade?: boolean;
  /** 默认 true：表情/公式卡 mousedown 防失焦（LakeEditor/QuickNoteEditor 有；EditorTab 保持原状）。 */
  withCardBlurGuard?: boolean;
  /** 覆盖 file 卡点击（LakeEditor 带附件预览参数）；缺省 openAssetEntry。 */
  onFileCard?: (src: string, name: string, size: number) => void;
}

export function attachEditorHostSurface(options: EditorHostSurfaceOptions): () => void {
  const { host, editor, getDocument, tapToPreview = false } = options;
  const disposers: Array<() => void> = [];
  const add = (dispose: () => void) => { disposers.push(dispose); };

  if (options.selectionClipboard) {
    const { deleteSelection } = options.selectionClipboard;
    // 261225 虚拟渲染：共享桥的 copy 也要能拿模型选区全文（否则选区跨出视口时只拿到窗口 DOM）。
    const exec = editor?.execCommand?.bind(editor);
    const getSelectionContent = exec
      ? (format: "text/plain" | "text/html"): string | null => {
          try {
            const value = exec("getSelectionContent", format);
            return typeof value === "string" ? value : null;
          } catch { return null; }
        }
      : undefined;
    add(attachSelectionClipboard(host, {
      deleteSelection,
      ...(getDocument ? { getDocument } : {}),
      ...(getSelectionContent ? { getSelectionContent } : {}),
    }));
  }
  if (options.withPasteUpgrade !== false) {
    const onPaste = (event: ClipboardEvent) => {
      const dt = event.clipboardData;
      if (!dt) return;
      const html = dt.getData("text/html");
      if (!html) return;
      const upgraded = upgradePastedHtml(html);
      if (upgraded !== html) dt.setData("text/html", upgraded);
    };
    host.addEventListener("paste", onPaste, true);
    add(() => host.removeEventListener("paste", onPaste, true));
  }
  if (options.withCardBlurGuard !== false) {
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && typeof target.closest === "function" && target.closest(".ne-card-unicode-emoji, .ne-math-entry")) event.preventDefault();
    };
    host.addEventListener("mousedown", onMouseDown, true);
    add(() => host.removeEventListener("mousedown", onMouseDown, true));
  }
  if (options.withHoverCleaner !== false) add(createCardHoverResidueCleaner(host));
  if (options.withImagePreview !== false) {
    add(attachImagePreviewClick(host, () => {
      const live = getDocument?.();
      return typeof live === "string" && live.length > 0 ? extractImagesFromContent(live) : [];
    }, { tap: tapToPreview }));
  }
  if (options.withFileCard !== false) add(attachFileCardClick(host, options.onFileCard ?? ((src, name, size) => { openAssetEntry(src, name, size); })));
  // selectionClipboard 自己已先挂 attachTableCopy（且能拿到正文 getter）；再有独立挂载只会被它抢掉。
  if (options.withTableCopy !== false && !options.selectionClipboard) add(attachTableCopy(host, () => getDocument?.() ?? null));
  if (editor) add(installMediaCardCategoryRouter(editor));

  return () => {
    for (let i = disposers.length - 1; i >= 0; i--) { try { disposers[i](); } catch { /* 清理互不连坐 */ } }
  };
}