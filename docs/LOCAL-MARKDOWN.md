# 本地 Markdown 编辑器（261228；261229 切换 Milkdown Crepe / 对齐 Lakex 工具栏与块句柄）

> 入口：左侧活动轨的「本地文件」独立空间（默认排在「日记」之后，可在轨内拖动排序）。
> 只在桌面端本机文件系统可用时显示（`hostCapabilities().localFileSystem`）；不影响 Lake 笔记、标签、同步、历史、搜索或回收站。
> 当前分支：`feat/local-md-milkdown`（基于 `feat/local-md-editor`，改动未提交；本轮不做 md ⇄ Lakex 转换）。

## 定位

- 纯本地 Markdown 阅读/编辑器：打开本地目录或单个 `.md` 文件，**原地编辑、保存**，不复制文件；文件本身是唯一真相。
- 渲染态用 **Milkdown Crepe 7.28.1**（ProseMirror + remark，MIT），源码模式保留 CodeMirror 6；打开 `preserveSource`：未编辑的块按原文逐字节回写，只重写真正改动的块。
- **与笔记能力隔离**：不写入笔记数据库、不做 S3 同步、不创建或读取历史快照、不进搜索索引/回收站。依赖边界守卫：`src/features/localMarkdown/boundary.test.ts`（不得 import 笔记存储/S3/历史模块；`@milkdown/*` 只在 `localMarkdown` 功能内引用）。
- 「打开文件」的临时列表只是登记文件引用（打开记录存到 `userData/local-markdown.json`）；移除记录不删磁盘文件。**唯一新增写入**是粘贴/拖入图片时在授权根下创建 `assets/`。

## 界面与交互

- 独立空间页：左侧本地 Markdown 侧栏（复用文档目录栏样式：`.sidebar-toolbar-row` 工具行 + `.note-list.tree-list` + `.tree-row`/`.tree-chevron`/`.tree-row-icon`/`.note-row-copy`/`.tree-row-actions`/`.tree-children`），右侧编辑器；顶部保留应用级工作区菜单与搜索。
- 侧栏**多目录**：每个已打开目录 = 一个可折叠笔记本根（`type-notebook` 行，支持展开/收起、悬停「移除目录（不删文件）」与「新建 Markdown 文件」、子目录 + 新建）；目录内文件夹/文件沿用同一套树行（子目录默认收起）。顶部工具行 = 「本地文件」+ 刷新/全部收起；其下单独一行两个等宽大按钮「打开目录」（追加目录）「打开文件」；**不设顶层「新建」**（新建只在目录/子目录行的 + 上，存储位置明确）。
- **临时文件**：作为**默认且一直存在、固定置底**的可折叠笔记本根（`type-notebook`，带计数与「打开文件」动作）；即使没有打开任何目录或没有任何临时文件也始终显示在全部目录根之后（没有目录时它就是唯一根）。文件行悬停可移除记录（不删磁盘文件）。默认展开。
- 多标签直接复用文档空间的 `TabStrip`（同一套标签视觉、切换器、拖拽排序、右键关闭族；不提供钉住）：点击目录文件、在「打开文件」中多选或「新建」都会追加标签（已打开只激活）；切换/关闭当前标签前自动保存，保存失败/冲突则中止；关闭后切到相邻标签，全部关闭回空态。
- 渲染 / 源码一键切换（默认渲染，偏好记本地 localStorage）。切换前用 `getContent()` 抓当前草稿，重新挂载编辑器，不丢未保存内容。
- 手动保存：保存按钮或 `Cmd/Ctrl+S`；切换标签/文件、切换目录、从临时列表移除当前文件前自动保存；外部修改冲突时提供「重新载入（放弃本地修改）」/「覆盖磁盘版本」，不静默覆盖；保存失败（如文件被外部删除）提供「放弃修改并关闭」出口。
- 退出保护：`beforeunload` 纳入本地 Markdown 脏状态；退出前先保存，保存成功等 dirty 清空后自动续退；外部冲突留在窗口；其它保存失败按既有退出闸口径允许丢弃（不卡死退出）。
- 首次进入才挂载，之后 keep-alive：点其它空间只是隐藏，目录、当前文件与未保存编辑仍在；隐藏态不响应 `⌘S`/`⌘⇧M`；本空间活动时挂起主应用壳层快捷键与空间快捷键，避免 `⌘1–6`、`⌘K` 等被壳层抢走。**进入空间不自动弹目录选择框**（没有目录时由用户点「打开目录」或「打开文件」）。
- 保存状态以「编辑器当前内容 vs 已保存内容」实时比对（`savedContentRef`）：Crepe 的 `markdownUpdated` 有 200ms 防抖，保存后晚到的回调不会把「已保存」重新标成「未保存」；内容回退到已保存值时也恢复干净状态。
- 渲染态工具栏与块句柄：顶部栏、选区浮栏和块菜单都按 Lakex 样式自绘（`.ne-ui-toolbar*` 类 + Lakex 图标 sprite + `--lake-*` 令牌）；块句柄在块左侧悬停出现，点击/右键开块菜单，拖动可重排，空段落显示 `+` 直接插入。

