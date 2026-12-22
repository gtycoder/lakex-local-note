import React from 'react';
import type { HeadingConfig } from '../lakex/types';
import { BlockMenuAction } from '../BlockContextMenu';
export interface BlockHoverHandleProps {
    containerRef: React.RefObject<HTMLElement | null>;
    editor: any;
    language?: 'zh-cn' | 'en-us';
    /** 暗黑模式：true 时手柄使用暗色配色 */
    dark?: boolean;
    /** 块操作回调（右键菜单动作触发时调用），透传给 BlockContextMenu */
    onBlockAction?: (action: BlockMenuAction, data: {
        blockElement: HTMLElement;
        blockType: string;
        payload?: string;
    }) => void;
    /** 标题配置（anchor / folding）。标题块左侧会渲染锚点/折叠按钮，
     *  手柄需按开启数量左移：0 个开启→不偏移，1 个→20px，2 个→40px */
    heading?: HeadingConfig;
}
export declare const HOVER_POINTER_SETTLE_MS = 150;
export declare const HOVER_SCROLL_SETTLE_MS = 350;
/** 表格整块的块句柄上移量（261221 用户对照云端）：
 *  表格行号加号常驻在首行左侧；句柄若与 blockRect.top 齐平会和它叠在同一处。
 *  云端语雀把整表句柄放在表格左上斜上方（底边贴表格上缘）⇒ 上移 16px 就错开，不抢。
 *  只改 NE-TABLE-HOLE，不改正文/标题的既有定位。261222 用户「有点远，近一点」：24→16。 */
export declare const TABLE_HANDLE_TOP_OFFSET = 16;
export declare const BlockHoverHandle: React.ForwardRefExoticComponent<BlockHoverHandleProps & React.RefAttributes<HTMLDivElement>>;
export default BlockHoverHandle;
