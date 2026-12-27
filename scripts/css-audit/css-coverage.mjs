#!/usr/bin/env node
/**
 * 页面 CSS 覆盖率报告（只读；CDP CSS rule usage；261227）。
 *
 * 连接一个已经运行的桌面实例（默认 CDP 9222），用 CSS.startRuleUsageTracking /
 * CSS.stopRuleUsageTracking 取观察窗口内的规则命中，用 CSS.styleSheetAdded +
 * CSS.getStyleSheetText 把 styleSheetId / 偏移映射到样式表与选择器；DOM.describeNode
 * 仅用于把内联样式标签（如 Vite 的 data-vite-dev-id）补成可读文件标签。
 *
 * 约束：
 *  · 纯 Node 24（全局 WebSocket / fetch），不引第三方库；
 *  · 只读：不启动 Electron（不自动拉起实例）、不读写设备/用户数据、不改页面状态；
 *  · 不进入 CI；--eval 是使用者显式传入的 Runtime.evaluate 表达式（可 await），工具本身不执行写操作；
 *  · 覆盖率高/低只是观察窗口内的事实：unused ≠ 可删除（:hover / @media print / 懒加载 / 未触达状态都可能未命中）。
 *
 * 用法：
 *   node scripts/css-audit/css-coverage.mjs [--port 9222] [--wait-ms 1000] [--eval <js>] [--out <json>] [--json] [--top 25]
 *
 * 未命中规则不是死 CSS 的判据；死 CSS 只看 audit-dead-css.mjs 与 ui-metrics 的层序/声明围栏。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_PORT = 9222;
export const DEFAULT_WAIT_MS = 1000;
export const DEFAULT_TOP = 25;
export const CDP_TIMEOUT_MS = 20000;

/** 只下钻这些条件型 at-rule 找内部 style rule；@keyframes / @font-face 等不产生 selector 命中的规则整块跳过。 */
const CONDITIONAL_AT_RULES = new Set(["media", "supports", "layer", "container", "scope", "starting-style", "document"]);

// ── 纯逻辑：CSS 规则区间解析 / 文件标签 / 报告聚合 / 人工摘要 / CLI ─────────────────

function skipComment(text, openIndex, end) {
  const close = text.indexOf("*/", openIndex + 2);
  return close < 0 || close + 2 > end ? end : close + 2;
}

function skipString(text, quoteIndex, end) {
  const quote = text[quoteIndex];
  let i = quoteIndex + 1;
  while (i < end) {
    const ch = text[i];
    if (ch === "\\") { i += 2; continue; }
    i += 1;
    if (ch === quote) break;
  }
  return Math.min(i, end);
}

function findMatchingBrace(text, openIndex, end) {
  let depth = 0;
  for (let i = openIndex; i < end; i += 1) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "*") { i = skipComment(text, i, end) - 1; continue; }
    if (ch === '"' || ch === "'") { i = skipString(text, i, end) - 1; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}

/** 去掉注释并压缩空白，仅用于选择器/上下文的展示与匹配。 */
export function normalizeCssText(raw) {
  return String(raw ?? "").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\s+/g, " ").trim();
}

function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) if (text[i] === "\n") starts.push(i + 1);
  return starts;
}

