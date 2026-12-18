# HANDOFF.md — LakexLocalNote 项目交接（唯一权威交接文档）

> 写给完全没有上下文的新会话。接手顺序：**README（根）→ 本文件 → AGENTS.md（根，长期红线/机制）**。
> 本文件记录当前基线、已知风险、实际待办和近期核验结果。历史实现批次见 Git 与同级审计目录的原稿。
> **当前状态以 §1（基线）/ §2（风险）/ §3（待办）为准**；§0 抬头状态只作批次历史。261112 第二轮裁决（Q01–Q27，最终）见 docs/audit-261112/00-MASTER-PLAN.md 附录 E（保留件，分册已删）。
> 移动端（Android）的构建 / 安装 / AVD / CDP / 门禁 / 点按口径 = [docs/MOBILE-OPS.md](MOBILE-OPS.md)；桌面会话不要改它，移动端会话不要改桌面文件。

## 0. 最新交接（最近 3 个批次；更早的见 git）

- **261218 · 「移动端无变更却待上传 / 桌面端动不动变蓝待拉数据」根因与修复（v2.0.5，tag 已推）** ：桌面日志：10:32:06/12 用户两次恢复回收站（10:32:26 gen86 上传 8）后，移动端在 10:32:38-39 连发 gen87/88 两个空代 pointer；88 与 86 的 lake/quickNotes commit 完全相同，仅 4 篇恢复文档+1 个恢复目录把 `trashedAt:null,deletedFromParentId:null` 显式写回（桌面索引省略空字段）。移动 `hasPendingUploads` 把 `deleted_notes.purged_at` 存在且 id 回到 baseline 当作「purge 待上传」：远端显式恢复后本地 purge 墓碑没退役（`loadState` 每轮又从 DB 墓碑造回 intent），金色待上传永久挂住。桌面 `probeRemoteAhead` 只看 `pointer.generation > baseline.generation`，同 commits 的空涨代 ⇒ 永久 remoteAhead 蓝色「有云端变更」；点同步时 commit 相同不发布、基线也不推进（原判据只在 commit 变时 saveBaseline）⇒ 永远蓝。修：新增 `S3v3DeviceStore.retireRestoredTombstones`（桌面 `syncState.pruneTombstones` / 移动 `DELETE FROM deleted_notes`）；engine 在 `hasExplicitRestoreSince` 或本地已活跃（已接受恢复的自愈）时清 superseded purge intent 并退役墓碑；纯拉取轮推进基线加 generation 条件（同 commits 高 generation 也推进）；`probeRemoteAhead` 不再把 commits 全同的 generation 空涨判成 remoteAhead。回归：混合端「桌面删→移动 purge→桌面恢复→移动同步」后 `hasPendingUploads` 必须 false、`deleted_notes` 清零；probe 的 generation 空涨 false；`tsc --noEmit`、`tsc -p tsconfig.electron.json` 0；全量 1210 files / 7938 pass / 35 skip。v2.0.5 提交 `dca517d3`、注解 tag `v2.0.5` 已推 Gitee/GitHub；GitHub Release run 50213106320 已触发（发布结果待核）。
- **261218 · v2.0.4 已发布。** 发布提交 `e6e3857d` / 注解标签 `v2.0.4` 已推 GitHub/Gitee。GitHub Release 2026-12-18 10:09 CST，资产 8 个：macOS arm64/x64 dmg+zip、Windows exe、Android release APK、latest.json、release-body.md；已核对 latest.json：version 2.0.4 / versionCode 21004。Actions run `50206244166`：macOS / Windows / Android / Publish Release 全部 success；Gitee Mirror 仍 skipped（未配 GITEE_TOKEN，Gitee 只有代码与 tag）。本版内容：两端设置重新分组；移动回收站 tab 计数/保留天数位置；云同步图标方向色；AI 快捷入口新会话；macOS 红叉隐藏后台 / Win-Linux 关闭到托盘。
- **261217 · 回收站层级「散裂」根因（旧主进程，不是数据丢失）。** 用户 screenshot 的桌面窗口来自 11:42 启动、仍在跑 2.0.2 的 dev 主进程（`getSystemInfo().app.version = 2.0.2`；`ps` 主进程 start=11:42；日志 `start version=2.0.2`）。2.0.2 的 `TrashRepository.list()` 是 `parentId: row.parent_id`（回收站扁平化后全 = notebook-trash）；2.0.3 已改为 `trashParentOf(row.parent_id, row.deleted_from_parent_id)`——用户数据当前 14 行的 `deleted_from_parent_id` 完整（`01-生活` → 6 篇、`向量数据库` → 6 篇），8 条 `remote_purged` 冲突正常、本地副本保全。数据副本跑 2.0.3 安装包/当前代码：`listTrash()` parentId 正常，显示两棵根树（`01-生活` 全标仅本地；`向量数据库` 内 2 篇仅本地），可展开。**结论：升级/切换代码后必须 ⌘Q 完全退出并重启主进程；只热更新 renderer 会继续用旧 main，回收站再平铺。** 截图 `safety-window-review-261217/desktop-trash-hierarchy-after-full-restart.png`。
- **261218 · 关闭按钮对齐思源 `closeButtonBehavior=1`：mac hide；Win/Linux 最小化到系统托盘。** 用户反馈点叉后 Dock 运行点消失；对照本机思源配置 `closeButtonBehavior:1`（最小化到系统托盘）及其分支 = `win.hide()`。macOS：`win.on('close')` `preventDefault`，非全屏 `win.hide()`，全屏先 `win.setFullScreen(false)` 等 `leave-full-screen` 后 hide；`before-quit` 才允许真正关闭；`focusOrCreateMainWindow` / createWindow existing 分支 `isVisible() false → show()`。Win/Linux：新增 `electron/window/appTray.ts`（用已打包 `electron/boot-poster.png` 16px 建 Tray，只在 win32/linux 建）；close → `preventDefault; win.minimize(); win.hide()`；托盘 click 切换显示/隐藏（`isMinimized` 先 restore 再 show+focus），右键菜单「显示/隐藏主窗口」+「退出 LakexLocalNote」→ `app.quit()`；`show/hide` 刷新菜单；`closed` 时 destroy；托盘创建失败回退原 window-all-closed 退出。验证：窗口护栏 9 tests；全量 1210 files / 7935 tests；mac 隔离实例手测 close 后进程存活+二次启动唤回；Win/Linux 仅源码/类型/测试（未在 Windows/Linux 真机跑）。
- **261217 · 设置项两端重新分组（用户批准，已随 v2.0.4 发布）。** 桌面 10 个一级 → 7 个：通用（外观+编辑器+标签页/附件/空间/启动+快捷键；原「外观」「快捷键」入口取消）/ 同步与云端 / 备份与恢复（并入「数据与历史」的 5 个历史快照项，HistorySection 插在「迁入迁出」前）/ 清理与维护（原「数据维护」）/ AI 助手 / 浏览器端 / 关于与更新（原「关于」）。移动根页 → 搜索 + 6 个：通用（外观并入编辑器）/ 同步与云端 / 备份与恢复（历史并入；卸载与换机从关于移来）/ 清理与维护（回收站列表+保留天数、资源、清理缓存、数据诊断合一；云端未引用文件移到同步→云端回收；`TrashRetentionItem` 从 S3 移出）/ AI 助手 / 关于与更新。内部 settings category id：editor→general，appearance/shortcuts→general，history→backup。验证：双 tsc、全量 1210 文件/7933 tests、设置相关 33 文件 202 tests；隔离桌面 Electron scheme 实例五页 + 搜索旧词验证 10/10、Android lake_gate 实机新菜单/五页截图（部分检查为脚本文案误判，实图正常）。
- **261217 · v2.0.3 后反馈修复（已随 v2.0.4 发布）。** ① 移动回收站不再放「保留天数」设置（它控制文档/日记进入回收站后自动彻底删除的共享保留天数）；设置项移到「云端与同步 → 回收站」独立分组（`TrashRetentionField.tsx`）。② 移动回收站「文档 / 小记 / 日记」tab 加当前数量徽标（与桌面 `ln-tabs__count` 同形、移动自有 `.mobile-trash-tab-count`）。③ 云同步图标方向色：待上传醒目金 `--lake-cloud-upload`（浅 #b87400 / 深 #fbbf24），待下载醒目蓝 `--lake-cloud-download`（浅 #2563eb / 深 #60a5fa），桌面 pending 也按 `pendingDirection` 分 upload/download。④ 修复 Android 长按图标「AI 提问」不新建会话：AI 页懒 chunk 未就绪时旧 effect 已把 pending 信号清掉；新增 `MobileAiPage.onReady` + `aiReady`，等 actionsRef 可用后再 `newChat()/openConversation()`。验证：双 tsc、全量 Vitest 1210 文件 / 7933 通过 / 35 跳过、core/bundle/mobileui；Android emulator-5568 实机截图（tab 2/1/0、设置搬迁、待上传 rgb(184,116,0)、待下载 rgb(37,99,235)），隔离真实 S3 测试前缀已清 0 残留。
- **261217 · v2.0.3 已发布。** 发布提交 `3c8736b3` 与注解标签 `v2.0.3` 已推 GitHub/Gitee；GitHub Release 于 2026-12-17 18:45 CST 发布 8 个资产（macOS arm64/x64 dmg+zip、Windows exe、Android release APK、latest.json、release-body.md）；已核对 latest.json：version 2.0.3 / versionCode 21003。Actions run `50032698508` 的 macOS、Windows、Android、Publish Release 全部 success。Gitee 的 `GITEE_TOKEN` 未配置，Mirror assets step skipped：Gitee 只有代码与 tag，未同步发行版/APK。
- **261217 · 同步安全窗口 + 长期未同步按新端 cloud-wins（未发版）。** 新增 `SyncSettings.syncSafetyWindowDays`（默认 180，桌面/移动设置页可改）；统一同步墓碑保留窗口（Lake `deleted_notes` / `state.intents`、小记 `purged` / `quickPurges/quickPurgeTimes`）。调用方传 `lastSuccessfulSyncAt`（桌面 `last_synced_at`；移动新增 `syncStatusStore.lastSuccessAt`）——超窗且同目标旧 baseline 在 ⇒ `staleRebase` 强制 cloud-wins：旧 baseline 只读分类（旧有+云端无 → 仅本地回收站；旧无+新本地 → 保留 active 并本轮上传），旧 intents/恢复/待删队列/墓碑让位；bootstrap 底稿 cloud-wins 同口径。无旧 baseline 的首次相遇 cloud-wins、从云端恢复仍保持原语义（无法分类）。实机：桌面隔离双实例 20/20 PASS（stale 触发、新建保留并上传、冲突云端胜、old→cloudDeleted、lastSyncedAt 刷新、设置页 180 截图）；`src/core/s3v3StaleRebase.test.ts`、`s3v3StaleSync.test.ts`、`s3v3QuickPurgeWindow.test.ts` 覆盖。
- **261217 · 回收站重构 review 修复（默认保留策略）。** 没有 confirmed/pending 共享策略的已配 S3 设备，`trashRetentionView` / `localTrashRetention` 回退本地天数（默认 90）而不是 0；`loadTrashRetentionProposal` 在 shared 为空时也 propose 本地天数（含默认 90），首次同步建立共享策略。新增 `src/core/trashRetentionPolicy.test.ts` 与 `electron/trashRetentionDefaults.test.ts`。

- **261217 · 回收站重构完成。** 桌面与 Android 共用回收站子树投影、确认快照清空、共享保留策略与过期判定；设置提议按策略版本 CAS 结算，后台定时器只清本机 `cloudDeleted` 副本，镜像索引由同步在共同基线与最新删除状态上提交过期。彻底删除后恢复使用独立 `restoreId` / `objectVersion`，正文、附件和声明进入 v5 命名空间，恢复后的新版缺附件会重新下载，陈旧 `quickDeletes` 不会再次软删已恢复小记，目录同步保留日记身份。完整同步的声明、正文、资产统一使用上传/下载并发 12/20。最终验证：双 tsc；全量 Vitest；真实 S3 双实例 94/94、三实例 14/14；Android 模拟器 v16→v17 升级 11/11、桌面与 Android 混合端 46/46；真实 S3 5,000 文档 / 10,000 附件规模 1/1（546 秒），各测试前缀残留 0。最终产物真实 UI 冒烟：桌面 Electron 回收站三分区、恢复、彻底删除确认、小记清空、日记分区 10/10；Android 模拟器同等交互 10/10。

- **261217 · 回收站第一批。** 桌面和 Android 共用按原父链投影的回收站树和过期判定。文档与目录的显式恢复由操作标识传播，首次发布该标识后云端指针升级到 5。彻底删除在同步中先移除索引条目，云端对象由深度清理回收。Android 通过带索引的子树查询处理删除、恢复和搜索更新。续项见 §3。

