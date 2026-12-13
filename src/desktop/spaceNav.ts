/**
 * 桌面一级导航的单一来源（261213 活动轨改版）。
 *
 * 入口 = 左侧常驻活动轨（DesktopActivityRail）；顶栏左侧只显示「当前空间」不再带菜单。
 * ⌘1–5 → 空间的映射也在这里（useDesktopLifecycle 只 import 它注册 keydown，轨只显示提示）。
 * 可关闭空间（AI 写作 / 日记）由 spaceVisibility 的判据过滤，不在这里另立名单。
 */
import { Feather, Files, NotebookPen, Paperclip, Sparkles, Tag, Trash } from "lucide-react";
import type { DesktopWorkspace } from "./desktopTypes";
import type { DesktopPrimarySpace } from "./spaceVisibility";

export interface DesktopNavItem {
  id: DesktopWorkspace;
  label: string;
  Icon: typeof Files;
  /** ⌘ 快捷键提示（只有一级空间有；工作空间/设置不参与快捷键）。 */
  hint?: string;
}

/** 一级空间条目：id 收窄到 DesktopPrimarySpace，隐藏空间过滤时可直接喂 isVisible()。 */
export type DesktopPrimaryNavItem = DesktopNavItem & { id: DesktopPrimarySpace };

/** 一级空间（轨上组）：顺序 = ⌘1–5；可关闭的两项（AI 写作 / 日记）排最后。 */
export const DESKTOP_PRIMARY_NAV: readonly DesktopPrimaryNavItem[] = [
  { id: "library", label: "知识库", Icon: Files, hint: "⌘1" },
  { id: "quick-notes", label: "小记", Icon: Feather, hint: "⌘2" },
  { id: "tags", label: "标签", Icon: Tag, hint: "⌘3" },
  { id: "ai-writing", label: "AI 写作", Icon: Sparkles, hint: "⌘4" },
  { id: "diary", label: "日记", Icon: NotebookPen, hint: "⌘5" },
];

/** 工作空间（轨下组）：回收站 / 资源；偏好设置单独贴最底。 */
export const DESKTOP_TOOL_NAV: readonly DesktopNavItem[] = [
  { id: "trash", label: "回收站", Icon: Trash },
  { id: "resources", label: "资源", Icon: Paperclip },
];

/** ⌘1–5 → 一级空间（单一来源；用户 261114 定稿「可关闭的两项排最后，关掉后 1–3 连续」）。 */
export const DESKTOP_SPACE_SHORTCUTS: Readonly<Record<string, DesktopPrimarySpace>> = {
  "1": "library",
  "2": "quick-notes",
  "3": "tags",
  "4": "ai-writing",
  "5": "diary",
};

const NAV_ITEMS: readonly DesktopNavItem[] = [...DESKTOP_PRIMARY_NAV, ...DESKTOP_TOOL_NAV];

/** 按 id 取导航元信息（顶栏「当前空间」、轨按钮共用）；未知 id 回落知识库。 */
export function desktopNavItem(id: DesktopWorkspace): DesktopNavItem {
  return NAV_ITEMS.find((item) => item.id === id) ?? DESKTOP_PRIMARY_NAV[0];
}