export function lineNumberAt(lineStarts, offset) {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (lineStarts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return low + 1;
}

/**
 * 把一份样式表文本切成浏览器 ruleUsage 对齐的 style rule 区间。
 * 返回 { startOffset, endOffset, selector, context, line }：endOffset 是闭合 } 之后；
 * context 是外层条件 at-rule 的原文（如 @media (...) @supports (...)），顶层为空串。
 * 限制：原生 CSS nesting 写在 style rule 内部的子规则不单独登记（本仓未使用该语法）。
 */
export function parseCssRuleSet(text) {
  const source = typeof text === "string" ? text : "";
  const lineStarts = buildLineStarts(source);
  const rules = [];
  const atRules = [];
  const walk = (start, end, contexts) => {
    let i = start;
    while (i < end) {
      while (i < end) {
        if (/\s/.test(source[i])) { i += 1; continue; }
        if (source[i] === "/" && source[i + 1] === "*") { i = skipComment(source, i, end); continue; }
        break;
      }
      if (i >= end) break;
      const preludeStart = i;
      let j = i;
      let paren = 0;
      let bracket = 0;
      let terminator = "";
      while (j < end) {
        const ch = source[j];
        if (ch === "/" && source[j + 1] === "*") { j = skipComment(source, j, end); continue; }
        if (ch === '"' || ch === "'") { j = skipString(source, j, end); continue; }
        if (ch === "(") paren += 1;
        else if (ch === ")") paren = Math.max(0, paren - 1);
        else if (ch === "[") bracket += 1;
        else if (ch === "]") bracket = Math.max(0, bracket - 1);
        else if (paren === 0 && bracket === 0 && (ch === "{" || ch === ";")) { terminator = ch; break; }
        j += 1;
      }
      if (!terminator) break;
      if (terminator === ";") { i = j + 1; continue; }
      const blockEnd = findMatchingBrace(source, j, end);
      if (blockEnd < 0) break;
      const prelude = normalizeCssText(source.slice(preludeStart, j));
      if (prelude.startsWith("@")) {
        const atName = (/^@([\w-]+)/.exec(prelude)?.[1] ?? "").toLowerCase();
        // 记录全部 at-rule 的完整区间：CDP 的 ruleUsage 也会返回 @layer/@media 等容器记录，
        // 用它们与 style rule 区间区分（否则会把容器记录误报成无法映射）。
        atRules.push({ name: atName, startOffset: preludeStart, endOffset: blockEnd + 1 });
        if (CONDITIONAL_AT_RULES.has(atName)) walk(j + 1, blockEnd, [...contexts, prelude]);
      } else if (prelude) {
        rules.push({
          startOffset: preludeStart,
          endOffset: blockEnd + 1,
          selector: prelude,
          context: contexts.join(" "),
          line: lineNumberAt(lineStarts, preludeStart),
        });
      }
      i = blockEnd + 1;
    }
  };
  walk(0, source.length, []);
  return { rules, atRules };
}

export function parseCssRules(text) {
  return parseCssRuleSet(text).rules;
}

/** 有些工具（如构建器）把源文件 URL 写进样式表末尾的 sourceURL 注释。 */
export function extractSourceUrlFromText(text) {
  const matches = [...String(text ?? "").matchAll(/\/\*[#@]\s*sourceURL=([^\s*]+)\s*\*\//g)];
  return matches.length ? matches[matches.length - 1][1] : null;
}

function safeDecode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

/** 把样式表 URL / 内联源路径归一成文件维度标签（去掉 query/hash 与 http origin）。 */
export function normalizeFileUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  if (/^data:/i.test(value)) return "data:style";
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return safeDecode(url.pathname).replace(/^\/+/, "") || url.host;
    }
    if (url.protocol === "file:") return safeDecode(url.pathname);
    const pathname = safeDecode(url.pathname).replace(/^\/+/, "");
    return (url.host ? url.host + "/" : "") + pathname;
  } catch {
    return value.split(/[?#]/)[0];
  }
}

/**
 * 推导一张样式表的文件标签。
 * 内联标签优先用 owner 属性（Vite 的 data-vite-dev-id），外链优先 sourceURL；
 * 再退到样式表文本里的 sourceURL 注释，最后才是 inline#id。
 */
export function fileLabelForSheet(sheet, text = "", owner = null, options = {}) {
  const cwd = typeof options.cwd === "string" ? options.cwd.replace(/\/+$/, "") : "";
  const attrs = owner && owner.attributes && typeof owner.attributes === "object" ? owner.attributes : {};
  const ownerUrl = attrs["data-vite-dev-id"] || attrs["data-href"] || attrs.href || attrs["data-url"] || "";
  const candidates = sheet?.isInline
    ? [ownerUrl, sheet?.sourceURL, extractSourceUrlFromText(text)]
    : [sheet?.sourceURL, extractSourceUrlFromText(text), ownerUrl];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "string") continue;
    let label = normalizeFileUrl(candidate);
    if (!label) continue;
    if (cwd && label.startsWith(cwd + "/")) label = label.slice(cwd.length + 1);
    if (label) return label;
  }
  return "inline#" + (sheet?.styleSheetId ?? "unknown");
}

/** 找到 ruleUsage 对应的解析规则：先精确区间，再按最大重叠兜底。 */
export function findRuleForUsage(rules, startOffset, endOffset) {
  for (const rule of rules) {
    if (rule.startOffset === startOffset && rule.endOffset === endOffset) return rule;
  }
  let best = null;
  let bestOverlap = 0;
  for (const rule of rules) {
    const overlap = Math.min(rule.endOffset, endOffset) - Math.max(rule.startOffset, startOffset);
    if (overlap <= 0) continue;
    if (best === null || overlap > bestOverlap || (overlap === bestOverlap && (rule.endOffset - rule.startOffset) < (best.endOffset - best.startOffset))) {
      best = rule;
      bestOverlap = overlap;
    }
  }
  return best;
}

function ratioOrNull(used, total) { return total > 0 ? used / total : null; }

/**
 * 纯聚合：输入 sheets（CSS.styleSheetAdded header 数组）、texts（id→CSS 文本）、
 * usages（CSS.stopRuleUsageTracking 的 ruleUsage）、owners（id→内联 owner 描述）与 meta。
 * 输出确定性的覆盖率报告（不含时间戳/目标信息，由 CDP 采集层附加）。
 */
export function buildCoverageReport({ sheets = [], texts = {}, usages = [], owners = {}, meta = {} } = {}) {
  const textsMap = texts instanceof Map ? texts : new Map(Object.entries(texts ?? {}));
  const sheetList = [];
  const seen = new Set();
  for (const sheet of sheets) {
    if (!sheet || !sheet.styleSheetId || seen.has(sheet.styleSheetId)) continue;
    seen.add(sheet.styleSheetId);
    sheetList.push(sheet);
  }
  for (const usage of usages) {
    if (!usage || !usage.styleSheetId || seen.has(usage.styleSheetId)) continue;
    seen.add(usage.styleSheetId);
    sheetList.push({ styleSheetId: usage.styleSheetId, sourceURL: "", origin: "unknown", isInline: false, title: "" });
  }
  const rulesBySheet = new Map();
  const atRulesBySheet = new Map();
  const sheetInfo = new Map();
  for (const sheet of sheetList) {
    const text = textsMap.get(sheet.styleSheetId) ?? "";
    const parsed = parseCssRuleSet(text);
    rulesBySheet.set(sheet.styleSheetId, parsed.rules);
    atRulesBySheet.set(sheet.styleSheetId, parsed.atRules);
    sheetInfo.set(sheet.styleSheetId, {
      file: fileLabelForSheet(sheet, text, owners?.[sheet.styleSheetId], { cwd: meta.cwd }),
      parsedRules: parsed.rules.length,
    });
  }
  const usageByKey = new Map();
  for (const usage of usages) {
    if (!usage || !usage.styleSheetId) continue;
    const key = usage.styleSheetId + ":" + usage.startOffset + ":" + usage.endOffset;
    const previous = usageByKey.get(key);
    if (!previous) usageByKey.set(key, { styleSheetId: usage.styleSheetId, startOffset: usage.startOffset, endOffset: usage.endOffset, used: usage.used === true });
    else if (usage.used === true) previous.used = true;
  }
  const usagesBySheet = new Map();
  for (const usage of usageByKey.values()) {
    const list = usagesBySheet.get(usage.styleSheetId) ?? [];
    list.push(usage);
    usagesBySheet.set(usage.styleSheetId, list);
  }
  const sheetStats = new Map();
  for (const sheet of sheetList) {
    const info = sheetInfo.get(sheet.styleSheetId);
    const text = textsMap.get(sheet.styleSheetId) ?? "";
    sheetStats.set(sheet.styleSheetId, {
      styleSheetId: sheet.styleSheetId,
      file: info.file,
      sourceURL: sheet.sourceURL ?? "",
      title: sheet.title ?? "",
      origin: sheet.origin ?? "unknown",
      isInline: sheet.isInline === true,
      length: Number.isFinite(sheet.length) ? sheet.length : text.length,
      parsedRules: info.parsedRules,
      rules: 0, usedRules: 0, unusedRules: 0,
      characters: 0, usedCharacters: 0, unusedCharacters: 0,
      atRuleUsages: 0,
    });
  }
  const unusedRules = [];
  const unmatchedUsages = [];
  let usedRuleCount = 0;
  let totalRuleCount = 0;
  let usedCharacterCount = 0;
  let totalCharacterCount = 0;
  let atRuleUsageCount = 0;
  for (const sheet of sheetList) {
    const id = sheet.styleSheetId;
    const stat = sheetStats.get(id);
    const rules = rulesBySheet.get(id) ?? [];
    const atRules = atRulesBySheet.get(id) ?? [];
    const text = textsMap.get(id) ?? "";
    const ruleByRange = new Map(rules.map((rule) => [rule.startOffset + ":" + rule.endOffset, rule]));
    const usedRuleRanges = new Set();
    for (const usage of usagesBySheet.get(id) ?? []) {
      const rangeKey = usage.startOffset + ":" + usage.endOffset;
      if (ruleByRange.has(rangeKey)) {
        if (usage.used) usedRuleRanges.add(rangeKey);
        continue;
      }
      // CDP 的 CSS.stopRuleUsageTracking 同时返回 @layer / @media 等容器级命中记录
      // （@layer 是整个块、@media 只覆盖条件 prelude）。它们不是 style rule：
      // 落在任一 at-rule 区间内即归类为容器记录，不参与规则覆盖率也不报“无法映射”。
      if (atRules.some((at) => usage.startOffset >= at.startOffset && usage.endOffset <= at.endOffset)) {
        atRuleUsageCount += 1;
        if (stat) stat.atRuleUsages += 1;
        continue;
      }
      unmatchedUsages.push({
        styleSheetId: id,
        startOffset: usage.startOffset,
        endOffset: usage.endOffset,
        used: usage.used,
        snippet: normalizeCssText(text.slice(usage.startOffset, usage.endOffset)).slice(0, 180),
      });
    }
    // CDP 只返回“命中过”的规则（全部 used=true；未命中不会出现）。
    // 因而未使用规则 = 解析出的全部 style rule - 精确命中的 style rule。
    for (const rule of rules) {
      const rangeKey = rule.startOffset + ":" + rule.endOffset;
      const characters = Math.max(0, Number(rule.endOffset) - Number(rule.startOffset));
      totalRuleCount += 1;
      totalCharacterCount += characters;
      if (stat) { stat.rules += 1; stat.characters += characters; }
      if (usedRuleRanges.has(rangeKey)) {
        usedRuleCount += 1; usedCharacterCount += characters;
        if (stat) { stat.usedRules += 1; stat.usedCharacters += characters; }
      } else {
        if (stat) { stat.unusedRules += 1; stat.unusedCharacters += characters; }
        unusedRules.push({
          styleSheetId: id, file: stat?.file ?? "", selector: rule.selector, context: rule.context,
          startOffset: rule.startOffset, endOffset: rule.endOffset, line: rule.line, characters,
        });
      }
    }
  }
  const fileStats = new Map();
  for (const stat of sheetStats.values()) {
    const row = fileStats.get(stat.file) ?? {
      file: stat.file, styleSheetIds: [], sheets: 0, rules: 0, usedRules: 0, unusedRules: 0,
      characters: 0, usedCharacters: 0, unusedCharacters: 0,
    };
    row.styleSheetIds.push(stat.styleSheetId);
    row.sheets += 1;
    row.rules += stat.rules; row.usedRules += stat.usedRules; row.unusedRules += stat.unusedRules;
    row.characters += stat.characters; row.usedCharacters += stat.usedCharacters; row.unusedCharacters += stat.unusedCharacters;
    fileStats.set(stat.file, row);
  }
  const sheetsOut = [...sheetStats.values()]
    .map((stat) => ({ ...stat, ruleCoverage: ratioOrNull(stat.usedRules, stat.rules), charCoverage: ratioOrNull(stat.usedCharacters, stat.characters) }))
    .sort((a, b) => a.styleSheetId.localeCompare(b.styleSheetId));
  const filesOut = [...fileStats.values()]
    .map((row) => ({ ...row, ruleCoverage: ratioOrNull(row.usedRules, row.rules), charCoverage: ratioOrNull(row.usedCharacters, row.characters) }))
    .sort((a, b) => a.file.localeCompare(b.file) || a.styleSheetIds[0].localeCompare(b.styleSheetIds[0]));
  unusedRules.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.startOffset - b.startOffset);
  const missingTextSheets = Array.isArray(meta.missingTexts) ? meta.missingTexts : [];
  const summary = {
    styleSheets: sheetsOut.length,
    files: filesOut.length,
    rules: totalRuleCount,
    usedRules: usedRuleCount,
    unusedRules: totalRuleCount - usedRuleCount,
    ruleCoverage: ratioOrNull(usedRuleCount, totalRuleCount),
    characters: totalCharacterCount,
    usedCharacters: usedCharacterCount,
    unusedCharacters: totalCharacterCount - usedCharacterCount,
    charCoverage: ratioOrNull(usedCharacterCount, totalCharacterCount),
    parsedRules: sheetsOut.reduce((sum, sheet) => sum + sheet.parsedRules, 0),
    sheetsWithoutUsage: sheetsOut.filter((sheet) => sheet.usedRules === 0).length,
    atRuleUsages: atRuleUsageCount,
    unmatchedUsages: unmatchedUsages.length,
    missingTextSheets: missingTextSheets.length,
    ignoredSheets: meta.ignoredSheets ?? 0,
    ignoredUsageEntries: meta.ignoredUsageEntries ?? 0,
  };
  return {
    version: 1,
    readOnly: true,
    summary,
    files: filesOut,
    sheets: sheetsOut,
    unusedRules,
    unmatchedUsages,
    missingTextSheets,
    notes: [
      "used = 观察窗口内匹配过的规则；unused 不等于可删除（:hover、@media print、懒加载、未触达状态都可能未命中）。",
      "CDP stopRuleUsageTracking 只返回命中过的规则；unused 由全部解析 style rule 减去命中规则得出，@layer/@media 容器记录单独计入 summary.atRuleUsages。",
      "只读报告：仅调用 CDP 的 DOM/CSS/Runtime 查询与覆盖率接口；--eval 表达式由使用者自行负责，勿执行写入或同步动作。",
    ],
  };
}

