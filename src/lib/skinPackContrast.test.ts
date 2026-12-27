import { describe, expect, it } from "vitest";
import {
  SKIN_PACK_CONTRAST_THRESHOLD, contrastRatio, evaluateSkinPackContrast, evaluateSkinPackObjectContrast,
  formatContrastSummary, formatContrastWarning,
} from "./skinPackContrast";

describe("皮肤包 WCAG 对比度（纯函数）", () => {
  it("黑白对比度 = 21:1，同色 = 1:1；非法/透明输入返回 null", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#fff", "#000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#123456", "#123456")).toBeCloseTo(1, 5);
    expect(contrastRatio("red", "#fff")).toBeNull();
    expect(contrastRatio("#fff", "transparent")).toBeNull();
    expect(contrastRatio("rgb(1,2)", "#fff")).toBeNull();
  });

  it("rgb()/rgba()/hsl()/hsla() 与 hex 等价，alpha 按底色合成", () => {
    expect(contrastRatio("rgb(255, 255, 255)", "rgb(0, 0, 0)")).toBeCloseTo(21, 5);
    expect(contrastRatio("#f00", "hsl(0 100% 50%)")).toBeCloseTo(1, 5);
    expect(contrastRatio("hsl(120deg 100% 25.1%)", "#fff")).toBeCloseTo(contrastRatio("#008000", "#fff")!, 2);
    expect(contrastRatio("rgba(255, 255, 255, 0.5)", "#000")).toBeCloseTo(contrastRatio("#808080", "#000")!, 1);
    expect(contrastRatio("rgba(0 0 0 / 50%)", "#fff")).toBeGreaterThan(3.9);
  });

  it("高对比 preview 三组检查都通过，且不产生 warning", () => {
    const report = evaluateSkinPackContrast({ bg: "#000000", panel: "#111111", accent: "#0055cc", text: "#ffffff" });
    expect(report.checks.map((check) => check.key)).toEqual(["text-bg", "text-panel", "text-accent"]);
    expect(report.warnings).toEqual([]);
    for (const check of report.checks) {
      expect(check.ratio, check.key).not.toBeNull();
      expect(check.ratio!, check.key).toBeGreaterThanOrEqual(SKIN_PACK_CONTRAST_THRESHOLD);
      expect(check.passes, check.key).toBe(true);
    }
    expect(formatContrastSummary(report)).toContain("WCAG AA 对比度");
    expect(formatContrastSummary(report)).toContain("文字/画布");
    expect(formatContrastSummary(report)).toContain("文字/面板");
    expect(formatContrastWarning(report)).toBe("");
  });

  it("低对比只进 warning：文字/画布、文字/面板与主按钮文字都单独报告", () => {
    const textReport = evaluateSkinPackContrast({ bg: "#ffffff", panel: "#ffffff", accent: "#ffff00", text: "#cccccc" });
    expect(textReport.warnings.map((check) => check.key)).toEqual(["text-bg", "text-panel"]);
    expect(textReport.warnings.every((check) => check.ratio! < SKIN_PACK_CONTRAST_THRESHOLD)).toBe(true);
    const warning = formatContrastWarning(textReport);
    expect(warning).toContain("对比度提示");
    expect(warning).toContain("文字/画布");
    expect(warning).toContain("仍可保存");

    const accentReport = evaluateSkinPackContrast({ bg: "#000000", panel: "#000000", accent: "#d99a4e", text: "#ffffff" });
    expect(accentReport.checks.find((check) => check.key === "text-accent")?.passes).toBe(false);
    expect(accentReport.warnings.map((check) => check.key)).toEqual(["text-accent"]);
  });

  it("导入包使用自身 --lake-text-on-accent，缺失时按设计器同口径推导", () => {
    const base = { preview: { bg: "#000000", panel: "#000000", accent: "#336699", text: "#ffffff" } };
    const whiteInk = evaluateSkinPackObjectContrast({ ...base, tokens: { "--lake-text-on-accent": "#ffffff" } });
    const blackInk = evaluateSkinPackObjectContrast({ ...base, tokens: { "--lake-text-on-accent": "#111111" } });
    expect(whiteInk.checks.find((check) => check.key === "text-accent")?.passes).toBe(true);
    expect(blackInk.checks.find((check) => check.key === "text-accent")?.passes).toBe(false);
    expect(whiteInk.warnings).toEqual([]);
    expect(blackInk.warnings.map((check) => check.key)).toEqual(["text-accent"]);
    const fallback = evaluateSkinPackObjectContrast({ ...base, tokens: {} });
    expect(fallback.checks.find((check) => check.key === "text-accent")?.foreground).toBe("#ffffff");
  });

  it("非法颜色不抛错、不计入 warning（不把未完成输入判成错误）", () => {
    const report = evaluateSkinPackContrast({ bg: "x", panel: "y", accent: "z", text: "url(x)" });
    expect(report.checks.every((check) => check.ratio === null && !check.passes)).toBe(true);
    expect(report.warnings).toEqual([]);
    expect(formatContrastSummary(report)).toContain("待校验");
    expect(formatContrastWarning(report)).toBe("");
  });
});
