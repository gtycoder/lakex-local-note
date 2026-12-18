/**
 * 编辑器宿主共用右键菜单层（文字菜单 + 卡片菜单 + 附件重命名弹窗）。
 *
 * 桌面文档 EditorTab 与桌面小记 QuickNoteEditor 共用同一份（261218：此前小记完全没接 ⇒
 * 编辑时右键只有浏览器默认行为）。菜单组件与动作含义沿用 EditorTab 原实现；卡片 ref 现在来自
 * core parseLocalAssetUrl（带 space/staging），所以复制/路径/打开/另存都按资产空间寻址。
 */
import { useCallback, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { native } from "../../lib/native";
import { reportNativeActionError } from "../../lib/nativeErrors";
import { assetIpcSpace } from "../../core/assetUrl.js";
import { findCardData, resolveCardAsset, type AttachmentPreviewItem } from "../attachment/attachmentPreviewController";
import { AssetRenameDialog } from "./AssetRenameDialog";
import { CardContextMenu, TextContextMenu, cutCardElement } from "./CardContextMenu";

interface CardMenuState { x: number; y: number; item: AttachmentPreviewItem; el: HTMLElement; }
interface TextMenuState { x: number; y: number; }
interface RenameState { item: AttachmentPreviewItem; el: HTMLElement; }

export interface EditorContextMenuOptions {
  /** 拿不到 cardData.setName 时的兜底：native.renameAssetDisplay 成功后让宿主重载正文（文档 EditorTab 传 onReloadNote）。 */
  onReloadAfterRename?: () => void;
}

export interface EditorContextMenuApi {
  onContextMenu(event: ReactMouseEvent<HTMLElement>): void;
  /** 菜单/重命名弹窗节点；宿主挂在编辑器根节点同层即可（Menu 自身 portal 到 body）。 */
  menu: ReactNode;
}

export function useEditorContextMenu(options: EditorContextMenuOptions = {}): EditorContextMenuApi {
  const [cardMenu, setCardMenu] = useState<CardMenuState | null>(null);
  const [textMenu, setTextMenu] = useState<TextMenuState | null>(null);
  const [renameItem, setRenameItem] = useState<RenameState | null>(null);

  /** 与 EditorTab 原实现同款分派：卡片目标 → CardContextMenu；其它 → TextContextMenu（并阻止浏览器默认菜单）。 */
  const onContextMenu = useCallback((event: ReactMouseEvent<HTMLElement>): void => {
    event.preventDefault();
    const target = event.target as HTMLElement;
    const item = resolveCardAsset(target);
    const card = target.closest("ne-card") as HTMLElement | null;
    if (item && card) { setTextMenu(null); setCardMenu({ x: event.clientX, y: event.clientY, item, el: card }); return; }
    setCardMenu(null);
    setTextMenu({ x: event.clientX, y: event.clientY });
  }, []);

  const menu: ReactNode = (
    <>
      {cardMenu && (
        <CardContextMenu
          x={cardMenu.x}
          y={cardMenu.y}
          item={cardMenu.item}
          actions={{
            openOriginal: (it) => { if (it.ref) void native.openAttachment(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("打开附件", error)); },
            showInFolder: (it) => { if (it.ref) void native.showAttachmentInFolder(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("在文件夹中显示附件", error)); },
            cut: () => { cutCardElement(cardMenu.el); },
            rename: (it) => { setRenameItem({ item: it, el: cardMenu.el }); },
            copyImage: (it) => { if (it.ref) void native.copyAssetImage(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("复制图片", error)); },
            copyPath: (it) => { if (it.ref) void native.copyAssetPath(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("复制资源路径", error)); },
            saveAs: (it) => { if (it.ref) void native.saveAssetAs(it.ref.noteId, it.ref.filename, it.name, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("另存资源", error)); },
          }}
          onClose={() => setCardMenu(null)}
        />
      )}
      {textMenu && <TextContextMenu x={textMenu.x} y={textMenu.y} onClose={() => setTextMenu(null)} />}
      {renameItem && (
        <AssetRenameDialog
          initial={renameItem.item.name}
          onCancel={() => setRenameItem(null)}
          onConfirm={(newName) => {
            const picked = renameItem;
            setRenameItem(null);
            // 首选 lakex cardData.setName + sync(true)：原地改卡片名并写回编辑器文档（getDocument 可见），
            // 不调 setDocument → 不重渲染整篇 → 没有白屏。
            const cardData = findCardData(picked.el);
            if (cardData?.setName) { cardData.setName(newName); cardData.sync?.(true); return; }
            // 极小兜底：拿不到 cardData（lakex 内部结构变动）时走主进程改文档，再重载该 tab。
            // 小记没有 onReloadAfterRename（文档 renameAssetDisplay 只管 note-assets）⇒ 该兜底不适用。
            const item = picked.item;
            if (!item.ref || !options.onReloadAfterRename) return;
            void native.renameAssetDisplay(item.ref.noteId, item.ref.filename, newName)
              .then((res) => { if (res.ok) options.onReloadAfterRename?.(); })
              .catch(() => undefined);
          }}
        />
      )}
    </>
  );

  return { onContextMenu, menu };
}
