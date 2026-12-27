#!/usr/bin/env node
/**
 * 内置主题对比度护栏（纯 Node；261227）。
 *
 * 口径来源：docs/DESIGN.md「文字档位按最差表面也达标」与 docs/MOBILE-DESIGN.md「AA 对比度静态复检」。
 *  · 桌面 7 套内置主题：text-1/2/3、accent-text 对 canvas/panel/block/subtle/hover/window ≥ 4.5:1；
 *  · 移动 6 套（暖色按注册表是桌面专属，不硬造移动文件）：text-1/2/3、accent-text 对 canvas/panel/block ≥ 4.5:1；
 *  · 移动 text-4 对上述三面 ≥ 3.0:1（文档写明的有意 3:1 档）；
 *  · 选中态 fg-selected/bg-selected、accent-text/accent-tint 按 canvas 打底合成后 ≥ 4.5:1；
 *  · 桌面 text-4 advisory = **intentional**（AGENTS §3#14：有意 3:1 档，不得提亮；差距如实打印但不阻断）；
 *  · 两端口 text-on-accent/accent-ink advisory = **fixable**（主题令牌可调；修复后应清零，不阻断合同门禁）。
 *
 * 只解析主题 CSS 源文件（含 public/skins 按需皮肤），不启动浏览器、不改主题色。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "../..");

const THEME_IDS = ["light", "dark", "warm", "chat", "paper", "night", "proof"];
const MOBILE_THEME_IDS = ["light", "dark", "chat", "paper", "night", "proof"]; // warm 移动端不支持（themes.ts）
const DEFERRED_IDS = new Set(["paper", "night", "proof"]);

function desktopSources(id) {
  const base = [
    { file: "src/styles/themes/base.css", selectors: [":root"] },
    { file: "src/styles/themes/light.css", selectors: [":root", '[data-theme="light"]'] },
  ];
  if (id === "light") return base;
  if (DEFERRED_IDS.has(id)) {
    return [...base, { file: "public/skins/desktop/" + id + ".css", selectors: ['html[data-skin="' + id + '"][data-theme]'] }];
  }
  return [...base, { file: "src/styles/themes/" + id + ".css", selectors: ['[data-theme="' + id + '"]'] }];
}

function mobileSources(id) {
  const base = [
    { file: "src/mobile/theme/tokens.css", selectors: [":root"] },
    { file: "src/mobile/theme/light.css", selectors: [":root", '[data-theme="light"]'] },
  ];
  if (id === "light") return base;
  if (DEFERRED_IDS.has(id)) {
    return [...base, { file: "public/skins/mobile/" + id + ".css", selectors: ['html[data-skin="' + id + '"][data-theme]'] }];
  }
  return [...base, { file: "src/mobile/theme/" + id + ".css", selectors: ['[data-theme="' + id + '"]'] }];
}

/** 完整矩阵：桌面 7 套 + 移动 6 套（共 13 个 theme×platform）。 */
export const THEME_MATRIX = [
  ...THEME_IDS.map((id) => ({ id, platform: "desktop", sources: desktopSources(id) })),
  ...MOBILE_THEME_IDS.map((id) => ({ id, platform: "mobile", sources: mobileSources(id) })),
];

const MOBILE_EXCLUDED_MOBILE_THEMES = THEME_IDS.filter((id) => !MOBILE_THEME_IDS.includes(id));
export const UNSUPPORTED_THEME_PLATFORMS = MOBILE_EXCLUDED_MOBILE_THEMES.map((id) => ({ id, platform: "mobile" }));

function normalizeSelector(selector) { return selector.trim().replace(/\s+/g, " "); }

/** 去掉 CSS 注释（保留字符串内容），避免注释里的冒号/分号污染声明切分。 */
function stripCssComments(css) {
  let out = "";
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      i = close < 0 ? css.length : close + 1;
      out += " ";
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ch;
      i++;
      while (i < css.length && css[i] !== quote) {
        if (css[i] === "\\" && i + 1 < css.length) { out += css[i] + css[i + 1]; i += 2; continue; }
        out += css[i];
        i++;
      }
      if (i < css.length) out += css[i];
      continue;
    }
    out += ch;
  }
  return out;
}

