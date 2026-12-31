# 标签子系统（现状契约，261025 起；261105 删除=缺席；261107 标签存储统一）

> 本文记录**当前实现**（不是提案）。历史提案（独立 tags pointer、置顶）未落地或已撤销；待办见 HANDOFF §3。
> **标签存储**：桌面标签目录、文档与小记关系、关系版本均由小记库 `quick-notes/metadata.sqlite3` 提供。移动端由应用主库提供。

> 2026 年 12 月 15 日裁决退役旧主库标签恢复。启动只读写小记库，历史主库残留的 `tag_links` 和 `tag_link_versions` 已退出读写路径。现行整库备份与便携包 v2 均从小记库读取标签数据。小记库无法打开时，桌面仍可读写和复制文档，标签写操作会返回错误，云同步暂停。

## 1. 数据模型（两端共用 `src/core/quickNoteTags.ts`）

```
tags(id PK, name, sort_order, created_at, updated_at)   -- 无删除标记：删除 = 行不存在（旧库残留的 deleted_at 列不清理，代码不读不写）
tag_links(target_kind, target_id, tag_id, position)  PK(kind,target,tag)
tag_link_versions(target_kind, target_id, links_updated_at)  PK(kind,target)
```

> **删除 = 缺席（261105 用户定稿）**：删除标签是**物理删除**目录行 + 清 `tag_links`/`tag_link_versions`（桌面还清
> `target_kind=note` 的文档标签关联）。**云端 `tags[]` 只出现 active 标签**——不允许墓碑进 S3 列表
> （「S3 列表表不得出现永久存在的条目」）。冲突按**删除压编辑**（与文档 purge 同口径）。
> 旧「deleted_at 墓碑」一次性迁移（`tag_absent_migrated`）**已删**（261125 裁决，git 可查）：新库 DDL 无墓碑列，旧库残留列/行不清理（AGENTS §3#7）。
> **禁止再引入标签墓碑 / `deletedAt`**（代码默认不读不写 `tags.deleted_at`；新代码加回即违反本条）。

- **正文不存标签名**；目录与关联是唯一事实，搜索索引里的标签名只是派生缓存（可重建）。
- 标签 ID = `t_` + sha256(归一化名称) 前 16 hex；名称 NFC/trim/空白压缩，≤32 字符；每条 ≤20 个标签；同名 active 唯一（应用层校验）。
- 小记用 `target_kind="quickNote"`，文档用 `target_kind="note"`；两者同库（261107 起桌面都在 `quick-notes/metadata.sqlite3`，移动端在主库）。**目录只有一份**（小记库），文档关系不再有第二份目录。
- 桌面文档和小记共用关系替换及版本 SQL，调用方以固定目标种类持有事务。远端只接受更新版本，空集合照样提交，保留本机关系顺序，新增关系插最前。移动端保留自己的异步事务与批处理。
- 同步：小记关系随 quick-notes 索引条目 `tagIds`（排序集合）+ `tagsUpdatedAt`（LWW）；文档关系随 lake 索引条目同名字段。**目录只随 quick-notes 索引的可选 `tags[]` 发布**。
- **顺序字段只是本机视图**；桌面/移动都在本端持久化，不跨端传播。

## 2. 顺序（261105 用户定稿：设备本地，不参与同步）

- **目录默认顺序**（从未手动排序）：新建在前（`created_at DESC`）→ 名称（zh-CN）。
- **手动拖拽后**：本机 `device_state.quick_tags_manual_order=1`，目录按本机 `sort_order` 展示；之后新增标签追加末尾；重排**不 bump `updated_at`**（不触发同步）。
- **单条小记上的标签顺序**：`tag_links.position` 本机视图；本地新加插入最前；同步 wire 上 `tagIds` 是**排序后的集合**，对端应用时保留本机顺序、远端新增插最前。
- **置顶已删除**（不要恢复）：模型/wire/端口/UI/DB 读写均无 `pinned`；旧库多余列不迁移、代码不读写。

## 3. 同步（v3 quick-notes 索引，无独立标签空间）

