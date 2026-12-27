# DATA-TABLE-CARD.md — 内联数据表卡（桌面编辑 / 移动只读）

> 261209 用户点单：正文里内联一张「数据表」（对标语雀云端数据表的表格/看板/画册），数据存卡值、随正文同步。
> 单一实现来源：`src/features/editor/dataTableCard*` + `src/core/dataTableCard/**`；本文只写契约，不写流水账。

## 1. 形态与入口

- 内核自定义块卡：`customBlock` + `customName="lake-data-table"`（画册/看板入口是同一组件的不同 `customName`，共用实现）。
- 轻量注册器同步提供模板、图标和复制/导出表示。只有渲染真实卡时才请求卡片视图及样式。加载失败只影响本卡，用户可在原位重试。
- 插入面板/斜杠：`/table`、`/gallery`、`/kanban`（同一张卡，初始 `activeViewId` 不同）。
  三项**自成独立分组「数据视图」**（`group-datatable`，排在插入面板最末），不挂在「小工具」（261209 用户点单：别都堆在一个组里；261210 移到最末）。
- **插入哪个就是哪个**（261210 用户点单）：模板只建自己那一个视图；卡头页签 = `value.views` 里**真实存在的视图**，不再常驻表格/看板/画册三个类型按钮（此前点一下就新建视图）。新增视图只能从「＋ 新增视图」菜单里显式选类型；**同类型可建多个**（默认名重复自动编号：画册 → 画册 2）。页签右侧「⋯」菜单 = 重命名 / 删除视图（至少保留 1 个；删 active 回落邻居；只删视图配置，不动记录）。
- **画册默认两张卡有名字**（261210 用户点单）：画册模板 = 文本列 + 附件列（2 列）× 3 行，主字段预填「卡片 1/2/3」（可随意改）；表格 / 看板模板仍是空表结构。
- **卡头操作靠右**（261210 用户点单）：视图页签在左，筛选 / 排序 / 转为文档表格 / 转为多维表收进右侧工具组（`margin-left:auto`、按钮间距 2px）。
- 视图：grid / kanban / gallery（可多视图，同类型可重复）；kanban 按单选字段分组，gallery 封面 = 图片/附件字段第一张（`?w=` 缩略）。
- 下拉（表格单元格 / 看板分组字段 / 看板卡片分组）：**桌面**编辑态走桌面 `AdaptiveSelect` 原语（支持 base-select 用 `NativeSelect`，否则同一位置回退 `Select` 的自有菜单；卡只在 `.lake-data-table__card-select*` 修饰类上约束宽度/布局，不覆盖 `.ln-*`）；**移动端**编辑态保留原生 `<select>`（移动端自有样式层不加载桌面 kit/overlay）。

## 2. 卡值（随正文落盘）

```ts
interface DataTableCardValue {
  version: 1; tableId: string; name: string;
  fields: BitableField[];   // 复用 core/bitable 类型；fields[0] = 主字段（不可删）
  records: BitableRecord[];
  views: BitableView[]; activeViewId: string;
}
```

- 内核会额外写 `$name` / `$htmlStr`；`$htmlStr` 约占卡值一半。
- 上限（单一来源 `DATA_TABLE_CAPS`）：**200 行 / 10 字段**（261210 用户裁决：字段从 20 压到 10；卡值字节与非空单元格不限制，`dataTableValueBytes` 只用于展示）。

- 触顶只拒绝增长；缩减/清理放行；触顶提示「转为多维表文档」（已支持一键转换）。
- 每次 `updateCardValue` 整份传值（顶层浅合并）；300ms 防抖；IME 组合期不落盘；失焦立即落盘。

## 3. 资产（图片 / 附件）

- 卡值只存引用 `{ filename, url, name, size, mime }`；字节走**宿主文档** `note-assets/<noteId>/`，上传走 `uploadResource(宿主 noteId)`。
- `filename` 必须是磁盘名（`parseLocalAssetUrl(url).filename`，不能直接用 `uploadResource` 返回的展示名）。
- 单文件 25 MiB；**每条记录的附件个数不设上限**（261210 用户裁决，取消 ≤6）；删除只删引用，文件由孤儿扫描/GC 回收。
- **跨文档粘贴**：编辑态卡通过 `copy_note_assets` 把外来引用复制到宿主文档并重写，失败项丢弃并提示。同一个桌面进程内，关页再打开同一张卡时，主进程按目标文档及卡节点检查并复用近期复制回执。撤销或删卡后迟到的复制只留下正常登记的孤儿文件。阅读态只展示引用。
- **端口**：正文本机资产 URL 一律按规范端口 **19876** 落盘；载入时 `addAssetAccessToken` 映射到当前实例端口（含 percent-encoded 卡值），保存时 `stripAssetAccessToken` 写回 19876（见 `src/lib/assetPort.ts`）。
- **表格附件格粘贴图片（261218）**：编辑态点附件格空白 = active + focus（空态显示「粘贴或拖拽至此」；点缩略图/chip 不算选中）；`onPaste` 认 `clipboardData.items` 的 kind=file → `getAsFile()`（部分来源只给 items），没有 file 项才回退 `clipboardData.files`（同一次只上传一次）；点格外部收起 active。挂载入口仍是这一格，卡内 paste 不冒到内核。

