# AI 写作（桌面，v1）

> 261109 立项。蓝本 = 语雀 `/dashboard/ai` 实测交互（走查记录见仓库外 `.ai-writing-recon/NOTES.md`，本文件只写我们自己的契约与决策）。
> 261224：对话页面整体互动/布局与流式 Markdown 渲染的参考项目 = **https://github.com/deepseek-ai/chat-demo**（DeepSeek 开源，MIT，提交 `cdf9617`）——代码文件头的出处说明同见此地址；右侧「对话列表」也按 DeepSeek 对话页的 ScrollNav 交互实现。
> 红线：本地优先（会话只在本地 SQLite，不进 S3）；AI Key 只在主进程；手机端**不做**（移动端已有 AI 助手）。

> 每轮生成持有自己的流式合帧器。切换会话时撤销旧轮待提交片段，旧轮的迟到回执仍可保存该轮结果，但不会操作新一轮的合帧器。当前轮结束或停止时提交最新片段与最终结果。

## 决策（用户 261109 定稿）

1. **只做桌面端**，不跨端、以后也不做；会话不参与 S3 同步。
2. **模型 = 现有 AI 供应商配置**（设置 → AI 助手），不内置语雀 DeepSeek。未配置 → 页面给引导。**261231 第三轮**：设置里保存的模型即 AI 写作默认模型；写作区可在输入卡右侧发送组（附件按钮左侧）选择同供应商的其他模型（仅本次写作会话覆盖，不改设置、不落库）；详见下文「第三轮反馈」。
3. **深度思考按供应商能力显示**。DeepSeek、小米 MiMo 的初始状态取供应商设置，输入区的开关显式控制下一条请求。
4. **生成文档只选到「知识库」= 我们的笔记本**，不再选目录、不做同级/子级。
5. 流式与完成态共用基于 DeepSeek chat-demo 的 Markdown 渲染器。

## 信息架构

- 新空间 `ai-writing`（左侧活动轨第 4 项，⌘4 切换）：隐藏左侧目录栏，**左栏可拖动调整宽度**（`SplitPane`，宽度设备本地；与日记空间同一种分栏原语）。
- 左栏（280px）：**统一空间头（SpaceGlyph ai +「AI 写作」+ 收起侧栏，261231）** / 「＋ 新对话」/「搜索标题或提问」/「历史记录」按日期分组（今天/昨天/更早；日期组可折叠、标题粘性），行悬停出「…」（重命名=行内输入；删除=行内确认气泡，写清「对话和其中的全部消息将一并删除，无法恢复」）；有未发送草稿的会话行尾显示小「草稿」标记；组标题（历史记录/置顶/日期）12px 弱化，行标题 14px。行菜单使用 `AiWritingConversationMenu`（同一套 context-menu 表面、置顶/重命名/删除）；第三轮反馈后主区顶行不再重复标题与 ⋯，会话标题/操作只在左栏。
- 主区：
  - 主区顶部固定显示「对话写作」「多文档推理」分段控件（**261231 第三轮**：顶行只保留模式分段与左侧收起操作组，A8 的当前会话标题 + ⋯ 已移除；会话标题与操作只在左栏）。
  - 空态：大标题 → 输入卡 → 建议（chat 默认 6 个 +「更多建议」；docs 未选文档先给「选择文档」主操作，选好资料后 4 个 +「更多建议」）。建议写明「点击直接开始」，与提示词库「填入输入框」区分；完整清单从「更多建议」仍可达。
  - 会话态：消息流 + 底部输入卡（固定底）。最新一条助手回复的操作条常显（历史消息保持 hover / focus）；其下给 3 个快捷改写 + 2 个轻追问（只写入输入框，不自动发送）。
  - **右侧「对话列表」**（261224）：对话中 >=2 条用户提问时，主区右缘出现细轨（每条提问一根横线）；悬停 / 键盘聚焦展开 260px 列表（单行省略、title 显示全文）。按滚动容器 40% 阅读线选最近的提问高亮（`aria-current=location`）；点击平滑跳到对应 `data-aiw-message-id` 的消息，跳转 800ms 内冻结高亮防抖。`AiWritingDialogueNav` + `aiWritingDialogueList.ts`；DeepSeek 官网 ScrollNav 同款交互。
- 输入卡：提示词库入口、可选文档 chip（多文档模式；chip 可展开已选资料清单：类型图标 / 标题 / 所在笔记本 / 篇数 /「更换文档」）、textarea（占位「从这里开始对话」）、发送/停止；底部控制行同一行 = 左侧工具组（深度思考 → 提示词 → docs 文档胶囊）+ **右侧发送组**（**模型选择器** → 附件 → 发送/停止）（**261231 第三轮 + 追加布局修正**：模型选择器在右侧发送组、附件按钮左侧，靠右对齐；不新起行；原 A6 只读供应商/模型行已移除）；草稿恢复且当时有附件时显示「请重新添加附件」。
  **提示词 = 点卡片直接把完整提示词写进输入框**（261110 用户定稿；已有文字则换行追加、不覆盖；面板随即关闭并聚焦输入框）。旧的「挂 chip」只保留给历史会话（存过 `promptText` 的仍显示 chip、可移除），新点击不再产生 chip。
- 消息：用户右侧用主题淡色气泡，助手正文左对齐。上方显示当轮思考状态和用时，底部显示回复完成时间和操作条。

## 数据（本地 SQLite，主库）

```sql
ai_writing_conversations(id TEXT PK, mode TEXT, title TEXT, prompt_text TEXT,
                         doc_refs TEXT, created_at TEXT, updated_at TEXT)
ai_writing_messages(id TEXT PK, conversation_id TEXT, role TEXT, content TEXT,
                    attach_refs TEXT, reasoning TEXT, thinking_mode TEXT, duration_ms INTEGER, stopped INTEGER,
                    error TEXT, sort_order INTEGER, created_at TEXT)
```

- 标题 = 首条用户消息首行 ≤24 字；可重命名。
- 编辑提问和「重新生成（新对话分支）」会创建独立的本地分支，复制该提问之前的记录；来源对话及其后续回复保存在历史。**「重试」例外**（261231 第三轮起可见文案由「原地重试」改为「重试」；内部函数仍名 `retryInPlace`）：不建分支，覆盖最后一条助手回复（复用 `ai_writing_delete_last_assistant` 删旧回复后同会话重生成，不重复追加用户提问）。
- `doc_refs` = JSON `[{kind:"note"|"quick-note", id, title}]`（选择时解析成具体文档，快捷组也落成具体清单）。
- `attach_refs` = 该条**用户消息**随发的图片引用 JSON `[{noteId, filename, name?}]`（261116 Phase 1）；**存引用不存字节**，NULL = 该条没有附件；只有 user 消息允许。
- 流式消息：先 insert（空 content）→ 结束后 update（content/reasoning/duration/stopped）。
- `thinking_mode` 记录发送时的开关状态。旧消息没有这项记录，显示「已思考」。
- 停止 = 保留已生成片段，`stopped=1`。

## 请求组装（`core/aiWriting`，纯函数）

