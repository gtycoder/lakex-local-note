---
name: LakexLocalNote
description: 本地优先的 Lake 编辑器笔记应用（桌面端）——克制的品类标准
colors:
  accent: "#3f5fa0"
  accent-ink: "#33497f"
  accent-tint: "#e1eafa"
  surface-window: "#e9edf3"
  surface-panel: "#ffffff"
  surface-block: "#f0f3f7"
  surface-sunken: "#eceef1"
  ink-1: "#1f2329"
  ink-2: "#455166"
  ink-3: "#566273"
  ink-4: "#8b93a1"
  hairline: "#d6dde7"
  control-border: "#bcc7d6"
  status-sync: "#2a6b80"
  status-pending: "#8f5f0e"
  status-ok: "#2b7350"
  status-error: "#b3382f"
  kernel-green: "#00b96b"
typography:
  body:
    fontFamily: "MiSans, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
  body-lg:
    fontFamily: "MiSans, -apple-system, 'PingFang SC', sans-serif"
    fontSize: "15.5px"
    fontWeight: 400
    lineHeight: 1.6
  body-md:
    fontFamily: "MiSans, -apple-system, 'PingFang SC', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  title:
    fontFamily: "MiSans, -apple-system, 'PingFang SC', sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.35
  display:
    fontFamily: "MiSans, -apple-system, 'PingFang SC', sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.35
  h1:
    fontFamily: "MiSans, -apple-system, 'PingFang SC', sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.35
  label:
    fontFamily: "MiSans, -apple-system, 'PingFang SC', sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1
  tiny:
    fontFamily: "MiSans, -apple-system, 'PingFang SC', sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
  micro:
    fontFamily: "MiSans, -apple-system, 'PingFang SC', sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.5
  nano:
    fontFamily: "MiSans, -apple-system, 'PingFang SC', sans-serif"
    fontSize: "10px"
    fontWeight: 500
    lineHeight: 1.5
  mono:
    fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  hairline: "2px"
  "2xs": "4px"
  xs: "6px"
  sm: "8px"
  md: "10px"
  card: "12px"
  lg: "14px"
  xl: "20px"
  pill: "999px"
spacing:
  xxs: "2px"
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  xxl: "20px"
  xxxl: "24px"
  huge: "32px"
  giant: "40px"
components:
  control-height:
    height: "27px"
    rounded: "{rounded.sm}"
  button-primary:
    backgroundColor: "{colors.accent-ink}"
    textColor: "#ffffff"
    rounded: "{rounded.sm}"
    padding: "0 11px"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink-1}"
    rounded: "{rounded.sm}"
    padding: "0 11px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.ink-3}"
    rounded: "{rounded.sm}"
    size: "27px"
  input:
    backgroundColor: "{colors.surface-panel}"
    textColor: "{colors.ink-1}"
    rounded: "{rounded.sm}"
    height: "27px"
  menu-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink-1}"
    rounded: "{rounded.2xs}"
    height: "27px"
  row:
    backgroundColor: "transparent"
    textColor: "{colors.ink-1}"
    rounded: "{rounded.sm}"
    height: "27px"
  menu-surface:
    backgroundColor: "{colors.surface-panel}"
    rounded: "{rounded.md}"
  dialog-surface:
    backgroundColor: "{colors.surface-panel}"
    rounded: "{rounded.lg}"
---

# Design System: LakexLocalNote

## Overview

**Creative North Star: "The Quiet Workbench"（安静的工作台）**

这是一个**效率工具**，不是作品展示：用户的成功是"把笔记写完、把数据找出来"，不是"被界面打动"。
所以这套系统的第一原则是**先成为这一类产品里最好的那一个**——对齐、间距、字阶、状态都做到位，
然后才谈性格。性格体现在**精确的细节**里：一条看得见的输入框边、一个不多不少的主色、
一套只说一次的状态语言。

界面不属于任何"世界"。它不借用档案柜、印刷品、仪表盘或任何器物的外形；它借的只是
**排版、调色板、密度与一个签名动作**。背景是表面，不是画布；装饰只有一条纪律：**能删就删**。

**Key Characteristics:**

- **中性为主，主色是锚点不是装饰**——主色只出现在焦点 / 选中 / 主操作 / 链接上。
- **三级表面**（窗底 < 面板 < 抬升），用表面价值与一条细线表达层级，不堆阴影。
- **一套状态**：同一交互语义全仓只有一个外观；禁用只有一种口径，焦点只有一种环。
- **等宽只用于数字与代码**，中文正文用 MiSans；数字用 `tabular-nums` 避免跳动。
- **布局冻结**：区域与构图不随"设计"变化；这套系统只改主题类的观感。**唯一登记例外 = 261213 用户裁决的一级空间活动轨**（见下「固定外壳」与 Navigation）。

## Colors

**表面与选中态（261213 清透材质）**：桌面窗底 = `--lake-bg-window-1/-2` 极浅纸面渐变 +
双向主色光晕；顶栏与活动轨透明，常驻目录 = `--lake-bg-canvas`（与正文同一块纸面，**不染目录底色**）；
选中底仍为 `--lake-accent-tint`。正文/表格/编辑画布保持实色，只有固定功能层（悬浮目录、菜单、
对话框、状态栏）允许 `--lake-material-*` 半透明 + 轻 blur；系统「降低透明度」时回退实色。
手机/Pad 同口径：外壳渐变透出，页头透明 + blur，内容卡/纸面实色；悬停提示统一走 `.ln-tip`。

调色板的性格是**印刷式的克制**：近白纸面、近黑墨、一枚墨蓝主色，颜色承担语义而不是气氛。

### Primary
- **Ink Blue**（`#3f5fa0`，实心钮/链接用更深的 `#33497f`）：焦点环、选中态、主操作、链接。它在屏幕上**很少**出现——这是它有效的原因。
- **Ink Blue Tint**（`#e1eafa`）：选中行/选中项的底衬；与 `Ink Blue` 成对使用，永远不单独出现。

### Neutral
- **Paper**（`#ffffff`）：面板与文档画布，正文所在的最亮面。
- **Window**（`#e9edf3`）：窗底，面板与面板之间的通道。
- **Block**（`#f0f3f7`）：块面（代码块、表格斑马、内嵌卡片的底）。
- **Sunken**（`#eceef1`）：下沉面（禁用字段、内嵌槽）。
- **Ink 1–4**（浅色 `#1f2329` / `#455166` / `#566273` / `#8b93a1`）：正文、次级、辅助、元信息；每一级都按「实际铺到的最差表面」取档，正文/次级/辅助 ≥4.5:1。
  - **文字档位按「最差表面也达标」取档**：`ink-3` 色板 canonical `#6f7784` 按白底标定（4.52:1），
    但 `--lake-text-3` 会铺到 `--lake-bg-hover / -block / -window` ⇒ 掉到 AA 4.5 以下，故实际令牌改用更深档：
    浅色 **`#566273`**（导航/选中/按压面仍达 AA 4.5）、暖色 **`#5f6874`**、深色 **`#aab4c4`**。
    色板 canonical 与 `tonalRamp` 见 `../.impeccable/design.json`（令牌值以 `src/styles/themes/*.css` 为准）。
  - `--lake-text-4`（`#8b93a1`，深色 `#6f7278`）是**有意的 3:1 档**（元信息/占位）—— 不追 AA 4.5；要提升就得整档提亮并与 text-3 合并成一层。
- **Hairline**（浅色 `#d6dde7`）与 **Control Border**（浅色 `#bcc7d6`）：前者分隔区域，后者是**控件静息边**。两者不能互换。

### Named Rules

**The One Anchor Rule.** 一屏之内，主色只标记"当前在哪 / 能点什么"。它不铺底、不做装饰、不用来表达"重要"。

**The Printed Ink Rule.** 颜色字面量只允许出现在 `src/styles/themes/*` 与按需皮肤 `public/skins/**`（261228 用户确认保留皮肤系统）。其他任何 CSS 里出现 hex/rgb 都算缺陷。

### 皮肤（261228 用户确认保留）

- **七套内置皮肤共用一个入口**：经典四套（`light` / `dark` / `warm` / `chat`）继续使用原有 CSS 与 `data-theme`；新增 `paper`（纸白）/ `night`（墨夜）/ `proof`（校样）作为按需皮肤，登记在 `src/lib/themes.ts` 的同一注册表，桌面/移动「外观 → 皮肤」选择器共用。
- **不改版式**：新增皮肤的样式只覆盖颜色、表面、边线、圆角、阴影、焦点与控件状态，不写布局几何属性；静态护栏见 `src/lib/skinAssets.test.ts`。
- **按需加载、不进首屏**：新皮肤 CSS 位于 `public/skins/{desktop,mobile}/<id>.css`，由 [skinStyles.ts](../src/lib/skinStyles.ts) 在选中时挂载 `<link>`；首帧由 index/mobile.html 中的轻量预挂载脚本处理。经典四套继续随入口加载。
- **属性契约**：新皮肤以基础色阶 `data-theme`（`light` 或 `dark`；`night` 用 `dark` 兼容既有内核/画板暗色判据）叠加 `data-skin="<id>"`。所有选择器必须限定在 `html[data-skin="<id>"][data-theme]` 下；桌面样式放 `@layer skins`，移动沿用现有未分层主题加载方式。
- **后续皮肤包**：自定义皮肤包必须遵循同一属性契约（仅声明式视觉令牌/受限 CSS、不执行 JS、不允许改动几何）；内置七套保留为不可卸载的 `classic` / `modern` 组。

