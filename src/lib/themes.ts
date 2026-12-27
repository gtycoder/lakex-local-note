/** 内置皮肤 id（新增经典主题或按需皮肤时同步这里与 LAKE_THEMES） */
export type LakeThemeId = "light" | "dark" | "warm" | "chat" | "paper" | "night" | "proof";

declare const skinPackIdBrand: unique symbol;
/** 自定义皮肤包 id（合法 slug，且不与内置 id 冲突；由 skinPackSchema 做安装期校验）。 */
export type SkinPackId = string & { readonly [skinPackIdBrand]: "skin-pack" };
/** settings.theme 的合法类型 = 内置皮肤 id 或已安装的自定义皮肤包 id。 */
export type SkinThemeId = LakeThemeId | SkinPackId;

/** 自定义皮肤包 id 形状（v1）：小写 slug，3–32 字符，不得占用内置 id。 */
export const SKIN_PACK_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export function isSkinPackId(v: unknown): v is SkinPackId {
  return typeof v === "string" && v.length >= 3 && v.length <= 32 && SKIN_PACK_ID_PATTERN.test(v) && !isLakeThemeId(v);
}
/** 可选作 settings.theme 的值：内置 id 或形状合法的自定义包 id（运行时再确认包是否已安装）。 */
export function isThemeSelectableId(v: unknown): v is SkinThemeId {
  return isLakeThemeId(v) || isSkinPackId(v);
}

/** 内置皮肤注册表（统一皮肤入口）：经典主题 = 入口 CSS + 这里登记；按需皮肤 = public/skins 资产 + deferred 标记。 */
export interface LakeTheme {
  id: LakeThemeId;
  label: string;
  /** 窄空间（移动端 chip / 摘要）用的短名；缺省用 label */
  shortLabel?: string;
  colorScheme: "light" | "dark";
  /** 设置里色卡预览用的四色 */
  preview: { bg: string; panel: string; accent: string; text: string };
  /** 内置皮肤分组：经典四套 / 本轮新增三套（261227：全部走同一个皮肤入口） */
  group?: "classic" | "modern";
  /** 移动端是否提供该皮肤（经典暖色仍是桌面专属，保持既有行为） */
  mobileSupported?: boolean;
  /** true = 样式表按需加载（public/skins/<端>/<id>.css），不进首屏预算 */
  deferred?: boolean;
}

export const LAKE_THEMES: LakeTheme[] = [
  // 261006：主色统一为同一色相（板岩蓝 222°）后，主题之间靠**中性面**区分，
  // 标签随之从「颜色名」改为「中性面性格」——否则「暗 · 紫 / 亮 · 橙」会与事实不符。
  { id: "light", label: "中性（浅色）", shortLabel: "浅色", colorScheme: "light", group: "classic", preview: { bg: "#f4f5f7", panel: "#ffffff", accent: "#5b6f96", text: "#17191c" } },
  { id: "dark", label: "深色", shortLabel: "深色", colorScheme: "dark", group: "classic", preview: { bg: "#1a1b1e", panel: "#25262b", accent: "#a6b4d3", text: "#e3e4e6" } },
  { id: "warm", label: "暖色（浅色）", shortLabel: "暖色", colorScheme: "light", group: "classic", mobileSupported: false, preview: { bg: "#f6f7f8", panel: "#ffffff", accent: "#5b6f96", text: "#1a1d21" } },
  // 261116 用户点单：冷调中性面 + 更柔的远层阴影（对话面观感的来源）；主色仍是本仓墨蓝。
  { id: "chat", label: "清爽（浅色）", shortLabel: "清爽", colorScheme: "light", group: "classic", preview: { bg: "#eef1f6", panel: "#ffffff", accent: "#3f5fa0", text: "#1b1f27" } },
  // 261227：三套新皮肤走同一注册表 + 同一个外观入口；样式表按需加载，避免抬高移动入口 CSS 预算。
  { id: "paper", label: "纸白（Notion）", shortLabel: "纸白", colorScheme: "light", group: "modern", deferred: true, preview: { bg: "#f7f6f3", panel: "#ffffff", accent: "#2f6f5e", text: "#37352f" } },
  { id: "night", label: "墨夜（Obsidian）", shortLabel: "墨夜", colorScheme: "dark", group: "modern", deferred: true, preview: { bg: "#141416", panel: "#1e1e22", accent: "#8b7bd8", text: "#dcddde" } },
  { id: "proof", label: "校样（Oil）", shortLabel: "校样", colorScheme: "light", group: "modern", deferred: true, preview: { bg: "#f6f5f0", panel: "#fffefa", accent: "#1e56c5", text: "#171716" } },
];

export const DEFAULT_THEME_ID: LakeThemeId = "light";

export function isLakeThemeId(v: unknown): v is LakeThemeId {
  return typeof v === "string" && LAKE_THEMES.some((t) => t.id === v);
}

export function themeById(id: string): LakeTheme {
  return LAKE_THEMES.find((t) => t.id === id) ?? LAKE_THEMES[0];
}

export function themeShortLabel(theme: LakeTheme): string {
  return theme.shortLabel ?? theme.label;
}

/** 当前端可选的皮肤（移动端保持既有口径：经典暖色仍仅桌面可用）。 */
export function themesForPlatform(platform: "desktop" | "mobile"): LakeTheme[] {
  return LAKE_THEMES.filter((t) => platform === "desktop" || t.mobileSupported !== false);
}