export function formatPercent(ratio) {
  return ratio == null ? "—" : (ratio * 100).toFixed(1) + "%";
}

/** 人工可读摘要；完整机器可读数据永远在 --json / --out 的 JSON 里。 */
export function formatHumanCoverageReport(report, { top = DEFAULT_TOP } = {}) {
  const s = report.summary ?? {};
  const lines = ["页面 CSS 覆盖率报告（只读；CDP rule usage 快照）"];
  if (report.target) lines.push("  目标：port " + report.target.port + " · " + (report.target.title || "(无标题)") + " · " + report.target.url);
  if (report.window) {
    lines.push("  观察窗口：" + report.window.waitMs + " ms" + (report.window.eval ? "（已执行 --eval）" : "") + (report.window.evalError ? "；--eval 失败：" + report.window.evalError : ""));
  }
  lines.push(
    "  样式表 " + s.styleSheets + " 张 / 文件 " + s.files + " 个；规则 " + s.usedRules + "/" + s.rules + " 命中（" + formatPercent(s.ruleCoverage) + "）；未使用规则 " + s.unusedRules + " 条；字符 " + s.usedCharacters + "/" + s.characters + "（" + formatPercent(s.charCoverage) + "）",
  );
  if (s.unmatchedUsages) lines.push("  注意：有 " + s.unmatchedUsages + " 条 ruleUsage 无法映射到规则区间（见 JSON unmatchedUsages）。");
  if (s.atRuleUsages) lines.push("  另有 " + s.atRuleUsages + " 条 @layer / @media 等容器级 usage 记录（不计入 style rule 覆盖率，见 summary.atRuleUsages）。");
  if (s.missingTextSheets) lines.push("  注意：有 " + s.missingTextSheets + " 张样式表取不到文本（见 JSON missingTextSheets）。");
  lines.push("", "文件维度（按未使用规则数降序）：");
  const files = [...(report.files ?? [])].sort((a, b) => b.unusedRules - a.unusedRules || b.rules - a.rules || a.file.localeCompare(b.file));
  if (!files.length) lines.push("  （无样式表）");
  for (const file of files) {
    lines.push(
      "  " + file.file + "  rules " + file.usedRules + "/" + file.rules + " (" + formatPercent(file.ruleCoverage) + "), unused " + file.unusedRules + ", chars " + file.usedCharacters + "/" + file.characters + " (" + formatPercent(file.charCoverage) + ")",
    );
  }
  const unused = report.unusedRules ?? [];
  lines.push("", "未使用规则（显示前 " + Math.min(top, unused.length) + " / " + unused.length + " 条；完整清单见 JSON unusedRules）：");
  if (!unused.length) lines.push("  （无）");
  for (const rule of unused.slice(0, top)) {
    lines.push("  " + rule.file + ":" + rule.line + "  " + (rule.context ? rule.context + " " : "") + rule.selector);
  }
  lines.push("", "口径：used = 观察窗口内实际匹配过；unused ≠ 可删除（:hover、@media print、懒加载、未触达状态都可能显示未使用）。");
  lines.push("完整 JSON：加 --json 输出到 stdout，或 --out <file> 写入文件（含文件维度、sheets、unusedRules、unmatchedUsages）。");
  return lines.join("\n");
}