#### 自定义皮肤包（v1，261227）

- **入口**：桌面「偏好设置 → 通用 → 外观」里，皮肤下拉框同时列出 7 套内置与已安装自定义包；下一行「皮肤管理」打开懒加载弹窗（`SkinPackDialog`，皮肤 / 导入 / 设计三个页签）。内置皮肤逐项标注「内置」且没有卸载按钮；自定义皮肤可「使用 / 复制 JSON / 卸载」，卸载需二次确认。已安装列表底部提供「导出全部」（复制全部包的合集 JSON）；导入页可选择 `.lakex-skin.json` / `.lakex-skin-bundle.json`、粘贴 JSON（含「粘贴」按钮）或点「批量导入」，单包与合集均不用额外原生依赖。
- **格式**：纯声明式 JSON（建议扩展名 `.lakex-skin.json`），示例见 [docs/skins/amber-dusk.lakex-skin.json](./skins/amber-dusk.lakex-skin.json)。v1 字段：
  - `format: "lakex-skin"`、`version: 1`（只接受 v1；未来版本另立规范，不改变 v1 语义）；
  - `id`：3–32 位小写 slug（`[a-z][a-z0-9]*(?:-[a-z0-9]+)*`），不得与 7 套内置 id 冲突；也是写入 `settings.theme` 的值；
  - `name`：1–40 字符纯文本（不含控制字符）；
  - `base`：7 套内置皮肤 id 之一（`light/dark/warm/chat/paper/night/proof`）；自定义外观始终叠加在 base 之上；
  - `preview`：`{ bg, panel, accent, text }` 四个不透明颜色（hex / rgb() / rgba() / hsl() / hsla()）；
  - `tokens`：允许的 CSS 自定义属性 → 值。当前白名单只含三类：颜色令牌（表面/文字/边线/主色/焦点/状态，如 `--lake-bg-canvas`、`--lake-bg-panel`、`--lake-text-1`、`--lake-accent`、`--lake-accent-text`、`--lake-border-1`、`--lake-focus-halo`）、圆角令牌（`--lake-radius-*`、`--lake-ctl-rad*`、移动端 `--mb-radius*`）、阴影令牌（`--lake-shadow-*`）；值按类型严格校验；
  - `css`（可选）：最多 12 KB 的受限 CSS。选择器只写页面局部选择器（如 `.ln-btn` / `.mb-btn` / `.ln-text-field` / `.mb-input` / `.ln-menu__item` / `.ln-chip` / `.config-section` / `.ln-empty` / `.mb-empty`），安装编译时统一加上 `html[data-custom-skin="<id>"][data-theme]` 作用域；
  - 至少要有 1 条 `tokens` 或有效 `css` 规则；单文件 UTF-8 字节上限 24 KiB。未列出的顶层/preview 字段直接报错。
- **批量备份/迁移（皮肤包合集 v1）**：`{ format: "lakex-skin-bundle", version: 1, packs: SkinPackV1[] }`，其中每个 `packs[i]` 仍是上面的单包 v1 格式；单包导入/导出格式保持不变。合集最多 24 套、UTF-8 字节上限 640 KiB（`SKIN_PACK_BUNDLE_MAX_*`）；至少 1 套、未知字段/非法单包直接拒绝。校验全部通过后才一次性写入，任意一包或总数量（含已安装包，最多 24 套）越界都不落盘、不覆盖已有包。同 id 语义与单包安装一致：合集内重复 id 以后者覆盖前者，与已安装包同 id 视为覆盖更新。批量导入不主动切换当前皮肤（若覆盖了正在使用的包则重挂新 CSS）；导出全部/批量导入经剪贴板或现有文件选择完成。
- **对比度提示（不阻断）**：`src/lib/skinPackContrast.ts` 用 `preview` 的 `bg / panel / accent / text` 计算 WCAG AA 对比度（文字/画布、文字/面板、主按钮文字/主色；阈值 4.5:1，半透明色按目标表面合成，非法未完成输入返回待校验）。低于阈值只在设计器与导入预览里显示同一条警告文案，不进入 schema 错误、不阻止保存或安装；accent 上的文字按设计器写入的 `--lake-text-on-accent`（导入包优先用其显式令牌）评估。
- **安全边界**：不执行 JS、不联网，没有脚本字段。校验器（`src/lib/skinPackSchema.ts`）拒绝所有 `@` 规则（`@import/@media/…`）、`url()` / `image-set()` / `expression()` / `javascript:` / 反斜杠转义 / `behavior` / `-moz-binding` / 引号与标签注入 / `!important` / 自定义属性声明，以及任何会改版式的属性（`display/position/inset/width/height/margin/padding/gap/font-size/font-family/line-height/letter-spacing/z-index/transform/transition/animation/overflow/pointer-events/content/cursor` 等）。CSS 属性白名单 = 颜色、`background*`（仅颜色或安全 gradient）、`box-shadow/text-shadow`、`border-*-radius`、`outline*`（0–8px + 颜色）、`color-scheme`、`scrollbar-color`、`fill/stroke` 等视觉属性；token 与 CSS 值都禁止 `url()`、函数回退、转义与超长值。
- **应用契约**：选择自定义包时，`applyTheme` 先按 `base` 走内置皮肤契约——经典 base：`data-theme=<base>`；按需 base：`data-theme=light|dark`（night = dark）且 `data-skin=<base>`，并挂载 `/skins/{desktop,mobile}/<base>.css`；随后设置 `data-custom-skin=<id>` 并挂载 `<style id="lakex-skin-custom">`（桌面包在 `@layer skins` 内，移动端未分层；始终排在 base `<link>` 之后）。夜间/暗色判据仍读 `data-theme` 与 `data-skin`，不需要为自定义包改写。移动端没有 warm 按需表，base=warm 的自定义包在移动端按 light 色阶呈现，管理端设计器也不提供 warm base。
- **首帧**：`index.html` / `mobile.html` 的内联脚本读取 `settings.theme`；若它不是内置 id，则从皮肤包存储里找到**安装期已编译**的记录，提前写入 `data-theme/data-skin/data-custom-skin`、挂 base `<link>` 与自定义 `<style>`（桌面包 `@layer skins`），避免冷启动先以 light 绘制丢样式。内联脚本变更必须同步 `vite.config.ts`（PROD_CSP）与 `vite.mobile.config.ts`（MOBILE_CSP）的 sha256 hash；`src/lib/skinPackFirstFrame.test.ts` 与 `src/mobile/mobileCspSingleSource.test.ts` 卡住漂移。
- **存储**：自定义包只存本机 `localStorage` 键 `lakex-local-notes-v1.skin-packs`（`{ version: 1, packs: { [id]: { pack, css, base, name, installedAt } } }`；`css` 为安装期编译结果，`base/name` 为运行时冗余），不参与同步、不进正文/附件/便携包。选中状态仍写 `settings.theme`（`ThemeMode = 内置 id | SkinPackId`）。最多同时安装 24 套；同 id 重新导入视为覆盖更新，若正在使用会立即重挂新编译 CSS。
- **回退**：包记录缺失/损坏/未知 id 时 `applyTheme` 回退 `light`（首帧脚本不设置自定义属性，随后由 `main.tsx` 修正）；卸载当前激活包时写回它的 `base` 内置皮肤（无法取得 base 时为 `light`），并移除 `data-custom-skin` 与自定义 `<style>`。已安装包列表与选中状态都用形状合法且已存储的记录双保险。
- **懒加载与可测性**：schema 校验/编译（`skinPackSchema.ts`）与存储写操作（`skinPackStore.ts`）只在导入/设计保存时按需加载；运行时（`skinPackRuntime.ts`）只读已编译记录。测试见 `src/lib/skinPackSchema.test.ts`、`skinPackStore.test.ts`、`skinPackTheme.test.ts`、`skinPackFirstFrame.test.ts`。

## Typography

**Display Font:** 与正文同族（MiSans 人文黑体，系统栈回退）
**Body Font:** MiSans（中文正文与界面）；数字/代码用 **JetBrains Mono**
**Character:** 界面字与正文同族、只差字号与字重——安静、少噪音；等宽只服务数字对齐与代码。

### Hierarchy
- **Title**（600，18px / 1.35）：面板标题、设置分组标题。
- **Body Large**（400，15.5px / 1.6）：对话框标题以下的正文。
- **Body**（400，14px / 1.6）：界面正文与编辑器正文（编辑器行高可到 1.85 的阅读档）。
- **Label**（500，13px）：控件标签、菜单项、列表行。
- **Micro**（500，11px）：徽标、计数、元信息。

### 多维表内容字号（261120 用户点单）

