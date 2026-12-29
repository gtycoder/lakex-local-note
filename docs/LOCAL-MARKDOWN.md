# 本地 Markdown 编辑器（261228 新功能，独立模块）

> **2026-12-29 封存**：本地 Markdown 自研解析/行内渲染方案停止推进（自行渲染易出错、没必要，转向新的技术方案）。本分支的 WIP 原样保存在此，仅作参考，不再继续开发或合并；主开发分支保留已并入的 `09e55a3e`。
>
> 入口：左侧活动轨的「本地文件」独立空间（默认排在「日记」之后，可在轨内拖动排序）。
> 只在桌面端本机文件系统可用时显示（`hostCapabilities().localFileSystem`）；不影响 Lake 笔记、标签、同步、历史、搜索或回收站。

## 定位

- 纯本地 Markdown 阅读/编辑器：打开本地目录或单个 `.md` 文件，编辑、保存、关闭；**文件本身是唯一真相**。
- 不把 Markdown 转成 Lakex 编辑再转回；编辑器是 CodeMirror 6，渲染模式是 MDnotes 风格的实时预览装饰层（原文不被改写）。
- **与笔记能力隔离**：不写入笔记数据库、不做 S3 同步、不创建或读取历史快照、不进搜索索引/回收站；解析层、工具栏样式等新增能力同样只读写本地文件，关闭后只留下原文件。守卫：`src/features/localMarkdown/parsing/boundary.test.ts`（依赖边界 + 本地编辑器不得 import 笔记存储/S3/历史模块）。

## 界面与交互

- 独立空间页（不是全屏浮层，也不再占用目录栏头部按钮）：左侧本地目录树 +「临时文件」，右侧编辑器；顶部仍有应用级工作区菜单与搜索。
- 多标签直接复用文档空间的 `TabStrip`（同一套标签视觉、切换器、拖拽排序、右键关闭族；不提供钉住）：顶栏显示已打开文件标签。点击目录文件、在「打开文件」中多选、或「新建」都会追加标签（已打开的文件只激活不重复开）；切换/关闭当前标签前自动保存，关闭后切到相邻标签，全部关闭回到空态。
- 渲染 / 源码一键切换（默认渲染，偏好记本地 localStorage）。渲染模式可直接编辑标题、列表、待办、表格等；原始语法改写切到源码。
- 工具栏：撤销/重做、样式（正文、H1–H6、升降级）、H1–H3、加粗/斜体/删除线/行内代码/链接、引用/列表/待办/代码块/分隔线、缩进、表格（插入、增删行列、删除）；**Obsidian 兼容样式**：高亮菜单（切换、默认、红/橙/黄/绿/蓝/紫六色、清除）、文字颜色（应用统一选色盘，可恢复默认色）、下划线、上标、下标。快捷键与工具栏共用同一套格式命令。
- 手动保存：保存按钮或 `Cmd/Ctrl+S`；切换标签/文件、切换目录、从临时列表移除当前文件前会自动保存（保存失败/冲突则中止切换或关闭）；右上角关闭按钮如有未保存修改，询问「保存并关闭 / 不保存并关闭 / 取消」并返回知识库。
- 首次进入才挂载，之后 keep-alive：点其它空间只是隐藏，回到本空间时目录、当前文件与未保存编辑仍在；隐藏态不响应 `⌘S`/`⌘⇧M`。
- 本空间活动时挂起主应用壳层快捷键与空间快捷键（`useWindowShortcuts.suspended`、`useDesktopLifecycle.shortcutsSuspended`），避免 `⌘1–6`（标题）、`⌘K`（链接）等被壳层抢走。

## 文件与安全边界

