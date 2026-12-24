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
- 额外覆盖（尚未做）：浮层开合、滚动列表、同步/加载、输入法、移动端抽屉、隐藏标签页与长会话。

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
