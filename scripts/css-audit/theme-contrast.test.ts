import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { LAKE_THEMES } from "../../src/lib/themes";
import {
  REPO_ROOT, THEME_MATRIX, UNSUPPORTED_THEME_PLATFORMS, analyzeThemeContrast, buildContrastReport, compositeColor, contrastRatio, formatHumanContrastReport,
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

  it("当前主题文件在 AA 合同面全部通过；仅保留 desktop text-4 的 intentional advisory，mobile 实心钮已过 AA", () => {
    const report = buildContrastReport(REPO_ROOT);
    expect(report.errors).toEqual([]);
    expect(report.contractFailures).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.themes).toHaveLength(13);
    expect(report.summary.checks).toBeGreaterThan(300);
    // 合同面：桌面每套 24 文字×表面 + 2（选中/主色浅底）= 26；移动每套 12 + 2 + 3（text-4 meta）= 17。
    expect(report.themes.filter((theme) => theme.platform === "desktop").every((theme) => theme.checks.filter((check) => check.kind === "aa").length === 26)).toBe(true);
    expect(report.themes.filter((theme) => theme.platform === "mobile").every((theme) => theme.checks.filter((check) => check.kind !== "advisory").length === 17)).toBe(true);
    // 桌面 text-4 是 AGENTS §3#14 规定不得提亮的 intentional：保留 16 条，且全部归为 intentional。
    expect(report.advisoryGaps).toHaveLength(16);
    expect(report.advisoryGaps.every((row) => row.platform === "desktop" && row.foreground === "text-4" && row.advisoryClass === "intentional")).toBe(true);
    expect(report.summary.advisoryIntentional).toBe(16);
    expect(report.summary.advisoryFixable).toBe(0);
    const gaps = new Set(report.advisoryGaps.map((row) => row.platform + ":" + row.theme + ":" + row.foreground + "/" + row.background));
    expect(gaps.has("desktop:chat:text-4/bg-canvas")).toBe(true);
    expect(gaps.has("desktop:dark:text-4/bg-hover")).toBe(true);
    // 261227：移动 light/dark/chat 的 accent-ink 微调到 #3270ea 后，白字实心钮全部 ≥ 4.5，可修 advisory 清零。
    expect(report.advisoryGaps.some((row) => row.foreground === "text-on-accent")).toBe(false);
    for (const id of ["light", "dark", "chat"]) {
      const theme = report.themes.find((item) => item.platform === "mobile" && item.id === id);
      const button = theme?.checks.find((check) => check.kind === "advisory" && check.foreground === "text-on-accent" && check.background === "accent-ink");
      expect(button?.advisoryClass).toBe("fixable");
      expect(button?.pass).toBe(true);
      expect(button?.ratio).toBeGreaterThanOrEqual(4.5);
    }
    const human = formatHumanContrastReport(report);
    expect(human).toContain("desktop proof");
    expect(human).toContain("advisory");
    expect(human).toContain("intentional");
    expect(human).toContain("intentional 16 / fixable 0");
    expect(human).not.toContain("[advisory:fixable]");
    expect(human).not.toMatch(/modify|写入主题/);
  });

  it("CLI --json --check 输出可解析 JSON 且当前通过；非法参数报错", () => {
    const run = spawnSync(process.execPath, [script, "--json", "--check"], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(run.status).toBe(0);
    const report = JSON.parse(run.stdout);
    expect(report.ok).toBe(true);
    expect(report.themes).toHaveLength(13);
    expect(report.unsupported).toEqual([{ id: "warm", platform: "mobile" }]);
    expect(report.summary.advisoryFixable).toBe(0);
    expect(report.summary.advisoryIntentional).toBe(16);
    expect(parseCliArgs(["--json", "--check"])).toEqual({ json: true, check: true, help: false });
    expect(() => parseCliArgs(["--nope"])).toThrow(/未知参数/);
  });

  it("advisory 分类：桌面 text-4 = intentional，低对比实心钮 = fixable（不影响合同面 ok）", () => {
    const root = mkdtempSync(path.join(tmpdir(), "lake-theme-contrast-"));
    try {
      mkdirSync(path.join(root, "src/mobile/theme"), { recursive: true });
      mkdirSync(path.join(root, "src/styles/themes"), { recursive: true });
      const surfaceTokens = [
        "--lake-bg-canvas: #ffffff; --lake-bg-panel: #ffffff; --lake-bg-block: #f6f6f6;",
        "--lake-bg-subtle: #fafafa; --lake-bg-hover: #f6f6f6; --lake-bg-window: #f4f4f4;",
        "--lake-text-1: #222222; --lake-text-2: #5f6368; --lake-text-3: #6b7075; --lake-text-4: #8a8e93;",
        "--lake-text-on-accent: #ffffff; --lake-accent: #3575f0; --lake-accent-ink: #3575f0;",
        "--lake-accent-text: #2b5ec7; --lake-accent-tint: #e8f0fe;",
        "--lake-fg-selected: #2b5ec7; --lake-bg-selected: #e8f0fe;",
      ].join(" ");
      writeFileSync(path.join(root, "src/mobile/theme/tokens.css"), ":root { " + surfaceTokens + " }\n");
      writeFileSync(path.join(root, "src/mobile/theme/light.css"), ":root, [data-theme=\"light\"] { --lake-bg-canvas: #ffffff; }\n");
      writeFileSync(path.join(root, "src/styles/themes/base.css"), ":root { " + surfaceTokens + " }\n");
      writeFileSync(path.join(root, "src/styles/themes/light.css"), ":root, [data-theme=\"light\"] { --lake-bg-canvas: #ffffff; }\n");
      const mobile = analyzeThemeContrast(root, {
        id: "light", platform: "mobile", sources: [
          { file: "src/mobile/theme/tokens.css", selectors: [":root"] },
          { file: "src/mobile/theme/light.css", selectors: [":root", '[data-theme="light"]'] },
        ],
      });
      const mobileButton = mobile.checks.find((check) => check.kind === "advisory");
      expect(mobileButton?.advisoryClass).toBe("fixable");
      expect(mobileButton?.pass).toBe(false);
      expect(mobile.failures.map((check) => check.advisoryClass)).toEqual(["fixable"]);
      expect(mobile.checks.filter((check) => check.kind !== "advisory").every((check) => check.pass)).toBe(true);

      const desktop = analyzeThemeContrast(root, {
        id: "light", platform: "desktop", sources: [
          { file: "src/styles/themes/base.css", selectors: [":root"] },
          { file: "src/styles/themes/light.css", selectors: [":root", '[data-theme="light"]'] },
        ],
      });
      const text4 = desktop.checks.find((check) => check.kind === "advisory" && check.foreground === "text-4");
      expect(text4?.advisoryClass).toBe("intentional");
      const desktopButton = desktop.checks.find((check) => check.kind === "advisory" && check.foreground === "text-on-accent");
      expect(desktopButton?.advisoryClass).toBe("fixable");
      expect(desktopButton?.pass).toBe(false);
      expect(desktop.failures.every((check) => check.advisoryClass === "intentional" || check.advisoryClass === "fixable")).toBe(true);

      // 人工摘要把两类 advisory 分段输出（fixable 即使清零，报告仍能区分展示）。
      const syntheticHuman = formatHumanContrastReport({
        standard: "synthetic",
        themes: [],
        unsupported: [],
        contractFailures: [],
        advisoryGaps: [
          { platform: "desktop", theme: "light", foreground: "text-4", background: "bg-block", threshold: 3, ratio: 2.78, advisoryClass: "intentional", note: "intentional meta-tier" },
          { platform: "mobile", theme: "light", foreground: "text-on-accent", background: "accent-ink", threshold: 4.5, ratio: 4.24, advisoryClass: "fixable", note: "fixable primary button" },
        ],
        errors: [],
        summary: { themes: 0, checks: 0, contractFailures: 0, advisoryGaps: 2, advisoryIntentional: 1, advisoryFixable: 1, errors: 0 },
        ok: true,
      });
      expect(syntheticHuman).toContain("[advisory:intentional]");
      expect(syntheticHuman).toContain("[advisory:fixable]");
      expect(syntheticHuman).toContain("intentional 1 / fixable 1");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
