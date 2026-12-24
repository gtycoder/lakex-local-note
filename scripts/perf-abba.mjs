#!/usr/bin/env node
/**
 * 261224 · ABBA 性能对比器（借鉴 Aexus compare-reader-perf.mjs 的固定顺序 + 等价性校验）。
 *
 * 两个命令各输出一行 JSON：{ "ms": 12.3, "digest": "同等工作量结果的摘要" }。
 * 按 A/B/B/A 重复 blocks 轮：两个候选交替占先后位，抵消机器冷热/漂移；首轮 warmup 丢弃。
 * 比较前强制所有 run 的 digest 一致（不同工作量直接报错，绝不比较）。
 * 输出中位数差 & MAD；--max-regression-percent 可卡阈值（超了 exit 1）。
 *
 * 用法：
 *   node scripts/perf-abba.mjs --baseline "node old.mjs" --candidate "node new.mjs" \
 *     --blocks 5 --value ms --digest digest
 *
 * 约束：测量期间冻结源码、固定语料、不要并行开别的重负载；n 小只凭中位数+原始样本判断。
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ABBA_ORDER = Object.freeze(["baseline", "candidate", "candidate", "baseline"]);

export function abbaPlan(blocks) {
  if (!Number.isInteger(blocks) || blocks < 1) throw new Error("blocks 必须是正整数");
  return Array.from({ length: blocks }, () => ABBA_ORDER).flat();
}

export function summarize(values) {
  if (!values.length) throw new Error("没有样本");
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const mad = medianOf(sorted.map((v) => Math.abs(v - median)));
  return { n: values.length, median, min: sorted[0], max: sorted[sorted.length - 1], mad };
}

function medianOf(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function compareSamples(baseline, candidate, valueKey = "ms", digestKey = "digest") {
  const base = baseline.map((r) => r[valueKey]);
  const cand = candidate.map((r) => r[valueKey]);
  if (base.some((v) => typeof v !== "number" || !Number.isFinite(v)) || cand.some((v) => typeof v !== "number" || !Number.isFinite(v))) {
    throw new Error("样本缺少有限数值的 " + valueKey);
  }
  const digests = new Set([...baseline, ...candidate].map((r) => r[digestKey]));
  if (digests.size !== 1 || !digests.has(digests.values().next().value) || digests.values().next().value == null) {
    throw new Error("digest 不一致或缺失：工作量不等价，不能比较性能");
  }
  const b = summarize(base), c = summarize(cand);
  const delta = c.median - b.median;
  return {
    ok: true, valueKey, digest: [...digests][0], samplesPerVariant: baseline.length,
    baseline: b, candidate: c,
    deltaMedian: delta, deltaPercent: b.median === 0 ? null : (delta / b.median) * 100,
    baselineSamples: base, candidateSamples: cand,
  };
}

export function parseMetric(stdout) {
  const text = String(stdout).trim();
  try { return JSON.parse(text); } catch { /* try the last JSON line below */ }
  for (const line of text.split(/\r?\n/).reverse()) {
    if (!line.trim().startsWith("{")) continue;
    try { return JSON.parse(line); } catch { /* not this line */ }
  }
  throw new Error("benchmark 输出不是 JSON：" + text.slice(0, 200));
}

export function runOnce(command, timeoutMs = 120000) {
  const r = spawnSync(command, { shell: true, encoding: "utf8", timeout: timeoutMs, maxBuffer: 10 << 20 });
  if (r.error) throw new Error("benchmark 执行失败：" + r.error.message);
  if (r.status !== 0) throw new Error("benchmark exit " + r.status + "：" + String(r.stderr).slice(0, 300));
  return parseMetric(r.stdout);
}

export function runABBA({ baseline, candidate, blocks = 5, warmup = 1, valueKey = "ms", digestKey = "digest" }) {
  for (let i = 0; i < warmup; i++) { runOnce(baseline); runOnce(candidate); }
  const samples = { baseline: [], candidate: [] };
  for (const variant of abbaPlan(blocks)) samples[variant].push(runOnce(variant === "baseline" ? baseline : candidate));
  return { ...compareSamples(samples.baseline, samples.candidate, valueKey, digestKey), blocks };
}

export function parseArgs(argv) {
  const out = { blocks: 5, warmup: 1, valueKey: "ms", digestKey: "digest", maxRegressionPercent: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) throw new Error("未知参数 " + arg);
    const key = arg.slice(2);
    if (key === "help") { out.help = true; continue; }
    const val = argv[++i];
    if (val === undefined) throw new Error("缺少参数值：" + arg);
    if (key === "baseline") out.baseline = val;
    else if (key === "candidate") out.candidate = val;
    else if (key === "blocks") out.blocks = Number(val);
    else if (key === "warmup") out.warmup = Number(val);
    else if (key === "value") out.valueKey = val;
    else if (key === "digest") out.digestKey = val;
    else if (key === "max-regression-percent") out.maxRegressionPercent = Number(val);
    else throw new Error("未知参数 " + arg);
  }
  if (out.maxRegressionPercent !== null && (!Number.isFinite(out.maxRegressionPercent) || out.maxRegressionPercent < 0)) {
    throw new Error("--max-regression-percent 必须是 >=0 的数字");
  }
  return out;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log("用法: node scripts/perf-abba.mjs --baseline <cmd> --candidate <cmd> [--blocks 5] [--warmup 1] [--value ms] [--digest digest] [--max-regression-percent 5]");
    return;
  }
  if (!args.baseline || !args.candidate) throw new Error("必须给 --baseline 和 --candidate");
  if (!Number.isInteger(args.blocks) || args.blocks < 1) throw new Error("--blocks 必须是正整数");
  if (!Number.isInteger(args.warmup) || args.warmup < 0) throw new Error("--warmup 必须是 >=0 的整数");
  const report = runABBA(args);
  const over = args.maxRegressionPercent != null && report.deltaPercent != null && report.deltaPercent > args.maxRegressionPercent;
  const output = { ...report, maxRegressionPercent: args.maxRegressionPercent, regression: over };
  console.log(JSON.stringify(output, null, 2));
  if (over) process.exitCode = 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) })); process.exitCode = 1; }
}
