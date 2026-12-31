# 日记（Diary，桌面 + 移动 v1）

> 261109 立项。**数据 = 笔记本体系内的普通 Lake 文档；表现 = 顶层独立空间。**
> 只写我们自己的契约与决策；进度/分支/门禁计数看 `docs/HANDOFF.md`。

## 决策（用户 261109 定稿）

1. **存储完全依托笔记本体系（D2）**：日记 = 一个带标记的笔记本；**不新建数据空间、不新建表**。正文/历史快照/回收站/FTS/导出/备份/便携包全部复用文档那一套。
2. **表现 = 独立空间**：空间组第 3 项（文档 ⌘1 / 小记 ⌘2 / **日记 ⌘3** / AI 写作 ⌘4 / 标签 ⌘5），与文档目录树解耦。
3. **标题即日期** `YYYY-MM-DD`（**只能是日期，改名入口直接拒绝**）；层级 `日记 → 2026 → 11 → 2026-11-09`，**年/月两级分组自动创建**（group 节点，随 `folders[]` 同步）。
4. **一天允许多篇**（261109 六改；**261231 D1 选 A + 移动 D5 对齐**）：**「写今天」= `mode:"open"` 幂等**（今天已有就打开最新一篇，没有才建）；**「新建今天」是独立入口**：今日卡「再写一篇」、日历选当天后的「再写一篇」、条目 ⋯「今天再写一篇」、日历选 0 篇日期的「新建」确认（都走 `mode:"new"`，**永远新建**）。同日多篇按 `createdAt` 倒序、同日多篇行内显示时刻区分。**移动端自 261110 起**：今日卡「写今天」= `mode:"open"` 幂等，右上角 ＋ = 今天新建（`mode:"new"`）；**261231 起移动端日历也已对齐 D5/D9**：「选择日期」→ 先识别当天已有条目（≥1 篇走当天面板：打开最新一篇 / 再写一篇；0 篇走新建确认），有日记的日期打点（共享 `MonthCalendar` 的 `hasDot`）；**不再点日期直接写库**。bridge 接受 `dateKey + mode`。
5. **UI 细节（261109 七改；261113 图标/改名开放；261231 D1–D9）**：左栏**可拖**（复用 `SplitPane` + `SplitHandle`，宽度设备本地记忆）；左栏头 = 统一 `SpaceHeader`（SpaceGlyph 日记 +「日记」），搜索 / 日历 / 更多（日记本设置：重命名、设置图标）在头右侧。**头下是今日卡（D3）**：`今天` + 人话日期（如 `12 月 31 日 周三`）+ 状态（`已写 N 篇，可继续写` / `还没有写`）+ 主按钮「写今天 / 继续写今天」（open 幂等）；已写时出现「再写一篇」（new）；**替换上一轮的全宽「写今天」按钮，不叠加第二个入口**。今日卡下方有匹配时显示可折叠「往年今日 N 篇」（D6），再下方是年/月树。条目行（D4）= 日号 + 星期（今天显示主题色「今天」）+ 同日多篇 `HH:mm`；完整日期在 `title` / `aria-label`；行尾常驻 ⋯，右键仍可用。顶部日历按钮 aria/title =「选择日期」（D5）；**应用内月历**（kit 的 `.ln-calendar*` + 共享 `CalendarPanel`）给有日记的日期画中性点（D9），选日期先识别当天条目：0 篇 → 原「新建」确认；≥1 篇 → 列当天条目 +「打开最新一篇」/「再写一篇」；不是第二套日期选择器，不用系统 date picker。日记本名字前按节点图标显示（261113 起**允许换图标**：页头 ⋯ →「设置图标」）。
6. **空间 tab 各自独立**：`OpenTab.space` 标记归属，日记 tab 条只列 `space === "diary"`，文档空间反过来；切空间时活动标签回落到该空间。
7. **没有旧端**：允许加 wire 字段，不为旧客户端写降级。
8. **两端都做**（桌面空间页 + 移动第 4 个 tab）。
9. **要搜索**（日记是文档 ⇒ 天然进 FTS；空间内给「搜索日记」入口，261217 起默认空间筛选为「日记」）。
10. **不打标**：日记文档不提供标签入口，不进标签空间聚合。
11. **不做（长期）**：缺天提示 / 缺天红点 / 连续天数（streak）/ 提醒 / 通知 / 心情·天气·位置字段 / 月度统计 / 默认日历首页 / 自动把提示或模板写进正文。**261231 用户批准 D9 轻量月历浏览**：它是既有日历入口的辅助回看（有日记的日期中性点 + 当天条目面板），不是第二套月历、也不推翻年/月树主导航（见下「261231 空间体验批」）。
12. **不做「取消日记标记」（261112 用户裁决）**：日记本 = 带 `space` 标记的笔记本，**就是日记本，不可取消标记、也不可删除**；跨空间只允许**单篇条目**两个出口：**转为文档**（移到知识库其他笔记本）/ **转为小记**（正文与媒体**复制**到小记作用域，原稿进回收站**可恢复**）；**不支持把普通文档移入日记本**——日记本不作为移动目标、也不在知识库树里显示（`core.diaryConvertTargets` 明确排除日记本）；正文/历史/回收站/索引跟随。整本转换没有入口，也不计划（§3#17）。

## 日记本不可变（261112 用户裁决）

日记本 = **像回收站一样的固定特殊笔记本**：由系统创建、由 `folders[].space === "diary"` 标记，**不可取消、不可删除**。四条铁律：

