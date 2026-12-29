# 本地 Markdown 编辑器（261228 新功能；261229 切换 Milkdown Crepe 并补齐工具栏）

> 入口：左侧活动轨的「本地文件」独立空间（默认排在「日记」之后，可在轨内拖动排序）。
> 只在桌面端本机文件系统可用时显示（`hostCapabilities().localFileSystem`）；不影响 Lake 笔记、标签、同步、历史、搜索或回收站。
> 当前分支：`feat/local-md-milkdown`（基于 `feat/local-md-editor`，改动未提交；本轮不做 md ⇄ Lakex 转换）。

## 定位

- 纯本地 Markdown 阅读/编辑器：打开本地目录或单个 `.md` 文件，**原地编辑、保存**，不复制文件；文件本身是唯一真相。
- 渲染态用 **Milkdown Crepe 7.28.1**（ProseMirror + remark，MIT），源码模式保留 CodeMirror 6；打开 `preserveSource`：未编辑的块按原文逐字节回写，只重写真正改动的块。
- **与笔记能力隔离**：不写入笔记数据库、不做 S3 同步、不创建或读取历史快照、不进搜索索引/回收站。依赖边界守卫：`src/features/localMarkdown/boundary.test.ts`（不得 import 笔记存储/S3/历史模块；`@milkdown/*` 只在 `localMarkdown` 功能内引用）。
- 「打开文件」的临时列表只是登记文件引用（打开记录存到 `userData/local-markdown.json`）；移除记录不删磁盘文件。**唯一新增写入**是粘贴/拖入图片时在授权根下创建 `assets/`。

## 界面与交互

- 独立空间页：左侧本地目录树 +「临时文件」，右侧编辑器；顶部保留应用级工作区菜单与搜索。
- 多标签直接复用文档空间的 `TabStrip`（同一套标签视觉、切换器、拖拽排序、右键关闭族；不提供钉住）：点击目录文件、在「打开文件」中多选或「新建」都会追加标签（已打开只激活）；切换/关闭当前标签前自动保存，保存失败/冲突则中止；关闭后切到相邻标签，全部关闭回空态。
- 渲染 / 源码一键切换（默认渲染，偏好记本地 localStorage）。切换前用 `getContent()` 抓当前草稿，重新挂载编辑器，不丢未保存内容。
- 手动保存：保存按钮或 `Cmd/Ctrl+S`；切换标签/文件、切换目录、从临时列表移除当前文件前自动保存；外部修改冲突时提供「重新载入（放弃本地修改）」/「覆盖磁盘版本」，不静默覆盖；保存失败（如文件被外部删除）提供「放弃修改并关闭」出口。
- 退出保护：`beforeunload` 纳入本地 Markdown 脏状态；退出前先保存，保存成功等 dirty 清空后自动续退；外部冲突留在窗口；其它保存失败按既有退出闸口径允许丢弃（不卡死退出）。
- 首次进入才挂载，之后 keep-alive：点其它空间只是隐藏，目录、当前文件与未保存编辑仍在；隐藏态不响应 `⌘S`/`⌘⇧M`；本空间活动时挂起主应用壳层快捷键与空间快捷键，避免 `⌘1–6`、`⌘K` 等被壳层抢走。
- 保存状态以「编辑器当前内容 vs 已保存内容」实时比对（`savedContentRef`）：Crepe 的 `markdownUpdated` 有 200ms 防抖，保存后晚到的回调不会把「已保存」重新标成「未保存」；内容回退到已保存值时也恢复干净状态。

## 编辑器架构

