/**
 * 设置根页菜单模型（261107 架构整理：从 SettingsDrawer 抽出，纯数据 + 纯函数，无 React/hooks）。
 *
 * 261217 用户定稿：更新中心与清理缓存不再是独立设置项，并入「关于」页（页内顺序：清理缓存 → 更新 → 关于）；
 * 历史并入「备份与同步」分组；不再有「导入」分组（接收其它 App 的 Markdown 导入功能已移除）。
 * tone = 设置根页图标块取色（v2 分组卡）；新增项必须同时补 MENU_GROUPS，否则根页渲染不到。
 */
import { Archive, Cloud, History, Images, Info, List, Palette, Search, Sparkles, Trash } from "lucide-react";

export type SettingsView =
  | "menu"
  | "search"
  | "editor"
  | "appearance"
  | "history"
  | "resources"
  | "s3"
  | "backup"
  | "ai"
  | "trash"
  | "about";

export interface SettingsMenuItem {
  key: Exclude<SettingsView, "menu">;
  label: string;
  icon: typeof Cloud;
  tone: string;
}

export const SETTINGS_MENU: SettingsMenuItem[] = [
  // 261217：顶部搜索入口去处 = 设置根页第一位（点击直接打开全局搜索，不是子页）。
  { key: "search", label: "搜索", icon: Search, tone: "var(--mb-set-tone-regular)" },
  { key: "editor", label: "常规", icon: List, tone: "var(--mb-set-tone-regular)" },
  { key: "appearance", label: "外观", icon: Palette, tone: "var(--mb-set-tone-appearance)" },
  { key: "s3", label: "云端与同步", icon: Cloud, tone: "var(--mb-set-tone-cloud)" },
  { key: "backup", label: "备份与恢复", icon: Archive, tone: "var(--mb-set-tone-backup)" },
  { key: "history", label: "历史", icon: History, tone: "var(--mb-set-tone-history)" },
  { key: "resources", label: "资源管理", icon: Images, tone: "var(--mb-set-tone-resources)" },
  { key: "trash", label: "回收站", icon: Trash, tone: "var(--mb-set-tone-trash)" },
  { key: "ai", label: "AI 助手", icon: Sparkles, tone: "var(--mb-set-tone-ai)" },
  { key: "about", label: "关于", icon: Info, tone: "var(--mb-set-tone-about)" },
];

/** 根页分组卡：只决定哪几项合成一张卡，顺序仍按 SETTINGS_MENU。 */
export const SETTINGS_MENU_GROUPS: Exclude<SettingsView, "menu">[][] = [
  ["search", "editor", "appearance"],
  ["s3", "backup", "history"],
  ["resources", "trash"],
  ["ai", "about"],
];

export const settingsMenuLabel = (key: Exclude<SettingsView, "menu">): string =>
  SETTINGS_MENU.find((item) => item.key === key)?.label ?? "";