- 系统提示：写作助手 + **输出 Markdown**（渲染层按 Markdown 渲染）。**禁止把整篇回答包在 markdown 代码块里**（261224；模型偶尔这么干 ⇒ 屏幕只看到 md 原标志）。
- 展示层也会防御：`src/lib/markdown/unwrapMarkdownFence.ts` 把「整篇只有唯一一个 md/markdown 围栏」剥壳后再解析；有前言或真正代码块不动。`AiMessageView` 的复制 / 复制为 Lake / 生成文档 / 保存小记也吃剥壳后正文。
- 多文档：`【资料 1】标题\n正文`，单篇 ≤ 12000 字、合计 ≤ 40000 字、最多 20 篇（超出截断并提示）。
- 历史轮次受字符预算约束（最近若干轮）。
- **图片附件（261116 Phase 1）**：只挂**本轮** user 消息 —— 请求 = `[{type:"text"},{type:"image",asset},…]`；
  历史轮仍只送文本（不重发旧图、不重复计费，主进程 10 图上限只约束一轮）。上限 = `AI_WRITING_MAX_ATTACHMENTS`
  （与主进程 `AI_MAX_IMAGES` 同一预算 = 10 张），字节护栏（10MB/张、20MB/次、4096 边长/8MB 输出）
  全在主进程 `electron/ai/aiContentResolver.ts`；渲染层只传 `AiAssetRef`，**不转 base64、不读字节**。

## 图片附件（261116 Phase 1）

- 入口：输入卡右下纸夹（`.aiw-attach`，Phase 1 起**可点击**）→ 选图器 `AiImagePicker`。
- 选图源 = **已选资料文档（docRefs）里的图片**（对齐移动端 AI 助手 AiImageSheet）；按文档分组网格，
  多选 ≤ 剩余槽位，已添加的标灰；小记图片下一批（资源根路径语义待定）。
- 资产枚举 IPC：`list_note_image_assets(noteId)`（主进程读 `note-assets/{noteId}`，只回 filename/size/mimeType，
  **不算 sha**；与 Android `listImageAssets` 同口径）——通道数因此 188 → 189。
- 展示：chips / 历史气泡缩略图都走本地资源服务器直链（`?w=128`），文件被清理则显示破图。
  **两类附件的 URL 形态不同**：文档资产图 = `/{noteId}/{filename}` 且**带 access token**（渲染层可能用
  fetch 取字节，例如复制/预览）；本机图 = `/ai-local/<token>`，只以 `<img src>` 使用（非 CORS 请求不带
  Origin ⇒ 资源服务器不要求 asset token），token 本身即不可猜的能力（UUID v4）。将来若要用 fetch 取本机图
  字节（复制到剪贴板/下载），必须同时补 asset token 与 ACAO，否则会被 403。
  发送时主进程对缺失/超大/非图片**明确报错**（不静默去图）。
- **视觉能力不可探测**：供应商配置没有 vision 字段、模型名自由填写 ⇒ 照发；失败且错误里含 400/参数类时，
  在 `aiErrors` 归类文案后追加一句可执行提示（换支持视觉的模型 / 移除图片重试），
  **不维护视觉模型清单、不自动重试、不静默去图**（判据 `aiWritingAttachmentErrorHint`）。
- 持久化：附件引用随 user 消息存 `attach_refs`；**不复制字节进会话目录、不进 S3**（AI 会话仍是设备本地数据）。
- 失败语义：主进程把供应商错误编码成 `{ok:false, error}` ⇒ 本轮按**消息级错误**落库（保留 400 原文 + 可执行提示），
  不再退化成「生成已中断」的空气泡（`aiWritingTurn` 对 `ok:false` 的判断由单测钉住）。

## 模式与附件来源

| 模式 | 可选参考资料 | 文档内图片附件 | 本机文件 |
| --- | --- | --- | --- |
| 对话写作 | 无 | 可选择 | 可选择 |
| 多文档推理 | 选择文档后将正文加入当轮上下文 | 可选择 | 可选择 |

两端的附件菜单均先选择来源。文档附件按文档浏览图片，本机文件支持图片、可提取文本的 PDF 和文本或代码。参考资料与文档附件独立，增删参考资料不会改变已经添加的附件。

### 附件枚举：按文档取，**不做全库扫描**（有意简化）

- 文档资产附件统一复用既有 IPC `list_note_image_assets(noteId)`（通道 **189** 时已存在）：只回
  `{filename, size, mimeType}`，不算 sha。
- **不新增「全库附件枚举/分页搜索」IPC**：对话写作先浏览文档（寻址层级）再取该文档附件即可；大库量级
  量级下全库扫描没有收益，且会把「选附件」变成搜索基础设施。若未来真要做全库搜索，先重新过需求三问，不要顺手扩。
- 附件仍只收录「文档引用的资产」，不列资源页孤儿/缺失。
- 当时通道数 = **191**（189 `list_note_image_assets` + 190 `pick_ai_local_files` + 191 `ai_save_pasted_image`）；四面 = registrar / preload / native 封装 / WEB_METHODS。261231 A9 再加 `ai_writing_search`；总通道数以 `ipcChannelParity` 登记为准。

### 本机文件附件

- 主进程 `dialog.showOpenDialog`（图片 + 文本/代码扩展名白名单；多选取消返回空；>10 文件报错）；
  选完登记到主进程内存注册表，渲染层只拿 `{kind:"local", token, name, size, mimeType}`（**绝对路径与字节都不出主进程**）。
- 发送时 resolver 按 token 读文件：图片 → ``image_url`` data URL（沿用 10MB/张、20MB/次、4096/8MB 输出护栏）；
  文本/代码 → 带文件名的 text 块（单文件 ≤200KB、单次合计 ≤6 万字符，超出截断并提示）；
  **PDF/二进制/未知扩展名 → 明确拒绝**（「暂不支持该文件类型：…（支持图片与文本/代码文件；PDF 等二进制见 Phase 2）」）。
- token 失效（应用重启/文件被移动）→「本机文件附件已失效：…请重新选择」；历史只按文件名 chip 展示。
- 附件上限沿用：单次 ≤10 个（图片与本地文件合计；错误文案在选图器/主进程各自可执行）。

## 交互细节

