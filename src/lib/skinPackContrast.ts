/**
 * 皮肤包 WCAG 对比度评估（纯函数，不写存储、不改校验结果）。
 *
 * 评估三组正文/主按钮文字：preview.text 对 bg、preview.text 对 panel、accent 上的主按钮文字对 accent。
 * 阈值按 WCAG 2.x AA 普通文字 4.5:1；低于阈值只返回 warning，由 UI 提示但不阻止保存/导入。
 * 颜色支持 v1 preview 允许的 hex / rgb()/rgba() / hsl()/hsla()；带 alpha 时按目标表面合成后再计算。
 */
import { readableInk, type SkinPackPreview } from "./skinPackSchema";

export const SKIN_PACK_CONTRAST_THRESHOLD = 4.5;

export type SkinPackContrastKey = "text-bg" | "text-panel" | "text-accent";
export const SKIN_PACK_CONTRAST_LABELS: Readonly<Record<SkinPackContrastKey, string>> = Object.freeze({
  "text-bg": "文字/画布",
  "text-panel": "文字/面板",
  "text-accent": "主按钮文字/主色",
});

export interface SkinPackContrastCheck {
  key: SkinPackContrastKey;
  label: string;
  foreground: string;
  background: string;
  /** null = 颜色值暂不能解析（例如用户正在输入），此时不计入警告。 */
  ratio: number | null;
  threshold: number;
  passes: boolean;
}

export interface SkinPackContrastReport {
  checks: SkinPackContrastCheck[];
  warnings: SkinPackContrastCheck[];
}

export interface SkinPackContrastOptions {
  /** accent 上实际使用的文字色（设计器 = readableInk(accent)；导入包 = --lake-text-on-accent）。 */
  textOnAccent?: string;
}

interface Rgba { r: number; g: number; b: number; a: number; }

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const HUE = /^([+-]?\d+(?:\.\d+)?|\.\d+)(deg|grad|rad|turn)?$/i;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseAlpha(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith("%")) {
    const n = Number(trimmed.slice(0, -1));
    return NUMBER.test(trimmed.slice(0, -1)) && Number.isFinite(n) ? clamp(n / 100, 0, 1) : null;
  }
  if (!NUMBER.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? clamp(n, 0, 1) : null;
}

function parseRgbChannel(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith("%")) {
    const raw = trimmed.slice(0, -1);
    const n = Number(raw);
    return NUMBER.test(raw) && Number.isFinite(n) ? clamp((n / 100) * 255, 0, 255) : null;
  }
  if (!NUMBER.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? clamp(n, 0, 255) : null;
}

function splitFunctionArgs(body: string): { parts: string[]; alpha: string | null } | null {
  const slashParts = body.split("/");
  if (slashParts.length > 2) return null;
  let alpha: string | null = slashParts.length === 2 ? slashParts[1].trim() : null;
  if (alpha === "") return null;
  const base = slashParts[0].trim();
  if (!base) return null;
  const parts = base.includes(",")
    ? base.split(",").map((part) => part.trim())
    : base.split(/\s+/).filter(Boolean);
  if (parts.some((part) => !part)) return null;
  if (alpha === null && parts.length === 4) alpha = parts.pop() ?? null;
  return parts.length === 3 ? { parts, alpha } : null;
}

function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  const h = ((hue % 360) + 360) % 360;
  const s = clamp(saturation, 0, 100) / 100;
  const l = clamp(lightness, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let rp = 0; let gp = 0; let bp = 0;
  if (h < 60) { rp = c; gp = x; }
  else if (h < 120) { rp = x; gp = c; }
  else if (h < 180) { gp = c; bp = x; }
  else if (h < 240) { gp = x; bp = c; }
  else if (h < 300) { rp = x; bp = c; }
  else { rp = c; bp = x; }
  return [(rp + m) * 255, (gp + m) * 255, (bp + m) * 255];
}

function parseColor(value: string): Rgba | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text);
  if (hex) {
    const raw = hex[1];
    if (raw.length <= 4) {
      const channels = raw.slice(0, 3).split("").map((ch) => parseInt(ch + ch, 16));
      const a = raw.length === 4 ? parseInt(raw[3] + raw[3], 16) / 255 : 1;
      return { r: channels[0], g: channels[1], b: channels[2], a };
    }
    const channels = [0, 2, 4].map((offset) => parseInt(raw.slice(offset, offset + 2), 16));
    const a = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1;
    return { r: channels[0], g: channels[1], b: channels[2], a };
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(text);
  if (rgb) {
    const split = splitFunctionArgs(rgb[1]);
    if (!split) return null;
    const channels = split.parts.map(parseRgbChannel);
    const alpha = split.alpha === null ? 1 : parseAlpha(split.alpha);
    if (channels.some((channel) => channel === null) || alpha === null) return null;
    return { r: channels[0] as number, g: channels[1] as number, b: channels[2] as number, a: alpha };
  }
  const hsl = /^hsla?\(([^)]+)\)$/i.exec(text);
  if (hsl) {
    const split = splitFunctionArgs(hsl[1]);
    if (!split) return null;
    const hueMatch = HUE.exec(split.parts[0]);
    if (!hueMatch) return null;
    const unit = (hueMatch[2] ?? "deg").toLowerCase();
    const factor = unit === "turn" ? 360 : unit === "grad" ? 0.9 : unit === "rad" ? 180 / Math.PI : 1;
    const hue = Number(hueMatch[1]) * factor;
    const satText = split.parts[1];
    const lightText = split.parts[2];
    if (!satText.endsWith("%") || !lightText.endsWith("%")) return null;
    const satRaw = satText.slice(0, -1);
    const lightRaw = lightText.slice(0, -1);
    if (!NUMBER.test(satRaw) || !NUMBER.test(lightRaw)) return null;
    const alpha = split.alpha === null ? 1 : parseAlpha(split.alpha);
    if (alpha === null) return null;
    const [r, g, b] = hslToRgb(hue, Number(satRaw), Number(lightRaw));
    return { r, g, b, a: alpha };
  }
  return null;
}