1. **不可取消标记**：没有「取消日记标记（整本）」的 IPC / UI / 写路径；`space` 只允许 `null → diary` **单调升级**，**禁止 `diary → null`**（发布、导入、远端应用、恢复一律拒绝；读取容错仍把未知值当非日记——那只是读，不是写）。
2. **不可删除**：日记本节点（含整本级联 / 批量删除 / purge）必须拒绝并给明确提示；不提供「删除日记本」入口。历史脏数据里已被软删的日记本按「删除与恢复」既有路径处理，不做自动修复。
3. **不可删除 / 排序 / 作为移动目标；改名与换图标已开放（261113 用户裁决）**：日记本在知识库树里不可见；**改名/换图标入口 = 日记空间自己的页头 ⋯**（桌面左栏头 / Android 日记页头，只给「重命名 / 设置图标」两项）；内容顺序是**固定派生顺序**（年 → 月 → 日期），不提供排序 / 重排，`sort_order` **不可由用户编辑**；**改名 / 换图标仅限日记本节点本身** —— 日记子树里的年/月分组与日记条目仍然拒绝（底层通用改名/图标 IPC 对非本体子树必须拒绝）。普通文档不能移入日记本；移动目标选择器与 `moveTreeNode` 一类写入口都按本约束校验。
4. **跨空间只允许单篇条目的两个出口**（底层都是普通文档 / 普通笔记本，UI 只控制样式与能力）：**转为文档** = 换父移动（同一个 note id），正文 / 历史 / 回收站 / 标签关系 / S3 索引跟随，不复制、不改格式、**不删**；**转为小记 = 复制 + 原稿进回收站（261113 用户裁决，可恢复）** = 新小记 id + 正文除 `/<noteId>/` → `/quick-notes/<id>/` 作用域改写外零改写 + 图片/附件**复制**到小记资产目录（原资产保留），随后日记原文**软删进回收站**（可恢复、不写墓碑）。**卡片零剥离**（同一内核正文原样承载，`droppedKinds` 恒空）；**非 doc 类型整篇拒绝**。**不支持反向移入**；整本转换没有入口，也不计划。

**为什么不能开口子（取消 / 删除 / 排序都会退化）**：编年空间的成立条件 = **固定容器 + 固定顺序**（年 → 月 → 日期由时间派生）。一旦允许取消（`diary → null`）：

- 日记空间就退化成「知识库的一个视图」——时间线、年/月两级组、「写今天」的幂等容器（固定日记本 → 年 → 月 → 文档）都失去固定锚点；
- `space` 是 wire 上的**显式字段**（非日记写 `null`）：一台取消、一台保留 ⇒ 归属两端来回翻转、互刷，且没有判定赢家的位置（它不属于位置三件套）；
- 回收站 / 历史 / 「日记来源」判据（`trashDiaryOrigin` 沿 `deleted_from_parent_id` 回溯到 `space="diary"` 的笔记本）会失去锚点，恢复落点不可预期；
- **排序**同理：`sort_order` 一旦成为用户可编辑状态，编年序列就不再由时间派生，日记退化成普通笔记本（与知识库没有区别），两端还会因排序写入顺序不同而互刷；
- **删除**日记本 = 整个编年空间消失（容器、年/月组、时间线锚点一起没了），历史/恢复语义无处落，且没有重建入口。

**这条是产品红线**：改动需**用户裁决**，并同步本文件与 `AGENTS.md` §3#25。

## 分层与单一来源

| 层 | 位置 | 职责 | 归属 |
| --- | --- | --- | --- |
| 判据（纯函数） | `src/core/diary.ts` | 日期键、年/月分组、幂等 plan、条目分类与时间线分组 | **已完成** |
| wire | `LakeFolderEntry.space?: "diary" \| null` | 日记本标记（**不复用 `kind`**：`TreeNode.kind` 已被文档类型占用） | 存储片 |
| 平台端口 | `SyncFolderRow.space` | 两端统一行形状 | 存储片 |
| 本地列 | `tree_nodes.space` | 桌面表 + 移动表（`MOBILE_SCHEMA_VERSION` +1） | 存储片 |
| 桌面存储 | `electron/diaryStore.ts`（新）+ `noteMetadataRepository` | 建本/建组/建文档，**单事务** | 存储片 |
| IPC | `diary_open_date` | 幂等打开某天；详见下 | 存储片 |
| 桌面 UI | `src/features/diary/**` | 空间页、左栏年/月、主区复用 `EditorTab` | UI 片 |
| 移动 | `src/mobile/diary/**` | 第 4 个 tab、列表、搜索入口 | 移动片 |

## IPC 契约（跨片约定，先落名再实现）

```ts
// preload → renderer；三处同步改：electron/main.ts(handle) + preload.cjs + src/lib/native.ts(类型)
// mode 省略 = "open"（幂等）；"new" = 永远新建一篇（261110；一天允许多篇）
diary_open_date(dateKey: string, mode?: "open" | "new"): Promise<{
  noteId: string;
  created: boolean;      // 本次是否新建了文档
  notebookId: string;
  duplicates: string[];  // 同名重复文档（历史脏数据），只告警不删除
}>
```

- **主进程重新 plan**，不信任渲染层传的 nodeId（防 TOCTOU）。
- 整个 ensure（笔记本 → 年组 → 月组 → 文档）在**一个事务**里；并发由写域串行保证，连点只产生一篇。
- 渲染层需要的列表/树继续走既有 `list_tree_nodes`（`TreeNode` 已加 `space`），**不新增列表 IPC**。

## 数据流

```
renderer: list_tree_nodes（含 space）
  → core.diary.diaryEntries(时间线) / planDiaryOpen(是否要新建的展示)
  → 需要新建时 IPC diary_open_date(dateKey)
     → 主进程 ensureDiaryNotebook(space="diary") → ensureGroup(年) → ensureGroup(月) → insertNote(title=dateKey)
  → 返回 noteId → 打开（复用 EditorTab）
```

## 硬规则

