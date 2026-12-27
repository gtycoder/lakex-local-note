import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import {
  LAYER_TARGETS, REPO_ROOT, buildLayerBaselineReport, extractLayerManifest, formatHumanReport, inspectLayerTarget, parseCliArgs,
} from "./layer-baseline.mjs";
import { scanCssDeclarations } from "../../src/lib/cssDeclScan";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "layer-baseline.mjs");
let tempDir: string | null = null;
const makeTemp = () => { tempDir = mkdtempSync(path.join(tmpdir(), "lake-layer-baseline-")); return tempDir; };
afterEach(() => { if (tempDir) rmSync(tempDir, { recursive: true, force: true }); tempDir = null; });

describe("scanCssDeclarations（围栏/脚本共享口径）", () => {
  it("统计声明与重复 (选择器,属性) 组，跳过注释/字符串/声明型 at-rule", () => {
    const css = [
      "/* .fake { color: red; } */",
      ".a { color: red; content: \"x\"; padding: 0; }",
      "@keyframes k { from { opacity: 0; } to { opacity: 1; } }",
      ".b { color: blue; color: red; }",
      ".empty { }",
      "@media (max-width: 1px) { }",
    ].join("\n");
    expect(scanCssDeclarations(css)).toEqual({ decls: 5, dupGroups: 1, emptyRules: 1, emptyAtRules: 1 });
  });
});

describe("从围栏测试源码提取 FILES / BASELINE", () => {
  it("允许行注释、尾随逗号与注释里的花括号，不执行测试代码", () => {
    const source = [
      "const FILES = [\"a.css\", \"b.css\",];",
      "const BASELINE: Record<string, { decls: number; dupGroups: number }> = {",
      "  \"a.css\": { decls: 2, dupGroups: 0 }, // { 注释里的花括号 }",
      "  \"b.css\": { decls: 1, dupGroups: 1 },",
      "};",
    ].join("\n");
    const manifest = extractLayerManifest(source, "fixture.test.ts");
    expect(manifest.issues).toEqual([]);
    expect(manifest.files).toEqual(["a.css", "b.css"]);
    expect(manifest.baseline).toEqual({ "a.css": { decls: 2, dupGroups: 0 }, "b.css": { decls: 1, dupGroups: 1 } });
  });
  it("仓库里两端真实围栏都能解析且当前 --check 语义通过", () => {
    const report = buildLayerBaselineReport(REPO_ROOT);
    expect(report.readOnly).toBe(true);
    expect(report.targets.map((target) => target.name)).toEqual(["desktop", "mobile"]);
    expect(report.targets.every((target) => target.files.length > 20)).toBe(true);
    expect(report.summary.issues).toBe(0);
    expect(report.ok).toBe(true);
    expect(report.targets.find((target) => target.name === "mobile")?.files.some((row) => row.file === "mobile/mobile.css")).toBe(true);
  });
});

describe("只读建议计数 / diff", () => {
  it("超基线给出实测建议计数与 issue，回调（可收紧）给出建议计数，且绝不改测试/CSS 文件", () => {
    const root = makeTemp();
    mkdirSync(path.join(root, "src/styles"), { recursive: true });
    const testFile = path.join(root, "src/styles/cssLayers.test.ts");
    const testSource = [
      "const FILES = [\"a.css\", \"b.css\"];",
      "const BASELINE = {",
      "  \"a.css\": { decls: 1, dupGroups: 0 },",
      "  \"b.css\": { decls: 5, dupGroups: 0 },",
      "};",
    ].join("\n");
    writeFileSync(testFile, testSource);
    writeFileSync(path.join(root, "src/a.css"), ".a { color: red; padding: 0; }");
    writeFileSync(path.join(root, "src/b.css"), ".b { color: red; }");
    const target = LAYER_TARGETS.find((item) => item.name === "desktop")!;
    const beforeA = readFileSync(path.join(root, "src/a.css"), "utf8");
    const beforeB = readFileSync(path.join(root, "src/b.css"), "utf8");
    const result = inspectLayerTarget(root, target);
    expect(result.ok).toBe(false);
    const a = result.files.find((row) => row.file === "a.css")!;
    expect(a.status).toBe("growth");
    expect(a.suggested).toEqual({ decls: 2, dupGroups: 0 });
    expect(result.issues.some((issue: { kind: string; file?: string }) => issue.kind === "growth" && issue.file === "a.css")).toBe(true);
    const b = result.files.find((row) => row.file === "b.css")!;
    expect(b.status).toBe("tighten");
    expect(b.suggested).toEqual({ decls: 1, dupGroups: 0 });
    expect(readFileSync(testFile, "utf8")).toBe(testSource);
    expect(readFileSync(path.join(root, "src/a.css"), "utf8")).toBe(beforeA);
    expect(readFileSync(path.join(root, "src/b.css"), "utf8")).toBe(beforeB);
    const human = formatHumanReport(buildLayerBaselineReport(root, { targets: [target] }));
    expect(human).toContain("[超基线] a.css");
    expect(human).toContain("[可收紧] b.css");
    expect(human).toContain("不会修改测试文件");
  });

  it("未登记 CSS / 缺基线 / 空壳都要报出来（与围栏同口径）", () => {
    const root = makeTemp();
    mkdirSync(path.join(root, "src/mobile"), { recursive: true });
    const testFile = path.join(root, "src/mobile/mobileLayers.test.ts");
    writeFileSync(testFile, [
      "const FILES = [\"mobile/known.css\", \"mobile/unbaselined.css\"];",
      "const BASELINE = { \"mobile/known.css\": { decls: 1, dupGroups: 0 } };",
    ].join("\n"));
    writeFileSync(path.join(root, "src/mobile/known.css"), ".k { }");
    writeFileSync(path.join(root, "src/mobile/unbaselined.css"), ".u { color: red; }");
    writeFileSync(path.join(root, "src/mobile/wild.css"), ".w { color: red; }");
    const target = LAYER_TARGETS.find((item) => item.name === "mobile")!;
    const result = inspectLayerTarget(root, target);
    expect(result.ok).toBe(false);
    const kinds = new Set(result.issues.map((issue: { kind: string }) => issue.kind));
    expect(kinds.has("empty-shell")).toBe(true);
    expect(kinds.has("missing-baseline")).toBe(true);
    expect(kinds.has("unregistered")).toBe(true);
    expect(result.files.find((row) => row.file === "mobile/wild.css")?.status).toBe("unregistered");
  });
});

describe("CLI 契约", () => {
  it("--json --target mobile 输出纯 JSON 且退出码 0；--check 全仓当前通过；非法参数明确报错", () => {
    const jsonRun = spawnSync(process.execPath, [script, "--json", "--target", "mobile"], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(jsonRun.status).toBe(0);
    const parsed = JSON.parse(jsonRun.stdout);
    expect(parsed.readOnly).toBe(true);
    expect(parsed.targets).toHaveLength(1);
    expect(parsed.targets[0].name).toBe("mobile");
    const checkRun = spawnSync(process.execPath, [script, "--check"], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(checkRun.status).toBe(0);
    expect(checkRun.stdout).toContain("结论：通过");
    expect(parseCliArgs(["--json", "--check", "--target", "desktop"])).toMatchObject({ json: true, check: true, target: "desktop" });
    expect(() => parseCliArgs(["--unknown"])).toThrow(/未知参数/);
  });
});
