/**
 * 画板右键菜单里的「思维导图」子面板。
 *
 * 一轮只做四件核心能力（外加原生节点形状与默认单根预设）：
 *   结构（9 种 plait 原生 layout）/ 分支样式（bight、polyline）/
 *   标记（优先级 1-7、进度 1-7、旗帜 1-7）/ 概要（多选 + 可多个，plait abstract）。
 * 入口全部走父菜单的 state 切换（不使用嵌套 portal，不存在重复菜单）。
 */
import React from "react";
import type { PlaitBoard } from "@plait/core";
import type { MindElement } from "@plait/mind";
interface Props {
    board: PlaitBoard;
    elements: MindElement[];
    isZh: boolean;
    onBack: () => void;
    onClose: () => void;
}
export default function LakexMindMapMenu({ board, elements, isZh, onBack, onClose }: Props): React.JSX.Element;
export {};
