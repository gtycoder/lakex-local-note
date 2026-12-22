import React from "react";
import { createPortal } from "react-dom";
import { BoardTransforms, type PlaitBoard } from "@plait/core";

/**
 * 画板右上角缩放控件左侧的两颗按钮（261222 用户点单）：
 * 「实际尺寸（1:1）」与「自适应（fitViewport）」。
 * 原来它们在右键菜单里；这是画板级能力（与所选元素无关）⇒ 跟 zoom 放一起。
 * 通过 portal 注入 Drawnix 的 .zoom-toolbar .stack_horizontal，用 order:-1 排在缩放前面。
 */
interface Props {
  board: PlaitBoard | null;
  isZh: boolean;
  rootRef: React.RefObject<HTMLDivElement | null>;
}

export default function LakexBoardZoomActions({ board, isZh, rootRef }: Props) {
  const [host, setHost] = React.useState<HTMLElement | null>(null);

  React.useEffect(() => {
    if (!board) return;
    let frame = 0;
    let stop = false;
    const find = () => {
      if (stop) return;
      const next = rootRef.current?.querySelector<HTMLElement>(".zoom-toolbar .stack_horizontal") ?? null;
      setHost((prev) => (prev === next ? prev : next));
      if (!next) frame = window.requestAnimationFrame(find);
    };
    find();
    return () => {
      stop = true;
      window.cancelAnimationFrame(frame);
    };
  }, [board, rootRef]);

  if (!board || !host) return null;

  const labels = isZh
    ? { actual: "实际尺寸", actualTitle: "实际尺寸（100%） — Cmd+0", fit: "自适应", fitTitle: "自适应 — Cmd+Shift+=" }
    : { actual: "Actual size", actualTitle: "Actual size (100%) — Cmd+0", fit: "Fit", fitTitle: "Fit to canvas — Cmd+Shift+=" };

  return createPortal(
    <>
      <button
        type="button"
        className="tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action"
        data-lakex-zoom-action="actual"
        title={labels.actualTitle}
        aria-label={labels.actualTitle}
        onClick={() => BoardTransforms.updateZoom(board, 1)}
      >
        <div className="tool-icon__icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">
            <text x="8" y="10.5" textAnchor="middle" fontSize="6.4" fontWeight="650" fill="currentColor" stroke="none">1:1</text>
          </svg>
        </div>
      </button>
      <button
        type="button"
        className="tool-icon_type_button tool-icon_size_medium tool-icon lakex-board-zoom-action"
        data-lakex-zoom-action="fit"
        title={labels.fitTitle}
        aria-label={labels.fitTitle}
        onClick={() => BoardTransforms.fitViewport(board)}
      >
        <div className="tool-icon__icon" aria-hidden="true">
          <svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 5.5V2.5H5.5M10.5 2.5H13.5V5.5M13.5 10.5V13.5H10.5M5.5 13.5H2.5V10.5" />
            <rect x="5.3" y="5.3" width="5.4" height="5.4" rx="1" strokeWidth="1.1" />
          </svg>
        </div>
      </button>
    </>,
    host,
  );
}