- 目录随 quick-notes 索引的可选 `tags[]` 发布（**只含 active**：id/name/createdAt/updatedAt；旧索引残留的 `pinned/sortOrder/deletedAt` 一律不进发布，读取时按字段白名单丢弃 ⇒ 墓碑条目等价于缺席）。
- 每条小记关系随条目 `tagIds`（排序集合）+ `tagsUpdatedAt`（LWW）传播；正文 hash 不变也传播。
- **目录合并（三方判定）**：① 基线有 / 远端缺席 ⇒ **他端已删除**（删除压编辑）⇒ 删本地；② 本机待删（`device_state.tag_deleted`，离线删过、还没确认远端缺席）⇒ 一律按已删处理，远端重发也不复活；③ 其余按 ID + `updatedAt` LWW；同一 `updatedAt` 用确定性 tie-break（name/createdAt），保证两端选出同一赢家。
- **本机顺序不被合并覆盖**：目录合并只写名称/时间；远端新标签在手动排序下追加末尾，未手动排序时按 createdAt 进默认序列。
- **待删结算**：远端索引已不含该 id ⇒ 解除抑制（`quickTagSettled`），之后同名标签可重建。**待删集合只在本机**（不上传、不进 v3 状态信封）。
- 索引侧硬上限 `S3V3_MAX_TAGS = 5000`（校验层拒绝超限目录）。

## 4. 搜索

- `quick_notes_search_index.tags` + FTS `tags` 列是派生缓存；改名/删除/合并只重刷**关联到受影响标签的小记**（不全量重建；全量只留给启动/迁移）。

## 5. 实现位置

- 纯逻辑：`src/core/quickNoteTags.ts`（归一化/ID/LWW/确定性 tie-break/筛选/本机拖拽换算）、`src/core/tagAggregate.ts`（聚合行，两端共用；移动 `src/mobile/tags/tagAggregate.ts` 只是薄扩展）。
- 桌面：`electron/quickNoteTagsStore.ts`、`quickNoteTagLinksStore.ts`、`quickNoteTagService.ts`、`electron/documentTags.ts`（小记库中的文档关系服务）；UI `src/features/quickNotes/QuickNoteTagManager.tsx`（拖拽排序）。
- 移动：`src/mobile/data/quickNoteTagsRepository.ts`、`quickNoteTagLinksRepository.ts`、`quickNoteTagService.ts`；UI `src/mobile/tags/TagsHomeTab.tsx`（管理入口 + 长按拖拽）。
- 同步端口：`electron/s3v3/desktopPlatformPort.ts`、`src/mobile/v3/mobilePlatformPort.ts`；计划/引擎 `src/core/s3v3/**`。

### 桌面标签详情的结果窗口

聚合结果继续按文档、小记分组，由更新时间决定组内顺序。每组超过 24 条时，`TagResultGroup` 只挂载可视区附近的行，并保留当前键盘焦点所在行。计数及筛选覆盖完整聚合结果，每个已显示的列表项标注组内序号与总数。关闭右侧预览会回到对应结果。

隔离 Electron 使用 5,000 篇文档和 10,000 个附件。为同一批文档分别创建 50、500、5,000 条结果的标签，三组均只挂载 29 行及 444 个详情后代元素。点击后的帧间隔 p95 均为 18 ms，最大值为 19 / 18 / 18 ms。验证从键盘跳至第 5,000 行，再打开、关闭其预览时焦点回到该行。

### Android 标签详情分批加载

文档、小记各从 50 项开始显示，标题始终给出完整数量。滚动接近页面末组尾部时自动追加 50 项，也可用「加载更多」按钮。文档组后还有小记时，文档用按钮追加，方便直接滚到小记。切回标签目录保留目录位置，重新进入标签重新从首批显示。

在独立 Android 16 模拟器中用产品桥生成 5,000 篇文档。50、500、5,000 项三个标签进入详情时都挂载 50 行，帧间隔 p95 均为 17 ms，最大为 17、33、17 ms。5,000 项标签在两次滚到末端后自动追加至 150 项。

## 261231 标签空间体验批（T1–T8，用户批准）