1. **`space` 必须显式写**：日记本写 `diary`、非日记写 `null`（不是省略字段），否则 wire 上不可见、两端互刷（同 `tagIds` 空集合必须写 `[]` 的教训）。
2. **读取容错**：未知 `space` 值 → 当非日记；多个 `space="diary"` → 取第一个并告警，**不自动修复**。
3. **失败分级**：日期键非法 = 拒绝并明确报错；正文模板失败 = 只告警、空文档保留。
4. **建完只展开/选中今天节点，不抢正文焦点**。注意：主进程/数据层新建的 笔记本/年组/月组/文档 只有**重读一次树**才可见（现有实现：`refreshTree()` 之后 `openNote`），这是数据新鲜度的要求，不是「刷整棵树的观感」——**要避免的是**滚动跳动、抢焦点、其它空间重建。
5. **文档空间不显示日记本**（渲染层过滤 `withoutDiaryNotebook`），存储不改。
6. **移动端任何输入面仍只走 dock**；日记页只做"列表 + 写今天 + 新建（今天/任意日期）+ 搜索"，不新造输入面。
7. **"打开" vs "新建" 一律由 mode 表达**（两端口径一致）：`open` = 幂等（当天已有就开最新一篇）、`new` = 永远新建；**判断在哪天有没有文档由 core 的 plan 做**（`planDiaryOpen` / `planDiaryCreate`），UI 只传 mode，不自己判。
8. **排序 = 日期倒序，同日按真实"创建时间"倒序**（用户 261110 定稿选 B）：分组（年/月）与日期倒序不变；同一天多篇必须用**创建时间**，**不许用修改时间**（编辑旧的一条会把它顶乱）。移动端 schema **v13** 起 `notes.created_at` 持久化真实创建时间（老行迁移回填 = `updated_at`；wire 不带文档创建时间 ⇒ 从桌面同步来的第一次落地按 `updatedAt` 记一次、之后不再变）；行内「写于」= 创建时间。
    **同一判据也要用于目录树**（261110 二次确认：「这里才是真正的笔记本里的排序」）：移动端工作区「文档树」抽屉里日记本子树同样按 年/月 倒序 + 日期倒序 + 同日创建时间倒序（`core.compareDiarySiblings` + `buildNotebookTreeIndex({ diaryRootId })`）；**只改显示，不改 `sort_order`/不做落库迁移**（其它笔记本仍按 sort_order）。
    **日记子树禁用长按拖拽排序，也不提供排序 / 重排入口**（261110 用户定稿 + 261112 不可变裁决；桌面端本来也没有拖拽排序）：顺序既由时间派生，拖拽 / 排序就没有可表达的结果 ⇒ 直接不响应；`sort_order` 不可由用户编辑；判据 = `treeDragEnabled(space)`（`src/mobile/notebook/useTreeDrag.ts`），工作区把 `notebook.space` 传进 `useTreeDrag.enabled`；护栏 `treeDragDisabled.test.ts`。多选/行内 ⋮/＋ 不受影响。

9. **日记本不可取消标记、不可删除、不可排序；改名/换图标仅限日记本本身（261112 裁决 + 261113 放开）**：日记本 = 带 `space` 标记的固定笔记本，顺序固定编年派生（见「日记本不可变」）；没有「整本转普通 / 取消标记」入口（也不计划）；跨空间只允许**单篇条目**两个出口（「转为文档」移动 / 「转为小记」正文与媒体**复制**到小记作用域、原稿进回收站可恢复；见下节）；**不支持把普通文档移入日记本**——日记本不作为移动目标、也不在树里显示。

## 转为文档 / 转为小记（261109）

日记条目有**两个单篇出口**（桌面条目**右键**、移动端条目 **⋯** 都有，同名同语义）：

**①「转为文档…」= 移动**：共享弹窗里只选**知识库（笔记本）**这一层（**不选分组、不出现日记本**）、标题默认日期键但可改；确认后**先 move 再 rename**（日记条目不接受改名），失败一律可见 → 该条落到目标笔记本末尾、成为普通文档（同一 note，不复制、不删）。
**②「转为小记」= 复制 + 原稿进回收站（261113 用户裁决，可恢复）**：用这篇日记的**原 Lake 正文**创建一条小记（新 id），`/<noteId>/` → `/quick-notes/<id>/` 作用域改写，图片/附件**复制**到小记资产目录（**原资产保留**）；随后日记原文**移入回收站**（软删、**可恢复**、不是 purge）。**卡片零剥离**：同一内核 Lake 正文原样承载（画板/自定义块/公式全部保留；`droppedKinds` 恒空、不再有白名单）。

> **跨空间只允许这两个单篇出口**（261112 用户裁决）：日记本就是日记本，**没有「取消整本日记标记」**入口；两个出口都**不支持反向移入**（日记本不是移动目标、也不在树里显示）。「转为文档」正文/历史/回收站/索引跟随；「转为小记」**原样承载 Lake 正文 + 复制图片/附件到小记作用域**（零剥离，原资产保留、原稿进回收站可恢复）；**非 doc 类型（表格/多维表/画板/手写板）整篇拒绝**（提示先转为文档）。