## 4. 撤销 / 焦点

- 内核撤销只重置模型卡值、**不会**把新 `cardValue` 重推给卡组件 ⇒ 卡订阅 `contentchange`，按 `ne-card` id 从 `getNodeById(cardId).attrs.value` 回读。
- 一次 300ms 提交 = 一个撤销事务；输入框内 ⌘Z 是内核死区，v1 口径 = 点卡外撤销。

## 4.5 视图筛选 / 排序

- 每个视图各自一套 `filters` / `filterOperator` / `sorts`（`BitableView` 字段），随卡值落盘；切视图互不影响。
- 求值单一入口 `viewData.visibleRecordsOf()`，三视图共用；语义复用 `core/bitable`：`evaluateFilterNode`、`filterOperatorsFor`、`applyViewToRecords`（含单选 optionOrder 稳定序）、`bitableFieldValue`。
- 卡内附件引用 `{filename,url}` 与多维表 `BitableAttachment` 形状不同：求值前只做 `file = filename` 投影，不写回卡值。
- 编辑态入口在 ViewBar（筛选/排序 + 计数角标），面板按需加载（`ViewRulePanels` lazy，避免把 bitableCells 拉进移动端入口 preload）；保存一次 `applyDraft`、受 caps 约束。
- 画册/看板编辑态点卡片打开**记录面板**（`RecordPanel`：文本/数字/单选/日期/附件；桌面贴右、移动底部 Sheet；不含每行正文）；阅读态仍只读/看图。
- 画册编辑态：网格末端 / 空态有「添加卡片」（走现有 `addRow`：`addRecord` + 200 行上限提示）；记录面板底部「删除记录」＝ 一次 `deleteRecord` + `applyDraft`（与 grid 行删除同口径，无确认框）并关闭面板（删当前视图回落到表格时也关面板）。
- **画册记录右键菜单（261218）**：与多维表画册同一组 5 项 —— 向左插入记录 / 向右插入记录 / 复制记录 / 展开记录（Space）/ 删除记录；插入与复制走 `core/dataTableCard/ops` 的 `insertRecord` / `duplicateRecord`（按记录原始顺序、一次 `applyDraft` = 一次撤销、200 行上限提示；复制是 values 深拷贝）；只在编辑态出现（右键 `preventDefault + stopPropagation`，不落到文档文字菜单）；记录面板开着时 Space 也展开菜单选中的记录。
- 只读/移动端：应用当前视图的筛选/排序，不渲染编辑入口、不写卡值。

## 4.6 记录面板（画册 / 看板编辑态点卡片）

- 头部 = 上一条 / 下一条 + **记录标题**（主字段文本，空值「未命名记录」）+ 关闭；桌面右侧浮层（420 宽、无遮罩），移动端底部 Sheet。
- 桌面字段行 = 类型图标 + 字段名（左）+ 控件（右）；**主字段也是一个普通字段行**（标题只读展示）。
- **图片/附件字段直接复用多维表的 `AttachmentCell`**（261210 用户点单）：选文件 / 拖入 / 粘贴、空态「粘贴或拖拽至此」、
  chip hover 全名、点图预览（Lightbox 范围 = 本单元格）、「⤢」展开面板（拖拽排序 / 改名 / 下载 / 删除）。
  适配层 = `dataTableCard/RecordAttachmentField.tsx`（**懒加载**，不把 bitableCells 拖进内核 chunk）：
  卡值 `{filename,url,name,size,mime}` ↔ 多维表 `{file,name,size}` 只在这一层互转，写回时按 filename 保留 url/mime。
  混合字段的展示由 `AttachmentCell` 的 `mixedMedia` 提供：图片给缩略图、其它给类型图标，文件全收（不误用 imageOnly 的拒收）。
- 字段编辑仍走卡的 300ms 防抖 / caps / 一次撤销事务；关闭面板先 flush。移动端 Sheet 继续用卡内简易控件（不改移动端触控几何）。
- **字段编辑 = 多维表 FieldEditorModal**（261210 P0，桌面）：表头类型按钮 / 「＋ 字段」/ 记录面板「新增字段」都开同一个编辑器
  （名称 + 类型 + 选项；主字段锁文本、有数据禁改类型）；类型列表裁到卡的 5 种，compact 隐藏必填/默认值/格式/关联/AI。
  编辑器懒加载（dataTableCard/FieldEditorDialog.tsx），移动端暂仍用本卡的类型小菜单。
