import { configDefaults } from "vitest/config";

/** 主单测收集面（与原 vitest.config.ts 保持一致）。 */
export const UNIT_TEST_INCLUDES = [
  "electron/**/*.test.ts",
  "src/**/*.test.ts",
  "src/**/*.render.test.tsx",
  "scripts/**/*.test.ts",
];

/**
 * 性能 / 基准测试：与主单测分层，独立项目单 worker 运行。
 *  · electron/s3v3/perf.*.integration.test.ts 有墙钟阶段门禁，满载并行会假红（HANDOFF 多次记录）；
 *  · src/features/ink/inkPerf.test.ts 35ms 整篇序列化预算满载 flaky；
 *  · *.benchmark.test.ts 是 opt-in 基准（默认 skip，环境变量显式放开）；
 *  · src/features/usheet/usheetPerf.test.ts 只读源码结构断言，不依赖墙钟，仍留主单测。
 */
export const PERF_TEST_INCLUDES = [
  "electron/s3v3/perf.*.test.ts",
  "src/features/ink/inkPerf.test.ts",
  "**/*.benchmark.test.ts",
];

/** 主单测排除性能/基准文件；默认排除项沿用 vitest 默认。 */
export const UNIT_TEST_EXCLUDES = [...configDefaults.exclude, ...PERF_TEST_INCLUDES];