- **内容 = 15px（`--lake-font-size-bodyMd`），UI = 14px（`--lake-font-size-body`）**：表头、行号、单元格输入、选项 chip、附件名、关联/未知单元格、三种视图（表格/卡片/日历）的记录标题都走 15px；工具栏、按钮、字段面板/表单控件仍 14px（层级照旧 = 内容比 UI 大半档）。
- 行高 `--bt-row-h` 36px **不动**（15px 字在 36px 行内居中，密度与虚拟窗口估算都不变）。
- 展开面板正文同为 15px（261008 起就是 bodyMd，本批与表内容对齐，不再有「表里 14 / 展开 15」的跳变）。
- 落点：`src/features/bitable/*.css`（护栏 `bitableEditorMount.test`）；移动端共用同一份 CSS，基线见 `scripts/mobile-audit/baseline/bitable-snap.json`。


### 表格（sheet）内容默认（261121 用户点单）

- **单元格默认 = 水平居中 + 自动换行 + 自动行高**：`ht = 2`（CENTER）、`tb = 3`（WRAP）、`rowData[*].ia = 1`，全部由 `src/core/usheetDoc.ts` 的 `normalizeUsheetWorkbook` 写进 `defaultStyle` / 行数据（与默认字号 11 同一落点，两端共用）。
- **只写默认**：单元格 / 命名样式 / 行里已有的显式 `ht` / `tb` / 手动行高（`h`）一律不动；自动行高上限 500 行（超出的行保持内核默认，避免给大表塞满 `rowData`）。
- **为什么不进令牌层**：这是**内容区行为**（单元格对齐/行高），和 `--lake-*` 的壳层视觉无关；内核负责渲染，我们只给默认值。
### Named Rules

**The Tabular Rule.** 一切会变化的数字（计数、字数、进度、表格数值）必须 `font-variant-numeric: tabular-nums`，否则切换时整行会抖。

**The One-Step Rule.** 相邻层级的字重差**至少一档**（400↔500↔600），不要靠 1px 字号差表达层级。

## Layout

**密度分工（用户定稿）**：内容优先，编辑紧凑，管理界面适度舒展。
正文、目录、大纲、表格和编辑工具的尺寸保持原值；管理表单只在设置面板启用
`--lake-ctl-h-settings:32px` / `--lake-ctl-h-settings-sm:27px`，不用全局放大控件。
设置行上下内距 12px，组间距 24px、同组多段间距 12px；说明文字 12px，分组标题 14px。
主题选择使用现有 `ln-segment`，图标与表单右缘保持对齐。留白必须帮助识别分组，不增加无信息的占位。

**管理浮层**：确认、重命名、S3迁移的按钮沿用32px管理档；属性弹窗
只在按钮组启用该档，附件网格与历史预览保留原尺寸。管理标题18px、说明正文14px；
属性键值13px、路径12px，两列排列。确认长标题允许换行，操作区不足时自动折行。
同步明细使用固定标签列与可换行数值列，面板宽度仍为320px，不改同步信息与语义。

固定外壳：**活动轨** / 顶栏 / 标签条 / 面包屑 / 目录 / 正文 / 大纲 / 状态栏。**区域与构图是冻结的**——
本设计系统不重排它们（登记例外 = 261213 一级空间活动轨、261221 左上工作区菜单/顶栏重排，见 Navigation）。
空间节奏由 `--lake-space-*`（2/4/6/8/12/16/20/24/32/40）承担；
控件高度由 `--lake-ctl-h`（27）与 `--lake-ctl-h-sm`（22）两个令牌统一，**字段类在多维表表单场景可放宽到 30**。

### Navigation（一级空间活动轨 + 左上工作区菜单，261213 / 261221 / 261229 用户裁决）

左侧**常驻 34px 图标轨**（宽 = `--lake-rail-width`，261215 用户要求再收窄：38 → 34px；材料/层级沿用壳层 `.activity-rail`）。261221 用户裁决：轨道只列一级空间（小记 / 知识库 / 标签 / AI 写作 / 日记 + 本机可用的本地文件；设置里关闭的空间不渲染），资源 / 回收站 / 设置移入左上工作区菜单。**261229 恢复上下两区**：上区贴顶、下区贴底、中间弹性留白；默认全部在上区、下区为空，可把上边图标拖/`⌥↓` 到下方区域。按钮 = `.ln-iconbtn`；**五空间图标 = 自有图形族**（`src/lib/spaceGlyphPaths.ts`，桌面 `SpaceGlyph` / 移动 `SpaceIcon` 两端渲染）：知识库/标签/AI/日记取思源 litheness 原路径，小记取语雀页面 `Note` SVG 原路径；**261218 用户改口：选中 = 主题色图标 + `--lake-bg-selected` 淡底 + 0.5px 极浅主色内描边（同文档树 `.note-row.active` 的选中态口径；不学思源重色块）**；工作区菜单中的 资源 / 回收站 / 设置 用 lucide 图标。提示 = `.ln-tip`（含 ⌘ 提示）。⌘1–5 映射与轨上提示同源 = `src/desktop/spaceNav.ts`（⌘1 知识库 / ⌘2 小记 / ⌘3 标签 / ⌘4 AI 写作 / ⌘5 日记，固定映射不随顺序变化）。**轨元素悬停气泡**（复用 `.ln-tip` 原语）：标题 + ⌘ 提示 + 两行说明（单击切换空间 / 拖动或 ⌥↑⌥↓ 调整位置），按下即收起。专注模式（⌘⇧Enter）隐藏活动轨；目录栏的 docked/floating/collapsed 与轨解耦。

**活动轨选中态（261218 用户改口，推翻 261213「不垫色块」）**：当前空间 = `.activity-rail .activity-rail__btn.is-selected` 走文档选中态三件套 —— `--lake-bg-selected` 底 + `--lake-fg-selected` 图标 + `box-shadow: inset 0 0 0 0.5px color-mix(in srgb, var(--lake-accent) 30%, transparent)` 极浅主色内描边。选中再 hover 用 `--lake-bg-selected-hover`；未选中 hover 仍是 `--lake-accent-tint`（内描边把「选中」与「悬停淡底」分开）。只改桌面 activity rail，移动 Dock 不动。

**顶栏（261221 用户裁决；同日二改）**：左上 = `Lakex ▾` 工作区菜单 + 云同步 / 磁盘状态，紧挨为一组；`Lakex` 入口按思源两态：无光标时透明纯文本（无框无底），hover 才浮出 `--lake-bg-hover` 轻块底；展开用 `--lake-bg-selected` 淡底。七个空间共享 `DesktopTopBarLeading` 一个渲染点，`DesktopWorkspaceSlotProvider` 只包 leading 槽（只有活动副本接管 `syncBtnRef`）。菜单一级平铺：资源 → 回收站 → 分隔线 → 设置（⌘,）。未配置 S3 或关闭云同步 = 磁盘图标（`isCloudActive` 判据，文案「当前仅本地」）；开启才显示云状态。右上只剩 全文搜索（知识库再加 分屏）。原先「云在搜索右侧」「顶栏左侧无菜单」作废。

**轨道分区与顺序（261229 恢复两区）**：上区贴顶、下区贴底，设备本地自定义；区内拖动换位、跨过两区中线换区、`⌥↑⌥↓` 区内换位并在边界跨区（上区末项 ↓ → 下区开头；下区首项 ↑ → 上区末尾），落 `localStorage` 键 `lakex-local-notes-v3.rail-order`（值 = `{ top, bottom }`；旧平铺数组按当前顺序整体归入上区，旧两区值保留分区并过滤掉工具/设置 id，不进 S3）。**拖动跟手（261213 用户定稿）**：指针处渲染幽灵图标、原按钮留主题色占位，其余图标用 FLIP 250ms `ease-out` 让位（时长/曲线读 `--lake-motion-panel` / `--lake-ease-standard`）；`prefers-reduced-motion` 下关闭补间。

**标签页状态（261221–261222 用户三轮定稿）**：选中 = `.tab-item.active` 更深一档 accent 淡底（`--lake-bg-selected-hover`）+ accent 58% 描边 + accent-text 600；**无底部横线**（261222 用户否定），hover 再加深；不是实心深底反白。钉住 = `.tab-item.pinned` 浅一档 `--lake-bg-selected` 底 + accent 48% 描边 + accent-text 600 + 12px 线性图钉 `.tab-pin`（accent-text 68%，当前页签内 95%，无圆章底色）。261222 末轮定稿：去掉圆形色章，用「普通透明 → 钉住浅底 → 当前深底」三层底色 + 小线性图钉区分，避免独立色块太突兀。未选中普通态维持 medium。

