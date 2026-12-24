import { describe, expect, it } from "vitest";
import { abbaPlan, compareSamples, parseArgs, parseMetric, summarize } from "./perf-abba.mjs";

describe("ABBA 性能对比器", () => {
  it("按 A-B-B-A 重复，块数对两 variant 均等", () => {
    expect(abbaPlan(2)).toEqual(["baseline", "candidate", "candidate", "baseline", "baseline", "candidate", "candidate", "baseline"]);
    expect(abbaPlan(1).filter((v) => v === "baseline").length).toBe(2);
    expect(() => abbaPlan(0)).toThrow();
  });

  it("中位数/MAD 汇总与 delta 计算", () => {
    expect(summarize([1, 2, 3, 4])).toEqual({ n: 4, median: 2.5, min: 1, max: 4, mad: 1 });
    const report = compareSamples(
      [{ ms: 100, digest: "x" }, { ms: 110, digest: "x" }],
      [{ ms: 90, digest: "x" }, { ms: 95, digest: "x" }],
    );
    expect(report.baseline.median).toBe(105);
    expect(report.candidate.median).toBe(92.5);
    expect(report.deltaPercent).toBeCloseTo(-11.904, 1);
    expect(report.digest).toBe("x");
  });

  it("digest 不一致或缺失直接拒绝，不比较性能", () => {
    expect(() => compareSamples([{ ms: 1, digest: "a" }], [{ ms: 1, digest: "b" }])).toThrow(/digest/);
    expect(() => compareSamples([{ ms: 1, digest: "a" }], [{ ms: 1 }])).toThrow(/digest/);
  });

  it("parseMetric 接受纯 JSON 或最后一行 JSON", () => {
    expect(parseMetric('{"ms":1,"digest":"a"}')).toEqual({ ms: 1, digest: "a" });
    expect(parseMetric('log line\n{"ms":2,"digest":"b"}\n')).toEqual({ ms: 2, digest: "b" });
    expect(() => parseMetric("no json")).toThrow();
  });

  it("非法 --max-regression-percent 直接报错，不静默关闭门禁", () => {
    expect(() => parseArgs(["--baseline", "a", "--candidate", "b", "--max-regression-percent", "5%"])).toThrow(/max-regression-percent/);
    expect(() => parseArgs(["--baseline", "a", "--candidate", "b", "--max-regression-percent", "-1"])).toThrow(/max-regression-percent/);
    expect(parseArgs(["--baseline", "a", "--candidate", "b", "--max-regression-percent", "5"]).maxRegressionPercent).toBe(5);
  });
});