- 主进程新模块 `electron/localMarkdownService.ts`：只操作用系统选择框登记过的目录 id + 相对路径，或显式打开的临时文件 id。
- 目录内：仅 `.md/.markdown`；路径必须落在授权目录内（拒绝绝对路径/`..`）；树忽略隐藏目录与 `node_modules`；符号链接不列出。
- 临时文件：**直接引用原文件，不移动/不复制磁盘文件**（「打开文件」= 登记到临时列表，保存写回原文件）。移除临时记录不会删磁盘文件。
- 写盘：同目录临时文件 + fsync + rename 原子替换；保存前用 sha256 对比，外部修改返回 conflict，界面提供「重新载入（放弃本地修改）」或「覆盖磁盘版本」；不静默覆盖。
- 文本：只支持 UTF-8（UTF-16 明确报错）；保留原文件 BOM 与主导行尾（CRLF/LF），编辑器内部统一 LF。
- 本地图片：渲染模式按相对 md 的路径读取，范围限于授权根（目录模式 = 目录树；临时文件 = 该文件所在目录）；外部 URL 暂不加载，显示占位。
- 状态（当前目录 + 临时列表）只存 `userData/local-markdown.json`；没有目录/正文缓存。
- IPC 通道：`local_md_*` 10 个（get_state/list_directory/close_directory/open_directory_dialog/open_temp_files_dialog/create_file/remove_temp_file/read_file/write_file/read_asset），三处接线 + Web 方法表一致；浏览器端入口因 `localFileSystem=false` 隐藏。

## 代码位置

- 渲染层：`src/features/localMarkdown/`（`LocalMarkdownWorkspace.tsx`、`LocalMarkdownEditor.tsx`、`livePreview.ts`、`parsing/`、`formatCommands.ts`、`inlineStyles.ts`、`highlightColors.ts`、`htmlInlineStyles.ts`、`FormatBar.tsx`、`theme.ts`、`localMarkdown.css`）；多标签条复用 `src/features/editor/TabStrip.tsx`（`TabItemVisual` / `TabContextMenu` / `useTabStripDrag`，通过 `allowPin=false`、`onTabsClose`、`onTabsReorder` 适配）。
- 主进程：`electron/localMarkdownService.ts`、`electron/ipc/registerLocalMarkdown.ts`；共用类型 `src/core/localMarkdown.ts`。
- 入口：`DesktopActivityRail` 的「本地文件」项（`desktop/spaceNav.ts` + `lib/spaceGlyphPaths.ts`）+ `App.tsx` 的 `local-files` 空间页与 `local-files-active` 壳层；不改 Lake 标签/同步状态机。
- 许可：实时预览与格式命令改编自 MDnotes v0.4.3（MIT，Copyright (c) 2026 liqiang，https://gitee.com/lq-588/mdnotes）；声明与全文见 `NOTICE`、`LICENSES/MDnotes-MIT.txt`，源文件头保留出处。

## 行内样式引擎（261229）

> 加粗/斜体/删除线/行内代码的统一底层：`src/features/localMarkdown/inlineStyles.ts`。`formatCommands.ts` 不再做字符串前后缀匹配，全部交给 `planInlineToggle(source, selection, style)`（纯函数，可在测试中直接驱动）。