**空间类型与名称 = 统一空间头（261231 用户定稿）**：六个一级空间统一用 `SpaceHeader`（`src/components/app/SpaceHeader.tsx`；图标 `SpaceGlyph` 与活动轨同源，已迁至 `src/components/ui/SpaceGlyph.tsx`）：`[空间图标 15px] 6 [空间名 14px/600] 4 [计数/状态 12px] ── 弹性 ── [动作]`（默认「主创建常驻 + 更多」；知识库按 261231 二改为原按钮平铺）。几何 = 34px 工具行、左 12 / 右 6、0.5px `--lake-border-1` 底线；动作 `.ln-iconbtn--compact`（26px，accent hover），默认一屏最多 2 个常驻图标 + 1 个更多；**主创建一律常驻**，次要动作默认收进「更多」。**261231 用户二改**：知识库「用回原来的按钮样式，不要都放在更多里」⇒ 固定 / 取消固定目录、刷新目录、全部收起、定位到当前文档与新建直接平铺常驻，不再设「更多」；标签保留新建 / 标签管理 / 刷新三个常驻动作。空间名语义统一为 `h1`（此前 span/h1/h2 混用），18px 页面标题不再充当空间名。知识库（不再叫「目录」；261231 二改恢复原目录动作按钮：固定目录 / 刷新目录 / 全部收起 / 定位到当前文档 + 新建，全部常驻平铺，不设「更多」）、标签（图标 + 名称 + 计数；新建/管理/刷新）、AI 写作（图标 + 名称 + 收起；分组标题降 12px）、本地文件（图标 + 名称 +「不同步」中性 chip；刷新/全部收起；打开目录/打开文件为头下主操作行）、日记（图标 + 名称；搜索/日历/更多[日记本设置]；头下全宽「写今天」主操作，与 AI 写作「新对话」同构）全部走同一套。小记无独立左目录栏，用 `SpaceTitle` 在内容列顶部复用同一标题样式（版式分段开关仍紧挨标题）。**分工**：活动轨管切换；空间头回答「我在哪 + 创建 / 空间动作」；大纲等二级面板仍 12px，不与空间名混用。依据 = flomo / Day One / ChatGPT / Claude / Obsidian / 语雀 / Notion 侧栏头调研（one primary create、计数/状态弱化、主创建不藏 hover、不新造层级）。护栏：`src/components/app/spaceHeader.render.test.tsx`、`sidebarHeaderActions.render.test.tsx`。

**261231 六空间优化批（用户批准；布局冻结登记例外）**：按 `docs/SPACE-UX-PROPOSAL.md` 的 261231 裁决实施（不做小记多词 AND、知识库不做最近打开）。新增/重排的界面按「用户已批准」逐项登记：小记筛选摘要栏与日期组头（`.quick-notes-filterbar` / `.quick-notes-group-head`）、置顶组头、列表行二层与批量标签选择器；知识库空态分型、面包屑祖先段（同高）、大纲「层级」菜单、`＋` 新建菜单、重开页签入口；标签目录搜索 / 排序 / 未使用筛选、多标签条、聚合批量条与预览全标签 chips；AI 最新回复操作条常显、生成计时、回答后快捷改写 chips、docs 资料 Popover（A6 只读模型行与 A8 主区顶行会话标题已由第三轮替换/移除，见下）；本地文件只读大纲（复用 `.outline-*` 自建样式、右侧停靠）、文内查找条、顶栏路径按钮、可拖侧栏、专注写作、状态栏 EOL / BOM / 阅读时长；日记今日卡、条目行（日号 + 星期 / 今天 + 时刻 + 行尾 ⋯）、往年今日折叠区、日历当天面板与月历中性点、主区人话日期与阅读列宽。新增几何仍只用 `--lake-*` 与既有 kit 原语；本轮未新增 CSS 文件，7 个已有样式文件新增声明属合法新交互（已更新 `cssLayers.test.ts` 基线）。详见 `docs/LAKEX-CONTRACT.md` §5.107。

**261231 二轮补齐（用户裁决：不做专注模式、不做多词、不做知识库最近打开；其他继续）**：小记置顶组头改为可折叠按钮（`.quick-notes-group-head--toggle`，chevron + `aria-expanded`；折叠为会话内视图状态）；小记正文搜索结果摘要（`.quick-note-card-snippet` / `.quick-note-index-snippet`，复用 `buildSnippet` 的 `<mark>`）与搜索状态条（`.quick-notes-search-status`）；AI 左栏「提问命中」小标记（`.aiw-hist__hit`）与检索失败提示（`.aiw-hist__search-error`）；AI 最新回复重试（原「原地重试」）ghost 操作项 + 覆盖确认 Popover（复用 `.aiw-confirm`）。移动端 D5 当天面板 / 新建确认只复用既有 `MobileSheet` / `SheetFooter` / `EmptyState` / `.mb-list*`，无新增视觉语言。新增声明同步 `cssLayers.test.ts`（quick-notes 754→788、aiWriting 757→766）；详见 `LAKEX-CONTRACT.md` §5.108。

**261231 第三轮反馈（AI 写作模型选择 / A8 移除 / 「重试」文案；本地侧栏建议待选）**：设置 AI 模型 = 默认；AI 写作输入卡右侧发送组（附件按钮左侧）新增模型选择药丸 `.aiw-model-pill`（同供应商模型菜单 `.aiw-models`：Overlay + `.ln-menu__item` + 选中勾 + 会话级说明 + 「管理模型…」；会话级覆盖、不落库；左组保留深度思考 / 提示词 / docs 胶囊）；A6 只读模型行 `.aiw-composer__meta` / `.aiw-provider` 删除，A8 主区顶行 `.aiw-main__title*` 与 ⋯ 删除（标题与操作只留左栏）；A10 按钮文案「原地重试」→「重试」。`aiWriting.css` 766 → 754（净减；已同步 `cssLayers.test.ts`）；无新增 CSS 文件 / 无新 IPC（仍 228）。本地文件侧栏优化建议见提案 §10.4（未实施）。详见 `LAKEX-CONTRACT.md` §5.109。

**261231 第四轮反馈（本地文件顶栏五动作 / 历史打开 / 移除 F8 / 拖拽；知识库空态最近打开）**：本地侧栏 `SpaceHeader` 名称「本地」+ 缩小「不同步」chip（11px / 16px 高 / 横向 4px）+ 5 个 26px 常驻动作（隐藏附件目录 → 刷新目录 → 全部收起 → 打开目录 → 打开文件）；删除体部 `.mdstudio-open-actions` 两个大按钮与 F8「快速打开文件」行（整项移除，不保留隐藏 `⌘P`）；历史打开改为独立分组 `.mdstudio-history-row`（`type-group`、27px、`History` 图标、14px / 500 / text-2）与 `.mdstudio-history-file`（`FileClock`、14px / text-2），去掉底部「只登记引用…」说明，与目录根 / 目录文件（`type-notebook` 29px、`Folder/FolderOpen` / `FileText`、15px text-1）明确区分；新增拖拽遮罩 `.mdstudio-drop-overlay`（`role=status`、`pointer-events:none`、`--lake-z-dropdown`）。知识库空态新增 `.library-recent*`（标题「最近打开」+ 清空记录 + 行：文档图标 / 当前标题 / 相对时间 / ×；复用 `.ln-row` / `.ln-btn` / `.ln-iconbtn`），仅空态、设备本地。`shell.css` 357 → 390（`cssLayers.test.ts` 已同步）；`localMarkdown.css` 删除打开按钮 / 快开 / 说明并新增历史打开样式；无新增 CSS 文件。详见 `LAKEX-CONTRACT.md` §5.110、提案 §10.5。

**261231 第五轮反馈（代码块 Lakex 浅色 / `/` 斜杠菜单 / 图片直选 / 图标与拖拽）**：本地 Markdown 代码块改 Lakex 浅色卡片：0.5px 边 / 6px 圆角、38px 头部（左语言、右「复制」含图标+文字常显）、浅灰头 + 浅色代码区、JetBrains Mono 500 14px、去掉 oneDark（`localCodeBlockTheme.ts` 复用 `--syn-*`；`localMarkdownCodeBlock.css` 负责卡片 / 头部 / 语言弹层）；`/` 斜杠菜单与 `+` 面板统一 Lakex SearchCardMenu（`.mdstudio-slash-popover`，顶部 12 个 Lakex 线性图标 + 分组 + 搜索 / 最近 / 键盘；Crepe 默认 `.milkdown-slash-menu` 停用，不并存）；Crepe ImageBlock 的占位 / 上传 / 说明 / 确认图标换 Lakex（`editor-image` / `editor-paragraph` / `check`），占位表面用 `--lake-*`；块句柄 / 块菜单保持既有 Lakex 图标；图片 `+` / `/` / 块菜单改系统选择器直选（不再先插空占位）；拖拽重排仍走 Milkdown（未重写，未新增图片工具条）；「历史打开」/ F6 recent / 知识库最近打开均设备本地。`localMarkdown.css` 1094 → 1120（dupGroups 5）；新增 `localMarkdownCodeBlock.css`（未入层围栏清单）；`shell.css` 390 不变；无 IPC 新增（仍 229）。详见 `LAKEX-CONTRACT.md` §5.111、提案 §10.6。

**轨 = 目录浮层召唤区**：文档空间里指针停在轨上 `RAIL_REVEAL_DWELL_MS`（240ms）即浮出目录浮层（左缘跟手把手已删除；其他空间不触发）。

