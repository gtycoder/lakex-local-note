# 页签卡富文本试验：把 Lake 编辑器挂进 Lake 文档（261226）

> 261226 晚：本试验已进入实现（EmbeddedLakeEditor / 每篇 10 卡上限 / 多维表 richText 字段）；落地契约见 docs/LAKEX-CONTRACT.md §5.98。

> 分支 spike/lake-tabs-richtext（基于 5592d873）。本文是性能测试报告，不是生产完成报告。
> 原始汇总：[experiments-lake-tabs-rich-261226.json](./experiments-lake-tabs-rich-261226.json)

## 结论（先说）

- **能挂 Lake：在页签里挂一个独立的小 Lake 实例，没有发现文档级性能崩坏。** 1 个 active Lake 页签，冷开时外层编辑器就绪后约 **+112ms** 出现富文本内容，整页稳定约 **+173ms**，GC 后堆约 **+1.4MiB**，DOM 约 **+226 节点**。外层正文打字没有变慢；滚动帧时与无页签/文字页签对照同档。
- **不建议为此引入 Vditor / OverType / Tiptap 第二套编辑器。** OverType 自身文档明确「图片不支持」「Markdown 语法常显」；Vditor 可用但仅本轮实际加载到的资源就 ~5.2MB raw / ~1.0MB gz，还要再接一套上传/主题/移动端；Tiptap 已在前一轮 P7 测过（默认继续 Lakex）。
- **建议走「共享的嵌入式 Lake 编辑面」**：同一个 EmbeddedLakeEditor 给页签卡与多维表富文本展开编辑复用（src/features/editor/embeddedLakeEditor.tsx）。页签内容 = .lake 子文档 HTML 字符串。
- **还不能算可直接上线**：选区浮栏会认内层选区（已复现）、内层还没有格式工具栏、移动端 dock 仍只认外层 editor、Android 未测。见「未做/待修」。

## 1. 试验实现（只证明方向）

- src/core/tabsCard.ts：TabsCardTab.format?: 'text' | 'lake'。缺省仍是旧纯文本；lake 时 content 是 getDocument('text/lake') 的正文片段。writeText/writeHtml 处理 lake：writeText 用粗粒度 HTML→文本（搜索镜像），writeHtml 直出 Lake 正文。
- src/features/editor/tabsCard.tsx：active 页签若 format === 'lake'，懒加载 EmbeddedLakeEditor（React.lazy + Suspense）；其他页签原 textarea 不动，旧数据不迁移。
- src/features/editor/embeddedLakeEditor.tsx：在 active 页签里 createLakeDocument(host, 'editor', ...)，配置只有 showToolbar:false、disableNativeToc:true、collapseNativeToc:true、disableVirtualRendering:true；noteId 由 [data-note-id] / 外层 editor 兜底读取，也接受调用方直传（多维表用）。contentchange → getDocument('text/lake') → 现有 apply(...) 300ms 防抖写回卡值；切页/卸载 flush 与销毁。本组件不自己防抖（复用 TabsCardEditor 的 apply）。
- 外部更新（外层 undo 等）通过 body prop 变化 → editor.setDocument 跟进。只给 active 页签挂实例；不是把外层 Lake block 树子块化。
- 多维表复用：EmbeddedLakeEditor 不依赖页签，直接传 noteId/body/onChange 即可。多维表目前没有富文本字段类型（现有字段类型里有 text 单行文本、markdown、ai 等）；要做需新增 richtext 字段类型/值形态，然后用同一组件作为展开编辑器。

## 2. 测量方法

- 机器 macOS，Electron 45 dev 构建（LAKE_RENDERER=scheme 读 dist/，仍 app.isPackaged=false），隔离的 LAKE_USER_DATA 拷贝；CDP 9333。
- 启动参数含 --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding：无头自动化时窗口被遮挡会让 Chrome 把 rAF 节流，先关掉才能测帧。
- 每次测量前 localStorage 清 lakex-local-notes-v3.tab-session → location.reload() → 等启动完 → 点 fixture 树节点。每份 fixture 3 轮，顺序交替，取中位。
- 5 份 fixture（同一 32 段基础正文；页签每个 2 个页签，第二个页签有两段）：