function parseIntegerOption(flag, value, min, max) {
  if (!/^\d+$/.test(String(value))) throw new Error(flag + " 需要整数：" + value);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) throw new Error(flag + " 超出范围 " + min + ".." + max + "：" + value);
  return number;
}

export function parseCliArgs(argv = []) {
  const options = { port: DEFAULT_PORT, waitMs: DEFAULT_WAIT_MS, eval: null, out: null, json: false, top: DEFAULT_TOP, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    let flag = raw;
    let inlineValue;
    if (typeof raw === "string" && raw.startsWith("--")) {
      const eq = raw.indexOf("=");
      if (eq > 0) { flag = raw.slice(0, eq); inlineValue = raw.slice(eq + 1); }
    }
    if (flag === "--json" || flag === "--help" || flag === "-h") {
      if (inlineValue !== undefined) throw new Error("参数不支持 = 值：" + raw);
      if (flag === "--json") options.json = true;
      else options.help = true;
      continue;
    }
    if (flag === "--port" || flag === "--wait-ms" || flag === "--eval" || flag === "--out" || flag === "--top") {
      let value = inlineValue;
      if (value === undefined) { i += 1; value = argv[i]; }
      if (value === undefined) throw new Error("参数缺少值：" + flag);
      if (flag === "--port") options.port = parseIntegerOption(flag, value, 1, 65535);
      else if (flag === "--wait-ms") options.waitMs = parseIntegerOption(flag, value, 0, 600000);
      else if (flag === "--top") options.top = parseIntegerOption(flag, value, 1, 1000);
      else if (flag === "--eval") { if (!String(value).trim()) throw new Error("--eval 不能为空"); options.eval = value; }
      else if (flag === "--out") { if (!String(value).trim()) throw new Error("--out 不能为空"); options.out = value; }
      continue;
    }
    throw new Error("未知参数：" + raw);
  }
  return options;
}

