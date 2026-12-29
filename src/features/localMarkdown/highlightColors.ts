/** Obsidian 原生六色高亮的唯一来源：语法用 emoji，色值复用应用内容色板。 */
import { COLOR_BOARD_GROUPS } from "../../core/colorPalette";

export type HighlightColorId = "red" | "orange" | "yellow" | "green" | "blue" | "purple";

export interface HighlightColorDef {
  readonly id: HighlightColorId;
  readonly emoji: string;
  readonly label: string;
  /** 内容色值（用于渲染背景；来自统一内容色板，不新造颜色字面量）。 */
  readonly color: string;
}

export const HIGHLIGHT_COLORS: readonly HighlightColorDef[] = [
  { id: "red", emoji: "🔴", label: "红色", color: COLOR_BOARD_GROUPS[4][0] },
  { id: "orange", emoji: "🟠", label: "橙色", color: COLOR_BOARD_GROUPS[4][2] },
  { id: "yellow", emoji: "🟡", label: "黄色", color: COLOR_BOARD_GROUPS[4][3] },
  { id: "green", emoji: "🟢", label: "绿色", color: COLOR_BOARD_GROUPS[4][4] },
  { id: "blue", emoji: "🔵", label: "蓝色", color: COLOR_BOARD_GROUPS[4][6] },
  { id: "purple", emoji: "🟣", label: "紫色", color: COLOR_BOARD_GROUPS[4][8] },
] as const;

/** 从 source[pos] 开始匹配高亮颜色 emoji；没有则 undefined。 */
export function highlightColorAt(source: string, pos: number): HighlightColorDef | undefined {
  for (const color of HIGHLIGHT_COLORS) if (source.startsWith(color.emoji, pos)) return color;
  return undefined;
}

export function highlightColorById(id: HighlightColorId): HighlightColorDef {
  const found = HIGHLIGHT_COLORS.find((c) => c.id === id);
  if (!found) throw new Error("unknown highlight color: " + id);
  return found;
}

/** 颜色 id → 高亮起始标记中的颜色 emoji；默认高亮返回空串。 */
export function highlightEmoji(id: HighlightColorId | undefined): string {
  if (!id) return "";
  return HIGHLIGHT_COLORS.find((c) => c.id === id)?.emoji ?? "";
}