## 编辑器架构

- **渲染态**：`LocalMarkdownEditor.tsx` 创建 `Crepe`（`preserveSource: true`、`theme: "frame"`、中文 locale；TopBar / Toolbar 关（自绘）；Cursor 开（`virtual: false`，只用于拖拽落点线与 gapcursor）；Mermaid / AI / MDX 关；ImageBlock + Placeholder 配置；`BlockEdit` 保留但其句柄 UI 被 `configureLocalMdBlockHandle` 覆盖）。`getContent()` = `restoreObsidianSource(crepe.getMarkdown())`。
- **源码态**：`SourceMarkdownEditor.tsx` = CodeMirror 6（Markdown 语法高亮、撤销重做、搜索交给浏览器）；`theme.ts` 的 CodeMirror 主题参考 MDnotes v0.4.3（MIT），保留署名与许可。
- **Obsidian 文本语法**（`obsidianSyntax.ts`）：`[[目标]]` / `[[目标|别名]]` / `![[嵌入]]`、`==高亮==` 与 Obsidian 原生六色 `==🔴/🟠/🟡/🟢/🔵/🟣…==`；保存前定向还原被序列化器转义的 `[[…]]` 与 Callout 行首 `\[!`。高亮内部按纯文本渲染（不嵌套 Markdown）。
- **行内格式**（`inlineFormatMarks.ts`）：文字颜色 `<span style="color:#rrggbb">`、字号 `<span style="font-size:18px">`、下划线 `<u>`、上标 `<sup>`、下标 `<sub>`；字号只接受整数 px（8–96，工具栏用 Lakex 12–48 档位；默认 15px 不写标签），`em/rem/%`、非整数 px、`<font size>` 等保留原始 HTML 不转 mark；兼容解析 `<font color>`、`<span style="background-color">`、`<mark style="background-color">` 与 `rgb()/rgba()`/命名色；颜色/字号白名单校验，非法值不写。默认键位 `Mod-u`（下划线）、`Mod-.`（上标）、`Mod-Shift-.`（下标）。
- **高亮块 / Callout**（`calloutBlock.ts`）：Obsidian `> [!type] 标题` → ProseMirror `callout` 节点；13 种内置类型及别名、自定义类型、折叠标记 `+/-`、嵌套；类型徽标是 ProseMirror decoration（不进正文）；编辑过的 Callout 以 canonical 形式写回（标题与正文间 `>` 空行），未编辑块由 preserveSource 原样保留。
- **工具栏**：`LocalMarkdownToolbar.tsx` 自绘顶部栏 + 选区浮栏（含动态反显的文字色/高亮图标）；`editorToolbar.ts` 提供状态读取、Lakex 同序命令、字号档位、格式刷与清除格式；`lakexToolbarIcons.ts` 是从 `vendor/lakex-doc-react/src/components/lakex/icon.tsx` 抽取的 50 个 SVG symbol（`md-` 前缀、幂等注入隐藏 sprite），图标节点结构与 Lakex 的 `.ne-icon` 一致；`insertMenuData.ts` 是 `+` 面板 Lakex 搜索卡片数据 + 块菜单「在下方添加」紧凑数据的单一来源。
- **块句柄**：`LocalMarkdownBlockHandle.tsx` 覆盖 Crepe BlockEdit 的 `blockSpec` 视图（保留 `@milkdown/plugin-block` 的 BlockProvider 拖拽/选区/slash 菜单），自绘悬停句柄与 React 块菜单；`blockHandleOps.ts` 用单次 ProseMirror 事务实现转化为 / 创建副本 / 删除 / 在下方添加 / 空块 `+`。
- **样式**：`crepe-vendor.css` 用本地 CSS `@import ... layer(vendor)` 引入启用的 Crepe 叶子样式（含 `block-edit`、`gapcursor`；避免 JS import CSS 被包进 `@layer vendor` 后内部 `@import` 失效）；`localMarkdown.css` 做 `--lake-*` 映射、Lakex 工具栏/块菜单/句柄样式与工作区样式；本空间不加载 Lakex 内核，`lakex-default-theme` 作用域内把 `--lakex-editor-*` 映射到 `--lake-*`。
- **依赖**：`@milkdown/crepe@7.28.1`、`@milkdown/kit@7.28.1` 在 **devDependencies** 精确锁定（渲染层依赖，不进主进程运行时依赖）；Crepe 内部使用 Vue 3 运行时（已由打包器一并打入懒加载 chunk，无需另配 Vue）。

## Lakex 对齐的工具栏与块句柄

### 顶部工具栏

顺序与 Lakex 文档工具栏一致：`+` | 撤销 重做 格式刷 清除格式 | 正文/标题▾ 字号▾ 加粗 斜体 删除线 下划线 更多文本样式▾ | 文字颜色 高亮 | 无序列表 有序列表 | 待办列表 链接 引用 分割线。按钮复用 Lakex 的 `.ne-ui-toolbar*` 类、`.ne-icon` 节点和图标；`+` 按钮激活/悬停为浅主题色底（`--lake-accent-tint`）。

