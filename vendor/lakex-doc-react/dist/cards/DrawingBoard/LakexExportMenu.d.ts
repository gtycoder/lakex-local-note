import React from 'react';
import type { PlaitBoard } from '@plait/core';
interface Props {
    board: PlaitBoard | null;
    locale: 'zh-CN' | 'en-US';
    toolbarHost: HTMLElement | null;
}
/**
 * 261223：菜单以前和触发按钮一样挂在 .draw-toolbar 里（position:absolute; left:100%+8）。
 * 文档内嵌画板的 draw-toolbar 有 overflow-x:hidden / overflow-y:auto（feature.css 的限高）⇒
 * 菜单被横向裁掉看不见，还把滚动区撑出 180px 宽 / 54px 高，出现「点了没反应 + 滚动条 + 下方空白」。
 * 现在菜单 portal 到 .lakex-drawnix-core（仍在 BoardEditor host 内，boardExport 的 host 查询不受影响），
 * 以触发按钮的 rect 相对 core 定位；scroll/resize/Esc/外点收起。
 */
export default function LakexExportMenu({ board, locale, toolbarHost }: Props): React.JSX.Element;
export {};
