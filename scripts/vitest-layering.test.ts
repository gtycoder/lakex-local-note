import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import unitConfig from "../vitest.config";
import perfConfig from "../vitest.perf.config";
import { PERF_TEST_INCLUDES, UNIT_TEST_EXCLUDES, UNIT_TEST_INCLUDES } from "../vitest.suites";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const glob = (patterns: string[]) => fs.globSync(patterns, { cwd: ROOT }).map((item) => item.split(path.sep).join("/"));

describe("vitest 单元 / 性能分层", () => {
  it("性能项目收集 perf/stress/benchmark；主单测排除同一批文件；并集覆盖原全量且无交集", () => {
    const perfFiles = glob(PERF_TEST_INCLUDES).sort();
    const allFiles = glob(UNIT_TEST_INCLUDES).sort();
    const unitFiles = allFiles.filter((file) => !perfFiles.includes(file));
    const overlap = unitFiles.filter((file) => perfFiles.includes(file));
    expect(overlap).toEqual([]);
    expect([...unitFiles, ...perfFiles].sort()).toEqual(allFiles);
    for (const required of [
      "electron/s3v3/perf.integration.test.ts",
      "electron/s3v3/perf.big.integration.test.ts",
      "electron/s3v3/perf.s3.integration.test.ts",
      "src/features/ink/inkPerf.test.ts",
      "electron/workspace.benchmark.test.ts",
      "electron/searchRepository.benchmark.test.ts",
      "src/mobile/data/readModelPerformance.benchmark.test.ts",
    ]) {
      expect(perfFiles, required + " 应在 perf 项目").toContain(required);
    }
    // 纯源码结构护栏不依赖墙钟，留在主单测，避免把「perf」字样一刀切。
    expect(perfFiles).not.toContain("src/features/usheet/usheetPerf.test.ts");
    expect(perfFiles).not.toContain("src/styles/primitives.test.ts");
    expect(perfFiles.length).toBeGreaterThanOrEqual(7);
  });

  it("配置与脚本单一来源：根配置=unit（排除 perf），性能配置=perf（单 worker/不重试）", () => {
    expect((unitConfig.test as { name?: string }).name).toBe("unit");
    expect((unitConfig.test as { include?: string[] }).include).toBe(UNIT_TEST_INCLUDES);
    expect((unitConfig.test as { exclude?: string[] }).exclude).toEqual(expect.arrayContaining(PERF_TEST_INCLUDES));
    expect(UNIT_TEST_EXCLUDES).toEqual(expect.arrayContaining(PERF_TEST_INCLUDES));
    expect((unitConfig.test as { testTimeout?: number }).testTimeout).toBe(15_000);
    expect((unitConfig.test as { retry?: number }).retry).toBeUndefined();
    const perf = perfConfig.test as { name?: string; include?: string[]; maxWorkers?: number; fileParallelism?: boolean; retry?: number };
    expect(perf.name).toBe("perf");
    expect(perf.include).toBe(PERF_TEST_INCLUDES);
    expect(perf.maxWorkers).toBe(1);
    expect(perf.fileParallelism).toBe(false);
    expect(perf.retry).toBe(0);

    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts.test).toBe("vitest run --project unit");
    expect(pkg.scripts["test:unit"]).toBe("vitest run --project unit");
    expect(pkg.scripts["test:perf"]).toBe("vitest run --config vitest.perf.config.ts");
    expect(pkg.scripts["test:all"]).toBe("npm run test:unit && npm run test:perf");
    expect(pkg.scripts["benchmark:workspace"]).toContain("--config vitest.perf.config.ts");
    expect(pkg.scripts["check:cssbaseline"]).toBe("node scripts/css-audit/layer-baseline.mjs --check");
    expect(pkg.scripts["check:themecontrast"]).toBe("node scripts/css-audit/theme-contrast.mjs --check");
    expect(pkg.scripts["preflight:mobilesnap"]).toBe("node scripts/mobile-audit/gate-preflight.mjs");
  });

  it("PR gate 跑明确的单元命令 + 两个轻量只读检查；不把性能项目塞进 PR 并行门禁", () => {
    const pr = read(".github/workflows/pr.yml");
    expect(pr).toContain("run: npm run test:unit");
    expect(pr).not.toMatch(/run:\s+npx vitest run\b/);
    expect(pr).toContain("run: npm run check:cssbaseline");
    expect(pr).toContain("run: npm run check:themecontrast");
    expect(pr).not.toContain("test:perf");
  });
});