**文档标题 = 正文最开头一行**（261213 点单 + 261214 调位：用户 261214 定「标题要在文档里、工具栏下方」，对齐语雀）：`DocumentTitle`（h1 内 input）在**编辑态**由 EditorTab portal 进内核正文列 `.ne-editor-wrap-content`（`docTitleHost.ts`）——工具栏（`.ne-ui`，在 `.ne-editor-body` 之外）之下、正文之上，与正文左内距（56px）对齐、随正文滚动；**锁定态**内核是 Viewer（无该容器）⇒ 标题作为滚动内容第一块挂在 `.ne-viewer-body` 紧前，随正文滚动（261226 用户：只读下不要固定悬浮）。可直接改（Enter / 失焦提交、Esc 放弃、空值/未变不提交），只读态（锁定 / 回收站 / 日记日期）只展示。标题是**元数据**，不写进 Lake 正文、不进正文 hash；改名走 `renameTreeNode`（目录树 / 标签页 / 搜索一起刷新）。`.doc-title` **不再计入** `--lake-editor-top` 的停靠 chrome 栈（261214：它已随正文滚动，不再是停靠 chrome）。

分组用**表面差 + 一条细线**，不用卡片堆叠；同一屏内不出现两层以上嵌套卡片。

## Elevation & Depth

**浮层阴影**：菜单/对话框只用近、远两层偏移阴影，不加零偏移描边与过大的灰雾范围。
卡片、纸面与编辑画布的阴影不加码。
浅色菜单使用 `0 4px 12px -4px` + `0 12px 28px -12px`，对话框使用
`0 8px 20px -8px` + `0 20px 48px -20px`；深色保留更重的中性黑，但同样两层。

混合制：**表面价值为主（三级），阴影为辅（三段）**。

### Shadow Vocabulary
- **card**（`0 1px 2px rgba(16,24,40,.04), 0 6px 16px -8px rgba(16,24,40,.10)`）：抬升的小面（分段控件选中段、卡片）。
- **popover**（`0 4px 12px -4px rgba(16,24,40,.12), 0 12px 28px -12px rgba(16,24,40,.16)`）：菜单、气泡、提示条。
- **模态内 popover 壳的 UA 默认外观必须重置（261228）**：`Overlay` 在模态里给菜单/气泡挂 `popover="manual"` 进 top layer。自带表面的 `.ln-menu` / `.ln-popover` 不受影响，但纯定位壳 `.ln-tooltip-layer` 必须清掉浏览器的 `border / padding / background / overflow` 默认值（见 `src/styles/overlay.css`），否则提示气泡外会出现白底黑框（设置、历史等弹窗内，与皮肤无关）。新增自定义表面类时：要么自带完整表面，要么同样重置。
- **dialog**（`0 8px 20px -8px rgba(16,24,40,.16), 0 20px 48px -20px rgba(16,24,40,.20)`）：对话框。

### Named Rules

**The Flat-By-Default Rule.** 静息态是平的。阴影只回答一个问题："这一层比下一层高多少"。没有偏移与模糊的"光圈"是装饰，不是纵深。

**The One Declaration Rule.** 一个面要么靠 0.5px 边，要么靠阴影，不要「细边 + 大软阴影」同时上（那是幽灵卡片）。

**树展开高度动画（261123 立；261208 重建为 WAAPI，仿思源）**：目录树 `.tree-children` 开合允许动 `height` —— 唯一放开布局属性的语义面，时长/曲线走令牌（`--lake-motion-fast` 250ms / `--lake-ease-standard`）。实现 = **Web Animations API**（参照思源 `app/src/util/heightAnimation.ts` / `layout/dock/fileTreeAnimation.ts`）：`overflow: clip` + `fill: both`；收起结束**先卸载子树、动画不提前 cancel**，展开结束才 `cancel()` 交还 auto；chevron 同步 WAAPI 旋转（150–250ms 同曲线）。**不要再改回 CSS transition**：transition 版在收起收尾/动画中段会被 60fps 抓到一帧双重曝光（瞬时差异 ~4300px；WAAPI 版最大 359px、收尾 0）。reduced-motion 由组件显式读 `matchMedia` 瞬时（a11y 层剥不掉 WAAPI）。**不推广**到其它列表/面板。

**输入卡例外（261116）**：AI 助手 / AI 写作的 composer 卡片允许 **0.5px 边 + `--lake-shadow-card`** 同时存在 —— 「可输入」需要可见的控件边，轻卡片阴影表达浮起；这是 composer 的登记例外（`.quick-note-composer` 同型），不推广到普通卡片/行。

## Motion

**动效只表达状态变化，不做装饰。**（数值唯一来源 = `src/styles/themes/base.css` 的 `--lake-motion-*` / `--lake-ease-*`。）

### Duration Tokens
浮层动效只有**两档**（261208 D2 分档）：**菜单/气泡 150ms、对话框/面板 250ms**。一个交互语义仍然只有一档时长 —— 面板那三档同值是**有意**的（档位名保留给未来分档，别改回不同值）。
- `--lake-motion-instant` **80ms**：按压回弹、焦点环显隐（必须跟手）。
- `--lake-motion-press` **90ms**：按压 `transform` 微缩放（必须快于入场档，保跟手）。
- `--lake-motion-quick` **150ms**：**小浮层/提示专档** —— 菜单与气泡（`.ln-overlay-surface`）的入场 `ln-surface-in` 与退场 `ln-surface-out`。
- `--lake-motion-fast` / `--lake-motion-panel` / `--lake-motion-slow` 全部 **250ms**：**对话框 / 抽屉 / 大面板**的**入场与结构展开**走这一档（菜单/气泡不再借用它）。

### Curves
**只有一条曲线**：`ease-out`（四个 `--lake-ease-*` 令牌的值全部 = `ease-out`）。
- `--lake-ease-standard` / `--lake-ease-emphasized` / `--lake-ease-exit`：同一条曲线；入场用 `standard`/`emphasized`，**菜单/气泡退场**用 `--lake-ease-exit`（对话框/抽屉仍只做入场，它们的退场相位另立项）。
- `--lake-ease-overshoot`：**名字保留只是历史兼容**；值 = `ease-out`，只给有实体的控件位移，不用于颜色。
- **不要再自造 `cubic-bezier`**：新建曲线前先证明 `ease-out` 不够（本仓唯一一次例外就是已废止的那条 overshoot）。

### Rules
1. **只有「入场 / 展开 / 位移」用 `transition` 或 `animation`**（浮层入场、抽屉、面板、结构展开）；**状态切换一律瞬时**（hover / 选中 / 颜色 / 背景 / 边框 / 阴影**不做过渡**）。只动 `opacity / transform`（颜色类属性只允许瞬时切换），**不动布局属性**（width/height/top/left/margin/padding）；不触发布局的 `clip-path` 揭示是 261224 给 AI 写作对话列表的窄例外（用 `inset(... round ...)` 保圆角），不得推广成 transition width。
2. **浮层入场挂在原语上；退场只做「菜单/气泡」**：入场 = `.ln-overlay-surface` 挂载帧起播（定位 hook 的落位在首帧绘制前完成），**不要用 rAF/相位门控**（隐藏窗口里 rAF 不触发会把菜单卡成不可见）。退场（261208 D1）= `Overlay` 在 `open` 落下的那一帧给表面加 `.is-leaving`（`animation: ln-surface-out var(--lake-motion-quick)`，只动 opacity + `scale(.98)`），等 `animationend` 或 **150ms 兜底**再卸载，期间 `pointer-events: none`（不能点到正在消失的菜单）。**范围红线**：只有 menu/popover 有退场，**对话框/抽屉仍是"关闭即卸载"**，也不要把它做成「所有浮层常驻」；父级把浮层整块卸载（`{open && <Menu/>}` 这类条件渲染）时同步摘除，不补退场、不卡住。
3. **按压反馈只放在 kit 原语上**（`.ln-btn` / `.ln-iconbtn` 的 `transform`），不在业务组件里另写一套。
4. **一个交互语义只有一档时长**：同一类元素不只换曲线、不各写毫秒值；新动效先找既有令牌。
5. **reduced-motion 由 a11y 层统一兜底**（`animation-duration: 1ms` + 仅 opacity 的过渡白名单；颜色/背景/边框/阴影仍瞬时），组件不写自己的 reduce 分支。
6. **尽量不做装饰性过渡**：颜色 / 背景 / 边框 / 阴影的 hover 与状态切换已删过渡 ⇒ 瞬时切换；保留的过渡只有**浮层入场/退场**与**有实体的位移**（抽屉、面板、指示线、滑块）。给 hover 加回过渡 = 回退，评审直接打回。
7. **进度条等动态长度只用合成层缩放**：同步进度条 = 内层 `transform: scaleX(progress)`（`transform-origin: left center`），轨道保留 `role="progressbar"` + `aria-valuenow`；不得回到 `transition: width`。整壳 `.app-shell` 不做 `grid-template-columns` 过渡，侧栏/空间切换直切。`ui-metrics` 的 M-03 会拦截非循环 `s` 字面量、`cubic-bezier` 字面量与布局属性过渡（仅 DESIGN 已登记的局部结构展开/`clip-path` 揭示例外保留，见脚本白名单与注释）。

