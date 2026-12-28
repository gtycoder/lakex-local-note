# 本地 Markdown 编辑器（261228 新功能，独立模块）

> 入口：左侧目录栏头部的「打开本地目录」图标（`aria-label="打开本地目录"`）。
> 只在桌面端显示（`hostCapabilities().localFileSystem`）；不影响 Lake 笔记、标签、同步、历史、搜索或回收站。

## 定位

- 纯本地 Markdown 阅读/编辑器：打开本地目录或单个 `.md` 文件，编辑、保存、关闭；**文件本身是唯一真相**。
- 不把 Markdown 转成 Lakex 编辑再转回；编辑器是 CodeMirror 6，渲染模式是 MDnotes 风格的实时预览装饰层（原文不被改写）。
- 不写入应用笔记数据库、不做 S3 同步、不做应用内历史/索引；关闭后只留下原文件。

## 界面与交互

- 全屏独立面板（Overlay Dialog）：左侧本地目录树 +「临时文件」，右侧编辑器。
- 渲染 / 源码一键切换（默认渲染，偏好记本地 localStorage）。渲染模式可直接编辑标题、列表、待办、表格等；原始语法改写切到源码。
- 工具栏：撤销/重做、样式（正文、H1–H6、升降级）、H1–H3、加粗/斜体/删除线/行内代码/链接、引用/列表/待办/代码块/分隔线、缩进、表格（插入、增删行列、删除）。快捷键与工具栏共用同一套格式命令。
- 手动保存：保存按钮或 `Cmd/Ctrl+S`；切换文件、切换目录、从临时列表移除当前文件前会自动保存；关闭（按钮/Esc）如有未保存修改，询问「保存并关闭 / 不保存并关闭 / 取消」。
- 打开面板时挂起主应用壳层快捷键与空间快捷键（`useWindowShortcuts.suspended`、`useDesktopLifecycle.shortcutsSuspended`），避免 `⌘1–6`（标题）、`⌘K`（链接）等被壳层抢走。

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

- 渲染层：`src/features/localMarkdown/`（`LocalMarkdownWorkspace.tsx`、`LocalMarkdownEditor.tsx`、`livePreview.ts`、`formatCommands.ts`、`FormatBar.tsx`、`theme.ts`、`localMarkdown.css`）。
- 主进程：`electron/localMarkdownService.ts`、`electron/ipc/registerLocalMarkdown.ts`；共用类型 `src/core/localMarkdown.ts`。
- 入口：`Sidebar` 的 `onOpenLocalMarkdown` 按钮 + `App.tsx` 懒加载面板；不改标签/工作区状态机。
- 许可：实时预览与格式命令改编自 MDnotes v0.4.3（MIT，Copyright (c) 2026 liqiang，https://gitee.com/lq-588/mdnotes）；声明与全文见 `NOTICE`、`LICENSES/MDnotes-MIT.txt`，源文件头保留出处。

## 验证与边界

- 自动化：`electron/localMarkdownService.test.ts`（目录树/创建/读写 BOM+CRLF/冲突/越界/图片/临时文件）；`src/features/localMarkdown/formatCommands.test.ts`；`LocalMarkdownWorkspace.render.test.tsx`；`useWindowShortcuts.test.ts` 挂起用例。
- 隔离 Electron 实测（`LAKE_RENDERER=scheme` + 临时 userData）：从侧栏打开、打开文件、渲染/源码切换、工具栏加粗、编辑并保存到磁盘、新建 md、临时文件打开且原文件不变、脏关闭三选项、本地图片显示、外部修改冲突与覆盖保存。
- 当前有意不做：文件夹拖拽/重排、多标签、全文搜索、回收站/重命名/删除文件、远程图片加载、富文本 HTML 粘贴与图片粘贴落盘、移动端入口。
