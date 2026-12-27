/**
 * 移动端 CSS 层基线围栏（P0 · 261012 立项）
 *
 * 与桌面 src/styles/cssLayers.test.ts 同构、**两端各自一份**（移动端样式不许共享桌面设计系统）：
 *   · 每个移动端 CSS 文件的「声明数 / 重复(选择器,属性)组数」都不得**超过**基线；
 *   · 减少（清理）随时允许 —— 那正是重构的方向；
 *   · 新文件必须登记进 FILES + BASELINE，否则测试直接失败（防止"漏 import / 野样式文件"）。
 *
 * 基线数字 = 261012 P0 用本文件 scan() 的实测值。改完样式跑一次：
 *   MOBILE_LAYERS_REPORT=1 npx vitest run src/mobile/mobileLayers.test.ts
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, "..");
const REPORT = !!process.env.MOBILE_LAYERS_REPORT;

/** 移动端自有样式文件（P0 起必须全部登记；新增文件同步登记）。 */
const FILES = [
  // P1（261012）：移动端自有令牌/皮肤层（入口 index.css 只做层序声明 + @import，0 声明）
  "mobile/theme/index.css",
  "mobile/theme/base.css", // 非令牌基础规则（关键帧 / 阅读态字号 / 焦点环）
  "mobile/theme/tokens.css", // 主题无关令牌（几何/动效/层级/字体 + 移动端自有度量）
  "mobile/theme/light.css", // 浅色取值
  "mobile/theme/dark.css",
  "mobile/theme/chat.css", // 261116 清爽（浅色）：与桌面同名主题的表面覆盖（几何不动） // 深色取值
  "mobile/kit.css", // P2：移动端自有原语库 mb-*（唯一来源）
  "mobile/topChrome.css", // 261117：顶部 Chrome 契约层（data-edge/data-size 派生 --mb-chrome-*；docs/MOBILE-TOP-CHROME-REFACTOR.md）
  "mobile/ui/nodeIcon.css", // 节点图标与选择器；不共享桌面UI样式
  "mobile/floating.css", // P3：浮层原语 mb-sheet / mb-actionsheet / mb-toast / mb-menusheet（P3 接线）
  "mobile/pad/pad.css", // 261102：平板外壳（更宽的移动端外壳 + 悬浮/可固定的目录与大纲；判据 pad/formFactor.ts）
  "mobile/features.css", // P6：图片 Lightbox / 附件预览的移动端外观（结构类名共享）
  "mobile/quick-notes.css", // P6b：小记编辑器宿主与预览（自桌面 quick-notes.css 抽取移动端子集）
  "mobile/mobile.css", // 外壳（首页/工作区/设置/抽屉/toast/小记）
  "mobile/brand-launch.css", // 261020：14A Paper Finch 启动动画（移动端）
  "mobile/editor-dark.css", // 编辑器深色组件边界修复（取值 P1 起归 theme/dark.css）
  "mobile/editor/editor-dock.css", // 底部 dock + 面板
  "mobile/ink/inkPad.mobile.css", // 手写板移动端布局
  "mobile/ink/inkPad.shared.css", // 手写板两端共享的结构类名，移动端独立复制
  "mobile/editor/edit-surface-kernel.css", // 261014 P2：编辑面里「内核按视口/按桌面写死的几何」的唯一收口（doc/note 共用）
  "mobile/editor/mobile-find.css", // 261016：移动端文档内查找条（容器 + 命中高亮 ::highlight），控件复用 kit 的 .mb-input/.mb-iconbtn
  "mobile/usheet/usheet-chrome.css", // 261021：表格 Yuque 式 chrome（40px 工具条 / 21px 公式栏 / 锚定卡片 / 32px 底栏 / 阅读态 5 项）；旧底部 dock 路线已覆盖
  "mobile/ai/ai.css", // 261023：AI 全屏功能页（布局 + 对话流 + Markdown）；控件复用 kit/floating 原语
  "mobile/diary/diary.css", // 261109：日记页（只补月分组小标题；行/卡/页头全部复用 kit 与设置页原语）
  "mobile/ui/monthCalendar.css", // 261110：月历格子原语（多维表日期 Sheet / 日历视图 / 日记「按日期新建」共用一份视觉）
  "mobile/bitable/mobileBitable.css", // 261030：多维表 P0（视图页签 / 表单填写 / 卡片布局 / 只读详情 / 视图配置）；令牌取值，无字面量
  "mobile/board/board.css", // 261103 task-4：移动端画板（Drawnix）编辑态工具条几何；vendor >720px 的竖向轨被遗留 translateY(-50%) 顶出视口，这里夹回可视区（≤720px 横轨保持 vendor 原样）
  "mobile/notebook/notePaneSkeleton.css", // 261119 F-E：表格/多维表/手写板首开的同构骨架几何（填充复用 .mb-skel；对拍护栏 notePaneSkeleton.geometry.test.ts）
  "mobile/settings/skinPackUi.css", // 261227：皮肤管理 Sheet 专用版式（仅随 MobileSkinPackSheet 懒加载，不进入口 CSS）
];