function compositeOver(foreground: Rgba, background: Rgba): Rgba {
  const alpha = foreground.a + background.a * (1 - foreground.a);
  if (alpha <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (foreground.r * foreground.a + background.r * background.a * (1 - foreground.a)) / alpha,
    g: (foreground.g * foreground.a + background.g * background.a * (1 - foreground.a)) / alpha,
    b: (foreground.b * foreground.a + background.b * background.a * (1 - foreground.a)) / alpha,
    a: alpha,
  };
}

function relativeLuminance(color: Rgba): number {
  const linear = [color.r, color.g, color.b].map((channel) => {
    const c = clamp(channel, 0, 255) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function ratioOf(foreground: Rgba, background: Rgba): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** 两色 WCAG 对比度；颜色不可解析或透明返回 null。半透明颜色按白色底/目标底色合成后再算。 */
export function contrastRatio(foreground: string, background: string): number | null {
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  if (!fg || !bg) return null;
  const bgSolid = compositeOver(bg, WHITE);
  const fgSolid = compositeOver(fg, bgSolid);
  return ratioOf(fgSolid, bgSolid);
}

/** 评估一套皮肤包的 preview 对比度；任何一对低于 4.5:1 只进入 warnings，不是校验错误。 */
export function evaluateSkinPackContrast(preview: SkinPackPreview, options: SkinPackContrastOptions = {}): SkinPackContrastReport {
  const bgRaw = parseColor(preview.bg);
  const panelRaw = parseColor(preview.panel);
  const accentRaw = parseColor(preview.accent);
  const textRaw = parseColor(preview.text);
  const bgSolid = bgRaw ? compositeOver(bgRaw, WHITE) : null;
  const panelSolid = panelRaw ? compositeOver(panelRaw, bgSolid ?? WHITE) : null;
  const ratioOn = (foreground: Rgba | null, surface: Rgba | null): number | null => {
    if (!foreground || !surface) return null;
    return ratioOf(compositeOver(foreground, surface), surface);
  };
  const accentSolid = accentRaw ? compositeOver(accentRaw, panelSolid ?? bgSolid ?? WHITE) : null;
  const accentInkText = options.textOnAccent?.trim() || readableInk(preview.accent);
  const accentInk = parseColor(accentInkText);
  const accentRatio = accentInk && accentSolid ? ratioOf(compositeOver(accentInk, accentSolid), accentSolid) : null;
  const check = (key: SkinPackContrastKey, foreground: string, background: string, ratio: number | null): SkinPackContrastCheck => ({
    key, label: SKIN_PACK_CONTRAST_LABELS[key], foreground, background, ratio,
    threshold: SKIN_PACK_CONTRAST_THRESHOLD, passes: ratio !== null && ratio >= SKIN_PACK_CONTRAST_THRESHOLD,
  });
  const checks: SkinPackContrastCheck[] = [
    check("text-bg", preview.text, preview.bg, ratioOn(textRaw, bgSolid)),
    check("text-panel", preview.text, preview.panel, ratioOn(textRaw, panelSolid)),
    check("text-accent", accentInkText, preview.accent, accentRatio),
  ];
  return { checks, warnings: checks.filter((check) => check.ratio !== null && !check.passes) };
}

/** 使用已校验包里的 --lake-text-on-accent（缺失/非法时按设计器同口径推导）。 */
export function evaluateSkinPackObjectContrast(pack: { preview: SkinPackPreview; tokens?: Record<string, string> }): SkinPackContrastReport {
  const token = pack.tokens?.["--lake-text-on-accent"];
  const textOnAccent = token && parseColor(token) ? token : readableInk(pack.preview.accent);
  return evaluateSkinPackContrast(pack.preview, { textOnAccent });
}

export function formatContrastSummary(report: SkinPackContrastReport): string {
  const parts = report.checks
    .filter((check) => check.ratio !== null)
    .map((check) => `${check.label} ${check.ratio!.toFixed(2)}:1`);
  return parts.length > 0 ? `WCAG AA 对比度：${parts.join("，")}` : "WCAG AA 对比度：颜色待校验";
}

/** 低于 4.5:1 时的同一条文案（桌面/移动共用）；无警告返回空串。 */
export function formatContrastWarning(report: SkinPackContrastReport): string {
  if (report.warnings.length === 0) return "";
  const parts = report.warnings.map((check) => `${check.label} ${check.ratio!.toFixed(2)}:1`);
  return `对比度提示：${parts.join("，")} 低于 WCAG AA 建议的 ${SKIN_PACK_CONTRAST_THRESHOLD}:1，文字可能难以辨认，仍可保存。`;
}
