# 261227 轻量 profile 预试：减少重卡注册能不能真的减负？

> 分支 spike/lake-tabs-richtext（未推送）。**（261227 后记：liteCards 注册裁剪开关已删，改成按上下文的 forbiddenCardNames 动态「禁插」；见文末与 LAKEX-CONTRACT §5.100）**
> 原始数据：/tmp/lakex-litebench-results2.json（tiny 8 轮 + sample 前 6 轮）、/tmp/lakex-litebench-results3.json（sample 追加 10 轮）。

## 结论

**注册裁剪本身没有可测的减负收益。** 摘掉用户点名的 13 张重卡后：
createLakeDocument 仍约 8.4ms，setDocument 仍约 1.4ms/8.6ms，稳定后的堆增量 ~0.93MB/~1.36MB 两边相同，DOM 节点相同（120 / 349）。
**如果目的是性能，这个改造不值得做；如果目的是能力限制/菜单简化，那可以做，但不要叫它“轻量性能”。**

## 摘掉的是什么

临时文件 src/features/editor/liteCardProfile.ts 的 HEAVY_CARD_NAMES：
- 内置 6：mindmap-card、text-to-diagram、drawing-board、flowchart-board、uml-board、drawing-mindmap-board
- 应用 7：lake-locked-text、lake-note-ref、lake-ai-assistant、lake-data-table、lake-data-table-gallery、lake-data-table-kanban、lake-tabs

applyLiteCardProfile 对 mergedOptions 的 customCard.cards（两种形状：vendor 扁平 {name} + 应用包装 {config:{name}}）和 slash.cardSelect 所有面板/分组/childMenus 里的 custom-* 插入项做过滤。
**没有**改成“不注册也不显示”——未注册的卡会让已有正文被内核丢（LAKEX-CONTRACT §5.8），这只做「不注册新卡 + 不给入口」。

验证过滤真的生效（同一 doc，headless dev）：
| | full | lite |
|---|---:|---:|
| customCard 注册数 | 13 | 0 |
| slash._cardSelectDefinitions 条目 | 72 | 59 |
| slash._option JSON 长度 | 3,406 | 2,321 |
| custom-drawing-board / custom-lake-tabs / custom-lake-data-table 还在 slash 里 | 是 | 否 |

## 方法（稳定性的做法）

隔离 Electron（dev Vite http://127.0.0.1:1421，LAKE_USER_DATA=/tmp/lakex-richbench-data，CDP 9333，关掉 rAF/遮挡节流）。
页面内动态 import lakeRuntime，用同一个 createLakeDocument + setDocument（prefs: fontSize16, showToolbar true, floatingToolbar true, blockHandle true；toc false），然后：
- 等 2 个 rAF + 150ms 稳定；
- CDP HeapProfiler.collectGarbage ×2 → Runtime.getHeapUsage（前后各一次），heapDelta = 实例存在时的 used - 建之前 used；
- 交替顺序（里格式交替 full/lite，轮次奇偶互换）；
- 每种条件先 warm-up 一次；tiny 8 轮、sample 16 轮（6 + 追加 10）；一份 tiny（1 段）与一份 2955 字符 Lake 样例（标题/列表/引用/代码块/表格）。
- 单次 no-EC2 云等背景干扰。

## 结果（中位 / 去极值均值）

| 内容 | 指标 | full | lite |
|---|---:|---:|---:|
| tiny | createLakeDocument | 8.5ms | 8.4ms |
| tiny | setDocument | 1.40ms | 1.45ms |
| tiny | heapDelta | 939,544 B（trim 948,596） | 927,858 B（trim 953,507） |
| tiny | DOM 节点 | 120 | 120 |
| sample | createLakeDocument | 8.4ms | 8.4ms |
| sample | setDocument | 8.65ms | 8.6ms |
| sample | heapDelta | 1,353,822 B（trim 1,357,184） | 1,355,570 B（trim 1,367,156） |
| sample | DOM 节点 | 349 | 349 |

- 两边都有偶发离群值（lite 有一次 tiny 3.37MB、一次 sample 1.96MB；full 有一次 sample 1.83MB），不是单边趋势；用中位/去极值均值后一样。
- **bundle 体积也不会变**：这些注册模块仍被 lakeRuntime 静态 import；改开关只是运行期少注册几个数组条目。要做真正的模块/bundle 减负要改 import 图（未测）。

## 副作用 / 顺带修

vendor 的 customCard 默认配置是**模块级单例**，不显式 override 时 deepMerge 只浅拷贝：register/prepare 会原地改这个单例，导致同一会话内 customCard.cards 随 create 累积重复卡（实测曾到 137）；并且 lite 的过滤也会漏回后续 full。修：customOptions.customCard = {} 触发 deepMerge 的 cards 全新数组分支（每实例独立）。
修后实测 full=13 → lite=0 → 再 full=13，不互相污染。

