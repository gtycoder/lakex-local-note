import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { filterSettingsNav, SETTING_ITEMS, searchSettingItems } from "./settingsSearch";
import { DISPLAY_ONLY_SHORTCUTS, SHELL_COMMANDS } from "../../lib/shortcuts/registry";

/**
 * 261112 R2-S7：设置分组 JSX 已从 app/SettingsPanel.tsx 拆到 app/settings/sections/*.tsx。
 * 261227：扫描面加入 UpdateCenter.tsx（更新中心也在设置「关于与更新」页里）。
 * itemId/name 扫描器按 JSX 括号配对读开标签（属性里的箭头函数 `=>` 不会提前截断）。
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

interface SettingRowDeclaration {
  id: string;
  file: string;
  name: { kind: "literal" | "prefix" | "dynamic"; text: string };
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

/** 页面标题声明 → 可比较的静态文本：字面量取全文；模板/JSX/拼接取静态前缀。 */
function readDeclaredName(attrs: string): SettingRowDeclaration["name"] {
  const literal = /\bname="([^"]*)"/.exec(attrs);
  if (literal) return { kind: "literal", text: literal[1] };
  const expression = readBraceAttribute(attrs, "name");
  if (expression === null) return { kind: "dynamic", text: "" };
  if (expression.startsWith("`")) {
    const body = expression.slice(1);
    const end = body.indexOf("${");
    const close = body.indexOf("`");
    const cutoff = end >= 0 ? end : close;
    const text = (cutoff >= 0 ? body.slice(0, cutoff) : body).trim();
    return text ? { kind: "prefix", text } : { kind: "dynamic", text: "" };
  }
  if (expression.startsWith("<>")) {
    const body = expression.slice(2);
    const cutoff = body.search(/[<{]/);
    const text = (cutoff >= 0 ? body.slice(0, cutoff) : body).trim();
    return text ? { kind: "prefix", text } : { kind: "dynamic", text: "" };
  }
  if (expression.startsWith("\"")) {
    const body = expression.slice(1);
    const end = body.indexOf("\"");
    const text = (end >= 0 ? body.slice(0, end) : body).trim();
    return text ? { kind: "prefix", text } : { kind: "dynamic", text: "" };
  }
  return { kind: "dynamic", text: "" };
}

function readSettingRows(): SettingRowDeclaration[] {
  const rows: SettingRowDeclaration[] = [];
  for (const { file, source } of SETTINGS_SOURCES) {
    for (const { attrs } of readOpeningTags(source)) {
      const id = /\bitemId="([^"]+)"/.exec(attrs)?.[1];
      if (!id) continue;
      rows.push({ id, file, name: readDeclaredName(attrs) });
    }
  }
  return rows;
}

