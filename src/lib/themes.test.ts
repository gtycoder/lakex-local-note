import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { DEFAULT_THEME_ID, LAKE_THEMES, isLakeThemeId, isSkinPackId, isThemeSelectableId, themeById } from "./themes";

/**
 * 主题注册表护栏（261116）：新增主题 = 加一个 CSS 文件 + 注册表一行（见 themes.ts 注释）。
 * 这里把「注册了但没 CSS」和「预览色写坏」挡在门禁里 —— 否则切主题会静默退回 light。
 */
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const HEX = /^#[0-9a-f]{6}$/i;

describe("LAKE_THEMES 注册表", () => {
  it("id 唯一、默认主题存在", () => {
    const ids = LAKE_THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(DEFAULT_THEME_ID);
    expect(isLakeThemeId(DEFAULT_THEME_ID)).toBe(true);
    expect(isLakeThemeId("nope")).toBe(false);
  });

  it("每个主题都有样式资产：经典主题在入口 CSS，按需皮肤在 public/skins", () => {
    // 移动端保持既有口径：经典暖色仅桌面可用；其余主题两端都提供。
    for (const theme of LAKE_THEMES) {
      const desktopDir = theme.deferred ? path.join(ROOT, "..", "public", "skins", "desktop") : path.join(ROOT, "styles/themes");
      const desktop = path.join(desktopDir, theme.id + ".css");
      expect(existsSync(desktop), desktop).toBe(true);
      if (theme.mobileSupported === false) continue;
      const mobileDir = theme.deferred ? path.join(ROOT, "..", "public", "skins", "mobile") : path.join(ROOT, "mobile/theme");
      const mobile = path.join(mobileDir, theme.id + ".css");
      expect(existsSync(mobile), mobile).toBe(true);
    }
  });

  it("预览色是合法 hex，未知 id 回退到默认主题", () => {
    for (const theme of LAKE_THEMES) {
      for (const value of Object.values(theme.preview)) expect(value).toMatch(HEX);
      expect(theme.label.length).toBeGreaterThan(0);
    }
    expect(themeById("nope").id).toBe(DEFAULT_THEME_ID);
  });
});
describe("自定义皮肤包 id 契约（261227）", () => {
  it("合法 slug 可作为 settings.theme；内置 id 不得被自定义包占用", () => {
    expect(isSkinPackId("amber-dusk")).toBe(true);
    expect(isSkinPackId("my-skin-2")).toBe(true);
    expect(isThemeSelectableId("amber-dusk")).toBe(true);
    for (const theme of LAKE_THEMES) {
      expect(isSkinPackId(theme.id), theme.id).toBe(false);
      expect(isThemeSelectableId(theme.id), theme.id).toBe(true);
    }
    for (const bad of ["ab", "A", "a b", "skin-", "-skin", "1skin", "a".repeat(33), "light", "paper", ""]) {
      expect(isSkinPackId(bad), bad).toBe(false);
    }
  });
});
