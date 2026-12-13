/**
 * 桌面一级导航的单一来源（261213 活动轨改版）。
 *
 * 入口 = 左侧常驻活动轨（DesktopActivityRail）；顶栏左侧只显示「当前空间」不再带菜单。
 * ⌘1–5 → 空间的映射也在这里（useDesktopLifecycle 只 import 它注册 keydown，轨只显示提示）。
 * 可关闭空间（AI 写作 / 日记）由 spaceVisibility 的判据过滤，不在这里另立名单。
 *
 * 轨**分上下两区**（261213 用户定稿）：上区默认五个一级空间、下区默认回收站/资源/偏好设置；
 * 两区都贴各自边（上区顶部、下区底部），元素顺序**设备本地自定义**，且**可跨区拖动交换**。
 * 判据/归一化 = 本文件的 DEFAULT_RAIL_ZONES / normalizeRailZones / moveRailItemInZones。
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

/** 一级空间（活动轨默认上区）：顺序 = ⌘1–5；可关闭的两项（AI 写作 / 日记）排最后。 */
export const DESKTOP_PRIMARY_NAV: readonly DesktopPrimaryNavItem[] = [
  { id: "library", label: "知识库", Icon: Files, hint: "⌘1" },
  { id: "quick-notes", label: "小记", Icon: Feather, hint: "⌘2" },
  { id: "tags", label: "标签", Icon: Tag, hint: "⌘3" },
  { id: "ai-writing", label: "AI 写作", Icon: Sparkles, hint: "⌘4" },
  { id: "diary", label: "日记", Icon: NotebookPen, hint: "⌘5" },
];

/** 工作空间（活动轨默认下区）：回收站 / 资源；偏好设置默认贴最后。 */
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

export const DESKTOP_RAIL_ITEMS: readonly DesktopRailItemMeta[] = [
  ...DESKTOP_PRIMARY_NAV,
  ...DESKTOP_TOOL_NAV,
  DESKTOP_SETTINGS_NAV,
];

/** 活动轨的两个区（上区贴顶、下区贴底）；元素可跨区移动。 */
export type DesktopRailZone = "top" | "bottom";
export interface DesktopRailZones {
  top: DesktopRailItemId[];
  bottom: DesktopRailItemId[];
}

/** 默认：上区 = 五个一级空间；下区 = 设置 / 回收站 / 资源（用户 261213 定稿）。 */
export const DEFAULT_RAIL_ZONES: DesktopRailZones = {
  top: DESKTOP_PRIMARY_NAV.map((item) => item.id),
  bottom: [DESKTOP_SETTINGS_NAV.id, ...DESKTOP_TOOL_NAV.map((item) => item.id)],
};

/** 默认平铺顺序（上区 → 下区；兼容/展示用）。 */
export const DEFAULT_RAIL_ORDER: readonly DesktopRailItemId[] = [...DEFAULT_RAIL_ZONES.top, ...DEFAULT_RAIL_ZONES.bottom];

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

function collectRailIds(raw: unknown, into: DesktopRailItemId[], seen: Set<DesktopRailItemId>, known: Set<DesktopRailItemId>): void {
  if (!Array.isArray(raw)) return;
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const id = value as DesktopRailItemId;
    if (!known.has(id) || seen.has(id)) continue;
    seen.add(id);
    into.push(id);
  }
}

/**
 * 规范化设备本地保存的两区顺序：
 *  · 未知 id 丢弃、重复去掉；缺的按**默认分区**补回（上区默认 5 个空间、下区默认工具+设置）；
 *  · 兼容旧值（单数组）：按默认上区长度切成两段 = 上区 / 下区；
 *  · 非对象/非数组/全非法 ⇒ 默认两区（fail-open：入口永远完整）。
 */
export function normalizeRailZones(raw: unknown): DesktopRailZones {
  const known = new Set<DesktopRailItemId>(DEFAULT_RAIL_ORDER);
  const seen = new Set<DesktopRailItemId>();
  const top: DesktopRailItemId[] = [];
  const bottom: DesktopRailItemId[] = [];
  if (Array.isArray(raw)) {
    const split = DEFAULT_RAIL_ZONES.top.length;
    collectRailIds(raw.slice(0, split), top, seen, known);
    collectRailIds(raw.slice(split), bottom, seen, known);
  } else if (raw && typeof raw === "object") {
    const value = raw as { top?: unknown; bottom?: unknown };
    collectRailIds(value.top, top, seen, known);
    collectRailIds(value.bottom, bottom, seen, known);
  }
  for (const id of DEFAULT_RAIL_ZONES.top) if (!seen.has(id)) top.push(id);
  for (const id of DEFAULT_RAIL_ZONES.bottom) if (!seen.has(id)) bottom.push(id);
  return { top, bottom };
}

/** id 当前在哪个区（不在任何区 ⇒ null）。 */
export function railZoneOf(zones: DesktopRailZones, id: DesktopRailItemId): DesktopRailZone | null {
  if (zones.top.includes(id)) return "top";
  if (zones.bottom.includes(id)) return "bottom";
  return null;
}

/** 从两区里移除某 id（不改入参）。 */
export function removeRailItem(zones: DesktopRailZones, id: DesktopRailItemId): DesktopRailZones {
  return {
    top: zones.top.filter((item) => item !== id),
    bottom: zones.bottom.filter((item) => item !== id),
  };
}

/**
 * 把 id 移到目标区：insertBeforeId 为同区锚点（移到它之前），null = 该区末尾。
 * 已在该区时等价于区内换位；跨区时自动从原区移除。纯函数，返回新对象。
 */
export function moveRailItemInZones(
  zones: DesktopRailZones,
  id: DesktopRailItemId,
  targetZone: DesktopRailZone,
  insertBeforeId: DesktopRailItemId | null,
): DesktopRailZones {
  const next = removeRailItem(zones, id);
  const target = targetZone === "top" ? next.top : next.bottom;
  const index = insertBeforeId ? target.indexOf(insertBeforeId) : -1;
  if (index >= 0) target.splice(index, 0, id);
  else target.push(id);
  return next;
}

export function sameRailZones(a: DesktopRailZones, b: DesktopRailZones): boolean {
  return a.top.length === b.top.length && a.bottom.length === b.bottom.length
    && a.top.every((id, index) => id === b.top[index])
    && a.bottom.every((id, index) => id === b.bottom[index]);
}