export function formatHelp() {
  return [
    "页面 CSS 覆盖率报告（只读；连接已运行的桌面应用 CDP，不自动启动 Electron）",
    "",
    "用法：node scripts/css-audit/css-coverage.mjs [--port 9222] [--wait-ms 1000] [--eval <js>] [--out <json>] [--json] [--top 25]",
    "",
    "  --port <n>        CDP 端口，默认 9222（需应用以 --remote-debugging-port 启动）",
    "  --wait-ms <n>     开始追踪后的观察窗口（毫秒），默认 1000；--eval 在窗口前执行",
    "  --eval <js>       在页面里执行一次 Runtime.evaluate 表达式（可 await；例如切换页面状态）",
    "  --out <file>      把完整 JSON 写到文件（目录自动创建）；标准输出仍打印人工摘要",
    "  --json            把完整 JSON 打印到 stdout（不打印人工摘要）",
    "  --top <n>         人工摘要列出的未使用规则条数，默认 25",
    "  -h, --help        显示本帮助",
    "",
    "只读：不启动 Electron、不改设备/用户数据、不进入 CI。--eval 表达式由使用者负责（勿执行写入/同步操作）。",
    "口径：used = 观察窗口内匹配过的规则；unused 不等于可删除（:hover、@media print、懒加载与未触达状态可能未命中）。",
  ].join("\n");
}