- **「转为文档」语义 = 移动**（同一个 note id 换父节点）：正文、历史快照、回收站、标签关系、S3 索引全都跟着走，**不复制、不改格式、不删**（日记本来就是 Lake 文档，没有「格式转换」这回事）；「转为小记」则是**复制到小记空间 + 原稿进回收站**（见下条，可恢复）。
- 移出后自然从日记时间线消失（`diaryEntries` 只扫日记本子树）；**移出后不会自动变回日记**——日记本不是移动目标，普通文档无法移入（想继续写日记，用日记空间的「写今天 / ＋」新建）。
- 判据单一来源：`core.moveTargetCandidates()` 先剔掉日记子树（261112 日记本不作移动目标），桌面再 `.filter(nodeType === "notebook")` ⇒ **只到知识库（笔记本）这一层，不出分组、不出日记本**；移动端仍用 `core.diaryConvertTargets()`（根层笔记本、排除日记本）。两端都再经 `core.planDiaryConvert()` 校验条目确实是日记、目标合法。UI 与写入路径都先问 core，不另写一套。
- 入口：桌面条目**右键菜单**两项（「转为文档…」= `Menu` + `usePopoverPosition`；「转为小记」）；移动端条目行 ⋯（`MobileSheetMenu`）**同一组两项**（261113 task-106 补齐「转为小记」）。
- **桌面「转为文档」弹窗 = 与 AI 写作「生成文档」同一个共享实现**（261112 task-91 用户裁决）：`src/components/app/PublishDocDialog.tsx`（浮动窗、样式 `styles/app/dialogs.css` 的 `.publish-doc*`）。只选知识库（笔记本）这一层、**不选分组、不出现日记本**、**标题默认日期键但可改**；确认后先 `move` 再 `rename`（日记条目不接受改名，AGENTS §3#25），失败一律可见（移动失败不动标题；改名失败明说「已移出、但改名失败」），随后刷新目录树。移动端目标选择仍用 `MoveTargetTreeSheet`。
- **「转为小记」实现口径（261113 用户裁决 = 复制 + 原稿进回收站，两端同语义）**：桌面 `electron/diaryQuickNoteConversion.ts` / 移动 `src/mobile/diary/diaryToQuickNote.ts` ——
  1. 两端只接受日记空间里的 `doc` 条目。其它类型提示先转为文档。
  2. 两端共用 `planDiaryAssetTransfer`，核对原样、单编码和双编码的本日记资源地址，只改写实际复制的引用，保留同名文字、外链和所有卡片。现有接口继续返回空的 `droppedKinds`。
  3. **资产 = 复制正文引用到的文件**到小记资产目录（`quick-notes/assets/<newId>/`）；**原资产保留**，原稿从回收站恢复后仍完整；
  4. 桌面逐件暂存再写小记导入日志并提交，普通附件用 64 KiB 共用缓冲区校验，图片逐件提取尺寸。Android 顺序复制，再写小记。目标保存成功后才软删原稿。复制或软删失败时撤回本轮目标，派生搜索索引失败时保留已提交结果，等后续对账。
  5. **正文引用的资产文件缺失 ⇒ 整篇拒绝**（不产生指向不存在文件的半成品；原稿与其它资产原样保留）；
  6. **提示文案**：`diaryToQuickNoteNotice(...)` →「已转为小记（含图片/附件）；日记已移入回收站，可恢复」；纯文本镜像 = 标题 + 正文纯文本（预览/搜索/降级显示）。
- **两端入口都先确认**（说清「复制一份到小记、原稿进回收站可恢复」）：桌面条目右键 → `useConfirm`；移动端条目 ⋯ → `confirmMobile`。
- **目标选择器支持调用点文案**：261110 给移动目标树加了 `title` / `confirmLabel` / `description` 可选参数（普通移动仍用默认「移动到… / 移动到此处」，render 测试锁默认值不回归）；261112 起桌面转文档改用共享 `PublishDocDialog`，传 `heading="转为文档"` / `confirmLabel="转为文档"` / 自己的 `description`，AI 写作「生成文档」用默认口径。
- **不做**：不自动清理搬空后的年/月分组（空分组无害，清理由用户或以后统一做）；不提供「转回日记」的专用动作（见上：日记本不是移动目标，无法移入）。

## 搜索

- 日记 = 文档 ⇒ 已在 FTS5 索引里，桌面 ⇧⌘F 与移动全库搜索天然命中（**验证即可，不新增索引**）。
- 日记空间提供「搜索日记」入口（261231 D7 文案纠偏；aria/title 统一为「搜索日记」，不再写「全库范围，含日记」）：复用现有全局搜索面板。**261217 起桌面搜索按来源空间默认筛选**：`searchSpaceForWorkspace("diary")` = `diary`，App 传 `searchInitialSpace` + `searchDiaryNoteIds={diaryNoteIds}`；结果沿用既有 `<mark>` 高亮，无结果只提示「当前只在『日记』中搜索」（**不新增范围切换、不改 FTS/索引、不改主进程 search_notes**）。
- 移动端 `SearchSheet` 同样按当前 tab 默认空间并提供 `diaryNoteIds`（261217 已实现；本轮不动）。
- **不打标**：空间内不提供标签入口；标签空间不聚合日记。

## 不做（v1，别再立项）

缺天提示 / 缺天红点 / streak / 提醒 / 通知 / 月度统计 / 心情·天气·位置字段 / 默认日历首页。
理由：§3#17 三问未过；且会滑向「愧疚经济」。**注意口径变化（261231 用户批准 D9）**：日历经既有 `CalendarPanel` 的「轻量月历浏览」已放开 —— 只给有日记的日期画中性点、点日期进当天条目面板（打开最新 / 再写一篇）；仍**不做**照片缩略、缺天红点、连续天数、提醒、月度统计，也不把日历做成默认首页；月历仍是辅助入口，年/月树仍是唯一主导航。多维表日期字段与日记继续共用同一原语（`.ln-calendar*`），不造第二套月历。

## 护栏（必须有的测试）

