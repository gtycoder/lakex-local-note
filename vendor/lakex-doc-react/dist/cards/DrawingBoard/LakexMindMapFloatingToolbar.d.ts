import React from "react";
import { PlaitBoard } from "@plait/core";
/**
 * 画板思维导图的「选区悬浮条」——叠加在 Drawnix 原 .popup-toolbar 内（261222 B5 起）：
 * 原条里加 结构 / 分支 | 形状 | 文字样式 / 标记 | 概要，并保留原字号、字体色、边框、填充、更多。
 * 整条按节点文本包围盒居中浮在节点上方；T 面板（B17 起）只剩 B/I/S/U 四样式，侧边弹出。
 * 所有菜单选中元素仍靠 pointerdown 时捕获的 pinned 选区（pointerup 会清选区）。
 */
interface Props {
    board: PlaitBoard | null;
    isZh: boolean;
    dark: boolean;
    rootRef: React.RefObject<HTMLDivElement | null>;
}
/** 261222 B10：思维导图文字编辑快捷键 —— Enter 确认退出；Cmd/Ctrl+Enter 换行。 */
export declare function handleMindTextEditingEnter(board: PlaitBoard, event: KeyboardEvent): boolean;
export default function LakexMindMapFloatingToolbar({ board, isZh, dark, rootRef }: Props): React.JSX.Element;
export {};
