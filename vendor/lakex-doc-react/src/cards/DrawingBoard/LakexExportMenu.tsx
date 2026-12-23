import React from 'react';
import { createPortal } from 'react-dom';
import { saveAsPng, saveAsSvg } from 'lakex-drawnix';
import type { PlaitBoard } from '@plait/core';

interface Props {
  board: PlaitBoard | null;
  locale: 'zh-CN' | 'en-US';
  toolbarHost: HTMLElement | null;
}

const ExportIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3v11m0 0 4-4m-4 4-4-4M5 16v4h14v-4" />
  </svg>
);

/**
 * 261223：菜单以前和触发按钮一样挂在 .draw-toolbar 里（position:absolute; left:100%+8）。
 * 文档内嵌画板的 draw-toolbar 有 overflow-x:hidden / overflow-y:auto（feature.css 的限高）⇒
 * 菜单被横向裁掉看不见，还把滚动区撑出 180px 宽 / 54px 高，出现「点了没反应 + 滚动条 + 下方空白」。
 * 现在菜单 portal 到 .lakex-drawnix-core（仍在 BoardEditor host 内，boardExport 的 host 查询不受影响），
 * 以触发按钮的 rect 相对 core 定位；scroll/resize/Esc/外点收起。
 */
export default function LakexExportMenu({ board, locale, toolbarHost }: Props) {
  const [open, setOpen] = React.useState(false);
  const [menuPosition, setMenuPosition] = React.useState<{ left: number; top: number } | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const labels = locale === 'zh-CN'
    ? { export: '导出', svg: '导出 SVG', png: '导出 PNG' }
    : { export: 'Export', svg: 'Export SVG', png: 'Export PNG' };
  const portalHost = toolbarHost?.closest<HTMLElement>('.lakex-drawnix-core') ?? null;

  React.useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (menuRef.current?.contains(target) || triggerRef.current?.contains(target))) return;
      setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const closeOnViewportChange = () => setOpen(false);
    document.addEventListener('pointerdown', closeOnOutside, true);
    document.addEventListener('keydown', closeOnEscape, true);
    window.addEventListener('resize', closeOnViewportChange);
    window.addEventListener('scroll', closeOnViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside, true);
      document.removeEventListener('keydown', closeOnEscape, true);
      window.removeEventListener('resize', closeOnViewportChange);
      window.removeEventListener('scroll', closeOnViewportChange, true);
    };
  }, [open]);

  // 卡片较矮时菜单会越过 .lakex-drawnix-core 下沿（core 是 overflow:hidden）——量完高度后上推夹住。
  React.useLayoutEffect(() => {
    if (!open || !menuPosition) return;
    const menu = menuRef.current;
    const host = portalHost;
    if (!menu || !host) return;
    const hostRect = host.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    if (menuRect.bottom > hostRect.bottom - 4) {
      const top = Math.max(4, hostRect.bottom - 4 - menuRect.height - hostRect.top);
      if (top !== menuPosition.top) setMenuPosition({ ...menuPosition, top });
    }
  }, [open, menuPosition, portalHost]);

  const openMenu = () => {
    const trigger = triggerRef.current;
    if (!portalHost || !trigger) return;
    const triggerRect = trigger.getBoundingClientRect();
    const hostRect = portalHost.getBoundingClientRect();
    setMenuPosition({
      left: triggerRect.right - hostRect.left + 8,
      top: Math.max(4, triggerRect.top - hostRect.top),
    });
    setOpen(true);
  };

  const runExport = (action: (target: PlaitBoard) => void | Promise<void>) => {
    if (!board) return;
    setOpen(false);
    void action(board);
  };

  if (!toolbarHost) return null;

  const triggerNode = (
    <div className="lakex-drawnix-export" data-lakex-export-menu>
      <button
        ref={triggerRef}
        type="button"
        className="lakex-drawnix-export__trigger"
        title={labels.export}
        aria-label={labels.export}
        aria-expanded={open}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => {
          if (open) setOpen(false);
          else openMenu();
        }}
      >
        <ExportIcon />
      </button>
    </div>
  );

  return (
    <>
      {createPortal(triggerNode, toolbarHost)}
      {open && menuPosition && portalHost
        ? createPortal(
            <div
              ref={menuRef}
              className="lakex-drawnix-export__menu lakex-drawnix-export__menu--floating"
              role="menu"
              style={{ left: menuPosition.left, top: menuPosition.top }}
            >
              <button type="button" role="menuitem" onClick={() => runExport(saveAsSvg)}>
                {labels.svg}
              </button>
              <button type="button" role="menuitem" onClick={() => runExport(saveAsPng)}>
                {labels.png}
              </button>
            </div>,
            portalHost,
          )
        : null}
    </>
  );
}
