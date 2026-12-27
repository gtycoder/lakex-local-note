/** 261227：移动端皮肤管理必须保持懒加载边界，不得把校验器/存储塞进 mobile entry 静态图。 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => readFileSync(path.join(process.cwd(), rel), "utf8");

describe("移动端皮肤管理懒加载护栏（261227）", () => {
  it("BasicSettingsSections 用 lazy(() => import()) 引入 Sheet，不静态 import store/schema", () => {
    const basic = read("src/mobile/settings/BasicSettingsSections.tsx");
    expect(basic).toContain('const MobileSkinPackSheet = lazy(() => import("./MobileSkinPackSheet"))');
    expect(basic).not.toMatch(/^import[^\n]*skinPack(Store|Schema)/m);
    expect(basic).not.toMatch(/^import[^\n]*MobileSkinPackSheet"/m);
    expect(basic).toContain('itemId="appearance-skin-packs"');
    expect(basic).toContain('<Suspense fallback={null}>');
  });

  it("入口静态图用到的 theme/runtime 不 import skinPackSchema；systemBars 不再按原始 theme 字符串判暗色", () => {
    const runtime = read("src/lib/skinPackRuntime.ts");
    const theme = read("src/lib/theme.ts");
    expect(runtime).not.toMatch(/(?:from|import\()\s*"\.\/skinPackSchema"/);
    expect(theme).not.toMatch(/(?:from|import\()\s*"\.\/skinPackSchema"/);
    expect(read("src/mobile/native/systemBars.ts")).toContain("dark: boolean");
  });

  it("移动端管理 Sheet 只复用 mb-* / MobileSheet / PickerSheet / Field，不引桌面组件或样式", () => {
    const sheet = read("src/mobile/settings/MobileSkinPackSheet.tsx");
    expect(sheet).toContain('import { MobileSheet } from "../ui/MobileSheet"');
    expect(sheet).toContain('import { PickerSheet } from "../ui/PickerSheet"');
    expect(sheet).toContain('import { Field } from "../ui/settingsPrimitives"');
    expect(sheet).not.toMatch(/from "\.\.\/\.\.\/components\//);
    expect(sheet).not.toMatch(/from "\.\.\/\.\.\/styles\//);
    expect(sheet).toContain('"mb-segment__item"');
    const css = read("src/mobile/settings/skinPackUi.css");
    expect(css).not.toContain("!important");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("移动端内置 chip 列表仍为 6 项 + 纯黑（OLED）", () => {
    const basic = read("src/mobile/settings/BasicSettingsSections.tsx");
    const start = basic.indexOf("export function AppearanceSettingsSection");
    const end = basic.indexOf("export function HistorySettingsSection");
    const section = basic.slice(start, end);
    expect(section).toContain('themesForPlatform("mobile")');
    expect(section).toContain("themes.map((theme) => {");
    expect(section).toContain('aria-label="纯黑（OLED）"');
    expect(section).toContain("纯黑</button>");
    expect(read("src/lib/themes.ts")).toContain('id: "warm"');
    expect(read("src/lib/themes.ts")).toContain("mobileSupported: false");
  });
});