const shortcutIds = [
  ...SHELL_COMMANDS.map((command) => command.settingId),
  ...DISPLAY_ONLY_SHORTCUTS.map((row) => row.settingId),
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
    // 261116：S3 的全部字段收进「同步服务配置」弹窗 ⇒ 注册表里只剩一条常驻条目，字段同义词并进它的 keywords。
    expect(searchSettingItems("sk").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("endpoint").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("bucket").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("前缀").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("minio").map((h) => h.id)).toContain("s3-config");
    expect(searchSettingItems("路径").map((h) => h.id)).toContain("about-data-dir");
    expect(searchSettingItems("回收 窗口").map((h) => h.id)).toContain("gc-retention-days");
    expect(searchSettingItems("回收 不存在的词")).toEqual([]);
    // 261110 新增：默认空间（启动进入的空间）
    expect(searchSettingItems("默认空间").map((h) => h.id)).toContain("editor-default-space");
    expect(searchSettingItems("启动 空间").map((h) => h.id)).toContain("editor-default-space");
    // 261227：搜索标题对齐页面可见标题；旧叫法继续留在 keywords 里可搜。
    expect(searchSettingItems("迁出：导出便携包").map((h) => h.id)).toContain("backup-portable-export");
    expect(searchSettingItems("导出便携包").map((h) => h.id)).toContain("backup-portable-export");
    expect(searchSettingItems("AI API Key").map((h) => h.id)).toContain("ai-api-key");
    expect(searchSettingItems("数据库快照占用").map((h) => h.id)).toContain("backup-usage");
    // 261227：更新中心（关于与更新页）入口此前不在搜索索引，现已补齐。
    expect(searchSettingItems("检查更新").map((h) => h.id)).toContain("update-check");
    expect(searchSettingItems("自动检查").map((h) => h.id)).toContain("update-auto-check");
    expect(searchSettingItems("更新日志").map((h) => h.id)).toContain("update-release-notes");
  });

  it("空查询返回全量，limit 生效", () => {
    expect(searchSettingItems("   ").length).toBe(SETTING_ITEMS.length);
    expect(searchSettingItems("同步", 3).length).toBeLessThanOrEqual(3);
  });

  it("注册表与 SettingsPanel/分组/UpdateCenter 的 itemId 不漂移（改名/删行必须同步这里）", () => {
    const src = readSettingsItemSources();
    const inJsx = new Set([...src.matchAll(/itemId="([^"]+)"/g)].map((m) => m[1]));
    // 261114：快捷键行由 src/lib/shortcuts/registry.ts 生成（itemId={settingId}），
    // 静态 itemId="…" 扫不到 ⇒ 把注册表里的设置行 id 并入扫描面；并反向断言它们已登记。
    const registryShortcutIds = new Set(shortcutIds);
    for (const id of registryShortcutIds) inJsx.add(id);
    // 动态 itemId 只允许这两处（ShortcutsSection 从注册表展开）；新增动态 id 会在这里被要求补进扫描面。
    const dynamicItemIds = [...src.matchAll(/itemId=\{([^}]+)\}/g)].map((m) => m[1].trim()).sort();
    expect(dynamicItemIds).toEqual(["command.settingId", "row.settingId"]);
    const inRegistry = new Set(SETTING_ITEMS.map((item) => item.id));
    expect([...registryShortcutIds].filter((id) => !inRegistry.has(id))).toEqual([]);
    expect([...inRegistry].filter((id) => !inJsx.has(id))).toEqual([]);
    expect([...inJsx].filter((id) => !inRegistry.has(id))).toEqual([]);
    expect(inRegistry.size).toBe(SETTING_ITEMS.length); // id 唯一
  });

  it("页面每条设置行的标题与搜索条目同源：名称一致、按页面标题能搜到该行", () => {
    const rows = readSettingRows();
    expect(rows.length).toBeGreaterThan(50);
    for (const row of rows) {
      const entry = SETTING_ITEMS.find((item) => item.id === row.id);
      expect(entry, `${row.file}: ${row.id} 有页面声明但无搜索条目`).toBeTruthy();
      if (row.name.kind === "literal") {
        expect(entry!.label, `${row.file}: ${row.id} 搜索标题与页面标题不一致`).toBe(row.name.text);
        const hits = searchSettingItems(row.name.text, SETTING_ITEMS.length).map((item) => item.id);
        expect(hits, `${row.file}: 搜「${row.name.text}」没有命中 ${row.id}`).toContain(row.id);
      } else if (row.name.kind === "prefix") {
        expect(
          entry!.label.startsWith(row.name.text) || row.name.text.startsWith(entry!.label),
          `${row.file}: ${row.id} 搜索标题「${entry!.label}」与页面标题前缀「${row.name.text}」不一致`,
        ).toBe(true);
      }
    }
  });

  it("快捷键设置行标题/id 直接来自 shortcuts/registry.ts（不再手抄第二份）", () => {
    const expected = [
      ...SHELL_COMMANDS.map((command) => ({ id: command.settingId, label: command.label })),
      ...DISPLAY_ONLY_SHORTCUTS.map((row) => ({ id: row.settingId, label: row.label })),
    ];
    for (const row of expected) {
      const entry = SETTING_ITEMS.find((item) => item.id === row.id);
      expect(entry, row.id).toMatchObject({ category: "general", label: row.label });
    }
    const shortcutEntries = SETTING_ITEMS.filter((item) => item.id.startsWith("shortcut-"));
    expect(shortcutEntries).toHaveLength(expected.length);
  });

  it("每条都有分类、标题与定位锚点", () => {
    const categories = new Set(["general", "maintenance", "sync", "backup", "ai", "browser", "about"]);
    for (const item of SETTING_ITEMS) {
      expect(categories.has(item.category)).toBe(true);
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.id).toMatch(/^[a-z0-9-]+$/);
    }
  });
});
