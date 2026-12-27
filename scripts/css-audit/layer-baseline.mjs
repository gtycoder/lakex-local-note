#!/usr/bin/env node
/**
 * CSS 层基线只读助手（261227）。
 *
 * 高频痛点：样式改完后要手动把 cssLayers.test.ts / mobileLayers.test.ts 的 BASELINE 数字改对。
 * 本脚本只「扫描 + 给出建议计数/diff」，绝不写回测试文件（不 auto-bless，基线调整仍由人评审后提交）。
 * 扫描器与两份测试共用 src/lib/cssDeclScan.ts，FILES / BASELINE 直接由测试源码的 TS AST 读取，
 * 因此不会出现「脚本口径与围栏口径」两份数字。
 *
 * 用法：
 *   node scripts/css-audit/layer-baseline.mjs                 人类可读报告（退出码 0）
 *   node scripts/css-audit/layer-baseline.mjs --check         有基线回退/超基线/漏登记/空壳时 exit 1
 *   node scripts/css-audit/layer-baseline.mjs --json          输出机器可读 JSON（可与 --check 组合）
 *   node scripts/css-audit/layer-baseline.mjs --target mobile 只扫一端（desktop / mobile）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { scanCssDeclarations } from "../../src/lib/cssDeclScan.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "../..");

/** 两端各自一份围栏（数字只存在测试文件里，本脚本不改）。 */
export const LAYER_TARGETS = [
  { name: "desktop", testFile: "src/styles/cssLayers.test.ts", cssRoot: "src", unregisteredDir: null },
  { name: "mobile", testFile: "src/mobile/mobileLayers.test.ts", cssRoot: "src", unregisteredDir: "src/mobile" },
];

function numericValue(node) {
  if (node && ts.isNumericLiteral(node)) return Number(node.text);
  return null;
}

/** 从层围栏测试源码里读出 FILES 数组与 BASELINE 对象（允许注释 / 尾随逗号，不执行测试文件）。 */
export function extractLayerManifest(source, fileName = "manifest.ts") {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let files = null;
  let baseline = null;
  const issues = [];
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (node.name.text === "FILES" && ts.isArrayLiteralExpression(node.initializer)) {
        files = [];
        for (const element of node.initializer.elements) {
          if (ts.isStringLiteral(element) || ts.isNoSubstitutionTemplateLiteral(element)) files.push(element.text);
          else issues.push("FILES 里有非字符串元素：" + element.getText(sourceFile).slice(0, 60));
        }
      }
      if (node.name.text === "BASELINE" && ts.isObjectLiteralExpression(node.initializer)) {
        baseline = {};
        for (const prop of node.initializer.properties) {
          if (!ts.isPropertyAssignment(prop)) { issues.push("BASELINE 含非 PropertyAssignment"); continue; }
          const key = ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name) || ts.isNumericLiteral(prop.name) ? prop.name.text : null;
          if (!key || !ts.isObjectLiteralExpression(prop.initializer)) { issues.push("BASELINE 条目无法解析：" + prop.getText(sourceFile).slice(0, 80)); continue; }
          const entry = { decls: null, dupGroups: null };
          for (const field of prop.initializer.properties) {
            if (!ts.isPropertyAssignment(field)) continue;
            const fieldName = ts.isIdentifier(field.name) || ts.isStringLiteral(field.name) ? field.name.text : null;
            const value = numericValue(field.initializer);
            if (fieldName === "decls" || fieldName === "dupGroups") entry[fieldName] = value;
          }
          if (entry.decls === null || entry.dupGroups === null) { issues.push("BASELINE 条目缺少数值字段：" + key); continue; }
          baseline[key] = entry;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (!files) issues.push("找不到 FILES 数组");
  if (!baseline) issues.push("找不到 BASELINE 对象");
  return { files: files ?? [], baseline: baseline ?? {}, issues };
}

function walkCss(directory, out = []) {
  if (!fs.existsSync(directory)) return out;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walkCss(full, out);
    else if (entry.name.endsWith(".css")) out.push(full);
  }
  return out;
}