| key | 内容 | body 字符 |
|---|---|---:|
| control | 无页签 | 3,934 |
| text1 | 1 个纯文本页签卡 | 4,595 |
| text3 | 3 个纯文本页签卡 | 5,917 |
| lake1 | 1 个 Lake 页签卡（2 个 Lake 页签，active 0） | 16,087 |
| lake3 | 3 个 Lake 页签卡 | 40,393 |

- Lake 页签内容来自用 Lake 自己把一段 Markdown 转的 .lake（2955 字符）：H1、段落、加粗/斜体/删除线/行内 code、无序/有序/任务列表、引用、代码块、表格。
- 标记（rAF 轮询，ms from click）：editor = window.__desktopEditor 为真；inner = .lake-tabs-card__lake .ne-engine 文本出现标记；done = 首次 inner 出现后连续 15 帧 DOM 节点数无变化（稳定判据，非标准 TTI）。
- 内存 = 测量后 CDP HeapProfiler.collectGarbage ×2 后 Runtime.getHeapUsage.usedSize（MiB）。
- 打字 = 同步 20 次 document.execCommand('insertText') 的总墙钟（外层正文与内层各一次；单轮样本，仅方向性）。
- 滚动 = CDP Input.dispatchMouseEvent(mouseWheel, deltaY 80) 每 20ms 一次共 45 次；只统计「scrollTop 相对上一帧有变化」的帧的 rAF 间隔。滚动自动化绝对数不代表真实手感，只看组间差。
- 已知局限：1 台 mac、dev 包、小 fixture、没测 Android；没测 5k 大文档/大页签内容；没测真实 OS 键盘延迟。

## 3. 结果（3 轮中位）

| key | 外层 editor 就绪 | inner 出现 | 稳定 done | 最长帧间隔 | longtask 合计 | DOM 节点 | GC 后 heap |
|---|---:|---:|---:|---:|---:|---:|---:|
| control | 180 | — | 667 | 116 | 85 | 4,636 | 33.92 MiB |
| text1 | 162 | — | 716 | 133 | 93 | 4,659 | 34.06 MiB |
| text3 | 179 | — | 754 | 133 | 90 | 4,685 | 34.11 MiB |
| lake1 | 179 | 291 | 840 | 117 | 88 | 4,862 | 35.33 MiB |
| lake3 | 183 | 296 | 912 | 133 | 91 | 4,863 | 36.18 MiB |

- 相对 control：lake1 稳定时间 +173ms / heap +1.41MiB（相对 text1：+124ms / +1.27MiB）；lake3 +245ms / +2.26MiB。
- lake-tabs:inner-create 测了「createLakeDocument + setDocument」：lake1 = 26/26/27ms；lake3 每轮挂 2 个 → 26–27ms + 17–18ms。
- 打开时外层编辑器就绪时间（~180ms）和最长 long task 没有明显差别；差别主要发生在 inner 挂载与随后几十帧。
- 因为外层 virtualRendering，lake3 冷开时通常只挂 1–2 个内层实例（滚到该卡片才挂其余）；滚过 3 张卡后 DOM 中 inner=3 也可正常 mount。

### 3.1 正确性冒烟

- 在内层输入 → 约 300ms 后 window.__desktopEditor.getDocument('text/lake') 的卡值包含输入；reload 后还在。
- 点击页签 2 → active 切换 → 内层重建 → 再切回页签 1，内容还在；始终只有 1 个 inner engine。
- 内层 Cmd+Z：撤回内层最后插入，内层编辑器仍存活，外层文档结构未变（window.__desktopEditor 正常）。
- 无 console 异常。
- 样例里实际渲染/编辑的：H1、加粗/斜体/删除线、行内 code、无序/有序/任务列表、引用、代码块、表格。图片/附件/音视频没放样例、没测内层上传资产落盘；按 createLakeDocument 的同一配置应有同能力，未验证。
- **已复现的问题**：在内层选中文字，外层 .selection-toolbar 也弹出（容器的 contains(selection.anchorNode) 为真）→ 外层选区浮栏会认内层选区。要按 inner 宿主排除/转发，否则可能作用到外层选区。

### 3.2 外层打字（20 次 insertText 总耗时）

