import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PORT, DEFAULT_WAIT_MS, buildCoverageReport, extractSourceUrlFromText, fetchPageTargets, fileLabelForSheet,
  findRuleForUsage, formatHumanCoverageReport, formatPercent, lineNumberAt, normalizeCssText, normalizeFileUrl, parseCliArgs,
  parseCssRuleSet, parseCssRules, pickPageTarget,
} from "./css-coverage.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "css-coverage.mjs");
const REPO_ROOT = path.resolve(here, "../..");

describe("CSS 规则区间解析（纯逻辑）", () => {
  const css = [
    "/* heading */",
    ".a, .b { color: red; }",
    "@media (max-width: 600px) {",
    "  @supports (display: grid) {",
    "    .grid { display: grid; }",
    "  }",
    "  .narrow { display: none; }",
    "}",
    "@layer kit {",
    "  .layered { padding: 0; }",
    "}",
    "@keyframes spin { from { opacity: 0; } to { opacity: 1; } }",
    "@font-face { font-family: X; src: url(x.woff2); }",
    ".quoted::after { content: \"}\"; }",
    "@import url(\"x.css\");",
    ".tail { color: blue; }",
  ].join("\n");
  const rules = parseCssRules(css);

  it("穿透 @media/@supports/@layer，跳过 @keyframes/@font-face/@import，字符串里的 } 不截断规则", () => {
    expect(rules.map((rule) => rule.selector)).toEqual([".a, .b", ".grid", ".narrow", ".layered", ".quoted::after", ".tail"]);
    expect(rules.map((rule) => rule.context)).toEqual([
      "",
      "@media (max-width: 600px) @supports (display: grid)",
      "@media (max-width: 600px)",
      "@layer kit",
      "",
      "",
    ]);
    expect(rules.map((rule) => rule.line)).toEqual([2, 5, 7, 10, 14, 16]);
    for (const [index, expected] of [".a, .b { color: red; }", ".grid { display: grid; }", ".narrow { display: none; }", ".layered { padding: 0; }", ".quoted::after { content: \"}\"; }", ".tail { color: blue; }"].entries()) {
      expect(css.slice(rules[index].startOffset, rules[index].endOffset)).toBe(expected);
    }
  });

  it("规范化注释/空白与行号查找", () => {
    expect(normalizeCssText(".a /* x */\n  .b")).toBe(".a .b");
    expect(lineNumberAt([0, 4, 9], 0)).toBe(1);
    expect(lineNumberAt([0, 4, 9], 4)).toBe(2);
    expect(lineNumberAt([0, 4, 9], 20)).toBe(3);
    expect(parseCssRules("")).toEqual([]);
  });

  it("parseCssRuleSet 同时记录 at-rule 完整区间，供容器级 usage 归类", () => {
    const source = "@media (max-width: 600px) { .m { color: red; } }\n@layer kit { .k { color: blue; } }";
    const set = parseCssRuleSet(source);
    expect(set.rules.map((rule) => rule.selector)).toEqual([".m", ".k"]);
    expect(set.atRules.map((rule) => rule.name)).toEqual(["media", "layer"]);
    expect(source.slice(set.atRules[0].startOffset, set.atRules[0].endOffset)).toBe("@media (max-width: 600px) { .m { color: red; } }");
    expect(source.slice(set.atRules[1].startOffset, set.atRules[1].endOffset)).toBe("@layer kit { .k { color: blue; } }");
  });
});

