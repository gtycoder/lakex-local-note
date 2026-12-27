import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTING_ITEMS } from "../model/settingsSearch";
import { DISPLAY_ONLY_SHORTCUTS, SHELL_COMMANDS } from "../../lib/shortcuts/registry";

/**
 * 设置页分组归属（261217 彻底重组）：通用 / 同步与云端 / 备份与恢复 / 清理与维护 / AI 助手 / 浏览器端 / 关于与更新。
 * 原「外观 / 快捷键」并入通用；「数据与历史」并入备份与恢复；「数据维护」改为清理与维护。
 */
/** 分类 → 分组文件（nav 仍从 useSettingsPanelScope 解析；设置项扫描面 = 对应分组文件整份）。 */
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

describe("设置页分组归属（261217 重组后）", () => {
  it("通用 = 外观 / 编辑器 / 标签页 / 附件 / 空间 / 启动 / 快捷键", () => {
    expect([...itemIds("general"), ...shortcutIds].sort()).toEqual([
      "appearance-skin-packs", "appearance-theme", "editor-clear-tabs-on-exit", "editor-default-space", "editor-floating-toolbar", "editor-font-size",
      "editor-max-attachment", "editor-max-open-tabs", "editor-new-note-position", "editor-outline-enhance", "editor-toolbar",
      "shortcut-close-tab", "shortcut-esc", "shortcut-focus", "shortcut-history", "shortcut-lock-doc", "shortcut-move",
      "shortcut-new-document", "shortcut-next-tab", "shortcut-open", "shortcut-open-tab", "shortcut-prev-tab",
      "shortcut-search", "shortcut-settings", "shortcut-sidebar", "shortcut-sync", "space-ai-writing", "space-diary",
    ]);
  });

  it("同步与云端 = S3 + 同步策略 + 云端回收 + 同步诊断（不再含备份/回收站保留天数）", () => {
    expect(itemIds("sync").sort()).toEqual([
      "gc-interval-hours", "gc-log", "gc-mirror", "gc-retention-days", "gc-status", "s3-config",
      "sync-auto-interval", "sync-auto-mode", "sync-diagnostics", "sync-enabled",
    ]);
    expect(itemIds("sync")).not.toContain("trash-auto-purge-days");
  });

  it("备份与恢复 = 整库备份/恢复 + 云端恢复 + 自动备份 + 历史快照 + 便携包（历史在迁入迁出之前）", () => {
    expect(itemIds("backup").sort()).toEqual([
      "auto-backup", "auto-backup-enabled", "auto-backup-interval", "auto-backup-keep",
      "backup-export", "backup-import", "backup-last-result", "backup-portable-export", "backup-portable-import",
      "backup-restore", "backup-restore-dir", "backup-usage",
      "history-cleanup-interval", "history-max-snapshots", "history-retention-days",
      "history-snapshot-interval", "history-stats",
    ]);
    const backup = blockOf("backup");
    expect(backup).toContain("<HistorySection c={c} />");
    expect(backup.indexOf("<HistorySection c={c} />")).toBeLessThan(backup.indexOf('title="迁入迁出（便携包）"'));
  });

  it("清理与维护 = 回收站 / 全文搜索 / 数据体检 / 重建 / 扫描 / 日志", () => {
    expect(itemIds("maintenance").sort()).toEqual([
      "data-rebuild", "data-scan-interval", "history-data-health", "logs-main", "search-rebuild", "trash-auto-purge-days",
    ]);
  });

  it("浏览器端是独立分类，只放启用/打开浏览器", () => {
    expect(itemIds("browser").sort()).toEqual(["browser-enabled", "browser-open"]);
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

  it("每个 itemId 只属于一个分类，且注册表分类都能在面板找到分支", () => {
    const categories = ["general", "sync", "backup", "maintenance", "ai", "browser", "about"];
    const seen = new Map<string, string>();
    for (const category of categories) {
      const ids = category === "general" ? [...itemIds(category), ...shortcutIds] : itemIds(category);
      for (const id of ids) {
        expect(seen.has(id), "重复归属：" + id).toBe(false);
        seen.set(id, category);
      }
    }
    for (const item of SETTING_ITEMS) {
      expect(seen.get(item.id), item.id + " 的注册分类与实际分支不一致").toBe(item.category);
    }
  });
});