export function inspectLayerTarget(root, target) {
  const testPath = path.join(root, target.testFile);
  const issues = [];
  const warnings = [];
  const rows = [];
  if (!fs.existsSync(testPath)) {
    return {
      name: target.name, testFile: target.testFile, ok: false, files: [], issues: [{ kind: "missing-test-file", message: "找不到围栏测试文件：" + target.testFile }], warnings,
    };
  }
  const manifest = extractLayerManifest(fs.readFileSync(testPath, "utf8"), target.testFile);
  for (const issue of manifest.issues) issues.push({ kind: "manifest-parse", message: issue });
  const registered = new Set();
  for (const rel of manifest.files) {
    registered.add(rel);
    const baseline = manifest.baseline[rel] ?? null;
    if (!baseline) issues.push({ kind: "missing-baseline", file: rel, message: rel + " 在 FILES 里但没有 BASELINE 条目" });
    const cssPath = path.join(root, target.cssRoot, rel);
    if (!fs.existsSync(cssPath)) {
      issues.push({ kind: "missing-file", file: rel, message: rel + " 在 FILES 里但源码不存在" });
      rows.push({ file: rel, baseline, actual: null, delta: null, suggested: null, status: "missing" });
      continue;
    }
    const actual = scanCssDeclarations(fs.readFileSync(cssPath, "utf8"));
    const delta = baseline ? { decls: actual.decls - baseline.decls, dupGroups: actual.dupGroups - baseline.dupGroups } : null;
    const growth = !!baseline && (actual.decls > baseline.decls || actual.dupGroups > baseline.dupGroups);
    const tighter = !!baseline && !growth && (actual.decls < baseline.decls || actual.dupGroups < baseline.dupGroups);
    const status = !baseline ? "missing-baseline" : growth ? "growth" : tighter ? "tighten" : "same";
    if (growth) {
      issues.push({
        kind: "growth", file: rel,
        message: rel + " 超出基线：声明 " + baseline.decls + " → " + actual.decls + "，重复组 " + baseline.dupGroups + " → " + actual.dupGroups + "（先收敛，或经评审再调基线）",
      });
    }
    if (actual.emptyRules > 0 || actual.emptyAtRules > 0) {
      issues.push({ kind: "empty-shell", file: rel, message: rel + " 留下空壳：空规则 " + actual.emptyRules + "，空 @media/@supports " + actual.emptyAtRules });
    }
    rows.push({
      file: rel, baseline, actual, delta, status,
      // 建议计数 = 实测值；只给建议，不写文件。回落（growth）时也照实报实测值。
      suggested: { decls: actual.decls, dupGroups: actual.dupGroups },
    });
  }
  for (const rel of Object.keys(manifest.baseline)) {
    if (!registered.has(rel)) warnings.push({ kind: "stale-baseline", file: rel, message: rel + " 有 BASELINE 条目但不在 FILES 中" });
  }
  if (target.unregisteredDir) {
    const dir = path.join(root, target.unregisteredDir);
    for (const full of walkCss(dir)) {
      const rel = path.relative(path.join(root, target.cssRoot), full).split(path.sep).join("/");
      if (registered.has(rel)) continue;
      const actual = scanCssDeclarations(fs.readFileSync(full, "utf8"));
      issues.push({ kind: "unregistered", file: rel, message: rel + " 未登记进 FILES + BASELINE" });
      rows.push({ file: rel, baseline: null, actual, delta: null, suggested: { decls: actual.decls, dupGroups: actual.dupGroups }, status: "unregistered" });
    }
  }
  const sortOrder = { growth: 0, "missing-baseline": 1, missing: 2, unregistered: 3, tighten: 4, same: 5 };
  rows.sort((a, b) => (sortOrder[a.status] ?? 9) - (sortOrder[b.status] ?? 9) || a.file.localeCompare(b.file));
  return { name: target.name, testFile: target.testFile, ok: issues.length === 0, files: rows, issues, warnings };
}