/** 基线（只允许变小）。261012 P0 实测。 */
// v2 柔光纸面（261107）：本期一次性新增形态（非覆盖回涨），dupGroups 全部未涨：
// · theme +10/+13/+33 = v2 令牌（dark 另含 OLED 纯黑档覆盖）（画布/光晕/玻璃/动态主色/阴影/动效/标题字号；light 与 dark 各一套）
// · kit +25 = 设置分组卡/图标块/当前值/空态容器/开关动效等原语
// · floating +8 = Sheet 玻璃头 + 顶角 28 + 菜单/动作面板/Toast 阴影
// · mobile.css +55 = 外壳光场/顶栏透明与 is-scrolled/折叠标题/tab/卡片化/胶囊玻璃/设置大标题
// · editor-dock +2 = 浮动玻璃 dock（含 -webkit- 前缀）
const BASELINE: Record<string, { decls: number; dupGroups: number }> = {
  "mobile/settings/skinPackUi.css": { decls: 137, dupGroups: 0 }, // 261227：皮肤管理 Sheet 专用版式（随 MobileSkinPackSheet 懒加载，不进入口 CSS；全为新增形态，无重复组）；+5 = .mb-skinpacks 内容根容器（display/flex/gap/min-width/padding），补 Sheet body 横向 0 内距的页边距。
  "mobile/topChrome.css": { decls: 10, dupGroups: 0 }, // 261117 新文件：Top Chrome 契约（方案 B · docs/MOBILE-TOP-CHROME-REFACTOR.md）——内容高/inset 分离 + data-edge 映射（viewport/overlay ⇒ 消费安全区一次；nested/sheet ⇒ 0）+ iOS 喂值口子注释；护栏 topChromeContract.test.ts
  "mobile/theme/index.css": { decls: 0, dupGroups: 0 },
  "mobile/theme/base.css": { decls: 15, dupGroups: 0 }, // 261213 清透材质：+12 = prefers-reduced-transparency 下把 canvas/glass/shadow/blur 令牌回退实色（原 v2 平涂时代不需要这套降级）。
  "mobile/theme/tokens.css": { decls: 217, dupGroups: 0 }, // 261125 审计 T-02（只降）：221 → 217（−4）= 删全仓零引用的 v2 动效令牌 --mb-dur-fast/mid/page + --mb-ease（动效一律走 --mobile-*）。 // 261116 AI 面 DeepSeek 化（用户点单）：+5 = 对话面几何令牌（气泡 78% / 气泡 22 圆角 / 输入卡 24 圆角 / 头像 24 / 助手正文行高 1.7）；与桌面同名同义，移动端自有取值。 // 261110：+12 = 设置菜单 12 个语义色 token（settingsMenu 不再写死 hex；值与原 color 一致）。 // 261103 六批 A1：+2 = --mobile-left-safe-area / --mobile-right-safe-area（横屏刘海左右安全区，env 与原生 inset 取 max；竖屏为 0 ⇒ 规则无副作用） // 261103：+1 = --mobile-capsule-drop（悬浮胶囊向下微调量，手机/平板共用；只改一个数就能调高低）。 // 261030：+1 = --mb-reader-pad（阅读面左右内距 20：文档正文 / 记录详情；用户报「文档左右边界非常贴边」）——新增令牌非覆盖。 // 261024：+3 = 加密文本插入面板图标的浅色调色板（--lake-locked-text-icon-* 底框/描边/锁色；几何在 lockedTextIcon.tsx；合法新增非覆盖） // 261023：+1 = --mobile-z-page（AI 全屏页层序） // 261021：+1 = --mb-usheet-card-shadow（表格锚定卡片阴影） // 261020：−8 = 删除 --lake-node-icon-* 八档浅渐变（旧线性图标的底板已整体删除，令牌随之退场）；261019：+1 = --mobile-sheet-bar-h（表格页 Univer 底部工具条实测高度 36px，胶囊让位用）. // 261017 Q3：+3 = 选中态语义令牌（--lake-bg-selected / --lake-fg-selected / --lake-bg-selected-hover；与桌面同口径）  |  261016 B2：+8 = 收编 mobile.css 的颜色字面量（知识库 6 档装饰调色板 --mb-nb-accent-1..6 / 纸卡投影 --mb-shadow-paper / 遮罩前景 --mb-on-scrim），**取值原样搬入、逐字节不变**（合法新增，非覆盖回涨）。此前 261015：+10 节点八档渐变、图形尺度、目录表情字号；171，移动端独立令牌
  "mobile/ui/nodeIcon.css": { decls: 82, dupGroups: 0 }, // 261227 组件统一第二批：86 → 82（−4）= 删 .mb-node-picker__empty 专属内距/字号/颜色，空态改用 EmptyState(inset)。 // 261020：101 → 86（−15）= 删掉旧 40 图标/色板/类型页签（−29），再加回容器的「表情符号｜图标」两页签 + 6 列插画网格（+14）；最终只剩表情页与插画网格
  "mobile/theme/chat.css": { decls: 17, dupGroups: 0 }, // 261116：清爽（浅色）= 16 条表面/边界覆盖
  "mobile/theme/light.css": { decls: 92, dupGroups: 0 }, // 261227：+12 = 状态标签卡（内核 label）六色背景/文字令牌，快路径不加载内核也能画。 // 261217：+2 = --lake-cloud-upload / --lake-cloud-download 云图标方向色； // 261213：+2 = --mb-canvas-glow-2 与 --mb-sheen（清透材质第二光晕 + 玻璃顶高光）。 // 261120 启动白底：+1 = --lake-bg-launch（Paper Finch 动画那一层铺白，与原生 splash 同色） // 261104 验收：撤回导航染色，删除该令牌。 // 261030：+1 = --lake-quick-tag-bg（小记标签浅灰绿实底；用户点单「标签要有点着重」，对齐语雀 App。新增语义令牌非覆盖） // P7b：-22 = 删掉已无人消费的 --b3-* 过渡桥接（261013 中途为"复用内核表情面板"加过 3 条内核 token 桥，用户改为**微信样式**后已撤回）
  "mobile/theme/dark.css": { decls: 167, dupGroups: 0 }, // 261227：+12 = 状态标签卡（内核 label）六色深色调色板令牌。 // 261217：+2 = --lake-cloud-upload / --lake-cloud-download 深色云图标方向色； // 261213：+2 = --mb-canvas-glow-2 与 --mb-sheen（清透材质第二光晕 + 玻璃顶高光）。 // 261120 启动底：+2 = --lake-bg-launch（深色 #000000 / 深灰档 #2e3236，对称白底） // 261104 验收：导航恢复原色，删除该令牌。 // 261030：+1 = --lake-quick-tag-bg 深色重绘（同浅色那条；合法新增非覆盖） // 261024：+3 = 加密文本插入面板图标的深色重绘（同组 --lake-locked-text-icon-*；合法新增非覆盖） // +41 编辑器深色桥迁入 → P7b -22 删 --b3-* 过渡桥接
  // 标签与多维表共用一条选项分隔线（边框、内距）。
  "mobile/kit.css": { decls: 688, dupGroups: 1 }, // 261227 组件统一第二批：声明数不变；.mb-input--multiline 拆出 --code 修饰（代码/JSON 继续等宽小字，表单多行继承正文），.mb-iconbtn 描边收归原语并删重复 display。 // 261227 M-02：+1 = prefers-reduced-motion 关闭 .mb-chevron/.mb-switch__knob 的 transform 过渡（新增无障碍登记，非覆盖叠层）。 // 261218：+5 = .mb-input 占位色 1（input/textarea 两个选择器算 1 条扫描）+ .mb-segment flex:0 0 auto 1 + .mb-segment__item 单行不折行（flex/white-space）2；// 261218：+6 声明 = 小记预览待办框对齐内核样式（同桌面 kit.css）；同批前一次勾号 mask 重画净 −5 ⇒ 最终 +1。 // 261216：+5，AI 历史按钮复位与独立小记卡分隔线归入原语，移除 feature 侧同量覆盖。 // 261213：+1 = .mb-glass 的 background-image: var(--mb-sheen)（玻璃顶高光统一由 mb-glass 原语提供）。 // 261125 审计 D-03（按职责归并，合法抬高接收方）：670 → 673（+3）= 开态原语（dock/工具钮「命令生效/展开」三件套唯一来源，4 个点名调用点 + med-toggle.med-open 同语义变体）；来源 editor-dock.css −9、usheet-chrome.css −6（五份逐字拷贝收成一份，净 −12）；usheet 两个 :active 带 :not() 防按下态被 hover 底压掉（kit 先加载）。护栏 = 本文件「开态三件套单一来源」用例。 // 261119 触控档收口批：663 → 670（+7 实测）= .mb-segment__item 类内 ::after 纵向扩区（position:relative + content/position/inset 共 4）+ kit 自绘 checkbox/radio 命中扩区 3（勾号/圆点挪 ::before、::after inset:-14.5px 0 只纵向到 44；对账护栏 tapAreaContract）。 // 261119 按钮边界审计 B-7：+4 = 36 紧凑档（.mb-btn--sm / .mb-iconbtn--compact）补 ::after 纵向扩区（position:relative + ::after 的 content/position/inset；照 .mb-chip 先例只纵向 36→44、横向不动防相邻命中区互叠）——兑现 MOBILE-DESIGN「视觉36、有效命中44」，新增扩区非覆盖叠层；对账护栏 tapAreaContract.test.ts。 // 261117：+8 = .mb-tap 命中盒工具类（44 Rule）——AGENTS/DESIGN 约定的「小图标钮凑 44 命中」机制此前注释引用但规则缺失（树行动作 28×28 实际裸奔）；实现为 ::after 扩展命中区，视觉不变。 // 261116 A1：+1 decl = .mb-set-item--field .mb-set-item__ctl 加 flex-wrap:wrap（多控件 Field 行不溢出卡片；单控件行视觉不变，见 docs/mobile/SETTINGS-LAYOUT-AUDIT.md §5）。 // 261116 收口：+1 decl / +1 dupGroup = 空态入场的 reduced-motion 关闭从 mobile.css 收回原语自有文件（primitives.test 基线 = 0，外壳层改 .mb-* 判红）；该 dupGroup 与 mobile.css 既有 reduced-motion 名单同一登记模式（同选择器同属性改 none）。 // 261116 移动端加载动效 B/C：+9 = 空态入场 .mb-empty--enter（1）+ 便携包导入分阶段指示（.mb-import-steps 3 / __seg 4 / .is-done 1）；新增原语非覆盖叠层。 // 261115 A04：+15 = .mb-tip / .mb-tip--wide（原生 title → 自绘气泡的移动端自有表面；颜色复用既有 --lake-tooltip-* 中性令牌，不新增语义令牌；属新增原语非覆盖叠层。实测 640；旧基线 626 比旧实测高 1，本次按实测收紧） // 261110 按钮模型（本批）：611 → 626（+15）= L2 outlined 2 条替代 --settings 2 条（净 0）+ L4b link 2 + focus-visible 2 + is-selected 4 + L5 危险两形态（--danger 红框 2 / 按下 1 / --danger-text 1；旧 --danger 只有字色 1）+ ghost 显式化 2 + secondary 显式字色 1；**几何值全未变**（44/36、页内距 16），属桌面同模型的**原语能力补齐**，不是业务层叠覆盖。 // 261110 收口：608 → 611（+3）= .mb-chip 支持行内压缩/省略（min-width:0 + max-width: var(--mb-chip-max, 100%)）... (line truncated to 2000 chars)
  // 最后一条 = 浅色窗底转白后，白卡落在白底上会消失 ⇒ 分组边界改由 1px 细线承担（见 MOBILE-DESIGN「The White Rule」）。
  "mobile/pad/pad.css": { decls: 157, dupGroups: 0 }, // 261110 收尾 8：−1 decl = 删首页 .mobile-home-tabs 的平板限宽兜底（两个重复成员 + 整条规则），首页 tab 行已不存在。    // 261103 六批 A4：−10 = 删页签内小 ×（.pad-tab__x 两条规则），关闭动作改顶栏 44×44 按钮（A1 的 +2 已计入：.pad-tree/.pad-outline 横屏让位）。 // 261102 十四批：口径改「平板 = 更宽的移动端外壳」——删内核工具栏命中 40×40 / 收起键盘浮钮 / .pad-nb / .mobile-scroll 与 .mobile-doc-body 的让位覆盖（胶囊与 dock 回到手机语义）；新增「固定（停靠）」两栏（.pad-tree--pinned/.pad-outline--pinned + .pad-main--docked）、知识库加宽（.nb-shelf/.nb-list 1080 + 书架列自动填充）、画布吃满（.lake-editor/.lake-editor-mount height:100%）。实测 169（P1 面板常驻 164 + P2 A4 从 mobile.css 整体迁入平板通用几何 5 条；data-form-factor 规则现在只存在于本文件）
  "mobile/floating.css": { decls: 336, dupGroups: 0 }, // 261227 M-02：+2 = prefers-reduced-motion 下 .mb-sheet 保留 opacity 淡入并关闭 transform 过渡，.mb-menusheet/.mb-menusheet__submenu 关闭 transform 过渡（原 257 行重复块并入，新增无障碍登记声明）。 // 261209 下滑手感（M2 遮罩跟手）：+1 = .mb-scrim 的 opacity: calc(1 - var(--mb-sheet-drag, 0))—— 拖动进度由 useSwipeDownDismiss 写在 scrim 与 sheet 的共同祖先上，松手清变量；入场动画 mb-fade-in 语义不变。 // 261205 A 方案（用户点单：同步气泡悬停/长按看明细、可手动关、自动关）：+11 = .mb-toast 补 flex-wrap 1 + .mb-toast__detail 明细行（margin/padding/边线/字色/字号/行高/pre-line 7）+ 悬停·钉住显隐 1 + 关闭钮常驻（改条件不增）；明细默认隐藏、:hover 与 .is-detail 打开。  // 261120 文档引用 Sheet（用户点单「接入移动端原语」）：+2 = 搜索条与文档列表间距 + 列表行标题吃满宽度（弹层 .mb-sheet / 行 .mb-row / 输入 .mb-input 全部复用既有原语，无第二套外观）。 // 261119 按钮边界审计 B-3/B-11：+2 = body/foot 安全区叠账收成一份（.mb-sheet:has(> .mb-sheet__foot) .mb-sheet__body 底内距退回纯间距，安全区只由 foot 消费一次；无 foot 的 Sheet 保持 16/20+safe）+ .mb-sheet__foot 允许 flex-wrap（B-11：长文案/动态字号不再横溢出）。 // 261119（跳变审计 F-G，lead 授权本条顺带）：+1 = .mb-menusheet__submenu 补 padding-top: var(--mb-chrome-inset-top)（整屏子菜单按 topChrome overlay 表面消费顶部安全区一次；此前 top:0 直贴状态栏，下钻菜单启用即压系统时钟）。 // 261117：+1 = .mb-sheet--tall（记录面板等长表单的默认更高 Sheet 变体，配合头部拖拽调高） // 261110：+4 = Sheet 固定半屏（height: 50dvh + 一条 transform 过渡）+ 拖动态禁过渡 + reduced-motion 兜底。 // 261110：+4 = Sheet 头部原语变薄（56→44、上内距 8→4、标题 18→16；外加头部内关闭钮 40/18 两条），所有 Sheet 一起生效。   // 261106 task-94：+3 = .mb-tree-list（批量移动目录树内部滚动：max-height/overflow-y/overscroll），属新增交互形态非覆盖叠层。 // 261105：+1 = 确认框标题字重，提升标题与后果说明的层级。 // 261030：+5 = .mb-sheet__title 补溢出省略（长表名进 Sheet 标题时不许把关闭按钮挤出）；+6 = .mb-sheet__foot（Sheet 底栏唯一来源：左右页内距 + 底部安全区 + 发丝线；四个 bitable 面板原先各写一套 padding）。 // 261014：+34 = 首页「＋」的新建面板 .mb-create*（组标题 + 4 列图标格子；表面仍用 .mb-sheet，不新造弹层） // P3 建库 → 收尾 -1（删掉未使用的 .mb-sheet--tall）→ 261013 A -5（.mb-sheet__empty 并入 .mb-empty--inset）
  "mobile/features.css": { decls: 177, dupGroups: 1 }, // 261227 M-08：+3 decl / +1 dup = ImageLightbox 内联过渡迁到移动端令牌规则 + 放大态禁过渡 + reduced-motion 关闭（共用同一选择器属性）。 // 261124 图片预览长按菜单（移动外观副本 4 组规则） dupGroups: 0 }, // 261117 集成：+1 = reduced-motion 名单补 lightbox/附件预览淡入（theme-motion 流移交项，含名单的文件不在其范围） // 261016：+10 = 补 LakeEditor 出错态 .editor-error（C4-5 护栏查出移动端此前**无规则** ⇒ 内核加载失败时是裸元素；现在按移动端令牌补齐，属**新增样式非覆盖**）。// P6：图片 Lightbox（57→触屏版）+ 附件预览（82→触屏版）
  "mobile/quick-notes.css": { decls: 309, dupGroups: 1 }, // 261227 组件统一第二批：313 → 309（−4）= 删 .qn-tag-sheet__empty 专属样式，三处空态改用 EmptyState(inset)。 // 261227：+35 = 行内日期/表情/状态标签卡（date 10 + label 13 + 6 色配色 12）。 // 261218：+6 = 列表项内联媒体（261218 方案 A）：.quick-note-preview-image +height:auto 1 + .quick-note-preview-item-body 5（display/flex-direction/gap/min-width/flex）；实测 278，基线从 289 收紧到实测。 // 261205 用户点单（打标签面板三改）：+12 声明 = .qn-tag-sheet 默认高度拉高（min-height 新增 + max-height 改值）+ .qn-tag-sheet__search-toggle 收起态切换钮（10 条：flex/间距/内距/边框/圆角/底色/字色/字体/字号）；搜索/新建行默认收起、不弹键盘。  // 261119 F-B/F-C/F-H（小记列表卡预览恒定槽位）：+8 声明 = .qn-preview-slot 夹持/排版 3 + 内容盒块间距 3 + 位移过渡 1 + reduced-motion 瞬切 1；+1 重复组 = prefers-reduced-motion 里同名同属性 transition:none（本文件既有无障碍登记模式，同 .mb-skel）。 // 261110 收口：−1 = 删掉 4 条跨所有权覆盖（.qn-filter-bar > .mb-chip / .mb-chip.is-on .qn-num / .qn-filter-sheet__chips 的 .mb-chip 与 .mb-empty），改用原语变量 --mb-chip-max + .qn-num 单类跟随色，基线收紧。      // 261110 筛选收口：头部变薄改到原语层后，本文件删掉调用方覆盖（-3），只剩版式 7 条。   // 261110 A+B 收口：改用 kit 原语（.mb-chip/.mb-chip-row/.mb-btn--ghost/.mb-row/.mb-empty），本文件只留版式 7 条 —— 比自造组件版（314）净减 43，旧 .qn-tag-filter-bar 仍供 DocListSheet 使用。 // 261107 v2：+1 = 小记预览标题显式取 --lake-text-1（压内核未分层的 h1..h6 黑字，深色/纯黑可读）。 // 261106 task-76：+12 = 标签详情里的小记卡限高（.tag-quick-card 3 + ::after 6 + is-expanded 2 + is-expanded::after 1；复用同一份 .quick-note-preview，属新增页面交互形态非覆盖叠层）。 // 261105 P2-D：+1 = 筛选条 chip 命中盒 min-height: var(--mb-tap-min)(44)（可点按控件，触屏下限；卡内展示型标签仍 28）。 // 261105：+14 = 移动端标签管理行；+9 = 拖拽排序（提示/把手/拖动中/行前·行后落点线；复用 qn-tag-sheet 骨架，属新增交互形态非覆盖）。 // 261030：−1（净）= 小记标签改实底（去掉 .qn-tag 的 0.5px 边 / is-selected 的 border-color）后补回 border:0（.qn-tag 也用在 button 上，移动端无全局 button reset）；此前账面 256 已偏松，按实测收紧 // 261020：+112 = 小记标签（卡片 chip / 写作区标签行 / 筛选条 / 添加标签底部面板；候选集合从有效小记派生） // 261014 查漏补缺：−9 = 删掉移动端永不命中的桌面外壳规则 `.quick-note-composer .quick-note-editor`（含 `.lake-editor-mount` 那条） // 261014：+1 = 内核 note 版式 `min-height:40vh` 收口；+7 = 把内核按**视口**定高的容器链钉在宿主高度上（`.lake-editor-mount/.ne-editor/.ne-editor-body/.ne-editor-wrap/.ne-editor-wrap-content`）+ 解除内核按视口写的 `max-height`（详见 LAKEX-CONTRACT §5.37②） // 261013：+55 ... (line truncated to 2000 chars)
  // dupGroups 3 → 4：新增的 .mobile-route-layer 在 prefers-reduced-motion 里写 transition:none（与主块同名同属性成一组）——
  // 这是本文件既有的无障碍登记模式（.mb-skel / .mobile-htab 同样处理），不是多层覆盖。
  // dupGroups 4 → 6：新增 .mobile-topbar / .doc-pane--fresh .mobile-doc-body 在 prefers-reduced-motion 里关过渡/动画，
  // 与主块同名同属性各成一组（本文件既有的无障碍登记模式，同 .mb-skel）。
  "mobile/diary/diary.css": { decls: 4, dupGroups: 0 }, // 261110：9 → 4（删 .diary-write-today 的 5 条 —— 主按钮进「今日卡」行内 .mb-btn--sm，不再需要外层排布）；261109 新文件：月分组小标题 4 条。新增页面形态，不是覆盖叠层；页头/列表/空态复用 kit 与设置页原语。
  // 云按钮使用既有待上传状态色。
  "mobile/mobile.css": { decls: 1492, dupGroups: 5 }, // 261227 第二批合并：样式动作 5/6/8 实测 1541 → 1494（−47）叠加动效 M-01/M-05 的 −2 decl（顶栏布局属性过渡及 reduced-motion 同名条目）⇒ 1492；dupGroups 6 → 5（去掉 .mobile-topbar 的同名 transition 组）。 / // 261217：+8 = 回收站 tab 计数（.mobile-trash-tab-count 6 + 选中色 2；不改 mb-segment 原语）； // 261217：+10 = 回收站「云端已删除（仅本地）」徽标改 mini pill 标签（+9 声明，align-self 原 1 条改值）+ AI 嵌入页 composer 去双份底距（+1）；复用既有令牌，无重复覆盖。 // 261216：回收站标签与树枝、云图标上传/下载方向；新增控件样式，无重复覆盖。 // 261215：+3 = 同步顶部进度条（.mb-sync-progress / 文本 / 原生 progress 条）+ 首次同步合并方式 Sheet 紧凑高度与文案；新增形态非覆盖叠层；声明数按扫描器实测。 // 261124 长标题不再把预览层撑宽：+2 = .mobile-topbar-title 的 min-width:0 与 .mobile-settings-preview .mobile-document 的 min-width:0（两层 flex min-width:auto 连锁：实测 562 视口下预览页被标题撑到 2027、标题 1883、「恢复」x=1955 出屏）—— 回收站小记预览用 previewText 当标题触发。 // 261120「已收起」笔记本分组（用户点单）：+5 = .home-collapsed 分割（上 0.5px 发丝线 + 段间距）+ .home-section__count 计数（tabular-nums）；书架/列表共用、默认收起。 // 261119 触控档收口批：1487 → 1491（+4 实测）= .toolbar__icon 补类内 ::after 纵向扩区（position + 3）；.mobile-bottom-bar__item 的 min-width 40px → var(--mb-tap-min) 是取值变化不计声明（下限对齐 44 档、下限从不生效 ⇒ 实机几何不变）。dupGroups 7 → 6 按实测收紧（HEAD 实测即 6，旧基线偏松、与本批无关）。 // 261119 F-E/F-F 批：+1 = .mobile-settings-preview 入场动画（keyframes 不计声明；reduced-motion 名单登记并入既有 animation:none 名单行 ⇒ 声明数不变）。 // 261117 Top Chrome 契约（方案 B）：−5 = 首页顶栏 height/margin-top 由契约派生（−2+1）、.mobile-page-head 删本地 padding-top（−1）、删死规则 .side-panel .mobile-page-head（−1）；顶部几何全部改走 topChrome.css 契约变量（数值等价）。 // 261116：−1 = 空态入场 reduced-motion 那条迁回 mobile/kit.css（原语自有文件）。 // 261114：+1 = .mobile-tab-pane[hidden]（关闭的首页空间整页隐藏；display:flex 会压过 UA 的 [hidden]）。   // 261112 R2 域归位（04 P1-1）：−196 = 多维表只读/编辑态 + 画板只读/空态 + 编辑 dock 按压反馈原样迁到各自 feature 文件（只搬不写；四文件声明总数守恒 2883）。 // 261111：−1 = 删 .qn-card:active 整卡缩放（点卡内 checkbox 会连带整卡 scale → 抖一下；与桌面 eb526bf7 同口径，卡片内可交互时不做整卡缩放）。 // 261111 小记全屏写作卡（本任务）：1682 → 1679（−3 decl）/ dupGroups 8 → 7 = 删 .mobile-scroll--with-dock（1）+ capture 120ms 淡入 3 条（含 reduced-motion 同名组 −1 组）+ 旧浮卡容器 .mobile-qn-composer-wrap（5）− 新增全屏容器 .mobile-qn-screen（5）：卡片去圆角/阴影/边框、底部内距改 dock 占位（同行改值不增声明）。同一写作路径的重构，非覆盖叠层。 // 261111：+10 = 底部 Dock 选中胶囊（item 加 position/isolation 2 + ::before 的 content/position/inset/z-index/... (line truncated to 2000 chars)
  // dupGroups 2 → 3：新增的 .mb-skel 在 prefers-reduced-motion 名单里关掉 animation，与主块同名同属性成一组 ——
  // 这是本文件既有的无障碍登记模式（.mobile-htab 等同样处理），不是多层覆盖。
  "mobile/brand-launch.css": { decls: 20, dupGroups: 2 },   // 261020 新文件：启动覆盖层/标记/动画/静态兜底；2 个重复组 = prefers-reduced-motion 对 anim/poster 的 display 切换
  "mobile/editor-dark.css": { decls: 13, dupGroups: 0 }, // P1：取值迁 theme/dark.css（54 → 13，只留组件级边界修）
  "mobile/editor/editor-dock.css": { decls: 295, dupGroups: 0 }, // 261125 审计 D-03（来源侧下调）：304 → 295（−9）= .med-btn.med-active / .med-f-btn.med-f-on / .med-btn.med-toggle.med-open 的开态三件套收进 kit.css 开态原语（med-open 只留胶囊圆角）。 // 261123 撤销/重做回到首屏（用户报「更多后边的撤销/重做没有了」）：300 → 304（+4 净）= .med-btn 宽改「flex 0 1 49px 上限 + min-width 36 地板」（删对主轴无效的死声明 width −1、加 position:relative 与 min-width +2）+ .med-btn::after 纵向命中扩区 +3（收缩后视觉 36<44，照 .med-f-btn 口径只纵向补、横向不动防互叠；tapAreaContract 对账过）——窄屏 8 枚按钮收进首屏，宽屏 49 不变。 // 261120 链接编辑搬进底部浮窗（LinkEditorSheet）：305 → 308（data-link-kb 让位几何）后又 **308 → 300（−8，按实测收紧）** = 删 .med-f-card.med-f-link 两条（−5）与 data-link-kb 两条规则（−3）——面板里不再有内联输入行，让位几何整段作废。 // 261119 触控档收口批：297 → 305（+8 实测）= .med-f-btn / .med-f-sw 各补类内纵向扩区（position 1 + ::after 3，×2）：.med-f-btn 兑现 MOBILE-DESIGN 261015 回例（40 → 44）；.med-f-sw 斜线挪 ::before、扩区走 ::after（「无填充」格 overflow:hidden 需裁斜线 ⇒ 该格扩区被裁，一格特例注释在场）。 // 261112 R2 域归位：+1 = 从 mobile.css 迁入 .med-*:active 按压反馈（transform；与既有 :active 底色规则不同属性）；同时按实测收紧 298 → 297。 // 261104 五次收口：297 → 298（+1）= 分栏气泡三个选项之间加 0.5px 竖分隔（用户：一眼看出是 3 个块）。 // 261104 四次收口：294 → 297（+3）= 分栏气泡的透明背板 .med-chooser-backdrop（position/inset/z-index；替代 window pointerdown 监听，守 dockPanelFocusGuard）。 // 261104 三次收口：280 → 294（+14）= 分栏选择改锚定气泡（.med-chooser-pop 容器 10 含 pointer-events + 按钮 4）；panel 内联行删除。 // 261104 三次收口：280 → 293（+13）= 分栏选择改锚定气泡（.med-chooser-pop 容器 9 + 按钮 4 等），panel 内联行删除；属新增交互形态非覆盖叠层。 // 261104 二次收口：265 → 280（+15）= 字号/行高共用 ValueStepper（.med-f-size 两条 → .med-f-step 7 条：容器/按钮/标签/值 等）——同一交互一套几何，属**新增交互形态**非覆盖叠层。 // 261104：259 → 265（+6 净）= 字号从「Aa」面板底部一行 8 钮改为「− 当前 +」步进器（用户批准，搬进「更多」面板与行高同组）：删 .med-f-sizes 两条（−3），新增 .med-fsize 宽 132（+1）与 .med-fsize__value（+8）；属**新增交互形态**（修 Aa 面板 354px > 312px 的裁切），不是覆盖叠层。 // 261103 六批 A1：+4 = 工具栏 padding-left/right + 面板内容 padding-left/right（横屏刘海让位） // 261019(八)：+1 = 收起过渡期面板内容保持可见时不再接受点击（.med-panel[data-closing="1"]）。 // 261017 撤销后端：`.med-btn:disabled` 置灰 +2（255 → 257）。261015：「＋」= 方块网格（两组 8+10 × 4 列、组间 16、方块 52、浅灰底）；「Aa」面板压缩上下间距（行距 8→6、卡内距 3→2、条目 4... (line truncated to 2000 chars)
  // 261102 v3（用户点单：颜色/笔宽收菜单 + 全局预览悬浮）76 → 97，全部是**新增交互形态**，不是覆盖叠层：
  //   ① +21 = 色板/笔宽两个悬浮面板（12 条：absolute 在坞上方 8 + 卡面/边/阴影/圆角/横排/内距）
  //      + 全局预览改悬浮覆盖（9 条：absolute/z-index 1/导航下方 top/左右 8/45dvh 内部滚动/卡面/去流内 margin）；
  //   ② −1 = 删掉旧的「预览条 margin-top 让位」流内规则（改悬浮后不再把画布往下推）；
  //   ③ +1 = 悬浮面共用选择器并入 preview。
  "mobile/ink/inkPad.mobile.css": { decls: 187, dupGroups: 0 }, // 261108 前：+5 = 页码不再换行（新增页后导航变窄）。+4 = 移动端导航新增「新建页」后的密度收口（内部 gap:0、分隔 margin:0、缩放值 40）与只读画布 touch-action:pan-y 左右滑动翻页（纯视图）；属修复交互不是覆盖叠层。 // 261104 二十六批四轮：+25 = 页签在移动端的入口/表单样式（入口 has-tab 高亮 1 + Sheet 内表单容器/标签/输入/动作/两按钮 ~22），属新增交互形态 // 261104 二十五批：+29 = 背景来源与纸张同一行（.ink-bg-source 容器 5 + 按钮 8 + ::after 4 + :active 1）+ v4 文字块/贴图浮层控件的移动端命中盒（文字 ±/删除 4、贴图删除 4、两个缩放手柄 2）；属新增交互形态非覆盖。 // 261103 task-8：+5 = 色板改 2 行 × 7 网格（display:grid / grid-template-columns / justify-content / gap / overflow-x；复用 .ink-color 44 盒，触达不变）；仅排布变化，非新增浮层。 // 261102 task-17（用户截图：工具行太稀 + ＋被裁）：120→122 = +1 = 坞内工具行 gap:0；+1 = 坞内分隔 margin:0（8×44+4×1+内距4=360 ⇒ 412 不横滑；按钮盒仍 44）。 // 261102 task-16（「插入」入口从全局预览移到工具坞）：118→120 = −10（删掉预览面板里的导入行容器 5 + 按钮 5）+12（坞上方「插入」菜单：纵向布局 flex-direction/align-items/justify-content/gap/padding/overflow-x 6 + 菜单行按钮 justify-content/gap/min-width/padding/color/font-size 6）；属入口搬家的新增交互形态非覆盖。 // 261102 T2-B PDF 导入：110→118 = +8 = 预览面板导入行加 flex-wrap/gap（2）+ PDF 进度横幅（display/align/justify/gap 4）+ 横幅里的取消按钮（min-width/padding 2）；属新增交互形态非覆盖。 // 261102 v2 图片页（T1）：102→110 = +8 = 全局预览面板里的「导入图片」行（容器 display/justify-content/padding 3 + 按钮 gap/min-width/padding/color/font-size 5）；属新增交互形态非覆盖。 // 261102 v3 收口：99→102 = +1 = 悬浮条尺寸变量（--ink-mobile-nav-h / --ink-mobile-dock-h）+1 = 画布上下内距（纸面在悬浮条之间居中）+1 = 编辑态底部内距；属新增交互形态非覆盖叠层。（上一轮 +2 = 色板极窄屏兜底 overflow-x）
  "mobile/ink/inkPad.shared.css": { decls: 259, dupGroups: 0 }, // 261104 二十五批：188 → 259（+71）= 按桌面补齐 v4 页内文字块/贴图 9 组（.ink-text-editor / .ink-text-controls / .ink-text-size / .ink-text-remove / .ink-text-resize / .ink-image-remove / .ink-image-resize / .ink-page-thumb__note / .ink-text-controls.is-selected）；此前漏同步 ⇒ 移动端文字框退化成默认 textarea。副本漂移由 src/mobile/ink/inkSharedCssParity.test.ts 钉死（类名集合必须与桌面一致）。
  "mobile/editor/mobile-find.css": { decls: 21, dupGroups: 0 }, // 261218：+1 = .mb-find__field 的 width:auto（查找输入改回 .mb-input 外壳后保持 flex 伸缩）。 // 261119 F-A：查找条改覆盖式（+5 = position/top/left/right/z-index，.mb-find 出流、锚 .mobile-workspace-body 顶部、层序 --mobile-z-topbar）——开/关不再推动正文几何。 // 261016：新文件 = 查找条容器（6）+ 计数（6）+ ::highlight 命中/当前命中（3）
  // 261020 P1 新文件（表格 chrome）；基线按实测回填（只许降）
  // 261115 A25：+2 = 两处图标 mask 补标准 mask 属性（保留 -webkit- 前缀做老 WebView 兜底）。
  "mobile/usheet/usheet-chrome.css": { decls: 360, dupGroups: 0 }, // 261215 样式统一：609 → 360（−249）= dock/面板改用文档 med-toolbar/med-btn/med-panel/med-font-panel/med-f-* 原语，删表格自绘的 dock/按钮/面板/T 面板/色板/列表/插入块 CSS；只留宿主 marker、键盘别名、筛选开关、状态小注、子面板返回。 // 261125 审计 D-03（来源侧下调）：615 → 609（−6）= .mb-usheet-dock__btn.is-open / .mb-usheet-fbtn.is-on 的开态三件套收进 kit.css 开态原语；两个 :active 加 :not()（改选择器不计声明）。 // 261119 触控档收口批：595 → 615（+20 实测）= 40 档三件（bar__cell / ccolor / fbtn）共用一条 +2px 纵向扩区规则（3）+ icons__btn（32→44，±6 吃满行内距）/ popcard__row（34→44）/ topbar__btn（36→44）各自扩区（各 4）+ .mb-usheet-bar 的 overflow:hidden 圆角裁切改首/末格自带圆角（−1 +4，否则格子扩区被裁；渲染逐像素不变）。 // 261104：+61 = 手写签名浮层（.mb-usheet-sign* 31 声明）+ 只读表单视图（.mb-usheet-form* 29 声明）+ 浮层打开时抬高表格宿主层序 1 条——移动端表格新增交互形态，表面复用 .mb-sheet / .mb-btn 原语，不是覆盖层叠加；仅新增声明，其它文件基线未动。 // 261103 task-3：−10 = 删自绘光标 .mb-usheet-caret（规则 9 声明 + 关键帧 1）——原生 canvas 自己画 caret（设备实测两个光标），基线收紧。// 261102 十四批：−3 = 删平板「只读常驻 dock」两条规则（dock position:static + spacer height:0，共 3 声明）；表格恢复手机语义。 // 261025 清理：删自绘公式栏 + fx 面板 CSS，接收原生公式栏/只读条/caret；573→543。单一来源。 // 261024 A 批（对齐钉钉）：468→496（去掉 dock 重复的 ✓ 后 −8） = T 面板分组标题 + 浅灰 chip + 字号步进 + 40 方块色板 + 列表行图标/46 行高 + 面板白底 + dock ✓；dup 4→0 = 旧的 fboard/fsw/fcolors 重复组随重写删除（只降）。 // 261024：467→468 = 色板「当前背景色」反显环（.mb-usheet-fsw.is-on）；455→467 = 面板底部渐隐提示（::after 10 声明 + [data-scrollable] 1）+ 末块列表去 8px 尾巴（1）；列表行高 46→40、面板内距为取值变化不计声明。 // 261023 v5：302→401 = 顶部工作表行 + 公式栏 + dock + 面板（新增交互形态，用户定稿）；dup 0→4 为同一批交互态的同名属性，接受。// 261022 晚：+52 = 两行工具条（行容器 / 次行分隔线）+ 文字格式一级标签 T + T 卡（四个开关 / 8 色圆点）+ 底栏十字高亮开关——属**新增交互形态**（用户点单：两行、常用外置、T 二级展开、十字高亮移到缩放左侧），不是覆盖叠层 // 261021 P4-2：+29 = 二级选择器两种形态（圆点色板 12 / 图标行 17），语雀同款且与 SheetMenuBody 单一来源 // 261021 P4：+5 = 一级「小数位」按钮（语雀 toolbar-decimal-inc：文字 .00 + 小加号；min-width / gap / 字号 / 行高 / 字距）——属新增一级工具项，不是覆盖叠层 // 261021：工具条 40 / 锚定卡片 / ⋯ 七行图标 / 底栏 32 / 阅读态 5 项（替换旧 dock 路线）
  "mobile/ai/ai.css": { decls: 417, dupGroups: 1 }, // 261216：共用 Markdown、分支编辑、回复状态与多行输入。
  "mobile/ui/monthCalendar.css": { decls: 39, dupGroups: 0 }, // 261110 新文件：月历格子原语（来源 = 多维表日期 Sheet 的 .mbt-calendar-* / .mbt-date-*，改名收编进 ui/；多维表与日记共用一份视觉 ⇒ 不是第二套日历，也不进首屏 CSS）。
  "mobile/bitable/mobileBitable.css": { decls: 1080, dupGroups: 0 }, // 261227 组件统一第二批：实测 1104 → 1080（−24；基线 1122 → 1080）= 删 .mbt-form-input/.mbt-form-textarea 外观与选项布局（16+2）+ .mbt-form-empty / .mbt-vcfg-empty（4+4）；输入改走 kit 的 .mb-input 外壳，空态改走 EmptyState。 // 261119 触控档收口批：1109 → 1122（+13 实测）= .mbt-cell-btn（±5 = td 内距上限）/ .mbt-stepper__btn（34→44）/ (.mbt-add-row__btn,.mbt-load-more)（36→44）三组类内扩区（position + ::after 共 12）+ td.mbt-add-row 放开溢出裁剪 1（否则钮的扩区被 td 裁掉；data 格的省略裁剪不动）。 // 261119（task-3/5 + 跳变审计 F-D）：1097 → 1109（+12 实测）= ①视图切换几何同源收口（壳层只剩安全区 + 头部 .mbt-header 自管 --mb-page-pad + 网格/卡片/看板/画册/日历/通知条/独立加载更多 各自补 --mb-page-pad；删 .mbt-is-form 两条视图态覆盖 −2、旧安全区长写并回单条规则 −2，净 +8）②多选态同槽换装 .mbt-headslot 三条（+3）③选项色点改可点按钮 + 选项选色板槽（.mbt-feditor__swatch 补 reset + .mbt-feditor__optwrap，+3）④记录详情页顶栏消费 --mb-chrome-inset-top / 正文并入 --mb-page-pad（改既有声明 0 增）。 // 261117 审计修复：+3 = 值溢出 +N 徽标（.mbt-value-more，网格长值截断看不出「还有更多」）。 // 261117：+28 = 单选/多选折叠式选择器（.mbt-select 6 条规则）——记录面板选择交互重做（用户点单二稿「项移动」：默认收起只显示已选、左对齐拉满、选中项移到上方已选区/候选区只留未选中不重复、新建选项跳字段编辑器），新增交互形态非覆盖叠层。 // 261112 R2 域归位（04 P1-1）：+173 = 从 mobile.css 迁入多维表只读/编辑态规则（.mobile-bitable/.mbt-readonly/.mbt-grid/.mbt-cell-*/.mbt-field-add* 等；只搬不写，选择器与特异性不变）。 // 261110：939 → 893（−46）= 月历头/星期行/42 格/日号/打点/日期面板头 收编为共享原语 ui/monthCalendar.css（改名搬家，不是新增第二套）。   // 261105 P1：943 → 957（+14 实测）= 视图长按拖拽排序的拖拽态与落点线（.mbt-viewrow.is-dragging 2 + is-drop-before/after 两条容器规则 2 + 两条伪元素落点线各 3 = 8 + 拖拽中禁原生纵向手势的 .mbt-viewlist-rows.is-dragging 2；伪元素画线不改行几何）；属**新增交互形态**非覆盖叠层。 // 261103 六批：928 → 943（+15 实测）= 只读「视图状态」chip（.mbt-viewstate-chip 13 声明 + 按下态 1）+ 同期六批 A1 横屏安全区内距（2）；属**新增交互形态/安全区修复**，不是覆盖叠层。四批：921 → 928 = 头部改两行（.mbt-header 纵向列 + row1/row2 容器）；三批：896 → 921 = 三行压一行 + 统计行头部/统计行
  "mobile/notebook/notePaneSkeleton.css": { decls: 23, dupGroups: 0 }, // 261119 F-E 新文件：重依赖正文首开骨架（满幅盒 / 头部两行 / 网格行框 / 纸面，尺寸与真实查看器同源）
  "mobile/board/board.css": { decls: 42, dupGroups: 0 }, // 261112 R2 域归位（04 P1-1）：+22 = 从 mobile.css 迁入画板只读查看器/空态规则（.mobile-board-viewer/.mobile-board-shell/.mobile-board-empty/.mobile-board-loading；只搬不写）。 // 261103 六批 A1：+1 = >720px 竖向轨 left 计入左安全区（横屏刘海）。 // 261103 task-9：+10 = 工具项里的隐藏 radio 改成视觉隐藏（label position:relative + input 绝对定位 1px 透明：9 声明），修「图标被 input 挤右 15px / 卡片被撑宽」的左右错位——属**修复几何**，不是覆盖叠层（task-5 的应用侧平移开关已被 261103 二轮定稿否决并删除） // 261224 移动端适配：+4 = 恢复 .zoom-toolbar（display/top/right 三条 + ≤720 编辑态 top:74 一条）—— 261222/261223 新增的「手形工具 / 实际尺寸 / 自适应」都 portal 在该栏，移动端原被 .drawnix--mobile 隐藏；属移动端修复，不是叠层
  "mobile/editor/edit-surface-kernel.css": { decls: 86, dupGroups: 0 }, // 261225：+4 = 移动端编辑态代码块高度拖拽把手 24px 触屏命中区（height/touch-action 根 2 + trigger top/touch-action 2；display/bottom 由内核 .ne-card-resizer 自带，不写 !important；桌面 editor.css 的旧隐藏块对应删除；交互/本地存储见 codeblockHeightResize.ts）。 // 261119（移动端禁拖拽缩放，用户裁决）：142 → 82（−60 实测）= .lake-media-resize-box/--handle 把手族整族删除（把手盒/边缘长条/角点/值泡 + body.lake-media-resizing 共 −60 decl；把手规则删除 ⇒ 基线只降）；视频布局投影（--lake-video-max-width / data-video-align 消费规则，正文媒体卡按持久化宽度渲染的通道）与内核 .ne-ui-image-resizer* 隐藏（禁拖拽缩放的 CSS 兜底）保留；JS 侧挂载闸门 = mediaCardResize（body.lake-mobile 短路），护栏 mediaCardResize.test「移动端平台闸门」组 + videoCardFit.test。 // 261119：+2 = 书签卡封面两级皆败静默隐藏的**移动端镜像**（.lake-bookmark-cover-failed display:none + 兄弟 body 间距归零；桌面本体在 styles/feature.css，移动样式层不加载桌面 CSS ⇒ 镜像一份，parity 断言见 bookmarkCoverFallbackGuard.test）。 // 261117：+24 = 媒体缩放把手重构（把手盒 + 边缘/角点分型 + 内核 resizer 接管隐藏，44px 触屏命中区）；此前 +36 = ⑦ Lakex 视频完成态移动端自适应与边缘拖拽手柄；取消高度二次封顶。 // 261114：+13 = ⑥ 文本绘图卡（text-to-diagram）移动端自适应（工具栏换行/tools 换行/select 限宽/上下分栏/编辑面板 50% 与预览自适应）；桌面左右分栏在 370px 卡里撑破右边缘。 // 261114：+21 = ⑤ 文档内嵌画板卡（Drawnix）工具条固定为卡内左侧竖向轨（4 条选择器：容器 8 + stack 3 + tool-icon 1 + input 视觉隐藏 9）；因移动端无 @layer、依赖包 `.drawnix .draw-toolbar` 与内核同特异性且后加载，卡内创建栏会被切成卡顶横轨并被裁（用户图1）；属**修复几何的新增**，不是覆盖叠层。 // 261014 P2：把散在 mobile.css（doc 侧）/ quick-notes.css（note 侧）的内核几何收口**合成一份**（doc/note 共用 data-mb-edit-host 契约） // 261013：+1 = 表情面板分类条在 dock 里拉满面板边（当时口径：9 个分类 ≈45.8px、一屏放得下不横滚；261014 已改「一屏 8 格 + 横滑 + 钉住的动作键」，见 kit.css）
};