- 多文档「请选择文档」下拉：**只在文档推理（docs）模式**出现（261116 用户确认：纯对话不需要选文档）；快捷组（今天/近一周/近一月的文档 / 小记）+「按笔记本选择」（笔记本 → 其下文档复选）。选中即落成具体 `doc_refs`，chip 显示「N 篇文档」。
- 药丸（深度思考 / 提示词 / 模型 / 请选择文档）统一用 kit 原语 `.ln-pill`（261116 收口，本页不再自养三态）；模型选择器 261231 第三轮加入，位于右侧发送组、附件按钮左侧（与左侧工具组同一行）。
- 输入卡**有意比 AI 助手大**（AI 写作 = 纯对话：textarea 最小 96px、卡片大内距；AI 助手 = 资料修改的轻对话：紧凑卡 max 120）——两端不合并。
- 「生成文档」：弹窗只选笔记本 → 确认 → `convertMarkdownToLake` → `createNoteIn(notebookId, title)` + `saveNote` → toast「已生成，打开」。
- 「保存到小记」：弹层编辑正文 → `createQuickNote` → toast「小记成功」。
- 「重新生成（新对话分支）」：**新建对话分支**（以该提问为分叉点复制提问之前的记录，原对话与旧回答保留）；按钮 tooltip / aria 写「重新生成（新对话分支）」，完成后轻提示「已在新对话中重新生成，原对话保留」，不原地覆盖旧答案。「重试」（仅最新助手回复，见 A10；第三轮前称「原地重试」）：按钮可见文案「重试」，title / aria「重试（覆盖当前回复，原回复不保留）」；先确认「覆盖当前回复？」（正文「重试会重新生成这条回复并覆盖当前内容，原回复不保留。」，按钮「取消 / 重试」），再删最后一条助手回复并在同会话重生成（不新建会话、不重复追加用户提问）。「复制」= 复制答案 markdown，toast「复制完成」。
- 所有失败都落到消息级错误行（不弹窗），可重试。

## 261231 六空间优化 · AI 写作（A1–A10，用户 261231 批准全面实施）

> 来源 `docs/SPACE-UX-PROPOSAL.md` §6；全部为现有架构内交互/样式/文案改动：**不改数据模型、不改 S3 / wire、不新增依赖**；UI 偏好只进设备本地；颜色/间距/字号只用 `--lake-*`、复用 kit `.ln-*` 与既有图标；0.5px 边、hover 无过渡、不写内联视觉样式。

