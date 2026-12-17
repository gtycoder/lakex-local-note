/**
 * 设置根页菜单模型（261107 架构整理：从 SettingsDrawer 抽出，纯数据 + 纯函数，无 React/hooks）。
 *
 * 261217 彻底重组：搜索快捷入口 + 通用 / 同步与云端 / 备份与恢复 / 清理与维护 / AI 助手 / 关于与更新。
 * 原「外观 / 历史 / 资源管理 / 回收站」并入相应新一级；回收站列表与保留天数归「清理与维护」。
 */
import { Archive, Cloud, HardDrive, Info, List, Search, Sparkles } from "lucide-react";

export type SettingsView =
  | "menu"
  | "search"
  | "general"
  | "sync"
  | "backup"
  | "maintenance"
  | "ai"
  | "about";

export interface SettingsMenuItem {
  key: Exclude<SettingsView, "menu">;
  label: string;
  icon: typeof Cloud;
  tone: string;
}

export const SETTINGS_MENU: SettingsMenuItem[] = [
  // 顶部搜索入口 = 根页第一位（点击直接打开全局搜索，不是子页）。
  { key: "search", label: "搜索", icon: Search, tone: "var(--mb-set-tone-regular)" },
  { key: "general", label: "通用", icon: List, tone: "var(--mb-set-tone-regular)" },
  { key: "sync", label: "同步与云端", icon: Cloud, tone: "var(--mb-set-tone-cloud)" },
  { key: "backup", label: "备份与恢复", icon: Archive, tone: "var(--mb-set-tone-backup)" },
  { key: "maintenance", label: "清理与维护", icon: HardDrive, tone: "var(--mb-set-tone-resources)" },
  { key: "ai", label: "AI 助手", icon: Sparkles, tone: "var(--mb-set-tone-ai)" },
  { key: "about", label: "关于与更新", icon: Info, tone: "var(--mb-set-tone-about)" },
];

/** 根页分组卡：只决定哪几项合成一张卡，顺序仍按 SETTINGS_MENU。 */
export const SETTINGS_MENU_GROUPS: Exclude<SettingsView, "menu">[][] = [
  ["search", "general"],
  ["sync", "backup"],
  ["maintenance", "ai"],
  ["about"],
];

export const settingsMenuLabel = (key: Exclude<SettingsView, "menu">): string =>
  SETTINGS_MENU.find((item) => item.key === key)?.label ?? "";