/** 跳过字符串/注释，从 start 找到与 text[start] 配对的结束符或顶层的 ; / {。 */
function scanTopLevel(css, start, end) {
  let paren = 0;
  let bracket = 0;
  for (let i = start; i < end; i++) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") { const close = css.indexOf("*/", i + 2); i = close < 0 ? end : close + 1; continue; }
    if (ch === '"' || ch === "'") { const quote = ch; i++; while (i < end && css[i] !== quote) { if (css[i] === "\\") i++; i++; } continue; }
    if (ch === "(") paren++;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket = Math.max(0, bracket - 1);
    else if (paren === 0 && bracket === 0 && (ch === "{" || ch === ";")) return { index: i, char: ch };
  }
  return { index: end, char: null };
}

function findBlockEnd(css, braceIndex, end) {
  let depth = 0;
  for (let i = braceIndex; i < end; i++) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") { const close = css.indexOf("*/", i + 2); i = close < 0 ? end : close + 1; continue; }
    if (ch === '"' || ch === "'") { const quote = ch; i++; while (i < end && css[i] !== quote) { if (css[i] === "\\") i++; i++; } continue; }
    if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return i; }
  }
  return end;
}

function splitTopLevel(text, delimiter) {
  const parts = [];
  let start = 0;
  let paren = 0;
  let bracket = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "*") { const close = text.indexOf("*/", i + 2); i = close < 0 ? text.length : close + 1; continue; }
    if (ch === '"' || ch === "'") { const quote = ch; i++; while (i < text.length && text[i] !== quote) { if (text[i] === "\\") i++; i++; } continue; }
    if (ch === "(") paren++;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket = Math.max(0, bracket - 1);
    else if (ch === delimiter && paren === 0 && bracket === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}

/** 只收集全局主题根选择器里的自定义属性（忽略组件覆盖块，如 html[data-skin=x] .app-shell）。 */
export function parseThemeColors(css, allowedSelectors) {
  css = stripCssComments(css);
  const vars = {};
  const allowed = new Set(allowedSelectors.map(normalizeSelector));
  const walk = (start, end) => {
    let i = start;
    while (i < end) {
      while (i < end && /\s/.test(css[i])) i++;
      if (i >= end) break;
      if (css[i] === "/" && css[i + 1] === "*") { const close = css.indexOf("*/", i + 2); i = close < 0 ? end : close + 2; continue; }
      const boundary = scanTopLevel(css, i, end);
      if (boundary.char === null) break;
      if (boundary.char === ";") { i = boundary.index + 1; continue; }
      const brace = boundary.index;
      const blockEnd = findBlockEnd(css, brace, end);
      const head = css.slice(i, brace).trim();
      const body = css.slice(brace + 1, blockEnd);
      if (head.startsWith("@")) {
        if (/^@(layer|media|supports|container|starting-style)\b/i.test(head)) walk(brace + 1, blockEnd);
      } else if (splitTopLevel(head, ",").some((selector) => allowed.has(normalizeSelector(selector)))) {
        for (const chunk of splitTopLevel(body, ";")) {
          const colon = chunk.indexOf(":");
          if (colon < 0) continue;
          const prop = chunk.slice(0, colon).trim();
          if (!prop.startsWith("--")) continue;
          vars[prop] = chunk.slice(colon + 1).trim();
        }
      }
      i = blockEnd + 1;
    }
  };
  walk(0, css.length);
  return vars;
}

/** 按矩阵顺序读取文件并合并根令牌。 */
export function loadThemeVars(root, sources) {
  const vars = {};
  for (const source of sources) {
    const full = path.join(root, source.file);
    const css = fs.readFileSync(full, "utf8");
    Object.assign(vars, parseThemeColors(css, source.selectors));
  }
  return vars;
}

export function parseCssColor(raw) {
  let value = String(raw).trim().toLowerCase();
  if (value === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (value === "white") return { r: 255, g: 255, b: 255, a: 1 };
  if (value === "black") return { r: 0, g: 0, b: 0, a: 1 };
  let match = /^#([0-9a-f]{3,8})$/.exec(value);
  if (match) {
    let hex = match[1];
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join("");
    if (hex.length === 6) hex += "ff";
    if (hex.length === 8) return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16), a: parseInt(hex.slice(6, 8), 16) / 255 };
  }
  match = /^rgba?\(([^)]+)\)$/.exec(value);
  if (match) {
    const body = match[1].trim();
    const [rgbPart, alphaPart] = body.split("/").map((part) => part.trim());
    const channels = rgbPart.split(/[ ,]+/).filter(Boolean);
    const parseChannel = (part) => part.endsWith("%") ? Number.parseFloat(part) * 2.55 : Number.parseFloat(part);
    const alphaRaw = alphaPart ?? channels[3];
    const alpha = alphaRaw === undefined ? 1 : alphaRaw.endsWith("%") ? Number.parseFloat(alphaRaw) / 100 : Number.parseFloat(alphaRaw);
    if (channels.length >= 3) return { r: parseChannel(channels[0]), g: parseChannel(channels[1]), b: parseChannel(channels[2]), a: alpha };
  }
  return null;
}