// ── CDP 连接（Node 24 全局 fetch / WebSocket；不自动启动 Electron）────────────────

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

/** 取 /json/list 里的 page targets；连不上给出可操作提示。 */
export async function fetchPageTargets(port, { fetchImpl = fetch, timeoutMs = 5000 } = {}) {
  if (typeof fetchImpl !== "function") throw new Error("当前 Node 没有全局 fetch（需要 Node 24）");
  let response;
  try { response = await fetchImpl("http://127.0.0.1:" + port + "/json/list", { signal: AbortSignal.timeout(timeoutMs) }); }
  catch (error) {
    throw new Error("无法连接 CDP http://127.0.0.1:" + port + "（请确认桌面应用已以 --remote-debugging-port=" + port + " 启动；本工具不会启动 Electron）：" + (error?.message ?? error));
  }
  if (!response.ok) throw new Error("CDP /json/list 返回 http " + response.status);
  const list = await response.json();
  if (!Array.isArray(list)) throw new Error("CDP /json/list 返回格式异常");
  const pages = list.filter((target) => target && target.type === "page" && typeof target.webSocketDebuggerUrl === "string" && !String(target.url ?? "").startsWith("devtools://"));
  if (!pages.length) throw new Error("端口 " + port + " 上没有可用的 page target（不自动启动 Electron）");
  return pages;
}

