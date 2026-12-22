import React from "react";
import { PlaitBoard } from "@plait/core";
/**
 * 画板思维导图的「选区悬浮条」——照云端语雀的 mindmap contextual toolbar 复刻（261222 B2）：
 * 40px 高的独立白色圆角条，结构 / 分支 | 形状 | 文字样式 / 添加标记 | 添加概要。
 * 不挂在 Drawnix 的 .popup-toolbar 里（那条 bar 太长、会被左侧工具条盖住），
 * 自己按节点 DOM 的包围盒居中浮在节点上方。选择导图时隐藏 Drawnix 的通用条。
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
