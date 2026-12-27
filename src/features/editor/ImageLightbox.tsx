/**
 * 图片放大预览 Lightbox（共享组件：桌面 + 移动端复用）。
 * - 订阅 imagePreview 控制器，有状态才渲染（portal 到 body）。
 * - 交互：滚轮缩放（以光标为中心）、拖拽平移（缩放 >1 时）、←/→ 画廊切换、
 *   Esc / 点击背景 / 关闭按钮退出；右上角缩放与重置按钮。
 * - 图片用 <img src> 直接渲染（桌面/移动端统一 canonical URL）。
 * - 原图档位（用户裁决 Q02）：调用方可以给原图 src（PreviewImage.originalSrc）。打开时**先渲染
 *   档位图**（通常已在列表缓存里，首帧即出），在隐藏的 Image 里预加载原图，加载完成再替换 ——
 *   既不白屏、也不让用户停在糊图；原图失败（权限/文件缺失/网络）保持档位图，不报错。
 *   只传 src 的旧调用点行为完全不变。
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { lockPageScroll } from "../../lib/pageScrollLock";
import { dismissImmersivePreview } from "../../lib/immersivePreview";
import { applyBackgroundInert } from "../../lib/backgroundInert";
import { restoreFocus } from "../../lib/focusRestore";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Maximize2, Minus, Plus, X } from "lucide-react";
import { closeImagePreview, getPreviewActions, navigateImagePreview, subscribeImagePreview, type ImagePreviewState, type PreviewImage } from "./imagePreview";
import { createLongPressTimer } from "../../lib/longPressTimer";
import { assetIpcSpace, parseLocalAssetUrl } from "../../core/assetUrl";
import { isDesktop, native } from "../../lib/native";
import { reportNativeActionError } from "../../lib/nativeErrors";
import { buildAttachmentPreviewItem, type AttachmentPreviewItem } from "../attachment/attachmentPreviewController";
import { CardContextMenu } from "./CardContextMenu";

const MIN_SCALE = 0.25;
const MAX_SCALE = 8;
const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** 当前预览图的本地资产身份（右键菜单的复制路径 / 打开位置 / 另存为等动作都要用 ref）。
 *  优先原图 URL：显示 URL 可能带缩略档，但两者 parse 回同一 noteId/filename；非本地资产返回 null。 */
function previewMenuItem(image: PreviewImage | undefined): AttachmentPreviewItem | null {
  if (!image) return null;
  const source = image.originalSrc || image.src;
  const ref = parseLocalAssetUrl(source) ?? parseLocalAssetUrl(image.src);
  if (!ref) return null;
  const built = buildAttachmentPreviewItem(source, ref.filename, image.size ?? 0, "image");
  return { ...built, ref, kind: "image" };
}