- **模型**：统一解析后端 `localMarkdownSyntax.parser` → 样式 span（内容范围 + 定界符 + 外沿）与「可见单元」（正文字符；行内代码/图片/自动链接/转义/Obsidian wikilink、嵌入、行内公式、脚注引用、标签、块 id/内联 HTML 元素为原子；高亮的颜色 emoji 算起始标记，不是可见单元）。定界符、链接目标、块前缀（`>`/`-`/`#`/`[ ]` 及其后一个语法空格）、表格分隔行、围栏代码块、YAML frontmatter 都不是可见单元。
- **切换语义**：选区内所有非空白单元已有该样式 → 只从选区移除（必要时拆段）；否则 → 给选区加上（已有同段样式合并，不产生 `****`/重复定界符）。首尾空白不进标记；bold/italic/strike 按 CommonMark/GFM flanking 把会破坏渲染的边界标点移到标记外（如 `foo(bar)baz` → `foo(**bar**)baz`）。
- **嵌套与交叉**：可干净嵌套的组合精确处理（`***abc***` 逐个取消、`**a *b* c**` 只拆内层等）；选区跨出已有其它样式片段时按「扩展到整个其它样式片段」处理，避免生成非嵌套标记。**边界**：Markdown 只能表达嵌套，不能表达两个样式互相交叉；交叉选区会多覆盖被跨越片段里的未选中文字（渲染正确，但范围会扩张）。
- **保护结构**：选区在行内代码内容/图片/URL/自动链接内时 B/I/S no-op；完全选中整个结构时样式包在结构外侧。行内代码是原子（`**`code`**`）；行内 HTML 元素整体作为原子，样式包在元素外（遵守 Obsidian「HTML 标签内不解析 Markdown」）。
- **行内代码**：内容含反引号时自动加长围栏；首尾为反引号/空格时用空格隔开并在取消包裹时同时去掉不可见填充空格。整段选区里的链接/图片变字面代码；只选链接文字则代码留在链接文字内。选区里的粗体/斜体/删除线：整段恰为同一选中范围时保留在代码外侧（`**`bold`**`），否则拆段/去掉代码内无法渲染的样式。
- **空选区**：在目标空标记对内 → 删除；在已有目标 span 内 → 去掉整段；在 span 边界 → 光标移入（继续输入延续样式）；在代码/图片/URL 等内部 → no-op；否则插入空标记对。插入前会预演「输入一个字符」并解析校验：原位可能破坏相邻样式/标记串时，自动尝试视觉位置相同的安全边界或备用定界符（`_`/`__`），都不行则 no-op。
- **写回前校验（parse-back）**：每次范围切换先在内存中生成候选文档并重新解析——bold/italic/strike 校验所有可见单元的文字/原子/其它样式不变、目标样式覆盖与最终 run 一致；行内代码校验新代码 span 的内容与数量、选区外链接/图片仍可解析；空标记对删除与光标取消也校验。校验失败的方案直接 no-op，不写坏文件。
- **渲染**：`livePreview.ts` 的 `StrongEmphasis`/`Emphasis`/`Strikethrough`/`Link` 递归下钻，修复了 `***~~abc~~***`、`~~**abc**~~`、`**a `code` [link](url) c**` 等在渲染态漏出内层标记的问题（动图同型 bug）。`Highlight` 隐藏 `==` 与颜色 emoji，显示对应背景；受支持的行内 HTML 标签隐藏标签并以 CSS 类/颜色呈现（见下节）。
- **性能**：容器内按位置扫描活跃 span（不再逐字符遍历全部 span）；1200 段 / 约 70KB 文档切换一次约 0.2s，2000 段 / 约 120KB 约 0.35s；单条短文档切换约 0.1ms。
- **范围**：当前命令仍只处理主选区（未接多光标）；行内代码跨行时逐行生成 span。本引擎覆盖 B/I/S/行内代码与高亮；下划线/上下标/文字颜色由 `htmlInlineStyles.ts` 的行内 HTML 规划器处理；Callout 保留引用线渲染，字号、wikilink 等节点渲染仍是后续项。

### 高亮与行内 HTML 样式（261229）

- **高亮（Obsidian 原生 `==`）**：默认 `==文字==`，六色用 `==🔴文字==` 等原生 emoji 起始标记；颜色定义统一来自 `highlightColors.ts`（复用 `COLOR_BOARD_GROUPS`）。`planInlineToggle(..., "highlight")` 切换保留已有颜色，`planHighlightColor` 设置/换色/清除/恢复默认只影响选区并保留其它高亮的颜色；工具栏高亮菜单按「切换 / 默认 / 六色 / 清除」排列。
- **下划线 / 上标 / 下标 / 文字颜色**：`htmlInlineStyles.ts` 只用 Obsidian 可渲染的 sanitized inline HTML：`<u>`、`<sup>`、`<sub>`、`<span style="color:...">`。规划器只在 Markdown 纯文本叶段内重建标签，不把 Markdown 标记包进 HTML；不支持的标签/属性（如 `<span class="x">`、`<u title>`）整体跳过、原样显示，不猜测或修复。颜色只接受 hex / 颜色关键字 / `rgb()`/`rgba()`/`hsl()`/`hsla()`（拒绝分号、URL、嵌套括号等）；颜色与高亮一样会产生可被 Obsidian 识别的文件文本。
- **规则**：下划线/上标/下标按「选区所有非空白字已有该样式→移除；否则添加」切换；上标与下标互斥（后选者替换前者）；文字颜色是设置语义（再次选色=换色，菜单默认色=清除，可只清除颜色保留其它样式）。嵌套标签按 color → underline → sup/sub 规范重建，局部换色/清除不会改动未选中文字与其它样式。选区跨行内代码/wikilink/嵌入/公式等原子时，样式只作用于两侧纯文本，不向原子内部写标签。**空选区 no-op**（不插入空标签对）。