- **`+` 插入面板（Lakex SearchCardMenu 同构）**：搜索框（自动聚焦；按中文/拼音/英文/Lakex 旧助记如 `bg`、`yy`、`glk`、`dmk`、`gs` 过滤，支持 `/bg` 前缀；无结果显示「暂无匹配的搜索结果」）→ 最近使用（localStorage 记最近 3 项，初始为空不显示）→ 基础（两列：图片、表格）/ 布局和样式（引用、分割线、高亮块›）/ 程序员（代码块、公式）。条目为 36px Lakex `-light` 彩色卡片图标 + 标题 + 描述 + 右侧真实 Markdown 语法提示（`![]()`、`| --- |`、`>`、`---`、`> [!note]`、```` ``` ````、`$$`）；高亮块二级列表含 13 种 Callout 类型（当前类型带对勾与语义色、提供「移除高亮块」），返回按钮 / Esc 回到搜索根。键盘 `↑↓` 移动、`Enter` 插入；悬停与键盘选中用同一套高亮。frontmatter 内全部禁用。
  **只保留 Markdown 能落盘的 7 项**；Lakex 面板里的画板 / 数据表 / 日历 / 附件 / 本地音视频 / 分栏 / 折叠块 / 思维导图 / 文本绘图 / 第三方服务 / 小工具均不出现。面板实现 `LocalMarkdownInsertPanel.tsx`，分组/搜索/最近使用数据在 `insertMenuData.ts`；块菜单「在下方添加」仍用同文件的紧凑 `QUICK_INSERT_ITEMS` / `INSERT_GROUPS`（quiet-md 小图标网格，与 `+` 面板互不影响）。
- **字号**：顶部栏位于「正文/标题」与「加粗」之间，选区浮栏位于「格式」与「加粗」之间；档位与 Lakex 字体大小插件一致：`12 / 13 / 14 / 15 / 16 / 19 / 22 / 24 / 29 / 32 / 40 / 48px`，默认 `15px`（选中它 = 清除行内字号，恢复正文/标题自身字号）。落盘 `<span style="font-size:22px">…</span>`（整数 px 8–96；外部合法的非档位 px 会反显为当前值，非法/非 px 不写）；与文字色/下划线/粗体独立嵌套（颜色在外、字号居中、下划线/粗体在内），格式刷会复制字号，清除格式一并清掉。Obsidian 阅读视图可识别该内联 HTML（官方支持 sanitized `<span style="…">`），Live Preview 对 HTML 支持有限、可能显示标签。
- **更多文本样式▾**：上标、下标、行内代码（Lakex 把这三项收进 mixedTextStyle 下拉）。
- **文字颜色**：改用应用统一选色盘（`components/ui/ColorPalette.tsx`：70 色实色板 × 7 行 + 最近使用 5 色 + 自定义「更多颜色」+ 默认颜色），落盘仍是 `<span style="color:#rrggbb">…</span>`；最近使用按入口分桶存 `lake.bitable.recent-colors.local-markdown-text-color`。之前只有 Lakex 快捷行 5 色（灰/红/琥珀/绿/蓝）；`LOCAL_MD_TEXT_COLORS` 仍作为 A 按钮「直接应用/回退上次用色」的默认基色。
- **高亮**：保持 Obsidian 原生六色 `==🔴/🟠/🟡/🟢/🔵/🟣…==` + 默认高亮/清除（不写任意 hex 底色）；色板改为**实际高亮底色色块**（红/橙/黄/绿/蓝/紫/默认），不再用与实际渲染色不符的 emoji。正文渲染、工具栏高亮条、色板色块、默认高亮共用同一组 `--mdstudio-highlight-*` 变量（`--mdstudio-highlight-orange` 为 35% label0-bg + label1-bg 混色，默认 = `--lake-bg-selected`）。
- **反显与选中态**：文字色按钮的 A 下划线、高亮按钮的高亮条跟随当前生效色（无文字色回退上次用色；高亮默认项反显 `data-highlight="default"`）；文字色盘当前色带对勾（选色盘自带）、无颜色时默认项选中；高亮色板当前色/默认高亮带角标对勾；弹层打开时整组按钮垫浅底（Lakex 同款）；顶部栏与选区浮栏一致。保留 `inlineFormatMarks` 对旧 `<mark style>` / `<span style="background-color">` 的兼容解析（不提供工具栏入口）。
- **格式刷**：点击记录当前行内 marks（不含 link）+ 段落样式（标题级别/正文），随后在编辑区内下一次选区松开时套用；再次点击取消。**清除格式**只清行内 marks（保留标题等块级样式）。
- **未渲染项**（Markdown 不承载或 Lakex 私有）：对齐、缩进、行高、查找/替换、校对、排版、翻译、大纲、素材库、表格合并/单元格底色、Lakex 私有卡片（画板/多维表/页签/锁定文本/AI 卡片等）、分栏/折叠块。

### 选区浮动工具栏

顺序按 Lakex 浮栏去掉 AI：清除格式 | 格式▾ | 字号▾ | 加粗 斜体 删除线 下划线 | 文字颜色 高亮。格式菜单含正文、标题1–6、有序/无序/待办/引用/行内代码/链接；字号档位与顶部栏相同。浮栏用 `computeToolbarPosition` 做「上方优先、放不下翻下方」并夹在编辑区内（不压侧栏），同时避开顶部固定工具栏；滚动/缩放会按当前 DOM 选区重算，选区滚出编辑区时隐藏。点击块句柄进入 NodeSelection 时隐藏浮栏，避免与块菜单重叠。正文顶部留白 56px，首行选区上方能放得下浮栏。

### 块编辑句柄与块菜单（借鉴 quiet-md 交互逻辑）

替换了 Crepe 默认的双按钮 Vue 句柄，改为自绘 React/DOM 句柄；拖拽仍由 Milkdown `BlockProvider`/`plugin-block` 完成，未重写拖放：

- **悬停句柄**：只在顶层块左侧出现，垂直对齐块首行中线；非空块是 28×26 的六点拖柄，空段落是同尺寸的 `+`；不可用/只读场景不显示。悬停背景用 `--lake-bg-hover`，菜单打开时保持激活态。窄窗口（≤900px）隐藏句柄（避免挤占侧栏）。
- **点击 / 右键 / Enter**：打开锚定在句柄下方的 Lakex 风格菜单（Overlay + `usePopoverPosition`，`role=menu`）；再次点击句柄、Esc、外点或滚动/缩放关闭。菜单打开时把选区设为块 NodeSelection（整块高亮，顶部工具栏状态按选中块读取），关闭未执行动作时收回到邻近文字选区。
- **转化为**：12 项图标网格（正文、标题1–6、有序列表、无序列表、待办列表、代码块、引用），当前块类型高亮。单次 ProseMirror 事务完成：文本块/代码块直接改类型；列表互转保留嵌套内容；列表/引用转文本或多块时按行内片段摊平（保留行内 marks）；转为引用用 `blockquote` 包装。列表里含媒体/表格/Callout 等无法安全摊平的子块时，只提供列表互转与引用；Callout/表格/图片/分割线不显示转化网格。
- **在下方添加**：打开块菜单自带的紧凑插入视图（`QUICK_INSERT_ITEMS` 快捷文本类型 + 基础/布局/编程三组 + 高亮块类型二级；数据与 `+` 面板同在 `insertMenuData.ts`，但视觉是静默的小图标网格）；选中后在该块下方插入目标空块（标题/列表/待办/引用/代码块直接插入；图片/表格/分割线/高亮块/公式块经既有命令替换占位空段落）。
- **创建副本 / 删除**：各为单次事务（一步撤销）。删除后光标按 quiet-md 口径偏向删除处之前的文字块；只剩一块时留下空段落；删除块后不会把相邻块的未编辑原文重写。
- **空行 `+`**：空段落句柄显示 `+`，点击直接打开插入面板（标题「插入块」、无返回按钮）；文本类原地替换空段落，媒体类由既有命令替换空段落，不留空行。
- **拖拽重排**：按住句柄拖动，由 Milkdown `BlockProvider` 选中块并交给 ProseMirror drop 处理；拖拽时显示主题色落点线（`Cursor` 的 drop indicator），一次拖拽是一步撤销，取消/失焦走 BlockProvider 清理。
- **范围与取舍**：句柄只针对顶层块（Callout/引用/列表/表格内部子块随容器整体移动，不单独出柄）；不做 quiet-md 的多块选区/框选/拖拽卡片/弹簧槽位/触摸长按（GPUI 原生能力，DOM 下成本高）；不提供剪切/复制到剪贴板（用「创建副本」替代）、缩进/对齐/颜色子菜单、键盘移动块快捷键；`+`/句柄菜单外的 `/` 斜杠菜单仍由 Crepe 提供。
- **来源说明**：quiet-md 是 Rust + GPUI 项目（MIT），本轮只借鉴其块句柄/菜单交互逻辑（点击拖拽分流、转化为网格、在下方添加、空行 +、删除后光标落点、当前项激活态），未复制其代码或图标；菜单视觉与图标统一走 Lakex 工具栏体系。
- **测试护栏**：`blockHandleOps.test.ts`（32 项：转化为矩阵、副本、删除、插入、空块 `+`、顶层过滤、NodeSelection 状态读取、句柄接线）与 `blockHandle.render.test.tsx`（8 项：菜单渲染/点击/Esc）；`insertMenuData.test.ts`（5 项：只含 7 项 Markdown 工具、搜索、最近使用）与 `insertPanel.render.test.tsx`（5 项：Lakex 分组/图标、搜索空态、键盘与最近使用、高亮块二级/返回/移除、禁用态）；另有 `editorToolbar.render.test.tsx` 覆盖 Lakex 工具栏顺序与真实渲染（含 `+` 面板搜索插入与高亮块子面板写回）。

**刻意不在 Markdown 支持**（Lakex 私有或会破坏通用性）：行高/段落对齐/缩进/字体、任意背景 hex（原生 `==` 高亮只有六色；任意底色只能走 HTML，见「Obsidian 兼容性」）、表格合并/单元格底色、Lakex 私有卡片、分栏/折叠块。它们保留为后续「转换为 Lakex 正式文档」的映射问题，而不是写进 `.md`。
## Obsidian 兼容性（实测与边界）

- **Obsidian 能直接打开** Crepe 保存的 `.md`：没有私有容器格式；保存的仍是普通 Markdown + 已确认可识别的行内 HTML/高亮/Callout 语法。
- **原样保留（未编辑块）**：`[[双链]]`、`![[嵌入]]`、`==高亮==` / `==🔴…==`、`#标签`、`%%注释%%`、`^块ID`、frontmatter（含注释/复杂 YAML 结构）、任务列表、表格、公式、图片相对路径。
- **会在编辑后规范化（块级）**：
  - 编辑过的块里引用式链接会内联成 `[文字](url)`；无人使用的引用定义会被清掉。多引用保留定义时其它段落不受影响。
  - 被编辑的 Callout 写回 canonical 形式（标题与正文间 `>` 空行）；未编辑的 tight 写法保留原文。
  - 粘贴图片保存为 `![1.00](assets/xxx.png)`（Crepe 图片块带比例 alt）；Obsidian 可显示，介意 alt 可在源码模式改。
  - 颜色/字号/下划线/上下标在编辑过的块内会写成上面的 canonical HTML 形式（如 `<span style="color:#ff4d4f">`、`<span style="font-size:22px">`）。
