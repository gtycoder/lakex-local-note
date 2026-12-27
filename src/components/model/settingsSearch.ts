/**
 * 设置检索：条目索引与导航过滤。
 *
 * 条目元数据（id / 标题 / 关键词 / 分类 / 平台）的**唯一来源**是 `./settingsCatalog.ts`：
 * 桌面设置页按 itemId 从同一目录读取标题/描述（见 settingsPrimitives），这里只把它投影成搜索条目，
 * 不再手抄第二份列表；MOBILE_ONLY_SETTING_IDS 也由目录的 platforms 派生。
 */
import { isDesktopSetting, isMobileOnlySetting, SETTINGS_CATALOG, type SettingsCategory } from "./settingsCatalog";

export interface SettingsNavSearchItem {
  id: SettingsCategory;
  label: string;
  keywords?: string;
}

export function filterSettingsNav<T extends SettingsNavSearchItem>(items: T[], query: string): T[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return items;
  return items.filter((item) => `${item.label} ${item.keywords ?? ""}`.toLocaleLowerCase().includes(normalized));
}

/** 条目级搜索（对齐思源：每条设置都可被搜到并定位，而不只是跳分类）。
 * id 同时是行上的 data-set-id（渲染层据此滚动/高亮）；标题/分类/同义词由 settingsCatalog 派生。
 * 同义词/旧叫法放 catalog 条目的 keywords。 */
export interface SettingItemEntry {
  id: string;
  category: SettingsCategory;
  label: string;
  /** 界面上看不出来但用户会搜的同义词（如 "GC"、"sk"、"路径在哪"）。 */
  keywords?: string;
}

/** 全部桌面可搜索设置行（快捷键也是目录条目，id/标题/关键词来自 shortcuts/registry.ts）。 */
export const SETTING_ITEMS: SettingItemEntry[] = SETTINGS_CATALOG
  .filter(isDesktopSetting)
  .map(({ id, category, label, keywords }) => ({ id, category, label, keywords }));

/** 移动端设置页自己的定位锚点（不与桌面共用）。
 *
 *  两端 UI 独立（AGENTS §4）：桌面把 S3 六个字段收进「同步服务配置」弹窗后，目录只留一条常驻 s3-config；
 *  移动端 S3 仍是逐字段输入行，锚点沿用 s3-*。这些条目在 settingsCatalog 里声明 platforms: ["mobile"]，
 *  这里按 platform 派生 —— 不再维护第二份手列清单，也禁止它们混进桌面搜索索引。 */
export const MOBILE_ONLY_SETTING_IDS: string[] = SETTINGS_CATALOG
  .filter(isMobileOnlySetting)
  .map((entry) => entry.id);

/** 多词按「每个词都命中」匹配（搜「回收 窗口」也能到）；空查询返回全部。 */
export function searchSettingItems(query: string, limit = 20): SettingItemEntry[] {
  const tokens = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return SETTING_ITEMS;
  const hits = SETTING_ITEMS.filter((item) => {
    const haystack = `${item.label} ${item.keywords ?? ""}`.toLocaleLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
  return hits.slice(0, limit);
}