/** 优先选打包版应用 origin 或本地 dev 页，其次任意普通 page target。 */
export function pickPageTarget(pages) {
  return pages.find((page) => /^(lakexlocalnote-electron|app):\/\//.test(page.url || ""))
    ?? pages.find((page) => /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(page.url || ""))
    ?? pages[0];
}

function createCdpClient(ws, { timeoutMs = CDP_TIMEOUT_MS } = {}) {
  let nextId = 0;
  const pending = new Map();
  const listeners = new Map();
  const fail = (error) => {
    for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(error); }
    pending.clear();
  };
  ws.addEventListener("message", (event) => {
    let message;
    try { message = JSON.parse(typeof event.data === "string" ? event.data : String(event.data)); } catch { return; }
    if (message.id !== undefined) {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.reject(new Error("CDP " + entry.method + " 失败：" + (message.error.message || JSON.stringify(message.error))));
      else entry.resolve(message.result ?? {});
      return;
    }
    if (message.method) {
      const set = listeners.get(message.method);
      if (!set) return;
      for (const fn of set) { try { fn(message.params ?? {}); } catch { /* 监听器不打断消息循环 */ } }
    }
  });
  ws.addEventListener("close", () => fail(new Error("CDP 连接已关闭")));
  ws.addEventListener("error", () => fail(new Error("CDP WebSocket 连接错误")));
  return {
    send(method, params = {}) {
      if (ws.readyState !== 1) return Promise.reject(new Error("CDP 连接未打开：" + method));
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (pending.has(id)) { pending.delete(id); reject(new Error("CDP 调用超时 " + timeoutMs + "ms：" + method)); }
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer, method });
        try { ws.send(JSON.stringify({ id, method, params })); }
        catch (error) { clearTimeout(timer); pending.delete(id); reject(new Error("CDP 发送失败：" + (error?.message ?? error))); }
      });
    },
    on(method, fn) {
      if (!listeners.has(method)) listeners.set(method, new Set());
      listeners.get(method).add(fn);
    },
    close() { try { ws.close(); } catch { /* 已关闭 */ } },
  };
}

/**
 * 连接已运行的桌面应用并采集一次覆盖率快照。
 * 流程：CSS.enable（收 styleSheetAdded）→ CSS.startRuleUsageTracking → 可选 Runtime.evaluate(--eval)
 * → 等 waitMs → CSS.stopRuleUsageTracking → 取样式表文本 / DOM.describeNode 补内联 owner → 聚合。
 * 不写磁盘；--out 由 CLI 层负责。
 */