## 建议

先不做「减少注册」的性能改造。理由：所有指纹都相同，只有配置变短。
如果以后要真正的轻量，应该另测：disabledPlugins（去掉不需要的插件初始化/事件）、把重卡 UI 改为更彻底 lazy chunk、减少静态 import / bundle，以及 React 挂载与每次实例化成本（本次 create 8.4ms 与本轮无关的 setDocument 才是大头）。
此时把「限制能插什么」与「减轻性能」分开：功能上想精简就做白名单（从配置统一），不要当成性能收益。


---

## 261227 后续：lite 动态禁插 + 多实例 / 长会话

### 动态禁插落地

- liteCards（摘注册）试验结束，删除；新接口 `LakeEditorPrefs.forbiddenCardNames`，只挡「插入」，**不摘 customCard 注册**（旧内容仍显示）。
- `applyForbiddenCardInserts` 清掉 `slash.cardSelect` 三个面板（general/table/collapse）及 childMenus 里的对应 custom-* 项；`installForbiddenCardInsertGuard` 在 execCommand 上拦 insertCard('customBlock', { $name }) → false。
- `TABS_INSERT_FORBIDDEN_CARD_NAMES` = lake-tabs + 画板分组的 4 项（drawing-board / flowchart-board / uml-board / drawing-mindmap-board）。
- `BITABLE_RICH_TEXT_FORBIDDEN_CARD_NAMES` = lake-data-table / lake-data-table-gallery / lake-data-table-kanban。
- 实测（在真 Lake 编辑器的 option 上）：baseline slash 3406 字符/customCard 13；页签上下文 2864/12（drawing/flow/tabs 已无，data/locked/noteRef 还在）；多维表富文本上下文 3052/12（data3 已无，drawing 还在）；给 bitable 实例 execCommand insertCard(lake-data-table) 返回 false 且 getDocument 前后相同。嵌入上下文 cards=12 是 embeddedEditor 本来就不注册 lake-tabs 的结果（不是本次过滤动的）。

### 多实例（accurate embedded prefs；fresh reload；N 个同时存在、GC 后 heap，3 轮中位）

| 内容 | N=1 | N=3 | N=5 | N=10 |
|---|---:|---:|---:|---:|
| tiny heap 增量 | 1.31MB | 3.62MB（1.21/个） | 4.89MB（0.98/个） | 9.02MB（0.90/个） |
| sample heap 增量 | 1.78MB | 4.35MB（1.45/个） | — | 11.65MB（1.17/个） |

- n=10 的 create 总耗时 ~55–57ms（sample 同时 setDoc 总 ~55–59ms）；单实例 ~8.6ms create。
- 大致随 N 线性，无超线性爆炸；per-instance 随 N 下降（共享底座）。样本有 GC 噪声离群，有 1 个 tiny n=10 13.7MB outlier（未进中位）。

### 长会话（重复 create→setDocument→destroy，GC 后 heap）

- dev（Vite）：从 117.18MB 开始，warm3 + tiny25 + sample10 → 127.96MB；sample 每轮 +0.21~0.41MB。DOM 节点不涨、host 已移除，但 WeakRef 在 destroy+GC 后仍 alive。
- heap snapshot 的 retainer：dev after-drain 路径明确经过 **react-refresh 的 helpersByRoot Map** → FiberRootNode → FiberNode updateQueue → widgets → descriptor → editor；这是 **Vite dev 的 React Refresh 记账**（只存在于开发），不能当生产泄漏。
- 生产（vite build + LAKE_RENDERER=scheme）：destroy 后立刻有内核的 200/300ms 等 pending timer 持有 editor（DOMTimer retainer）；**等 1.5s+GC 后 snapshot 里找不到 token，editor 可被回收**。
  - 生产 after-drain 循环：前 8 轮 28.999→32.346MB（含冷启动/JIT）；再 20 轮 34.814→35.048MB（+234KB，基本平台）；随后 20 轮 rapid 35.048→36.263MB（+1.2MB）但形态不持续（无 editor token 残留证据）。
  - 结论：没抓到生产会无限增长的 per-editor 保留；dev 长会话升高主因是 React Refresh 的 roots Map（dev-only）。未完全排除其他小 cache；不要把 dev 数据当生产结论。

### 相关测试

- `liteCardProfile.test.ts` 5 例：过滤（preserve customCard、childMenus、空组）、空集合、execCommand guard、重复 install 并集合。
- `embeddedLakeEditor.wiring.test.ts` 3 例：forbiddenCardNames prop 透传、provider 上下文传常量。
- 全量测试：1,268 files / 8,350 passed / 35 skipped；tsc 0。