control 50.4ms / text1 58.3ms / lake1 44.4ms（首次 6.3–7.9ms，之后 1.3–3.6ms 每次）→ 挂 Lake 页签未见外层输入变慢。
内层打字：20 次共 44.5ms（首次 12.5ms，后续 1.2–2.7ms）→ 没有每键序列化拖慢。

### 3.3 主动滚动帧（两轮）

p50 全组 32–33ms（这是这次脚本滚轮驱动下的基线，控制组也如此，不能当产品帧率）；p95：control 50–52、text1 50–81、text3 81–85、lake1 50–51、lake3 49–67ms。无 Lake 的 text3 p95 反而最高；没看到 Lake 内层带来的滚动劣化。

## 4. 轻量编辑器调研（不多花时间重测）

- **OverType**（MIT，2.9.0，~154KB min / ~44KB gz）：透明 textarea 叠层的 Markdown 编辑器，不是 contenteditable。官方 README 的 Limitations 明确：Images Not Supported（变高图片会破坏字符对齐）、Visible Markdown Syntax（**bold** 的星号永远可见）、所有内容同一字号、不能有不同字号的标题。任务列表/表格语法能写，但图片/附件/音视频达不到需求；不适合「开箱即用富文本」。
- **Vditor**（MIT，4.0.1）：功能齐（所见即所得/IR/sv、表格、任务列表、图片上传、多媒体）。但是运行时要由 cdn 指路加载 lute.min.js（3.74MB raw / 599KB gz）等一套资源。本轮在隔离 Electron 页里实测加载了：lute 3.74MB、highlight 1.05MB（300KB gz，本次样例含代码块所以触发）、index.min.js 297KB（71KB gz）、index.css 48KB 等 → 约 5.2MB raw / ~1.0MB gz；从导航 start 到 after ≈231ms。开箱即用，但不算轻；还要处理 cdn 本地化、第二套 CSS、Markdown 与 Lake 正文两种格式、上传接本机资产。
- **Tiptap**：上一轮 P7 的同夹具对比是 1k/5k/10k 冷开 3.15×/3.24×/2.26×、5k 滚动不可用、内存 1.45–2.0× → 默认继续 Lakex。用户也认为 Tiptap 测试做得太重；本轮不重新展开。
- 结论：**轻量编辑器里没有明显优于「复用已载入的 Lake 内核」的候选**。Vditor 是最像能用的外部候选（真到要换引擎时才值得投入）；OverType 不满足图片等硬需求。

## 5. 下一步（若确认走 Lake）

1. 给 EmbeddedLakeEditor 接「内层选区浮栏」（或让小浮条出现在卡片内），并屏蔽外层 selection toolbar / outer block handle 对内层选区/block 的误判。
2. 移动端：EditorDockHost 现在只绑定外层 editor 实例（src/mobile/editor/EditorDockHost.tsx）→ 需要把命令路由到「当前焦点所在 inner editor」，选区快照也要按 inner。否则手机端的内层只是能显示不能格式化。
3. 新增页签默认值怎么办：当前插入仍产生旧 text 页签；若全量转 lake，创建空正文用 emptyLakeBody 一类 helper，并要处理老纯文本页签的轻量转换。
4. 多维表：复用 EmbeddedLakeEditor（传 noteId），新增 richtext 字段类型/值形态（目前只有 text/markdown/ai）。一次只有一个展开编辑实例，代价同 lake1。
5. 安全/数据：卡值现在会把 .lake HTML 塞进英文 JSON 再 URL-encode，文档体积会涨（本轮 lake1 16KB vs text1 4.6KB）；这属于内容本身，需沿用现有资产声明/搜索文本缓存约定。

## 6. 复现文件（临时，未入库）

- fixture ids: /tmp/lakex-richtab-fixtures.json；fixture 用 page 内 window.lakeNative.createNote/saveNote 写入。
- 冷开脚本：/tmp/lakex-richtab-bench.mjs；滚动脚本：/tmp/lakex-richtab-wheelbench2.mjs；Vditor 页面：/tmp/vditor-bench/。
- 原始：/tmp/lakex-richtab-bench-results-v2.json、/tmp/lakex-richtab-wheel-results2.json。
