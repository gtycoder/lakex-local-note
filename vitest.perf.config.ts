import { realpathSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";
import { PERF_TEST_INCLUDES } from "./vitest.suites.ts";

/**
 * 性能 / 基准测试专用配置（261227 分层）。
 *  · 与主单测分开：不与其争 worker/CPU，墙钟断言按单 worker 低负载口径运行；
 *  · 单 worker + 关闭文件并行，不重试（拒绝用 retry 掩盖失败）；
 *  · 使用：npm run test:perf（全量）或 npx vitest run --config vitest.perf.config.ts <file>。
 */
export default defineConfig({
  server: {
    fs: {
      allow: [process.cwd(), realpathSync(path.join(process.cwd(), "node_modules"))],
    },
  },
  test: {
    name: "perf",
    include: PERF_TEST_INCLUDES,
    environment: "node",
    setupFiles: ["src/mobile/testSetup.ts"],
    maxWorkers: 1,
    fileParallelism: false,
    retry: 0,
    testTimeout: 600_000,
    hookTimeout: 60_000,
  },
});
