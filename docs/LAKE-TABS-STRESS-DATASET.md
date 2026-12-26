# 261227 页签压力数据集（50 文档 × 5 页签块 × 10 页签）

位置：dev 数据中的新笔记本 **页签压力测试 · 50×5×10**（id 62432cb3-b087-4434-8cd5-0e2a4bebfa51），根下 50 篇 **页签压力 01…50**。

## 规模

- 50 文档 → 250 个 lake-tabs 块 → **2,500 个页签**。
- 每文档正文 ~764KB（save 后 ~764,431B；doc 50 因测过一次切页被内核回填 $htmlStr → 917,588B）；50 篇合计 38.37MB。
- 每 doc：600 个 p、150 个 h1-h3、50 个 table、50 个 codeblock、50 个 image；
  11 种自定义块各 5 个：drawing-board、flowchart-board、uml-board、drawing-mindmap-board、text-to-diagram、lake-data-table、lake-data-table-gallery、lake-data-table-kanban、lake-locked-text、lake-note-ref、lake-ai-assistant。
- 每页签的固定主题：文本 + 格式化 span + 列表 + 引用 + 示例表 + 代码块 + 图片（两张交替）；再加一个主题卡。
- 每个块 10 个页签顺序固定：01 加密文本、02 画板、03 流程图、04 UML 图、05 思维导图、06 文本绘图、07 数据表、08 画册、09 看板、10 引用 + AI。
- active 都是 0 → 初始打开先挂 01 加密文本（较轻）；切到 02–10 才会加载画板/数据表等重卡。这是为了首开成本更低而选的默认；未做「active=画板」的受控耗时对照。
- 每文档上传 2 张本地 PNG（1200×800 / 900×600，约 56KB / 51KB）到该 note 的 note-assets。

## 本轮实测（dev Electron + CDP，清理后 reload）

- 单文档从空白：点击到 5 个 lake-tabs 卡 + 5 个 embedded .ne-engine 就绪 **1,275ms**；DOM 14,182 节点；GC 后 heap 141.38→165.43MB（**+24.0MB**）。5 次 lake-tabs:inner-create 33–37ms。
- 首个 tab 从「加密文本」切换到「02 画板」：**118ms**（内层 create measure 67ms），卡内 .ne-engine 1。
- 已开一个压力文档后再开第二个压力文档： observer 命中 **918ms**，GC 后 heap 186.07→202.66MB（**+16.58MB**）。
- 单文档 5 个 embedded 实例、每实例约 7.7KB Lake 内容（从 list 算 7.7k 左右）；单文档 24MB 说明还有外层 764KB JSON 的解析/模型存储。
- 结论：单文档可开（~1.3s / +24MB），但 3 个同开 heap 已近 200MB（dev）；50 篇同时开约 ~1GB 量级（外推，不要真的全开）。日常最多开 1-2 篇压力文档；重卡按页签点击加载。
- 注意：数据集是压力夹具（可以删）；不是正常文档。若测完切回普通文档。

## 复验方法

- 侧栏滚到新笔记本（树是虚拟列表，需滚到底才渲染出节点）；打开「页签压力 01」。
- 首屏 5 个页签块；每个块 10 个页签。点「02 画板」等可观察切页加载。
- 右上方 tab 打开多个压力文档可测内存。
