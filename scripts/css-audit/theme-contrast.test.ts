import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { LAKE_THEMES } from "../../src/lib/themes";
import {
  REPO_ROOT, THEME_MATRIX, UNSUPPORTED_THEME_PLATFORMS, buildContrastReport, compositeColor, contrastRatio, formatHumanContrastReport,
  parseCssColor, parseThemeColors, parseCliArgs, relativeLuminance, resolveThemeColor,
} from "./theme-contrast.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "theme-contrast.mjs");

describe("颜色解析与对比度公式", () => {
  it("黑白对比度 21:1；#777/#fff < 4.5；支持 hex/rgb/rgba 与 alpha 合成", () => {
    expect(contrastRatio(parseCssColor("#000000")!, parseCssColor("#ffffff")!)).toBeCloseTo(21, 5);
    expect(contrastRatio(parseCssColor("#777777")!, parseCssColor("#ffffff")!)).toBeLessThan(4.5);
    expect(parseCssColor("rgb(255 0 0 / 50%)")).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(compositeColor(parseCssColor("rgba(0,0,0,.5)")!, parseCssColor("#ffffff")!)).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 });
    expect(relativeLuminance(parseCssColor("#ffffff")!)).toBeCloseTo(1, 8);
    expect(parseCssColor("not-a-color")).toBeNull();
  });

  it("解析主题根块：忽略组件覆盖块，支持 @layer、var() 回退与 color-mix", () => {
    const css = [
      "/* :root { --lake-text-1: #000; } 注释里的不算 */",
      "@layer tokens { :root, [data-theme=\"light\"] { --lake-accent: #3366cc; --lake-text-1: var(--lake-accent); --lake-tint: rgba(0,0,0,.2); --lake-fallback: var(--missing, #777777); --lake-mix: color-mix(in srgb, #ffffff 50%, #000000); } }",
      "@layer skins { html[data-skin=\"x\"][data-theme], html[data-skin=\"x\"][data-theme] body { --lake-text-2: #111111; } }",
      "html[data-skin=\"x\"][data-theme] .app-shell { --lake-text-1: #eeeeee; }",
    ].join("\n");
    const rootVars = parseThemeColors(css, [":root", '[data-theme="light"]']);
    expect(rootVars["--lake-text-1"]).toBe("var(--lake-accent)");
    expect(resolveThemeColor(rootVars, "text-1")).toEqual({ r: 51, g: 102, b: 204, a: 1 });
    expect(resolveThemeColor(rootVars, "fallback")).toEqual({ r: 119, g: 119, b: 119, a: 1 });
    expect(resolveThemeColor(rootVars, "mix")).toEqual({ r: 128, g: 128, b: 128, a: 1 });
    const skinVars = parseThemeColors(css, ['html[data-skin="x"][data-theme]']);
    expect(skinVars).toEqual({ "--lake-text-2": "#111111" }); // 组件覆盖块的 --lake-text-1 不进根令牌
  });
});

describe("内置主题矩阵与 AA 合同", () => {
  it("覆盖注册表全部 7 套主题：桌面 7、移动支持项、暖色移动端明确标为不支持", () => {
    const desktop = THEME_MATRIX.filter((entry) => entry.platform === "desktop").map((entry) => entry.id).sort();
    const mobile = THEME_MATRIX.filter((entry) => entry.platform === "mobile").map((entry) => entry.id).sort();
    expect(desktop).toEqual(LAKE_THEMES.map((theme) => theme.id).sort());
    expect(desktop).toHaveLength(7);
    expect(mobile).toEqual(LAKE_THEMES.filter((theme) => theme.mobileSupported !== false).map((theme) => theme.id).sort());
    expect(UNSUPPORTED_THEME_PLATFORMS).toEqual([{ id: "warm", platform: "mobile" }]);
  });

  it("当前主题文件在 AA 合同面全部通过；已知 advisory 差距如实保留（不靠改主题色刷绿）", () => {
    const report = buildContrastReport(REPO_ROOT);
    expect(report.errors).toEqual([]);
    expect(report.contractFailures).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.themes).toHaveLength(13);
    expect(report.summary.checks).toBeGreaterThan(300);
    // 合同面：桌面每套 24 文字×表面 + 2（选中/主色浅底）= 26；移动每套 12 + 2 + 3（text-4 meta）= 17。
    expect(report.themes.filter((theme) => theme.platform === "desktop").every((theme) => theme.checks.filter((check) => check.kind === "aa").length === 26)).toBe(true);
    expect(report.themes.filter((theme) => theme.platform === "mobile").every((theme) => theme.checks.filter((check) => check.kind !== "advisory").length === 17)).toBe(true);
    const gaps = new Set(report.advisoryGaps.map((row) => row.platform + ":" + row.theme + ":" + row.foreground + "/" + row.background));
    expect(gaps.has("desktop:chat:text-4/bg-canvas")).toBe(true);
    expect(gaps.has("mobile:light:text-on-accent/accent-ink")).toBe(true);
    const human = formatHumanContrastReport(report);
    expect(human).toContain("desktop proof");
    expect(human).toContain("advisory");
    expect(human).not.toMatch(/modify|写入主题/);
  });

  it("CLI --json --check 输出可解析 JSON 且当前通过；非法参数报错", () => {
    const run = spawnSync(process.execPath, [script, "--json", "--check"], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(run.status).toBe(0);
    const report = JSON.parse(run.stdout);
    expect(report.ok).toBe(true);
    expect(report.themes).toHaveLength(13);
    expect(report.unsupported).toEqual([{ id: "warm", platform: "mobile" }]);
    expect(parseCliArgs(["--json", "--check"])).toEqual({ json: true, check: true, help: false });
    expect(() => parseCliArgs(["--nope"])).toThrow(/未知参数/);
  });
});