- **渲染态**：`LocalMarkdownEditor.tsx` 创建 `Crepe`（`preserveSource: true`、`theme: "frame"`、中文 locale、TopBar 开；Cursor / Mermaid / AI / MDX 关；ImageBlock + Placeholder 配置）。`getContent()` = `restoreObsidianSource(crepe.getMarkdown())`。
- **源码态**：`SourceMarkdownEditor.tsx` = CodeMirror 6（Markdown 语法高亮、撤销重做、搜索交给浏览器）；`theme.ts` 的 CodeMirror 主题参考 MDnotes v0.4.3（MIT），保留署名与许可。
- **Obsidian 文本语法**（`obsidianSyntax.ts`）：`[[目标]]` / `[[目标|别名]]` / `![[嵌入]]`、`==高亮==` 与 Obsidian 原生六色 `==🔴/🟠/🟡/🟢/🔵/🟣…==`；保存前定向还原被序列化器转义的 `[[…]]` 与 Callout 行首 `\[!`。高亮内部按纯文本渲染（不嵌套 Markdown）。
- **行内格式**（`inlineFormatMarks.ts`）：文字颜色 `<span style="color:#rrggbb">`、下划线 `<u>`、上标 `<sup>`、下标 `<sub>`；兼容解析 `<font color>`、`<span style="background-color">`、`<mark style="background-color">` 与 `rgb()/rgba()`/命名色；颜色白名单校验，非法颜色不写。默认键位 `Mod-u`（下划线）、`Mod-.`（上标）、`Mod-Shift-.`（下标）。
- **高亮块 / Callout**（`calloutBlock.ts`）：Obsidian `> [!type] 标题` → ProseMirror `callout` 节点；13 种内置类型及别名、自定义类型、折叠标记 `+/-`、嵌套；类型徽标是 ProseMirror decoration（不进正文）；编辑过的 Callout 以 canonical 形式写回（标题与正文间 `>` 空行），未编辑块由 preserveSource 原样保留。
- **工具栏扩展**（`editorToolbar.ts`）：通过 Crepe `buildTopBar` / `buildToolbar` 追加；不改 Crepe 源码。
- **样式**：`crepe-vendor.css` 用本地 CSS `@import ... layer(vendor)` 引入启用的 Crepe 叶子样式（避免 JS import CSS 被包进 `@layer vendor` 后内部 `@import` 失效）；`localMarkdown.css` 只做 `--lake-*` 变量映射与工作区/扩展样式。
- **依赖**：`@milkdown/crepe@7.28.1`、`@milkdown/kit@7.28.1` 在 **devDependencies** 精确锁定（渲染层依赖，不进主进程运行时依赖）；Crepe 内部使用 Vue 3 运行时（已由打包器一并打入懒加载 chunk，无需另配 Vue）。

## 工具栏能力（Lakex 有、Markdown 也能较好支持的）

| 能力 | 入口 | 落盘语法（Obsidian 可识别） | 说明 |
| --- | --- | --- | --- |
| 标题、加粗/斜体/删除线/行内代码、链接、图片、表格、脚注、代码块、公式、分割线、引用、列表/待办、斜杠菜单 | Crepe 原生 TopBar / 浮栏 / 斜杠菜单 | 标准 CommonMark + GFM + `$…$`/`$$…$$` | 引用（`> `）Crepe 已有；本轮核对入口可用 |
| 撤销 / 重做 | TopBar 标题组按钮（本轮补） | — | 之前只有快捷键；按钮可用性跟随历史栈 |
| 下划线 / 上标 / 下标 | TopBar 格式组；下划线也在选区浮栏；快捷键 | `<u>…</u>` / `<sup>…</sup>` / `<sub>…</sub>` | 上标与下标互斥 |
| 文字颜色 | TopBar 格式组下拉（本轮补） | `<span style="color:#rrggbb">…</span>` | 取 Lakex 统一字色快捷行 `QUICK_TEXT_COLORS`（灰/红/琥珀/绿/蓝）+ 默认颜色；支持自定义颜色回显 |
| 背景色 / 高亮 | TopBar 格式组下拉 + 选区浮栏按钮（本轮补） | `==文字==` / `==🔴文字==` 等六色 | 采用 **Obsidian 原生六色高亮**，不写任意 hex 底色；保留 `inlineFormatMarks` 对旧 `<mark style>` / `<span style="background-color">` 的兼容解析（不提供工具栏入口） |
| 高亮块 / Callout | TopBar 插入组下拉「高亮块」（本轮补） | `> [!note] 标题\n> 正文`（13 类型 + 别名 + 自定义类型） | 选区/空段落/普通段落均可插入；在 Callout 内选择类型即改类型；可「移除高亮块」拆回普通块；折叠标记保留并显示图标（WYSIWYG 不隐藏正文，不提供折叠切换按钮） |
| 引用 | Crepe 原生（TopBar「更多」组 / 斜杠菜单） | `> 引用` | 普通引用与 Callout 互不影响 |