## 验证与边界

- 自动化：`electron/localMarkdownService.test.ts`（目录树/创建/读写 BOM+CRLF/冲突/越界/图片/临时文件）；`src/features/localMarkdown/parsing/parser.test.ts`、`src/features/localMarkdown/parsing/boundary.test.ts`；`src/features/localMarkdown/formatCommands.test.ts`（命令接入/嵌套连续切换/撤销/反向选区/空光标）；`inlineStyles.test.ts`（35 条行内样式矩阵）、`inlineStyles.edge.test.ts`（52 条：空选区预演输入、嵌套/交叉/拆段、CJK/emoji/标点 flanking、链接/图片/HTML/自动链接、代码围栏与往返、列表/引用/表格/多行/frontmatter、畸形文档安全、随机选区的属性测试 + mdast/GFM 独立解析器交叉校验、1200 段大文档回归）、`inlineStyles.livePreview.render.test.ts`（格式命令 + 实时预览端到端，渲染态无标记泄漏）、`livePreviewNested.test.ts`、`highlight.test.ts`（7 项：默认/六色/换色/清除/保留其它颜色、渲染）、`parserIntegration.test.ts`（4 项：Callout 引用线、自定义任务、wikilink/公式保护）、`htmlInlineStyles.test.ts`（14 项：下划线/颜色/上下标规划、嵌套换色、清除保留其它样式、空选区/反向选区/跨段落/emoji 映射、不支持 HTML 原样、安全颜色、相邻/大小写/空标签规范化、工具栏命令与渲染）；当前 `src/features/localMarkdown` 共 11 个测试文件、150 项；`LocalMarkdownWorkspace.render.test.tsx`（多标签打开/切换/新建/关闭/右键关闭其他）；`src/features/editor/tabStrip*`（共享 TabStrip）；`src/desktop/DesktopActivityRail.render.test.tsx`（本地文件项/能力隐藏/选中态）；`src/desktop/localFilesSpaceWiring.test.ts`；`useWindowShortcuts.test.ts` 挂起用例。
- 隔离 Electron 实测（`LAKE_RENDERER=scheme` + 临时 userData）：从左侧活动轨进入本地文件空间、多文件多标签打开/切换/关闭、共享右键关闭其他、切换标签自动保存、新建 md、渲染/源码切换、工具栏加粗、编辑并保存到磁盘、临时文件打开且原文件不变、脏关闭三选项、本地图片显示、外部修改冲突与覆盖保存。261229 复核（临时 userData / 隔离 dev 实例 1422：9223，界面显示「未开启云同步」）：真实鼠标选区 + 工具栏点击应用下划线、文字颜色（统一选色盘取 #FF4D4F）、六色高亮菜单红色、上标、下标；渲染态隐藏标签并显示对应样式（`.cm-lp-underline` / `.cm-lp-color` / `.cm-lp-highlight` / `.cm-lp-sup` / `.cm-lp-sub`），保存回原文件的文本为 `<u>…</u>`、`<span style="color:#FF4D4F">…</span>`、`==🔴…==`、`<sup>…</sup>`、`<sub>…</sub>`，粗体、行内代码、wikilink、行内公式原样保留。
- 当前有意不做：文件夹拖拽/重排、全文搜索、标签钉住/分屏、回收站/重命名/删除文件、远程图片加载、富文本 HTML 粘贴与图片粘贴落盘、移动端入口。

## 解析层与版本策略（261229）