### Scroll Edges
- 长列表的滚动边缘用 **7 档非线性 alpha 遮罩**（28px）：小记列表 / 下拉弹层两个接入点共用 kit 的同一组选择器；由 `useScrollFade` 只在**真有内容被裁**的一侧打 `data-fade-top/bottom`，到顶/到底归零。
- **目录树不渐隐**（261022 用户点单）：目录要一眼看清首/末行，所以 `.note-list.tree-list` 从上面这组选择器里摘掉，`Sidebar` 也不再挂 `useScrollFade`。**不要再加回**。
- 禁止用静态渐变把首/末行常驻压暗；mask 只裁视觉，不改变滚动、命中区与布局。
- 采样色是 `--lake-scroll-fade-*`（themes/base.css，遮罩专用、不随主题分叉），组件里不写颜色。

## Shapes

形体语言是**克制的小圆角**：控件 8px（紧凑件 6px），浮层表面 10px，对话框 14px，胶囊只用于开关与徽标（AI composer 的药丸/圆形发送见 Components 的「Composer」节）。

**聊天面例外（261116 用户点单）**：AI 对话面的用户气泡 22（`--lake-chat-radius-bubble`）与输入大卡 24（`--lake-chat-radius-composer`），令牌定义在 `src/styles/themes/base.css`；只用于 AI 对话面，不扩散到普通卡片/控件。

边界一律 **0.5px**（发丝线与表面边框）。例外只有**必须被看见的图形描边**：`outline` 焦点环（2px，`--lake-focus-ring-width`）、对勾/勾选符号、进度环与画板笔迹。**文档正文/编辑器内部等「具体内容区」不参与这条统一**（markdown 引用竖线、表格线等保持内容语义原值）。**禁止 >1px 的单侧色条**（卡片、列表项、提示条上的左侧粗色条是 AI 生成界面的典型痕迹）。

**例外登记：多维表密集数据面板件 = 1px 边框（261125 用户裁决 5：保持 1px 不改，合理化为专用原语 `--bt-panel-border`）** —— 多维表面板件（抽屉 / 面板 / 筛选 / 表单 / 选项浮层 / 触发器 / 卡片等）维持 **1px** 边框：密集数据面经 261120 字号批等多轮用户验收，0.5px 在该面可读性不足。宽度单一来源 = `--bt-panel-border-w`、标准面 = `--bt-panel-border`（定义在 `src/features/bitable/bitableEditor.css` 顶部，颜色走既有 `--lake-*` 令牌）。**内容区表格线（`.bt-grid th/td`、`.bt-group-*`、`.bt-rel-grid`）不参与**，保持内容语义原值。

**同心圆角（261029 用户定稿，光学对齐）**：贴在外层表面角落里的内层表面，半径 = **外层半径 − 外层到内层的间距**，**下限 2px**。内外同半径会让悬停/选中底色在四角与边上留白不匀（角上窄、边上宽）——那正是"看起来圆、实际不对齐"的来源。

| 外层表面 | 外层半径 | 内距 | 内层半径 | 现行落点 |
| --- | --- | --- | --- | --- |
| 菜单 / 气泡 `.ln-menu` | 10（`{rounded.md}`） | 6（`--lake-space-sm`） | **4**（`{rounded.2xs}`） | `.ln-menu__item` 及其所有复用者（下拉/右键/＋菜单/选择器选项） |
| 对话框 `.ln-dialog` | 14（`{rounded.lg}`） | 16（`--lake-space-xl`） | 14 − 16 < 0 ⇒ **不设** | 贴角内容**由对话框 `overflow:hidden` 裁切** |

- **靠 `overflow:hidden` 裁切的列表行不单独设半径**：外层既然会裁，内层再写半径只会多出一圈错位的浅弧（对话框正文里的行/表格/输入块按这条走）。
- **控件自身半径不受本规则约束**：按钮 / 输入框 / 图标钮 / 开关仍按控件规格（8px，紧凑件 6px）——它们是浮在内容上的独立实体，不是"贴角内层表面"。

## Components

**组件补充规则**：按钮内 SVG 块布局且不压缩，图标尺寸沿用调用方；
禁用按钮保留原主/次形体，hover不改变底色，不再在disabled hover时把主按钮变透明。
小记版式切换接已有ln-segment，保持31px标题区和26px按钮，选中态明确且可键盘操作。
状态由文字+图标表达；云端删除使用既有警示色。搜索失败与正常空结果分开，允许原地重试，
过期请求和关闭前请求不能覆盖当前反馈。正文行高、目录尺寸、编辑工具占位不变。

### Buttons（261110 定稿：4 语义 + 危险 + 链接 / 2 尺寸）

**层级 = 实心→框+主题字→中性框→无框→链接；每层只回答「这动作有多重要」，不表达「好不好看」。**

| 层 | 类 | 外观 | 典型场景 |
| --- | --- | --- | --- |
| L1 | `.ln-btn--primary` | 实心 `accent-ink` + 白字 | 主操作：新建 / 发送 / 确认 / 去开启 |
| L2 | `.ln-btn--outlined` | `accent` 描边 + `accent-text` 字（不填色） | 常用操作：设置页动作、次一级的主操作 |
| L3 | `.ln-btn--secondary` | `control-border` 描边 + `text-2` 字 | 一般操作：并列的次要按钮 |
| L4 | `.ln-btn--ghost` | 无框 + `text-2` 字 | 更次要：取消 / 关闭 / 工具入口 |
| L4b | `.ln-btn--link` | 无框 + `accent-text` 字 | 跳转 / 引导（不当成灰字次要） |
| L5 | `.ln-btn--danger` | `status-error` 红字 + 40% 红框（配 `--ghost`/`--danger-text` = 纯红字） | 删除 / 清空 / 移入回收站 |

- **Shape:** 8px 圆角，高 27（`--lake-ctl-h`），内距 `0 11px`，13px / 500；紧凑档 `.ln-btn--compact` 高 **26**（`--lake-ctl-h-sm`；261111 厚度 review：22 → 26，与标准档只差 1px，全站「薄一档」观感消失）、内距 `0 9px`。**按钮只有两档尺寸，不新增第三档**；**唯一登记例外 = AI composer 的圆形主操作 `.ln-send-circle` 32×32**（纯图标、无文字、只服务 AI 输入卡，见下节 Composer，不并入按钮梯队）；设置页表单控件仍走 `--lake-ctl-h-settings`（32，管理档）。
- **六态（每层同一套）**：default / hover（`bg-hover`，字色升一档）/ active（`bg-press` + 0.5px 下沉 + 0.98 缩放）/ focus-visible（2px `accent` 环 + offset 0）/ is-selected（`bg-selected` + `fg-selected` + 600）/ disabled（`opacity: .45`，hover 不改底色）。
- **primary+danger = 实心危险（红底白字）**（261125 用户裁决 7）：确认框「删除」这类破坏性主操作 = `.ln-btn--primary.ln-btn--danger`（`status-error` 实心底 + `text-on-accent` 白字），按下翻 `status-error-soft`（底/字/边三件翻转）；**两端同模型**（移动端 `mb-btn--primary.mb-btn--danger`）——是 L1 的破坏性组合，不是第五档语义。
- **危险按钮必须实际显示 danger 色（261228）**：`--secondary + --danger-text`、`--ghost + --danger-text` 等组合不会自动变红——未分层补钉的书写顺序决定优先级，`button.ln-btn--danger` 必须排在 `button.ln-btn--secondary` / `--ghost` 之后（`src/styles/kernel-theme.css`，`kernelButtonColorPins.test.ts` 钉住）。删除类图标统一 `ln-iconbtn--danger` / `ln-list-item__action--danger`；用户裁决：有删除行为的动作都使用删除（危险）样式。
- **基座 `.ln-btn` = L4 口径**（无框灰字）：任何裸用也有 hover，不得再出现「点了没反应」的按钮。
- 图标钮（`.ln-iconbtn` 27 / `--compact` **26**）是**形状**不是层级：静息 `text-3` → hover `bg-hover` + `text-1` → selected `bg-selected` + `fg-selected`；`--accent` 已并入 `is-selected`。危险图标钮 `.ln-iconbtn--danger` = 与 `--danger-text` 同一套令牌口径（红字 + 红柔底只在 hover），**不是第二种危险长相**。
- **列表勾选** `.ln-check`：20×20、绿色 `status-ok` 实心选中（用于小记卡片/列表行左槽位；与表单勾选 15×15 主色分开，不并入）。
- **厚度例外（261111）**：两档口径之外只有两处，都必须写在这条里 —— ①**目录行内 affordance**（`.tree-row .tree-row-action`）受 27px 行高约束**固定 22×22**，不跟随 compact 26（26 会把行撑到 30，hover 显形时整列跳动）；②**AI 写作空态建议 chip** 高 31（该屏排版，非原语档位）。同理「文档正文 / 编辑器内部」等内容区不参与统一厚度。
- **标签 / 筛选 chip** `.ln-chip`：**26**（261111 厚度 review：24 → 26）/ `--compact` 同高、仅内距更紧（`0 7px`），`is-selected` 只走选中三件套；`--add`（虚线空槽）、`--danger`（筛选「排除」档，选中后走 error 色）、`--static`（不可点展示标签，移除钮用 `.ln-iconbtn--compact`）；调用点只设 `--ln-chip-*` 容器变量。
- **移动端 `mb-btn` 已按同一模型独立实现**（261110：4 语义 + `--danger`/`--danger-text` + `--link`、六态、`is-selected`；几何沿用触屏档 44/36 与 `--sm`/`--block`，两端不共享 CSS）。