export function resolveThemeValue(vars, rawValue, depth = 0) {
  if (depth > 32) throw new Error("令牌引用过深：" + rawValue);
  const value = String(rawValue).trim();
  const varMatch = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.*))?\)$/.exec(value);
  if (varMatch) {
    const name = varMatch[1];
    if (vars[name] !== undefined) return resolveThemeValue(vars, vars[name], depth + 1);
    if (varMatch[2] !== undefined) return resolveThemeValue(vars, varMatch[2], depth + 1);
    throw new Error("缺少令牌 " + name);
  }
  if (/^color-mix\(/i.test(value)) {
    const mixMatch = /^color-mix\(\s*in srgb\s*,\s*(.+)\s*\)$/i.exec(value);
    if (!mixMatch) throw new Error("暂不支持的 color-mix：" + value);
    const parts = splitTopLevel(mixMatch[1], ",");
    if (parts.length !== 2) throw new Error("暂不支持的 color-mix：" + value);
    const parsePart = (part) => {
      const percent = /^(.*?)\s+(\d+(?:\.\d+)?)%$/.exec(part.trim());
      return { raw: resolveThemeValue(vars, percent ? percent[1] : part, depth + 1), weight: percent ? Number(percent[2]) / 100 : null };
    };
    const left = parsePart(parts[0]);
    const right = parsePart(parts[1]);
    let leftWeight = left.weight;
    let rightWeight = right.weight;
    if (leftWeight === null && rightWeight === null) { leftWeight = 0.5; rightWeight = 0.5; }
    else if (leftWeight === null) leftWeight = 1 - rightWeight;
    else if (rightWeight === null) rightWeight = 1 - leftWeight;
    const a = parseCssColor(left.raw);
    const b = parseCssColor(right.raw);
    if (!a || !b) throw new Error("color-mix 里有无法解析的颜色：" + value);
    const alpha = a.a * leftWeight + b.a * rightWeight;
    if (alpha <= 0) return "transparent";
    const mix = [0, 1, 2].map((index) => {
      const key = index === 0 ? "r" : index === 1 ? "g" : "b";
      return Math.round((a[key] * a.a * leftWeight + b[key] * b.a * rightWeight) / alpha);
    });
    return "rgba(" + mix[0] + "," + mix[1] + "," + mix[2] + "," + alpha + ")";
  }
  return value;
}

export function resolveThemeColor(vars, token) {
  const name = token.startsWith("--") ? token : "--lake-" + token;
  if (vars[name] === undefined) throw new Error("主题缺少令牌 " + name);
  const raw = resolveThemeValue(vars, vars[name]);
  const color = parseCssColor(raw);
  if (!color) throw new Error("令牌 " + name + " 不是可解析颜色：" + raw);
  return color;
}

export function compositeColor(foreground, background) {
  const alpha = foreground.a + background.a * (1 - foreground.a);
  if (alpha <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (foreground.r * foreground.a + background.r * background.a * (1 - foreground.a)) / alpha,
    g: (foreground.g * foreground.a + background.g * background.a * (1 - foreground.a)) / alpha,
    b: (foreground.b * foreground.a + background.b * background.a * (1 - foreground.a)) / alpha,
    a: alpha,
  };
}

