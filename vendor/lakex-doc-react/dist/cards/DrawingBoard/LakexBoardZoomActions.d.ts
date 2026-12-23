import React from "react";
import { type PlaitBoard } from "@plait/core";
/**
 * 画板右上角缩放控件左侧的按钮（261222 用户点单）：
 * 「实际尺寸（1:1）」与「自适应（fitViewport）」，以及 261223 起排最左的「手形工具」。
 * 原来它们在右键菜单里；这是画板级能力（与所选元素无关）⇒ 跟 zoom 放一起。
 * 通过 portal 注入 Drawnix 的 .zoom-toolbar .stack_horizontal，用 order:-1 排在缩放前面。
 * 261223 用户：手形工具放最左侧（便宜点击）→ DOM 顺序 hand → actual → fit。
 */
interface Props {
    board: PlaitBoard | null;
    isZh: boolean;
    rootRef: React.RefObject<HTMLDivElement | null>;
}
export default function LakexBoardZoomActions({ board, isZh, rootRef }: Props): React.ReactPortal;
export {};