### Composer（261116：AI 助手 / AI 写作输入卡）

- **两端有意不同，不合并**：AI 助手 = 紧凑卡（`radius-md` 10 / 内距 6/8/4 / textarea max 120）；AI 写作 = 大输入卡（`--lake-chat-radius-composer` 24 / 内距 lg/xl/md / textarea min 96、max 240）。共同点 = 0.5px 边 + `--lake-shadow-card` + 无边框 `field-sizing: content` 自增高 textarea + 底部一行（左药丸 / 右圆形发送）。
- **`.ln-pill`（kit，AI 输入卡专用控件族）**：高 **28**、`border-radius: pill`、0.5px 边、13px / 常规字重、gap 6、左右内距 12；`--icon` 变体 = 28×28 方形纯图标。状态：default 中性描边 / hover `bg-hover` / selected（`aria-pressed=true` 或 `.is-on`）= `bg-selected` + `fg-selected` + 主色边 / focus-visible = 主色边 + 2px `--lake-focus-halo` / disabled = `.45`。**高度用 `min-height` 不用固定 `height`**（A03：200% 字号随内容长高，不裁字）。用途 = 深度思考开关、提示词/选择文档 action 触发。
- **`.ln-send-circle`（kit，32×32 圆形主操作）**：**唯一来源**；token = L1 主操作 `--lake-accent-ink` / `-hover` / `-press`，文字 `--lake-text-on-accent`；生成中同格变 `--stop`（`--lake-status-error`，按下仍红）；disabled = `.45`。过渡期同时命中 AI 助手/写作的旧类名，TSX 批次后删别名。
- **间距/命中区**：附件 chip 的关闭/移除钮视觉 16×16，透明命中区扩到 24×24（`::before { inset: -4px }`，WCAG 2.5.8 最小目标）；chip 行高不变。

### Icon Buttons
- **Shape:** 27×27（`--compact` 为 **26×26**），圆角 8/6；静息透明，hover 用 `--lake-bg-hover` 并把字色提到 `--lake-text-1`，选中用 `--lake-bg-selected` / `--lake-fg-selected`。

### Inputs / Selects
- **Style:** 高 27px，圆角 8px，静息边 **`control-border`**（不是发丝线——输入框必须在浅底上看得见）。
- **Focus:** `accent` 边 + 2px 柔光环（`--lake-focus-halo`），**不用硬描边**。
- **Disabled:** 下沉底 + `ink-4` 文字。

### Select（下拉）
- **Style:** 触发器 = 输入框外观 + 右侧 chevron；**弹层用自有菜单表面**（`.ln-menu`），绝不用原生 `<select>` 的系统弹层。
- **Items:** 复用菜单项规格；**整行**高亮（`accent-tint` + `accent-text` + 600），勾选位在**右侧**，标签左对齐。

### Rows / Menu Items
- **Shape:** 通用行/菜单高27px；**桌面目录行**上下2px内距、左右8px，**实测普通行27px / 笔记本行29px**（笔记本行有独立 `min-height` 下限）。行圆角8px、菜单项圆角4px（与菜单表面 10 − 内距 6 同心，见 Shapes）。
- **桌面目录字号 = 14.5px 试档**（261120 用户点单第二轮：目录要「和正文一样」，但「16px 太大」⇒ 指定 14.5）。实现 = `font-size: calc((--lake-font-size-body + --lake-font-size-bodyMd) / 2)`（相邻两档令牌求均，**不写字号字面量、不加新档位令牌**）+ `line-height: --lake-line-height-tight`（14.5px 若沿用正文行高会把行盒撑到 29px，破 27/29 与 contain-intrinsic 23/25 ⇒ 用 tight 压在 21.6px，行高零变化）。正文侧仍是设置里的「正文字号」（默认16，内核挂 mount 根），**目录不跟随该设置**（跟随=16 用户否决）。历史：260923 13→14px；261015 试 15 / 14.5 判偏大回 14；261119 颜色+字重回正文同款。护栏 `treeRowGeometry.test`（字号单一来源 + 行高 27/29 不动）+ cssLayers（chrome.css 声明数）+ stylesnap `hover-row` 两态。
- **桌面目录行 = 独立圆角块 + 行间空隙 1px**（261119 用户点单，思源式）：行块之间留 1px 底色缝，选中/hover 圆角块与相邻行一眼可辨；hover 与选中**同几何、只差色**（状态规则只换色，几何只在 `.note-row` 基座一条）。行高 27/29 档位与行内 2px 内距**不动**。1px 是令牌外微调（令牌最小档 2px），理由：用户「1–2px 级别起步、宁可偏小」+ 思源参照行 margin 1px/侧；下一档 = `--lake-space-xxs`（2px），**3px+ 禁止**。落点与旋钮见 `src/styles/chrome.css` 的 `.note-row` 行注释。
- **States:** hover = `--lake-bg-hover`；active = `--lake-bg-press`（**只给文档行**：笔记本/分组行点击 = 开合，按下不压底，261208 用户报「展开目录颜色加重的闪烁」；`filter:none` 仍对全部行生效，压 legacy 的 brightness）；selected = `--lake-bg-selected` + `--lake-fg-selected` + 600（选中再 hover 用 `--lake-bg-selected-hover`）；disabled = `.45` 透明。
- **「已收起」笔记本 = 置顶的反向（置底）**（261120 用户点单）：桌面在**目录底部**、移动端在**知识库主列表下方**，各一个可折叠分区；默认**收起**（只有标题行 + 数量），展开态按端记忆（设备本地，不进 S3、不随设置变）。桌面展开后行行为与目录**完全一致**（同一份 TreeRow：子树展开/右键/拖拽），区域高度 = 内容自适应、**最多 1/3 目录栏高度**（内部滚动），展开时顶部有**可上下拖拽的分隔条**（共享 `SplitHandle` 的 y 轴变体，非第二套手势）：拖拽范围 56px～目录栏 70%，双击复位成自适应，手动高度按端记忆（设备本地）；移动端展开为**页面内联**（书架/列表同款、非弹层）。收纳动作只放在笔记本行的菜单里（桌面与「重命名/删除」并列、移动端长按卡片菜单），**不做拖拽进分区**。分区内的子树**默认收起**（与主列表的展开记忆完全隔离：收起前在主列表展开过的层级，进分区后不自动摊开；分区内可手动逐级展开，操作不回写主列表）。回收站 /「未分类」兜底本 / 日记本**逻辑上不可收起**（core/notebookCollapse.canCollapseNotebook），本地表里的残留 id 会被静默清理。全部收起时主列表只给一句指向分区的话（不自动展开、不代用户改动）。
- **目录行内 affordance = 指向态圆润 chip**（261120 用户点单，参照思源图1/图2）：展开三角 `.tree-chevron` 18×18 / 8px 圆角，行内动作钮 `.tree-row-action` 22×22 / 8px 圆角（尺寸受 27px 行高约束，不跟随 compact 26）。**chip 底色只在该按钮自身 hover 时出现**（`--lake-bg-press` + 字色升到 `--lake-text-1`）；行 hover 只负责让 ⋮/＋ 显形，**不点亮底色**——用户原话「强调不是一直存在，光标过去之后再强调，就标识选中了这个按钮」。两块 chip 之间 2px 间距。可展开三角的 chip 形状常驻、底色不常驻；无子级（disabled）永远透明。落点 `src/styles/chrome.css`；护栏 cssLayers（`chrome.css` 声明数）+ stylesnap `hover-row` 两态。
- **面板两行密排档 `.ln-row2`（261112 登记，Q11B）**：回收站 / 历史 / 搜索 / 草稿恢复 4 处共用的「标题 + 元信息」两行条目。**不设固定行高**（高度由内容决定）；内外距 = `--lake-space-xs` / `--lake-space-sm`；内层 `.ln-row2__main` 为 `gap: 2px` + `padding: 3px 0` + `--lake-line-height-snug`；`__title` = `--lake-font-size-small`、`__meta` = `--lake-font-size-tiny` + `--lake-text-3`。定义在 `kit.css`，**是既有共享件而非新原语家族**：不要为某个面板另写一套密排行（消费者清单：`HistoryPanel` / `SearchPanel` / `TrashPanel` / `DraftRecoveryDialog`）。

### Selection & Hover Surfaces（261017 用户定稿）

- **文字选中背景** = `--lake-select-bg`：主题无关**中性灰**（浅底合成 ≈ `#d9dadc`、深底 ≈ `#3f4144`），不随主题/主色变。
- **内容选区边框**（表格 / 多维表单元格、画板选中框）= **主题主色 `--lake-accent`**（暖色主题下就是橙色边框，这是有意的）。
- **hover 内容预览**（附件/图片名、长文本 / Markdown / AI 字段的整段内容）= 单一 `.ln-tip` 表面（`--lake-tooltip-*`，主题无关）；长内容自动用 `.ln-tip--wide`（≤460px、≤50vh、内部滚动）。
- **UI 选中**（目录行 / 页签 / 菜单 / 图标钮 / 胶囊）= 只经 3 个语义令牌：`--lake-bg-selected`（底）、`--lake-fg-selected`（字）、`--lake-bg-selected-hover`（选中 + hover，`color-mix(tint 88%, accent 12%)`）；主题色仍生效，但不再散写 `accent-tint`/`accent-text`。
- 不要把三者互相替代：**中性色只给文字选区背景；主题色只给内容选区边框**。

