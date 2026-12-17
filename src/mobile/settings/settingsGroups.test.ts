/**
 * 移动端设置分组（261217 彻底重组）：搜索 + 通用 / 同步与云端 / 备份与恢复 / 清理与维护 / AI 助手 / 关于与更新。
 * 原「外观 / 历史 / 资源管理 / 回收站」并入相应新一级；回收站列表与保留天数归「清理与维护」。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => readFileSync(path.join(process.cwd(), rel), "utf8");
const DRAWER = read("src/mobile/settings/SettingsDrawer.tsx") + "\n" + read("src/mobile/settings/settingsMenu.ts");
const DRAWER_ONLY = read("src/mobile/settings/SettingsDrawer.tsx");
const BASIC = read("src/mobile/settings/BasicSettingsSections.tsx");
const S3 = read("src/mobile/settings/S3SettingsSection.tsx");

const VIEW_TYPE = DRAWER.match(/export type SettingsView =([\s\S]*?);/)?.[1] ?? "";
const menuLabelsInOrder = (): string[] =>
  [...DRAWER.matchAll(/\{ key: "[a-z0-9]+", label: "([^"]+)"/g)].map((m) => m[1]);
const viewBlock = (name: string): string => {
  const start = DRAWER_ONLY.indexOf('{view === "' + name + '"');
  if (start < 0) throw new Error("view block missing: " + name);
  const rest = DRAWER_ONLY.slice(start);
  const next = rest.slice(1).search(/\{view === "[a-z]+"/);
  return next < 0 ? rest : rest.slice(0, next + 1);
};

describe("移动端设置分组（261217 重组后）", () => {
  it("根页 = 搜索 + 6 个新一级，旧一级入口全部消失", () => {
    expect(menuLabelsInOrder()).toEqual([
      "搜索", "通用", "同步与云端", "备份与恢复", "清理与维护", "AI 助手", "关于与更新",
    ]);
    for (const old of ["editor", "appearance", "history", "resources", "trash", "s3"]) {
      expect(VIEW_TYPE).not.toContain('"' + old + '"');
    }
    expect(DRAWER).not.toContain('view === "appearance"');
    expect(DRAWER).not.toContain('view === "history"');
    expect(DRAWER).not.toContain('view === "resources"');
    expect(DRAWER).not.toContain('view === "trash"');
    expect(DRAWER).not.toContain('view === "s3"');
  });

  it("通用 = 外观 + 编辑器 + 标签页 / 附件 / 启动与空间", () => {
    const general = viewBlock("general");
    expect(general).toContain("<AppearanceSettingsSection");
    expect(BASIC).toContain('itemId="appearance-theme"');
    expect(general).toContain('itemId="editor-font-size"');
    expect(general).toContain('itemId="editor-default-space"');
    expect(general).toContain('itemId="space-ai"');
    expect(general).toContain('itemId="space-diary"');
    expect(general).toContain('itemId="editor-pin-quick-note"');
  });

  it("清理与维护 = 回收站（保留天数 + 列表）+ 资源 + 缓存 + 数据诊断", () => {
    const maintenance = viewBlock("maintenance");
    expect(maintenance).toContain("<TrashRetentionItem />");
    expect(maintenance).toContain("<TrashList");
    for (const id of ["resources-usage", "resources-clean", "resources-missing-bodies", "resources-missing-quicknotes"]) {
      expect(maintenance).toContain('itemId="' + id + '"');
    }
    expect(maintenance).toContain("<CacheCleanupSection");
    expect(maintenance).toContain("<DataDiagnosticsSection");
    expect(maintenance).not.toContain('itemId="resources-gc"');
  });

  it("同步与云端 = S3 / 同步策略 / 诊断 + 云端回收；不再有回收站保留天数/恢复动作", () => {
    const sync = viewBlock("sync");
    expect(sync).toContain("<S3SettingsSection");
    expect(sync).toContain('itemId="resources-gc"');
    expect(sync).toContain("cloudCleanup={");
    expect(sync).not.toContain("从云端恢复（换机或数据损坏）");
    expect(S3).not.toContain("TrashRetentionItem");
    expect(S3).toContain('title="云端回收"');
  });

  it("备份与恢复 = 恢复 + 缺数据 + 历史快照 + 便携包 + 换机", () => {
    const backup = viewBlock("backup");
    expect(backup).toContain('title="恢复"');
    expect(backup).toContain('title="修复缺失数据"');
    expect(backup).toContain("<HistorySettingsSection");
    expect(backup).toContain("<PortableExportBlock />");
    expect(backup).toContain("<PortableImportSection");
    expect(backup).toContain("<UninstallTransferSection />");
    expect(backup.indexOf("<HistorySettingsSection")).toBeLessThan(backup.indexOf("迁入迁出"));
  });

  it("关于与更新 = 更新中心 + 关于；缓存/数据诊断/卸载换机已移出", () => {
    const about = DRAWER_ONLY.slice(DRAWER_ONLY.indexOf('{view === "about"'));
    expect(about).toContain("<AboutSettingsSection appInfo={appInfo} />");
    const aboutBody = BASIC.slice(BASIC.indexOf("export function AboutSettingsSection("), BASIC.indexOf("export function CacheCleanupSection("));
    expect(aboutBody).toContain("<UpdateCenterSection appInfo={appInfo}");
    expect(aboutBody).not.toContain('title="清理缓存"');
    expect(aboutBody).not.toContain('title="数据诊断"');
    expect(aboutBody).not.toContain('title="卸载与换机"');
    expect(aboutBody).toContain('title="关于"');
  });

  it("数据加载 flags 跟新视图走：history → backup；资源/缓存/诊断 → maintenance", () => {
    expect(DRAWER).toContain('historyOpen: open && view === "backup"');
    expect(DRAWER).toContain('resourcesOpen: open && view === "maintenance"');
    expect(DRAWER).toContain('cacheOpen: open && view === "maintenance"');
    expect(DRAWER).toContain('useMissingBodies(open && view === "maintenance")');
    expect(DRAWER).toContain('useS3SettingsForm(open && view === "sync")');
  });
});