/** 扫描 src/mobile 下所有 CSS，确保没有「未登记的野样式文件」。 */
function listMobileCss(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listMobileCss(p, out);
    else if (e.name.endsWith(".css")) out.push(path.relative(SRC, p).split(path.sep).join("/"));
  }
  return out.sort();
}

/** 极简 CSS 扫描器（与桌面 cssLayers 同一口径，两端各自持有一份）。 */
function scan(css: string): { decls: number; dupGroups: number; emptyRules: number; emptyAtRules: number } {
  const props = new Map<string, number>();
  let decls = 0;
  let emptyRules = 0;
  let emptyAtRules = 0;
  const n = css.length;
  const skipWs = (j: number) => {
    while (j < n && /\s/.test(css[j])) j++;
    return j;
  };
  const findBlockEnd = (braceIdx: number) => {
    let depth = 0;
    let j = braceIdx;
    for (; j < n; j++) {
      const c = css[j];
      if (c === "/" && css[j + 1] === "*") {
        j = css.indexOf("*/", j + 2);
        if (j < 0) return n;
        j++;
        continue;
      }
      if (c === '"' || c === "'") {
        const q = c;
        j++;
        while (j < n && css[j] !== q) {
          if (css[j] === "\\") j++;
          j++;
        }
        continue;
      }
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) return j;
      }
    }
    return n;
  };
  const walk = (from: number, to: number) => {
    let j = skipWs(from);
    while (j < to && j < n) {
      if (css[j] === "/" && css[j + 1] === "*") {
        j = skipWs(css.indexOf("*/", j + 2) + 2);
        continue;
      }
      const brace = css.indexOf("{", j);
      if (brace < 0 || brace > to) break;
      const head = css.slice(j, brace).trim();
      const end = findBlockEnd(brace);
      if (head.startsWith("@")) {
        if (!/^@(keyframes|-webkit-keyframes|font-face|page|property|charset|import|namespace|layer)\b/i.test(head)) {
          const body = css.slice(brace + 1, end);
          if (/^@(media|supports|starting-style|container|layer)\b/i.test(head) && !body.includes("{") && !body.includes(":") && !body.includes("/*")) emptyAtRules++;
          walk(brace + 1, end);
        }
      } else {
        const body = css.slice(brace + 1, end);
        let declarationsInRule = 0;
        for (const raw of body.split(";")) {
          const line = raw.trim();
          const k = line.indexOf(":");
          if (k <= 0 || line.startsWith("@") || line.includes("{")) continue;
          const prop = line.slice(0, k).trim();
          if (!prop || prop.startsWith("//")) continue;
          decls++;
          declarationsInRule++;
          const key = head.replace(/\s+/g, " ") + "||" + prop;
          props.set(key, (props.get(key) || 0) + 1);
        }
        if (!declarationsInRule && !body.includes("{")) emptyRules++;
      }
      j = skipWs(end + 1);
    }
  };
  walk(0, n);
  let dupGroups = 0;
  for (const count of props.values()) if (count > 1) dupGroups++;
  return { decls, dupGroups, emptyRules, emptyAtRules };
}

