import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { filterSettingsNav, MOBILE_ONLY_SETTING_IDS, SETTING_ITEMS, searchSettingItems } from "./settingsSearch";
import { isDesktopSetting, isMobileOnlySetting, requireSetting, SETTINGS_CATALOG, settingText } from "./settingsCatalog";
import { DISPLAY_ONLY_SHORTCUTS, SHELL_COMMANDS } from "../../lib/shortcuts/registry";
import { MOBILE_ONLY_SETTING_ENTRIES, mobileSettingCopy } from "../../lib/settingsMobileCatalog";

/**
 * 设置目录防漂移（261227 单源化）：
 * - settingsCatalog 是标题/说明/关键词/分类/平台唯一来源，settingsSearch 只做投影；
 * - 页面行按 itemId 从同一目录读取静态文案，动态文案必须调用 settingText/settingLabel；
 * - 快捷键 id/标题/关键词来自 shortcuts/registry.ts，移动端专属锚点由 catalog 的 platforms 派生。
 * 扫描器按 JSX 括号配对读开标签（属性里的箭头函数 `=>` 不会提前截断）。
 */
const SETTINGS_SECTIONS_DIR = new URL("../app/settings/sections/", import.meta.url);
const SETTINGS_SOURCES: Array<{ file: string; source: string }> = [
  { file: "SettingsPanel.tsx", source: fs.readFileSync(new URL("../app/SettingsPanel.tsx", import.meta.url), "utf8") },
  ...fs.readdirSync(SETTINGS_SECTIONS_DIR)
    .filter((file) => file.endsWith(".tsx"))
    .sort()
    .map((file) => ({ file, source: fs.readFileSync(new URL(file, SETTINGS_SECTIONS_DIR), "utf8") })),
  { file: "UpdateCenter.tsx", source: fs.readFileSync(new URL("../app/UpdateCenter.tsx", import.meta.url), "utf8") },
];
function readSettingsItemSources(): string {
  return SETTINGS_SOURCES.map(({ source }) => source).join("\n");
}

/** 读开标签：只在 {} 之外、引号之外的 `>` 才结束（attribute 里的 `=>` 不算）。 */
function readOpeningTags(source: string): Array<{ tag: string; attrs: string }> {
  const tags: Array<{ tag: string; attrs: string }> = [];
  const re = /<(Item|Field|Switch|Block|Shortcut)\b/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) {
    let index = re.lastIndex;
    let depth = 0;
    let quote: string | null = null;
    for (; index < source.length; index++) {
      const ch = source[index];
      if (quote) {
        if (ch === "\\") index++;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === "\"" || ch === "'" || ch === "`") { quote = ch; continue; }
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0) break;
    }
    tags.push({ tag: match[1], attrs: source.slice(re.lastIndex, index) });
  }
  return tags;
}

/** 取花括号属性的表达式内容（`name={...}` 的 ...）。 */
function readBraceAttribute(attrs: string, attribute: string): string | null {
  const match = new RegExp("\\b" + attribute + "=\\{").exec(attrs);
  if (!match) return null;
  let index = match.index + match[0].length;
  const start = index;
  let depth = 1;
  let quote: string | null = null;
  for (; index < attrs.length && depth > 0; index++) {
    const ch = attrs[index];
    if (quote) {
      if (ch === "\\") index++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "\"" || ch === "'" || ch === "`") quote = ch;
    else if (ch === "{") depth++;
    else if (ch === "}") depth--;
  }
  return attrs.slice(start, index - 1).trim();
}

type AttributeValue = { kind: "literal"; text: string } | { kind: "expression"; text: string };
function readAttribute(attrs: string, attribute: string): AttributeValue | null {
  const expression = readBraceAttribute(attrs, attribute);
  if (expression !== null) return { kind: "expression", text: expression };
  const literal = new RegExp("\\b" + attribute + "=\"([^\"]*)\"").exec(attrs) ?? new RegExp("\\b" + attribute + "='([^']*)'").exec(attrs);
  return literal ? { kind: "literal", text: literal[1] } : null;
}