- **记录详情字段行 = 多维表 CellEditor**（261210 P1）：文本/数字/单选/日期与多维表同一套控件（文本展开、OptionPicker 可搜索新建、共享日历），
  图片/附件仍走 AttachmentCell 适配层；懒加载（RecordFields.tsx），移动端 Sheet 不变。
- **排序规则行 = 共享 SortRuleList**（261210 P1，features/bitable/SortRuleList.tsx）：多维表文档与卡共用字段下拉/方式/删除/添加；
  卡只保留「草稿 + 保存」外壳（多维表即时写文档）。
- **点外关闭必须放过面板自己的浮层**（261210 现场）：附件展开面板 / 日期选择 / 图片预览都是 body 层 portal，
  面板的 `mousedown` 外点判定要用 `isInsideOverlaySurface()`（`[data-context-menu]`）与 `dialog` 豁免；
  否则点「添加本地文件」会先关掉面板 ⇒ 系统文件框永远不弹（行内「+」不受影响，所以此前只在展开面板复现）。
- **表面风格 = 本卡**：面板 / 附件展开浮层都走 `--lake-*` 中性面（0.5px 边、白底、`--lake-radius-*`、胶囊按钮的 hover 才是 `--lake-bg-hover`），
  不沿用多维表抽屉的灰标题条 / 浅蓝 body（`popoverClassName="lake-data-table__attach-expand"` 只作用于数据表卡）。

## 4.7 剪贴板与转为文档表格（261222）

- **复制数据表卡**：`EditorTab` 的 copy/cut 在选区**恰好是一张完整数据表卡**时，同时写多种剪贴板表示：
  `text/html` = `dataTableWriteHtml`（完整数据表 HTML，外发用）；`text/plain` = `dataTableWriteText`（TSV）；
  `application/x-lakex-data-table+json` = 内部卡值载荷（`{ version:1, cards:[原卡值] }`，单卡）。
  外部应用不认识内部 MIME，只用 HTML/TSV；Lake 自己的粘贴（EditorTab paste capture）先读这个 MIME，
  校验后 `insertCard("customBlock", 原卡值, true)` 重建**可编辑数据表卡**。混合选区 / Ctrl+A 不命中（防吞内容）。
  块手柄菜单「复制」遇数据表卡时不走单图片分支（它有 `<img>` 但不是单图块），改走同一份 copy 事件管线。
  `normalizeClipboardHtml` 的「NE-CARD 有 img 就压成一张图」捷径对 `lake-data-table` 关闭。
- **转为文档表格**：ViewBar 新入口（桌面编辑态，`onConvertToDocumentTable`）。确认框展示「当前视图可见 N 行 × M 字段」；
  `buildDataTableDocumentTable` 输出 `text/lake` 原生 `<table class="lake-table">` HTML：按当前视图筛选/排序 + 隐藏字段排除，普通格为 `<p><span>`，
  **图片/附件字段按 `attachmentRefsOf` 转成 inline image / file 卡**（`buildLakeImageCardValue` / `buildDoneFileCardValue` + `encodeCardValue`，不再转成文件名文本）；
  然后 `focusCard(cardId)` → `insertAtSelection("text/lake", html)` 替换原卡（一次可撤销事务；空表也保留表头行）。
  **261222 修正**：初版走 `text/markdown` 会把图片/附件写成文件名 ⇒ 用户实测丢资源；现走 `text/lake`，已用 live `kernel.readData` 验证 2 行 2 列 + image/file 卡均可读。
  多视图/筛选/排序配置不保留；只读/移动端不渲染此入口。

## 5. 移动端

- 移动端阅读态走内核 Viewer，显示当前保存的视图及数据。编辑态从内核编辑入口加载同一份卡组件。
- 窄屏：表格横滚 + sticky 表头 + 50vh 卡内滚动；看板 240px 横滚列；画册 2 列 4:3。
- 移动端 dock「＋ → 数据表」可插入（内核 `insertCard("customBlock", …)`，轻量 init，不引卡 UI）；小记写作卡共用 dock，也会出现该项。
- 移动端编辑态可改单元格/加行加字段/字段菜单/附件；阅读态严格只读；筛选/排序/转为文档表格/转为多维表不在移动端渲染。

## 6. 尚未实现（待办）

平板与横屏设备验收。
**能力扩展方向**（字段编辑器/记录详情/视图复用多维表）见 `docs/INLINE-BITABLE-CAPABILITY.md`；P0 = 卡复用 `FieldEditorModal`（新增字段可命名），待裁决后实施。

## 7. 关键文件

- `src/core/dataTableCard/{value,ops}.ts`（纯模型，单测）
- `src/features/editor/dataTableCardRegistration.tsx`（注册、插入项、加载和重试）与 `dataTableCard.tsx`（编辑和阅读视图）。
- `src/features/editor/dataTableAssets.ts`（上传）、`dataTableAssetCopy.ts` + `electron/dataTableAssetCopy.ts`（跨文档复制）
- `src/lib/assetPort.ts`（端口规范/归一）