export function relativeLuminance(color) {
  const channel = (value) => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** WCAG 对比度；前景/背景均可带 alpha，按 backgroundColor（再按 underlay）逐层合成。 */
export function contrastRatio(foreground, background, underlay = { r: 255, g: 255, b: 255, a: 1 }) {
  const base = compositeColor(background, underlay);
  const front = compositeColor(foreground, base);
  const l1 = relativeLuminance(front);
  const l2 = relativeLuminance(base);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const DESKTOP_AA_SURFACES = ["bg-canvas", "bg-panel", "bg-block", "bg-subtle", "bg-hover", "bg-window"];
const MOBILE_AA_SURFACES = ["bg-canvas", "bg-panel", "bg-block"];
const AA_TEXT_TOKENS = ["text-1", "text-2", "text-3", "accent-text"];
const AA_THRESHOLD = 4.5;
const META_THRESHOLD = 3.0;
/** 桌面 text-4 与两端反白主按钮不在本轮阻断合同面内（见文件头口径）；仍全部进报告。 */
const ADVISORY_SURFACES_DESKTOP = DESKTOP_AA_SURFACES;

function makeCheck(vars, definition, kind) {
  const { foreground, background, threshold, underlay = "bg-canvas", note, advisoryClass } = definition;
  const backdrop = resolveThemeColor(vars, underlay);
  const fg = resolveThemeColor(vars, foreground);
  const bg = resolveThemeColor(vars, background);
  const ratio = contrastRatio(fg, bg, backdrop);
  return {
    foreground, background, ...(definition.underlay ? { underlay } : {}), threshold, ratio: Number(ratio.toFixed(2)),
    pass: ratio + 1e-9 >= threshold, kind, ...(advisoryClass ? { advisoryClass } : {}), ...(note ? { note } : {}),
  };
}

export function analyzeThemeContrast(root, entry) {
  const vars = loadThemeVars(root, entry.sources);
  const checks = [];
  const surfaces = entry.platform === "desktop" ? DESKTOP_AA_SURFACES : MOBILE_AA_SURFACES;
  for (const text of AA_TEXT_TOKENS) {
    for (const surface of surfaces) {
      checks.push(makeCheck(vars, { foreground: text, background: surface, threshold: AA_THRESHOLD }, "aa"));
    }
  }
  // 选中态与主题色浅底：背景可能是 rgba / color-mix，按 canvas 打底后合成。
  checks.push(makeCheck(vars, { foreground: "fg-selected", background: "bg-selected", threshold: AA_THRESHOLD }, "aa"));
  checks.push(makeCheck(vars, { foreground: "accent-text", background: "accent-tint", threshold: AA_THRESHOLD }, "aa"));
  if (entry.platform === "mobile") {
    for (const surface of surfaces) {
      checks.push(makeCheck(vars, { foreground: "text-4", background: surface, threshold: META_THRESHOLD, note: "meta-tier: 3:1" }, "meta"));
    }
  } else {
    // 桌面 text-4 是有意的 3:1 档，但 DESIGN 没有要求最差表面全过；作为 **intentional** advisory 透明报告。
    // 不得为了清零提亮 --lake-text-4（AGENTS §3#14 明文）；修复方向不是改这个令牌。
    for (const surface of ADVISORY_SURFACES_DESKTOP) {
      checks.push(makeCheck(vars, {
        foreground: "text-4", background: surface, threshold: META_THRESHOLD,
        note: "intentional desktop meta-tier advisory (AGENTS §3#14: never brighten text-4)",
        advisoryClass: "intentional",
      }, "advisory"));
    }
  }
  // 反白实心主按钮的文字对比度 = 可修主题令牌问题（fixable）；不阻断合同面，但与 intentional 分开计数。
  checks.push(makeCheck(vars, {
    foreground: "text-on-accent", background: "accent-ink", threshold: AA_THRESHOLD,
    note: "fixable solid primary button advisory", advisoryClass: "fixable",
  }, "advisory"));
  const failures = checks.filter((check) => !check.pass);
  return { id: entry.id, platform: entry.platform, checks, failures };
}

export function buildContrastReport(root = REPO_ROOT) {
  const themes = [];
  const errors = [];
  for (const entry of THEME_MATRIX) {
    try { themes.push(analyzeThemeContrast(root, entry)); }
    catch (error) { errors.push({ theme: entry.id, platform: entry.platform, message: error?.message ?? String(error) }); }
  }
  const contractFailures = [];
  const advisoryGaps = [];
  let advisoryIntentional = 0;
  let advisoryFixable = 0;
  for (const theme of themes) {
    for (const check of theme.failures) {
      const row = { theme: theme.id, platform: theme.platform, ...check };
      if (check.kind === "advisory") {
        advisoryGaps.push(row);
        if (check.advisoryClass === "intentional") advisoryIntentional += 1;
        else advisoryFixable += 1;
      } else contractFailures.push(row);
    }
  }
  const summary = {
    themes: themes.length,
    checks: themes.reduce((sum, theme) => sum + theme.checks.length, 0),
    contractFailures: contractFailures.length,
    advisoryGaps: advisoryGaps.length,
    advisoryIntentional,
    advisoryFixable,
    errors: errors.length,
  };
  return {
    version: 1,
    standard: "WCAG 2.1 AA: normal text 4.5:1; mobile meta tier 3:1; desktop text-4 advisory intentional (never brighten)",
    ok: errors.length === 0 && contractFailures.length === 0,
    themes, unsupported: UNSUPPORTED_THEME_PLATFORMS, contractFailures, advisoryGaps, errors, summary,
  };
}

export function formatHumanContrastReport(report) {
  const lines = ["内置主题对比度（纯 Node 解析主题 CSS；" + report.standard + "）"];
  for (const theme of report.themes) {
    const aa = theme.checks.filter((check) => check.kind === "aa" || check.kind === "meta");
    const worst = aa.reduce((best, check) => !best || check.ratio < best.ratio ? check : best, null);
    lines.push("  " + theme.platform.padEnd(7) + " " + theme.id.padEnd(6) + "：合同面 " + aa.length + " 项，" + (aa.every((check) => check.pass) ? "全部通过" : "存在未通过") + (worst ? "（最低 " + worst.ratio.toFixed(2) + " " + worst.foreground + "/" + worst.background + " ≥ " + worst.threshold + "）" : ""));
  }
  for (const unsupported of report.unsupported) {
    lines.push("  " + unsupported.platform + " 不提供主题 " + unsupported.id + "（按 src/lib/themes.ts 注册表跳过）");
  }
  if (report.contractFailures.length) {
    lines.push("", "合同面未通过：");
    for (const row of report.contractFailures) lines.push("  [FAIL] " + row.platform + " " + row.theme + " " + row.foreground + "/" + row.background + " = " + row.ratio.toFixed(2) + " < " + row.threshold + (row.note ? "（" + row.note + "）" : ""));
  }
  const intentionalGaps = report.advisoryGaps.filter((row) => row.advisoryClass === "intentional");
  const fixableGaps = report.advisoryGaps.filter((row) => row.advisoryClass !== "intentional");
  if (intentionalGaps.length) {
    lines.push("", "有意保留的 advisory — intentional（AGENTS §3#14：--lake-text-4 是有意 3:1 档，不得提亮；不阻断）：");
    for (const row of intentionalGaps) lines.push("  [advisory:intentional] " + row.platform + " " + row.theme + " " + row.foreground + "/" + row.background + " = " + row.ratio.toFixed(2) + " < " + row.threshold + (row.note ? "（" + row.note + "）" : ""));
  }
  if (fixableGaps.length) {
    lines.push("", "可修 advisory — fixable（主题令牌可调；不阻断合同门禁，目标清零，不应与 intentional 混为一类）：");
    for (const row of fixableGaps) lines.push("  [advisory:fixable] " + row.platform + " " + row.theme + " " + row.foreground + "/" + row.background + " = " + row.ratio.toFixed(2) + " < " + row.threshold + (row.note ? "（" + row.note + "）" : ""));
  }
  if (report.errors.length) {
    lines.push("", "解析错误：");
    for (const row of report.errors) lines.push("  [ERROR] " + row.platform + " " + row.theme + "：" + row.message);
  }
  lines.push("", "汇总：" + report.summary.themes + " 个 theme×platform；" + report.summary.checks + " 项检查；合同失败 " + report.summary.contractFailures + "；advisory " + report.summary.advisoryGaps + "（intentional " + (report.summary.advisoryIntentional ?? 0) + " / fixable " + (report.summary.advisoryFixable ?? 0) + "）；解析错误 " + report.summary.errors + "。");
  lines.push(report.ok ? "结论：通过（AA 合同面全部达标；advisory 不入合同门禁）。" : "结论：未通过（主题色未自动修改；请按失败项人工修主题或评审口径）。");
  return lines.join("\n");
}

export function parseCliArgs(argv) {
  const options = { json: false, check: false, help: false };
  for (const arg of argv) {
    if (arg === "--json") options.json = true;
    else if (arg === "--check") options.check = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error("未知参数：" + arg);
  }
  return options;
}

function isMain() {
  try { return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(fs.realpathSync(process.argv[1])); }
  catch { return false; }
}

function main(argv) {
  const options = parseCliArgs(argv);
  if (options.help) {
    console.log("用法：node scripts/css-audit/theme-contrast.mjs [--json] [--check]");
    console.log("纯 Node 解析 7 套内置主题（桌面 7 + 移动 6）的根令牌并计算 WCAG 对比度；--check 在 AA 合同面失败时 exit 1。");
    console.log("advisory 分类：intentional（桌面 text-4，按 AGENTS §3#14 保留、不得提亮）与 fixable（实心主按钮文字/主色，可调令牌）；均不阻断 --check。");
    return;
  }
  const report = buildContrastReport(REPO_ROOT);
  console.log(options.json ? JSON.stringify(report, null, 2) : formatHumanContrastReport(report));
  if (options.check && !report.ok) process.exitCode = 1;
}

if (isMain()) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error("[theme-contrast] " + (error?.message ?? error)); process.exitCode = 2; }
}