function readSettingRows(): Array<{ file: string; id: string; attrs: string }> {
  const rows: Array<{ file: string; id: string; attrs: string }> = [];
  for (const { file, source } of SETTINGS_SOURCES) {
    for (const { attrs } of readOpeningTags(source)) {
      const id = /\bitemId="([^"]+)"/.exec(attrs)?.[1];
      if (id) rows.push({ file, id, attrs });
    }
  }
  return rows;
}

const desktopCatalog = SETTINGS_CATALOG.filter(isDesktopSetting);
const mobileOnlyCatalog = SETTINGS_CATALOG.filter(isMobileOnlySetting);
const shortcutEntries = [
  ...SHELL_COMMANDS.map((command) => ({ id: command.settingId, category: "general" as const, label: command.label, keywords: command.keywords })),
  ...DISPLAY_ONLY_SHORTCUTS.map((row) => ({ id: row.settingId, category: "general" as const, label: row.label, keywords: row.keywords })),
];

describe("settings search", () => {
  it("matches labels and semantic keywords", () => {
    const items = [{ id: "general" as const, label: "通用", keywords: "字号 大纲 工具栏" }, { id: "sync" as const, label: "同步与云端", keywords: "S3 上传" }];
    expect(filterSettingsNav(items, "字号").map((item) => item.id)).toEqual(["general"]);
    expect(filterSettingsNav(items, "s3").map((item) => item.id)).toEqual(["sync"]);
  });
});

describe("条目级设置搜索", () => {
  it("标题与同义词都能命中；多词要求全部命中", () => {
    expect(searchSettingItems("回收窗口").map((h) => h.id)).toContain("gc-retention-days");
    expect(searchSettingItems("sk").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("endpoint").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("bucket").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("前缀").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("minio").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("路径").map((h) => h.id)).toContain("about-data-dir");
    expect(searchSettingItems("回收 窗口").map((h) => h.id)).toContain("gc-retention-days");
    expect(searchSettingItems("回收 不存在的词")).toEqual([]);
    expect(searchSettingItems("默认空间").map((h) => h.id)).toContain("editor-default-space");
    expect(searchSettingItems("启动 空间").map((h) => h.id)).toContain("editor-default-space");
    expect(searchSettingItems("迁出：导出便携包").map((h) => h.id)).toContain("backup-portable-export");
    expect(searchSettingItems("导出便携包").map((h) => h.id)).toContain("backup-portable-export");
    expect(searchSettingItems("AI API Key").map((h) => h.id)).toContain("ai-api-key");
    expect(searchSettingItems("数据库快照占用").map((h) => h.id)).toContain("backup-usage");
    expect(searchSettingItems("检查更新").map((h) => h.id)).toContain("update-check");
    expect(searchSettingItems("自动检查").map((h) => h.id)).toContain("update-auto-check");
    expect(searchSettingItems("更新日志").map((h) => h.id)).toContain("update-release-notes");
  });

  it("空查询返回全量，limit 生效", () => {
    expect(searchSettingItems("   ").length).toBe(SETTING_ITEMS.length);
    expect(searchSettingItems("同步", 3).length).toBeLessThanOrEqual(3);
  });
});