1. `src/core/diary.test.ts`：日期键严格性、闰年、本地日期不跨 UTC、分组、wire 显式写 null、多本取首、条目分类、幂等 plan、重复文档告警；261231 增加人话日期（星期 / 今日卡日期 / 阅读完整日期）、今日摘要、某天条目最新排序、时刻回落、往年今日（跨年 / 同月同日 / 同日多篇 / 2 月 29 日 / 无匹配）、月历日期集合。
2. 存储片：`diary_open_date` 幂等（连点两次只有一篇）、事务回滚（建组失败不留半成品）、`space` 不进非笔记本节点。
3. wire 片：`folders[].space` 往返（发布写 null / 应用缺字段当非日记）、便携包与整库备份保留 `space`。
4. UI 片：文档空间树不含日记本；日记空间左栏年/月来自 `core.diary`，不在组件里重算。
5. 移动片：schema 版本门 +1 生效、第 4 tab 不破首页 5 槽构图、tab 切换不改 `switchTab` 既有语义。
6. **新建语义（261110）**：`diaryPage.render.test.tsx`（＋ = `mode:"new"`、日历选任意日期 = `new`、主按钮 = `open`、连点只发一次）+ `diaryRepository.test.ts`（`new` 恒新建 / `open` 幂等 / 月组已存在时新篇落月组而不是日记本根）。
7. **默认空间（261110）**：`components/model/defaultSpace.test.ts`（桌面：默认文档、非法值回落、键前缀不进 AppSettings、三处接线）+ `settings/defaultSpace.test.ts`（移动：默认小记、非法回落、删除即回落默认、不进 S3）；桌面还有 `settingsSearch.test.ts` / `settingsGroups.test.ts` 同步项。
8. **返回落点（261110）**：`mobileDiaryWiring.test.ts`（仅日记来源记 tab，关闭回日记页签；其它入口仍回知识库；来源用完即清）。
9. **261231 桌面日记体验（D1–D9）**：
   - `DiaryWorkspace.render.test.tsx`：今日卡（D1/D3：写今天 = `onWriteToday`、再写一篇 = `onCreateEntry`、aria「写今天的日记 / 继续写今天的日记 / 再写一篇今天的日记」）、空态去技术化且不放第二个同义「写今天」（D2）、条目行日号 + 星期/今天 + 同日多篇时刻 + 完整日期在 title/aria + 行尾 ⋯ 菜单（D4）、日历选日期 0 篇确认 / ≥1 篇当天面板（D5）、往年今日默认折叠/展开排序/点击打开/无匹配不占位（D6）、搜索入口「搜索日记」（D7）、月历中性点（D9）。
   - `DiaryWorkspace.reading.render.test.tsx`：主区人话日期（H2）+ EditorTab 仍收 `YYYY-MM-DD`、`titleReadOnly`、无改名入口，锁定态与异常标题回落（D8）。
   - `DiaryWorkspace.reloadKey.render.test.tsx`：同步外部刷新仍按 `noteId-reloadKey` 重挂载（回归）。
   - `diaryPrompts.test.ts`：写作提示静态离线、同一天稳定、无中点、无副作用（D2）。
   - `diaryWorkspace.test.ts`：D1 选 A 的源码护栏（主操作 open / 新建入口 new、触发日记空间）、D7 App 默认空间接线、D8 仅 `.diary-main` 作用域（不改 `EditorTab.tsx` / `app/editor.css`）、D9 共享 `CalendarPanel hasDot`。
   - `CalendarPanel.render.test.tsx`：`hasDot` 只给标记日期画中性点、不传无点、点击语义不变（D9 向后兼容）；既有 `RecordPanel.render.test.tsx` / 搜索面板用例回归。
   - `searchPanelDiaryScope.render.test.tsx` / `searchPanelSpaces.render.test.tsx`：日记默认空间、`<mark>` 高亮、空态引导（D7 验证既有实现）。

## 来源（机制参考，不是抄实现）

思源 v3.8.4：路径模板 + IAL 标记 `custom-dailynote-YYYYMMDD`、先查后建的幂等、模板只在新建时套用（`kernel/model/file.go:1436`）。**它的坑不学**：中间路径段变成真文档 / 内核写死 `time.Now()` 无法补写 / 幂等键是标题路径 / 日记本只存在前端 localStorage。

## 实现落点（261109 交付）

| 层 | 文件 |
| --- | --- |
| 判据 | `src/core/diary.ts` + `diary.test.ts`（22 例） |
| wire | `src/core/s3v3/protocol/s3v3Index.ts`（`LakeFolderEntry.space` + 校验归一）、`plan/plan.ts`（发布映射） |
| 平台端口 | `src/core/s3v3/state/platformPort.ts`（`SyncFolderRow.space`）、`state/deviceStore.ts`（投影 + 变更判定） |
| 桌面存储 | `electron/diaryStore.ts`（单事务 ensure）、`electron/ipc/registerDiary.ts`、`electron/schemaInit.ts`（列 + ALTER）、`electron/noteQueries.ts`/`noteMetadataRepository.ts`（读写 space） |
| 桌面 UI | `src/features/diary/`（`DiaryWorkspace` / `diaryTree` 树过滤与 id 映射 / `diaryOpen` IPC 端口 / `diarySearch` / `diary.css`）、`App.tsx`（空间挂载 + 树过滤 + 搜索收窄；⌘3 在 `useDesktopLifecycle` 的 ⌘1–5 表里）、`DesktopTopBar.tsx`、`styles/chrome.css` |
| 移动 | `src/mobile/diary/`（`diaryRepository` 单事务 ensure + `mode` / `DiaryPage`）、`bridge/diary.ts`、`ui/MonthCalendar.tsx` + `ui/monthCalendar.css`（月历原语）、`data/schema.ts`（v12）、`home/tabPager.ts`（4 tab）、`settings/SearchSheet.tsx`（`scopeNoteIds`）、`settings/defaultSpace.ts` |
| 默认空间（261110） | 桌面 `src/components/model/defaultSpace.ts` + `SettingsPanel`「启动」组 + `desktop/useDesktopShell.ts` 初值；移动 `src/mobile/settings/defaultSpace.ts` + `SettingsDrawer`「常规」行 + `MobileApp` 初始 route |
| 搜索 | 复用既有 FTS + `SearchPanel.scopeNoteIds` / `SearchSheet.scopeNoteIds`（纯显示层；**不新增索引**） |

**已知边界**：桌面与移动各自只有一份编辑器宿主（日记空间与知识库同篇互斥，见 `App.tsx` 的 `libraryTabs`）。**移动端返回落点已修（261110）**：从日记条目进工作区后，返回（页面返回 / 安卓返回键两条都走 `useRouteTransition.onClosed`）回「日记」页签；其余入口（首页/搜索/置顶/笔记本）仍回「知识库」。

## 删除与恢复（261110）

