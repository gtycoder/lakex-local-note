import React from "react";
import type { PlaitBoard } from "@plait/core";
/**
 * 画板思维导图的「悬浮条」：挂在 Drawnix 选区情景工具条（.popup-toolbar）上。
 *
 * 只有选区全是思维导图节点时才出现：结构 / 分支 / 形状 / 标记 / 添加概要。
 * 点某项 → 在按钮下方开同一个 LakexMindMapMenu（直接进对应子面板）；右键菜单不再承载导图专属功能。
 * 选区会因菜单 pointerdown/up 被清空 ⇒ pointerdown 时捕获并 pin 选区。
 */
interface Props {
    board: PlaitBoard | null;
    isZh: boolean;
    dark: boolean;
    rootRef: React.RefObject<HTMLDivElement | null>;
}
export default function LakexMindMapFloatingToolbar({ board, isZh, dark, rootRef }: Props): React.JSX.Element;
export {};
