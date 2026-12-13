/**
 * 桌面一级导航的单一来源（261213 活动轨改版）。
 *
 * 入口 = 左侧常驻活动轨（DesktopActivityRail）；顶栏左侧只显示「当前空间」不再带菜单。
 * ⌘1–5 → 空间的映射也在这里（useDesktopLifecycle 只 import 它注册 keydown，轨只显示提示）。
 * 可关闭空间（AI 写作 / 日记）由 spaceVisibility 的判据过滤，不在这里另立名单。
 * 轨上元素顺序 = 设备本地自定义（lib/railOrderStore + 本文件的 normalize/move 纯函数）。
 */
import { Feather, Files, NotebookPen, Paperclip, Settings, Sparkles, Tag, Trash } from "lucide-react";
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

/** 一级空间（活动轨默认上组）：顺序 = ⌘1–5；可关闭的两项（AI 写作 / 日记）排最后。 */
export const DESKTOP_PRIMARY_NAV: readonly DesktopPrimaryNavItem[] = [
  { id: "library", label: "知识库", Icon: Files, hint: "⌘1" },
  { id: "quick-notes", label: "小记", Icon: Feather, hint: "⌘2" },
  { id: "tags", label: "标签", Icon: Tag, hint: "⌘3" },
  { id: "ai-writing", label: "AI 写作", Icon: Sparkles, hint: "⌘4" },
  { id: "diary", label: "日记", Icon: NotebookPen, hint: "⌘5" },
];

/** 工作空间（活动轨默认下组）：回收站 / 资源；偏好设置默认贴最后。 */
export const DESKTOP_TOOL_NAV: readonly DesktopNavItem[] = [
  { id: "trash", label: "回收站", Icon: Trash },
  { id: "resources", label: "资源", Icon: Paperclip },
];

/** 活动轨上的伪空间项（不是 DesktopWorkspace，只用于排序/渲染）。 */
export type DesktopRailItemId = DesktopWorkspace | "settings";
export interface DesktopRailItemMeta {
  id: DesktopRailItemId;
  label: string;
  Icon: typeof Files;
  hint?: string;
}

export const DESKTOP_SETTINGS_NAV: DesktopRailItemMeta = { id: "settings", label: "偏好设置", Icon: Settings };

/** 活动轨的全部元素（含设置）；默认顺序 = 五个一级空间 → 回收站 → 资源 → 设置。 */
export const DESKTOP_RAIL_ITEMS: readonly DesktopRailItemMeta[] = [
  ...DESKTOP_PRIMARY_NAV,
  ...DESKTOP_TOOL_NAV,
  DESKTOP_SETTINGS_NAV,
];

export const DEFAULT_RAIL_ORDER: readonly DesktopRailItemId[] = DESKTOP_RAIL_ITEMS.map((item) => item.id);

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

/** 按 id 取活动轨元素元信息（含 settings）；未知 id 返回 null。 */
export function railItemMeta(id: DesktopRailItemId): DesktopRailItemMeta | null {
  return DESKTOP_RAIL_ITEMS.find((item) => item.id === id) ?? null;
}

/**
 * 规范化设备本地保存的顺序：未知 id 丢弃、重复去掉、缺失的按默认顺序追加。
 * 非数组 / 全非法 ⇒ 返回默认顺序（fail-open：入口永远完整，不会因坏值少一个空间）。
 */
export function normalizeRailOrder(raw: unknown): DesktopRailItemId[] {
  const known = new Set<DesktopRailItemId>(DEFAULT_RAIL_ORDER);
  const seen = new Set<DesktopRailItemId>();
  const order: DesktopRailItemId[] = [];
  if (Array.isArray(raw)) {
    for (const value of raw) {
      if (typeof value !== "string") continue;
      const id = value as DesktopRailItemId;
      if (!known.has(id) || seen.has(id)) continue;
      seen.add(id);
      order.push(id);
    }
  }
  for (const id of DEFAULT_RAIL_ORDER) {
    if (!seen.has(id)) order.push(id);
  }
  return order;
}

/** 把 fromId 移到 insertBeforeId 之前（null = 移到末尾）；不改入参，返回新数组。 */
export function moveRailItem(order: readonly DesktopRailItemId[], fromId: DesktopRailItemId, insertBeforeId: DesktopRailItemId | null): DesktopRailItemId[] {
  if (!order.includes(fromId)) return [...order];
  const next = order.filter((id) => id !== fromId);
  const index = insertBeforeId ? next.indexOf(insertBeforeId) : next.length;
  next.splice(index < 0 ? next.length : index, 0, fromId);
  return next;
}