- **删除** = 移入回收站（软删，可恢复）；两端入口：日记条目右键 / 移动端条目 ⋯ →「删除」，走**既有**删除确认与 `deleteTreeNode`，不新造删除路径。
- **恢复 = 原路返回**（用户定稿原则：**没转换就"从哪来回哪去"**）：
  1. 原父（年/月分组）还活着 ⇒ 原位返回（既有行为）；
  2. 原父被删/也在回收站、且来源是日记本 ⇒ **按标题日期把 `年 → 月` 分组补回来**再放进去（桌面 `ensureDiaryGroupsForRestore` / 移动 `ensureDiaryRestoreGroup`）；
  3. 标题不是日期（异常数据）⇒ 回日记本根（时间线仍按标题派生，不受影响）；
  4. 普通文档且原父不可用 ⇒ 既有回落（活跃笔记本），不受影响；
  5. 已「转为小记」的源文档在**回收站**（可恢复；恢复后回到日记空间，原稿的资产仍在）；目标小记是另一条独立数据。
- **来源判据单一来源** `electron/trashDiaryOrigin.ts`（移动同义实现）：沿 `deleted_from_parent_id → parent_id` 回溯，**只认 `space="diary"` 的笔记本，绝不看标题**（标题写成日期的普通文档不得被当成日记）。
- **回收站徽标**：文档行显示「日记」（桌面 `.badge` / 移动 `.mb-tag`），来源同上。
- 已知边界（P2）：日记本自身也在回收站时，恢复单条日记无法落回日记空间（会走既有回落），应先恢复日记本。

## 交互补充（261110）

- 一天多篇（261231 两端）：**写今天 = open 幂等**（今日卡主按钮 / 空态无第二入口）、**再写一篇 / 今天再写一篇 / 0 篇确认新建 = new**；**日历 = 先识别已有条目**（0 篇走「新建」确认，≥1 篇列当天条目 + 打开最新一篇 / 再写一篇）。应用内月历桌面 = kit `.ln-calendar*` + `CalendarPanel`（261231 起带 `hasDot` 可选点标记），移动 = 共享原语 `src/mobile/ui/MonthCalendar.tsx`（已有 `hasDot` 打点，261231 D5 起选日期同样先识别已有条目，不直接写库）；多维表日期 Sheet / 日历视图 / 日记共用各自端的同一月历原语。
- **移动端页头三个入口，左→右 = 搜索 / 日历 / ＋**（261110 用户点单；＋ 永远最右）。**桌面 261231 起**：空间头右侧 = 搜索 / 日历 / 更多（日记本设置）；**新建今天升级为今日卡**（主按钮「写今天 / 继续写今天」= open 幂等；已写时「再写一篇」= new）；不再有头下全宽按钮。桌面顺序护栏见 `DiaryWorkspace.render.test.tsx`，移动见 `diaryPage.render.test.tsx`。
- **移动日记页版式（261110 v2）**：玻璃页头 + 白卡分组（今日卡 / 年段卡）+ 行内 ⋯；行主区是**真按钮** `button.mb-set-item__main`（`kit.css` 有对应 reset —— 移动端没有全局 button reset，别再用 div 代按钮）。
- **「默认空间」（261110，两端各一份，仅本机）**：启动落在哪个一级空间。桌面 5 个空间、默认「文档」，键 `lakex-local-notes-v3.default-space`（`src/components/model/defaultSpace.ts`）+ 设置 → 常规 → 启动；移动 4 个 tab、默认「小记」，键 `lakex-local-notes-mobile.default-space`（`src/mobile/settings/defaultSpace.ts`）+ 设置 → 常规。**不进 S3 / wire / 同步**，两端可以不同；值非法/未设置一律回落默认。
- **标题只能是日期**：改名入口对日记条目直接拒绝（`core.isDiaryEntryNode`）。
- **独立 tab**：`OpenTab.space` 标记；缺字段的旧 tab 按「当前树里是不是日记条目」回落分流；日记 tab 条有自己的关闭全部 / ▾ 切换器 / 右键菜单（复用 `TabContextMenu`：关闭族 + 钉住，钉住置顶且免批量关闭）。
- **tab 上限按空间独立**（261110 用户定稿）：文档与日记各算各的（各 ≤ 设置值，上限 16），开 7 个日记 tab 不占文档的额度；**日记 tab 不进会话**（退出/重开后不自动恢复，文档空间仍按「退出时关闭全部标签」设置决定）。
- **左栏可拖**：`SplitPane` + `SplitHandle`（宽度设备本地 `split.diary-rail`；最小 200）。**注意 flex 子项必须 `min-width:0`**，否则内容会把宽度顶住、拖拽看起来"完全无效"。

## 261231 空间体验批（D1–D9，桌面 + 移动 D5/D9 对齐；用户批准）

> 依据 `docs/SPACE-UX-PROPOSAL.md` §8。用户 261231 批准全面实施（含 D1 选 A、D3 今日卡替换全宽按钮、D5 日历识别已有、D8 阅读排版、D9 轻量月历）；后续裁决「不做专注模式、不做多词、不做知识库最近打开；其他继续」，移动端 D5 对齐随 task-16 完成（D9 移动端 `hasDot` 早已存在，本轮核对保留）。**数据模型 / S3 / wire / 日记本不可变 / 两个跨空间出口 / 标题即日期契约全部不变**；两端 UI 偏好均不新增任何存储键（折叠态等仅组件内会话态）。

### D1 写今天 = open 幂等（选 A）