解析器用 `@mnaoumov/obsidian-markdown-parser` 的 `/lezer` 子入口：配置集中在 `src/features/localMarkdown/parsing/`（`backend.ts` 契约、`mnaoumov.ts` 当前实现、`index.ts` 唯一绑定点），在 `@codemirror/lang-markdown` 的 CommonMark 基础上叠加 `obsidianMarkdown`（该扩展自带 GFM 的表格/删除线/自动链接/任务列表，以及 Obsidian 的 wikilink、嵌入、callout、高亮、标签、注释、脚注、公式、块 id、frontmatter）。解析树保留 `StrongEmphasis`/`Emphasis`/`Strikethrough`/`InlineCode` 等既有节点名，标准 Markdown 的渲染与行内样式测试通过；`Callout` 保留引用线渲染，`Highlight` 已接实时预览与工具栏切换；wikilink/嵌入/公式/脚注引用/标签/块 id 仍按原文显示，但已作为样式命令的受保护原子，不往内部写 Markdown 标记。切换解析器对旧语法偶然渲染的影响见下方「接入对比（261229）」。

- **只引子入口**：不引包根（会带入 micromark、markdown-it、CodeMirror 5 等全部适配器），也不引 `/editor`（依赖 `node:module`，浏览器打包失败）。以后用 metadata 时单引 `/metadata`，并与主包锁同一版本。
- **可替换适配层**：编辑器、`livePreview`、`inlineStyles` 只通过 `localMarkdownSyntax`（`parsing/index.ts`）取解析器与语言；只有 `parsing/mnaoumov.ts` 直接 import 解析库。将来换自研后端只新增实现并改唯一绑定点；`parsing/boundary.test.ts` 保证包外没有直接 import，且本地编辑器不依赖笔记持久化/S3/历史快照模块。
- **版本在 package.json 精确锁定**（`1.2.1`，不用 `^`/`~`），lockfile 入库。
- **升级是显式判断，不自动升级**：依赖机器人或人工发现新版本只作为候选，不自动合并；升级单独一次提交，并过 `npx tsc --noEmit`、`src/features/localMarkdown` 测试、受影响语法的渲染冒烟、`git diff --check`。节点名或 metadata 形状有变化时，同步调整 livePreview/命令层和本文件。
- **只在有理由时升级**：安全修复、我们实际使用的语法修复、目标 Obsidian 版本变更、CodeMirror/Lezer 兼容问题、大版本。其余 release 不追。本机 Obsidian 1.15.1 是语法行为的对照基线。

## 接入对比（261229）

与 `feat/local-md-editor` 的修复提交 `bb0b1cc1`（仅修复、无解析器）做差分对比；本分支 = `bb0b1cc1` + 本次解析器接入：

- **通过项**：`src/features/localMarkdown` 123 项测试（含 9 项行内样式端到端在新解析器下重跑）、全量 unit 8,917 passed / 30 skipped（唯一失败为既有日期敏感的 mobile diary 用例，与本分支无关）、`npx tsc --noEmit`、`npx vite build`、`npm run check:bundle` 均通过；标准 Markdown（粗/斜/删/行内代码/链接/图片/HTML/标题/列表/引用/表格/frontmatter/围栏代码）的渲染 DOM 对比无差异。
- **体积**：懒加载 `LocalMarkdownWorkspace` chunk 从 615,090 raw / 204,635 gzip 增至 631,216 raw / 209,922 gzip（+16.1KB raw / +5.3KB gzip）；首屏 gzip 基本不变（588,249 → 588,235）。
- **旧解析器的偶然渲染会消失**：旧解析器把 callout 当普通引用、把 `[[…]]` 与脚注引用当链接渲染；新解析器正确识别为 `Callout`/`InternalLink`/`FootnoteReference`。`livePreview` 已给 Callout 保留引用线类（`cm-lp-quote`），其余节点暂按原文显示；自定义任务状态（`- [/]` 等）从纯文本变为复选框。
- **行内样式引擎已统一解析器并保护新节点**：`inlineStyles.ts` 改用 `localMarkdownSyntax.parser`；自定义任务标记、`InternalLink`/`Embed`、`InlineMath`、脚注引用、标签等作为受保护结构，选区落在其中会包住整个结构或 no-op，不再把 Markdown 标记写进去。
- **结论（261229）**：解析器分支并入 `feat/local-md-editor` 作为后续开发基线；上面的差异与适配项在合并后处理。