describe("样式表文件标签与 ruleUsage 映射", () => {
  it("URL 归一：http 去 origin/query、自定义 scheme 保留 host、file 保留绝对路径", () => {
    expect(normalizeFileUrl("http://127.0.0.1:1421/src/styles.css?direct#v")).toBe("src/styles.css");
    expect(normalizeFileUrl("lakexlocalnote-electron://app/assets/index-abc.css")).toBe("app/assets/index-abc.css");
    expect(normalizeFileUrl("file:///Users/me/app/styles.css")).toBe("/Users/me/app/styles.css");
    expect(normalizeFileUrl("data:text/css,.a{}")).toBe("data:style");
  });

  it("内联标签优先 owner 的 data-vite-dev-id、可相对 cwd；无 URL 时退为 inline#id", () => {
    const text = ".x {}\n/*# sourceURL=/repo/from-comment.css */";
    expect(extractSourceUrlFromText(text)).toBe("/repo/from-comment.css");
    expect(fileLabelForSheet(
      { styleSheetId: "1", isInline: true, sourceURL: "http://127.0.0.1:1421/" }, "",
      { attributes: { "data-vite-dev-id": "/repo/src/styles/app/tabs.css" } }, { cwd: "/repo" },
    )).toBe("src/styles/app/tabs.css");
    expect(fileLabelForSheet({ styleSheetId: "2", sourceURL: "http://127.0.0.1:1421/src/styles.css" }, "")).toBe("src/styles.css");
    expect(fileLabelForSheet({ styleSheetId: "3", isInline: true, sourceURL: "" }, text, null)).toBe("/repo/from-comment.css");
    expect(fileLabelForSheet({ styleSheetId: "3b", isInline: true, sourceURL: "" }, text, null, { cwd: "/repo" })).toBe("from-comment.css");
    expect(fileLabelForSheet({ styleSheetId: "4", isInline: true }, "", null)).toBe("inline#4");
  });

  it("findRuleForUsage 先精确区间、再按最大重叠兜底；无交集返回 null", () => {
    const css = ".a { color: red; }\n.b { color: blue; }";
    const rules = parseCssRules(css);
    expect(findRuleForUsage(rules, rules[1].startOffset, rules[1].endOffset)?.selector).toBe(".b");
    expect(findRuleForUsage(rules, rules[0].startOffset + 1, rules[0].endOffset - 1)?.selector).toBe(".a");
    expect(findRuleForUsage(rules, 900, 950)).toBeNull();
  });
});