- **主按钮**（今日卡）= `onWriteToday(todayKey)` → `handleDiaryWriteToday`：`planDiaryOpen` 命中已有 → 打开最新一篇（不新建）；没有 → `diary_open_date`（默认 `mode:"open"`，主进程单事务 ensure，连点只产生一篇）。**「最新」统一为创建时间倒序**（同日多篇最新写的在前；缺 `createdAt` 的旧数据回落 `updatedAt`），与时间线 / 当天面板 / `diaryEntries` 同一口径（261231 对齐 `planDiaryOpen`；编辑旧篇不再把它顶成「最新」）。两条打开路径都显式传 `diary` 空间（tab 归日记页签条，261231 同时修正旧的不带 space 打开路径）。
- **新建今天 = 独立入口**：今日卡「再写一篇」（已写时出现）、日历选当天后的「再写一篇」、条目 ⋯「今天再写一篇」、日历选 0 篇日期的「新建」确认 → 全部走 `handleDiaryCreateEntry` → `diary_open_date(dateKey, "new")`（永远新建）。
- aria / title：主按钮 =「写今天的日记」/「继续写今天的日记」，次按钮 =「再写一篇今天的日记」；「再写一篇」可见文案不含日期键（日期在今日卡日期行）。
- 护栏：`DiaryWorkspace.render.test.tsx`（按钮语义）、`diaryHandlers.render.test.tsx`（handler 运行期：已有直接开、没写走 open、新建走 new、都按 diary 空间开）、`diaryWorkspace.test.ts`（源码）；存储侧既有 `diaryStore.test.ts` / `diaryRepository.test.ts` 的 open/new 幂等用例继续有效。

### D2 空态去技术化

- 保留标题「今天还没有写」；删除「日记按天一篇，标题就是日期」「与文档同一套存储」「还没有日记本」等机制说明；换为「记录今天的一件小事、一个念头，或一句总结。」+ 一条静态离线、当日轮换的「今日一问」（`diaryPrompts.ts`，按日期键稳定取一条，**绝不自动写进正文**、不建文档、不读正文/不联网）+ 次级「从日历选一天」。
- 今日卡已承担主 CTA ⇒ 空态**不再放第二个同义「写今天」按钮**（避免一屏两个「写今天」）。空态的「从日历选一天」只打开既有日历浮层，不新增日期选择器。
- 不显示连续天数 / 未写红点 / 历史未写。

### D3 今日卡（替换头下全宽按钮）

- 槽位：`SpaceHeader` 下、年/月树上方；**替换**上一轮 `.diary-new` 全宽主按钮，不叠加第二个入口。
- 内容：`今天` + 人话日期（`formatDiaryDayLabel(todayKey)`，如「12 月 31 日 周三」）+ 状态（`已写 N 篇，可继续写` / `还没有写`）+ 主按钮「写今天 / 继续写今天」+ 已写时「再写一篇」。不显示 streak、未写红点、历史未写；不自动建文档、不抢焦点。
- 数据与移动端今日卡同一口径：`core/diary.ts` 的 `formatDiaryDateKey` / `diaryTodaySummary`（内含 `diaryEntriesOnDate` + `formatDiaryDayLabel`）/ `diaryEntryClock`；**桌面不直接 import `DiaryPage.tsx` 私有变量**。移动端 `DiaryPage.tsx` 在 task-16 只改 D5 日历分流，仍保留私有 `dayLabel` / `entryClock`（输出与 core 新函数一致；后续可无痛迁移）。

### D4 条目行降噪 + 行尾 ⋯

- 可见内容：日号（等宽数字）+ 星期（今天显示主题色「今天」）+ 同日多篇 `HH:mm`（单篇不显示时刻）；**不再显示每行完整 `YYYY-MM-DD`**；完整日期保留在 `title` 与 `aria-label`（同日多篇 aria 带时刻）。
- 行结构：`div.diary-entry.ln-row[role=treeitem][tabindex=0][aria-selected]`（沿用目录树 `TreeRowFace` 模式；Enter/Space 打开、`aria-label` 完整日期）；行尾常驻 `.diary-entry__more`（`.ln-iconbtn--compact`，`aria-label="日记操作 <日期>[ 时刻]"`）。
- 菜单（右键与 ⋯ 共用同一 `Menu` + `usePopoverPosition`）：打开 / 今天再写一篇 / 转为文档… / 转为小记 / 删除。原有右键动作与二次确认不变。
- 不做摘要（避免整树 N+1 读正文）；行高沿用 `.ln-row`（27px 档）。

### D5 日历选日期先识别已有条目

- 顶部日历按钮 aria/title =「选择日期」（不再写「选择日期新建日记」）；仍只打开共享 `CalendarPanel`，不新增第二套日期选择器。
- 选日期后：**0 篇** → 保留原 `.diary-date-picker` 确认（日期键 +「新建」，`mode:"new"`）；**≥1 篇** → 当天面板 `.diary-day-panel`：列出当天条目（时刻，可点打开）+ 主操作「打开最新一篇」（`diaryEntriesOnDate` 首项，按 `createdAt` 倒序）+ 次操作「再写一篇」（`mode:"new"`）。
- 复用既有 `entries` 派生（零新 IPC）；当天面板条目被外部删光时自动回落「新建」确认。
- **移动端 D5 对齐（task-16）**：入口 aria/title 与 sheet 标题都改为「选择日期」；仍复用 `MobileSheet` + 共享 `MonthCalendar`（`hasDot` 保留）与 `SheetFooter`，不新增桥/IPC/schema/CSS：选日期只记录 `selectedDate`，由 `calendarStage` 决定阶段 —— ≥1 篇 → 当天面板（`diaryEntriesOnDate` 新→旧，`.mb-list-item` 行显示「写于 HH:mm」+ 点行打开该篇）；footer =「返回日历」（次要）+「再写一篇」（次要，`mode:"new"`）+「打开最新一篇」（主操作，第一项，复用 `openEntry` 的 viewer 口径）；0 篇 → 新建确认（`EmptyState` 说明 +「返回日历」/「新建」；点「新建」才 `mode:"new"`）；返回日历保留当前月游标；不再点日期直接写库。桌面/移动的 0 篇确认形态不同（桌面仍用 `.diary-date-picker` 原确认），语义一致。

### D6 往年今日