describe("移动端 CSS 层围栏（P0）", () => {
  it("每个移动端样式文件的声明数与重复(选择器,属性)组数都不超过基线", () => {
    const grew: string[] = [];
    for (const rel of FILES) {
      const got = scan(readFileSync(path.join(SRC, rel), "utf8"));
      const base = BASELINE[rel] ?? { decls: 0, dupGroups: 0 };
      if (got.decls > base.decls) grew.push(rel + ": 声明数 " + base.decls + " -> " + got.decls);
      if (got.dupGroups > base.dupGroups) grew.push(rel + ": 重复组 " + base.dupGroups + " -> " + got.dupGroups);
    }
    if (REPORT) {
      for (const rel of FILES) console.log(rel, JSON.stringify(scan(readFileSync(path.join(SRC, rel), "utf8"))));
    }
    expect(
      grew,
      "以下移动端样式文件新增了「多层覆盖」或未登记的新文件（请收敛到一处来源，或把基线调小）：\n  " +
        grew.join("\n  ")
    ).toEqual([]);
  });

  it("每个文件都必须登记进 FILES + BASELINE（防止野样式文件漏 import）", () => {
    const missing = FILES.filter((rel) => !(rel in BASELINE));
    expect(missing, "以下文件没有基线：\n  " + missing.join("\n  ")).toEqual([]);
    const unregistered = listMobileCss(path.join(SRC, "mobile")).filter((rel) => !FILES.includes(rel));
    expect(
      unregistered,
      "src/mobile 下有未登记的样式文件（新文件必须登记 FILES + BASELINE，且必须由使用它的组件 import）：\n  " +
        unregistered.join("\n  ")
    ).toEqual([]);
  });

  it("移动端 CSS 不得再出现会作用于 JSX 的桌面类名选择器（ln-/b3-/fn__/config-）", () => {
    // 261013 立的护栏：P2–P5 把 JSX 迁到 mb-* 之后，mobile.css 里还留着一批挂在 .ln-row 上的规则
    // （拖拽落点线 / 真机 touch-action / 标签页卡片）——它们**永不命中**，缺陷就是这么静默丢的。
    // 口径：只查**选择器里**出现这四类前缀；注释与变量名不算（--ln-indent 已删）。
    const bad: string[] = [];
    for (const rel of FILES) {
      const css = readFileSync(path.join(SRC, rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const rule of css.split("}")) {
        const brace = rule.indexOf("{");
        if (brace < 0) continue;
        const head = rule.slice(0, brace);
        if (/(^|[\s,>+~(])\.(?:ln-|b3-|fn__|config-)/.test(head)) bad.push(rel + " :: " + head.trim().replace(/\s+/g, " ").slice(0, 90));
      }
    }
    expect(bad, "以下选择器挂在桌面类名上，而移动端 JSX 只用 mb-* ⇒ 永不命中（要么删掉，要么回接到 mb-*）：\n  " + bad.join("\n  ")).toEqual([]);
  });

  it("开态三件套单一来源 = mobile kit 开态原语（261125 审计 D-03）", () => {
    // 表格 dock 与 T 面板已复用文档的 .med-btn/.med-f-btn 开态类（261215 样式统一），
    // 因此全仓只剩 editor-dock.css 的这三处调用点；usheet 专用开态选择器已删除。
    const RING = "box-shadow: inset 0 0 0 1px var(--lake-accent-tint)";
    const kit = readFileSync(path.join(SRC, "mobile/kit.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(kit, "开态原语（含 3 个点名调用点）不在 mobile/kit.css").toMatch(
      /\.med-btn\.med-active,\s*\.med-f-btn\.med-f-on,\s*\.med-btn\.med-toggle\.med-open\s*\{[^}]*color: var\(--lake-accent-text\);[^}]*background: var\(--lake-accent-tint\);[^}]*box-shadow: inset 0 0 0 1px var\(--lake-accent-tint\);/,
    );
    for (const rel of ["mobile/editor/editor-dock.css", "mobile/usheet/usheet-chrome.css"]) {
      const css = readFileSync(path.join(SRC, rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(css.includes(RING), rel + " 还自带开态三件套（应只留状态类与自己的差异几何）").toBe(false);
    }
  });

  it("没有留下「空壳规则」（选择器 { }）——清完声明必须连壳一起删", () => {
    const shells: string[] = [];
    for (const rel of FILES) {
      const { emptyRules, emptyAtRules } = scan(readFileSync(path.join(SRC, rel), "utf8"));
      if (emptyRules) shells.push(rel + ": 空规则 " + emptyRules + " 条");
      if (emptyAtRules) shells.push(rel + ": 空 @media/@supports 块 " + emptyAtRules + " 个");
    }
    expect(shells, "以下文件留下空壳规则：\n  " + shells.join("\n  ")).toEqual([]);
  });
});