describe("设置目录单源（settingsCatalog）", () => {
  it("无重复 id，每条都声明分类/平台/标题/合法锚点", () => {
    const ids = SETTINGS_CATALOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    const categories = new Set(["general", "maintenance", "sync", "backup", "ai", "browser", "about"]);
    for (const entry of SETTINGS_CATALOG) {
      expect(categories.has(entry.category), entry.id).toBe(true);
      expect(entry.label.length, entry.id).toBeGreaterThan(0);
      expect(entry.id).toMatch(/^[a-z0-9-]+$/);
      expect(entry.platforms.length, entry.id).toBeGreaterThan(0);
      for (const platform of entry.platforms) expect(["desktop", "mobile"]).toContain(platform);
    }
  });

  it("SETTING_ITEMS 由 catalog 的 desktop 条目派生（顺序与内容一致）", () => {
    expect(SETTING_ITEMS).toEqual(desktopCatalog.map(({ id, category, label, keywords }) => ({ id, category, label, keywords })));
    expect(SETTING_ITEMS.every((item) => !MOBILE_ONLY_SETTING_IDS.includes(item.id))).toBe(true);
  });

  it("移动端专属 id 由 catalog 的 platform 信息派生（不再手列）", () => {
    expect(mobileOnlyCatalog.length).toBeGreaterThan(0);
    expect(MOBILE_ONLY_SETTING_IDS).toEqual(mobileOnlyCatalog.map((entry) => entry.id));
    const desktopIds = new Set(desktopCatalog.map((entry) => entry.id));
    for (const id of MOBILE_ONLY_SETTING_IDS) {
      expect(desktopIds.has(id), id).toBe(false);
      expect(mobileOnlyCatalog.find((entry) => entry.id === id)!.platforms).toEqual(["mobile"]);
    }
    expect(MOBILE_ONLY_SETTING_ENTRIES.map((entry) => entry.id)).toEqual(MOBILE_ONLY_SETTING_IDS);
    for (const entry of MOBILE_ONLY_SETTING_ENTRIES) {
      const catalogEntry = requireSetting(entry.id);
      expect(catalogEntry.category, entry.id).toBe(entry.category);
      expect(catalogEntry.platforms, entry.id).toEqual(entry.platforms);
      expect(catalogEntry.label, entry.id).toBe(entry.label);
      expect(catalogEntry.desc, entry.id).toBe("desc" in entry ? entry.desc : undefined);
    }
    expect(mobileSettingCopy("s3-secret-key")).toEqual({
      name: "Secret Key",
      desc: "仅保存在本机；不改动即可沿用已保存密钥。",
    });
    const mobileSource = fs.readFileSync(new URL("../../mobile/settings/S3SettingsSection.tsx", import.meta.url), "utf8");
    for (const id of MOBILE_ONLY_SETTING_IDS) {
      expect(mobileSource, `移动端 S3 缺少锚点 ${id}`).toContain(`itemId="${id}"`);
      expect(mobileSource, `移动端 S3 文案应读目录：${id}`).toContain(`mobileSettingCopy("${id}")`);
    }
  });

  it("catalog 覆盖所有桌面设置行（含动态项），页面/注册表没有第二份 id 列表", () => {
    const src = readSettingsItemSources();
    const inJsx = new Set([...src.matchAll(/itemId="([^"]+)"/g)].map((m) => m[1]));
    for (const entry of shortcutEntries) inJsx.add(entry.id);
    // 动态 itemId 只允许 ShortcutsSection 从注册表展开；新增动态 id 会在这里被要求补进目录/扫描面。
    const dynamicItemIds = [...src.matchAll(/itemId=\{([^}]+)\}/g)].map((m) => m[1].trim()).sort();
    expect(dynamicItemIds).toEqual(["command.settingId", "row.settingId"]);
    const catalogIds = new Set(desktopCatalog.map((entry) => entry.id));
    expect([...inJsx].filter((id) => !catalogIds.has(id))).toEqual([]);
    expect([...catalogIds].filter((id) => !inJsx.has(id))).toEqual([]);
    for (const dynamicId of ["about-app", "gc-log", "s3-config", "trash-auto-purge-days", "update-available", "update-check", "update-status", "browser-open"]) {
      expect(catalogIds.has(dynamicId), `动态设置项缺失：${dynamicId}`).toBe(true);
      expect(inJsx.has(dynamicId), `动态设置行缺失：${dynamicId}`).toBe(true);
    }
    expect(desktopCatalog.length).toBeGreaterThan(70);
  });

  it("页面设置行不手抄文案：显式 name/desc 只能来自 catalog 的 settingText/settingLabel", () => {
    const rows = readSettingRows();
    expect(rows.length).toBeGreaterThan(70);
    for (const row of rows) {
      const entry = desktopCatalog.find((item) => item.id === row.id);
      expect(entry, `${row.file}: ${row.id} 有页面声明但不在 settingsCatalog`).toBeTruthy();
      for (const attribute of ["name", "desc"] as const) {
        const value = readAttribute(row.attrs, attribute);
        if (!value) continue;
        expect(value.kind, `${row.file}: ${row.id} 的 ${attribute} 不得写静态字面量，应从目录读取`).toBe("expression");
        if (value.kind === "expression") {
          expect(
            value.text.includes("settingText.") || value.text.includes("settingLabel("),
            `${row.file}: ${row.id} 的 ${attribute} 必须调用 settingsCatalog 的动态文案函数（当前：${value.text}）`,
          ).toBe(true);
        }
      }
      // 静态说明已经在目录里：页面不应再传 desc 覆盖它（动态说明的条目在目录里没有静态 desc）。
      if (entry!.desc !== undefined) {
        expect(readAttribute(row.attrs, "desc"), `${row.file}: ${row.id} 有静态说明却覆盖了 desc`).toBeNull();
      }
    }
  });

  it("快捷键条目 id/标题/关键词直接来自 shortcuts/registry.ts（不再手抄第二份）", () => {
    expect(shortcutEntries.every((entry) => entry.keywords.length > 0)).toBe(true);
    for (const row of shortcutEntries) {
      expect(requireSetting(row.id), row.id).toMatchObject({ category: "general", label: row.label, keywords: row.keywords, platforms: ["desktop"] });
    }
    const shortcutItems = SETTING_ITEMS.filter((item) => item.id.startsWith("shortcut-"));
    expect(shortcutItems).toEqual(shortcutEntries);
  });

  it("动态文案函数保留既有格式与旧文案", () => {
    expect(settingText.aboutAppTitle("2.1.13", true)).toBe("LakexLocalNote 2.1.13");
    expect(settingText.aboutAppTitle("2.1.13", false)).toBe("LakexLocalNote 2.1.13（开发实例）");
    expect(settingText.deleteLogTitle(0)).toBe("删除记录（最近 0 条，只读）");
    expect(settingText.deleteLogTitle(45)).toBe("删除记录（最近 30 条，只读）");
    expect(settingText.s3ConfigDesc({ configured: false })).toBe("未配置。点「设置」填写连接信息。");
    expect(settingText.s3ConfigDesc({ configured: true, endpoint: "https://e", bucket: "b" })).toBe("https://e · b");
    expect(settingText.s3ConfigDesc({ configured: true })).toBe("已保存 S3 配置");
    expect(settingText.s3ConfigDesc({ configured: true, probeHint: "探测提示" })).toBe("探测提示");
    expect(settingText.trashAutoPurgeDesc({ pending: true })).toBe("等待下一次同步确认。0 天关闭自动过期。");
    expect(settingText.trashAutoPurgeDesc({ shared: true })).toBe("文档和日记在同步时按共享保留天数清理。0 天关闭。");
    expect(settingText.trashAutoPurgeDesc({})).toBe("文档和日记到期后自动清理本机副本。0 天关闭。");
    expect(settingText.updateCheckDesc({ version: null, lastCheckAtText: null })).toBe("v—；上次检查：从未");
    expect(settingText.updateCheckDesc({ version: "2.0.0", lastCheckAtText: "2026-12-27 10:00" })).toBe("v2.0.0；上次检查：2026-12-27 10:00");
    expect(settingText.updateStatusDesc(null)).toBe("读取中…");
    expect(settingText.updateStatusDesc({ status: "up-to-date" } as never)).toBe("已是最新版本");
    expect(settingText.updateStatusDesc({ status: "available", ignored: true } as never)).toBe("发现新版本（已忽略，下版本恢复提示）");
    expect(settingText.updateStatusDesc({ status: "error", lastError: "boom" } as never)).toBe("boom");
    expect(settingText.updateAvailableTitle("2.0.0")).toBe("新版本 v2.0.0");
    expect(settingText.updateAvailableDesc({ publishedText: "2026-12-27", sizeText: "1.0 KB", ignored: false })).toBe("发布于 2026-12-27；安装包 1.0 KB");
    expect(settingText.updateAvailableDesc({ publishedText: "2026-12-27", sizeText: "1.0 KB", ignored: true })).toBe("发布于 2026-12-27；安装包 1.0 KB；已忽略此版本");
  });
});