| 项 | 落地口径 |
| --- | --- |
| **A1 按会话草稿** | 槽位 = 会话 id + 新对话槽（`__new__`）；切换模式 / 打开历史 / 点「新对话」/ 切回旧会话都不丢（新对话槽跨模式保留；旧会话草稿留在旧槽，切回恢复）。**用户消息成功落库后才清空**；发送失败保留输入与草稿；生成失败不回填（消息已在对话里）。只存文本 + 一个「当时有未发送附件」提示位，**不存附件字节 / token / 引用**；附件不跨会话恢复，恢复带附件标记的草稿时输入卡显示「请重新添加附件」（重新添加后收起）。有草稿的会话在历史行显示小「草稿」标记；删除会话同时清草稿；清空全部历史一并清空；会话列表加载时剪掉已删会话的幽灵草稿。设备本地防抖持久化（250ms；切换/发送/删除/卸载/`pagehide` 立即落盘），刷新/重启恢复新对话槽与会话草稿。 |
| **A2 生成真实计时** | 只对当前正在生成的助手消息：思考阶段显示「正在深度思考（N 秒）」，首段正文到达后「生成中（N 秒）」；完成后沿用既有「已深度思考 / 已思考（用时 N 秒）」，与 `durationMs`（占位消息 createdAt 起算）对齐。计时在状态行小组件内 1Hz 重渲染（不进流式合帧、不重渲染正文）；停止 / 失败 / 卸载 / 切会话清理定时器；数字 `tabular-nums`；不伪造任何阶段。 |
| **A3 最新回复操作条常显** | 仅**最后一条助手回复**的操作条常显（重新生成 / 复制 / 复制为 Lake / 生成文档 / 保存到小记）；历史消息保持 hover / focus；触屏 `@media (hover: none)` 兜底不变；图标用 `--lake-text-4` 低对比 + ghost，不新增主按钮、不改动作顺序；生成中不渲染（沿用既有规则）。 |
| **A4 docs 资料 chip 可展开** | 输入阶段只展示现有数据：已选资料清单（文档/小记类型图标 + 标题 + 篇数 + 能从 tree 取到的所在笔记本）+「更换文档」（打开既有文档选择器）；用 Popover，不常驻占输入卡高度，清单可滚动、长标题省略。**输入阶段不显示字数 / 截断、不预读正文**。发送时沿用 `resolveAiWritingDocs` + `core/aiWriting.buildAiWritingDocsBlock` 的既有预算判断；仅当输出显示确有截断（篇数被截或正文带「…（已截断）」）时，在对应助手回答下给轻脚注「部分资料内容超出范围，未纳入」（本会话视图内有效，不改数据模型）。 |
| **A5 快捷改写 / 追问** | 3 个固定改写（更简洁 / 扩写 / 改成要点或表格）+ 2 个轻追问（再具体一点 / 举个例子），文案单一来源 `AI_WRITING_QUICK_ACTIONS`。只出现在最新助手回复下方（非生成中、有正文）；点击**写入输入框而不自动发送**：空则填入，已有内容换行追加并聚焦输入框；复用 kit `.ln-chip`；不额外调用模型。 |
| **A6 输入卡只读供应商 / 模型**（261231 第三轮已移除） | 原底部 `.aiw-composer__meta` 只读「供应商 / 模型」行与 `.aiw-provider*` 样式已删除，改由下方「第三轮反馈」的模型选择器承担；不再显示 Key/账号。仅保留「当前供应商不支持深度思考」时的禁用「深度思考」药丸（title / aria 说明原因；不再另起行内提示）。 |
| **A7 空态建议收敛** | chat 默认 6 个（4–6 档），docs 未选文档先给「选择文档」主操作（不提供会编造的回答入口），选好资料后 4 个；均写明「点击直接开始」，保持点击即发送；其余收进「更多建议」气泡（完整清单 = 既有 `AI_WRITING_SUGGESTIONS`，chat 17 / docs 6 仍可达）；建议最多两行，不挤输入卡。 |
| **A8 主区当前会话标题**（261231 第三轮已移除） | 主区顶行不再放当前会话标题与 ⋯；标题、置顶 / 重命名 / 删除只在左栏（`AiWritingSidebar` + `AiWritingConversationMenu`）。 |
| **A9 历史列表增强 + 完整首条提问检索** | 今天 / 昨天 / 更早日期组均可折叠（`aria-expanded` + `aria-controls`，本地视图状态，默认展开），标题粘性（`position: sticky; top: 0`，底色覆盖滚动行）；删除确认写清后果（对话与全部消息一并删除，无法恢复，危险按钮）。**搜索**：标题本地同步过滤 + 完整首条用户提问走新 IPC `ai_writing_search`（仅既有 `ai_writing_messages` 表按会话首条 user 消息 LIKE；**不建 FTS/索引、不拆多词**；`%`/`_`/`\` 字面量转义；空查询/无首条提问会话安全；ASCII 大小写不敏感）；前端防抖 250ms + 序列号/取消守卫，旧响应不覆盖新查询；待返回（防抖等待 + IPC 未回）时列表空态显示「正在检索提问…」，不把「没有匹配的对话」当最终结果（失败提示保留）；首条提问命中但标题不含关键词的行显示小「提问命中」标记（tooltip = 命中片段，空白折叠、首尾省略号）；检索失败保留标题过滤并给轻提示；会话列表首载仍只取标题。全局搜索（⌘K）口径不变（标题/提示词，不读消息）。 |
| **A10 重新生成（新对话分支）+ 重试** | 保留既有分支实现（`forkFrom`，原对话与旧回答保留），不改数据模型；按钮 title / aria 为「重新生成（新对话分支）」，分支完成且未切走 / 无错误时轻提示「已在新对话中重新生成，原对话保留」。**重试**（内部 `retryInPlace`；第三轮前显示「原地重试」）：仅**最后一条消息 = 最新助手回复且紧邻其前是用户提问**时在操作条提供（按钮文案「重试」，title / aria「重试（覆盖当前回复，原回复不保留）」）；点击先弹确认 `label="重试确认"`、标题「覆盖当前回复？」、正文「重试会重新生成这条回复并覆盖当前内容，原回复不保留。」、按钮「取消 / 重试」（危险按钮，取消不执行）；确认后复用既有 `ai_writing_delete_last_assistant` 删该条助手回复，再用同一会话、同一用户提问走 `runAssistant` 重生成——**不新建会话、不重复追加用户提问、不改数据模型、不新增通道**；请求快照在点击时捕获（含当前会话模型覆盖 `model`）；停止/失败/落库语义与正常发送一致；生成中 / 停止中（busy）不渲染动作条且控制器拒绝；停止后的回答可重试；不伪造「继续生成」。 |

### 261231 第三轮反馈（模型选择 / 移除 A8 / 重试文案）

> 用户第三轮验收后的三项返工：模型选择、去掉主区顶行标题、把「原地重试」文案改短。均不改数据模型、不落库、不改 S3、不新增依赖、**不新增 IPC 通道**。

1. **模型选择（设置默认 + 写作区会话覆盖）**
   - **默认模型 = 设置 → AI 助手中保存的模型**（`provider.model`），进入空间 / 窗口聚焦 / 设置保存成功时重读；未配置模型时显示「未配置模型」。
   - **写作区选择器**：位于输入卡底部控制行的**右侧发送组**、**附件按钮左侧**（顺序：左侧工具组 深度思考 → 提示词 → docs 文档胶囊；右侧发送组 模型药丸 → 附件 → 发送/停止），靠右对齐、仍在同一行不新起行；用 `.ln-pill`（当前模型名 + ⌄，超长单行省略），`aria-label="模型：…"`、`aria-haspopup="menu"`；点击打开既有 `Overlay` 的 `Menu`（`.ln-menu__item` + 选中勾，底部「管理模型…」→ 既有 `onOpenSettings` 进设置 → AI 助手）；模型为空 / 生成中禁用，busy 时自动收起菜单。**窄宽度**：右侧发送组可收缩、左侧工具组不换行不收缩 ⇒ 先压缩/省略模型名（`.ln-ellipsis`），不新起行；仅极端窄容器（底行 ≤ 430px，约右栏宽 ≲ 503px；窗口最小宽 / 侧栏展开时）才让左组兜底换行，避免整行溢出。
   - **选项只来自当前供应商**：懒加载 `native.aiListModels()`（打开菜单才拉；按 providerId 缓存 + 同 provider 在途去重；失败静默回落）∪ 静态 `aiProviderDef(providerId).models` ∪ 设置默认模型 ∪ 当前选中值；去重保序，**绝不混入其他供应商的模型**。若列表拉取失败，菜单仍显示静态模型 + 默认/当前值（不弹错、不阻塞发送）。
   - **会话覆盖（与深度思考同口径）**：在写作区选模型只影响**本次写作会话**——不写设置、不落库、不写 localStorage；切会话 / 新建对话保持当前选择；选回默认值 = 清空覆盖。离开空间（回到知识库等）再进入或刷新页面时回到设置默认。
   - **设置变更即时同步**：设置页保存 AI 配置成功（`saveAi`）与 AI 总开关切换成功后派发 `window` 自定义事件 `lakex:ai-settings-changed`（`src/lib/aiSettingsEvents.ts`，非 IPC）；AI 写作空间 active 时监听后重读设置并重算默认模型/供应商。**默认模型或供应商变化 ⇒ 清空会话覆盖并即时刷新**；只改 Key / 温度等则保留覆盖。供应商变化同时作废模型列表缓存与在途请求。**重新进入空间时也作废旧模型列表缓存**（离开期间可能在设置里改过 Key / 地址 / 供应商，事件监听不在线）。
   - **请求级覆盖**：`AiChatRequestOptions.model?: string` 仅本次请求覆盖 `provider.model`；`aiWritingTurn` 透传；主进程 `registerAi.ts` 用 `parseModelOverride` 稳妥解析（非字符串 / trim 空 / 超长 > 500 / 含控制字符一律忽略，不抛错），只替换 `provider.model`，不改 Key / baseUrl / provider id；**不传时行为逐字节不变**。`ai_chat` 通道与参数形状未变，**未新增 IPC**。
   - A6 只读模型行已移除；原「当前供应商不支持深度思考」的禁用「深度思考」药丸 + 原因说明保留。
2. **移除 A8：主区右上角当前会话标题 + ⋯**
   - 删除主区顶行 `.aiw-main__title*`（标题 / ⋯ / `mainMenu` 状态）；顶行只保留模式分段（左侧收起操作组不动）。
   - 会话标题、置顶 / 重命名 / 删除**只在左栏**；`AiWritingConversationMenu` 组件保留给左栏使用。
3. **「原地重试」可见文案改「重试」**
   - 按钮文本「重试」；title / aria「重试（覆盖当前回复，原回复不保留）」；确认 Popover `aria-label="重试确认"`；确认标题仍「覆盖当前回复？」；正文「重试会重新生成这条回复并覆盖当前内容，原回复不保留。」；按钮「取消 / 重试」。
   - 内部函数名 `retryInPlace` 与测试文件名 `useAiWriting.inPlaceRetry.render.test.tsx` 保留（语义未变：覆盖当前回复、不新建会话、不重复追加用户提问、不新增通道）；仅可见文案、title / aria、注释与测试断言同步。
   - 首条提问检索 / 分支重新生成 / 复制等其余 A 项口径不变。

> **追加布局修正（用户截图）**：模型选择器从「提示词」后移到输入卡**右侧发送组**——最终顺序 = 左侧工具组（深度思考 → 提示词 → docs 文档胶囊（如有）），右侧发送组（模型药丸 → 附件 → 发送/停止）；仍在同一行、不新起行。窄宽度时右侧组可收缩、模型名优先压缩/省略（`.ln-ellipsis`），左侧工具组（`.aiw-composer__tools`）默认不换行、不收缩（`flex-wrap` 默认 nowrap，不写重复声明）；模型药丸与附件同组 gap 自然衔接。**仅极端窄容器**（底行 ≤ 430px，约右栏宽 ≲ 503px；窗口最小宽 / AI 侧栏展开时）由 `@container` 兜底允许左组换行/收缩，避免整行溢出——常规宽度（底行 > 430px）不触发。注：右栏最小 480 时底行约 407px，已小于左组三药丸 + 右组最小宽（约 421px），此时兜底换行是必要的，否则整行会溢出卡片。

### 设备本地偏好键（AI 写作，均不进 DB / S3 / 便携包）

| 键 | 用途 | 说明 |
| --- | --- | --- |
| `lakex-local-notes-v3.aiwriting.drafts-v1` | A1 按会话草稿 | `{ [会话 id 或 "__new__"]: { text, hadAttachments? } }`；只存文本与一个布尔提示位，不含附件字节/token；删除会话 / 清空历史 / 剪枝同步清理 |
| `lakex-local-notes-v3.aiwriting.pins-v2` | 置顶会话 id（有序） | 原有设备本地偏好；会话删除后自动剪枝（旧键 `pins` 已退役） |
| `lakex-local-notes-v3.aiwriting.sidebar-collapsed` | 侧栏收起状态 | 原有设备本地偏好 |

> 模型选择（261231 第三轮）是会话期内存覆盖，**不落任何偏好键**：切会话 / 新建对话保持，离开空间 / 刷新页面回设置默认；默认模型 / 供应商变化时自动清空。

## 护栏

- `core/aiWriting.test.ts`（标题/预算/消息组装/**附件只在本轮 + 归一 + 失败提示**）、`electron/aiWritingRepository.test.ts`（CRUD/排序/删除级联/attach_refs 往返）、
  `ipcChannelParity`（通道三方一致）、`aiClient`（reasoning 解析）、`AiImagePicker.render.test.tsx`（选图/上限/已添加/小记提示）。
- 样式只用 `--lake-*` 令牌 + `ln-*` 原语，CSS 进 `layer(feature)`；门禁 `ui-metrics` / `cssLayers`。

## 分层与文件（实现）

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 纯逻辑 | `src/core/aiWriting.ts` | 会话/消息形状、标题推导、日期分组、资料/历史预算、请求组装；**IPC 载荷类型也在这里**（native 桥与主进程共用一份） |
| 主进程数据 | `electron/aiWritingRepository.ts` + `schemaInit.ts` | 两张本地表 + CRUD（级联删除、排序、updated_at 推进） |
| 主进程入口 | `electron/ipc/registerAiWriting.ts` | 会话/消息 CRUD + 导入导出/清空 + A9 `ai_writing_search`（首条提问 LIKE，不建索引）+ `pick_ai_local_files` / `ai_save_pasted_image`；校验/上限 → 仓库；通道四面一致由 `ipcChannelParity` 守 |
| 一轮生成 | `src/features/aiWriting/aiWritingTurn.ts` | 流式聚合 + **停止/失败语义唯一实现**（stop 先置位再取消；abort 后正常结束也算停止） |
| 资料读取 | `src/features/aiWriting/aiWritingContext.ts` | 注入 reader；文档优先 Markdown 缓存、小记取纯文本；单篇失败只跳过 |
| 转换 | `src/features/aiWriting/convertAiMarkdown.ts` | Markdown→Lake（仅 render-timeout 重建重试一次，其它错误不重试；可见性等待 + 可取消） |
| 答案渲染 | `src/lib/markdown/MarkdownContent.tsx` | 桌面、Android、附属预览共用 AST 解析与渲染 |
| 状态 | `src/features/aiWriting/useAiWriting.ts` | 列表/当前会话/输入卡/发送/停止/分支重新生成/重试（只做编排，不写网络）；模型默认值 + 会话覆盖 + 设置变更监听（`AI_SETTINGS_CHANGED_EVENT`）；草稿在 `aiWritingDrafts.ts` |
| 模型清单 | `src/features/aiWriting/aiWritingModels.ts` | 同供应商模型合并（接口列表 ∪ 静态兜底 ∪ 默认/当前）、懒加载缓存、在途去重、失败静默回落；不混其他供应商 |
| 模型请求覆盖 | `electron/ai/aiModel.ts` + `electron/ipc/registerAi.ts` | `parseModelOverride`：本次 `ai_chat` 只替换 `provider.model`（trim/长度/控制字符校验）；不新增通道 |
| 设置变更事件 | `src/lib/aiSettingsEvents.ts` + 设置页 `saveAi` / AI 总开关 | 保存成功派发 `lakex:ai-settings-changed`（window 轻量事件，非 IPC），AI 写作即时重读默认模型/供应商 |
| 视图 | `AiWritingSidebar / AiComposer / AiPromptLibrary / AiDocPicker / AiImagePicker / AiMessageView / SaveQuickNoteDialog / AiWritingWorkspace` | 语雀同款交互；样式 `aiWriting.css`（`layer(feature)`，只用令牌） |
| 图片附件 | `AiImagePicker.tsx` + `aiWritingAttachments.ts` | 选图器（docRefs 文档里的图片）+ 引用→资源 URL 换算（`?w=128`；资产图带 token、本机图走 `/ai-local/<token>`；不读字节、不转 base64） |
| 共享弹窗 | `src/components/app/PublishDocDialog.tsx` + `styles/app/dialogs.css` 的 `.publish-doc*` | 「保存为文档」目标选择（浮窗：只选笔记本 + 标题可改）；与日记「转为文档」共用（261112 task-91，候选由调用方按 core 判据过滤：AI 用 `selectableNotebooks`；日记用 `moveTargetCandidates` 后只留 notebook（不出现分组/日记本），标题默认日期键可改） |
| 壳层 | `desktopTypes` / `DesktopTopBar` / `useDesktopLifecycle` / `App` | 新空间 `ai-writing`（⌘4，左侧活动轨第 4 项；隐藏目录栏） |

### 为什么这样分

- **停止语义只有一处**：OpenAI SDK 在 abort 后可能「正常结束」流（实测），若把 stopped 判定散在 hook 里会在成功分支丢掉停止标记；`aiWritingTurn` 内聚后可用纯单测覆盖三种结局。
- **资料读取可注入**：多文档要读正文，但读法随宿主不同（桌面 IPC / 将来其它宿主）；用 reader 接口隔离，纯逻辑可测。
- **IPC 类型单一来源**：渲染层与主进程各写一遍载荷是最容易漂移的地方；类型放 core，主进程只做「unknown → 校验 → 类型」。
- **转换失败要有出口**：内核初始化偶发挂起（窗口被遮挡时 rAF 不触发，已修）；转换层超时重建一次，仍失败则在弹窗内报错、不关弹窗。

## 视觉与原语（261110 统一，用户定稿：先统一、再讨论改版）

**AI 写作的控件全部接回 `kit.css` 的 `ln-*` 原语**，`aiWriting.css` 只留布局（宽度/内距/缩进/两行文本排布）与独有语义件（思考块 / 气泡 / 空态 / 门禁 / 横幅 / 建议 chip / 行内确认气泡）。

| 控件 | 原语落点 |
| --- | --- |
| 新对话 | `ln-btn ln-btn--secondary` |
| 历史行 | `ln-row`（选中 `is-selected`）+ 标题 `flex:1` + `ln-ellipsis`；行尾「…」`ln-iconbtn ln-iconbtn--compact ln-row__actions` |
| 提示词 chip / 文档 chip | `ln-tag` + 关闭钮 `ln-iconbtn ln-iconbtn--compact`（16px 命中盒） |
| 工具钮（提示词 / 请选择文档） | `ln-btn ln-btn--ghost`，激活追加 `ln-btn--secondary is-selected` |
| 发送 / 停止 | `ln-btn ln-btn--primary` / `ln-btn ln-btn--secondary`（保留 22px 高度布局） |
| 模式切换（对话写作 / 多文档推理） | `ln-segment` 原语；**261110 用户定稿：原语整体加厚一档**（轨道 26→30、段高 22→27，settings 档 31→35）——全站所有 `.ln-segment` 用例统一生效，不在本页覆盖 |
| 提示词库 | 菜单行列表 `button.ln-menu__item`（宽 360，图标 + 标题 + 说明两行）——**取代原 3 列卡片**（与全仓菜单同一身份） |
| 模型选择器（261231 第三轮；追加布局修正） | 药丸 `ln-pill aiw-model-pill`（输入卡右侧发送组、附件按钮左侧；靠右对齐；名称 `ln-ellipsis` + 下拉箭头；窄宽度先省略模型名）+ 既有 `Overlay` 菜单（`ln-menu__item` 选项 + 选中勾 + 底部「管理模型…」）；发送组 gap 与附件自然衔接、不换行、不新起行、不新造菜单表面；原 A6 只读行已删 |
| 文档选择 | 快捷组/笔记本/文档行 → `ln-row`（展开 `is-selected`），文本 `ln-ellipsis` |
| 消息操作条 | 重新生成（新对话分支）/复制 → `ln-iconbtn--compact`；A10 重试 → `ln-btn--ghost`（仅最新回复，确认气泡 `.aiw-confirm`）；生成文档 `ln-btn--ghost`；保存到小记 `ln-btn--primary`（现状为同级 ghost） |
| 生成文档 / 保存到小记弹窗 | **浮动窗**（`useFloatingDialog`：标题栏可拖、8 向缩放、尺寸/位置设备本地记忆；默认 780×460 / 860×620，min 560×340 / 560×420）；内容走 `ln-dialog__head/body/actions` + `ln-form__row` + `ln-btn`；首焦点 = 主操作 / 正文 |
| 新对话按钮 | `ln-btn ln-btn--primary`（**重点按钮**，261110 用户点单；左栏唯一的实心主操作） |

- CSS 基线：`aiWriting.css` **446 → 301 声明**（删掉的都是「同一视觉在业务文件里又写了一遍」）；261231 A1–A10 后为 766，**第三轮反馈后 766 → 748**（删 A6 只读行 28 + A8 标题 13 = −41，新增模型选择器 23），**追加布局修正后 748 → 754**（模型药丸移入右侧发送组：底行加 `container-type` 供极端窄兜底查询、tools 改 `flex: 0 0 auto`（`flex-wrap` 默认 nowrap）与 send 可收缩 + `min-width: 0`、模型药丸/名称加 flex 收缩省略、`@container ≤430px` 左组兜底换行，+6）；之后的改版继续复用原语，禁止再长回第二套。
- 本轮**只统一视觉，不改结构/交互/逻辑**；下一轮改版在此基线上讨论。

## 左栏与气泡定位（261110 二改）

| 项 | 口径 |
| --- | --- |
| 左栏字号 | **14px**（261231 起空间名用统一空间头 14px/600，不再 17/18；组标题 12px，行标题与搜索字段 14px，用各自类设字号，**不覆盖 `ln-*` 原语**，原语跨所有权门禁保持 0） |
| 两栏宽度 | `SplitPane`（`ai-writing-side`，本地记忆）：min 200 / max 520 / 右栏至少 480；分隔条 = kit `.ln-split-handle`（唯一实现）；拖到右栏下限时按 clamp 停住 |
| 对话搜索 | 顶部 `ln-input--search`（placeholder「搜索标题或提问」）：**标题**本地同步过滤 + **完整首条用户提问**走 IPC `ai_writing_search`（LIKE，不建索引/不分词；防抖 250ms + 旧响应不覆盖；待返回时列表空态显示「正在检索提问…」而非最终空结果）；首条提问命中但标题不含关键词的行显示小「提问命中」+ 片段 tooltip；失败保留标题过滤并轻提示；最终无结果给「没有匹配的对话」 |
| 置顶 | 设备本地 `lakex-local-notes-v3.aiwriting.pins-v2`（有序 id，最新置顶在前；会话删除后自动剪枝）；列表顶部出现独立「置顶」段；**不做对话分组**。行内 ⋯ → 置顶/取消置顶；第三轮后主区顶行不再有 ⋯（标题与操作只在左栏） |
| 草稿（261231 A1） | 设备本地 `lakex-local-notes-v3.aiwriting.drafts-v1`：会话 id + 新对话槽（`__new__`）→ 未发送文本（+ 附件提示位）；只存文本、不进 DB/S3/便携包；删除会话 / 清空历史 / 剪枝同步清理；历史行显示小「草稿」标记 |
| 重试（261231 A10；第三轮文案「重试」） | 仅最新助手回复 + 确认气泡（标题「覆盖当前回复？」/ 正文「重试会重新生成这条回复并覆盖当前内容，原回复不保留。」/ 按钮「取消 / 重试」）；复用 `ai_writing_delete_last_assistant`（已有通道，无新增），同会话重生成；旧回复按确认不保留、不新建会话、不重复追加用户提问 |
| 气泡定位 | 提示词库 / 文档选择的气泡**锚点 = 整张输入卡**，在输入卡**下方居中**展开（`usePopoverPosition` 新增 `align: "center"`；下方放不下按既有规则翻上方，仍居中） |

### 思考状态与回复时间

- 已完成的回复根据当轮开关显示「已深度思考」或「已思考」，同时显示生成用时。底部时间按设备时区显示到秒。
 - 生成中（261231 A2）：当前助手消息状态行按真实耗时每秒刷新「正在深度思考（N 秒）」/「生成中（N 秒）」（仅状态行小组件重渲染，不进流式合帧）；结束后沿用完成态格式（`durationMs` 与计时同一起点 = 占位消息 `createdAt`）。
- `AiThinkingBlock` 默认折叠。供应商返回思考内容时，点击状态行可展开 Markdown（`aria-expanded` + 箭头旋转）。
- 正文增量直接通过 IPC 转发。思考内容在生成结束时随结果返回，供展开查看和本地历史保存。

## 答案渲染

- 共用组件位于 `src/lib/markdown/`，改编自 DeepSeek chat-demo 的 Markdown 渲染和按需高亮实现（提交 `cdf9617`，MIT 许可见 `public/vendor/deepseek-chat-demo/LICENSE`）。
- 发送时首段正文直接进入 Markdown，后续增量按帧合并或短时分段。结束或停止时显示完整文本，正文组件贯穿整个过程。
- GFM 表格、任务清单、代码高亮、KaTeX 和 Mermaid 走同一条渲染链。高亮、公式运行库和图表按需加载，桌面和 Android 用各自的排版令牌。
- 原始 HTML 以文本显示，常规链接放行 HTTP(S)，远程图片显示为链接。Mermaid 图表以 SVG 图片显示。复制为 Lake 和生成文档仍通过现有文档转换接收原始 Markdown。

## 已知边界（review 记录）

- 会话/消息只在本机主库：**整库备份**（DB 快照）会带上；**便携包**（桌面→手机）只搬笔记/小记/标签，**不含 AI 会话**（用户定稿：不跨端）。
- 261231 A1：草稿只存输入框**文本** + 一个「当时有未发送附件」的布尔提示位，设备本地 `localStorage`；**不存附件字节 / token / 引用**，不跨会话恢复（恢复带附件标记的草稿时只提示「请重新添加附件」）；不进 S3 / DB / 便携包。
- 261231 A4：资料超预算脚注来自发送后既有 `buildAiWritingDocsBlock` 输出判据（篇数被截或带「已截断」），只在当前会话视图有效、不落库；输入阶段不预读正文、不显示字数 / 截断。
- 261231 A9：左栏提问检索 = 既有消息表按「会话首条 user 消息」LIKE（不建 FTS/索引、不拆多词）；会话列表首载仍只取标题（`ai_writing_list` 不读消息）；全局搜索（⌘K）仍只匹配标题/提示词、不读消息（口径未变）；检索命中片段只用于行内 tooltip，不返回整条提问正文。
- 261231 A10（第三轮文案「重试」）：重试先删最后一条助手回复再重生成（确认气泡写明覆盖、原回复不保留）；删除成功后若新占位写入失败，旧回复不会恢复、UI 同步移除（与 DB 对齐）；不提供「继续生成」，不默认原地覆盖（分支重新生成仍是独立动作）。
- 261231 第三轮模型选择：会话覆盖不落库 / 不写 localStorage / 不进 S3；离开 AI 写作空间或刷新页面后回到设置默认；设置默认模型或供应商变化会清空覆盖，只改 Key / 温度保留覆盖。模型列表懒加载失败静默回落静态列表 + 默认/当前值，不阻断发送；不混入其他供应商模型。
- 261231 第三轮 A8：主区顶行不再显示会话标题与 ⋯（仅左栏），不提供第二套重命名 / 置顶 / 删除入口。
- **整库备份不含粘贴图**：`<userData>/ai-attachments-v2/` 是设备本地临时文件（启动时清理无引用且 >7 天的），DB 快照恢复后历史里的粘贴图会失效（明确报「本机文件附件已失效」），不是静默丢；需要保留图片请用原图/文档资产。

## 测试与门禁

- 单测：`core/aiWriting.test.ts`（标题/分组/预算/消息组装）、`aiWritingRepository.test.ts`（CRUD/级联/排序）、
  `aiWritingTurn.test.ts`（正常/停止/失败/结果兜底）、`aiWritingContext.test.ts`（缓存回落/跳过/截断）、
  `aiWritingDocs.test.ts`（可选集合/窗口/上限/切换 + A4 笔记本映射与预算截断）、`convertAiMarkdown.test.ts`（重试策略）。
  261231 A1–A10：`aiWritingDrafts.test.ts`（槽位/剪枝/持久化）、`useAiWriting.a1.render.test.tsx`（草稿切换/附件提示/发送落库后清空/删除清草稿/重启恢复/A4 脚注 id/A10 轻提示）、`useAiWriting.inPlaceRetry.render.test.tsx`（A10 重试：删最后助手+同会话重生成/请求快照/只允许最新/失败/停止/占位失败清幽灵）、`AiThinkingBlock.render.test.tsx`（A2 1Hz 计时/卸载清定时器）、`AiMessageView.render.test.tsx`（A2/A3/A4/A5/A10 分支与重试确认）、`AiMessageList.render.test.tsx`（A3/A5/A10 只挂最新+最后一条）、`AiComposer.prompt.render.test.tsx`（A4 资料清单/更换文档、第三轮模型选择器（右侧发送组、附件左侧）/不支持思考、A1 提示、A5 聚焦）、`AiWritingSidebar.render.test.tsx`（A1 草稿标记、A9 折叠/删除确认/A9 首条提问检索/防抖/检索中状态/旧响应/失败降级）、`AiWritingWorkspace.pillars.render.test.tsx`（A5/A7/A9/A10 接线 + 第三轮 A8 已移除 + 模型选择 props）、`aiWritingSuggestions.test.ts`（A7 收敛、A5 固定动作）、`aiWritingPillars.style.test.ts`（常显操作条/等宽计时/粘性日期头/模型选择器/A6·A8 已移除）。
- 261231 第三轮模型选择：`aiWritingModels.test.ts`（同供应商选项合并/清洗/缓存/在途去重/失败回落/invalidate 防旧写回）、`useAiWriting.models.render.test.tsx`（设置默认/会话覆盖/切会话与新建保持/只改 Key 温度保留/默认或供应商变化清覆盖/懒加载与选项/发送与请求快照带 model/离开空间期间设置变化后重新进入作废缓存并重拉/设置事件派发源码断言）、`electron/ai/aiModel.test.ts`（覆盖值解析边界：trim/空/非字符串/控制字符/500 上限）、`electron/ai/aiModelIpc.test.ts`（`ai_chat` 只替换 `provider.model`、不改 Key/baseUrl/id、不传/坏值回落、与 thinking 共存）。
- A9 主进程：`electron/aiWritingRepository.test.ts`（`searchFirstQuestion`：首条 user 限定 / `%` `_` `\` 转义 / ASCII 大小写 / 空查询 / 无首条提问 / 片段折叠省略）、`electron/ipc/registerAiWriting.search.test.ts`（`ai_writing_search` handler + argValidation + 空查询放行）。
- 通道：`ipcChannelParity`（注册↔preload↔WEB_METHODS↔native 四面）。261231 A9 新增 **`ai_writing_search`**（首条提问检索，仅本机会话消息表 LIKE；不建索引）；A10 复用既有 `ai_writing_delete_last_assistant`（不新增通道）；**第三轮模型选择未新增通道**（请求覆盖走既有 `ai_chat` 第三参、模型列表走既有 `ai_list_models`、设置刷新走 window 事件）。总通道数 = **228**（lead 集成已登记：`search_quick_notes` + `ai_writing_search`）。
- 集成验收（lead，261231 二轮 CDP 9222）：左栏搜 `火山引擎` → 「五云存储价格对比」+「提问命中」tooltip；`火山引擎 不存在词` → 0 命中；清空还原；最新助手回复有「重试」（第三轮前文案为「原地重试」）与「重新生成（新对话分支）」；确认气泡显示「覆盖当前回复？」+「重试会重新生成这条回复并覆盖当前内容，原回复不保留。」，取消后不覆盖；截图 `../lakex-toolbar-review/followup-ai-*.png`。第三轮（模型选择 / A8 移除 / 重试文案）由实现线定向测试覆盖，待 lead 集成验收。
- 样式：`ui-metrics`（0 颜色字面量 / 0 字号字面量 / !important 仍 5/5 条 / 内联 style 仍 74/74 / 动效 0）+ `cssLayers.test.ts`（261231：`aiWriting.css` 声明数 583 → 766，+183 = A1–A10 的草稿标记/资料清单/快捷改写/模型行/主区标题/粘性日期头与折叠态，以及 A9 的 `.aiw-hist__hit`（4）/`.aiw-hist__search-error`（4）与 A10 操作条 `flex-wrap`（1）；**第三轮反馈 766 → 748（−41 = 删 A6 只读行 28 + A8 标题 13；+23 = 模型药丸 2 + 名称 1 + 箭头 2 + 菜单 3 + 选项 2 + 名称 2 + 勾 2 + 提示 4 + 说明 5）；追加布局修正 748 → 754（+6 = 底行 container-type 1 + tools 去显式 flex-wrap 加 flex:0 0 auto 不收缩（净 0）+ send 加 min-width:0 可收缩 1 + 模型药丸/名称 flex 收缩省略 2 + @container ≤430px 极端窄兜底 2）**；重复组仍 0（默认 nowrap 不写声明，兜底不与基础规则重复）；基线已同步 754）。
- 设备/视觉：本页是桌面空间，按 AGENTS §3#21 只在改动外壳几何时跑 `check:stylesnap` 的相关态。

## 附件 Phase 2：PDF / 文档内容注入（261116 第七稿，桌面）

**范围**：两种模式均允许从本机附加图片、PDF、文本和代码。PDF 在本机提取文本。

- **解析链（主进程，唯一入口）**：`electron/ai/pdfText.ts`（unpdf）——源文件 ≤32MiB、结果 ≤6 万字符、单文档 10s；
  抽不到文字（扫描件）明确报错；**PDF 在「选择文件」时解析一次**并把结果缓存在 token 注册表（ref 只带
  `pages` 回渲染层做 chips 提示），发送时复用缓存，**不当 image_url、字节不进渲染层**。
  实际解析走 `electron/cpuTaskClient.ts`：Electron 下懒启动 utilityProcess（`dist-electron/cpuTaskRunner.cjs`，每次任务
  结构化克隆一份字节，单 worker 串行复用、10s 超时回收 worker，崩溃在新 worker 上重试一次）；非 Electron / worker
  启动失败时回退主进程内实现并只警告一次（`[cpu-task]`），对外 API、错误文案与缓存语义不变。
- **预算**：单次附件 ≤10 个；PDF 单文件沿用 32MiB/6 万字符/10s；**本地附件合计注入文本 ≤6 万字符**
  （文本/代码文件与 PDF 共享），超出部分截断并写「…（已截断）」；PDF 自身超 6 万字符标「原文过长已截断」；
  文本/代码文件单文件 ≤200KB。**截断一律标注，不静默丢**。
- **失败语义（选择阶段即报错，不自动重试、不静默跳过）**：
  - 加密：`PDF 解析失败：x.pdf（文件已加密（需要密码））。请换用可复制文字的 PDF，或取消密码保护后重试。`
  - 扫描件：同上（没有可提取文字（可能是扫描件））
  - 损坏 / 非 PDF：同上（文件损坏或不是有效的 PDF）
  - 超时/过大：同上（解析超时 / 文件超过解析上限）
  - 发送时 token 失效（重启/文件移动）：「本机文件附件已失效：…请重新选择」
- **UI（不新增图标/节点）**：本机文件 chip 复用 `FileKindIcon`（PDF 显示文件页图标）＋ 现有 `__size` span 文本
  改为「大小 / N 页」（仅 `kind:"local"` 且 `pages` 存在时）；不新增节点、不动缩略图/预览按钮；
  `AiMessageView` 未改（历史 chips 保持现状）。
- **IPC**：复用 `pick_ai_local_files`（dialog 过滤扩展名加 `pdf`；选择时解析，失败抛可执行中文错误）；
  Phase 2 本身未新增通道（仍 190）；随后粘贴图片批 +1 `ai_save_pasted_image` ⇒ 当时 191；261231 A9 再加 `ai_writing_search`。
- **持久化/历史**：附件只随当轮 user 发送、历史不重发；`pages` 走 `normalizeAiWritingAttachments` 白名单映射
  （不补字段会被静默丢弃，已有测试钉住）。
- **已知限制**：加密 PDF 即使知道密码也不支持（不做密码输入 UI）；扫描件不做 OCR；docx/Excel 等不解析；
  移动端 AI 写作仍不接（原生 AiChatPlugin 无 document 支持）。

## 数据边界：AI 写作本地专属（不进 S3、不进便携包）

> 用户裁决（261116）：「所有 AI 历史对话与这些附件都只在本地，绝不进 S3」。这不是约定，是护栏机检。

- **会话/消息**：只存本机主库 `metadata.sqlite3` 的 `ai_writing_conversations` / `ai_writing_messages` 两张表；
  **不进树/搜索/S3/同步/便携包**；没有任何后台外发，只有用户点「发送」时 messages 随 `ai_chat` 请求发给用户配置的供应商。
- **附件（文档资产图）**：只在 `attach_refs` 里存引用（noteId/filename），字节本来就在 `note-assets`（笔记数据）；
  **不复制进 AI 会话目录**；AI 请求时才由主进程读取。
- **粘贴图片**：落盘目录 **`<userData>/ai-attachments-v2/paste-<uuid>.<ext>`**（userData 顶层，单一来源
  `localAttachments.pastedAttachmentDir`）。**绝不能放 `note-assets/`**（会被资产声明/GC/同步扫到），
  也不进 `dist/`、不进 workspace 数据根、不进 S3。
- **跨重启**：`paste-` token 可反推文件名 ⇒ 注册表 miss 时读取/预览回落读盘（历史缩略图、重新生成仍可用）；
  非 `paste-` token（dialog 选的普通本机文件）保持「重启失效」语义。
- **粘贴图生命周期**：粘贴时写入（tmp+rename 原子写）；token 存内存注册表；启动时主进程执行一次清理——
  删除「未被任何 `attach_refs` 引用且 mtime 超过 **7 天**」的粘贴文件；删除会话**不立即删文件**（等启动 GC）；
  不做同步，不做云备份。目录缺失/清理失败不影响启动。
- **护栏**：`electron/aiWritingLocalOnly.test.ts` ——
  ① `ai_writing` 只许出现在 schema/repository/IPC/preload/本地 webApi；
  ② `electron/s3v3`、`syncEngineController`、`portable`、`store.ts`、`indexRepository.ts` 出现
  `ai_writing` / `ai-attachments` / `ai-paste` 直接红；
  ③ 便携包收集白名单不含 AI 会话/附件目录（现状白名单 = 正文 + note-assets + quick-notes）。

## v1 明确不做（用户 261109 定稿）

- 移动端不接（移动端已有 AI 助手）；会话不跨端、不进 S3。
- 生成文档只选到知识库（笔记本），不选目录、不做同级/子级。
- 不做停止/重连后的服务端续写；停止即终态（可重新生成 / 重试；均不伪造「继续生成」）。