- **显示差异（不丢原文）**：`#标签`、`%%注释%%`、`^块ID`、Dataview/Templater 字段在 WYSIWYG 里是普通文字（不执行）；`==**粗体**==` 高亮内部不解析嵌套 Markdown；Callout 折叠标记 `+/-` 只展示方向图标、不真正折叠正文。
- **任何编辑器/规范化的共同限制**：`preserveSource` 是块级保真，不是「全文逐字节不变」；官方说明极端情况下校验失败会退回整篇规范化。含大量手工排版/引用式链接的库，编辑后 git diff 可能大于预期。
- **frontmatter**：Crepe 属性表可编辑；简单 YAML 局部写回并尽量保留注释/空格；复杂 YAML 退回源码编辑。**注意**：后续 md→Lakex 导入会丢弃 frontmatter（现有管线给 warning），除非先做显式映射。
- **内联 HTML 兼容（字号 / 颜色 / 下划线等）**：`<span style="font-size:22px">…</span>`、`<span style="color:#rrggbb">…</span>`、`<mark style="background-color:#…">` 属于 Obsidian 官方支持的 sanitized HTML（[HTML content](https://help.obsidian.md/html) 明确给出 `<span style="font-family: cursive">` 示例）：**阅读视图**可识别并应用样式；**Live Preview** 对 HTML 元素支持有限，可能直接显示标签或把标签当整体，样式编辑以源码/阅读视图为准。Obsidian 文档称不解析 HTML 块内 Markdown；内联 `<span>` 包住的 `**粗体**` 在阅读视图一般仍可显示，但未做正式库批量压测。外部文件的 `font-size:1.2em` / `<font size>` 等非 px 写法本编辑器不转 mark，原样保留。
- **调色板范围（技术边界）**：文字颜色已开放应用统一 70 色实色板 + 最近使用 + 自定义色（`COLOR_BOARD_GROUPS` / `ColorPalette`），落盘为任意 hex 的 inline HTML，Obsidian 阅读视图可识别。高亮受 Obsidian 原生 `==…==` 六色约定限制，仍只开放 6 色 + 默认/清除；色块与正文实际渲染同源。任意背景色需写 `<mark style="background-color:#rrggbb">`，Obsidian 阅读视图按 HTML 识别，但不再是原生 `==` 高亮、可移植性更弱，故未作为工具栏默认入口。

## 文件与安全边界

- 主进程 `electron/localMarkdownService.ts`：只操作用系统选择框登记过的**多个**目录 id + 相对路径（`openDirectory` 同路径复用原 id，`closeDirectory(id)` 只移除登记不删文件），或显式打开的临时文件 id；`listDirectory(id)` / `createFile(id, …)` 按目录隔离。
- 目录内：仅 `.md/.markdown`；路径必须落在授权目录内（拒绝绝对路径/`..`），读写/新建/图片读取与导入都做 `realpath` 越界校验（防符号链接逃逸）；树忽略隐藏目录与 `node_modules`；符号链接不列出。
- 临时文件：直接引用原文件，不移动/不复制磁盘文件；移除临时记录不删磁盘文件。
- 写盘：同目录临时文件 + fsync + rename 原子替换；保存前用 sha256 对比，外部修改返回 conflict；保留原文件 BOM 与主导行尾（CRLF/LF），编辑器内部统一 LF；文件 >20MB 拒绝打开。
- 本地图片：读取范围限授权根（目录模式 = 目录树；临时文件 = 该文件所在目录），经 `local_md_read_asset` 读成 data URL；越界/缺失回退原 URL。http(s)/data/blob 图片原样交给浏览器（离线不保证）。
- 粘贴/拖入图片：`local_md_import_asset` 写入当前文件所在授权根的 `assets/`；仅 PNG/JPG/GIF/WebP/BMP（校验魔数）、≤20MB、重名自动 `-2` 后缀、清洗文件名、`assets` 目录 realpath 必须仍在授权根内；返回相对当前 md 的 posix 路径。
- 状态（`{ version: 2, directories[], tempFiles[] }`）只存 `userData/local-markdown.json`；没有目录/正文缓存。旧的 v1 单目录状态不做兼容迁移（重新打开目录即可）。
- IPC：`local_md_*` 共 11 个（get_state / list_directory / close_directory / open_directory_dialog / open_temp_files_dialog / create_file / remove_temp_file / read_file / write_file / read_asset / import_asset），三处接线 + Web 方法表一致；浏览器端入口因 `localFileSystem=false` 隐藏。

## 代码位置与许可

- 渲染层：`src/features/localMarkdown/`
  - `LocalMarkdownWorkspace.tsx`（工作区/标签/保存/冲突/退出保护）、`LocalMarkdownEditor.tsx`（Crepe 宿主）、`SourceMarkdownEditor.tsx`（CodeMirror 6）、`theme.ts`（源码主题）；
  - `obsidianSyntax.ts`（双链/高亮/Callout 转义还原）、`inlineFormatMarks.ts`（颜色/字号/下划线/上下标）、`calloutBlock.ts`（Callout 节点/命令/输入规则）、`markdownEditorUtils.ts`（统计/编辑变更通知闸等纯工具）、`crepe-vendor.css` / `localMarkdown.css`；
  - `LocalMarkdownToolbar.tsx`（Lakex 对齐顶部栏 + 选区浮栏 + 文字色/高亮动态反显图标；文字色复用 `components/ui/ColorPalette.tsx` 全色板，高亮色板与 `--mdstudio-highlight-*` 同源）、`LocalMarkdownInsertPanel.tsx`（Lakex SearchCardMenu 同构 `+` 面板：搜索/最近使用/分组/高亮块二级）、`LakexIcon.tsx`（`.ne-icon` 节点）、`editorToolbar.ts`（状态/命令/字号档位/格式刷/清除格式）、`lakexToolbarIcons.ts`（Lakex 图标 sprite）、`insertMenuData.ts`（`+` 面板 Lakex 卡片数据 + 最近使用 + 块菜单紧凑数据）、`LocalMarkdownBlockHandle.tsx`（自绘块句柄 + 块菜单）、`blockHandleOps.ts`（块级单事务操作）；
  - 测试：`inlineFormatMarks.test.ts`、`calloutBlock.test.ts`、`editorToolbar.render.test.tsx`、`insertMenuData.test.ts`、`insertPanel.render.test.tsx`、`blockHandleOps.test.ts`、`blockHandle.render.test.tsx`、`obsidianSyntax.test.ts`、`LocalMarkdownWorkspace.render.test.tsx`、`markdownEditorUtils.test.ts`、`boundary.test.ts`。
- 主进程：`electron/localMarkdownService.ts`、`electron/ipc/registerLocalMarkdown.ts`；共用类型 `src/core/localMarkdown.ts`。
- 入口：`DesktopActivityRail` 的「本地文件」项（`desktop/spaceNav.ts` + `lib/spaceGlyphPaths.ts`）+ `App.tsx` 的 `local-files` 空间页与 `local-files-active` 壳层；不改 Lake 标签/同步状态机。
- 许可：Milkdown（`@milkdown/crepe`、`@milkdown/kit`，MIT，Copyright (c) 2020-present Mirone）—— 见 `NOTICE`、`LICENSES/Milkdown-MIT.txt`；MDnotes v0.4.3（MIT，Copyright (c) 2026 liqiang）—— 仅源码模式 CodeMirror 主题参考，见 `NOTICE`、`LICENSES/MDnotes-MIT.txt`、`theme.ts` 文件头。
- Lakex 图标子集（`lakexToolbarIcons.ts`）从仓库已 vendored 的 `vendor/lakex-doc-react/src/components/lakex/icon.tsx` 逐字抽取，沿用既有 Lakex 分发许可与 `NOTICE`，不新增依赖、不加载内核；quiet-md 仅作交互逻辑参考（MIT），未复制其代码/图标。
- 已删除旧自研渲染层及依赖：`livePreview.ts`、`inlineStyles*`、`htmlInlineStyles*`、`formatCommands*`、`highlightColors.ts`、`FormatBar.tsx`、`parsing/`、`@mnaoumov/obsidian-markdown-parser`。

## 后续：md ⇄ Lakex 转换（规划，不在本轮实现）

- **不另写转换器**：md → Lakex 复用现有 `src/features/import/markdownImportPipeline.ts`（内核 `setDocument("text/markdown")` → `getDocument("text/lake")`，产物带 `data-lake-id`；本地图片物化为资产、远程图降级、`data:` 丢弃、frontmatter 去掉并 warning、脚注 warning 保留文本）；Lakex → md 复用 `electron/noteExport.ts`（`exportNote(..., "markdown")` 缓存 Markdown + 本地图片复制到 `images/` + `index.md`）与 `electron/batchExport.ts`（改名 `<标题>.md`）。**不要用 Crepe 序列化器另写 md→Lakex**，否则会出现两套 Markdown 方言。
- **先定义可转换 Markdown 子集**：标准 GFM、表格、任务、代码、公式、相对图片；对 frontmatter、脚注、Obsidian 扩展（`[[双链]]`、Callout、`==高亮==`、行内 HTML）、远程图、`data:` 图、Lakex 私有卡片分别列「保留 / 降级 / 丢弃 / 需映射」规则；转换前检查并展示告警，再让用户确认。
- **待定规则**：一次性转换还是持续同步（source path ↔ noteId 映射、冲突策略、覆盖方向）；导出落点（与已有文件冲突时覆盖/自动编号；图片放 `images/` 还是本地编辑器统一 `assets/`；导出后是否刷新本地树）；Lakex 导出依赖 Markdown 缓存新鲜度（须确保打开保存过或从正文重算，不默默导出旧内容）。
- 现有管线实测限制：Lakex 专有卡片（画板/手写板/多维表/Univer 表格/页签等）无法完整导出 Markdown；远程图和脚注在导入时会降级/告警。方向是**有损但透明**，不承诺无损往返。

## 验证记录（261229）

- 自动化：
  - `npx tsc --noEmit`、`npx tsc -p tsconfig.electron.json --noEmit`：0 错。
  - 定向 Vitest：`src/features/localMarkdown`（11 文件 / 275 项）+ `electron/localMarkdownService.test.ts` + `src/desktop/localFilesSpaceWiring.test.ts` + `src/hooks/useDesktopLifecycle.quit.render.test.tsx` + `electron/ipc/ipcChannelParity.test.ts` + `src/lib/vendorFocusProbe.test.ts` = **16 文件 / 303 项全过**。覆盖：目录树/创建/读写 BOM+CRLF/冲突/越界/图片读取与导入/临时文件；多标签打开/切换/新建/关闭/右键关闭其他；渲染/源码切换保留草稿；退出闸 saver 成功/冲突；保存后晚到 `onDocChange` 不重新标脏、撤销回初始内容恢复「已保存」；下划线/上下标/文字颜色/六色高亮/Callout 插入-改型-移除/撤销重做/frontmatter 禁用；字号（Lakex 12–48px 档位、默认 15px 清除、颜色/粗体/下划线嵌套、格式刷/清除格式、非 px/越界保留原样、空选区 storedMarks）；文字色 70 色全色板 + 自定义 + 最近使用；文字色/高亮动态反显图标（含默认高亮 `default` 档）、高亮六色色块与正文实际底色同源类/无 emoji、色板对勾/打开态；TopBar 真实渲染点击、字号下拉、颜色色板选中态与 `+` 面板搜索插入/高亮块子面板写回；Obsidian 语法保存还原；Lakex `+` 面板 7 项 MD 子集/搜索/最近使用/键盘导航/空态/禁用态；块句柄转化/副本/删除/插入/拖拽接线；第三方焦点环探针不误报复用 `.ne-*` 类的自有面板。
  - 全量 `npm test`：**1,361 文件（1,347 passed / 14 skipped）/ 9,111 项（9,081 passed / 30 skipped），0 失败**（此前唯一失败的既有日期敏感用例 `src/mobile/diary/diaryPage.render.test.tsx` 在跨过 12 月 29 日后恢复通过，与本功能无关）。`electron/ipc/argValidation.test.ts` 已补 `local_md_import_asset` 的目标/文件名/字节类型/大小校验（本功能新增 IPC 遗漏项，全量门禁抓出并修复）。
  - 样式/架构门禁：`src/styles/cssLayers.test.ts`、`node scripts/ui-metrics.mjs`、`npm run check:bundle`（`check-bundle-budget`、`audit-vendor-css`、`check-arch`）、`npm run check:core`、`git diff --check` 全过。
  - `npx vite build` 通过：app-js 277,122 / 307,200 B（gzip）、app-css 311,183 / 2,000,000 B、桌面首屏 588,953 / 592,000 B（余量 3.0KB / 3,047B）、移动首屏 338,978 / 340,000 B、defer/async 407,375 / 450,000 B。Crepe 与本地 Markdown 编辑器为懒加载 chunk，不占桌面首屏；**桌面首屏余量已很小**，后续不要在首屏新增体积。
- 隔离 Electron 实机（dev 1421 / CDP 9223，`LAKE_USER_DATA=/tmp/lmd-userdata`，测试目录 `/tmp/lmd-vault`）：
  - 本地文件空间、目录树、打开/新建、多标签、原地保存、外部冲突提示、退出闸延续既有验证；
  - 真实点击工具栏：下划线、文字颜色（灰/红/琥珀/绿/蓝）、六色高亮、Callout 插入/改型/移除、撤销/重做、选区浮栏（下划线/高亮）均生效；
  - 字号/颜色反显/调色板本轮隔离实机核对（dev 1421 / CDP 9223，`/tmp/lmd-userdata` + `/tmp/lmd-vault/font-test.md`，不动用户开发草稿）：顶部栏与浮栏字号菜单均列出 `12–48px`、默认选中 15px；选 22px 后保存落盘 `<span style="font-size:22px">正文测试文字</span>`，浮栏回显 22px；颜色 + 浮栏 32px 组合落盘 `<span style="color:#ff4d4f"><span style="font-size:32px">正文测试文字</span></span>`；再选 15px 只清字号保留颜色；清除格式后磁盘恢复原文；文字色色板为应用统一全色板（7 行 / 70 色 + 最近使用 + 更多颜色/自定义），浮栏打开选 `#722ED1` 后文字变紫、图标 `fill="#722ed1"`，保存落盘 `<span style="color:#722ed1">正文测试文字</span>`；高亮色板六色为色块（无 emoji），逐个选六色时色板 `backgroundColor` 与正文 `.mdstudio-highlight` 计算底色六组全部相等（红 `rgb(248,206,211)` / 橙 `color(srgb 0.967451 0.856275 0.728039)` / 绿 `rgb(219,241,183)` / 蓝 `rgb(192,221,252)` / 紫 `rgb(192,202,252)` / 黄 `rgb(246,225,172)`），高亮条反显对应 `data-highlight`；保存落盘 `<span style="color:#722ed1">==🟡正文测试文字==</span>`；色板当前项带对勾且打开时整组按钮垫底（`rgb(240,243,247)`，非单个按钮变灰）；控制台无本功能报错，隔离测试文件已恢复原文；
  - `+` 插入面板本轮实机核对（dev 1421 / CDP 9222）：打开即自动聚焦搜索框；面板宽 292，分组为「基础（两列 126×48）+ 布局和样式 + 程序员」；悬停高亮（`--lake-bg-hover`）与键盘选中同源；搜索 `bg` 显示「搜索结果 · 表格」，搜索 `fgx` 后 `Enter` 插入分割线；搜索 `zzzz` 显示空态；点击高亮块进入 13 种 Callout 类型子面板（当前类型/语义色/移除高亮块），`Esc` 先回搜索根、再 `Esc` 关闭整层；再次打开出现「最近使用 · 分割线」chip，hover 变色；撤销后保存态从「未保存」恢复「已保存」，磁盘 `未命名.md` 仍为 `# 测试11\n\n测试热\n`；控制台无本功能报错；
  - 块编辑句柄/块菜单本轮实机核对：悬停出现、点击/右键开菜单、转化为 H2、在下方添加 H2、创建副本、删除、空块 `+` 插入 H3、分割线/高亮块子菜单、拖拽重排与一次撤销恢复；点击句柄进入 NodeSelection 时选区浮栏隐藏、顶部块状态按选中块读取；控制台无错误；
  - 保存落盘核对：`<span style="color:#ff4d4f">hello</span> <u>world</u> ==🔵保留原文==`、`> [!warning] 原有提示\n>\n> 原有引用内容`、`> [!tip]` 等；未编辑的 Callout/双链/高亮原文保留；
  - 渲染/源码切换保留 Callout 与全部 Markdown；`compat.md` 中 `<u>`、`<span style="color:#ff0000">`、`==🔴红色高亮==`、Callout、frontmatter 均正常显示；
  - 修复并复验：「插入高亮块后立刻保存，保存态仍显示未保存」→ 改为内容比对后，250ms 内点保存也保持「已保存」；
  - 本轮又修「编辑后撤销回初始内容仍显示未保存」→ `createDocChangeGate` 在离开初始内容后持续通知，工作区按当前 vs 已保存比对，撤销回已保存即恢复「已保存」；
  - Obsidian 兼容核对：按官方 [HTML content](https://help.obsidian.md/html) 文档确认 sanitized HTML 支持范围（官方明确支持 `<span style="font-family: cursive">` 这类内联 style，`font-size` 属同一 style 机制，阅读视图可识别；HTML 块内不解析 Markdown，Live Preview 对 HTML 支持有限）；此前并对照官方语法文档核对 `==🔴…==`、Callout 折叠标记。本轮环境未安装 `Obsidian.app`，未做正式库实机渲染/批量兼容压测。
- 当前有意不做：目录重命名/删除/移动/拖拽、全文搜索、文件监听自动刷新、标签钉住/分屏、远程图片离线缓存、移动端入口、Callout 折叠交互、md⇄Lakex 转换入口、富文本 HTML 粘贴（粘贴图片已支持落 `assets/`）；`+` 面板不做 Lakex 的画板 / 数据表 / 日历 / 附件 / 音视频 / 分栏 / 折叠块 / 思维导图 / 文本绘图 / 第三方服务 / 小工具，彩色卡片图标当前用 Lakex `-light` 亮色变体（深色主题未切换 Dark 变体）；高亮仍只开放 Obsidian 原生六色 + 默认/清除（任意底色走 `<mark style>` 的技术边界见「Obsidian 兼容性」，未作为默认入口）。