**刻意不在 Markdown 支持**（Lakex 私有或会破坏通用性）：字号/行高/段落对齐/缩进/字体、任意背景 hex、表格合并/单元格底色、Lakex 私有卡片（画板/多维表/页签/锁定文本/AI 卡片等）、分栏/折叠块。它们保留为后续「转换为 Lakex 正式文档」的映射问题，而不是写进 `.md`。

## Obsidian 兼容性（实测与边界）

- **Obsidian 能直接打开** Crepe 保存的 `.md`：没有私有容器格式；保存的仍是普通 Markdown + 已确认可识别的行内 HTML/高亮/Callout 语法。
- **原样保留（未编辑块）**：`[[双链]]`、`![[嵌入]]`、`==高亮==` / `==🔴…==`、`#标签`、`%%注释%%`、`^块ID`、frontmatter（含注释/复杂 YAML 结构）、任务列表、表格、公式、图片相对路径。
- **会在编辑后规范化（块级）**：
  - 编辑过的块里引用式链接会内联成 `[文字](url)`；无人使用的引用定义会被清掉。多引用保留定义时其它段落不受影响。
  - 被编辑的 Callout 写回 canonical 形式（标题与正文间 `>` 空行）；未编辑的 tight 写法保留原文。
  - 粘贴图片保存为 `![1.00](assets/xxx.png)`（Crepe 图片块带比例 alt）；Obsidian 可显示，介意 alt 可在源码模式改。
  - 颜色/下划线/上下标在编辑过的块内会写成上面的 canonical HTML 形式（如 `<span style="color:#ff4d4f">`）。
- **显示差异（不丢原文）**：`#标签`、`%%注释%%`、`^块ID`、Dataview/Templater 字段在 WYSIWYG 里是普通文字（不执行）；`==**粗体**==` 高亮内部不解析嵌套 Markdown；Callout 折叠标记 `+/-` 只展示方向图标、不真正折叠正文。
- **任何编辑器/规范化的共同限制**：`preserveSource` 是块级保真，不是「全文逐字节不变」；官方说明极端情况下校验失败会退回整篇规范化。含大量手工排版/引用式链接的库，编辑后 git diff 可能大于预期。
- **frontmatter**：Crepe 属性表可编辑；简单 YAML 局部写回并尽量保留注释/空格；复杂 YAML 退回源码编辑。**注意**：后续 md→Lakex 导入会丢弃 frontmatter（现有管线给 warning），除非先做显式映射。

## 文件与安全边界

- 主进程 `electron/localMarkdownService.ts`：只操作用系统选择框登记过的目录 id + 相对路径，或显式打开的临时文件 id。
- 目录内：仅 `.md/.markdown`；路径必须落在授权目录内（拒绝绝对路径/`..`），读写/新建/图片读取与导入都做 `realpath` 越界校验（防符号链接逃逸）；树忽略隐藏目录与 `node_modules`；符号链接不列出。
- 临时文件：直接引用原文件，不移动/不复制磁盘文件；移除临时记录不删磁盘文件。
- 写盘：同目录临时文件 + fsync + rename 原子替换；保存前用 sha256 对比，外部修改返回 conflict；保留原文件 BOM 与主导行尾（CRLF/LF），编辑器内部统一 LF；文件 >20MB 拒绝打开。
- 本地图片：读取范围限授权根（目录模式 = 目录树；临时文件 = 该文件所在目录），经 `local_md_read_asset` 读成 data URL；越界/缺失回退原 URL。http(s)/data/blob 图片原样交给浏览器（离线不保证）。
- 粘贴/拖入图片：`local_md_import_asset` 写入当前文件所在授权根的 `assets/`；仅 PNG/JPG/GIF/WebP/BMP（校验魔数）、≤20MB、重名自动 `-2` 后缀、清洗文件名、`assets` 目录 realpath 必须仍在授权根内；返回相对当前 md 的 posix 路径。
- 状态（当前目录 + 临时列表）只存 `userData/local-markdown.json`；没有目录/正文缓存。
- IPC：`local_md_*` 共 11 个（get_state / list_directory / close_directory / open_directory_dialog / open_temp_files_dialog / create_file / remove_temp_file / read_file / write_file / read_asset / import_asset），三处接线 + Web 方法表一致；浏览器端入口因 `localFileSystem=false` 隐藏。

