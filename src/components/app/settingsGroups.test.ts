import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTING_ITEMS } from "../model/settingsSearch";
import { isDesktopSetting, SETTINGS_CATALOG } from "../model/settingsCatalog";
import { DISPLAY_ONLY_SHORTCUTS, SHELL_COMMANDS } from "../../lib/shortcuts/registry";

/**
 * 设置页分组归属（261217 重组；261227 单源化）：
 * 分组归属只声明在 settingsCatalog 的 category 字段；这里扫描各 section 的 itemId，与目录逐项对账，
 * 不再维护第二份手写 id 清单（新增/移动设置行只改目录与页面，测试无需同步列表）。
 */
const SECTION_FILES: Record<string, string[]> = {
  general: ["AppearanceSection.tsx", "EditorSection.tsx", "ShortcutsSection.tsx"],
  sync: ["SyncSection.tsx"],
  backup: ["BackupSection.tsx", "HistorySection.tsx"],
  maintenance: ["MaintenanceSection.tsx"],
  browser: ["BrowserSection.tsx"],
  ai: ["AiSection.tsx"],
  about: ["AboutSection.tsx", "../../UpdateCenter.tsx"],
};
const blockOf = (category: string): string =>
  SECTION_FILES[category].map((file) => readFileSync(new URL("./settings/sections/" + file, import.meta.url), "utf8")).join("\n");
const itemIds = (category: string): string[] => [...blockOf(category).matchAll(/itemId="([^"]+)"/g)].map((m) => m[1]);

const shortcutIds = [
  ...SHELL_COMMANDS.map((command) => command.settingId),
  ...DISPLAY_ONLY_SHORTCUTS.map((row) => row.settingId),
];
const scannedIds = (category: string): string[] =>
  category === "general" ? [...itemIds(category), ...shortcutIds] : itemIds(category);
const catalogIds = (category: string): string[] =>
  SETTINGS_CATALOG.filter((entry) => isDesktopSetting(entry) && entry.category === category).map((entry) => entry.id);

describe("设置页分组归属（catalog 单源）", () => {
  it("每个分类的页面行与 catalog 分类声明一致（不再手写期望清单）", () => {
    for (const category of Object.keys(SECTION_FILES)) {
      expect(scannedIds(category).slice().sort(), `分类 ${category}`).toEqual(catalogIds(category).slice().sort());
    }
  });

  it("桌面 catalog 覆盖全部分类，且每个 id 只归属一个分类", () => {
    const seen = new Map<string, string>();
    for (const category of Object.keys(SECTION_FILES)) {
      for (const id of scannedIds(category)) {
        expect(seen.has(id), "重复归属：" + id).toBe(false);
        seen.set(id, category);
      }
    }
    for (const item of SETTING_ITEMS) {
      expect(seen.get(item.id), item.id + " 的注册分类与实际分支不一致").toBe(item.category);
    }
    expect(SETTINGS_CATALOG.filter((entry) => !isDesktopSetting(entry) || entry.category in SECTION_FILES).length).toBe(SETTINGS_CATALOG.length);
  });

  it("迁移后的关键归类（只断言语义边界，不重复抄 id 清单）", () => {
    expect(catalogIds("sync")).toContain("s3-config");
    expect(catalogIds("sync")).not.toContain("trash-auto-purge-days");
    expect(catalogIds("maintenance")).toContain("trash-auto-purge-days");
    expect(catalogIds("backup")).toContain("backup-portable-export");
    expect(catalogIds("backup")).toContain("history-max-snapshots");
    expect(catalogIds("general")).toEqual(expect.arrayContaining(["appearance-theme", "editor-font-size", "shortcut-search"]));
  });

  it("备份与恢复 = 整库备份/恢复 + 云端恢复 + 自动备份 + 历史快照 + 便携包（历史在迁入迁出之前）", () => {
    const backup = blockOf("backup");
    expect(backup).toContain("<HistorySection c={c} />");
    expect(backup.indexOf("<HistorySection c={c} />")).toBeLessThan(backup.indexOf('title="迁入迁出（便携包）"'));
  });

  it("导航顺序与名称（261217 统一后的 7 个一级）", () => {
    const STATE_SRC = readFileSync(new URL("./settings/useSettingsPanelScope.tsx", import.meta.url), "utf8");
    const navStart = STATE_SRC.indexOf("const nav = [");
    const nav = STATE_SRC.slice(navStart, STATE_SRC.indexOf("];", navStart));
    const order = [...nav.matchAll(/id: "(\w+)" as const, label: "([^"]+)"/g)].map((m) => m[1] + ":" + m[2]);
    expect(order).toEqual([
      "general:通用", "sync:同步与云端", "backup:备份与恢复", "maintenance:清理与维护",
      "ai:AI 助手", "browser:浏览器端", "about:关于与更新",
    ]);
    const categories = new Set(SETTINGS_CATALOG.filter(isDesktopSetting).map((entry) => entry.category));
    expect([...categories].sort()).toEqual(["about", "ai", "backup", "browser", "general", "maintenance", "sync"]);
  });

  it("通用页确实渲染 外观 + 编辑器 + 快捷键", () => {
    const panel = readFileSync(new URL("./SettingsPanel.tsx", import.meta.url), "utf8");
    expect(panel).toContain('category === "general"');
    expect(panel).toContain("<AppearanceSection c={s} />");
    expect(panel).toContain("<EditorSection c={s} />");
    expect(panel).toContain("<ShortcutsSection c={s} />");
    expect(panel).not.toContain('category === "appearance"');
    expect(panel).not.toContain('category === "shortcuts"');
    expect(panel).not.toContain('category === "history"');
  });

  it("更新中心仍在「关于与更新」页顶部（保留 UpdateCenter 懒加载边界）", () => {
    const about = blockOf("about");
    expect(about).toContain("<UpdateSection />");
    expect(about.indexOf("<UpdateSection />")).toBeLessThan(about.indexOf('title="关于"'));
    const wrapper = readFileSync(new URL("./settings/sections/UpdateSection.tsx", import.meta.url), "utf8");
    expect(wrapper).toContain('lazy(() => import("../../UpdateCenter")');
    expect(wrapper).toContain("<Suspense");
    const center = readFileSync(new URL("./UpdateCenter.tsx", import.meta.url), "utf8");
    expect(center).toContain('<Group title="更新"');
    const panel = readFileSync(new URL("./SettingsPanel.tsx", import.meta.url), "utf8");
    expect(panel).not.toContain('category === "update"');
    expect(panel).not.toContain("UpdateSection");
  });
});