- 纯函数 `diaryOnThisDay(entries, todayKey)`：同月同日、年份不同；年份倒序、同日多篇按创建时间倒序；2 月 29 日只在今天也是 02-29 时匹配（不落到 02-28）；无匹配返回空。
- UI：仅当有匹配时在今日卡下方、年树上方显示可折叠一行「往年今日 N 篇」（默认折叠）；展开列出「年份 + 时刻」，点击打开；无匹配不占位、不通知、不自动跳转；不新增 schema/wire、不读正文。

### D7 搜索文案与文档纠偏

- 日记入口 aria/title 改为「搜索日记」；`DIARY.md` 旧「全库范围」口径已更新为 261217 空间默认筛选口径。
- 范围行为复核（既有实现，不改 FTS/索引）：App 传 `searchInitialSpace={searchSpaceForWorkspace(desktopWorkspace)}`（diary → 日记）与 `searchDiaryNoteIds={diaryNoteIds}`；结果 `<mark>` 高亮；空结果提示「当前只在『日记』中搜索」。测试见 `searchPanelDiaryScope.render.test.tsx` / `searchPanelSpaces.render.test.tsx`。

### D8 阅读排版（仅展示层）

- 主区顶部 `.diary-readhead` 以人话日期展示（`formatDiaryHumanDate(activeTab.title)`，如「2026 年 12 月 31 日 周四」；异常标题回落显示原标题）。**存储标题仍是 `YYYY-MM-DD`**：EditorTab 仍收 `title={activeTab.title}` + `titleReadOnly`，不开放改名；搜索 / 导出 / tab 标题仍以日期键为准。
- 作用域仅 `.diary-main`（`diary.css`）：隐藏正文内旧的机器日期 `.doc-title-row`（只读、无动作，不会丢入口）；阅读列宽 `max-width: 760px` 居中（编辑态 `.ne-editor-wrap-content` 与锁定态 `.ne-viewer-body`），行高 `--lake-line-height-reading`；补齐日记主区编辑器宽度链（`min-width: 0` / 宽度 100%）。
- **不改 `EditorTab.tsx` / `styles/app/editor.css`**；不影响知识库、回收站、历史预览。专注模式按 261231 二轮用户裁决不做（F11 全局联动 / D8 专注均不继续；本地 F11 空间内专注保留既有实现）。

### D9 轻量月历浏览

- 共享原语 `CalendarPanel` 新增**可选** prop `hasDot?: (dateKey: string) => boolean`（不传 = 不打点；多维表日期字段等既有调用零改动、语义不变）；`kit.css` 的 `.ln-calendar__day` 加 `position: relative`，新增 `.ln-calendar__day-dot` 中性小圆点（`currentColor`，选中日自动反白；仅视觉、`aria-hidden`、不拦截点击）。
- 日记把 `entryDateKeys`（`core.diaryEntryDateKeys`）喂给 `hasDot`；点日期进入 D5 当天面板；「选日期新建」降为 0 篇确认 / 当天面板「再写一篇」；不显示缺天红点、不做连续天数 / 月度统计 / 提醒 / 照片缩略；无新路由、不造第二套月历。
- **移动端 D9 核对（task-16）**：HEAD 的 `MonthCalendar` 已有 `hasDot`、`DiaryPage` 已用 `entryDateKeys` 打点（D9 已在）；本轮只同步 `MonthCalendar` 注释（点日期 → 当天面板 / 新建确认），**未改其行为/CSS**，`diaryPage.render.test.tsx` 保留并加强打点断言（有日记日期有点、空日期无点）。
- 已知边界：桌面月历点标记仅在当前月内展示（跨月翻页按月计算，天然只标当月）；移动端 `MonthCalendar` 为周一起始 42 格（与桌面 `CalendarPanel` 的周日首列布局不同，两端月历本就不共享视觉，只共享交互语义）；移动端 `DiaryPage` 仍保留私有 `dayLabel` / `entryClock`。
- **集成验收（lead，261231 二轮 Android `lake_mobile`）**：`bash scripts/android-build.sh --sync --install` 装包实测 —— 日历选 2026-12-31（空）→ 新建确认（返回日历 / 新建）；新建一篇后日期有点；再选 → 当天面板（写于 16:17 / 返回日历 / 再写一篇 / 打开最新一篇）；截图 `../lakex-toolbar-review/followup-mobile-d5-*.png`。

### 本批文件与边界

- 改动（桌面 D1–D9）：`src/core/diary.ts`（共享日期/今日/往年今日/日期集合纯函数 + 测试）、`src/features/diary/DiaryWorkspace.tsx`、`diaryPrompts.ts`、`diary.css`、`DiaryWorkspace.render.test.tsx`、`DiaryWorkspace.reading.render.test.tsx`、`diaryHandlers.render.test.tsx`、`diaryWorkspace.test.ts`、`src/hooks/useDiarySpaceHandlers.ts`、`src/components/ui/CalendarPanel.tsx`（兼容 `hasDot`）、`src/styles/kit.css`（`.ln-calendar__day-dot`）、`CalendarPanel.render.test.tsx`、`searchPanelDiaryScope.render.test.tsx`、`docs/DIARY.md`。
- 改动（移动端 D5 对齐，task-16）：`src/mobile/diary/DiaryPage.tsx`（选日期阶段：当天面板 / 新建确认 / 返回月历；aria/title/注释同步）、`src/mobile/diary/diaryPage.render.test.tsx`（D5/D9 用例）、`src/mobile/ui/MonthCalendar.tsx`（仅注释同步，无行为/CSS 改动）、`docs/DIARY.md`。
- 未改：`src/App.tsx`（现有 props 足够，无需新接线）、`src/features/editor/EditorTab.tsx`、`src/mobile/**` 除上述 D5 文件、数据模型 / S3 / wire / 桥 / IPC / schema / `package.json`。
- 视觉红线：只复用 `--lake-*` 令牌与 kit `.ln-*` 原语 / lucide 图标；0.5px 边；hover 无过渡；无内联 style；界面文案无中点「·」；桌面专属 CSS 局部增量，移动端不加载。