## 代码位置与许可

- 渲染层：`src/features/localMarkdown/`
  - `LocalMarkdownWorkspace.tsx`（工作区/标签/保存/冲突/退出保护）、`LocalMarkdownEditor.tsx`（Crepe 宿主）、`SourceMarkdownEditor.tsx`（CodeMirror 6）、`theme.ts`（源码主题）；
  - `obsidianSyntax.ts`（双链/高亮/Callout 转义还原）、`inlineFormatMarks.ts`（颜色/下划线/上下标）、`calloutBlock.ts`（Callout 节点/命令/输入规则）、`editorToolbar.ts`（TopBar/浮栏扩展）、`markdownEditorUtils.ts`（统计/工具）、`crepe-vendor.css` / `localMarkdown.css`；
  - 测试：`inlineFormatMarks.test.ts`、`calloutBlock.test.ts`、`editorToolbar.test.ts`、`obsidianSyntax.test.ts`、`LocalMarkdownWorkspace.render.test.tsx`、`markdownEditorUtils.test.ts`、`boundary.test.ts`。
- 主进程：`electron/localMarkdownService.ts`、`electron/ipc/registerLocalMarkdown.ts`；共用类型 `src/core/localMarkdown.ts`。
- 入口：`DesktopActivityRail` 的「本地文件」项（`desktop/spaceNav.ts` + `lib/spaceGlyphPaths.ts`）+ `App.tsx` 的 `local-files` 空间页与 `local-files-active` 壳层；不改 Lake 标签/同步状态机。
- 许可：Milkdown（`@milkdown/crepe`、`@milkdown/kit`，MIT，Copyright (c) 2020-present Mirone）—— 见 `NOTICE`、`LICENSES/Milkdown-MIT.txt`；MDnotes v0.4.3（MIT，Copyright (c) 2026 liqiang）—— 仅源码模式 CodeMirror 主题参考，见 `NOTICE`、`LICENSES/MDnotes-MIT.txt`、`theme.ts` 文件头。
- 已删除旧自研渲染层及依赖：`livePreview.ts`、`inlineStyles*`、`htmlInlineStyles*`、`formatCommands*`、`highlightColors.ts`、`FormatBar.tsx`、`parsing/`、`@mnaoumov/obsidian-markdown-parser`。

## 后续：md ⇄ Lakex 转换（规划，不在本轮实现）

- **不另写转换器**：md → Lakex 复用现有 `src/features/import/markdownImportPipeline.ts`（内核 `setDocument("text/markdown")` → `getDocument("text/lake")`，产物带 `data-lake-id`；本地图片物化为资产、远程图降级、`data:` 丢弃、frontmatter 去掉并 warning、脚注 warning 保留文本）；Lakex → md 复用 `electron/noteExport.ts`（`exportNote(..., "markdown")` 缓存 Markdown + 本地图片复制到 `images/` + `index.md`）与 `electron/batchExport.ts`（改名 `<标题>.md`）。**不要用 Crepe 序列化器另写 md→Lakex**，否则会出现两套 Markdown 方言。
- **先定义可转换 Markdown 子集**：标准 GFM、表格、任务、代码、公式、相对图片；对 frontmatter、脚注、Obsidian 扩展（`[[双链]]`、Callout、`==高亮==`、行内 HTML）、远程图、`data:` 图、Lakex 私有卡片分别列「保留 / 降级 / 丢弃 / 需映射」规则；转换前检查并展示告警，再让用户确认。
- **待定规则**：一次性转换还是持续同步（source path ↔ noteId 映射、冲突策略、覆盖方向）；导出落点（与已有文件冲突时覆盖/自动编号；图片放 `images/` 还是本地编辑器统一 `assets/`；导出后是否刷新本地树）；Lakex 导出依赖 Markdown 缓存新鲜度（须确保打开保存过或从正文重算，不默默导出旧内容）。
- 现有管线实测限制：Lakex 专有卡片（画板/手写板/多维表/Univer 表格/页签等）无法完整导出 Markdown；远程图和脚注在导入时会降级/告警。方向是**有损但透明**，不承诺无损往返。

