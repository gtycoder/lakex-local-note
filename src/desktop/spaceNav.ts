/**
 * 桌面一级导航的单一来源（261213 活动轨改版；261221 工具入口移入左上工作区菜单）。
 *
 * 入口 = 左侧常驻活动轨（DesktopActivityRail）；轨上只保留一级空间（五个核心空间 + 桌面可用的本地文件），顺序由设备本地自定义。
 * 资源 / 回收站 / 设置不再占轨道：它们改由左上工作区菜单进入。
 * ⌘1–5 → 空间的映射也在这里（useDesktopLifecycle 只 import 它注册 keydown，轨只显示提示）。
 * 可关闭空间（AI 写作 / 日记）由 spaceVisibility 的判据过滤，不在这里另立名单。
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

/** 默认平铺顺序（也是唯一顺序）。 */
export const DEFAULT_RAIL_ORDER: readonly DesktopRailItemId[] = DESKTOP_RAIL_ITEMS.map((item) => item.id);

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
 * 规范化设备本地保存的轨道顺序：未知 id 丢弃、重复去掉、缺的按默认顺序补回。
 * 旧版两区形状 `{ top, bottom }` 仍按 top → bottom 展开后取一级空间，工具项 id 随之丢弃。
 */
export function normalizeRailOrder(raw: unknown): DesktopRailItemId[] {
  const known = new Set<DesktopRailItemId>(DEFAULT_RAIL_ORDER);
  const seen = new Set<DesktopRailItemId>();
  const next: DesktopRailItemId[] = [];
  if (Array.isArray(raw)) {
    collectRailIds(raw, next, seen, known);
  } else if (raw && typeof raw === "object") {
    const value = raw as { top?: unknown; bottom?: unknown };
    collectRailIds(value.top, next, seen, known);
    collectRailIds(value.bottom, next, seen, known);
  }
  for (const id of DEFAULT_RAIL_ORDER) if (!seen.has(id)) next.push(id);
  return next;
}

/**
 * 把 id 移到 insertBeforeId 之前（同区换位；null = 移到末尾）。
 * 返回新数组，不改入参。
 */
export function moveRailItem(order: readonly DesktopRailItemId[], id: DesktopRailItemId, insertBeforeId: DesktopRailItemId | null): DesktopRailItemId[] {
  const next = order.filter((item) => item !== id);
  const index = insertBeforeId ? next.indexOf(insertBeforeId) : -1;
  if (index >= 0) next.splice(index, 0, id);
  else next.push(id);
  return next;
}

export function sameRailOrder(a: readonly DesktopRailItemId[], b: readonly DesktopRailItemId[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}
