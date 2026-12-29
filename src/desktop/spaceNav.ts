/**
 * 桌面一级导航的单一来源（261213 活动轨改版；261221 工具入口移入左上工作区菜单）。
 *
 * 入口 = 左侧常驻活动轨（DesktopActivityRail）；轨上只保留一级空间（五个核心空间 + 桌面可用的本地文件），顺序由设备本地自定义。
 * 资源 / 回收站 / 设置不再占轨道：它们改由左上工作区菜单进入。
 * ⌘1–5 → 空间的映射也在这里（useDesktopLifecycle 只 import 它注册 keydown，轨只显示提示）。
 * 可关闭空间（AI 写作 / 日记）由 spaceVisibility 的判据过滤，不在这里另立名单。
 * 轨分上下两区（上区贴顶、下区贴底，中间弹性留白）：可跨区拖动 / ⌥↑⌥↓ 把图标放到下方，默认下区为空。
 */
import type { SpaceGlyphId } from "../lib/spaceGlyphPaths";
import type { DesktopPrimarySpace } from "./spaceVisibility";

/** 活动轨项 = 五个一级空间 + 仅桌面本机文件系统可用的「本地文件」（不占 ⌘ 数字键，不进默认空间/可关闭集合）。 */
export type DesktopRailItemId = DesktopPrimarySpace | "local-files";

export interface DesktopNavItem {
  id: DesktopRailItemId;
  label: string;
  /** 一级空间的新图标族（同源）。 */
  glyph: SpaceGlyphId;
  /** ⌘ 快捷键提示；无快捷键的空间不传。 */
  hint?: string;
}

/** 核心一级空间默认顺序：小记 / 知识库 / 标签 / AI 写作 / 日记；可关闭的两项排最后。 */
export const DESKTOP_PRIMARY_NAV: readonly DesktopNavItem[] = [
  { id: "quick-notes", label: "小记", glyph: "quick", hint: "⌘2" },
  { id: "library", label: "知识库", glyph: "library", hint: "⌘1" },
  { id: "tags", label: "标签", glyph: "tags", hint: "⌘3" },
  { id: "ai-writing", label: "AI 写作", glyph: "ai", hint: "⌘4" },
  { id: "diary", label: "日记", glyph: "diary", hint: "⌘5" },
];

/** 桌面活动轨默认顺序：核心空间之后追加本地文件空间（有本机文件能力的宿主才显示）。 */
export const DESKTOP_RAIL_ITEMS: readonly DesktopNavItem[] = [
  ...DESKTOP_PRIMARY_NAV,
  { id: "local-files", label: "本地文件", glyph: "local" },
];

export type DesktopRailItemMeta = DesktopNavItem;

/** 默认平铺顺序（上区默认项；兼容/展示用）。 */
export const DEFAULT_RAIL_ORDER: readonly DesktopRailItemId[] = DESKTOP_RAIL_ITEMS.map((item) => item.id);

/** 活动轨的两个区（上区贴顶、下区贴底）；元素可跨区移动。 */
export type DesktopRailZone = "top" | "bottom";
export interface DesktopRailZones {
  top: DesktopRailItemId[];
  bottom: DesktopRailItemId[];
}

/** 默认两区：全部一级空间排在上区，下区为空（用户可把任意图标拖/移到下方）。 */
export const DEFAULT_RAIL_ZONES: DesktopRailZones = { top: [...DEFAULT_RAIL_ORDER], bottom: [] };

/** ⌘1–5 → 一级空间（单一来源；固定映射，不随轨道视觉顺序变化）。 */
export const DESKTOP_SPACE_SHORTCUTS: Readonly<Record<string, DesktopPrimarySpace>> = {
  "1": "library",
  "2": "quick-notes",
  "3": "tags",
  "4": "ai-writing",
  "5": "diary",
};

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
 * 规范化设备本地保存的两区顺序：未知 id（含已迁走的工具/设置项）丢弃、重复去掉；
 * 缺的按默认顺序补回上区；旧平铺数组按当前顺序整体归入上区（保留现行版本的自定义顺序）。
 */
export function normalizeRailZones(raw: unknown): DesktopRailZones {
  const known = new Set<DesktopRailItemId>(DEFAULT_RAIL_ORDER);
  const seen = new Set<DesktopRailItemId>();
  const top: DesktopRailItemId[] = [];
  const bottom: DesktopRailItemId[] = [];
  if (Array.isArray(raw)) {
    collectRailIds(raw, top, seen, known);
  } else if (raw && typeof raw === "object") {
    const value = raw as { top?: unknown; bottom?: unknown };
    collectRailIds(value.top, top, seen, known);
    collectRailIds(value.bottom, bottom, seen, known);
  }
  for (const id of DEFAULT_RAIL_ORDER) if (!seen.has(id)) top.push(id);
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
