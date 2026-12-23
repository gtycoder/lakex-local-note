# PANEL-CONTRACT.md — 桌面左右面板的几何 / 交互契约（单一来源，260923）

> **为什么有这份文件**：目录栏（`src/components/app/Sidebar.tsx`）与增强大纲（`src/features/outline/OutlineSidebar.tsx`）
> 在 260922 那一批里**各自把同一类坑修了一遍**（顶边取法 / 层序 / 悬停缝 / 宽度默认值）。文档化是防漂移最便宜的一招。
> **定位**：只写「跨侧不变量 + 取舍理由」，不复制实现。数值只认**令牌 / 常量**；代码里出现字面量时以本文件为准。
> 与 `AGENTS.md §3 #14`（UI 改动落点：找根位置、别套覆盖）配合使用。

## 1. 垂直几何栈（唯一来源 = `src/styles/app/base.css` 的令牌）

| 段 | 令牌 / 常量 | 当前值 | 谁在用 |
|---|---|---|---|
| 顶栏 = 标签条 `.tab-bar`（含同步 / 搜索；空间入口在左侧活动轨） | `--topbar-height` | **32px** | `.tab-bar` 高、`.workspace` 顶距、左轨 padding、toast 顶 |
| pane 拼接缝 | 字面 `4px`（`.workspace` margin-top，有意保留的固定缝） | 4px | 所有顶距 `calc()` |
| 面包屑 `.protyle-breadcrumb` | `--breadcrumb-height`（内距 12px） | **30px** | 面包屑自身、各派生顶边 |
| 内核工具条 `.ne-ui-toolbar` | `--editor-toolbar-height` | **34px**（内核按钮 32px，**这是下限**） | 工具条自身、浮层顶 |
| 标签胶囊 `.tab-item` | `--tab-item-height`（**与顶栏解耦**） | **28px** | `.tab-bar` 垂直内距 = (顶栏 − 标签)/2 |

**派生（全部由上面算出，禁止再写死数字）**
- 目录 peek 顶边 `--lake-dir-peek-top` = **topbar + 4px 拼接缝**（261013 用户定稿）——从可见顶栏下缘浮出，**不依赖面包屑 / 工具条 / 文档类型**；临时盖住面包屑与工具条，用完即收。底部仍距窗口 **12px**（高度 = `100vh - peek-top - 12px`），固定目录不受影响。
- 浮层顶 / 目录浮层顶 `--lake-floating-panel-top` = topbar + 4 + breadcrumb + toolbar（= **100**）——**不盖工具条**（261213 起触发区 = 活动轨，不再有左缘热区）。
- 阅读态大纲 `.ne-viewer-toc-sidebar` 的 `top` = topbar + 4 + breadcrumb（窗口坐标，= **66**）。
- 分屏**没有浮动控制条**（261014 用户点单**彻底删除** `.tab-split-controls`；分屏动作走合并标签的右键菜单，见
  `docs/HANDOFF.md` §3#21）。注意 `--lake-editor-top` 在分屏场景**不可用**：它按**焦点栏**量（`useEditorTopVar`），
  而分屏焦点栏是表格/多维表/画板时宿主内无面包屑、该变量实测为 **0**。
- 分屏两栏之间**常驻 1px 发丝线**（261022 用户点单：两篇文档背景相同会「融成一篇」）：由 `splitView.css` 画在
  **右栏** `[data-pane="right"]` 的 `border-left: 1px solid var(--lake-border-1)` 上 —— **不要画在分隔手柄上**：内核工具条
  `.ne-ui` 是 sticky + `z-index: var(--lake-z-editor-sticky)` + 白底，会在工具条那一行把手柄上的线整段盖掉（261022 实测缺口）。
  侧栏/大纲的把手共用 kit 原语但**不画线**；悬浮/拖拽时 kit 的 2px 主色药丸照旧叠在中间。
- 编辑区可视顶 `--lake-editor-top`（**相对 `.document-pane`**）= **运行时量测**（`src/hooks/useEditorTopVar.ts`），当前 **64** = 面包屑 + 工具条；工具条隐藏 / 换高 / 切主题自动跟随。**不要**改回写死（这是 260922 用户立规）。
- 标签胶囊高走**独立令牌** `--tab-item-height`（与顶栏解耦：顶栏收窄不牵动标签）；`.tab-bar` 垂直内距 = (顶栏 − 标签)/2 ⇒ 标签恒居中。`.tab-items` 有 `overflow-y:hidden`，**内距必须由这个差值派生**，写死会裁标签。
- **macOS 红绿灯**（native，不在 DOM）：位置由主进程从共享常量 `src/lib/layoutMetrics.ts` 的 `TOPBAR_HEIGHT` / `TRAFFIC_LIGHT_DIAMETER` 算出 —— `y = (顶栏 − 12)/2`，使红绿灯中心 = 顶栏中心。**禁止写死 y**（曾因顶栏 38→32 错位 3px）；`layoutMetrics.test.ts` 卡住它与 `base.css` 的 `--topbar-height` 一致。

**改高度只改这四个令牌 + 面包屑内距**；改完必跑 `vitest src/styles/cssLayers.test.ts` 与 `node scripts/ui-metrics.mjs`。

## 2. 层序（z-index，高→低）

