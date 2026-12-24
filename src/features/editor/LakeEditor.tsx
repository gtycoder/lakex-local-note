import { useEffect, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import { createLakeDocument, destroyLakeEditor, refreshTocSidebar, resumePendingDocumentImageUploads, type LakeEditorInstance, type LakeEditorPrefs } from "./lakeRuntime";
import { repairUploadCards } from "./uploadCardRepair";
import { useUploadJournalRecovery } from "./useUploadJournalRecovery";
import { deleteSelectionKernelFirst } from "./selectionClipboard";
import { attachEditorHostSurface } from "./editorHostSurface";
import { addAssetAccessToken, stripAssetAccessToken } from "../../lib/assetPort";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { shouldAcceptEditorChange } from "../../core/editorChangeGuard";
import { buildAttachmentPreviewItem, resolveCardAsset, findCardData, type AttachmentPreviewItem } from "../attachment/attachmentPreviewController";
import { openAssetEntry } from "../attachment/openAssetEntry";
import { CardContextMenu, cutCardElement } from "./CardContextMenu";
import { AssetRenameDialog } from "./AssetRenameDialog";
import { attachLongPress } from "./longPress";
import { isDesktop, native } from "../../lib/native";
import { assetIpcSpace } from "../../core/assetUrl";
// 书签卡浮动工具条：vendor 包装层实现，内核本版无原生卡工具条；宿主不挂载就是无菜单死卡。
import { BookmarkToolbar } from "@dlient/lakex-doc-react";
import { useKernelDarkTheme } from "./useKernelDarkTheme";

/** 预览宿主固定阅读档字号（Q05B）：移动回收站/历史/桌面 NoteDocPreview 同语义同值。
 *  权威比较由 src/features/editor/lakeEditorInteraction.test.ts 钉住（两边都是字面量，测试防漂移）。 */
export const LAKE_PREVIEW_FONT_SIZE = 16;

/** 宿主交互档（Q07A）：
 *  - "editor"（默认，= 现状）：卡片长按菜单 + copy/cut 接管 + 图片预览 + file 卡打开；
 *  - "preview"：只读预览宿主 —— 跳过卡片长按菜单（重命名/剪切/另存）与 copy/cut 接管，
 *    保留 tap 图片预览与 file 卡打开（移动回收站/历史快照用）。 */
export type LakeEditorInteraction = "editor" | "preview";

interface LakeEditorProps {
  noteId: string;
  content: string;
  mode?: "viewer" | "editor";
  /** 交互档；缺省 "editor"（默认值回退，见 Q07A）。 */
  interaction?: LakeEditorInteraction;
  tocEnabled: boolean;
  onChange: (content: string) => void;
  prefs?: LakeEditorPrefs;
  /** 真实滚动容器（虚拟渲染/大纲定位用）。可传 getter：宿主 ref 首帧才有值。缺省走 lakeRuntime 回退。 */
  scrollNode?: HTMLElement | (() => HTMLElement | null) | null;
  /** 宿主元素的额外类名：两端各自的外观由**各端自己的样式**定义（移动端传自有前缀，见 MOBILE-TECH-STACK §一）。 */
  hostClassName?: string;
  /**
   * 可恢复图片上传（261114 二批，移动端文档编辑器开启）：
   * 挂载时按 uploadJournal 回填失败/待上传图卡、重下 pending/可重试失败项，并订阅晚到结果重建一次。
   * 桌面文档编辑器走 EditorTab 的同款三件套，不传本开关。
   */
  journalRecovery?: boolean;
  onEditorReady?: (noteId: string, editor: LakeEditorInstance | null) => void;
}

export function LakeEditor({ noteId, content, mode = "editor", interaction = "editor", tocEnabled, onChange, prefs, scrollNode, onEditorReady, hostClassName, journalRecovery = false }: LakeEditorProps) {
  const previewOnly = interaction === "preview";
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<LakeEditorInstance | null>(null);
  const latestDocumentRef = useRef("");
  const onChangeRef = useRef(onChange);
  const onEditorReadyRef = useRef(onEditorReady);
  const [error, setError] = useState<string | null>(null);
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; item: AttachmentPreviewItem; el: HTMLElement } | null>(null);
  const [renameItem, setRenameItem] = useState<{ item: AttachmentPreviewItem; el: HTMLElement } | null>(null);
  /** journalRecovery 下「晚到/补拉结果需要重建一次」的 tick（与 EditorTab 同判据）。 */
  const [recoveryTick, setRecoveryTick] = useState(0);
  // 书签卡工具条需要编辑器实例（ref 变化不触发渲染，所以额外存一份 state）。
  const [editorInstance, setEditorInstance] = useState<LakeEditorInstance | null>(null);
  const kernelDark = useKernelDarkTheme();
  onChangeRef.current = onChange;
  onEditorReadyRef.current = onEditorReady;

  /**
   * 可恢复图片上传（261114 二批，移动端文档编辑器 journalRecovery=true）：
   * 晚到的下载结果 → 正文仍存在同一 taskId 的未解决图卡时重建一次；失败项按退避后台补拉。
   * 判据与桌面 EditorTab 是**同一份**（useUploadJournalRecovery，D-02 收口），别再复制第二份。
   */
  useUploadJournalRecovery({
    noteId,
    enabled: journalRecovery && mode === "editor",
    getLatestDocument: () => latestDocumentRef.current,
    onNeedRebuild: () => setRecoveryTick((tick) => tick + 1),
  });

  // 移动端：长按卡片 → 卡片菜单（触屏没有右键；桌面此处由 EditorTab 的右键处理）。
  // preview 档（Q07A）：只读宿主不提供菜单（重命名/剪切/另存都是写操作）。

  useEffect(() => {
    const host = hostRef.current;
    if (!host || previewOnly) return;
    return attachLongPress(host, (x, y, target) => {
      const el = target as HTMLElement;
      const item = resolveCardAsset(el);
      const card = el.closest?.("ne-card") as HTMLElement | null;
      if (item && card) setCardMenu({ x, y, item, el: card });
    });
  }, [previewOnly]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // 261224（D-03）：宿主交互面走同一份 attachEditorHostSurface，不再在 EditorTab / LakeEditor /
    // QuickNoteEditor 三处各写一遍同一批 attach（历史上已漏挂过图片预览、书签条）。
    // 这里保留 LakeEditor 独有的附件预览参数，其余共用。
    const attachment = prefs?.attachment;
    const openAttachmentDefault = (it: AttachmentPreviewItem): void => {
      if (it.ref) void native.openAttachment(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref))
        .then((r) => { if (!r.ok) setError(r.error || "打开附件失败"); })
        .catch((reason) => setError(getNativeErrorMessage(reason)));
    };
    const showInFolder = (it: AttachmentPreviewItem): void => {
      if (it.ref) void native.showAttachmentInFolder(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref))
        .catch((reason) => setError(getNativeErrorMessage(reason)));
    };
    const directOpen = attachment?.directOpen ?? isDesktop();
    const onFileCard = (src: string, name: string, size: number) => {
      const base = buildAttachmentPreviewItem(src, name, size);
      const displaySrc = (attachment?.resolveDisplayUrl && base.ref)
        ? (attachment.resolveDisplayUrl(base.ref) ?? base.src)
        : base.src;
      // 公共入口：媒体→内嵌预览；非媒体→directOpen ? 系统打开 : 信息预览层
      openAssetEntry(displaySrc, name, size, {
        openSystem: attachment?.onOpenAttachment ?? openAttachmentDefault,
        showInFolder: isDesktop() ? showInFolder : null,
        directOpen,
      });
    };

    let editor: LakeEditorInstance | null = null;
    let detachHostSurface: (() => void) | undefined;
    let disposeTocRefresh: (() => void) | null = null;
    let tocRefreshTimer: number | undefined;
    let setting = true;
    try {
      editor = createLakeDocument(host, mode, () => {
        if (!editor) return;
        const next = stripAssetAccessToken(editor.getDocument("text/lake"));
        if (!shouldAcceptEditorChange({ initializing: setting, previous: latestDocumentRef.current, next })) return;
        latestDocumentRef.current = next;
        onChangeRef.current(next);
      }, tocEnabled, noteId, scrollNode ?? undefined, prefs);
      // 可恢复图片上传：挂载时先按 journal 回填「空 src 的未完成图卡」，再交给内核渲染。
      let nextDocument = content;
      let repairedChanged = false;
      if (journalRecovery && mode === "editor") {
        const repaired = repairUploadCards(stripAssetAccessToken(content), noteId);
        if (repaired.changed) {
          nextDocument = repaired.content;
          repairedChanged = true;
        }
      }
      latestDocumentRef.current = stripAssetAccessToken(nextDocument);
      editor.setDocument("text/lake", addAssetAccessToken(nextDocument));
      if (journalRecovery && mode === "editor") resumePendingDocumentImageUploads(noteId);
      // 修复：Lake TOC 侧边栏创建时用空 toc 渲染，setDocument 后补一次数据同步。
      // 该补偿有重试定时器，必须跟随实例一起清理。
      tocRefreshTimer = window.setTimeout(() => {
        disposeTocRefresh = refreshTocSidebar(editor);
      }, 0);
      setting = false;
      // 回填了失联图片：标脏一次，让正常保存管线把修好的正文落盘（与 EditorTab 同口径）。
      if (repairedChanged) onChangeRef.current(stripAssetAccessToken(nextDocument));
      editorRef.current = editor;
      setEditorInstance(editor);
      detachHostSurface = attachEditorHostSurface({
        host,
        editor: mode === "editor" ? editor : null,
        getDocument: () => latestDocumentRef.current,
        tapToPreview: !isDesktop(),
        selectionClipboard: previewOnly ? null : { deleteSelection: () => deleteSelectionKernelFirst(editorRef.current) },
        onFileCard,
      });
      onEditorReadyRef.current?.(noteId, editor);
      setError(null);
    } catch (reason) {
      setError(getNativeErrorMessage(reason));
    }
    return () => {
      detachHostSurface?.();
      window.clearTimeout(tocRefreshTimer);
      disposeTocRefresh?.();
      onEditorReadyRef.current?.(noteId, null);
      destroyLakeEditor(editor);
      editorRef.current = null;
      setEditorInstance(null);
      host.replaceChildren();
    };
  }, [noteId, mode, previewOnly, tocEnabled, prefs?.fontSize, prefs?.showToolbar, journalRecovery, recoveryTick]);

  if (error) {
    return <div className="editor-error"><AlertCircle size={18} /><span>{error}</span></div>;
  }
  // 预览事件由 envAdapter 转发到共享控制器，UI 只由应用根挂载。
  const attachmentPrefs = prefs?.attachment;
  const openOriginalFromMenu = (it: AttachmentPreviewItem): void => {
    if (attachmentPrefs?.onOpenAttachment) attachmentPrefs.onOpenAttachment(it);
    else if (it.ref) void native.openAttachment(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref))
      .then((r) => { if (!r.ok) setError(r.error || "打开附件失败"); })
      .catch((reason) => setError(getNativeErrorMessage(reason)));
  };
  return (
    <>
      <div className={"lake-editor lake-" + mode + (hostClassName ? " " + hostClassName : "")} ref={hostRef} />
      {editorInstance && (
        <BookmarkToolbar containerRef={hostRef} editor={editorInstance} language="zh-cn" dark={kernelDark} />
      )}
      {cardMenu && (
        <CardContextMenu
          x={cardMenu.x}
          y={cardMenu.y}
          item={cardMenu.item}
          actions={{
            openOriginal: openOriginalFromMenu,
            cut: () => { cutCardElement(cardMenu.el); },
            rename: (it) => { setRenameItem({ item: it, el: cardMenu.el }); },
            saveAs: (it) => { if (it.ref) void native.saveAssetAs(it.ref.noteId, it.ref.filename, it.name, assetIpcSpace(it.ref))
              .catch((reason) => setError(getNativeErrorMessage(reason))); },
          }}
          onClose={() => setCardMenu(null)}
        />
      )}
      {renameItem && (
        <AssetRenameDialog
          initial={renameItem.item.name}
          onCancel={() => setRenameItem(null)}
          onConfirm={(newName) => {
            const picked = renameItem;
            setRenameItem(null);
            const cardData = findCardData(picked.el);
            if (cardData?.setName) { cardData.setName(newName); cardData.sync?.(true); }
          }}
        />
      )}
    </>
  );
}