### Switch / Checkbox / Radio
- **Style:** 开关 32×19（胶囊，选中主色实心）；勾选件自绘 15×15（圆角 6，radio 为圆），静息边 `control-border`、选中主色实心、勾选符号用**边框旋转**绘制。

### Menu / Dialog Surfaces
- **Menu:** 实心 `surface-panel` + 0.5px `hairline` + `popover` 阴影，圆角 10px，内距 6px ⇒ **菜单项圆角 4px**（`{rounded.2xs}`，同心圆角：10 − 6，见 Shapes）。
- **Dialog:** 实心 + `dialog` 阴影，圆角 14px，内距 16px ⇒ 内层 14 − 16 < 0，贴角内容由对话框 `overflow:hidden` 裁切，**不单独设半径**。

### Tooltips
- **Style:** `.ln-tip` —— 深墨底 + 白字，圆角 6px，`z-tooltip`；**原生 `title` 一律由全局拦截器换成它**（约 1s 的系统延迟不可接受）。
- **多行说明**：`.ln-tip--stack` = 标题 + `.ln-tip__hint`（快捷键）+ `.ln-tip__line`（次级行，透明度 .78）；同一 `.ln-tip` 表面，不新造气泡（活动轨悬停说明用它）。

## Voice & Copy（文案基调，261029）

**读者 = 个人笔记作者**，不是管理员、不是开发者。语气像"一个懂行的同事在旁边说明"：说清发生了什么、我能做什么；不口语化、不卖萌、不堆术语。

- **易懂**：一句话讲清「发生了什么 / 我能做什么」；概念一律用下方固定术语，不临场造词。
- **长度贴合场景**：按钮 ≤6 字；行内说明一句；确认对话框给**后果 + 是否可逆**；错误信息给**下一步动作**。
- **不冗余**：不重复标题已经说过的信息；不写"请 / 请注意 / 您的"这类填充；同一个意思全仓只有一种说法。
- **不自造词**：新概念先找既有术语；确实需要新词时先定义一次，并回填本节。
- **界面文案禁止用中点「·」作分隔符**（261029 定）：改用「，」「；」，或拆成两行 / 两个标签。中点只出现在**用户自己写的内容**里（正文、标签名），我们自己产出的文案一律不用。
- **菜单省略号 `…` = 「点了还要再补一步」**（261111 定）：菜单项末尾的 `…` 只用于**点击后还需要用户补充输入或做二次选择**的动作 —— 打开对话框（`筛选小记…`）、弹出选择器（`移动…` / `标签…` / `合并到…`）、调起系统文件面板（`Markdown…` / `Word（.docx）…`）、以及需要二次确认的破坏性动作。
  - 打开**子菜单**用 `›`（`导出 ›` / `导入 ›`），不用 `…`；
  - 只是**展示内容**的浮窗 / 面板 / 页签（`属性` / `历史版本` / `AI 助手对话`）**不加** —— 用户不需要再给输入；
  - **立刻生效**的动作（`删除` / `重命名` / `置顶` / `锁定（只读）` / `创建副本`）不加；
  - **二级子菜单里的格式项不再逐个加**（`导出 › 导出为 PDF`）—— 父项已经表达「还有下一步」；
  - 与 **CSS 截断**区分：截断产生的省略号紧贴文字、不会出现在菜单文案里；菜单里的 `…` 是**手写文案**（中文排版，前面不留空格）。
  - 新增/修改菜单项时按一句话自查：**「点了之后用户还要不要填东西 / 再选一步？」要 ⇒ 加 `…`**。
- **固定术语**（不得改写、不得换说法）：

| 场景 | 固定写法 |
| --- | --- |
| 远端已彻底删除、本机仅存一份可恢复副本 | **云端已删除（仅本地）** |
| 说明正文与密钥的关系 | **隐私数据（云端不加密）** |

## Do's and Don'ts

### Do:
- **Do** 颜色只走 `--lake-*` 令牌；令牌的唯一定义处是 `src/styles/themes/*` 与按需皮肤 `public/skins/**`。
- **Do** 同一种交互语义复用 kit 的 `ln-*` 原语；需要新外观时改原语，不在调用点另写一套。
- **Do** 用表面价值（三级）表达层级，用 0.5px 边或阴影二选一。
- **Do** 让主色只出现在焦点 / 选中 / 主操作 / 链接上。
- **Do** 交互状态六态齐全：default / hover / active / focus-visible / selected / disabled。
- **Do** 动效走 `--lake-motion-*` / `--lake-ease-*` 令牌：状态切换用 transition、挂载出现用 animation，只动 opacity/transform（见「Motion」）。

### Don't:
- **Don't** 在组件里写内联 `style={{…}}` 表达静态视觉（动态几何例外：实测坐标、数据驱动颜色）。
- **Don't** 新增 `!important`（桌面守 `ui-metrics.mjs` 的 `IMPORTANT_ALLOWLIST`；`public/skins` 皮肤资产压内核 inline 的两个变量在 `skinAssets.test.ts` 单列。逐条写明压谁，清单外新增直接失败、只许降）。
- **Don't** 用单侧 >1px 色条、渐变文字、**大面积玻璃拟态或内容面透明**（固定功能层的轻材质除外，见 Colors）、为装饰而加的动效。
- **Don't** 用 emoji 或系统字形充当图标；除**五空间图标族**（`src/lib/spaceGlyphPaths.ts`，两端共享图形数据，见 Navigation）外，界面图标仍只有 lucide 一族、描边 1.75。自绘图标的处置与边界见 `docs/icon-migration/C-PATH-PLAN.md` §3。
- **Don't** 重新排列外壳区域——布局是冻结的（唯一登记例外：Navigation 的一级空间活动轨）。

### UI 交互机制

- 数字设置保留编辑草稿，失焦/Enter统一校验提交；草稿变化时标记data-escape-reset，Esc先撤回，再次Esc关闭浮层。输入法组字不触发提交或关闭。合法0不回退默认，整数步进默认1，AI温度允许小数。
- 设置使用Overlay管理焦点、Esc和滚动锁；尺寸与拖动/缩放由useFloatingDialog负责，默认1000×660，无CSS强制宽度。
- 子菜单触发器用原生按钮；方向键/Home/End导航，Tab/Esc回到触发器。字段名称、说明和错误与输入关联。
- 桌面小记超过24条按视口挂载；完整模型用于筛选/选择。隐藏时暂停测量并保留已挂载条目，24条阈值两侧使用相同DOM父层与条目key，编辑实例不因切页/阈值切换卸载。媒体/输入控件保留自身按键；编辑、菜单、焦点与定位目标保留，条目用绝对top，不形成transform包含块。
- 页面滚动锁只由lib/pageScrollLock计数管理；图片/附件预览优先接收Esc，父弹窗不跟着关闭。

### 数据读侧状态与全局失效（261228）

- **读流三态**：资源、历史快照、未引用文件、缺正文/缺小记、回收站等异步读流统一用 `hooks/useAsyncResource`（单流独立的请求版本、loading / loaded / error / reload）。未返回的计数显示「…」，失败显示持久错误与重试，不显示 0 或空态；key 变化回到初始值并作废旧请求。
- **全局失效**：主进程对资源/历史/回收站等写通道、同步完成、定时历史清理与回收站自动过期广播 `library-changed`（可带 `resourcesOnly`）；App 单点 `bumpWorkspaceRevision()`，常驻面板订阅 `useSettledWorkspaceRevision()`（150ms 合并）后重读自己的 IPC，不做全应用缓存。
- **写后刷新**：本机恢复/清理/彻底删除后显式刷新相关流的全部读流；历史恢复前先 flush 该文档未保存编辑（失败中止），恢复后重读历史/未引用文件/当前版本并更新缓存与同步基线。
- **迁移范围**：只把确有竞态或假空态 bug 的读流迁入该原语；不引入全局状态库，不改存储格式与同步协议。

## 图片加载口径（261116）

- **正文 = 原图**：Lake 内核/编辑器正文、只读正文 viewer（`NoteDocPreview`，回收站/历史/属性内联预览）保持原图，不加 `?w=`。
- **其他展示用小图 = 资源服务缩略档**：属性附件网格、资源页预览、回收站孤儿图片预览、AI 选图器、小记卡片/标签详情、多维表卡片等，统一走 `localAssetHttpUrl` + `withAssetWidth` + `withAssetAccessToken`，档位由 `assetThumbWidthForCss(容器 CSS 宽)` 从 128/256/512/1024 中选；缩略失败只回落原图一次，再失败显示明确占位（不无限重试）。
- **大图预览 = 原图**：图片 Lightbox 保持原图（或既有「先档位、后原图」两段式）。
- **属性弹窗附件/历史版本默认收起**：收起态不渲染网格/列表、不构造缩略 URL、不发 IPC；标题摘要常显。