- **261217 · 桌面搜索空间筛选 + 全空间搜索入口。** 新增 `features/search/searchSpace.ts`（全部/知识库/小记/AI 写作/日记 + `searchSpaceForWorkspace`）与 `aiWritingSearch.ts`（复用 `aiWritingList()`，按标题/提示词匹配，≤20）；SearchPanel 加空间 tabs 与既有字段范围叠加，按当前 workspace 默认空间（library→知识库 / quick-notes→小记 / ai-writing→AI 写作 / diary→日记 / 其它→全部）且每次打开重置；`diaryNoteIds` 始终传（知识库排除日记）；AI 命中点击 → App 切 AI 空间 + `pendingAiWritingConversationId` → AiWritingWorkspace `selectConversation(id)`；`DesktopQuickNotes` / `AiWritingWorkspace` 补 `topbarTrailing`，7 个桌面空间均有右上角搜索入口；新增 searchSpace/aiWritingSearch/searchPanelSpaces/desktopTopBarSearchWiring/AiWritingWorkspace.searchOpen 测试。
- **261217 · 移动端 AI 快捷入口 + AI 动态刷新。** ① Android 长按图标：`shortcuts.xml` 去掉「剪切板小记」、顶部新增 `ai-ask`「AI 提问」（`lakexlocalnote-electron://ai-ask`；MainActivity 新增 VIEW intent-filter）；`quickNoteShortcut.ts` 新增 `isAiShortcutUrl` / `subscribeAiShortcut`（冷启动 getLaunchUrl + 热启动 appUrlOpen，1.5s 去重）；MobileApp → 校验 `loadAiEnabled()` + `aiGetSettings()` 的 hasKey/baseUrl/model：已配置 → 切 AI 页 + `pendingAiNewChat` → HomePage effect → `aiActions.newChat()`；未配置/未开启 → toast + 打开设置并直达「AI 助手」（`SettingsDrawer.initialView`）；② 动态刷新：`aiChatStore.refreshSettings()` 改为同时 `set({ enabled: loadAiEnabled() })` + 重读 settings；`useAiSettingsForm.saveAiSettingsForm()` 成功后与 `AiSettingsSection` 开关切换后调用 `refreshAiChatSettings()`（旧实现 enabled 仅首次 init 读一次 ⇒ 必须重启 App）。门禁：双 tsc 0；mobile 407 files / 2128 pass；新增 quickNoteShortcut/refreshSettings/wiring 用例；Android APK 已重装 lake_mobile。
- **261217 · 搜索二改（用户：只做 5 个空间，去掉第二行字段范围）。** 移动 + 桌面：删「全部」页签与整行 全部/标题/正文/标签 字段范围；桌面顺序 = 左侧活动轨默认顺序 **小记 / 知识库 / 标签 / AI 写作 / 日记**，移动顺序同桌面（261217 三改：**小记 / 知识库 / 标签 / AI 写作 / 日记**；底部 Dock 本身未改）；新增「标签」空间（按标签名匹配文档+小记）。能力：知识库/小记/日记 = 标题+正文（移动并发 title+body 去重，桌面 native.searchNotes + filterBySearchSpace），AI 写作 = 会话标题/提示词，标签 = matchTagSearch / bridge tags scope；默认空间按 workspace/homeTab（tags 也映射）；删掉「搜索全部范围」与 broadenToAll；无结果只提示当前空间。相关测试与 HANDOFF 前两条的「全部」描述作废以本条为准。
- **261217 · 移动端 UI 优化批（DeepSeek 输入条 / 搜索入口 / 清透背景）。** ① AI 输入条 DeepSeek 化：输入卡内顶部 textarea「发消息…」→ 底部一行 左「深度思考」pill +「选择文档」pill，右「＋」（附件）+「发送/停止」圆钮（无语音，原语音位=发送）；`defaultAiProviderConfig.thinking` 与 `MobileAiPage` fallback 默认 `disabled`（用户可逐轮开）；② 移动端顶部搜索入口移除（HomePage 与 DiaryPage），设置根页第一项新增「搜索」（`SettingsDrawer.onOpenSearch` → 关设置开 SearchSheet）；③ 移动端搜索增加「空间筛选」：全部/知识库/小记/AI 写作/日记 + 原字段范围（全部/标题/正文/标签）并存；默认空间按当前 homeTab（library→知识库、quick→小记、ai→AI 写作、diary→日记，其它→全部，`defaultSearchSpaceForTab`）；AI 命中复用 `aiChatStore.listConversations(q)` → `MobileAiPageActions.openConversation(id)`（HomePage 待消费）；日记用 `diaryNoteIds`；④ 背景去掉蓝灰渐变/光晕：`--mb-canvas-1/2` 改中性浅面 `#f7f8fa`（深色 `#16181d`，OLED 不变），glow transparent，`.mobile-app`/`.mobile-settings-page` 平铺，玻璃顶栏/半透明白面保留「清透」；测试：mobile 405 files / 2121 pass / 11 skip。
- **261217 · 移动端 11 项修复批（未发版）。** ① AI 空间返回键与其它一级空间一致（删掉专门回小记的 back handler）；② AI 存为文档/小记改走桌面同源 md→Lake 转换（`convertMarkdownToLake`；小记 body 走 `createQuickNote(text, body)`），存为新文档必须先选笔记本；输入条底部双份 safe-area 去掉；③ 回收站：s3v3Merge「无基线 + 本地 trashed 目录」被误判 remote-purged-trash（本地新建后未同步就删的「测试本子」被标云端已删除仅本地、不上传、云端 folders[] 无此本）→ 改判 upload；用正式数据备份后清除误标（tree_nodes.cloud_deleted / state cloud-deleted record），dev 同步 gen79 复验云端 folders=17 + trashed 测试本子、baseline 回填；④ 回收站「云端已删除（仅本地）」徽标改 mini pill；⑤ 设置：更新/清理缓存并入关于（顺序 清理缓存→更新→关于）、历史并入备份与恢复分组、去掉导入；桌面更新并入关于；⑥ 删掉移动端 Markdown 分享导入（含 Android intent-filter 与默认笔记本设置）；⑦ 切换笔记本 sheet 显示节点图标；⑧ 同步：noteTagChangeDirections 把文档/小记标签关联变化计入 uploadedTagLinks/downloadedTagLinks，sync 气泡不再「无变更」；⑨ 首屏小记轻微闪烁：useTabPager 首帧对齐改 useLayoutEffect + width=0 时 behavior auto；⑩ 用户补充裁决：回收站=带回收行为的笔记本 ⇒ 冲突归档小记也同步（archiveLocalToTrash / archiveQuickNote ready_to_sync=0→1，正式数据中 bb4d… 归档 flip 后同步 gen80 上传，云端 qn trashed 6→7）。门禁：双 tsc 0；全量 vitest 1194 文件 / 7,833 通过 / 35 跳过；ui-metrics、check:mobileui、check:bundle、check:core 通过；Android debug APK 已装 lake_mobile。
- **261217 · 桌面三项优化（未发版）。** ① 远端变更提醒：新增 `check_sync_remote`（只读 pointer 的轻量 probe：epoch/generation/commits 对 baseline；失败=null；无 baseline/bootstrap=有）；`useBootstrap` 启动 + 窗口重新聚焦时探测，`SyncStatus.remoteAhead` → 顶栏云图标 pending 色 + CloudDownload 图标 + 「有云端变更」；同步成功清掉；IPC 通道 201→202 并过 parity 护栏；② 回收站小记列表改内容开头：`listQuickNoteTrash` 加 `previewText`（readStoredContent + previewQuickNote），TrashPanel 复用 `quickNoteSummary`（30 字 + …，与活动小记列表同口径），预览头标题同用；③ 小记冲突提示：`sync_conflicts` 加 `local_updated_at` / `remote_updated_at`（ALTER 补列），引擎 recordSyncConflicts 从 localBefore + apply-remote meta 填；面板显示「本地被覆盖版 时间 → 已进小记回收站 / 保留的远端版 时间」，本地更新时间更晚时显示「仍按远端已发布版本优先，可取回本地版」；`supersededNotes` 带 space/时间，同步后 toast 写「小记冲突 N 条：本地版本（…更新）已进小记回收站，保留远端版本（…更新），请确认」+ 查看回收站。用户口径：内容冲突没有可靠跨端时钟 ⇒ 仍先提交者（远端已发布）胜，本地版（哪怕 updatedAt 更晚）归档到小记回收站可恢复。
- **261216 · v2.0.2 已发布。** 发布提交 `4b3e75df6` 与注解标签 `v2.0.2` 已推 GitHub/Gitee。GitHub Release 于 2026-12-16 22:01 CST 发布 8 个资产。Actions run `49808541842` 的 Windows 与 Android 构建通过。macOS 托管构建机排队超时，重跑仍待分配后切换为同标签本地构建，macOS arm64/x64 均通过签名校验和打包应用冒烟。已从公开入口验证 `latest.json`、`versionCode=21002` 以及四端下载和 SHA-256。Android release APK 已验证正式签名与非调试。Gitee 同步了代码和标签。Android 10 态视觉基线一致，桌面旧基线抽查在 v2.0.1 已可复现漂移。
- **261216 · v2.0.2 同步与回收站。** 小记可恢复软删除同步正文和附件。首个可恢复回收站记录启用新版指针，同一 S3 下两端需要先升级。正文不同纯文本段落可以三方合并，重叠时保留本地版本并打开同步记录。Android 回收站按原父链显示并支持文档、小记、日记独立清空。待下载启动或回前台时检查指针，每次从触发时间重新计时一小时。全量回归 7,826 项通过、35 项跳过，桌面与移动混合测试覆盖整棵目录、可恢复小记和冲突留档。
- **261216 · Android 待上传和桌面交互。** 首页与文档工作区共用一个待上传状态订阅，只读 SQLite 元数据和本机同步基线。连续写入合并刷新，小记单条推送收尾后重新判断，保留其它待上传项。小记卡片与编辑页已加标签均为单行横滑。桌面标签目录变更通知小记缓存和已打开的文档属性；目录项菜单以及删除、改名等弹窗保持悬浮目录；对话历史用预填原名的重命名弹窗，活动栏气泡只显示名称和快捷键。桌面回收站按来源分出日记页签，文档与小记各自确认清空，日记保留预览、恢复和单条彻底删除。
- **261216 · v2.0.1 已发布。** 发布提交 `358f32233`，注解标签 `v2.0.1` 已推到 GitHub 和 Gitee。GitHub Release run `49729973506` 的 macOS、Windows、Android 和发布任务全部成功，macOS 打包冒烟与 Android 正式签名、非调试断言通过。发布于 2026-12-16 13:58:53 CST，共 8 个文件。实际下载并校验 `latest.json` 的 `version=2.0.1`、`versionCode=21001`，四端安装包 SHA-256 与 GitHub 文件摘要一致：`LakexLocalNote-2.0.1-arm64.dmg` `16d552f4b887c6dcaf0bc257cd9d31c4adcd7287dd7407138c4a6d59fda6440c`、`LakexLocalNote-2.0.1-x64.dmg` `be5a86b8c6f2ba7192b7b976cfec6a8370ef1b51fea0a69711722a6e32b4912e`、`LakexLocalNote.Setup.2.0.1.exe` `b17e52849eb37b9de9adbce135d71aee99b89bfef4c982089197a2c09b7158e9`、`LakexLocalNote-2.0.1-android-release.apk` `73760042d3c096794a8e208b4f5ba0463fac12499d719beecc8d149bd96e49d1`。Gitee 镜像步骤跳过，Gitee 有代码和标签。
- **261216 · v2.0.1 发版检查。** DeepSeek 网页实际导出的会话已验证可导入 Lakex，两端 AI 设置注明支持。桌面导入、导出和清空集中在设置，侧栏保留历史列表和搜索。macOS ARM64 候选包签名校验、启动冒烟、设置入口检查通过，Android 调试包版本 2.0.1 / 21001 已安装到 lake_mobile 并核对同一入口。全量 Vitest 7,809 项通过、35 项跳过。双端类型、生产构建、核心边界、架构和包体预算、Android release 静态断言及更新清单预演通过。
- **261216 · 桌面 AI 历史管理。** 桌面导入、导出与清空统一放在「偏好设置 → AI 助手 → 对话历史」，左栏保留搜索和历史列表。文件选择器挂在发起请求的窗口。清空有红色危险操作确认，事务删除会话和消息，刷新历史并清理相关置顶与私有图片。隔离开发版验证取消保留、确认清空，开发版及 ARM64 本地候选包验证原生文件选择器。候选包位于 `release/ai-history-desktop/mac-arm64/LakexLocalNote.app`，本地 ad-hoc 签名。
- **261216 · AI 双端附件、设置历史入口和收尾审查。** 两模式都可从文档添加图片附件，或从本机添加图片、PDF、文本和代码，多文档模式额外提供资料选择。两端「设置 → AI 助手 → 对话历史」使用同一 V3 ZIP 导入导出。按用户要求一次性清理升级前本机 AI 聊天和私有附件，后续聊天和 ZIP 导入正常保留。隔离 Electron 与 lake_mobile 核对两个模式下未选资料也可添加文档图片和本机文件，设置页 ZIP 导入导出由上游导入器读回。收口归档 Web/IPC 校验、移动样式原语和表格只读测试断言。全量 7,808 项通过、35 项跳过，双端类型、构建和 UI 门禁通过。
- **261216 · Android 浅色渐变。** 调浅首页与设置共用的浅蓝背景，减弱两侧光晕。固定夹具对照前后 10 态，元素数一致，样式差异只在画布和笔记本封面的光晕。更新快照基线后，知识库首页与云端设置定点复验零差异。类型、移动 UI 和包体检查通过，调试包已安装到 `lake_mobile`。
- **261216 · AI 模式栏。** 「对话写作 / 多文档推理」从空态移到手机首页顶栏下方和桌面 AI 主区顶部。两端复用各自的分段控件，已打开会话也能查看和切换模式。生成期间锁定切换，已有会话保留在历史。桌面收起侧栏后，展开与新对话在同一行，模式控件保持居中。
- **261216 · AI 对话跨端迁移。** 桌面侧栏「历史记录」与 Android「历史对话」共用 DeepSeek chat-demo V3 ZIP，现有库直接导出。导入追加，同 ID 同更新时间跳过，冲突另存副本。完整消息树留在归档，界面打开当前分支。Android 在同一 AI 页提供对话写作与多文档推理，资料只在输入卡选，历史和新对话并入首页顶栏，并取消会话自动淘汰。隔离桌面与 Android 验证 chat-demo 导出 → 桌面 → Android → 空桌面，检查思考、图片原件、当前分支、资料快照和重复、坏包处理。两端 ZIP 也由上游导入器读回。用户已实测从 DeepSeek 网页导出的 ZIP 可成功导入 Lakex。
- **261216 · 桌面 AI 写作侧栏。** 参考 `chat-demo` 将收起入口放在标题右侧，收起后在主区左上显示展开及新对话。沿用 Lakex 图标按钮与排版令牌，收起状态记在本机。隔离 Electron 验证主区加宽、展开恢复侧栏宽度和搜索内容、焦点交接、新对话及重载恢复。
- **261216 · Android 云端说明与表格双击。** 「云端与同步」依次显示服务说明、配置迁移、S3 连接。阅读态双击单元格只选中并静默处理权限拦截，通过顶栏铅笔显式进入编辑。编辑态恢复内核权限提示。Android 16 模拟器验证双击与设置顺序，135 项定向测试通过，更新后的设置定点快照零差异，调试包已安装到 `lake_mobile`。
- **261216 · Android 输入面、标签和返回。** 编辑工具栏避开底部手势区。插入面板沿用键盘高度，内容超出后在内部滚动，系统返回逐层收起表情和插入面板。云端与同步页的配置迁移移到连接表单前。标签详情的小记独立成卡，切回标签空间和同步结束后重读文档关系，从标签详情打开文档或定位小记后可返回原标签。小记、文档及批量打标签共用已选/候选分组，多维表多选使用相同分隔线。隔离 Electron 实测从目录打标签后切回标签空间即时展示。
- **261216 · DeepSeek chat-demo 对话融合。** 桌面 AI 写作、文档助手、Android 对话和历史、两端更新日志与多维表预览使用共用 Markdown AST，支持 GFM、KaTeX、Prism 和 Mermaid，移除旧自研解析与 AI 正文 Lakex 切换。编辑重发、针对回答重新生成在独立历史分支保留原对话。Android 增加多行输入、实际思考参数、可展开思考内容和回复时间。旧文档与导出沿用原生 Lake；MIT 许可随包分发。
- **261216 · AI 写作正文流畅性。** 对照 DeepSeek `chat-demo` 的流式与完成态共用渲染策略。首段正文直接提交，较大增量短时分段显示，标题和普通列表完成后沿用同一 Markdown DOM。隔离 Electron 同一份标题/列表样例中，批量 SSE 的可见更新 15→60 次，最大间隔约 184→100–117 ms。完成态原有约 47 px 的正文高度变化消失，另验公式与任务清单仍可进入 Lakex 只读视图。`[perf] ai.chat` 提供真实端点的首段等待与增量间隔。
- **261216 · AI 写作思考状态与流式回复。** DeepSeek、小米 MiMo 的开关将 `thinking.type` 显式设为 `enabled` 或 `disabled`，每条消息保存当轮模式。回复区按状态显示「已深度思考」或「已思考」和用时，底部显示完成时间。正文照常流式，思考内容随最终结果入库并可展开。隔离 Electron 与本地 SSE 验证两种请求体、状态、时间与展开交互，首段正文从本地端点到界面约 4–11 ms。真实 MiMo 的首段时延待复测。
- **261215 · v2.0.0 已发布。** 发布提交 `58f0a1bc1f87da702847e52ae3ab897fa1a03365`、注解标签 `v2.0.0`，`master` 与标签均已推至 Gitee 和 GitHub。GitHub Actions Release run `49552682163` 的 macOS、Android、Windows 与 Publish Release 四个 job 全部成功，发布页 <https://github.com/gtycoder/lakex-local-note/releases/tag/v2.0.0>。Release 共 8 个资产，更新清单 `latest.json` 为 `version=2.0.0`、`versionCode=21000`，四端校验和：macOS arm64 dmg `7d9046c7a710c9058ce9a98b796446026b24becfc3d8bdd16014a47fca5d228d`、macOS x64 dmg `7eff26d0a36a3969a95d55efe6a670a8fd448757ab8373097ef073e219d4461e`、Windows x64 exe `0afec06bae6f997c63991b4d172c685d62397e2d8c28fe585c5d5d0b80c06b54`、Android release APK `e430c650cea29eea04aae8f211e3798c03547bd77189cfac7916eed66c911dbc`。CI 的 Android 发布签名与非 debuggable 断言通过，macOS 发布包冒烟通过。GitHub secret 未配置可选的 `GITEE_TOKEN`，所以 Gitee 只同步了代码与标签，未镜像 Release 附件。
- **261215 · Windows x64 安装候选。** 从已验证的当前桌面构建产物生成未签名 NSIS 安装包 `release/audit-2026-12-15/LakexLocalNote.Setup.1.8.15.exe`，SHA-256 为 `13a96447da70bad27b2d77f7c8446bfa140cfca5cd93d37f79e9f9c917270557`。从安装器提取的 x64 载荷通过 7-Zip 完整性检查，应用入口、主进程和 preload 与本地构建逐字节相同，已核对 SQLite、Sharp 和两份 libvips DLL 的 PE 架构与实际打包路径。交叉构建使用项目锁定的 Electron 与 Sharp 版本及安装包内的 x64 预构建模块。Windows 上实际安装、首次启动与功能交互仍待验。
- **261215 · Android 真机验收用候选 APK。** `release/audit-2026-12-15/LakexLocalNote-1.8.15-android-audit.apk` 是不可调试的 release 变体，按本地构建配置用 debug 证书签名。APK 结构、签名、原生 ABI 及包内网页入口已验，`check-android-release-config.mjs --apk` 的 13 项通过。Android 16 临时 AVD 清空合成数据后冷启动，首屏在 19 秒内被观测到，随后触摸可切入知识库，截图及 UI 层级存于 `/tmp/lake-audit-android-rc.wsHSCC`。产物校验见 `release/audit-2026-12-15/SHA256SUMS`（SHA-256 `33a2ed3782191e3f88b1d95ed8d81fe09ffaf8ef7136b5f34fd184998d1d8fac`）。可在独立测试设备全新安装。正式签名的覆盖升级及实体设备内存场景待验。
- **261215 · Android 大库离线验收夹具。** `release/audit-2026-12-15/Scale-5000-Audit.zip.lln` 经桌面产品路径打标并走现行便携包 v2 导出。含 5,000 篇带「规模验收 5000」标签的合成文档、1 篇欢迎文档和 10,000 个小型附件。检查了 ZIP CRC、小记库完整性与 5,000 条文档标签关联。Android release APK 在独立 AVD 从系统文件选择器完成离线导入，界面回执为笔记 5,001、文件 15,001（正文与附件合计）。标签详情显示 5,000 篇文档，触摸滚动后出现首批 50 项之后的文档。证据为上述目录中的 `import-complete.xml`、`tap-detail.xml` 和 `import-tag-scrolled.xml`。该包用于目录数量和标签分页验收，图片解码峰值和后台传输仍需按真机步骤另验。
- **261215 · macOS 候选包验收。** 当前源码构建 ARM64 未签名 `.app`，启动、编辑器、搜索、设置和 Drawnix 冒烟通过。三实例以候选包连接本机 S3 替身，A、B、C、D、E、F、I、J、K 共 108 项通过。44 个测试对象已清理，零残留，三实例均正常退出。脚本支持候选包并校验私有协议，预检拒绝非空前缀时保留原对象。执行命令见[多端回归说明](../scripts/multi-end-sync/README.md)。本机证据 `/tmp/lake-packaged-d1.tIAiPm/smoke.log` 与 `/tmp/lake-packaged-d1.tIAiPm/loopback-all/report.json`。ASAR SHA-256 为 `deb97cbc56c897633560db5ea9162a691246001f02de7f09efb99d2be8563bc4`。全量 Vitest 1,195 文件、7,816 项通过，35 项跳过，桌面与渲染层类型检查、架构门禁通过。
- **261215 · v2.0.0 macOS 候选包。** 版本升为 `2.0.0`，重新生成 ARM64 未签名候选包并完成启动、编辑器、搜索、同步浮层、设置与 Drawnix 冒烟。`Info.plist` 版本为 `2.0.0`，ASAR SHA-256 为 `4eb0341fce19b6f5ef64ea78fc28dcce682a82516d009a3b1de71d0916c403a8`，冒烟证据在 `/tmp/lakex-200-smoke-evidence/result.json`。双端类型检查、桌面/移动生产构建、核心边界、架构、包体预算、Android release 配置静态门禁与全量 Vitest 均通过（1,195 文件通过、19 跳过；7,820 项通过、35 跳过）。
- **261215 · Android 视觉快照基线。** 在临时 Android 16 Pixel 6 AVD 安装本轮 debug APK，由 `gate-fixture.mjs` 创建 5 篇文档与 4 条小记。预热后两轮 10 态逐态一致，用第二轮复核更新后的基线，10 态零差异。旧基线的 4 处变化包含三个设置态及目录文档态。目录态的差异来自新夹具文档 ID 和 4 条小记日期。原始快照在 `/tmp/lake-d1-mobile-visual.VmeFPG/css-audit/snap`。用户设备未参与此轮。
- **261215 · 桌面视觉快照基线。** 用 macOS 候选包与同一合成夹具的独立副本完成两轮 42 态采集。三个设置子态核对各自控件，搜索输入改用真实输入事件并确认有结果或无结果。四个小记态的跨实例差异均为新稿根节点临时 ID，去除临时标识后两轮指纹一致，包括实际几何和样式。已恢复四态严格比对。合并独立复测的七个受影响态后更新完整基线，门禁严格比对的 32 态零差异。原有八个窄窗态与两个异步内容态仍留在 42 态采集内。原始复测见 `/tmp/lake-d1-visual.7OZm5C/merged-a.json` 和 `merged-b.json`。方法见[桌面快照说明](../scripts/css-audit/README.md)。
- **261215 · 快照门禁差异提示修正。** 桌面与移动共享门禁在 `--from` 单份离线快照有差异时，原先误报「两轮一致 ⇒ 真差异」；现分别明确报「单份快照比对」与「现场复采比对」，打印实际快照绝对路径，并让两者共同读取 `LK_CSS_AUDIT_DIR`。用真实桌面/移动快照重跑均为 0 差异，各篡改一个稳定态后均以退出码 1 拒绝并显示正确路径；移动共享门禁回归见 `scripts/mobile-audit/snap-gate.test.ts`。
- **261215 · 收尾审计 D3，用户手册与仓库链接。** GitHub/Gitee 只读核验见 §1。主仓、安装包和镜像入口分列，欢迎内容与桌面帮助菜单共用项目地址。手册改为现行活动轨和设置路径，修正目录筛选、开机默认内容、Android 同步、回收站与 AI 入口描述。31 张截图从隔离合成库重拍并验证尺寸与不同内容；[截图清单](../guide/assets/screenshots/CAPTURES.md)逐一登记平台、版本与动作。81 个 README/手册/项目 Markdown 文件中的 332 个本地目标核验均存在。
- **261215 · 收尾审计 D2，文档与仓库清理。** 退役绑定已删除输入的 CSS 拆分脚本、AI 写作否决稿、多维表 P0 HTML 与五张早期样机图，保留设备和对照应用实测图。压缩前的交接原稿存于同级审计目录的《项目交接历史备份-2026-12-15.md》，SHA-256 为 `ebb2a9cb718b56d3f3d6b849aaae18604b6c6f5f2542fd691400446deff0c0dc`。当前交接保留活跃基线、风险、真实待办与逐项核验。
- **261215 · 收尾审计 D1，历史数据与偏好。** 最老单数组活动轨恢复双区默认布局，现行对象继续保留。已移除旧小记同步通道开关参数，两处生产路径仍在小记库降级时拦截同步。按用户裁决退役旧主库文档标签及全部旧备份兼容：启动不再迁移或回退主库标签关系；数据库快照、整库目录和便携包三条恢复入口都要求同时具备主库与小记库，缺少小记库的旧版单库备份或单库包直接拒绝且不改动活数据；自动备份必须成对生成，小记库不可用或任一半失败时不留下无法恢复的单库快照。现行自动备份会按相同时间戳配对 `metadata-*.sqlite3` 与 `quicknotes-*.sqlite3` 并恢复两库，整库目录继续恢复 `metadata.sqlite3` 与 `quick-notes/metadata.sqlite3`。文档标签服务由小记库持有，批量打标、合并和删除在同一库内提交。AI 文档附件仍由现行写入器产生无 kind 形状，多维表命名颜色及历史日期仍有恢复用途，保留读取。定向回归覆盖标签合并与批量写失败回滚、旧单库拒绝、现行双库备份/目录/便携包恢复及双端同步。
- **261215 · 真实 S3 多端候选验收。** 用隔离的三实例 `2.0.0` macOS 候选包连接真实七牛桶的专用测试子前缀，运行 A、B、C、D、E、F、I、J、K 全场景，共 **108/108 PASS**；覆盖发布账本、附件声明与对象、双向编辑、回收站传播、恢复历史、编辑锁、中途失败后的续传和三端删除传播。测试子前缀写入的 44 个对象全部删除，清理后 `ListObjectsV2` 残留为 **0**。最终证据见 `/tmp/lakex-real-audit-20261215/evidence/s3-report-2.0.0.json` 与同目录 `s3-regression-2.0.0.log`。
- **261215 · 真实模型供应商候选验收。** `2.0.0` 隔离桌面候选实例配置真实小米 MiMo `mimo-v2.6-flash`，产品 IPC 连通性通过；红色图片输入回答「红色」，PDF 提取并回答校验码 `PDF-AUDIT-9Z4K`，两者正文增量与最终结果一致；长回答收到首个流式增量后请求取消，约 48 ms 内收束，等待 1.5 s 无新增增量。底层流可能以正常结束返回已生成片段，桌面写作轮次由 `startAiWritingTurn.stop()` 统一标记为已停止。最终证据见 `/tmp/lakex-real-audit-20261215/evidence/model-report-2.0.0.json`。
- **261215 · 收尾审计样式。** 顶栏图标保有命中区，标签标题用 `ln-ellipsis`，工作区归壳层最后一列，设置边框由 overlay 提供。隔离 Electron 416/560/760/1315 px 验证三长标题不撑宽窗口、焦点环可见，分屏三档均能显示两栏。设置采集改为按活动轨和现行分类/控件定位，在真实 Electron 确认「常规」「数据与历史」和「数据维护」下的回收站及日志内容。动态大纲等级加入自检，无人用的两个样式已删，多维表输入去除装饰性过渡，移动侧栏保留位移动画。样式棘轮与 ui-metrics 通过。三个设置态在两套独立实例重采一致，定向更新基线并复核零差异。
- **261215 · 收尾审计 C4，Android 排序手势。** 标签、视图、字段共用长按和真实触点命中，各自保存本机标签顺序或多维表正文。回归覆盖系统取消、移出列表、滚动前取消长按及重复释放。Android 16 APK 用真实触摸事件测试 3 个合成标签，系统取消顺序不变，正常松手顺序只更新一次。见[标签手册](../guide/08-search-outline-tags.md)和[多维表手册](../guide/05-bitable.md)。
- **261215 · 收尾审计 C3，桌面标签关系 SQL。** 文档与小记复用关系替换及版本 SQL，各自固定目标种类与事务。SQLite 同库同 ID 回归覆盖合并、空集合、同版本重放及两种目标隔离。小记库拥有关系表结构及两个目标种类的读写服务。见[标签契约](TAG-SYSTEM-DESIGN.md)。
- **261215 · 收尾审计 C2，原图 URL。** 预览与剪贴板共用 `withoutAssetDisplayParams`。仅已确认的本地资产去除 `w/date`，令牌、其它查询和片段保留。原图、缩略、外链、重复参数、剪贴板物化及 AI 附件回归共 96 项通过。用户操作见[编辑手册的复制部分](../guide/03-editing.md)。
- **261215 · 收尾审计 C1，日记转小记。** 两端同用作用域与文件清单计划，覆盖中文、空格、百分号、双层编码、相对 URL、外链和正文同名普通文字。两端检查日记归属及正文类型。桌面逐件暂存，与原小记导入日志共用提交和恢复，第二个附件失败时原稿、源文件、数据库与暂存状态核对通过。Android 的派生索引失败不撤销已完成的转换。8 个各 8 MiB 的合成普通附件实测转换 131 ms，复制总量 64 MiB，校验缓冲与采样的 `arrayBuffers` 增量均为 64 KiB；旧式批量读取仅聚合字节阶段增 64 MiB。图片尺寸仍逐件读取。隔离 Electron 以同规模夹具验证 IPC 在 115 ms 内完成并搬运 8 件。桌面 Web API 继续暴露 `droppedKinds` 回执，值为空。见[日记契约](DIARY.md)和[手册](../guide/16-diary.md)。
- **261215 · 收尾审计 B5，数据表卡按需加载与复制所有权。** Android APK 打开有正文的普通文档后只有内核资源，卡片 JS/CSS 请求均为 0，打开含卡文档才各请求 1 个并渲染只读视图。Electron 使用同一份生产构建，在本机回环服务令卡片 JS 返回 503，验证加载占位、卡内报错、点击重试请求新 URL 并恢复。移动首屏 preload 13→11，门禁恢复上限 12。用构建清单递归计算静态 JS/CSS gzip，普通文档较首屏的新增资源 2,131,883→2,101,707 B，少 30,176 B。主进程回归验证同一卡重开只落一份附件、其它卡独立、目标已清理时重新复制。界面回归覆盖关闭后的迟到回执、重开复用同一所有者、撤销后不恢复引用。回执覆盖同一桌面进程近期 256 个卡所有者。见[卡片契约](DATA-TABLE-CARD.md)和[编辑手册](../guide/03-editing.md)。
- **261215 · 收尾审计 B4，拖拽、附件传输和 AI 流式任务。** 隔离 Electron 按住块句柄拖动再切到另一标签，拖拽副本、插入线和源样式均撤掉，迟到的松手未打开菜单。组件回归覆盖失焦、系统取消、切标签和卸载，350 ms 悬停与滚动锚定回归通过。Android 16 独立模拟器，旧 APK 的 Activity 重建后空闲线程仍为 1，在途场景保留 16 个活动任务和 1 个排队任务。修复 APK 连续 3 次重建均回到 0 个线程，在途重建后 0 活动、0 排队，已完成文件保留、未完成临时文件清理，新实例可重新下载，2 项 instrumentation 通过。AI 回归覆盖 A 的回执晚于 B 首帧入队，B 的首段及最终回答完整。见[内核契约](LAKEX-CONTRACT.md)、[同步协议](SYNC-PROTOCOL.md)及[AI 写作契约](AI-WRITING.md)。
- **261215 · 收尾审计 B3，首次相遇与同步元数据。** 两端按请求传递弹窗目标和选择，执行侧重新核对目标，忙碌拒绝后没有残留。隔离 SQLite/内存 S3 两端均验证错目标零远端请求、仍需询问、同目标中断后沿用以及成功清理，桌面含关闭重开数据库。Android 单条小记推送仅在退回整轮时进入维护队列。共享 `saveState` 按需索引上轮文档，A2 的声明索引已在发布分支内构建。5,000 篇、内存端口、0 次 S3 请求的前后对照：无变化轮快照项访问 25,005,000→0，9 次计时中位 205→2.6 ms，V8 抽样分配 10.58→9.78 MB/轮；全量改标题/时间戳 37,507,500→一次遍历 5,000 项并做 5,000 次键查找，216→3.4 ms，13.16→12.60 MB/轮。分配为另外 5 次运行的抽样估计。见[同步契约 §21](SYNC-PROTOCOL.md#211-触发功能二)及[手册](../guide/11-cloud-sync.md#首次同步的合并选择)。
- **261215 · 收尾审计 B2，附件读取预算已验证。** 桌面历史文本读前缀，图片和 AI 附件在元数据及实际读取两个边界验预算。128 MiB 图片与文本测试分别验证跳过字节读取及最多 256 KiB 前缀，实测十组 IPC 往返 0.8–43.8 ms。Android 模拟器实际 50 张资料图初次打开请求 9 张 256 px 缩略图、并发峰值 3、关闭后新增请求为 0，WebView JS 堆两点均约 21 MiB。便携包自检的合法多字节包通过，超过 2 MiB 的清单被拒，原生规则测试 5 项通过。日记转换 64 MiB 合成附件在调用持久化时，Node 夹具的 `arrayBuffers` 较基线增 104 MiB，将逐件暂存列入 C1 实施。见[读取边界](ARCHITECTURE.md)与[移动 AI](MOBILE-AI.md)。真实低内存设备与真实供应商仍待候选版验收。
- **261215 · 收尾审计 B1，Android 标签与桌面目录已验证。** Android 标签文档和小记分组各按 50 项追加。独立 Android 16 APK 合成库 50 / 500 / 5,000 项均首批挂载 50 行，p95 均为 17 ms，5,000 项实测自动追加至 150 项。桌面大库保有 5,022 个逻辑行，首屏挂载 35 行、整页 1,091 元素，滚动抽样最多挂载 45 行，帧间隔 p95 17 ms、最大 33 ms。End 到最后一行、打开和屏外定位、重命名落库、拖入折叠节点及拖拽边缘自动滚动均在隔离 Electron 验证。两端都核对了大库截图。见[目录架构](ARCHITECTURE.md)和[标签契约](TAG-SYSTEM-DESIGN.md)。低内存 Android 真机及 Windows 安装版仍列为候选版验收。
- **261215 · 收尾审计 B1，桌面标签详情窗口化已验证。** `TagResultGroup` 按文档、小记分组窗口化，保留完整计数、组内键盘导航和关闭预览后的焦点。隔离 Electron 使用原 5,000 篇文档与 10,000 个附件夹具，50 / 500 / 5,000 条标签均挂载 29 行、444 个详情后代元素，点击采样 p95 均为 18 ms。原 5,000 条详情曾挂载 75,009 个元素；本轮验证可从键盘到达第 5,000 行并返回预览焦点。见[标签契约](TAG-SYSTEM-DESIGN.md)及[手册](../guide/08-search-outline-tags.md)。下一步为 Android 标签详情与桌面目录窗口化。
- **261215 · 收尾审计 A4，桌面目录选区已验证。** 主目录和展开的「已收起」分区按显示顺序共享 Shift、全选与键盘导航。折叠即取消隐藏子项，滚动离屏仍计入，置顶快捷项不重复。父文档入回收站说明子树范围，批量调用仍只传显式选中的 ID。定向回归通过 49 项（含 A3 重试），隔离 Electron 复现原始步骤，折叠后全选 5 项、再展开仍保持 5 项。见[目录手册](../guide/02-notebooks.md)和[架构说明](ARCHITECTURE.md)。
- **261215 · 收尾审计 A3，面板故障恢复已验证。** 桌面回收站、历史、表格编辑器分别在隔离 Electron 中阻断分包，恢复资源后点击重试均发出新请求并打开。回收站故障期间，相邻文档的未落盘正文正常保存。Android APK 在独立 `lake_gate` 模拟器中阻断设置分包，解除后触摸点重试，WebView 请求新 URL 并打开设置。入口为 `DesktopRecoveryBoundary.tsx`、`retryableLazy.ts`、`MobileErrorBoundary.tsx`。记录见[容错契约 §3.8](RESILIENCE.md)及[用户手册](../guide/14-faq.md)。移动入口 JS gzip 45,918 B，预算 46,000 B。物理 Android 设备及 Windows 安装版纳入候选版验收。
- **261215 · 审计 A1，已实现并验证。** 移动资源页按当前来源提交文件，按实际结果保留失败项及原因。删除按空间、拥有者和文件名核对正文、历史及可恢复草稿。桌面删除同步使用严格保护集。原生区分文件已不存在和删除失败，删除意图支持跨文件系统与数据库提交窗口恢复。主要入口为 `src/mobile/data/orphanAssetCleanup.ts`、`electron/orphanLifecycle.ts`、`AssetSyncPlugin.kt`。Android 独立 lake_gate 副本安装本轮 APK，经真实桥保存、重新引用和清理，最后用 adb 核对三份磁盘文件：目标已删、重新引用及范围外文件仍在。使用说明见 [设置手册](../guide/12-settings.md)。
- **261215 · 审计 A2，已实现并通过受控回归。** 桌面全局清理按拥有者读取一次保护集；撤登记与资产标脏共同提交。附件规划、对象或声明失败均排除本轮失败条目。引擎按实际索引、声明结果和设备本地版本确认。回归覆盖声明 PUT 失败、附件 PUT 失败、同 ID 双空间、轮中再次修改及恢复后的第二轮，另覆盖 300 个同文档附件和文件已删后数据库回滚。实现位于 `src/core/s3v3/apply/applyAssets.ts`、`src/core/s3v3Engine.ts` 及两端资产账本。见[同步协议 §6](SYNC-PROTOCOL.md)与[同步手册](../guide/11-cloud-sync.md)。真实 S3 双设备弱网列入候选版验收。

- **261215 · 桌面点击开始同步后的本轮实时进度窗（SyncToast）**：① 用户明确：悬停浮层显示上次同步结果没问题，但点击开始同步后必须有本轮动态，两个窗口不冲突。实现 = 点击云图标时 `SyncStatusPopover` 收起上次结果浮层（避免叠层）；`useSyncController` 预检通过后立刻 `showSyncToast({ kind:"busy", title:"正在同步", ... })` 常驻；`DesktopOverlays` 把唯一 owner `useSyncProgress` 写入的 `SyncStatus.progress` 注入 busy toast；`SyncToast` 改用 `buildSyncProgressView`，直接显示主进程阶段的 `done/total`（下载正文 / 下载附件 / 上传变更）与百分比条，不再只有泛阶段名。成功/取消/失败/首遇/重试都收起或替换 busy；普通手动成功不另弹结果窗。自动同步仍可在悬停浮层看到此前加入的本轮进度行。② **B' 五列仍是上次完成后分类结果**；点击后的动态来自 SyncToast 的阶段计数，本轮不做分类级逐格实时。③ 测试：新增 `SyncToast.render.test.tsx` 3 例、`useSyncController.render.test.tsx` 1 例、`desktopOverlaysExit.render.test.tsx` 注入进度 1 例；全量 vitest **1192 passed / 19 skipped（1211 文件）、7774 passed / 35 skipped（7809 例）**；tsc 0 / `typecheck:electron` 0；`vite build`、`check:bundle`、`check:arch`、`ui-metrics`、`git diff --check` 全过。视觉快照仍未重烤。
- **261215 · 桌面同步浮层本轮实时进度（上传/下载）+ 中断首同步自动续传实测**：① 用户报浮层 B' 表在同步中不动、移动端有动态，并要求上传也要动态；结论 = B' 表一直是「上一轮完成」的分类统计，桌面此前没有把引擎本轮阶段进度送进浮层。② 实现：`SyncStatus.progress`（可选）由唯一 owner `useSyncProgress` 写入，在 done/error/取消/重试时清空；`SyncStatusPopover` 在「同步中」时显示本轮进度行（阶段文案 + `current/total` + 百分比条），复用 `.sync-toast-*` 既有样式（**零新增 CSS**）；`desktopSync` 的引擎进度映射补 `uploads` → `v3：上传变更`，上传事件走 `phase:"upload"`（下载保持 `download`），`buildSyncProgressView` 去 `v3：` 前缀并算百分比。**B' 五列仍是上一轮完成后结果，不是逐格实时**；若需要分类级逐格实时，需给引擎补分类进度事件（未做）。③ 续传实测：同一中断 profile `/tmp/lakex-fresh-sync-261215` 不新建，用原端口重新拉起；15:41:19 日志显示「上次同步未完成…启动自动续传」；同步中浮层实时显示 `下载附件 212/616 34%` → `615/616 100%`，66.7s 后「已同步」，本轮补完剩余 616 个附件（资产文件 1788→2404），`sync-v3/baseline.json.gz` 落盘、`partial-pull.json` 清除；因正文在中断前已下完，本轮完成结果仅显示目录 10 / 流量 318MB（文档、小记均 0）。④ 重启验证时发现另一处启动读状态缺口：`useBootstrap` 的同步快照恒为 `lastSyncedAt:null`，虽然 DB `last_synced_at` 已写，重启后顶栏仍显示「仅本地保存」、浮层「上次同步 暂无记录」；修法 = 启动读 `getSyncStatus` 后回填 `lastSyncedAt`（仅当当前值为空，避免启动自动同步刚完成的新时间被旧值覆盖），回归加 1 例。⑤ 门禁：tsc 0 / `typecheck:electron` 0；全量 vitest **1190 passed / 19 skipped（1209 文件）、7769 passed / 35 skipped（7804 例）**；定向 `useBootstrap` 8 + `syncStatusModel` 7 + `useSyncProgress` 6 + `syncResumeScope` 3 = 24；`npx vite build`、`check:bundle`、`check:arch`、`ui-metrics`、`git diff --check` 全过。视觉快照仍未重烤（沿 §3 待办）。
- **261215 · 左侧活动轨顺序/宽度调整 + 新空桌面首同步测试实例**：① 活动轨默认上区 = 小记/知识库/标签/AI 写作/日记，下区 = 资源/回收站/偏好设置；⌘1–5 固定映射不变（⌘1 知识库/⌘2 小记/⌘3 标签/⌘4 AI 写作/⌘5 日记），当前 9245 profile 的 localStorage 已写入同一顺序并 reload。② `--lake-rail-width` 38→34px（窄窗 fallback、组件注释、DESIGN、e2e 注释同步；轨按钮仍 27px）。③ 新空桌面实例：`/tmp/lakex-fresh-sync-261215`（CDP 9246 / asset 19911 / web 19912 / 共用 Vite 1421）；从当前 S3 配置复制 `machine.key` + `s3_settings` 密文 seed 回填（`local-lake-hebei` / `lakex-notes-dev3`），连接测试通过并写 verified；sync enabled/manual，交给用户时未触发首轮同步，无 sync-v3 baseline，本地仅应用默认欢迎文档。门禁见 §1；视觉快照待重烤（§3）。
- **261215 · AI 写作输出白屏修复（重点，未发版）**：用户报 AI 写作白屏；核对为非 OOM（V8 heap 253MB / 上限 4192MB，系统空闲 32%，渲染进程仍在，无 Crashpad dump / OOM kill；Vite 退出码 0）。根因 = 后台 Vite dev（1421）退出后，AI 回复完成时懒加载 `AiAnswerViewer.tsx` 失败；`AiMessageView` 的 `Suspense/lazy` 无错误边界，未捕获 TypeError 冒到根卸载整窗。修复 = 新增 `src/features/aiWriting/AiAnswerBoundary.tsx`（捕获 lazy 加载/渲染异常、`console.error`、通知父级）；`AiMessageView` 与 `SaveQuickNoteDialog` 两处答案 viewer 都包边界，`richFailed` 时强制保留 MarkdownView。回归：`AiAnswerBoundary.render.test.tsx`(2) + 两处渲染失败回退集成各 1。门禁：tsc/etsc 0；全量 vitest **1190 passed / 19 skipped（1209 文件）；7764 passed / 35 skipped（7799 例）**；`npx vite build`、`check:bundle`、`check:arch`、`git diff --check` 全过。当前 9245 窗口已用 Vite-only（`ELECTRON_STARTUP_PREVENT=1 npm run dev`）重启 + reload 恢复，AI 回复已在报错前落库；Vite 仍可能被会话回收，回收时此边界保证回退 Markdown 而非白屏。
- **261215 · 表格只读行列保护 + 移动端编辑 dock/面板风格统一（未发版）**：① 只读：两端共用 `src/features/usheet/usheetReadOnlyGuard.ts`。首开阅读态时内核权限初始化会把 `WorkbookEdit` 从 false 覆盖回 true（UI 仍显示阅读条）；订阅 `LifeCycleChanged`，Rendered 后重放 `setEditable(false)`。同时直接更新 `WorksheetSetRowStyle/ColumnStyle` 权限点（关闭表头拖拽尺寸手柄；不建工作表保护规则、不改正文），并在 `BeforeCommandExecute` 取消行列移动/增删隐藏、行高列宽、行列数据、冻结、排序命令（名单单一来源 `usheetKernelContract.ts`，`univerContract.test` 逐个核对存在性；放行只读本地筛选 `set-filter-range`）。移动/桌面编辑态切换时也同步这些权限。行高列宽原本就随 workbook 正文（rowData/columnData）多端同步，本次只禁止阅读态修改，没有改成设备本地。② 样式（仅移动端）：`SheetDock` 复用文档 `.med-toolbar/.med-btn/.med-toggle/.med-open/.med-toolbar-scroll`，格式类别改用 Lucide `Type`（删除字面 T），撤销/重做、键盘图标与文档同款；`SheetDockPanel` 的插入/T/数据/视图/更多全部复用 `.med-panel/.med-panel-inner/.med-font-panel/.med-f-*/.med-ins-*`，B/I/U/S 用 Lucide 图标、色板改 2×7 圆点、数据/视图/更多改白卡按钮、插入面板图标行 + 4 方块、二级菜单卡片化并保留返回/下钻箭头；删除表格自绘 dock/面板/按钮 CSS（`usheet-chrome.css` 609→360 声明），开态原语只剩文档三处调用点，高度统一吃 `--mobile-bottom-bar-height`。③ 门禁：tsc/etsc 0；全量 vitest **1189 文件 passed / 19 skipped；7760 用例 passed / 35 skipped**（`--maxWorkers=2`）；ui-metrics、check:mobileui、cssLayers、primitives、mobileLayers、check:core、check:bundle、check:arch 全过；Android debug APK 38,806,426B 已安装 lake_mobile(5554)+lake_sync(5556)。设备实测：lake_mobile 首开「11111」阅读态 `WorkbookEdit=false`、`WorksheetSetRowStyle/ColumnStyle=false`；用 adb 截图核对了浮动 dock、T/插入/数据/视图/更多及数字格式二级面板。**待办**：桌面 stylesnap 42 态、移动 mobilesnap 10 态未重烤（lake_gate 固定夹具问题见下方 261124 条；本批又动移动端表格编辑态）。
- **261215 · 移动端同步收口 + 首拉渐进 + 首遇动态选项（未发版）**：① 设置页「立即同步」删除，手动整轮同步唯一入口 = 右上角云图标（入口按需加载 `manualSync.requestManualSync`；已配置且连接测试通过而云同步关闭时确认开启，未配置/未测试只提示）。② 测试通过指纹持久化 `src/lib/s3VerificationStore.ts`（两端共用；改连接字段/导入配置即失效）。③ 首遇合并方式全局弹窗（`MobileSyncHost` → 懒加载 `FirstEncounterSheet`），选项由 `core/firstEncounter.visibleEncounterOptions` 动态裁切（云端有本地空去掉「以本地为准」；云端空本地有去掉「以云端为准」；本地空不计自动创建欢迎文档/小记；两边都空不弹）；选择按 targetKey 持久化 `mobile/sync/pendingEncounter.ts`，中断续拉沿用；自动续拉命中首遇也弹窗（后台静默不弹），取消清续传标记。④ 首拉渐进：`applyPlan` 正文自适应分批（20–100 篇/批）→ `runSyncRound`/`pullRound` 回调 → 引擎 `persistProgressiveApply`（移动端 `progressiveApply:true`）先落框架/正文再下附件，不提前写 baseline；pullAll 中断用 device_state `sync_partial_pull_target` 继续拉、避免误触发首遇。⑤ 顶部常驻进度条订阅 `syncProgressStore`（connect 占位 / 正文与附件分阶段 / 百分比 progress）；页面在 apply 与 progress 清空时刷新（无额外事件总线）。**续拉/资产补齐修复（261215 实测）**：首拉渐进在 baseline 写出前中断会留下 sync_v3_state 行 ⇒ 续拉被误判 baseline-lost；修复 = partial 状态剥离 assetsHash（`persistProgressiveApply`，包括 prev 遗留旧 hash）/ `planSync` 对「正文一致但本地缺 assetsHash」触发 apply-remote 读声明补资产 / `MobileDeviceStore.loadBaseline(targetKey)` 仅在同目标 `sync_partial_pull_target` 标记存在时放行空基线 / 首遇合并轮也写该标记 / `sync()` 成功或取消首遇清续传标记。真机复现：自动续拉成功；随后审计发现 2404 个声明资产仅落地 241 个（续拉误报 0 下载）—— 用标记触发 pullAll 补齐 **2164 个 / 878,044,281 B**；最终审计 2404/2404 资产 size+sha256 全匹配，121 文档 / 10 目录 / 7 活跃小记（+1 已删欢迎小记）/ 121 正文 hash 全匹配，DB integrity_check=ok，S3/同步/测试通过指纹未丢。**首拉优先小记 + 多端续拉/图片占位实测（261215）**：`applyPlan` 小记正文独立成首批（全部小记下完才下文档），`applyAssets` 小记资产优先；桌面 `syncWithV3` 也开 `progressiveApply`（DesktopStoreDevice 新增 partial-pull 文件标记，成功清）。桌面首遇选择经 `sync_now` IPC 参数注入主进程（`syncNow(mode)`）；contextBridge 丢 Error 自定义字段 ⇒ 同步错误码/分类同时写进 message（`__LAKE_SYNC_ERROR__`）并在 `nativeErrors` 解析/剥离。未拉取图片占位：内核文档走 `.ne-image-error`，恢复移动端普通图片/小记占位监听；新增 `assetErrorTracker`，同步 done 时只强制重建/重载有缺图的 clean tab（移动 `reloadKey`/`remountTabs`，桌面 `useSyncProgress`），真实图片到达后占位自动消失。实测：移动 `lake_sync` 首拉第 6.7s 小记 1→7 篇而文档仍 0 篇，第 10.3s 文档才出现；附件 89/2404 时强杀，重启自动续拉 2311 个并成功（206208ms）；桌面隔离实例附件 820 时强杀，重启自动续拉 1583 个 / 561,101,603B 成功；两端打开有图文档均显示占位，补图后自动恢复（桌面临界 3→0，移动 195→1，剩 1 是云端正文里原本空 src 的错误卡）。**门禁**：双 tsc 0；core 181 文件 / 1433 pass；mobile 397 文件 / 2102 pass；目标 electron 7 文件 / 38 pass；ui-metrics 0；`check:bundle` PASS（mobile entry 45,964B/46,000）；diff-check 0。**已装包** `lake_mobile`、`lake_sync` 最新 APK。**待办**：`scripts/mobile-audit/baseline/mobile-snap.json` 的 settings-s3 基线需重烤（设置页少「立即同步」按钮）；本轮未重烤。
- **261215 · 设置说明精简 + 目录栏筛选移除（未发版）**：① 两端设置页/弹窗说明系统性精简并正式化：备份与恢复、S3/同步/回收、AI、历史、编辑器、浏览器、日志、更新、移动端关于/卸载/迁移/资源/缓存，以及导入确认与状态文案；删除或改写同步基线、主库/小记库、元数据行、包内带云端基线、Capacitor/SQLite、Lake 内核版本、S3 协议、同步记录等实现细节；共享 `CLOUD_PRIVACY_NOTICE`、`SYNC_OPEN_CLOSE_NOTE`、`cloudStateHint` 同步收紧。桌面「主进程日志」改名「运行日志」（settingsSearch 同步）。② 目录栏筛选彻底移除：桌面 Sidebar 的筛选按钮、DockFilterRow、SidebarTagFilter 与标签含/排除浮层、App 的 search/tagSelection/tagVisibleIds 状态、tagsModel 的 TagSelection 辅助函数、SidebarTagFilter.css 及组件测试全部删除；目录树不再按名称/标签收窄，顶部全局搜索保持可用（不再预填目录筛选词）；小记/标签页自身的筛选不受影响。tagsSpaceWiring 改为筛选移除护栏。③ 首次同步合并方式 Sheet 的紧凑高度由业务层 `.mb-sheet.mb-sync-encounter` 覆盖迁入原语变体 `.mb-sheet--auto`（mobile/floating.css），移动端 CSS 层基线同步调整。④ 校验：tsc/etsc 0；全量 vitest 1187 文件 / 7751 passed / 35 skipped；ui-metrics、check:bundle、check:core、check:mobileui、check:android-release-config、git diff --check 全过；最终 APK 38,805,108B，已安装 lake_mobile/lake_sync；隔离桌面与移动实例确认目录栏无筛选按钮/筛选行、设置与关于页文案更新。**待办**：桌面 stylesnap 42 态、移动 mobilesnap 10 态（含之前已欠的 settings-s3）需在专用夹具重烤（本轮动过侧栏构成与两端设置文案）。
### 此前近期成果

- 2026-12-14 · 块手柄改为 350 ms 停稳后定位，滚动时随原块锚定，见 [内核契约](LAKEX-CONTRACT.md)。
- 2026-12-14 · 资源页桌面与 Android 已使用文档、小记、日记来源分区，日记空间隐藏时切回文档，见 [架构](ARCHITECTURE.md)。
- 较早批次见 Git 历史。本轮压缩前的完整工作区原稿已保存在同级审计交付目录。

## 1. 当前基线（唯一状态来源）

- 2026-12-17 `v2.0.3` 已发布（提交 `3c8736b3`，GitHub Actions run `50032698508` 四个 job 全 success）；根 package.json、锁文件、latest.json 均为 2.0.3，Android versionCode=21003。发布前全量 Vitest 1,209 文件 / 7,929 项通过（35 项跳过），双 tsc、core/bundle/mobileui 门禁通过；桌面 stale 实机 20/20、Android 设置页截图通过。
- 2026-12-17 回收站重构完成。全量 Vitest 1,205 个文件、7,911 项通过，35 项跳过；双 tsc 通过。真实七牛 S3 上桌面双实例 A/B/C/D/E/F/I/J 94/94、三实例 K 14/14；专用 Android 模拟器 `lake_gate` 旧包 v16 原位升级到 v17 11/11，桌面与 Android 混合端 46/46；5,000 文档 / 10,000 附件真实 S3 规模通过（546 秒），所有隔离前缀清理残留 0。最终产物真实 UI 冒烟桌面 10/10、Android 10/10。Android 验收按用户确认使用模拟器。
- 2026-12-17 回收站第一批。全量 Vitest 1,203 个文件、7,888 项通过，35 项跳过。桌面与渲染层类型检查、核心边界和移动 UI 护栏通过。内存 S3 复现并锁住恢复与旧清理交错、普通改名复活及悬空子项。Android 隔离模拟器通过三级回收站树、恢复正文与搜索、彻底删除和过时恢复入口。历史快照门禁存在差异，原构建与本批构建的书架和设置两态数据逐行一致。5,000 篇文档与 10,000 条附件记录的合成库覆盖小子树操作。
- 2026-12-16 上述批次 34 个定向测试文件、223 项通过，渲染层与主进程类型检查通过。隔离 Electron 验证标签即时移除、悬浮目录、历史对话改名和回收站分区清空及日记恢复。Android 16 模拟器验证云图标变色及卡片和编辑页横滑，知识库文档与小记首页快照零差异，调试包已安装到 `lake_mobile`。单条推送与整轮状态收敛使用内存 S3 夹具。
- 2026-12-16 Android 调试包已安装到 `lake_mobile`。本批 89 个定向测试文件、564 项通过，类型检查、移动 UI 和包体预算通过。「云端与同步」定点快照更新后零差异。独立 Android 16 模拟器验证工具栏、表情、原标签返回、文档标签刷新、小记多选和多维表分隔线，截图位于 `/tmp/lake-dec16-bug-evidence`。底部正值安全区使用同设备注入 24 CSS px 验证。
- 2026-12-16 对话融合的全量回归 7,804 项通过（35 项跳过），桌面和 Android 生产资源构建、类型检查与首屏预算通过。隔离 Electron 以本地 SSE 验证编辑分支和指定回答重新生成。Android `lake_mobile` 调试包模拟原生流，核对关闭/开启思考参数、正文贯穿流式与完成态、公式图表与原对话和分支均可从历史打开。
- 2026-12-16 AI 写作流式更新通过渲染层与主进程类型检查、301 项定向测试及隔离 Electron 流式验收。
- 2026-12-16 AI 写作改动通过类型检查、全量 Vitest 7,825 项（35 项跳过）和样式门禁。Android debug 构建已安装到 `lake_mobile`，应用冷启动通过。
- 2026-12-15 上海时间。`v2.0.0` 已发布（提交 `58f0a1bc1`，GitHub Actions run `49552682163`）；根 `package.json`、锁文件与更新清单均为 `2.0.0`，Android `versionCode=21000`。Gitee 与 GitHub 的 `master` 和 `v2.0.0` 标签已同步；发布资产生效于 GitHub Release。
- 只读查询确认 GitHub 与 Gitee 的默认分支均为 `master`，HEAD 同为 `b2771abd41bf96cc16838e9e3d7385acdd351011`，该提交内有用户手册。同步与清理验收使用合成库。
- 工具链为 Node v24.18.0、JDK 21 与 Android SDK。具体路径、远程调试和设备门禁见 [Android 运维](MOBILE-OPS.md)。Android 模拟器只用于本地复核，Windows 安装版、低内存实体 Android 和真实联网服务仍列入 §3。
- 5,000 篇文档和 10,000 个附件是性能复核夹具。目录、标签、附件、同步及转换实测结果见 §0。移动首屏 preload 上限 12，配置来源是 `scripts/check-bundle-budget.mjs`。最终本地全量 Vitest 1,194 个文件 / 7,816 项通过，35 项跳过；浏览器端同步 IPC 相关 57 项回归通过。Android 原生单测 53 项、模拟器 Activity 生命周期 instrumentation 2 项通过。两端类型检查与构建、bundle、架构、核心边界、移动 UI、Android 发布配置和样式门禁均通过。
- 工程约束见 [AGENTS](../AGENTS.md)，两端存储和同步见[架构](ARCHITECTURE.md)及[同步协议](SYNC-PROTOCOL.md)，用户操作见[手册](../guide/README.md)。旧发布、兼容讨论、截图复核等历史记录已保存在同级审计目录的原稿及 Git 历史。

## 2. 风险与已知不稳定（跨批次，别再踩）

- **快照门禁依赖设备数据**：只在专用 AVD + 固定夹具上跑；改外壳几何/构成、重灌夹具、`pm clear`、装新构建、跑过造数据探针后**必须先重烤基线**（`--from <warm>.json --write-baseline`），否则下次全量必红。5554/5556 实例有验证数据，误跑必假红。23 屏走查装置修过「菜单页误点关闭」的潜伏 bug ⇒ **历史绿灯不完全可信**。
- **模拟器 `force-stop`/`am kill` 会丢最近的 WebView localStorage 写入**（261110 控制变量实测，**不是产品代码问题**）：验「默认空间 / 主题 / 侧栏宽度」这类本机偏好要用 App 自己的退出路径（首页连按两次返回退出再启动）。
- **验收状态**：「已合并 / 已双推 / 已发布」≠「用户逐条点收」。设备绿灯只代表装置与计算值，不代表真实第三方环境（分享面板 / 文件选择器 / AI 外部服务 / S3 覆盖恢复）。
- **平板回退史**：十三批「expanded 改内核固定工具栏」已被十四批整体回退；残留旧路径（内核工具栏、`body.lake-tablet`、`__lakeSetTablet`、`nativeDeviceHint`）若被重新引入 = 第三套口径。
- **inkDoc v4（写 4、读 1|2|3|4）**：旧端读到 v4 进只读保护 ⇒ 跨端混用要在发布说明写清（含「手机/平板需重装新包」）；改格式只能「新端写新版、旧端只读」并同步 [docs/INK-PAD.md](INK-PAD.md)。
- **依赖补丁 4 处**（univer ui / plait draw / xiangfa mindmap / lakex-drawnix）：升级后必须 grep 过滤句计数 = 0 且设备上出现「手形工具 — H」；**patch 打上但未命中不会报错**，必须逐条确认语义生效（登记见 AGENTS §2）。
- **设备装置不进 CI**（无 AVD/GPU）：PR 门禁只覆盖 tsc/vitest/双 build/core/ui-metrics/bundle/arch；设备类验证必须人工跑。
- **`npx cap sync` 会改写 `android/capacitor.settings.gradle`**（`../../lakex-local-notes/node_modules` → `../node_modules`，本机等价）⇒ 每次 android 构建后、提交前 `git checkout -- android/capacitor.settings.gradle`，生成文件不要提交。
- **并行会话共用工作树**：提交前必须 `git status` 分辨；只 stage 本批文件；共享基线文件（如 `src/styles/cssLayers.test.ts`）被双方各改几行时，用 `git hash-object -w` + `git update-index --cacheinfo` 只提交本批版本；**绝不用 `git add -A`**。
- **门禁预算现状（261120 更新）**：① 桌面首屏已瘦身并收紧到 **592,000**（实测 579,041，余 13KB），此前的「超预算 1.7KB 既有欠账」已清掉；② `check:bundle` 的 **mobile-entry 只剩约 0.1KB 余量**（51,330/51,440），脚本冻结的是「现状值」——不要把它当绿，也不要把冻结值当目标，移动端入口任何新增都要先瘦身；③ 判断「是不是这次改坏了」仍先 `git stash` 重建对照，别把既有欠账算到新批头上；④ **体积门禁已上 CI**（`.github/workflows/budget-gate.yml`，push master 触发），漂移会在下一次推送就红。
- **全量 vitest 的 `electron/s3v3/perf.integration.test.ts` 在「多模拟器 + 构建」并行时会因宿主负载误报**（261112 实测：全量跑 1 例红、单跑通过；它是 500/2000 文档的阶段耗时门禁）⇒ 见它红先看宿主负载/单跑。
- **死代码/死 CSS 清理的常踩假阳性**：`SplitHandle` 的 `${className}-handle` 定位类是命中带的 `position: relative` 锚点（删了 = 「拖不动」，261110 真 bug）；移动大纲层级 `.lv1–3`、`.diary-split-handle` 同类动态类。判「没人用」先按 AGENTS §3#14 三排除；批量删样式/注释后必须核对 `mobile.css` 注释配平并跑一次视觉门禁自证。
- **删文档/审计产物前先消引用**：例 = `audit-261027/` 4 份（5 处源码注释 + 4 处文档引用）：先把结论搬进 `RESILIENCE`/`SYNC-PROTOCOL` 并改注释再删（261112 Q16 做法），否则出处断链、后续会话只能去 git 里捞。
- **日期显示口径已变（261112 Q9）**：`8/4` → `08-04`、带秒 → 去秒；快照/截图里的旧格式属预期差异。
- **`DocumentEditor` 现 import `mobile/bridge/assets`**（OpenFile 去重）⇒ 移动分包已过 `check:arch`，后续动移动懒加载先跑 bundle/arch。
- **261112 R1/R2 设备面现状**：Q04 / Q22 已真机通过；Q03/Q07/Q05 仍只有单测需人工点按；**全部快照矩阵（手机/平板 10 态 + 多维表 3 态 + 23 屏 + 窗口 + 桌面 42 态）已重烤并两轮 0 差异**；移动小记画廊 video/audio 混入已修（task-32）。
- **真实 S3 多端验收（261112，唯一前缀）**：抓到 3 个同步缺陷并已全部修复（**`3fad8821`，task-44**；P0 回收站/删除语义、P1-a 嵌套 folder parentId、P1-b 目录 purge 未清云端索引），复跑真实桶 **20/20 PASS、前缀 0 残留**、deviceConformance 绿。**S3 同步语义要点（以后按这些判，别再重新推演）：**

  - **回收站 = 特殊笔记本；删除 = 移动（且会传播）**：移入回收站 = 「移到 `notebook-trash`」的软删（正文/附件不删、**不写墓碑**），位置三元组随索引同步；purge 才是不可恢复；**恢复是唯一显式例外**（恢复标记 → local-wins）。
  - **日记本 = 固定不可变的特殊笔记本**（261112 用户裁决；契约 AGENTS §3#25）：不可取消/删除/改名/换图标/排序/作移动目标，`space` 只升不降；两个单篇出口见下（转为文档 / 转为小记）。
  - **位置三件套独立合并**：`parentId` / `trashedAt` / `deletedFromParentId` 与内容**分开**做三方合并（`src/core/s3v3/plan/positionMerge.ts`）：本地动则本地赢并发布（纯移动轮也 `indexChanged`，新增 `apply-position` 写），远端动则应用远端，两边都动按 `updatedAt` LWW；**内容赢家 ≠ 位置赢家**（内容赢家是远端时不要再上传本地旧字节）。**wire 上 trashed 条目 `parentId` 恒为 `null`**（本地容器 id `notebook-trash` 不进 wire，task-61；原始父只在 `deletedFromParentId`）。
  - **编辑锁独立合并**：`isLocked/lockedAt` 按云端基线 + `lockedAt` LWW 独立合并（task-47）：本地锁变化即 `indexChanged` 发布（他端持续编辑正文期间也发得出去）；锁不是合并屏障——他端正文照常应用、A 的锁保留；解锁是否传播靠基线变更检测（不依赖"解锁必须带时间戳"）。
  - **同步专用写路径**：`saveSynced`（`electron/store.ts` `saveSyncedNote` / `electron/noteContentRepository.ts:61` / 端口 `saveSyncedNote`；移动 `applySyncedBody` 同口径）允许 **trashed 行**接收正文、保留 trashed、**purged 永拒** ⇒ **用户保存守卫（`assertNodeWritable` 等）不得下沉到同步/镜像路径**（否则新设备首拉/他端编辑整轮失败；F04 同类事故，**task-52/53 已闭合**——守卫分层契约见 AGENTS §3#23）。
  - **单篇 apply 失败降级**：单篇异常记 warning 后 `continue`（桌面 `SyncResult.warnings` / 移动 `warningDetails`），**不再整轮 syncNow 抛错导致设备永久卡死**。
  - **被远端移入回收站 + 本地有未发布编辑 ⇒ 强制留档**（S72，`903a47aa`）：判据 = 位置赢家为**远端 trashed** + 本地相对基线有变化 + 内容赢家为**本地** ⇒ `archive-local` 写历史快照（两份都改时只留一份）；不静默丢弃本地编辑。
  - **位置赢家=远端时不受 `lifecycleRace` 保护**（H73-G1，`4db266e9`）：该保护只覆盖「本地窗口内自己移入/移出」；远端 win 的生命周期类变更必须落地，不得被永久挡住。
  - **目录 purge 意图在设备本地 `intents`**（F-01b，`fa2fbdad`/`dc882945`）：**不新造 wire 墓碑**；回收站副本**永不 upload**、发布排除 remote-purged-trash、`fieldChanged` 不上传已删正文；显式恢复让位（远端 `updatedAt > purgedAt` 时以远端删除为准）。
  - **移动端生命周期/锁（task-55/56，已闭合）**：回收站容器 id 不落 `notes.parent_id`（N1）；`applyRemoteNoteMeta` 对 trashed 行跳过 title/parent（N3）；移动锁未生效（N4/M3）——**均已在 task-55/56 修复**。

- **日记本不可变与两个单篇出口（261112 用户裁决，契约 AGENTS §3#25）**：
  - **固定不可变**：日记本 = 像回收站一样的**特殊笔记本**，**不可取消标记/不可删除/不可改名/不可换图标/不可排序/不作为移动目标**；`space` 只允许 `null → diary` **单调升级**，禁止 `diary → null`（发布/导入/恢复同样拒绝）；底层通用排序/改名/图标 IPC 若可达日记子树必须拒绝。
  - **转为文档 = 同一 note 移动 + 可改名**：把这篇日记**移动到**知识库其他笔记本（正文/历史/回收站/索引跟随，不删除）；共享弹窗只选笔记本、标题默认日期可改、**先 move 再 rename**、失败可见。
  - **转为小记 = 原 Lake 正文 + 媒体复制搬运**：用该日记的**原正文**创建一条小记（**复制**，新 id），图片/附件搬到小记资产作用域（`/<noteId>/` → `/quick-notes/<id>/`；**原资产保留**），随后日记原文**移入回收站**（软删、可恢复、不是 purge）；承载不了的卡片（`droppedKinds`）必须剥掉并**明说**，非 doc 类型（表格/多维表/画板/手写板）整篇拒绝。
  - **回收站「云端已删除（仅本地）」副本必须可只读预览**：整行可点、标题不被徽标挤成 0 宽、缺正文给明确提示（task-89）。
  - **`showNotice` 在全部 7 个空间可见**（`NoticeToast`；桌面状态栏只是宿主之一，task-93）。
  - **已知限制（明确记录）**：同步镜像 apply 仍会应用远端的日记子树 `title`/`icon`（**入口层禁止、非 UI 暴露，不做字段冻结**）。**两个单篇出口两端都有**（261113 移动端补齐「转为小记」，`a57cf3cf`）。
- **InkPad 结构拆分（Q19-10）未做**：仅抽了 `inkPadModel` 纯逻辑 + 11 例行为测试；组合根 + 4 hook + 2 子组件拆分因 127 条文本护栏与 10 useState/45 useCallback 依赖网，留发布后按「先迁护栏 → 再抽 hook → 最后设备门禁」执行。
- **发布链路**：Gitee 单附件 100MB / 仓库 1GB 上限（mac/Windows 包只能走 GitHub）；GitHub 慢速上传依赖 workflow 的 50 分钟步骤超时，不要缩短。
- **历史编号与旧批次已失效**：旧文档/代码注释里的「HANDOFF §3#N / §4 / §7.x」是历史编号，**不对应本文**；更早的 §0 批次条目（如「第十四批」）也已删除，**只在 git 历史可查**。待办只看 §3（本节与 §3 都不编号）。

## 3. 待办（唯一待办清单）

- 按用户现场的 MiMo 模型和服务地址复测首段正文到达时间。隔离开发配置没有可用的真实 MiMo 凭据，本地流式服务已验证客户端链路。
- **261215 收尾审计**　A1–A4、B1–B5、C1–C4、样式、D1–D3 的本地实现、自动回归、文档交接与 `v2.0.0` 发布均已完成。真实 S3 三实例 108/108 与真实小米 MiMo 的图片/PDF/流式取消已在 `2.0.0` 候选包验收通过，证据见 §0。D1 已按用户裁决移除旧主库标签迁移及旧单库备份/便携包的恢复兼容；现行备份改为成对生成和配对恢复。
  - 仍待候选版外部环境验收：Windows 实机安装、首次启动、窄窗及多选；低内存 Android 实体设备上的大标签、图片预览、内存占用及后台传输恢复。当前本机为 macOS ARM64，未连接实体 Android 设备，也没有 Windows 运行环境；独立 Android 16 模拟器的冷启动、5,001 篇离线导入、5,000 项标签分页/追加和视觉基线已通过。

> 规则：只有「真问题 / 不做有代价 / 收益大于复杂度」才进本节（AGENTS §3#17）；完成后**直接删行**，历史留 git。

**261213 批待办**

- **历史 GitHub Releases**：远端 Releases 列表仅剩 v1.8.6（v1.8.1–v1.8.5 的 Release 与资产已不存在，tag 仍在）⇒ 旧安装包暂不可下载；原因待用户确认，若要恢复只能重发对应 tag（资产无法凭空找回）。
- **备份分支保护**：`backup/master-261213` 已推远端；GitHub 分支保护仍待用户设置。

**261209 批待办**

- **数据表卡**：字段改类型/选项、筛选/排序、转多维表、移动编辑/插入、单视图模板、图标/一句话说明、画册/看板记录面板、grid 行窗口虚拟化均已完成；**上限只限 200 行 / 10 字段**（261210 压缩；字节/非空单元格不再拦；每条记录附件个数已放开）。剩平板/横屏验收、跨重挂载粘贴去重、卡 UI lazy（mobile preload 收 12）。
- **移动端入口 modulepreload 13（预算显式放宽到 13）**：数据表卡 UI 进 `lakeRuntime` 后新增 1 条图标/共享 chunk；待卡 UI 改按需加载（lazy）后收回 12（`scripts/check-bundle-budget.mjs` 已注明）。
- **跨文档粘贴边界**：取消/中断时的孤儿回滚、卡卸载重挂后撤销会再复制一次、多源附件合并一次 IPC。
- **实机验收**：Tooltip 定位（顶栏/状态栏/设置/贴边翻下）与退场子菜单；移动 Sheet 输入区不接管/吞 click/键盘视口门控；dev 桌面打字→保存→S3 正文端口 19876；移动端少数派图文粘贴端到端。

**261124 批待办**

- **261124 审计残余（报告 `docs/audit-261124/` 已删、逐条证据 git 可查；B2–B9 与 P3 21/22 已随 v1.6.2–v1.6.4 修复，别重开）**：
  - **待复现 2 条**：⑤P3-3「手机快照合成底稿失败 + 快照无 sync-v3 目录时残留旧基线」（= B9-1 同一场景，三重叠加极小概率）；B9-2「Batch4-A 只换两库不换 sync-v3」。B1 的 folder download-to-trash 偏差 = 用户裁决语义（非 bug）。
  - **审计护栏建议清单（40+ 条）未逐条核销**：A/B/C 批修复已各带回归（~25+~22+~20 例）；8 条优先建议（commitFailedUploadKeepsLocalMeta / downloadFailureInPublishedRound / pullRoundKeepsUnsyncedQuick / rollbackKeepsUntouchedQuickDb / dfpRoundTripKeepsOriginalParent / quickSaveKeepsRestorePending / planMixedDriftMetaLock / firstEncounterFolderMapping）均挂在已修的 A1/A2/A4/A5/A6/A7/A8/B1 上、修复批已逐条带回归（测试名未必同名）；其余边缘断言要点在 git 历史各分册「护栏建议」节，补护栏时按需取。

- **mobile-snap 门禁裁决（受阻，先于本批）**：lake_gate(5556) 现为真实个人库（78 文档 / 夹具 0 / 无 `notebook-personal`）⇒ 与已提交基线不可比，`check:mobilesnap` 在 home-doc 态直接报「目录抽屉里没有可点的文档行」。A = 重灌夹具（gate-fixture.mjs，需先适配 `nodeType` 字段与默认笔记本 id 假设）+ 重烤；B = 承认新数据重烤（真实库会进基线）。**未动其数据、未重烤，等裁决。**
- **格式级改动仍在 `dirty` 之外**：切换/离开的保存闸已统一无条件过闸，但**关窗/退出**的 `onDirtyChange(dirty)` 只看文本镜像 ⇒ 只改样式（加粗等）的正文改动直接退出时可能不存；闭掉需退出路径同步 flush + 比对 body（单独小批）。
- **用户报的丢数据找回口径**：小记无历史快照、保存覆盖不留旧版 ⇒ 应用内能查的只有 text_cache（搜索索引最近保存版）与云端镜像（若当时已同步）；现场还在就先按这两条取证。

**261123 二次批待办**

- **设备弹窗截图**（lake_sync）：手动同步弹「首次相遇」询问（data-testid=first-encounter-ask，事实行+五选项）+ 后台自动同步不弹只挂状态；随装包窗口一起做（移动端 UI 已改未装包）。
- **「远端独有小记落小记回收站」物化变体**：state 世界物化下载条目后恢复原定语义（SYNC-PROTOCOL §21.4 已记）。
- paste 遥测小缺口：oversizeTableShape 耗时并入 paste.html 打点；原始剪贴板输入若再现（pbpaste 快照留证）可 100% 定罪粘贴事故输入。
- **45ddf98b 提交内容混装登记**：quick-soft-delete 修复与粘贴专案 chrome.css 选择器修复同提交（lead 收口 `git add -u` 纪律失误；内容无损、语义均已验证，仅记录）。

**261123 六线并发批待办**

- **Windows 真机验收**（顶栏融合）：先确认用户机器 arch（x64/ARM）再出对应安装包；验收 8 步 = 顶栏单层/拖拽双击最大化/按钮不被三键遮/主题跟随/F11 全屏/附件预览关闭可点/快捷键/贴靠（清单在 ae0c0399 交付简报）。
- **真机（小米）点收**（模拟器已验）：卡内打字插表情不吞卡、工具栏 ↶↷ 可见可点、整卡选中插图/插表出提示且卡完好、表格行高重开保持、S3 表单重开水合。
- **移动→移动双 AVD 设备级矩阵格**：管线级已 PASS（重导收敛即其语义核心），设备级待补（磁盘充足可起 lake_sync2）。
- **multi-end「迁入迁出后同步」固化**：按 bootstrapMigration.s3.integration 同款套路补 2 个真桶集成测试（桌面两路迁后同步）。
- **P2-B 大规模缺席保护待用户裁决**：现契约 = 顺序约束（导出端先上云→导入端再同步）；要加保护（首同步大规模缺席时拒绝自动删除待确认）需改同步语义+测试。
- **P3×4 现状钉住**（portable 对抗测试注释内有细节）：counts 不对照 / 条目名 UTF-8 字节数 / mapDesktopTree 去重 / 穿越名静默跳过 warning。it3 抖动观察项（疑测试基建：saveV3State 默认基线路径 + testSetup BodyStore 重置；断言已埋自诊断）。
- **小记「图片」内核内置工具项吞卡边界**（LAKEX-CONTRACT §5.63）：无我方可拦入口，需探索内核配置层；桌面媒体链接 insertGuard 接线 + insertBlockedNotifier 桌面宿主提示接线（通道已留）。
- **guide 同步清单（设置文案批）**：guide/12 备份与恢复、S3 配置页/第三方说明、AI 助手、空间开关、附件上限、更新中心的长说明句已变短——正文逐字引用需换新句（截图按惯例「以界面为准」）。
- settings 待确认 3 条（低风险已删）：思考强度「默认 high」、浏览器端行为差异说明、自动备份 6h 节奏说明；移动 save() 只回写 endpoint/region 两字段的小统一（settings-copy 观察项）。
- **AGENTS §7#19 复核**：lake_sync（emulator-5558）上 `adb shell input tap` 实测可用，与既有记载不符——按实测更新记载（见 AGENTS 该条 261123 注）。

**261122 大统一迁移包批待办**

- **设备/人工点收（装包已完成）**：① 手机「导出便携包到文件」→ 桌面「从便携包导入」走一遍；② 桌面「导出便携包」→ 手机导入走一遍；③ 桌面「从整库备份恢复（完整目录）」点收；④ 导入后配 S3 确认只做增量（基线随包）。
- ~~quick_note_assets 元数据回填~~（review 补强已关闭：反向导入从 .qnote 正文资源清单重建）。
- **登记边界**：移动画板素材在 localStorage，不随手机快照（桌面↔桌面走包/目录可带）。

**261122 批待办**

- **桌面目录「一跳一跳」待复现**：隔离实例量到 0 个 layout-shift、被展开行位置不动；若复现，最可能来源是 `.tree-row { content-visibility: auto }` 的**绘制闪烁**（去掉它 = 牺牲 10k 行的视口外跳过渲染），需要用户慢放录屏或指明笔记本/子文档数量。
- **移动端装包复验（两件事捆一起）**：① 小记预览图片/动图（共享解析器修复）；② 表格行高（`rowData.ia`）+ 行点击语义（文档打开/三角展开）。本机 `adb devices` 为空，需先起 AVD 再 `bash scripts/android-build.sh --sync --install`。
- **剪贴板位图待用户验收**：桌面复制图片 → 粘到 DSH / Codex / 微信三处各一次；若 DSH 仍不认，下一步是给 `text/uri-list`（需要主进程把资产落成临时文件）——先不动。
**261121 批待办**

**261121 批待办（第二批）**

- **移动端表格渲染待装包验**：本批用 `rowData[*].ia = 1` + `tb=WRAP` 兜「换行文字被 24px 行高裁掉」；本机没有在跑的 AVD（`adb devices` 为空）⇒ 未装包。下次移动端交付前 `bash scripts/android-build.sh --sync --install`，打开那张 Redis 表格看行高是否随内容长高。
- **桌面小记预览折叠观感待点收**：经典路径现在折叠 = `max-height: 220px` + 渐变遮罩 + 「展开/收起」；若 220 偏矮/偏高改 `QuickNotePreview.tsx` 的 `COLLAPSED_MAX_PX`（单一来源，移动端 slot 也用它）。
- **动图粘贴的写入端未定位**：用户确认超长链接来自「不同录屏软件的动图粘贴」。读取端已容错（`restoreEscapedCards`）；要堵写入端需要一份当时的正文（`.qnote.body`）或剪贴板 HTML。
- **移动端装包点收**：`MobileUsheetViewer` 与桌面同走 `normalizeUsheetWorkbook`（默认居中/自动换行/自动行高应同效），但本批未 `--sync --install` 设备验；动过 `src/core/usheetDoc.ts` ⇒ 下次移动端交付前先装包看一眼表格。
- **小记图片缩放「停顿约 5s 才生效」待复现（261121 用户报）**：本批已修「预览比例盒按原图尺寸 ⇒ 缩放后留大空白」（改用卡片显示尺寸）；但“拖动缩小后要等 ~5s”未复现（仓库内唯一 5000ms = 删除撤销窗口）。下次跟进要问清：编辑态拖动 vs 卡片预览、是否只在 GIF/大图、是否与保存/列表刷新时机重合；怀疑点是列表详情缓存 + 预览预热（`quickNoteDetailPrewarm`）只在刷新时更新。
- **真机从语雀网页复制**：本批验证用的是我们自己的**文档表格卡**（与语雀云端表格同源内核/同形 HTML）；语雀网页版实测未做 —— 若用户现场仍是一格，按 `usheetClipboardTable.ts` 头注释补该来源的样本。
**261120 批待办**

- **mobile entry 现余 2,665B（43,335/46,000）**：v1.5.4 又加了「已收起」与书架卡改版（+732B）；下一笔移动端入口增量前仍先看能否走懒加载（候选：第二个 tanstack 使用点、settings 抽屉里的静态重依赖、crashLog 仍被 MobileErrorBoundary 静态引用）。
- **移动端文档引用：真机（小米）未验**；另注意注册表是 `lazy` 组件，页面刚启动的极短窗口内若立刻插入文档引用会回落桌面浮层（理论窗口 < 一个 chunk 加载，实际未复现；要消掉就把 Sheet 改成静态 import，代价是 entry 预算）。
- **文档引用 Sheet 的设备观感待用户点收**（标题/搜索/行高/拖动调高）；`mobilesnap` 基线未因本批重烤（本批未改既有屏几何，新增的是新弹层）。
- **桌面右键菜单顶层新增两项**：其他入口（顶栏菜单/头部＋）未同步，若用户要求「所有入口一致」再评估（当前只按点单改目录右键）。

**261119 批待办**

- **快捷菜单剩余点收（261119 深链两路径已在模拟器实测通过）**：已验 = camera 深链直出相机（焦点 `com.android.camera2/CaptureActivity`）+ 取消留卡不再弹；clipboard 深链预填（可信按键造剪贴板 → 清空卡 → 触发深链文本完整回归）+ 空剪贴板不预填分支。待用户点收 = **长按桌面图标三项并列**（launcher UI 无法自动化）与真机（小米）链路。
- **cardMenu.tsx 收尾清理（261119 登记）**：CardMenuItem 的 focusable/ariaPressed 已无调用方（上轮为视频弹窗加的）、头注释仍提「与视频宽度弹层共用」——下批清掉。
- **表格色板案 2（261119 登记）**：core/colorPalette 单一来源 + ComponentManager 重注册 COLOR_PICKER_COMPONENT（须等选项 20 色定稿后落值、过 univerContract + usheet-kernel-probes、禁新增 patch）。
- **休眠色板登记（审计 §2.M）**：SheetMenuBody 圆点色板（无构建方）与「工作表标签更改颜色」（未实现）——动它们前先过配色审计口径。
- **inkPerf.test 墙钟断言满载 flaky（261119）**：35ms 预算满载跑出 40ms、单跑 3/3 过——与 perf.integration 同类口径（低负载为准）。
- **QuickNotePreview slot 代码出桌面图（261119 登记瘦身方向）**：组件拆分使 slotFrame/展开过渡不进桌面首屏（check-arch.mjs 注释同步登记）。
- **QuickNoteComposer 草稿防抖边缘（261119 观察）**：内核就绪前 300ms 到点会写 body:""、下次恢复丢富格式（只影响「打完字立刻杀进程」）。
- **速记失败提示文案双写（261119 登记）**：「速记内容准备失败」在 MobileApp catch 与 captureModeFlow 字节失败两处各一份（懒分包边界不共享常量）；要单一来源挪 toastBus。
- **nodeIcon 小清理（261119 登记）**：`.node-icon-picker__type-action` 与 kit `.ln-tabs__action` 重复（可再降 1）；页签选中态 text-1+600 是「原样式」本体，若要与 kit 墨线统一可一行切。
- **unicodeEmoji 数据注入面（261119 登记备用）**：内核 option `unicodeEmoji:{emojiGroups,emojiMap}`（未文档化，LAKEX-CONTRACT §5.60）——未来若要把目录面板的 emojiSearch 中文别名接进内核面板可走该面，当前补丁已够用不接。
- **batchNotes 软删列口径不一（261119 登记）**：`bridge/batchNotes.ts:81` 用 `deleted_at` 判 trashed，写路径（trashSubtree/trashRepository）标 `trashed_at`——回收站/批处理修面跟进。
- **TAP_REVIEWED 20+ 同型小目标（261119 登记）**：mb-segment__item(36)/med-f-btn(40)/mbt-cell-btn(24) 等（清单在 tapAreaContract TAP_REVIEWED）——多数一行 ::after 收口，下批一次清或 smallTap 走查定级；kit 自绘 checkbox/radio 15px 命中区未扩同登记。
- **按钮边界 B-4/B-10/B-12/13（261119 登记）**：固定 50dvh、键盘盖 foot、编辑 dock/让位账底安全区——前两者是定稿/契约不动，B-12/13 在 bottomChromeContract 允许清单待设备实测定级。
- **录屏取证教训（261119）**：H.264 GOP 关键帧再量化会产生「周期性全帧微差」伪影（本批曾误读为 0.8s 重绘环）——录屏分析先排关键帧伪影，静止段逐位比对 + 变化像素定位到盒级才算数。
- **发版前设备快照矩阵未跑（261119）**：mobilesnap 基线因色板/卡片几何变化待重烤（已在上方登记）；本次发版门禁 = 静态全量 + packaged smoke（CI 内联）+ 用户真机点收。
- **标签长按菜单设备点收**（261119）：装包已装；契约面无标签 API 无法自动种夹具，需用户上手长按验证。
- **视频宽度弹窗桌面实机目视**（261119）：机制与其它卡工具条菜单同款，低风险。
- **真机（小米）拍照复核**（261119）：模拟器已验直出相机；MIUI OEM 行为按 task-2 报告步骤（取消/EXTRA_OUTPUT 兜底）。
- **guide 3 张截图重拍**（261119）：android-home-quicknotes / android-home-library / android-settings-editor 仍是旧界面（文字已加「以界面为准」兜底）。
- **标签详情小记卡两态切换**（F-H 同型，261119 登记）：纯文本占位 → 富预览仍两态；quickNotes 侧已用 slotFrame 收口，标签卡未接。
- **预览层退场过渡**（261119 登记）：需 MobileApp/SettingsDrawer 挂载点配合；按「返回可直切」先例可接受。
- **useKeyboard.measure 与 softKeyboardVisible 判据收口**（261119 登记）：同一键盘可见性判据两处实现，建议 measure 委托收口单一来源。

**当前批次（261114 收口：设备 / 10k+100k 大库 / 2GB 便携包 / S3 多端回归）待办**

- **发版 v1.1.4 已完成**（tag/commit/workflow/资产见 §1「发布与推送事实」）；剩余只需等 Publish job 的 Gitee 镜像收尾并核对（GitHub Release 已发布）。
- **真机 2GB 便携包端到端导入未执行**：本批已验证导出/结构/Android 上限兼容（MAX_ENTRIES 250k，110,005 条 pass），但系统文件选择器无法在 CDP 自动化；需人工在设备走「设置→备份与恢复→便携包导入」，并确认 staging+payload 磁盘（约 4GiB 可用）。
- **S3 真实桶多端回归已完成**（261114，PASS）：真实七牛桶 `local-lake-hebei` 对象根前缀 `lakex-notes-dev3` 下 A,B 21/21、A–F/I/J 94/94、K（3 实例）14/14 全 PASS，residual=0、收尾 0 对象；命令与结果见 `scripts/multi-end-sync/README.md`。**移动端/真机仍不在本入口**（`--with-mobile` 明确未实现），移动端多端仍按 `scripts/multi-end-sync/README.md` 的移动端手工方法（A–K）执行（原 21 号报告，已删 git 可查）。
- **大库观察项**：桌面目录树 10k 行未虚拟化（约 20.1 万 DOM、renderer heap 313–317MB）本次仍可用，但继续增长需虚拟化/分页；热轮搜索曾出现 1.9s（冷轮 445ms），重跑确认是否抖动。
- **移动端↔桌面真实 S3 冒烟已完成（261114 手工）**：见 §0 收口验收；`--with-mobile` 仍未实现，后续可把该手工流程固化进 `regression.mjs`（需要 Android 驱动/配置注入）。
- **现代 Web 写法审计（261115 · v2 全量）**：见 [MODERN-WEB-AUDIT](MODERN-WEB-AUDIT.md)。语料 = GoogleChrome modern-web-guidance **252 篇**（克隆 `5e5cd33`）；判定 **命中 13 / 部分 68 / 干净 1 / 待验证 32 / 不适用 138**；工具 108 条（发布版 35）+ 手工 30 条问题清单（A01–A30）。实测运行时 = Electron 44.9.3 / **Chromium 152.0.7977.167**（`process.versions`）。v2 新发现：`NativeTitleTips` 拦截器三缺口、`content-visibility` 已用于目录树/大纲（10k 树的问题在 DOM 不在 CSS）、`boot.html` **476KB** 内联 APNG、无 `meta color-scheme` 导致首帧闪浅色、`scheduler.yield`/`useDeferredValue` 全缺。**已开工**：分支 `modernize/web-platform-261115`（master 已备份 + `backup/master-261115`）；A01/A03(步1)/A04/A07–A09(inert)/A12/A14/A15/A16/A18/A19/A21(部分)/A24/A25–A27/A29 已修，其余推迟项与依赖顺序见审计 **§11**（未合 master）。

**上一批次（261113 转小记 + 发版复核批）待办**

- **本批代码待办已清零**（task-105/106 已闭合：发版复核 P2/P3 + 移动端「转为小记」）；剩余只有设备点收与下一版发布（P0）。
- **S19（目录重建）：不计划**（显式 id 重建不是用户流程；矩阵登记即可）。
- 其余真剩余见下方 P0/P1/P2（设备点收 / 发版 / 已知欠账）。
- **接手清单（261113 会话收尾，给下一会话）**：当前 master `2c997420`（已双推）、v1.1.1 已发布、任务板 0 未完成；下列事项按「需裁决 / 设备 / 代码欠账 / 外部 WIP」分组，开工前先读本文件 §0–§2 与对应报告。
  - **① 用户裁决（261113 10:20，已定，别再问）**：(a) **下一版发版暂不做**——保持 1.1.1；要发时流程 = RELEASE-NOTES 补段 → `npm version …--no-git-tag-version` → 提交 → 注解 tag → 双推 tag（只有 tag 触发 CI；发前按 `docs/RELEASE.md` §七.4 核 Android 4 个 secrets + `GITEE_TOKEN`）。(b) **首篇编辑器 fallback 不做**（不拆内核 chunk、不改「启动自动打开」语义）。(c) **观感点收由用户自己验**（Q03 历史 Sheet / Q07 preview 档 / Q05 字号 / 桌面双击放大 / 平板「点空白落光标」）。(d) **移动顶栏 44→52 不做**。
  - **② 设备类欠账（需真机/构建）**：便携包 2GB 真机端到端导入（导出/格式/Android 兼容已 PASS）；更新中心设备验收（Android 下载→校验→系统安装器）；桌面 3 项实机 + 平板复验；导入/导出/键盘真机冒烟；依赖补丁 4 处升级复核；23 屏走查（本轮未跑，命令见 `24-release-review-ui.md`/`27-release-mobile-snap.md`，audit-261112 分册已删 git 可查）。
  - **③ 代码级欠账（可排期）**：复制多张大图同步阻塞（剪贴板 API 限制）；10k 文档/100k 附件桌面验收已 PASS（scripts/scale-acceptance），大库规模与真实 Android 物理机验收仍从未做过；缺正文/缺小记三条恢复路径仅单测 mock；移动端表格块级命令入口未接。**S3 流程审查剩余（低优）**：~~#10/#11/#12~~ 已修（261113 第二批）。~~#8 孤儿父各端各建随机「未分类」~~ **已修**：兜底新建改用固定 id `notebook-uncategorized`（单一来源，跨端同一本）；**认 id 不认名字** —— 用户自建的同名「未分类」一律不动，旧随机 id 不迁移（多一本同名无害）。复核报告保留不修：P3-4/5（**P3-6 已于 261113 修复并三态复验**）、F-10/11/14/16/17（理由见 `23/24-release-review-*.md`，已删 git 可查）。
  - **④ 外部并行 WIP（先确认归属，勿盲提交）**：工作树可能有其它会话的 `src/mobile/settings/**`、`scripts/mobile-audit/mobile-snap.mjs` 等未提交改动（261113 为移动设置页顺序对齐），与 §3 本批无关；提交前 `git status` 核对并只 add 自己路径。
  - **⑤ 参考**：发版复核 23/24/25/26/27 号分册（audit-261112，已删 git 可查；26 的 NO-GO 唯一阻塞=版本未 bump，已解决）；真实桶与多端 19/21 号（已删 git 可查；21 手工方法已搬 `scripts/multi-end-sync/README.md`）；日记语义 `AGENTS §3#25` + `docs/DIARY.md`。

**P0（不做就卡住主线）**

- **R1/R2 设备点收（门禁矩阵已全过，观感项待人工）**：已过 = Q04 / Q22、手机/平板 10 态 + 多维表 3 态 + 23 屏 + 窗口矩阵 + **桌面 42 态**（两轮 0 差异）；待人工 = Q03 历史 Sheet、Q07 preview 档、Q05 字号、桌面双击放大观感；真机 50950385 已装最新 APK。
- **下一版发布（v1.1.1 已发，下一版待定）**（流程 [docs/RELEASE.md](RELEASE.md)）：发布说明写清 ① inkDoc v4 旧端只读 / 手机需重装；② 标签顺序仅设备本地；③ 标签删除 = 缺席（两端都要升级）；④ 发版前全量矩阵；⑤ 发版前按 RELEASE.md §七.4 核对 Secrets（Android 4 个 + `GITEE_TOKEN`）。
- **每批收尾固定动作**：更新 §1 基线与门禁计数 + §3 + §0 批次抬头；提交后立刻回写。

**P1（该做但可排期）**

- ~~**移动小记画廊混入视频/音频**~~（已修，task-32：`previewAssets` 只筛 image mime；设备验证已随 10 态矩阵）。
- **图片缩略残余（261111 收口后）**：~~① canvas 回退可能写显示尺寸~~（已修 `866babd1`：复制图片写原图尺寸/不可知则省略）；② 复制多张大图时同步阻塞（剪贴板 API 限制，属性能专项）；③ 会话内放行依赖「待上传卡计数 = 1」，多图并发时当会话不缩（重开按正文 origin 缩，安全降级）；④ 桌面文档编辑器（Retina 优先）与平板未启用同类缩略（平板实际已启用，见复核报告）。
- **移动性能基线**：lake_gate 录制 + `--compare` 已通过（冷启 1586 / capture 893 / 写作卡热开 332 / 文档打开 4ms）；⚠️ **键盘两项该 AVD 采不到**，键盘长任务口径仍以 5554 历史记录为准（775→72ms）；换 AVD / 换包 / 改视口必须 `--record` 重烤。
- ~~**小记快路径 push-state 优化**~~（已修，task-83：移动端整行 `sync_v3_state` 3 读→1 读）。~~**push-baseline 548–795ms**~~ **已修（261113）**：A 重复点不重写基线 + 归位单查询 + 复用已读信封；C 方案把 baseline 搬出整行改落 `sync-v3/baseline.json.gz.b64`（5000 文档行 1.11MB→247B，文件 426KB，过桥约 -82%），预计 150–250ms（设备实测待补）。
- ~~**首篇编辑器 fallback 的最终解法（需用户裁决）**~~ **已裁决（261114）**：采用 ②「恢复标签为空时不自动开、保持空态」——已删 `core/coldStartNote` 冷启动落点，见 §0 本批。
- **设备类欠账**：便携包真实 3GB 数据验证；更新中心设备验收（Android 下载→校验→系统安装器）；桌面 3 项实机复核 + 平板复验；导入/导出/键盘真机冒烟；依赖补丁 4 处升级复核。

**P2（体验缺口 / 长期）**

- **docs 侧硬编码机器路径（R2 task-35 已清零）**：脚本侧 R0 清零；AGENTS / DEVELOPMENT / CODEX-GUIDE / MOBILE-OPS / 契约文档 / audit 存档里的本机绝对路径统一改成 `<repo>` 或 `$(git rev-parse --show-toplevel)`（示例统一写 `/Users/<you>/...`）；本机绝对路径已 0 命中（仅测试夹具里保留通用示例 `/Users/x`）。
- 大库与**真实 Android 物理机验收从未做过**；~~移动云清理无 UI 入口~~（入口早已有，261113 补预览/dryRun，D3）· ~~目录恢复后 `deleted_notes` 残留~~（261113 修，D4 墓碑退役）；缺正文/缺小记三条恢复路径只有单测 mock。
- 移动端文本格式未接入口（unlink / replace / style→code·quote / 表格块级命令族）；顶栏 44→52 需另开需求；平板「点空白落光标」待用户裁决。
- 移动端首轮元数据再发布（初始发布后第一轮整轮同步会因既有 tag 版本元数据做一次「只含元数据」的再发布；与快路径无关）。

**已闭合（别重复做；细节见 git）**

- **261113 批**：移动端「转为小记」（task-106，`a57cf3cf`）· 发版复核 P2/P3（task-105，`839c7a93`）· v1.1.1 发布（8 个 Release 资产 + 本地 packaged smoke）· 文档收口（AGENTS/DIARY/guide16/README/MOBILE-OPS）。
- **261112 日记收口批**：日记本固定不可变 + 取消标记已移除（task-84/85/87/88）· 移动目标剔除日记子树（task-90）· 转文档共享弹窗（task-91）· 转小记媒体搬运（task-92）· 回收站仅本地副本预览加固（task-89）· showNotice 全空间可见（task-93）· S3 多端 A–K 与 R-D（task-72/74）· 移动同步 warning 持久化 + apply_skipped 对齐代码（task-67）。
- 空间命名两端「知识库」；桌面按钮梯队 + 移动 `mb-btn`；AGENTS 预算（≤64KB 内）；首屏瘦身（entry 60KB / preload 6）；小记写作卡全屏 + 键盘长任务 775→72ms；单条小记推 13→11；手机/平板各 10 态快照 + 23 屏 + `edit-surface-invariants` 重标定 + capture 入口装置；图片缩略三边界 + 小记封面/预览去重；桌面/移动图片预览语义（双击 vs 单击预览双击编辑）。