export async function collectCssCoverage(options = {}) {
  const port = options.port ?? DEFAULT_PORT;
  const waitMs = options.waitMs ?? DEFAULT_WAIT_MS;
  const evalExpression = options.eval ?? null;
  if (typeof WebSocket !== "function") throw new Error("当前 Node 没有全局 WebSocket（需要 Node 24）");
  const pages = await fetchPageTargets(port);
  const target = pickPageTarget(pages);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("连接 CDP WebSocket 超时：" + target.webSocketDebuggerUrl)), 10000);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("无法连接 CDP WebSocket：" + target.webSocketDebuggerUrl)); }, { once: true });
  });
  const client = createCdpClient(ws);
  try {
    const headers = new Map();
    const removed = new Set();
    client.on("CSS.styleSheetAdded", (params) => {
      const header = params?.header;
      if (header && header.styleSheetId) headers.set(header.styleSheetId, header);
    });
    client.on("CSS.styleSheetRemoved", (params) => { if (params?.styleSheetId) removed.add(params.styleSheetId); });
    await client.send("DOM.enable");
    await client.send("Runtime.enable");
    await client.send("CSS.enable");
    await sleep(100);
    await client.send("CSS.startRuleUsageTracking");
    let evalError = null;
    if (evalExpression !== null) {
      const result = await client.send("Runtime.evaluate", { expression: evalExpression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (result.exceptionDetails) evalError = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? JSON.stringify(result.exceptionDetails);
    }
    await sleep(waitMs);
    const stopped = await client.send("CSS.stopRuleUsageTracking");
    const allUsages = Array.isArray(stopped.ruleUsage) ? stopped.ruleUsage : [];
    const isReportable = (header) => !header || (header.origin !== "user-agent" && header.origin !== "inspector");
    const ignoredHeaders = [...headers.values()].filter((header) => !isReportable(header));
    const ignoredIds = new Set(ignoredHeaders.map((header) => header.styleSheetId));
    const usages = allUsages.filter((usage) => !ignoredIds.has(usage.styleSheetId));
    const ignoredUsageEntries = allUsages.length - usages.length;
    const ids = new Set();
    for (const header of headers.values()) if (isReportable(header)) ids.add(header.styleSheetId);
    for (const usage of usages) if (usage && usage.styleSheetId) ids.add(usage.styleSheetId);
    const sheets = [...ids].map((id) => headers.get(id) ?? { styleSheetId: id, sourceURL: "", origin: "unknown", isInline: false, title: "", length: 0 });
    const texts = {};
    const missingTexts = [];
    for (const sheet of sheets) {
      try {
        const response = await client.send("CSS.getStyleSheetText", { styleSheetId: sheet.styleSheetId });
        texts[sheet.styleSheetId] = typeof response.text === "string" ? response.text : "";
      } catch {
        missingTexts.push(sheet.styleSheetId);
        texts[sheet.styleSheetId] = "";
      }
    }
    const owners = {};
    await Promise.all(sheets.filter((sheet) => sheet.isInline && sheet.ownerNode != null).map(async (sheet) => {
      try {
        const response = await client.send("DOM.describeNode", { nodeId: sheet.ownerNode, depth: 0 });
        const node = response.node;
        if (!node) return;
        const attrs = {};
        const list = Array.isArray(node.attributes) ? node.attributes : [];
        for (let i = 0; i + 1 < list.length; i += 2) attrs[list[i]] = list[i + 1];
        owners[sheet.styleSheetId] = { nodeName: node.nodeName, attributes: attrs };
      } catch { /* owner 描述只用于文件标签；失败退回 sourceURL / inline#id */ }
    }));
    const report = buildCoverageReport({
      sheets, texts, usages, owners,
      meta: { cwd: process.cwd(), ignoredSheets: ignoredHeaders.length, ignoredUsageEntries, missingTexts },
    });
    return {
      ...report,
      generatedAt: new Date().toISOString(),
      target: { port, id: target.id ?? "", title: target.title ?? "", url: target.url ?? "" },
      window: { waitMs, eval: evalExpression, evalError },
      removedSheets: [...removed],
    };
  } finally {
    client.close();
  }
}

async function main(argv) {
  const options = parseCliArgs(argv);
  if (options.help) { console.log(formatHelp()); return 0; }
  const report = await collectCssCoverage(options);
  const jsonText = JSON.stringify(report, null, 2) + "\n";
  if (options.out) {
    const outPath = path.resolve(options.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, jsonText, "utf8");
  }
  if (options.json) process.stdout.write(jsonText);
  else {
    console.log(formatHumanCoverageReport(report, { top: options.top }));
    if (options.out) console.log("\nJSON 已写入：" + path.resolve(options.out));
  }
  return report.window?.evalError ? 1 : 0;
}

function isMain() {
  try { return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(fs.realpathSync(process.argv[1])); }
  catch { return false; }
}

if (isMain()) {
  main(process.argv.slice(2)).then((code) => { if (code) process.exitCode = code; }).catch((error) => {
    console.error("[css-coverage] " + (error?.message ?? error));
    process.exitCode = 2;
  });
}
