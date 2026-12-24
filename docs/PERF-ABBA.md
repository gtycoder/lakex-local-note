# ABBA 性能对比（261224）

从 Aexus Reader 的 `scripts/compare-reader-perf.mjs` 借的纪律：**先证明工作量等价，再谈更快**。
本仓的 `scripts/perf-abba.mjs` 是轻量通用器。

## 命令

两个候选命令各输出一行 JSON：

```json
{ "ms": 12.3, "digest": "同一查询结果的摘要" }
```

```bash
node scripts/perf-abba.mjs \
  --baseline "node /tmp/old-bench.mjs" \
  --candidate "node /tmp/new-bench.mjs" \
  --blocks 5 --warmup 1 --value ms --digest digest \
  --max-regression-percent 5
```

- 每个 block 顺序固定 **A-B-B-A**（`abbaPlan`），重复 `--blocks` 轮再汇总，抵消冷热/漂移；
- `--warmup` 每个候选先跑一次丢弃（默认 1）；
- 比较前，所有 run 的 `digest` 必须完全一致；缺失或不同会直接抛错，**不拿不同工作量比速度**；
- 输出中位数、MAD、min/max、全部原始样本 `baselineSamples/candidateSamples` 与 `deltaPercent`；
- 指定 `--max-regression-percent` 时，候选中位数退化超过阈值则 exit 1（默认只报告不设闸）。

## 规则

1. 测量前冻结源码和语料；两台/两版本要同机，不并行跑别的重负载；
2. 固定输入与结果 digest（等价性），不能只跟「感觉快了」；
3. 小样本 p95 不稳定，读中位数 + MAD + 全部原始样本，别把单个最小值当结论；
4. 此器只测 CLI/JS 可测的数字（渲染、序列化、纯逻辑等）；真实帧时间/输入延迟仍用设备/CDP 装置；
5. 新增性能改动需要一条可重复的 baseline/candidate 命令与本器报告；回归阈值可按需加。

测试：`scripts/perf-abba.test.ts` 4 例（ABBA 顺序、中位数/MAD、digest 拒绝、JSON 解析）。