## 验证记录（261229）

- 自动化：
  - `npx tsc --noEmit`、`npx tsc -p tsconfig.electron.json --noEmit`：0 错。
  - 定向 Vitest：`src/features/localMarkdown`（7 文件 / 164 项）+ `electron/localMarkdownService.test.ts` + `src/desktop/localFilesSpaceWiring.test.ts` + `src/hooks/useDesktopLifecycle.quit.render.test.tsx` + `electron/ipc/ipcChannelParity.test.ts` = **11 文件 / 188 项全过**。覆盖：目录树/创建/读写 BOM+CRLF/冲突/越界/图片读取与导入/临时文件；多标签打开/切换/新建/关闭/右键关闭其他；渲染/源码切换保留草稿；退出闸 saver 成功/冲突；保存后晚到 `onDocChange` 不重新标脏；下划线/上下标/文字颜色/六色高亮/Callout 插入-改型-移除/撤销重做/frontmatter 禁用；TopBar 真实渲染点击；Obsidian 语法保存还原。
  - 全量 `npm test`：**1,357 文件 / 8,964 passed / 30 skipped**；唯一失败为既有日期敏感用例 `src/mobile/diary/diaryPage.render.test.tsx`（当天 2026-12-29，测试断言「12 月 29 日」不应出现；与本功能无关，旧基线同样记录过）。`electron/ipc/argValidation.test.ts` 已补 `local_md_import_asset` 的目标/文件名/字节类型/大小校验（本功能新增 IPC 遗漏项，全量门禁抓出并修复）。
  - 样式/架构门禁：`src/styles/cssLayers.test.ts`、`node scripts/ui-metrics.mjs`、`npm run check:bundle`（`check-bundle-budget`、`audit-vendor-css`、`check-arch`）、`npm run check:core`、`git diff --check` 全过。
  - `npx vite build` 通过：app-js 276,727 / 307,200 B（gzip）、app-css 311,179 / 2,000,000 B、桌面首屏 588,554 / 592,000 B（余量 3.4KB）、移动首屏 338,978 / 340,000 B。Crepe 为懒加载 chunk，不占桌面首屏；**桌面首屏余量已很小**，后续不要在首屏新增体积。
- 隔离 Electron 实机（dev 1421 / CDP 9223，`LAKE_USER_DATA=/tmp/lmd-userdata`，测试目录 `/tmp/lmd-vault`）：
  - 本地文件空间、目录树、打开/新建、多标签、原地保存、外部冲突提示、退出闸延续既有验证；
  - 真实点击工具栏：下划线、文字颜色（灰/红/琥珀/绿/蓝）、六色高亮、Callout 插入/改型/移除、撤销/重做、选区浮栏（下划线/高亮）均生效；
  - 保存落盘核对：`<span style="color:#ff4d4f">hello</span> <u>world</u> ==🔵保留原文==`、`> [!warning] 原有提示\n>\n> 原有引用内容`、`> [!tip]` 等；未编辑的 Callout/双链/高亮原文保留；
  - 渲染/源码切换保留 Callout 与全部 Markdown；`compat.md` 中 `<u>`、`<span style="color:#ff0000">`、`==🔴红色高亮==`、Callout、frontmatter 均正常显示；
  - 修复并复验：「插入高亮块后立刻保存，保存态仍显示未保存」→ 改为内容比对后，250ms 内点保存也保持「已保存」；
  - 本机 `Obsidian.app` 已安装，本轮对照 Obsidian 官方语法文档（help.obsidian.md/syntax、callouts）确认 `==🔴…==`、Callout 折叠标记等写法；未用正式库做批量兼容压测。
- 当前有意不做：目录重命名/删除/移动/拖拽、全文搜索、文件监听自动刷新、标签钉住/分屏、远程图片离线缓存、移动端入口、Callout 折叠交互、md⇄Lakex 转换入口、富文本 HTML 粘贴（粘贴图片已支持落 `assets/`）。