export function ImageLightbox() {
  const [state, setState] = useState<ImagePreviewState | null>(null);
  // 缩放/平移（每次切换图片或打开时重置）
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; panX: number; panY: number; moved: boolean } | null>(null);
  const wheelLockRef = useRef(false);
  /** 已预加载完成的原图（按画廊索引记录）：就绪后替换档位图，切换图片/关闭即失效。 */
  const [originalReady, setOriginalReady] = useState<{ index: number; src: string } | null>(null);
  /** 长按动作菜单（261124 用户点单）：仅在有注册动作的端（移动）出现；锚点 = 按下点。 */
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  /** 桌面右键菜单（261221）：与文档图片右键同一份 CardContextMenu / 同一组动作。 */
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lightboxRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const open = state !== null;

  useEffect(() => subscribeImagePreview((s) => {
    setState(s);
    setScale(1);
    setPan({ x: 0, y: 0 });
  }), []);

  const resetView = useCallback(() => { setScale(1); setPan({ x: 0, y: 0 }); }, []);

  // 原图档位（Q02）：档位图先上屏，原图在后台预加载，完成后再替换。
  // 不阻塞打开、失败静默保持档位图；切换画廊时用 index 对齐，避免把上一张的原图错配到当前张。
  useEffect(() => {
    if (!state) return;
    const { index, images } = state;
    const image = images[index];
    const original = typeof image?.originalSrc === "string" ? image.originalSrc : "";
    if (!original || original === image.src) return;
    let alive = true;
    const preload = new Image();
    preload.onload = () => { if (alive) setOriginalReady({ index, src: original }); };
    preload.onerror = () => { /* 原图取不到（权限/文件缺失/弱网）：保持档位图，不打扰用户 */ };
    preload.src = original;
    return () => {
      alive = false;
      preload.onload = null;
      preload.onerror = null;
    };
  }, [state]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // 右键菜单开着时 Esc 先收菜单（停在预览里），再 Esc 才退出预览。
      if (e.key === "Escape" && contextMenu) { e.preventDefault(); e.stopImmediatePropagation(); setContextMenu(null); return; }
      if (e.key === "Escape" && dismissImmersivePreview()) { e.preventDefault(); e.stopImmediatePropagation(); }
      // 261227 M-06：焦点圈闭在 Lightbox 内（Tab / Shift+Tab 首尾循环）。
      else if (e.key === "Tab") {
        const dialog = lightboxRef.current;
        if (!dialog) return;
        const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.hasAttribute("disabled"));
        if (items.length === 0) { e.preventDefault(); dialog.focus(); return; }
        const active = document.activeElement as HTMLElement | null;
        const index = active ? items.indexOf(active) : -1;
        if (index < 0) { e.preventDefault(); (e.shiftKey ? items[items.length - 1] : items[0]).focus(); }
        else if (e.shiftKey && index === 0) { e.preventDefault(); items[items.length - 1].focus(); }
        else if (!e.shiftKey && index === items.length - 1) { e.preventDefault(); items[0].focus(); }
      }
      else if (e.key === "ArrowLeft") navigateImagePreview(-1);
      else if (e.key === "ArrowRight") navigateImagePreview(1);
      else if (e.key === "=" || e.key === "+") setScale((s) => Math.min(MAX_SCALE, s * 1.25));
      else if (e.key === "-") setScale((s) => Math.max(MIN_SCALE, s / 1.25));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, contextMenu]);

  // 切换图片 / 关闭预览后，右键菜单不得留在上一张图上。
  useEffect(() => { setContextMenu(null); }, [state]);

  useEffect(() => {
    if (!open) return;
    return lockPageScroll();
  }, [open]);

  // 261227 M-06：首焦点（关闭按钮）+ 背景 inert；关闭/卸载时恢复触发元素焦点（触发器已被卸载则退到 main）。
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restoreInert = applyBackgroundInert(lightboxRef.current);
    const first = closeButtonRef.current ?? lightboxRef.current;
    first?.focus({ preventScroll: true });
    return () => {
      restoreInert();
      restoreFocus(previous);
    };
  }, [open]);

  // 长按出动作菜单（261124 用户点单「点图片预览之后长按触发菜单」）：按住 450ms（计时核心 = lib/longPressTimer，
  // 全仓唯一实现；移动阈值 10px 判给滚动/拖拽）。触发后**吞掉随后的 click**（否则误触发点图重置缩放/背景关闭）。
  // 无注册动作的端（桌面）不启动，既有交互完全不变。
  useEffect(() => {
    if (!state || getPreviewActions().length === 0) return;
    const el = stageRef.current;
    if (!el) return;
    setMenu(null);
    const timer = createLongPressTimer({
      ms: 450,
      moveCancelPx: 10,
      onFire: (point) => setMenu({ x: point.clientX, y: point.clientY }),
      feedback: () => { try { navigator.vibrate?.(12); } catch { /* 不支持则静默 */ } },
    });
    const onTouchStart = (e: TouchEvent) => { const t = e.touches[0]; if (t) timer.start({ clientX: t.clientX, clientY: t.clientY }, e.target); };
    const onTouchMove = (e: TouchEvent) => { const t = e.touches[0]; if (t) timer.move({ clientX: t.clientX, clientY: t.clientY }); };
    const onTouchEnd = () => timer.end();
    const onTouchCancel = () => timer.cancel();
    const onClickCapture = (e: MouseEvent) => { if (timer.consumeClickSuppression()) { e.stopPropagation(); e.preventDefault(); } };
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: true });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchCancel);
    el.addEventListener("click", onClickCapture, true);
    return () => {
      timer.dispose();
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchCancel);
      el.removeEventListener("click", onClickCapture, true);
    };
  }, [state]);

  if (!state) return null;
  const image = state.images[state.index];
  const contextItem = previewMenuItem(image);
  const showDesktopActions = isDesktop();
  /** 当前图片原图地址（同 src 时不预加载）。*/
  const originalSrc = typeof image.originalSrc === "string" && image.originalSrc !== image.src ? image.originalSrc : null;
  /** 当前展示的 src：只接受**同一张图、同一 index、同一原图 URL** 的"已就绪"记录。
   *  261221 修：原图就绪状态只比 index，换一篇预览（同一个 index 0）时会沿用上一篇的旧图；
   *  既有原图而新图只有档位图时更会一直错图。必须连原图 URL 一起比，不能让旧 index 命中。 */
  const shownSrc = originalReady && originalReady.index === state.index && originalReady.src === originalSrc ? originalReady.src : image.src;

  const onWheel = (e: React.WheelEvent) => {
    if (wheelLockRef.current) return;
    wheelLockRef.current = true;
    setTimeout(() => { wheelLockRef.current = false; }, 40);
    // 以光标为缩放中心：先按比例平移再缩放（保持光标下像素不动）
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left - rect.width / 2) / rect.width;
    const py = (e.clientY - rect.top - rect.height / 2) / rect.height;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setScale((prev) => {
      const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, prev * factor));
      setPan((p) => ({ x: p.x - px * rect.width * (next - prev), y: p.y - py * rect.height * (next - prev) }));
      return next;
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || scale <= 1) return; // 未缩放 / 非左键不拖拽（右键要留给菜单）
    dragRef.current = { startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y, moved: false };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;
    setPan({ x: d.panX + dx, y: d.panY + dy });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.moved) e.stopPropagation(); // 拖拽过不触发背景关闭
  };

  const imgStyle: React.CSSProperties = {
    transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
    maxWidth: "92vw",
    maxHeight: "88vh",
    objectFit: "contain",
    cursor: scale > 1 ? "grab" : "zoom-out",
    userSelect: "none",
  };

  const onImageContextMenu = (e: ReactMouseEvent<HTMLImageElement>) => {
    if (!contextItem) return; // 外链 / data URL：交回系统默认菜单
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  return createPortal(
    <div className="image-lightbox" role="dialog" aria-modal="true" aria-label="图片预览" tabIndex={-1} ref={lightboxRef}
      onClick={(e) => {
        // 点击非图片/非工具栏位置 → 关闭预览（模糊背景区域即关闭热区）
        const t = e.target as HTMLElement | null;
        if (!t || typeof t.closest !== "function") return;
        if (t.closest(".image-lightbox__toolbar") || t.closest("img") || t.closest("[data-context-menu]")) return;
        closeImagePreview();
      }}
      onWheel={onWheel}>
      <div ref={stageRef} className={"image-lightbox__stage" + (scale > 1 ? " is-zoomed" : "")} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
        <img src={shownSrc} alt="" draggable={false} style={imgStyle} onContextMenu={onImageContextMenu}
          onClick={() => { if (scale > 1) resetView(); }} />
      </div>
      <div className="image-lightbox__toolbar">
        <button className="image-lightbox__btn" onClick={() => navigateImagePreview(-1)} disabled={state.index <= 0} aria-label="上一张"><ChevronLeft size={20} /></button>
        <span className="image-lightbox__count">{state.index + 1} / {state.images.length}</span>
        <button className="image-lightbox__btn" onClick={() => navigateImagePreview(1)} disabled={state.index >= state.images.length - 1} aria-label="下一张"><ChevronRight size={20} /></button>
        <span className="image-lightbox__divider" />
        <button className="image-lightbox__btn" onClick={() => setScale((s) => Math.min(MAX_SCALE, s * 1.25))} aria-label="放大"><Plus size={18} /></button>
        <button className="image-lightbox__btn" onClick={() => setScale((s) => Math.max(MIN_SCALE, s / 1.25))} aria-label="缩小"><Minus size={18} /></button>
        <button className="image-lightbox__btn" onClick={resetView} aria-label="重置"><Maximize2 size={16} /></button>
        <span className="image-lightbox__divider" />
        <button ref={closeButtonRef} className="image-lightbox__btn image-lightbox__close" onClick={closeImagePreview} aria-label="关闭"><X size={20} /></button>
      </div>
      {contextMenu && contextItem && (
        <>
          <div className="image-lightbox__menu-scrim" onClick={(e) => { e.stopPropagation(); setContextMenu(null); }} />
          <CardContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            item={contextItem}
            container={lightboxRef.current}
            onClose={() => setContextMenu(null)}
            actions={{
              openOriginal: (it) => { if (it.ref) void native.openAttachment(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("打开附件", error)); },
              // 移动 bridge 只实现 openAttachment/saveAssetAs：复制/路径/文件夹是桌面专属动作，
              // 不能把不存在的桥方法暴露给移动端（调用即 TypeError）。
              ...(showDesktopActions ? {
                showInFolder: (it) => { if (it.ref) void native.showAttachmentInFolder(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("在文件夹中显示附件", error)); },
                copyImage: (it) => { if (it.ref) void native.copyAssetImage(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("复制图片", error)); },
                copyPath: (it) => { if (it.ref) void native.copyAssetPath(it.ref.noteId, it.ref.filename, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("复制资源路径", error)); },
              } : {}),
              saveAs: (it) => { if (it.ref) void native.saveAssetAs(it.ref.noteId, it.ref.filename, it.name, assetIpcSpace(it.ref)).catch((error) => reportNativeActionError("另存资源", error)); },
            }}
          />
        </>
      )}
      {menu && getPreviewActions().length > 0 && (
        <>
          {/* 菜单遮罩：只关菜单、不吃预览的背景关闭（stopPropagation）。 */}
          <div className="image-lightbox__menu-scrim" onClick={(e) => { e.stopPropagation(); setMenu(null); }} />
          <div
            className="image-lightbox__menu"
            role="menu"
            aria-label="图片操作"
            style={{ left: Math.max(8, Math.min(menu.x - 80, window.innerWidth - 176)), top: Math.max(8, Math.min(menu.y, window.innerHeight - 176)) }}
            onClick={(e) => e.stopPropagation()}
          >
            {getPreviewActions().map((action) => (
              <button key={action.id} className="image-lightbox__menu-item" role="menuitem" onClick={() => { setMenu(null); void action.run(image); }}>{action.label}</button>
            ))}
            <button className="image-lightbox__menu-item image-lightbox__menu-item--cancel" role="menuitem" onClick={() => setMenu(null)}>取消</button>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