describe("覆盖率报告聚合（纯逻辑）", () => {
  const cssA = ".a { color: red; }\n.b { color: blue; }\n.c { color: green; }\n";
  const cssB = "@media (max-width: 600px) {\n  .m { display: none; }\n}\n.d { padding: 0; }\n";
  const rulesA = parseCssRules(cssA);
  const rulesB = parseCssRules(cssB);
  const usage = (sheetId: string, rule: { startOffset: number; endOffset: number }, used: boolean) => ({
    styleSheetId: sheetId, startOffset: rule.startOffset, endOffset: rule.endOffset, used,
  });
  const usages = [
    usage("a", rulesA[0], true),
    usage("a", rulesA[0], false), // 同区间重复：合并成 used=true，不重复计数
    usage("a", rulesA[1], false),
    usage("a", rulesA[2], false),
    usage("b", rulesB[0], false),
    usage("b", rulesB[1], true),
    // Chrome 对 @media 容器也会返回一条只覆盖条件 prelude 的命中记录；不应算成样式规则或无法映射。
    { styleSheetId: "b", startOffset: 7, endOffset: 7 + "(max-width: 600px)".length, used: true },
  ];
  const report = buildCoverageReport({
    sheets: [
      { styleSheetId: "a", sourceURL: "http://127.0.0.1:1421/src/styles/a.css", origin: "regular", isInline: false, title: "a.css" },
      { styleSheetId: "b", sourceURL: "", origin: "regular", isInline: true, title: "b.css" },
    ],
    texts: { a: cssA, b: cssB },
    usages: [...usages, { styleSheetId: "a", startOffset: 900, endOffset: 950, used: true }],
    owners: { b: { attributes: { "data-vite-dev-id": "/repo/src/styles/b.css" } } },
    meta: { cwd: "/repo", ignoredSheets: 2, ignoredUsageEntries: 1 },
  });

  it("规则/字符覆盖率、文件维度、未使用规则与未映射 usage 都正确", () => {
    expect(report.version).toBe(1);
    expect(report.readOnly).toBe(true);
    expect(report.summary.styleSheets).toBe(2);
    expect(report.summary.files).toBe(2);
    expect(report.summary.rules).toBe(5); // 重复区间只算一次；未映射的 900..950 不进 rules
    expect(report.summary.usedRules).toBe(2);
    expect(report.summary.unusedRules).toBe(3);
    expect(report.summary.ruleCoverage).toBeCloseTo(0.4, 8);
    expect(report.summary.unmatchedUsages).toBe(1);
    expect(report.summary.parsedRules).toBe(5);
    expect(report.summary.atRuleUsages).toBe(1);
    expect(report.summary.sheetsWithoutUsage).toBe(0);
    expect(report.summary.ignoredSheets).toBe(2);
    expect(report.summary.ignoredUsageEntries).toBe(1);
    const usedChars = (rulesA[0].endOffset - rulesA[0].startOffset) + (rulesB[1].endOffset - rulesB[1].startOffset);
    const allChars = [rulesA[0], rulesA[1], rulesA[2], rulesB[0], rulesB[1]].reduce((sum, rule) => sum + rule.endOffset - rule.startOffset, 0);
    expect(report.summary.characters).toBe(allChars);
    expect(report.summary.usedCharacters).toBe(usedChars);
    expect(report.summary.charCoverage).toBeCloseTo(usedChars / allChars, 8);
    expect(report.files.map((row: { file: string }) => row.file)).toEqual(["src/styles/a.css", "src/styles/b.css"]);
    const fileA = report.files.find((row: { file: string }) => row.file === "src/styles/a.css")!;
    expect(fileA).toMatchObject({ rules: 3, usedRules: 1, unusedRules: 2 });
    const fileB = report.files.find((row: { file: string }) => row.file === "src/styles/b.css")!;
    expect(fileB).toMatchObject({ rules: 2, usedRules: 1, unusedRules: 1 });
    expect(report.unusedRules.map((rule: { selector: string }) => rule.selector)).toEqual([".b", ".c", ".m"]);
    const narrow = report.unusedRules[2];
    expect(narrow.context).toBe("@media (max-width: 600px)");
    expect(narrow.line).toBe(2);
    expect(narrow.characters).toBe(rulesB[0].endOffset - rulesB[0].startOffset);
    expect(report.unmatchedUsages).toHaveLength(1);
    expect(report.unmatchedUsages[0]).toMatchObject({ styleSheetId: "a", startOffset: 900, endOffset: 950, used: true });
    expect(report.sheets.find((sheet: { styleSheetId: string }) => sheet.styleSheetId === "b")?.file).toBe("src/styles/b.css");
  });

  it("CDP 只返回命中规则：没有 usage 的样式表按全部规则算未使用，覆盖率是 0% 而不是 100%；空报告不抛错", () => {
    const empty = buildCoverageReport({
      sheets: [{ styleSheetId: "s", sourceURL: "http://127.0.0.1:1421/src/lazy.css" }],
      texts: { s: ".x { color: red; }" },
      usages: [],
    });
    expect(empty.summary.rules).toBe(1);
    expect(empty.summary.usedRules).toBe(0);
    expect(empty.summary.unusedRules).toBe(1);
    expect(empty.summary.sheetsWithoutUsage).toBe(1);
    expect(empty.summary.ruleCoverage).toBe(0);
    expect(empty.sheets[0].ruleCoverage).toBe(0);
    expect(empty.sheets[0].parsedRules).toBe(1);
    expect(empty.unusedRules[0].selector).toBe(".x");
    const blank = buildCoverageReport();
    expect(blank.summary.rules).toBe(0);
    expect(blank.summary.ruleCoverage).toBeNull();
    expect(blank.files).toEqual([]);
  });

  it("人工摘要含目标/窗口、文件维度、覆盖率、未使用规则与口径提醒", () => {
    const human = formatHumanCoverageReport({
      ...report,
      target: { port: 9222, title: "Lakex", url: "http://127.0.0.1:1421/" },
      window: { waitMs: 1000, eval: "window.__x = 1", evalError: null },
    }, { top: 2 });
    expect(human).toContain("port 9222");
    expect(human).toContain("1000 ms");
    expect(human).toContain("40.0%");
    expect(human).toContain("src/styles/a.css");
    expect(human).toContain("unused 2");
    expect(human).toContain(".b");
    expect(human).toContain("显示前 2 / 3");
    expect(human).not.toContain("  .m");
    expect(human).toContain("unused ≠ 可删除");
    expect(human).toContain("1 条 ruleUsage 无法映射");
    expect(human).toContain("容器级 usage 记录");
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(0.4)).toBe("40.0%");
  });
});

