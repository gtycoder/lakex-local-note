/**
 * 移动端设置分组（261217 用户定稿）：更新中心与清理缓存并入「关于」；历史并入备份与同步分组；
 * 不再有「导入」分组（接收其它 App Markdown 的功能与默认笔记本设置已移除）。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => readFileSync(path.join(process.cwd(), rel), "utf8");
const DRAWER = read("src/mobile/settings/SettingsDrawer.tsx") + "\n" + read("src/mobile/settings/settingsMenu.ts");
const BASIC = read("src/mobile/settings/BasicSettingsSections.tsx");

const VIEW_TYPE = DRAWER.match(/export type SettingsView =([\s\S]*?);/)?.[1] ?? "";

const menuLabelsInOrder = (): string[] =>
  [...DRAWER.matchAll(/\{ key: "[a-z0-9]+", label: "([^"]+)"/g)].map((m) => m[1]);

describe("移动端设置分组", () => {
  it("根页 = 搜索 + 9 项（261217 搜索入口居首位）；更新/缓存/导入不再是独立设置项", () => {
    expect(menuLabelsInOrder()).toEqual([
      "搜索", "常规", "外观", "云端与同步", "备份与恢复", "历史", "资源管理", "回收站", "AI 助手", "关于",
    ]);
    expect(VIEW_TYPE).not.toContain('"update"');
    expect(VIEW_TYPE).not.toContain('"cache"');
    expect(VIEW_TYPE).not.toContain('"import"');
    expect(DRAWER).not.toContain('view === "update"');
    expect(DRAWER).not.toContain('view === "cache"');
    expect(DRAWER).not.toContain('view === "import"');
  });

  it("关于页顺序 = 清理缓存 → 更新 → 关于", () => {
    const cacheAt = BASIC.indexOf('title="清理缓存"');
    const updateAt = BASIC.indexOf("<UpdateCenterSection");
    const aboutAt = BASIC.indexOf('title="关于"');
    expect(cacheAt).toBeGreaterThan(-1);
    expect(updateAt).toBeGreaterThan(cacheAt);
    expect(aboutAt).toBeGreaterThan(updateAt);
    // 关于页拿到缓存的统计/动作与 appInfo（更新中心同 props）
    expect(DRAWER).toContain("cacheSummary={cacheSummary}");
    expect(DRAWER).toContain("clearCache={clearCache}");
    expect(BASIC).toContain("UpdateCenterSection appInfo={appInfo}");
  });

  it("历史并入 备份与恢复 分组卡（s3 / backup / history）", () => {
    expect(DRAWER).toContain('["s3", "backup", "history"]');
    expect(DRAWER).not.toContain('["history", "import"]');
  });

  it("导入分组与默认笔记本设置已移除；关于页不再有更新中心独立入口", () => {
    expect(DRAWER).not.toContain("DefaultNotebookPickerSheet");
    expect(DRAWER).not.toContain("默认笔记本");
    expect(DRAWER).not.toContain("importSettings");
    expect(DRAWER).not.toContain("UpdateCenterSection");
  });

  it("261106 无标签分组（标签已搬到一级标签页）", () => {
    expect(DRAWER).not.toContain('{ key: "tags"');
    expect(VIEW_TYPE).not.toContain('"tags"');
    expect(DRAWER).not.toContain("TagsSettingsSection");
  });

  it("「云端与同步」不再包含恢复动作；「备份与恢复」有从云端恢复 + 缺正文/缺小记引用", () => {
    const s3Start = DRAWER.indexOf('{view === "s3" && (');
    const backupStart = DRAWER.indexOf('{view === "backup" && (');
    const aboutStart = DRAWER.indexOf('{view === "about" && ');
    expect(s3Start).toBeGreaterThan(-1);
    expect(backupStart).toBeGreaterThan(s3Start);
    expect(aboutStart).toBeGreaterThan(backupStart);
    const s3Body = DRAWER.slice(s3Start, backupStart) + read("src/mobile/settings/S3SettingsSection.tsx");
    const backupBody = DRAWER.slice(backupStart, aboutStart);
    expect(s3Body).not.toContain("从云端恢复（换机或数据损坏）");
    expect(backupBody).toContain("从云端恢复（换机或数据损坏）");
    expect(backupBody).toContain("缺正文 / 缺小记");
    expect(backupBody).toContain('setView("resources")');
    expect(backupBody).toContain("missingBodies.reload()");
  });

  it("备份与恢复拆三组：恢复 / 修复缺失数据 / 迁入迁出（便携包 = 跨端唯一出入口，含导出+导入）", () => {
    const backupStart = DRAWER.indexOf('{view === "backup" && (');
    const backupBody = DRAWER.slice(backupStart, DRAWER.indexOf('{view === "about" && '));
    expect(backupBody).toContain('title="恢复"');
    expect(backupBody).toContain("修复缺失数据");
    expect(backupBody).toContain("迁入迁出（便携包）");
    expect(backupBody).toContain("<PortableExportBlock />");
    expect(backupBody).toContain("<PortableImportSection");
    expect(backupBody).not.toContain("自动备份设置");
    expect(backupBody).not.toContain("移动端不提供整库自动备份");
  });

  it("view 联合类型包含 backup（新增子页不是死代码）", () => {
    expect(VIEW_TYPE).toContain('"backup"');
  });
});