export function buildLayerBaselineReport(root = REPO_ROOT, { targets = LAYER_TARGETS } = {}) {
  const results = targets.map((target) => inspectLayerTarget(root, target));
  const files = results.flatMap((result) => result.files);
  const summary = {
    targets: results.length,
    files: files.length,
    growth: files.filter((row) => row.status === "growth").length,
    tighten: files.filter((row) => row.status === "tighten").length,
    unchanged: files.filter((row) => row.status === "same").length,
    issues: results.reduce((sum, result) => sum + result.issues.length, 0),
    warnings: results.reduce((sum, result) => sum + result.warnings.length, 0),
  };
  return { version: 1, readOnly: true, ok: results.every((result) => result.ok), targets: results, summary };
}

export function formatHumanReport(report) {
  const lines = ["CSS 层基线扫描（只读，不会修改测试文件）"];
  for (const target of report.targets) {
    lines.push("");
    lines.push("[" + target.name + "] " + target.testFile + " — " + (target.ok ? "OK" : "有问题") + "，共 " + target.files.length + " 个文件");
    for (const row of target.files) {
      if (row.status === "same") continue;
      const base = row.baseline;
      const actual = row.actual;
      const counts = actual ? "{ decls: " + actual.decls + ", dupGroups: " + actual.dupGroups + " }" : "（文件缺失）";
      if (row.status === "tighten") {
        lines.push("  [可收紧] " + row.file + "：声明 " + base.decls + " → " + actual.decls + "，重复组 " + base.dupGroups + " → " + actual.dupGroups + "；建议基线计数 " + counts);
      } else if (row.status === "growth") {
        lines.push("  [超基线] " + row.file + "：声明 " + base.decls + " → " + actual.decls + "，重复组 " + base.dupGroups + " → " + actual.dupGroups + "；实测计数 " + counts + "（先收敛；拒绝自动抬基线）");
      } else if (row.status === "unregistered") {
        lines.push("  [未登记] " + row.file + "：实测计数 " + counts + "（需先登记 FILES + BASELINE）");
      } else if (row.status === "missing-baseline") {
        lines.push("  [缺基线] " + row.file + "：实测计数 " + counts);
      } else if (row.status === "missing") {
        lines.push("  [缺文件] " + row.file);
      }
    }
    for (const issue of target.issues) {
      if (issue.kind === "growth") continue; // 已在文件行里给出建议计数
      lines.push("  [问题] " + issue.message);
    }
    for (const warning of target.warnings) lines.push("  [提示] " + warning.message);
  }
  lines.push("");
  const s = report.summary;
  lines.push("汇总：" + s.files + " 文件；超基线 " + s.growth + "；可收紧 " + s.tighten + "；未变 " + s.unchanged + "；问题 " + s.issues + "；提示 " + s.warnings + "。");
  lines.push(report.ok ? "结论：通过（基线未回退）。" : "结论：未通过（见上方问题/建议；本工具不会自动写回测试文件）。");
  return lines.join("\n");
}

export function parseCliArgs(argv) {
  const options = { json: false, check: false, target: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") options.json = true;
    else if (arg === "--check") options.check = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--target") {
      const value = argv[++i];
      if (!LAYER_TARGETS.some((target) => target.name === value)) throw new Error("--target 只能是 " + LAYER_TARGETS.map((t) => t.name).join(" / "));
      options.target = value;
    } else throw new Error("未知参数：" + arg);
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
    console.log("用法：node scripts/css-audit/layer-baseline.mjs [--json] [--check] [--target desktop|mobile]");
    console.log("只读扫描 src/styles/cssLayers.test.ts 与 src/mobile/mobileLayers.test.ts 的 FILES/BASELINE，输出建议计数/diff。");
    console.log("--check：出现超基线 / 漏登记 / 缺基线 / 缺文件 / 空壳时 exit 1；否则 exit 0。不会写回测试文件。");
    return;
  }
  const targets = options.target ? LAYER_TARGETS.filter((target) => target.name === options.target) : LAYER_TARGETS;
  const report = buildLayerBaselineReport(REPO_ROOT, { targets });
  console.log(options.json ? JSON.stringify(report, null, 2) : formatHumanReport(report));
  if (options.check && !report.ok) process.exitCode = 1;
}

if (isMain()) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error("[layer-baseline] " + (error?.message ?? error)); process.exitCode = 2; }
}
