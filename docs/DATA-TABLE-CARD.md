# DATA-TABLE-CARD.md — 内联数据表卡（桌面编辑 / 移动只读）

> 261209 用户点单：正文里内联一张「数据表」（对标语雀云端数据表的表格/看板/画册），数据存卡值、随正文同步。
> 单一实现来源：`src/features/editor/dataTableCard*` + `src/core/dataTableCard/**`；本文只写契约，不写流水账。

## 1. 形态与入口

- 内核自定义块卡：`customBlock` + `customName="lake-data-table"`（画册/看板入口是同一组件的不同 `customName`，共用实现）。
- 插入面板/斜杠：`/table`、`/gallery`、`/kanban`（同一张卡，初始 `activeViewId` 不同）。
- 视图：grid / kanban / gallery；kanban 按单选字段分组，gallery 封面 = 图片/附件字段第一张（`?w=` 缩略）。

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
- 上限（单一来源 `DATA_TABLE_CAPS`）：**200 行 / 20 字段**（261209 用户裁决：卡值字节与非空单元格上限放宽，不再限制；`dataTableValueBytes` 只用于展示）。
- 触顶只拒绝增长；缩减/清理放行；触顶提示「转为多维表文档」（已支持一键转换）。
- 每次 `updateCardValue` 整份传值（顶层浅合并）；300ms 防抖；IME 组合期不落盘；失焦立即落盘。

## 3. 资产（图片 / 附件）

- 卡值只存引用 `{ filename, url, name, size, mime }`；字节走**宿主文档** `note-assets/<noteId>/`，上传走 `uploadResource(宿主 noteId)`。
- `filename` 必须是磁盘名（`parseLocalAssetUrl(url).filename`，不能直接用 `uploadResource` 返回的展示名）。
- 单文件 25 MiB、每记录 ≤6；删除只删引用，文件由孤儿扫描/GC 回收。
- **跨文档粘贴**：卡检测到 ref 的 noteId ≠ 宿主时，调 `copy_note_assets` 复制到目标 note 并重写引用（同文档跳过；失败项丢弃并提示；见 `dataTableCard/assetCopyPlan.ts`）。
- **端口**：正文本机资产 URL 一律按规范端口 **19876** 落盘；载入时 `addAssetAccessToken` 映射到当前实例端口（含 percent-encoded 卡值），保存时 `stripAssetAccessToken` 写回 19876（见 `src/lib/assetPort.ts`）。

## 4. 撤销 / 焦点

- 内核撤销只重置模型卡值、**不会**把新 `cardValue` 重推给卡组件 ⇒ 卡订阅 `contentchange`，按 `ne-card` id 从 `getNodeById(cardId).attrs.value` 回读。
- 一次 300ms 提交 = 一个撤销事务；输入框内 ⌘Z 是内核死区，v1 口径 = 点卡外撤销。

## 4.5 视图筛选 / 排序

- 每个视图各自一套 `filters` / `filterOperator` / `sorts`（`BitableView` 字段），随卡值落盘；切视图互不影响。
- 求值单一入口 `viewData.visibleRecordsOf()`，三视图共用；语义复用 `core/bitable`：`evaluateFilterNode`、`filterOperatorsFor`、`applyViewToRecords`（含单选 optionOrder 稳定序）、`bitableFieldValue`。
- 卡内附件引用 `{filename,url}` 与多维表 `BitableAttachment` 形状不同：求值前只做 `file = filename` 投影，不写回卡值。
- 编辑态入口在 ViewBar（筛选/排序 + 计数角标），面板按需加载（`ViewRulePanels` lazy，避免把 bitableCells 拉进移动端入口 preload）；保存一次 `applyDraft`、受 caps 约束。
- 画册/看板编辑态点卡片打开**记录面板**（`RecordPanel`：文本/数字/单选/日期/附件；桌面贴右、移动底部 Sheet；不含每行正文）；阅读态仍只读/看图。
- 只读/移动端：应用当前视图的筛选/排序，不渲染编辑入口、不写卡值。

## 5. 移动端

- `body.lake-mobile` ⇒ **强制只读**（不挂编辑 hooks、不写卡值、不调上传/复制）；ViewBar 可切视图，但只改组件本地 state。
- 窄屏：表格横滚 + sticky 表头 + 50vh 卡内滚动；看板 240px 横滚列；画册 2 列 4:3。
- 移动端 dock「＋ → 数据表」可插入（内核 `insertCard("customBlock", …)`，轻量 init，不引卡 UI）；小记写作卡共用 dock，也会出现该项。
- 移动端编辑态可改单元格/加行加字段/字段菜单/附件；阅读态严格只读；筛选/排序/转多维表不在移动端渲染。

## 6. 尚未实现（待办）

跨重挂载的粘贴复制去重、卡 UI 按需加载（把移动端入口 modulepreload 收回 12）、平板/横屏设备验收。

## 7. 关键文件

- `src/core/dataTableCard/{value,ops}.ts`（纯模型，单测）
- `src/features/editor/dataTableCard.tsx`（卡组件/注册/插入项）+ `dataTableCard/{GridView,KanbanView,GalleryView,ViewBar,cells}.tsx`
- `src/features/editor/dataTableAssets.ts`（上传）、`dataTableAssetCopy.ts` + `electron/dataTableAssetCopy.ts`（跨文档复制）
- `src/lib/assetPort.ts`（端口规范/归一）