describe("CLI 参数解析与只读边界", () => {
  it("默认端口 9222 / wait 1000；空格与 = 两种写法、--eval/--out 都可选", () => {
    expect(parseCliArgs([])).toEqual({ port: DEFAULT_PORT, waitMs: DEFAULT_WAIT_MS, eval: null, out: null, json: false, top: 25, help: false });
    expect(DEFAULT_PORT).toBe(9222);
    expect(parseCliArgs(["--port", "9231", "--wait-ms", "0", "--eval", "document.title", "--out", "/tmp/coverage.json", "--json", "--top", "5"])).toEqual({
      port: 9231, waitMs: 0, eval: "document.title", out: "/tmp/coverage.json", json: true, top: 5, help: false,
    });
    expect(parseCliArgs(["--port=9222", "--wait-ms=250", "--eval=await window.ready()"])).toMatchObject({
      port: 9222, waitMs: 250, eval: "await window.ready()",
    });
    expect(parseCliArgs(["--help"])).toMatchObject({ help: true });
  });

  it("非法参数报错（端口范围、整数、缺值、未知参数）", () => {
    expect(() => parseCliArgs(["--port", "0"])).toThrow(/超出范围/);
    expect(() => parseCliArgs(["--port", "abc"])).toThrow(/需要整数/);
    expect(() => parseCliArgs(["--wait-ms", "-1"])).toThrow(/需要整数/);
    expect(() => parseCliArgs(["--eval"])).toThrow(/缺少值/);
    expect(() => parseCliArgs(["--out", ""])).toThrow(/不能为空/);
    expect(() => parseCliArgs(["--nope"])).toThrow(/未知参数/);
  });

  it("--help exit 0；未知参数 exit 2（不连接 CDP、不启动 Electron）", () => {
    const help = spawnSync(process.execPath, [script, "--help"], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("--port");
    expect(help.stdout).toContain("不自动启动 Electron");
    expect(help.stdout).toContain("不进入 CI");
    const bad = spawnSync(process.execPath, [script, "--nope"], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain("未知参数");
  });

  it("连不上 CDP 的错误提示不会偷偷拉起应用；page target 优先应用 origin", async () => {
    await expect(fetchPageTargets(1, { fetchImpl: async () => { throw new Error("ECONNREFUSED"); } })).rejects.toThrow(/不会启动 Electron/);
    const targets = [
      { type: "page", url: "http://example.com/", webSocketDebuggerUrl: "ws://x/1" },
      { type: "page", url: "lakexlocalnote-electron://app/index.html", webSocketDebuggerUrl: "ws://x/2" },
      { type: "background_page", url: "http://127.0.0.1:1421/", webSocketDebuggerUrl: "ws://x/3" },
    ];
    expect(pickPageTarget(targets)?.webSocketDebuggerUrl).toBe("ws://x/2");
    const pages = await fetchPageTargets(9222, {
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => [{ type: "page", url: "devtools://devtools/bundled/inspector.html", webSocketDebuggerUrl: "ws://bad" }, ...targets] }),
    });
    expect(pages).toHaveLength(2); // devtools 被排除
  });
});