顶栏/标签条 **400** · 活动轨 **270** · 大纲浮层 **260** · 目录浮层 **250** · 块手柄簇 **100**（vendor）· 编辑器内面板/触发条/桥 **5 / 3 / 4**。

硬规则：**面板必须盖住召唤它的触发条**。（261213 起左缘热区/跟手把手已删除，触发区 = 左侧活动轨；目录浮层从轨右缘浮出、二者不重叠，活动轨 z=270 > 目录 250 ⇒ 轨始终在浮层之上、始终可点。）

> **由测试强制**（260923 W3）：外壳层序已从散落字面量收进 `src/styles/themes/base.css` 的 `--lake-z-*` 令牌；顺序契约（手柄 < 热区 < 侧栏 < 大纲 < 顶栏，状态栏/编辑条在其下）加上"消费者引用令牌、不再写字面量"由 `src/styles/zOrder.test.ts` 断言 ⇒ 改大改小会被测试拦下。

## 3. 悬停 / 触发条

- **触发区 = 整条左侧活动轨（261213 用户定稿）**：删除旧的左缘 10px 隐形热区与跟手把手（`.edge-hotzone`）。
  - 生效范围：仅**文档空间（知识库）**且目录**非固定态**（collapsed/floating 渲染）；其它空间 / 固定态悬停轨只切空间，不弹目录。
  - **驻留 `RAIL_REVEAL_DWELL_MS` = 240ms** 才浮出面板预览（避免点图标时闪一下目录）；提前离开 / 窗口失焦 / 页面隐藏 ⇒ 取消计时。
  - 指针判定并集（走廊）= `.activity-rail` ∪ `.sidebar`：从面板移回轨上保持浮层；移到正文后经 `SIDEBAR_HOVER_HIDE_DELAY_MS` = 220ms 收起。
  - 面板 `left: var(--activity-rail-width)`（紧贴轨右缘，与活动轨同宽来源）；**不要**再写 0 或别的缝（旧版贴 0 是因为热区在窗口左缘，已随把手删除）。
  - 固定入口 = 面板头 📌 或 `⌘]`（不再有「点把手固定」手势）。
  - **画板文档例外**：board 文档的 drawnix 会插入全屏 `.laser-pointer`（`fixed/inset:0/z-index:2022/pointer-events:auto`）⇒ 指针被它命中时活动轨同样收不到 hover（既有行为，非本次引入；以设备 e2e 实测为准）。

## 4. 宽度持久化与默认值

- 键：宽度 `lakex-local-notes-v3.sidebar-width` / `lakex-local-notes-v3.outline-sidebar-width`；模式 `lakex-local-notes-v2.sidebar-mode` / `lakex-local-notes-v2.outline-sidebar-mode`。
- **必须区分「没存过」**：`Number(null) === 0` 会被钳到**最小值**（曾导致目录恒 160、大纲恒 200 而非默认）。**禁止** `Number(localStorage.getItem(x))` 直接当数值；unset → NaN → 走默认（目录 **252** / 大纲 **280**）。261221：目录默认从 224 恢复到收窄前（5c424e3b）的 252，旧版本落盘的精确 224 视同未设置。
- 拖拽 = 橡皮筋；键盘微调 ←/→ 8、Shift 24、Home/End 到极值；handle 带 `role="separator"` + aria 值。

## 5. 键盘可达性

- **`⌘]`** = 固定/收起目录栏（`toggleSidebarDock`：docked ↔ collapsed；对齐 Feishu 口径）。注册在 `useWindowShortcuts`（**capture 阶段**，焦点在编辑器也生效；260923 隔离实测内核未占用该组合键）。
- 左缘把手**不做**可聚焦元素（它是 hover affordance）——键盘入口用快捷键表达，不用 tabindex。

## 6. 已知取舍（别当 bug 反复提）

- **桌面目录阅读密度（261015 试调 → 复核定稿）**：标题 `--lake-font-size-body`（**14px**）、`.note-row` 内距 **2px 8px**；**实测普通行 27px / 笔记本行 29px**（笔记本行由 `min-height:29px` 兜底，所以字号改半档不会改行高）。图标约17.8px、层级缩进与字重不变，树行 `contain-intrinsic-size` 占位 32px。落点=`chrome.css` 目录行规则 + `app/shell.css` 占位；移动端不受影响。
  ⚠️ **两次被误记的地方**：① 本节曾写"标题 15px / 内距 4px / 行高约31.6px"——内距那半从未落地、31.6px 也只是按4px推算，实际是 27.57px；② 261015 现场试调过 15px 与 14.5px 两档，用户都判偏大，**最终回到 14px**；专用令牌已删除，别再新增目录专用字号令牌。

- 三态（固定 / 悬浮 / 收起）**必须都保留**；悬浮是**临时层**：固定高度、贴底浮卡、**不做高度适配**。
- 目录 peek 与大纲**刻意不同口径**：peek 从**顶栏下缘（含 4px 拼接缝）**起（盖面包屑与工具条），大纲仍从**工具条下缘**起。不要强行统一；左缘触发热区位置保持不变。
- 目录树的外部写入通过 `library-changed` 自动刷新；不得再退回只能手动刷新的语义。
- 全桌面 `!important` ≤ 10，新增必须写明理由（`ui-metrics` 会卡）。

---
**改这些之前**：先读本文件 → 找到单一来源规则 → **就地改**；不要新加一层覆盖去调观感（AGENTS §3 #14）。
