# 动效与交互评审（261224）

参考（均 MIT，只借方法、不引入依赖或组件）：
[animation-systems](https://github.com/MengTo/Skills/blob/main/agent-skills/web-design/animation-systems/SKILL.md) ·
[optimize-web-animations](https://github.com/MengTo/Skills/blob/main/agent-skills/codex/optimize-web-animations/SKILL.md) ·
[no-ai-design-slop](https://github.com/MengTo/Skills/blob/main/agent-skills/ui/no-ai-design-slop/SKILL.md) ·
[scroll-progress-timeline](https://github.com/MengTo/Skills/blob/main/agent-skills/web-design/scroll-progress-timeline/SKILL.md)。
不采纳 landing-page 的 300–700ms 入场 / GSAP / Three / 玻璃件 / 多层 backdrop-filter：与本仓现有令牌、依赖准入和性能边界冲突。

## 新交互动效的门槛（先写再做）

1. **它解释什么？** 状态变化、因果、层级、连续性，还是只有装饰。答不出用途 = 删掉。
2. **动什么？** 只允许 opacity / transform；clip-path 仅用于不触发布局的揭示，并在改动注释里写明（261224 对话列表）。禁止 transition width/height/top/left/margin/padding。
3. **多久？** 只能取 --lake-motion-*（80/90/150/250ms 已定），只能用既有 --lake-ease-*（ease-out）。不自造毫秒数/曲线。
4. **静态态成立吗？** 200% 字体、reduced-motion、键盘焦点、无 hover、隐藏窗口下都要完整可读/可用；**不要用 rAF 相位门控**（隐藏窗口 rAF 不触发，见 DESIGN Motion）。
5. **怎么验证？** 开始 / 关键瞬间 / 结果截图 + 正常态与 reduce 态；只在内存里读 document.getAnimations()，不要只凭源码猜。

## 测量方法（隔离 Electron + CDP）

- 用独立 LAKE_USER_DATA（本仓门禁口径）；不以正式数据验收。
- 逐个一级空间（知识库 / 小记 / 标签 / AI 写作 / 日记）切换，在 ~20ms、~220ms、~1120ms 采样
  document.getAnimations().map(a => ({name, playState, target, inView: rect ∩ viewport}))。
- 「离屏还在跑」= playState === 'running' && !inView，目标为 0。另外检查 requestAnimationFrame 空闲 2s 的回调计数（目标 0）。
- 额外覆盖（261224 第三轮已做）：滚动列表、同步/加载、输入法、移动端抽屉、隐藏标签页与长会话。

## 261224 基线（light 数据 + 6 条 AI 写作对话）

| 采样 | running | 离屏 running |
|---|---:|---:|
| 五个一级空间空态 / AI 写作对话载入后静置 | 0 | 0 |
| 切到「标签」后 20 / 220ms | 1（ln-indicator-in，可见） | 0 |
| 切到「标签」后 1120ms | 0 | 0 |
| 闲置 2s 的 rAF 回调（一次性插桩） | 0 | — |

源码库存（只作下一轮候选，**不是已证实问题**）：17 个生产 CSS 文件含 @keyframes、33 行 @keyframes、7 条 animation…infinite（sync/spinner/skeleton/AI 字段）；41 个生产文件用 rAF、26 个 ResizeObserver、8 个 IntersectionObserver、10 个 setInterval。

## 本轮从评审直接修的

- 上轮新增的 AI 写作对话列表 .aiw-nav__list 原用 transition: width —— 违反 DESIGN「不动布局属性」。改成固定 260px + clip-path: inset(0 0 0 calc(100% - 34px) round …) → 展开 inset(0 0 0 0 round …)，不再逐帧 reflow；文本 opacity 用同一 --lake-motion-fast。reduced-motion 的 a11y 层只保留 opacity，clip 立即完成。
- DESIGN Motion 第 1 条补：clip-path 揭示是这个对话列表的窄例外，不得推广成 transition width。

## 第二轮：交互态（261224）

- **工作区菜单**：开 → ln-surface-in 可见（rect≈[84,35]）；Esc → 修前 ln-surface-out 的 target 变成 [0,820]（视口外，离屏 running 1），150ms 的退场在看不见的地方播。根因：usePopoverPosition 在 open 落下时 setStyle(null)（useLayoutEffect），而 Overlay 还要保留 .is-leaving 表面 150ms。修：Overlay 抓 lastSurfaceStyleRef，leaving 时 style 缺失就续用最近一次定位。修后 Esc+30ms rect≈[82,38] 原点，150ms 兜底归零。护栏：OverlayExit.render.test.tsx 新用例「退场相位保留最近一次的定位 style」。
- **全局搜索**：开 30ms → 3 条可见 running（ln-dialog-in / ln-scrim-in / ln-indicator-in，离屏 0）；730ms → running 0；Esc 后也无 running 残留。
- 这轮除上述退场跳位外，没有发现“静止 still running”的泄漏；滚动/同步加载/输入法/抽屉/隐藏/长会话见第三轮。
- **移动端（emulator-5554, 412×842，收键盘后）**：打开「大纲」面板 → side-mask 的 opacity + side-panel--right 的 transform 两条过渡入场（panel x 412→58，起始在视口外是预期滑入，不是泄漏）；settle 后 running 0。

## 第三轮：剩余覆盖（261224）

- **滚动列表**：12 条基线会话 aiw-scroll sh1534/ch579：bottom956 → mid767 → top0 → bottom956 跳转，每次 150ms 与 final 500ms 采样 running 0/names 空，scrollTop 正常落位。132 条长会话（sh12016/ch579）到最底 11437.5 后同样 running 0。无滚动动画残留。
- **加载态（全局搜索）**：输入「欢迎」后 10–400ms 一直 running 1 = .search-panel-spinner 的 spin（spinner=true、aria-busy=true）；搜索最终完成（>0.8s，本轮走了 ~2s 才回）后 spinner 卸载，running 0。搜索期间只看到该 1 条 active spinner；结束即释放。
- **同步态（慢 mock S3）**：隔离数据里配 http://127.0.0.1:19999 的慢拒绝 S3（每次延迟 3s 返回 503）后点顶部同步按钮：30ms running 4（spin ×2 / sync-toast-in / sync-indeterminate）、200ms→3（两条 spin + sync-indeterminate）并一直持续到 12.8s 采样（服务全流程 ~18.3s 后失败）；失败后 running 0、toast 撤回。没有无限动画残留；重试期间状态从「待同步」→「同步中」→「同步失败」。
- **输入法弹收**：手机 412×842 → 点 dock「展开键盘」→800ms 内 innerHeight 842→530（「收起键盘」出现）；再点「收起键盘」→50ms 内回 842。全程 document.getAnimations() running=0；scrollTop 3 不变，无跳动/无动画残留。
- **移动端抽屉手势**：左缘右滑 → 拖动中 swiping=true 且 getAnimations running=0（跟手 transform）；松手后 50/200ms running 2＝opacity + transform，500ms 归零、side-panel--left.on。点 mask 关闭同样 50/200 两条→500ms 归零。反向（右缘左滑）→ side-panel--right.on 同型，settle 0。无泄漏。
- **隐藏标签页**：hidden workspace-view 6 个（8 次切换后不变）；8 次 AI 写作↔知识库切换后节点数仍 5354，.aiw-msg 132，hidden=6，running 0；Page.setWebLifecycleState frozen→active 后 document.hidden 仍 true、running 0、132 条仍在。（本轮测试实例页一直 hidden；全部 0 也是在 hidden visibility 下成立。）
- **长会话**：追加 60 对 QA 到 132 条；从会话列表点开后 183ms 出现首屏，加载完成 all=5354 节点、.aiw-msg=132、hiddenViews=6、scrollTop 11438、running 0；scroll bottom 后仍 0；8 次 route cycle 后 all/msgs 完全一致。

## 第四轮：按 Aexus 清单落地（261224）

- **统一帧调度** `src/lib/frameScheduler.ts`：同一帧只排一个 rAF，多次 schedule 只替换 work、不重置原截止时间；隐藏窗口 rAF 挂起时 64ms 定时器兜底执行；cancel 同时清 rAF/定时器/待做 work。已接入 `useStickToBottom`（贴底合帧）和 `AiWritingDialogueNav`（scroll/resize 量测）。测试 `frameScheduler.test.ts` 4 例（含同步 rAF 测试桩、cancel、timer 兜底）。
- **SplitPane 拖拽 preview→commit**：`onPreview` 不再 `setWidth`；改为直接 `ref.style.setProperty("--split-left", next + "px")`，`pointermove` 期间不触发 React commit，松手才更新 state + 写 localStorage。`splitPane.preview.render.test.tsx` 用 React Profiler 断言 pointermove 无 commit、松手才把 240→290 落盘。原 `splitPane.test.ts` 7 例仍过。
- **内容锚点** `src/lib/scrollAnchor.ts`：视口 40% 线上的块 id + 块内比例；`useSnapshotUndo` 的 restoreScroll = 原 scrollTop 立即写回 + 之后按锚点修正高度差（撤销/重排后回到原阅读行，不再只靠绝对像素）。测试 `scrollAnchor.test.ts` 2 例 + snapshot undo source guard 更新。
- 下一步（未做）：OutlineList 虚拟化、跨文档快照过渡、Source Pulse、Acceptance Ledger / ABBA 性能对比。

## 第五轮：大纲虚拟化 + Source Pulse（261224）

- **OutlineList 虚拟化**：新增 `outlineVirtualWindow.ts`（`OutlineHeightIndex`：Float64Array 行高 + 前缀和，二分找首尾可见行；上/下 overscan 6 行；实测行高只重算变化行之后的前缀和并返回首可见行前的 delta 用于 scrollTop 保锚）。`OutlineList` 用 useLayoutEffect 读实测高度、状态仅保存 viewport（scroll 事件经 `createFrameScheduler` + ResizeObserver 合帧），一个窗口只挂约 26 行（500 条 / 500px 高 + overscan 测试实测 <60 行）；上下 gap 元素直接设 `style.height`，不走 React inline style。选中窗口外条目走 Index 求偏移滚入并显示；选中自动居中 effect 依赖 `version` 不是每次 render 新建的 `items`，用户滚走不会拉回。测试 4 例（纯算术 2 + 500 条 render 2）。
- **跳转源头脉冲**：新增 `features/editor/outlineSourcePulse.ts`，从大纲点标题后对命中块做一次 2150ms 背景色淡出（WAAPI，无循环）；目标慢一帧进 DOM 时 16×50ms 重试；`prefers-reduced-motion` 直接跳过；在 EditorTab 通过 ref 取消离开/再次点选的旧脉冲。测试 3 例。
- 仍未做：跨文档快照过渡、Acceptance Ledger、ABBA 性能对比。

## 第六轮：跨文档快照过渡（261224）

- 新增 `features/editor/documentViewTransition.ts`：用 Chromium View Transitions（`document.startViewTransition`）把旧可见文档保留为浏览器快照，`flushSync` 切 active tab 后与新的活动文档做 opacity 交叉淡出；不 clone 复杂编辑器 DOM、不额外截屏。`transition.ready` 后从 `--lake-motion-fast`（250ms）与 `--lake-ease-standard` 读取时长/曲线改写 UA 动画 timing；无 API 或 `prefers-reduced-motion` 直接 update，不阻断切换。
- 接入 `MultiTabEditor`：TabStrip 的 `onTabChange` 与分屏 pane 焦点切换都走 `changeTabWithTransition`（同一 tab 不触发）。测试 `documentViewTransition.test.ts` 3 例（无 API fallback / 调用 startViewTransition 并 flush / reduced 跳过）。
- 仍未做：Acceptance Ledger、ABBA 性能对比。

## 第七轮：验收漏检台账 + ABBA 性能对比（261224）

- 新增 `docs/ACCEPTANCE-MISS-LEDGER.md`：吸收 Aexus 的「用户漏检必须变成强制验收步骤」规则，先记 3 条真实漏检：移动端撤销跳顶、长代码块/画板横滑误拉抽屉、浮层退场跳视口外（每条含当时为什么漏检 + 可执行验收步骤 + 护栏）。
- 新增 `scripts/perf-abba.mjs` + `docs/PERF-ABBA.md`：A-B-B-A 顺序、可设 blocks/warmup、比较前强制 digest 等价（不一致/缺失即拒绝）、中位数/MAD/原始样本/deltaPercent、可选 max-regression-percent 闸。测试 `scripts/perf-abba.test.ts` 4 例；合成 CLI smoke：等价运行通过、digest 不一致 exit 1。

## 第八轮：移动端对应排查（261224）

对桌面借鉴项逐项对照移动端，补了 3 处，其余确认已达标或场景不同：

- **OutlineSheet 虚拟窗口**（补）：移动端大纲原来 `entries.filter(...).map` 全量 500 个按钮。现在用同一 `OutlineHeightIndex`（估计 44px = `--mb-ctl-h`）+ `createFrameScheduler` 的 scroll / ResizeObserver 合帧，只挂可视窗口上下的行；`bodyRef`/`side-panel-body ref` 注入 `.mb-sheet__body`（底部）与 `.side-panel-body`（side/rail），顶部/底部 gap 直接设 style.height，实测行高 delta 补 scrollTop。新增 `outlineSheet.virtual.render.test.tsx` 2 例：500 条 <60 行、滚到末尾只渲染尾部窗口。
- **Source Pulse**（补）：`OutlineSheet.jump` 现在调用与桌面同一个 `pulseOutlineSource`，目标晚到重试、reduced-motion 跳过、卸载取消——移动端点大纲后也有一致的「就是这一段」确认。
- **路由转场第一帧**（补）：`useRouteTransition` 的 `requestAnimationFrame` 换 `createFrameScheduler`（隐藏窗口 64ms 兜底），避免 rAF 挂起时转场卡在未开始态；缩略图/return 生命周期逻辑不变。
- **已达标**：`usePanelDrag` 已是 direct style transform（跟手不动 React）、`useSnapshotUndo` 已走 261224 的新 scrollTop + 内容锚点、DocListVirtualList / QuickNotesVirtualList 已有 @tanstack virtual、useKeyboard 的 rAF 合帧已写明「只服务可见编辑面」且无隐藏门控；移动端无桌面 SplitPane 分栏/跨文档 tab 场景，路由转场是另一套已审的 250ms 状态机。