- **计数口径（T1）**：类型 tab 标未过滤真实总数（全部 / 仅文档 / 仅小记）；摘要显示「共 a 篇文档、b 条小记，当前显示 c 条」；真实为空与「当前筛选为空」分型，空态给「查看全部内容」。排序与行数口径不变。
- **合并 / 改名撞名（T2）**：`tagManageCopy.ts` 统一确认文案；目录 ⋯ 合并、行内改名撞名、标签管理弹窗共用同一套确认（源 / 目标、影响数、源标签消失、不可撤销；撞名询问「换个名字」或「合并到已有标签」）。后端唯一性错误兜底；不自动合并。
- **目录搜索 / 临时排序（T3）**：目录工具行含名称搜索、排序（默认新的在前 / 手动（拖拽后）/ 名称 / 关联数降序）、未使用筛选。临时排序是展示视图，不写 `sort_order` / `quick_tags_manual_order`；选名称 / 关联数时禁用拖拽与 ⌥↑↓。设备本地键 `lakex-local-notes-v3.tags-dir-sort`。
- **恢复默认顺序（T3/T7）**：清本机排序偏好，并经新 IPC `reset_quick_note_tag_order` 清 `device_state.quick_tags_manual_order`（设备本地、不计待同步、不进 wire；通道数 225→226）。只删标记，不重写 `sort_order`；`list()` 回到「新→旧 → 名称」。
- **预览（T4）**：摘要行前置当前标签名；未选条目时右栏为标签概览（计数 / 最近更新 / 最近 3 条）；↑↓ / Home / End 跨文档与小记切预览；预览头显示条目全部标签 chips，点击跳转；文档预览不内嵌可编辑正文（261106），小记预览仍走 `onLoadPreview` + `TagPreviewBody`；切标签 / 切类型回概览。
- **多标签 AND / OR（T5）**：目录 ⌘/Ctrl 点击累加 / 取消；中栏显示已选 chips、同时满足 / 任一满足、清除；结果按组合重算计数与 aria。`tagsWorkspaceState` 从 `{tagId}` 扩为 `{tagIds, mode}`（旧状态读写兼容；仅本机）。
- **聚合批量改标签（T6）**：摘要行「选择」进入选择模式；批量条提供移除当前 / 所选标签、添加标签…（复用 `QuickNoteTagPicker`，禁新建）；文档经 `setNoteTags`、小记经 `setQuickNoteTags`（App 注入 `onAddTagToItem` / `onRemoveTagFromItem`）；只改关系、不改正文；多标签移除逐轮 reload，避免旧快照互相覆盖。
- **空标签 / 键盘重排（T7）**：默认仍显示全部标签；「未使用」筛选 + 批量删除 / 合并（确认说明只移除标签、不删内容）；行 ⌥↑↓ / 菜单上移下移；首末项禁用。
- **行内类型 / 时间（T8）**：文档行按 `docKind` 用同一套 treeIcons 映射（FileText / Table / Database / PenTool / PenLine），小记仍 StickyNote；时间相对化，精确值留 title；kind 触点登记 `noteKindTouchpoints.test.ts`。
- **未变**：删除 = 缺席、标签顺序不参与同步、空标签不隐藏、不自动合并、标签空间只读聚合 + 元数据管理、不内嵌正文编辑。
- **测试**：标签相关 10 文件 / 189 项 + 全套全量回归；CSS：`features/tags/tags.css` 181 → 300 声明（合法新增），跨所有权覆盖门禁通过（清除按钮改专属类 `.tags-aggregate__clear-btn`，不以 `.ln-btn` 作主体）。
## 6. 未做 / 待立项

- **文档标签（261105 P1 实现；261107 关系迁入小记库）**：关系随 lake 索引 `tagIds`（排序集合）+ `tagsUpdatedAt`（版本 LWW）同步；目录只在小记标签库（唯一来源）；删除/改名跨库协调 + 启动清孤儿（目录 = 小记库 active 标签）；发布时**有版本必须显式写 `tagIds`**（空集合也写 `[]`）。UI = 桌面标签空间（只读聚合 + 就地元数据管理）+ 属性面板编辑；移动端只读展示 + 筛选。
- 小记→文档转换**继承标签**（261105 P1 已实现）。
- 不做：置顶、跨端顺序一致、标签颜色/层级（用户 261105 定稿）。
