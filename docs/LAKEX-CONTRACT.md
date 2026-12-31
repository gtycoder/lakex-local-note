# LAKEX-CONTRACT.md — 闭源 lakex 内核：行为契约 + 调试速查表（会话必读）

> **本文件是给"所有会话"的知识库**：把我们对**闭源 lakex 内核**（vendor `@dlient/lakex-doc-react` 源码里转换出的内核 bundle，即语雀 `@alipay/lakex-doc` 打包品；2026-09-16 起内核 **v1.99.0**）
> 通过实测 + 反编译**已经观测到的行为**固化成：① 结构化的接口契约（设计为 `lakex-contract.d.ts`，待落地）；② 一张报错定位速查表。
> **什么时候看本文件**：只要会话涉及 lakex 编辑器——遇到内核报错、命令点了没反应（no-op）、DOM/CSS 不对、
> 要新加编辑器能力、要改 `src/features/editor/**` ——先查本文件，再动手。
> ⚠️ **分发边界（261022）**：内核产物（`vendor/lakex-doc-react/`、`public/vendor/lakex-doc/`、`public/vendor/lakex/`）
> **以 vendored 形式随本仓库提供**（未取得语雀授权，风险自担，见 `NOTICE`）。下文所有路径/源码引用都指本工作区。

---

## 0. 一句话定位

- 不是给 lakex 补文档（lakex 文件一个字节都不动）；是给**我们自己的代码**补一份"我们观测到的、可依赖的接口契约"。
- 目的是把散落在 `lakeRuntime.ts` 等文件注释里的反编译结论，收敛成一处可被类型系统检查的"总账"，降低黑盒导致的静默失败。
- 本文件 = 该契约的设计稿 + 维护守则 + 调试速查表；落地产物 = 新增 `src/features/editor/lakex-contract.d.ts` + 替换 `as any`（待办，见 HANDOFF §3）。

---

## 1. 背景与动机（为什么值得做）

- 260908 内核替换评估（工作区根 `lake-kernel-swap-analysis-260908.md`）的核心反直觉发现：
  vendored "闭源" bundle **未加密、未压缩、字符串/方法名/断言里的源码路径全保留**（es.js 33.8 万行，
  模块注释带真实 monorepo 路径，如 `framework/kernel/src/model/selection/position.ts:44`；命令/文案/i18n 全明文）。
- 因此"很多问题查不到"的真因排序是：**1) 内核无类型（d.ts 仅 9 行 any）→ 全凭试错；2) 体量大（约 49 个插件包）无入口文档；3) 行为契约（事件负载/卡数据形状）不公开**。
- 结论：这些痛点**不依赖换核即可缓解**——本文件就是缓解手段。换核判断与差距矩阵见评估文档 §4/§9，本文件不重复。
- 方法论对齐：项目既定原则 = 先实测拿数据，再反编译 dist 确认机制。本文件只收录**有证据**的观测。

---

## 2. 关键事实速览（已核实，供快速上下文）

| 事实 | 内容 | 证据位置 |
|---|---|---|
| 内核身份 | 语雀商业内核 `@alipay/lakex-doc`，打包为自包含 ESM；无类型、无反编译加密 | `vendor/lakex-doc-react/src/components/lakex/lakex.d.ts`（自白） |
| bundle 位置 | `vendor/lakex-doc-react/src/components/lakex/lakex.js`（内核 ESM 转换产物，未压缩）+ 同目录 `doc.umd.js`（原始 UMD） | vendor 目录 |
| 版本线索 | 内核 **v1.99.0**（`lakex.js` 头部自证；与 `@lakex-react/core@0.2.1` 内核指纹一致）；特性标注 1.6.0+/1.7.0+/1.34.0+；katex 0.16.8；lake-codemirror 7.1.3；antd 4.24.13（css 版权 Alipay） | `lakex.js` 头部、dist types.d.ts |
| 外部运行时 | 引擎按需注入 gw.alipayobjects.com 的 katex/mhchem + CodeMirror；**应用已本地镜像并用 cdnRedirect 重写** | lakeRuntime.ts L12-34/582-591；electron/cdnRedirect.ts |
| 序列化方言 | setDocument/getDocument MIME：text/lake（=落盘格式，`<card … value="data:JSON">` + `data-lake-id`/`ne-*` 类）、text/html、text/plain、text/markdown、json | 真实 .lake 样本；lakeRuntime.ts L36-39 |
| DOM 协议 | `ne-*` 类族（滚动容器 .ne-editor-wrap/.ne-viewer、卡片 .ne-card、.ne-toc-*、.ne-codeblock 等）；应用 src 已有 119 个不同 ne-* token | 应用 src + styles.css |
| 血统关系 | lakex 与开源 lakelib（lake-main，MIT 0.4.6）同 Lake 血统但不同代；**序列化已分叉**（lakex `<card>` vs lakelib `<lake-box>`），不可直接互换 | 评估文档 §2.3/§5 |
| 主题 | 注入 `.lakex-default-theme`（亮）/ `lakex-dark-theme-dark`（暗）变量 | HANDOFF §4 渲染/CSS 坑 |

---

## 3. 与既有文档/红线的关系

- **AGENTS.md §3 #8/#17 + HANDOFF §3（Lake 内核策略）**：A 用开源 lakejs(lakelib) 源码当"机制字典"（它只是参照系，不是本运行内核）；B 版本锚点 + 最小 hack，不整体 fork。本文件是"我们自己运行的内核(lakex)的知识库"，与机制字典互补。
- **定位方法论**：先复现拿数据 → 反编译确认机制 → 再改；新观测回填本文件时按此流程。
- **docs/TROUBLESHOOTING.md**：踩坑案例；本文件记录的是"机制/契约"层，坑是表现层，互不替代。
- **红线提醒**：本文件及其契约**只新增应用侧声明**，不改 vendor、不 patch 内核本体（除既有最小 hack 模式外）、不复制大段 bundle 源码进仓库。

---

## 4. 契约文件设计（lakex-contract.d.ts，待落地）

### 4.1 形态与放置
- 落地：新增 `src/features/editor/lakex-contract.d.ts`（纯声明，无实现）；引用处把 `(editor as any)` / `editor ?? {} as unknown as …` 换成契约类型。
- 已存在的基础：`lakeRuntime.ts` L36-70 的 `LakeEditorInstance`/`LakeKernelBridge` 就是雏形，契约文件是把它**展开成完整版**并收敛所有调用点。
- 约定：接口名以 `Lakex*` 为前缀，避免与 lakeRuntime 现有类型撞名；每个声明下方用注释标"证据来源"（反编译位置/实测记录）。

### 4.2 内容清单（把下列每项从注释/反编译落成类型）

1. **实例 API**：setDocument/getDocument(type 枚举)/on/off/destroy/requestCardHydration/内部挂载点 `__disposeExtras`/`__disposeBookmarkDegrade`。
2. **工厂与配置**：`Doc.createOpenEditor(container, options)` / `createOpenViewer(...)`；`DefaultEditorConfig` 深合并语义；
   应用覆写过的 key（每 key 给类型）：disabledPlugins、bookmark.fetchDetailHandler、input、defaultFontsize、toc.enable、codeblock.codemirrorURL、
   math.KaTexURL、image/file/video/audio 的 createUploadPromise、slash.cardSelect、customCard.cards、virtualRendering、scrollNode、cardLazyInit。
3. **命令签名表（renderer.execCommand）**：把 editorCommands.ts 注册表 + 各处调用落成联合签名；
   bold/italic/underline/code/quote/unorderedList/orderedList/taskList/hr/undo/redo/style(p|h1..h6)/
   focus/table{rows,columns}/insertFiles(files,{category,from})/insertCard(codeblock)/headingUnfold(id)/scrollByNodeId(id)/cardToLink(id,src,title)。
4. **no-op 黑名单（已知命令名无效，勿用）**：insertUnorderedList/formatBlock/heading/setHeading/insertBulletList/strike/strikethrough/justify*/clearFormat/fontsize 等（editorCommands.ts 注释 + 单测固化）。
5. **事件与负载**：editor.on contentchange / monitorLog；renderer.on tileRenderCompleted / generalRenderCompleted；
   editing.on beforeExecCommand（{commandName,args}，可改 args 重定向）；kernel.onPluginEvent tocChange + emitPluginEvent(tocChange) 回放；
   kernel.getDocExtraContent().toc（扁平 {id,text,level,depth,type}）。
   **编辑 TOC 侧栏**：对 `tocChange` 的订阅是 1s 节流（bundle `cI()(fn, 1e3)`）；侧栏实例在 toc 插件
   `afterInit` 创建，可从 `editor._plugins[*]._tocSidebar` 取到，`update(toc)` 可绕过节流（详见 §5.1）。
6. **卡数据私有形状（反编译所得，最强耦合区）**：`ne-card[data-card-name]` 的 DOM；
   card._neRef._virtualNode._instance.cardData / _cardData 的 getSrc/getDetail/getCardValue（bookmark）；getAudioInfo/setAudioInfo/onTranscodeSuccess（audio）；
   _virtualNode.$appear()/isAppear（手动水合）；_$cardUI.uiViewProxy.rerender；React fiber `__reactFiber$` cardData（附件点击）。
7. **DOM/CSS 协议常量**：滚动容器 .ne-editor-wrap/.ne-viewer；挂载类 .lake-editor-mount.ne-doc-major-editor；
   卡内类 .ne-card-*、.ne-table-wrap/.ne-table-hole/.ne-alert-hole/.ne-container-hole；.ne-toc-*；代码块坏块判定 .ne-codeblock；主题类 .lakex-default-theme/.lakex-dark-theme-dark。
8. **上传回调形状**：image/file/video/audio 的 createUploadPromise 返回 {url, audioId?, filesize?, …}（适配 lakex handleUploadSuccess 读 video_id/audioId 的约束）。

> 落地时每加一类先跑门禁：tsc 0 error；并保证调用点从 any 收紧后行为不变（纯类型改动，不改逻辑）。

---

## 5. 调试速查表（初稿，按证据填充）

> 用法：lakex 抛错或行为异常时，先按**报错/现象**查本表；命中 → 看"已知坑与对策"与"应用锚点"；未命中 → 按 §6 流程新增一行。

| 现象 / 报错里的定位串 | 所属模块 | 已知坑与对策 | 应用锚点 |
|---|---|---|---|
| 断言串含 framework/kernel/src/model/selection/position.ts | 选区模型 | to-dom-range 断言：未连接节点会抛；编辑大文档/跨节点操作易触发 | EditorTab.tsx L622-624 注释 |
| 断言串含 kernel/src/data-source-manager.ts | 数据源管理 | 卡/数据源注册类缺失时 getCardClass 返回 null 直接崩 | lakeRuntime.ts bookmark hack（L567-578） |
| 命令点了没反应（no-op） | 命令表 | 命令名写错/焦点丢失：见 §4.4 no-op 黑名单；先 queryCommandEnabled 再 exec | editorCommands.ts、移动 dock EditorDock.tsx |
| bookmark 卡粘贴后是死卡 | bookmark 插件 | 需给 fetchDetailHandler 注册卡类；无 detail 时 cardToLink 降级为链接 | lakeRuntime.ts L454-538、bookmark 降级 |
| 卡片不水合、停空壳 | 可见性观察器 | hole 上 $appear 不传播到卡 UI；调 card._neRef._virtualNode.$appear() | lakeRuntime.ts ensureCardsInViewHydrated L822-835 |
| 新插入代码块不渲染/找不到 .cm-editor | codeblock | CodeMirror 脚本未就绪（window.CodeMirror 缺失）；检查本地镜像注入与 loaded/error 协议 | lakeRuntime.ts L582-586、预注入 L21-34 |
| math 卡无公式渲染 | math | window.katex 未就绪；需先注入本地 katex+mhchem（async=false 保序） | lakeRuntime.ts L12-34、L587-591 |
| mindmap viewer 报 reading theme of undefined | mindmap 卡 | viewer 不注入 editor prop；注册边界补最小 editor.theme 兼容层 | lakeRuntime.ts prepareCustomCards L135-156 |
| 附件/媒体点击无反应 | file/audio/video 卡 | 卡数据在 React fiber cardData；.ne-card-file DOM 变化会破坏挂接 | attachmentPreviewController.ts L70-177 |
| 虚拟渲染下滚动/TOC 错位 | viewport 虚拟渲染 | 原生 TOC watcher 在虚拟渲染失效；用 kernel toc 数据 + 自研 DOM 定位/高亮 | lakeRuntime.ts L1142-1262、useOutline.ts |
| 打开文档原生大纲为空 / 迟 ~3s 才出现 | 编辑器 TOC 侧栏 | 侧栏以空 toc 创建；插件对 `tocChange` 是 1s 节流，内核在侧栏挂载前先 emit 消耗 leading；对策：等 `.ne-toc-view` 挂载后直接 `_tocSidebar.update(toc)` 绕过节流，回退 emit。详见 §5.1 | lakeRuntime.ts `refreshTocSidebar` / `findNativeTocSidebar`、EditorTab.tsx |
| 保存的文档里图片丢失/不完整 | 虚拟渲染 + 保存 | setDocument 后未等渲染完成就 getDocument 会丢内容；大文档注意 tile 完成事件 | lakeRuntime.ts 注释 L271-367/736 |
| 点击表情/公式框后编辑器失焦折叠 | unicode-emoji / math 卡 | mousedown 默认行为抢焦点；捕获阶段 preventDefault | LakeEditor.tsx preventCardBlur L63-70 |
| 编辑器整体变空/GPU 崩疑似 | React hooks | hooks 放早退 return 之后会卸载整树；检查 if(!open) return null 后是否还有 hooks | HANDOFF §4 渲染坑、SettingsPanel |

### 5.1 原生编辑 TOC 侧栏：填充时序与正确接法（2026-09-11 实测）

- **组件与实例**：编辑器 toc 插件（PluginOption `toc`）在 `afterInit` 创建侧栏实例
  `this._tocSidebar = ao(qY, [editorWrapNode.parentNode, editor, renderer, option])`，监听 `document.create` 后 `open()`。
  DOM：`.ne-toc-sidebar > .ne-toc-view`，条目 `.ne-toc-item`（内含 `<a href="#节点id">`）。
- **坑 1（打开为空）**：侧栏初始以空 toc 渲染（`jI.render(GY, {toc: []})`）。内核 TOC 管理器在文档解析后 emit
  `tocChange`；若侧栏挂载晚于该 emit，侧栏**永远为空**（"关闭软件再进来大纲不渲染"）。必须在 `setDocument` 后主动补数据。
- **坑 2（迟 ~1s）**：插件用 `kernel.onPluginEvent("tocChange", cI()(fn, 1e3))` 订阅（≈1s 节流/去抖）。内核会在侧栏组件
  挂载**之前**先 emit 一次 `tocChange`，白白消耗 leading 边沿 → 仅靠事件重放要再等一个 1s 窗口，实测大纲晚 ~1.3s
  （~3.0–3.3s 才出现）。
- **正确接法（应用层最小 hack）**：等 `.ne-toc-sidebar .ne-toc-view` 挂载后，从 `editor._plugins`（数组/Map/对象）
  找到带 `_tocSidebar.update` 的插件，直接 `_tocSidebar.update(kernel.getDocExtraContent().toc)`。绕过节流，
  实测条目 ~90ms 出现（整体 ~1.9–2.0s，剩余为编辑器创建耗时）；找不到实例时回退 `kernel.emitPluginEvent("tocChange", toc)`。
  收敛轮询固定 120ms × ≤40 次；销毁时清定时器。
- **反例**：`sidebarVisibleChange(false) → _tocSidebar.refresh()` **不能填空白侧栏**（实测触发后仍等 ~1.3s 才出现），别用它救场。
- **`scrollNode` 必须下发（与虚拟渲染解耦）**：`body overflow:hidden` 时 Lake 默认回退 `document.scrollingElement||document.body`
  会拿错，原生 TOC 定位/测量错乱（TROUBLESHOOTING #26）。移动端 `disableVirtualRendering=true`（无内部滚动容器）不传。
- **与虚拟渲染的关系**：原生 TOC 的**列表**来自内核 toc 数据（与 DOM 无关）；但**高亮/跟随** watcher 用二分
  `querySelector('[id=…]')` 探测标题（bundle `TWe._checkIndex`），虚拟渲染下视口外标题无 DOM → 永不选中，故开启虚拟渲染时
  仍需应用侧 `setupTocScrollFollow`。关闭虚拟渲染则原生 watcher 可用。
- **点击定位与 `allowModifyHash`（260916 修订，覆盖旧观测）**：内核 TOC 点击链路 =
  `.ne-toc-item-text` 的 onClick（**绑在 text div，不在外层 `.ne-toc-item`**——合成 click 点外层 div 冒泡路径不经过
  text，无效果）→ `preventDefault` + `renderer.scrollByNodeId(id)`（滚 `scrollNode`，正常跳转）
  **+ `location.hash = id`（`toc.allowModifyHash` 默认 true）**。hash 赋值触发浏览器锚点导航，会滚锚点的**整条祖先滚动链**——
  除 `.ne-editor-wrap` 外还把 `html` 滚满其可滚空间（我们壳里 42px = topbar 高）→ 整壳上移、topbar 滚出视野、
  tab 栏顶到第一行（260916 用户报「点大纲布局全乱」的根因；旧观测「hash 导航能正确滚动内层」只对了半截）。
  修复：`toc: { allowModifyHash: false }` + `html,body{overflow:hidden}` 兜底（base.css）。关闭后条目内 `<a>` 也不再渲染
  （`allowShowHash` 与 `isAllowModifyHash()` 同源）。
- **`toc` option 是扁平 schema（260916 实测）**：内核编辑态（`ekg`）/ 阅读态（`ezx`）两套 TOC 插件 `OptionName` 均为
  `'toc'`，读 `option.toc.allowModifyHash/enable/normalView/...` **扁平键**；`types.ts` 的 `toc.editing/reading` 嵌套是
  LakexEditor React 组件层的转换，**直接 `Doc.createOpenEditor` 不适用**（嵌套传法被内核忽略，实测 hash 仍被改）。
- **应用现状**：桌面**始终创建**原生侧栏（`EditorTab` 不再传 `disableNativeToc`），`refreshTocSidebar` 照常填充；
  `outlineEnhance=false`（默认）→ 显示原生侧栏；`true` → `EditorTab` 给 host 加 `native-toc-hidden` 类，
  CSS `.lake-editor-tab.native-toc-hidden .ne-toc-sidebar{display:none}` 隐藏原生 + 显示应用自建大纲。
  运行中切换开关只切 class、不重建编辑器（大文档重建会重渲染 + 丢滚动），且原生侧栏一直保持填充，
  切回原生即时可见。移动端恒用应用大纲面板。

### 5.2 卡片值/名称的原地更新：`cardData.setName` + `sync(true)`（2026-09-12 实测）

- **需求**：给文件卡「重命名展示名」时**不要** `editor.setDocument(...)`——它会清空整篇并异步重渲染（tile 分批），
  用户会看到**白屏闪烁**（即使配滚动恢复也盖不住；旧 DOM 克隆遮罩只是兜底）。
- **正确接法（内核自带，无需 hack）**：拿到卡片的 `cardData`（React fiber `memoizedProps.cardData`；fiber 挂在
  `.ne-card-file` 等**内部元素**上，**不在 `ne-card` 根**）后：
  ```js
  cardData.setName(name);   // 只改内存卡片值，getDocument 还看不到
  cardData.sync(true);      // 关键：写回文档模型（getDocument 可见）+ 触发更新（随后可落盘）
  ```
  上传流程本身同款：bundle 里 `cardData.setName(e.filename), cardData.setExt(...), cardData.sync(!0)`。
- **实测（2026-09-12）**：重命名期间给 `editor.setDocument` 装计数器 → **调用数 0**；卡片文字原地更新；
  `editor.getDocument("text/lake")` 能读到新名；`readNote` 确认已落盘。
- **`cardData` 可用 API（部分）**：`getName/setName`、`getSrc/setSrc`、`getExt/setExt`、`getSize/setSize`、
  `getStatus/setStatus`、`getMode/setMode`、`getCardValue/formatCardValue`、`sync(force)`、`afterChange()`、
  `_updateCardValue(value)`（实现 = `_resetCardValue(value)` + `afterChange()`）、`emit/on`（EventEmitter）、`destroy()`。
- **坑 / 反例**：
  - `setName` 单独调用**不会写进 `getDocument`**（只改内存 + 可 `emit("change")` 让 DOM 文字更新，但**落不了盘**）。
  - `_updateCardValue(value)` 必须传**当前正确的 value**（bundle 内是 `_updateCardValue(this.modelNode.attrs.value)`）；
    传旧值/构造值会把卡片值**清空**（实测变成 `{name:"",src:""}`）——别用它做重命名。
- **应用实现**：`features/attachment/attachmentPreviewController.ts#findCardData(el)` 从元素找 `cardData`；
  `EditorTab` 重命名走 `setName(基名 + 原扩展名) + sync(true)`（扩展名锁定——附件类型按扩展名判定）；
  `setDocument` + 旧内容克隆遮罩仅作拿不到 `cardData` 的兜底。

### 5.3 自定义卡片的 `.lake` 序列化：`name="customBlock"` + value 里的 `$name`（2026-09-16 实测）

- **现象**：手写 `<card type="block" name="drawing-board" value="data:...">` 会被内核当**未知卡片**，渲染成 fallback「该卡片暂时无法显示」，`ne-card` 的 `data-card-name` 退化为 `block`。
- **正确形态**（编辑态内核写出的格式）：
  ```html
  <card type="block" name="customBlock" value="data:%7B%22%24name%22%3A%22drawing-board%22%2C%22%24htmlStr%22%3A%22%22%2C...%7D"></card>
  ```
  即 `value` = `data:` + `encodeURIComponent(JSON.stringify({ $name: '<卡片名>', $htmlStr: '', ...initValue }))`；tag 的 `name` 固定 **`customBlock`**（行内卡为 `customInline`），**不是**卡片自己的名字（如 `drawing-board`/`mindmap-card`）。
- **机制**（bundle `src/components/lakex/lakex.js`）：`registerCard(e){ this.cards[e.name] = e }`（`e` 来自 `option.cards` = `customCard.cards` 解包后的 config）；读卡时按 `this.cards[attrs.value.$name]` 查表，查不到即 fallback。
- **应用侧对应**：`src/features/editor/lakeRuntime.ts` 的 `prepareCustomCards` 把 `{config}` 解包为 config 并注册；**config.name 必须与 value 的 $name 一致**。
- 证据：2026-09-16 lakex v1.99.0 dev 冒烟（画板 / 思维导图 / 文本绘图 3 卡，0 fallback、0 JS 异常、0 失败请求）。
- **内置画板卡的 `$name`**（vendor `src/configs/customCard.ts` → `src/cards/DrawingBoard/index.ts`）：`drawing-board`（画板）、`flowchart-board`（流程图）、`uml-board`（UML）、`drawing-mindmap-board`（思维导图板）。画板内核（`lakex-drawnix` + `@plait/*`）由 `DrawingBoardEditor/Viewer` **懒加载**（vendor 分包出 `DrawnixBoardCore-*.js`），不随首屏加载。

### 5.4 阅读态（锁定 Viewer）大纲：另一套类名/挂载时机 + 官方配置项（2026-09-16 实测）

- **编辑态与阅读态是两套实现，别混用结论**：编辑态侧栏 `.ne-toc-sidebar`（absolute 钉在 `.ne-editor-body`，见 §5.1）；
  阅读态侧栏 `.ne-viewer-toc-sidebar`，默认由阅读态 toc 插件创建并挂在 **`viewer.domRootNode`（= `.ne-viewer`，滚动容器内）**，
  内核 CSS 为 `position:fixed; top:60px; right:0; z-index:412`（语雀"无外壳阅读页"口径）。
- **阅读态侧栏只在"toc 非空"时才创建**（bundle 236948–236965）：插件在 `kernel.onPluginEvent('tocChange')` 里判断
  `toc.length > 0` 才 `new ezD(...)`（侧栏实例）→ 内核首批 `tocChange` 常先于插件监听发出 ⇒ **侧栏永不创建、大纲零条目**
  （「锁定文档大纲不渲染」的根因）。修法与编辑态同源：`kernel.emitPluginEvent("tocChange", toc)` 重放即可触发挂载 + 填充
  （`refreshTocSidebar` 现在锁定态也调用，且不再前置检查侧栏 DOM）。
- **官方挂载点配置**（语雀文档 65）：扁平 option `toc.getContainer = () => HTMLElement | null`（阅读模式项）；
  内核取值处 `l = option.getContainer(); l || (l = viewer.domRootNode)`。挂到自建宿主后，`open/close/pin` 操作的
  `_mountNode.parentNode` 变成该宿主 ⇒ **`ne-viewer-toc-visible` / `ne-viewer-toc-pin` 属性落在宿主上**（不再是 `.ne-viewer`），
  应用侧让位/显隐 CSS 必须按宿主状态写（本项目用 `:has(.lake-toc-host.ne-viewer-toc-visible)`）。
  注：`setOutsideStatus`（`ne-viewer-toc-outside`）bundle 里**只有定义无调用**，不会隐藏侧栏。
- **官方阅读器配置 `boundaryTopOffset`**（语雀文档 47，顶层 option，非 toc 下）：传给 TOC 组件作 `offsetTop`
  （bundle 236738）→ 决定 watcher 判定「当前标题」时**忽略顶部多少像素**。编辑态内核写死 **40**（bundle 179499），
  阅读态默认 **0** ⇒ 两态高亮口径不一致；本项目阅读态显式传 40 对齐。仅当 `scrollNode === document.scrollingElement`
  时它还参与 `_scrollTo` 的距离计算（我们下发真实滚动容器，不走该分支）。
- **阅读态大纲点击跳转链路**：`_tocSidebar._scrollTo(id)` → `viewer.domRootNode.querySelector('[id="id"]')` +
  `viewer.scrollNode.scrollTop = ...`（bundle 236848–236876）；**因此 `scrollNode` 必须下发到阅读态**，否则内核回退
  `document.scrollingElement`（html，被 `overflow:hidden` 锁死）⇒ 点击只切高亮、正文不滚（260916 用户报的"点了不跳"）。
- **阅读态实例的 `renderer` 有渲染控制器、但**没有定位 API**（261111 实测修正）：`editor.renderer.scrollByNodeId` 只存在于
  引擎渲染器链路；阅读态 `ed.renderer` 是 `ViewerRenderer`，只暴露 `_renderController`（tile/direct，见 §5.50），
  `typeof ed.renderer.scrollByNodeId === 'undefined'`。其定位能力只在 toc 插件内部（`_scrollTo`）⇒ 拿不到 `renderer`
  定位时按 DOM 几何计算滚动更可靠。

### 5.5 编辑态 ↔ 阅读态：渲染模型差异（跨态恢复位置的唯一可靠依据）（2026-09-16 实测）

- **两态内容总高不可比**：编辑态默认开虚拟渲染（`virtualRendering`），未渲染内容以占位符撑高，其
  `scrollHeight` 与阅读态完整渲染差异巨大 —— 实测同一标题「05--MACD」：编辑态 `scrollTop=3016` / 阅读态 `=9209`
  （**内核自己的 TOC 定位在阅读态给出 9209**，即 3 倍差异是真实的，不是测量误差）。因此**任何"按 scrollHeight 比例换算"
  恢复滚动位置都必然偏**（长文档偏差数百~数千 px）。
- **可靠做法 = 节点锚点**：内核给块挂稳定 id（`ne-p/ne-text/ne-h*/...`，形如 `ueb955b32`）。
  取锚点用 `document.elementFromPoint(容器中心)` → 向上找 `tagName` 匹配 `/^NE-/i` 且有 id 的元素（**不能用 TOC 高亮
  `ne-toc-selected`**：虚拟渲染下 watcher 二分探测失效，恒选中第 0 节）；恢复时编辑态用 `renderer.scrollByNodeId(id)`
  （+ 元素对齐视口中心微调），阅读态用 DOM 直接算 offset。
- **坑：窗口在后台时编辑态不渲染视口内容**。此时 `elementFromPoint(视口中心)` 命中的是
  `.ne-virtual-render-placeholder` 占位符（DOM 里只有缓存区的那几十个块，`top` 全为负），锚点会取错或取空。
  **CDP 实测必须先 `Page.bringToFront` + `Emulation.setFocusEmulationEnabled{enabled:true}`**（必要时再
  `Page.setWebLifecycleState{active}`）解除节流，否则结论全错（本轮曾因此误判方案失效）。

### 5.6 锁/解锁切态的「文字不动」口径：两态滚动盒不同盒 + 内核关了 scroll anchoring（2026-09-16 实测）

- **两态滚动盒几何不同**（同一外壳 744px 高时实测）：编辑态正文滚动盒是 `.ne-editor-wrap`，**顶边在外壳 +38px**
  （顶上 38px 是内核工具栏 `.ne-ui-toolbar`）、高 **694px**（内核 `.ne-editor-body{height:calc(100% - 50px)}`）；
  阅读态滚动盒是 `.ne-viewer`，**从外壳顶开始**、高 **744px**（我们的 CSS 给 `height:100%`）。
  ⇒ 「在新滚动盒里把锚点居中」在切态时会平白挪 **~46px**（实测锚点窗口坐标 453 → 407）。
  正确口径 = **按锚点在外壳里的屏幕偏移恢复**（切前 453 → 切后 453），不是按新盒居中。
- **内核关闭了浏览器的滚动锚定**：`lakex-doc.css` 在 `.ne-editor-wrap` 与 `.ne-engine-box` 上写 `overflow-anchor:none`，
  所以虚拟渲染/图片水合改版式时，浏览器**不会**做「内容变了但视口不动」的补偿 —— 内容整体位移、滚动值不变。
  实测解锁方向：旧层撤掉后 ~440ms 处正文整体上移 ~800px（`contentY` 13279→12482），锚点被推出视口。
  切态后短窗口内需要「盯住锚点屏幕偏移、一偏就纠回」（本项目 `EditorTab` 的 `pinAnchor`，窗口 1200ms、
  用户输入或位移 >40px 即停手），否则要等下一条固定时刻的恢复（~1.35s）才纠回，用户看到一次跳动。
- **阅读态在切换后仍会继续改版式**：实测阅读态首帧渲染出正文后 ~90ms 处 `contentY` 还会跳变一次
  （11883→9989）。因此「旧层撤掉的时机」必须由「位置门」（锚点已进视口）决定，且撤掉后仍需上述钉住机制。
- **样式/内容 id 跨态同源**：同一文档两态的内核块 id 相同（实测阅读态 1125 个带 id 块与编辑态渲染出的块 id 集合
  完全重合），可放心用 id 做跨态锚点；但**同一 id 会同时存在于过渡期的旧实例层里**，查询锚点必须限定在
  当前实例挂载点（`.lake-editor-mount:not(.is-outgoing)`），否则取到旧层那份过期几何。

### 5.7 用 CSS 隐藏原生编辑大纲 ≠ 退出其布局态：正文会留 280px 占位（2026-09-16 实测）

- **现象**：「大纲增强」开启时给 host 加 `.native-toc-hidden` 把原生 `.ne-toc-sidebar` 设 `display:none`，
  但编辑根 `.ne-editor` 上仍有 `.ne-normal-toc` ⇒ 内核按「大纲展开」给正文块设
  `max-width:750px; margin-right:280px`（编辑态；`ne-layout-mode-adapt` 下实测正文块 662~700px，
  去掉该类后回到 942px 全宽）⇒ **增强大纲编辑态右侧一大段空白**（260916 用户报）。
- **判定**：`document.querySelector('.ne-normal-toc')` 存在，且正文块 computed `margin-right === '280px'` 即命中。
- **正确修法（官方途径，语雀文档 65）**：创建编辑器时显式传扁平 `toc: { normalView: false,
  allowAutoPin: false, rememberLastPin: false }`。三键缺一不可：
  ① `normalView:false` 决定初始收纳态，且**显式传值时内核不读** localStorage 里的用户上次偏好（bundle 177935）；
  ②/③ 内核在 `viewSizeChange` 时会 `isAllowAutoPin()` 自动把大纲重新展开（bundle 179780）→ 只传 normalView 会被改回展开。
  这样 `.ne-normal-toc` 不再出现，正文恢复全宽；原生大纲仍照常创建/填充，随时可切回。
- **联动坑**：`outlineEnhance` 必须进 `EditorTab` 重建依赖（本项目已加），否则运行中切换该设置不会重新应用配置。
- **注意**：`.ne-normal-toc` 是**编辑根**的类（侧栏是 `.ne-normal-toc-sidebar`）；`ne-normal-toc-sidebar` 宽度读数是
  迷你条 40px，与「内容是否留位」无关，别用它判断。

---

### 5.8 块级编辑（悬浮手柄 + 块操作菜单）：能力在 wrapper 层，动作必须走原生命令（2026-09-17 实测）

**定位（结论）**：云端语雀的「块锚点 + 块操作菜单」**不在内核**，实现在 vendor 包装层
`src/components/BlockHoverHandle/`（悬浮手柄，含拖拽）+ `src/components/BlockContextMenu/`（菜单）；
唯一挂载点是 vendor 的 `LakexEditor.tsx`。本应用是直接 `Doc.createOpenEditor`，从未经过那层 ⇒
手柄一直不存在（**不是开关、不是内核版本问题**；`disabledPlugins` 与内核 config 里都无相关开关）。
内核侧 grep `moveBlock|convertBlock|insertBlock|blockHandle` **0 命中**，可证明非内核能力。

**261029 更新（口径收窄）**：该手柄已由我们**单独挂载 vendor 组件**（`src/features/editor/blockHandleMount.ts`，桌面 `prefs.blockHandle`）；vendor 的「拖拽移动块」被禁用（`blockDoc` 整篇 JSON 读改写会毁自定义卡）。同批复核：`LakexEditor.tsx` 其余 JSX 子组件（`SvgIcon` / `ImageToolbar` / `BookmarkToolbar`）仍从不运行，`drawingBoardAI` 适配从未注入。

**动作 → 实现路径（原始实现，务必区分）**：

| 动作 | 原实现 | 是否安全 |
|---|---|---|
| 删除 | `kernel.execCommand("deleteByRange", modelRange)`（range 由 `engine.transformDOMRange` + `renderer.kernel.createModelRange` 构造） | ✅ 原生 |
| 复制 / 剪切 | `renderer.execCommand('copy', range)`；剪切 = 复制 + 上面那条删除 | ✅ 原生 |
| 缩进 / 取消缩进 | `selectBlockInEditor` → `editor.execCommand('indent'\|'outdent')` | ✅ 原生 |
| 转化 | `blockDoc.convertBlock`（JSON 优先）→ 回退 `runNativeConvert` | ⚠️ 见下 |
| 在下方/上方添加 | `blockDoc.insertBlock` | ⚠️ 见下 |
| 复制块(duplicate) | `blockDoc.duplicateBlock` | ⚠️ 见下 |
| 拖拽移动块 | `blockDoc.moveBlock` | ⚠️ 见下 |

**为什么 JSON 路径被全面弃用（实测证据）**：`utils/blockDoc.ts` 的五个函数都是「整篇 JSON 读改写」
（`getDocument('json')` → 改树 → `setDocument('json')`）。副本实测一次「剪切」：
正文 6032B → **12288B**；`customBlock customName="mindmap-card"` 载荷 634B → **8859B**
（`$htmlStr` 被重写成 base64 内联 SVG 的「水合形态」）；内核未注册的 `customBlock customName="board-card"`
**整张消失**并残留内部段落（`<p id="…">画板</p>`）。
**对照实验**：纯原生 `editor.execCommand('indent')` 只 +26B（缩进属性），上述所有卡片片段 hash 一字不变
⇒ 破坏确由 JSON 路径引入，与「保存管线」无关（native 卡 codeblock/hr 在 JSON 路径下也逐字节保真，
被改写/丢失的只有 `customBlock` 自定义卡与未注册卡）。

**「转化为」各目标的内核原生命令（副本实测，`selectBlockInEditor` 后执行）**：

| 目标 | 命令 | 实测 |
|---|---|---|
| 正文 / H1–H6 | `editor.execCommand('style', 'p'\|'h1'…'h6')` | ✅ 成功 |
| 无序 / 有序 / 任务 | `unorderedList` / `orderedList` / `taskList` | ✅ 成功（任务会新增 `checkbox` 卡） |
| 引用 | `quote` | ✅ 成功 |
| 高亮块 | `alert` | ✅ 成功（`ne-alert-hole`） |
| 分栏 | `columns`（第二参 2） | ✅ 成功（`ne-container-hole`） |
| 折叠块 | `collapse` | ✅ 成功（`ne-container-hole`） |
| **代码块** | 内核**没有**「转代码块」命令；只能按插卡落卡：`editor.execCommand('insertCard', 'codeblock')` | ⚠️ 已按用户 260917 指示**加回菜单**：`codeblock` 命令返回 false、`style 'codeblock'` 抛 `invalid node insert: #root can't contain codeblock`，故走 `insertCard`。现状＝「在原段落旁插入**空**代码块卡，原文留在原段落」（不丢数据、但不是真转换，同下面容器类的残留问题） |

**其它实测**：
- **「转化为卡片/容器类」为什么会吃掉/搬不动文本（260917 定位，含修法与残留问题）**：
  - 内核这些命令是**替换/插入**语义，不是"原地换类型"：`alert`/`columns`/`collapse` 在**整块选中**时＝用空容器**替换选区**（实测：高亮块/分栏转换后原文在 DOM、模型 JSON、落盘正文三处全无 ⇒ 用户报的"内容消失"）；而 `quote` 是**包住**原内容（落盘可见 `blockquote > p > span`，文本保留）——所以「通病」里引用是例外。
  - **修法（已落地）**：非 `style` 目标改用**折叠光标**（`collapseCaretAtBlockEnd`）再执行命令 ⇒ 不再丢文本。
  - **残留问题（未解决）**：折叠光标下 `alert`/`columns`/`collapse`/`insertCard('codeblock')` 变成「**在原文旁插入一个空容器/空卡**」，原文段落保持原样（落盘实测：`<p id="ucfd561e7">…自动保存验证ZZZ…</p><blockquote class="lake-alert …">`）⇒ **不丢数据，但转换语义没达成**（云端的"转化为高亮块"是把段落搬进容器）。
    **✅ 260917 已解决**：改走 §5.8.1 的通用插入通道（`getNodeContent` + 一次 `insertAtSelection`），把原块替换成「含原文的容器/卡片」，不再插空容器。
  - **建议修法（⚠️ 已被 §5.8.1 取代，不需要）**：命令后把内容"搬家"——① 记录原段落文本 → ② 折光标执行命令（容器/卡片就位、光标在其内部，待验证）→ ③ `insertText` 写入原文 → ④ `deleteBlockByRange` 删除原段落；全程原生命令，仍不碰整篇 JSON。代价：行内标记（加粗/链接等）会退化为纯文本，需按需处理。
  - **✅ 已解除暂停（260917）**：外部复核结论见 **`docs/LAKEX-CONTRACT.md`** —— 内核确有正规通道（官方 `insertAtSelection` 会自动补 hole 并包裹内容），**已按此实现**（vendor `convertBlockPreservingContent`，见 §5.8.1）；**没有**采用上面那条"搬家"编排。
- 「在下方添加」的原生实现 = 把光标收到块首/尾 → `editor.execCommand('breakLine')`（紧邻生成新 `ne-p`）→
  需要类型时再对新块执行 `style`/`quote`/`hr`。官方 `insertAtSelection(format, data)` 实测**可用**（**更正**：早前「返回节点但文档无变化」是误判 —— 传的是空 `<p><br></p>`、且只比对文本；见 §5.8.1），已用它做容器/卡片转换。
- **`editor.execCommand` ≠ `renderer.execCommand`**：`indent/outdent` 在 `editor.execCommand` 上有效（本批实测 +26B），
  而 `src/features/editor/editorCommands.ts` 历史结论记的「indent/outdent 是 no-op」针对 **`renderer.execCommand`**（移动端 dock 走的路径）。
  新增块级命令时先确认走哪条路径。
- 官方命令列表（`yuque-developer-docs/docs/08 - 命令列表`，29 条）**无**代码块转化命令，也无 `insertCard`（后者是 wrapper 内部用法）。

**本仓库的落地与护栏（260917）**：
- 挂载：`src/features/editor/blockHandleMount.ts`（`prefs.blockHandle`，仅桌面编辑态），宿主 `div.lake-block-handle-host` 挂在编辑器挂载容器，清理链进 `editor.__disposeExtras`。
- **块拖拽生命周期（261215）**：按下时登记本次拖拽的清理动作。窗口失焦、系统手势取消、编辑器卸载、页面隐藏或桌面标签失去活动状态时，撤销本轮监听和滚动帧，移除插入线与副本，恢复源块与光标样式。隔离 Electron 验证按住拖拽切标签后松开不会移动块或打开菜单。
- vendor 改动：`BlockHoverHandle` 的动作改原生 + **拖拽移动停用**；`BlockContextMenu` 加 `SAFE_BLOCK_ACTIONS` 白名单（`convert/delete/copy/cut/indent/outdent/addAfter`）、去掉「复制链接 / 插卡」入口；「转化为」按云端保留 15 项（**代码块已在，走 `insertCard`**）——排版天然是 6 紧凑 + 5 紧凑 + 4 功能卡片两两一行，**无需改 CSS**。登记见 `vendor/lakex-doc-react/LOCAL-CHANGES.md` #9/#10。
- 护栏：`src/features/editor/blockMenuNative.test.ts`（源码级断言：不得再出现 blockDoc 的 JSON 函数调用、白名单收敛、代码块走 `insertCard`）；端到端 `scripts/e2e-block-menu-smoke.mjs`（副本上逐项点菜单 + 每次比对卡片片段 hash）。

**已知独立问题（与块操作无关，待单独立项）**：内核**未注册的遗留卡**（如换源前自研画板的 `board-card`）
在任何一次编辑保存后都会丢 —— 实测纯原生 `style h1` 也让文件 6032B→4166B 且 `board-card` 消失（已注册卡 hash 全不变）。
原因是保存走 `editor.getDocument('text/lake')`，序列化自内核模型，而未注册卡不在模型里（DOM 里也不渲染）。
**这条与「转化后文本可能消失」高度相关**：保存 = 按模型序列化，DOM 里出现而模型里没有的内容会在保存时蒸发
（排查方向：转换后先看 `getDocument('json')` 里新容器是否含原文本，再看保存后的 `.lake`）。

**§5.8.1 复核更正（260917，副本实测 + bundle 源码）** —— 回答 `docs/LAKEX-CONTRACT.md`（完整配方/§7 复核表见 `docs/LAKEX-CONTRACT.md`）：

1. **`insertAtSelection` 有效**（更正 §5.8 里「实测无效」的结论）：签名 `execCommand('insertAtSelection', format, data[, modelRange])`，
   实现 = `kernel.readData(format,data)` → `iD.insertINode(editing, selection, inode)` → commit；解析失败返回 `null`（不落库），成功返回解析出的 INode。
   **折叠光标 = 插入**（原块保留、作为同级兄弟）；**非折叠选区 = 替换**。支持 `text/html|text/markdown|text/plain|text/lake|text/ne-inode|Files`。
2. **它是「插入带内容容器」的正规通道**：内核在插入 alert/columns/collapse 时按 `insert-inode-by-position.ts` **自动补 `alertHole`/`containerHole` 并包裹**。
   实测：`insertAtSelection('text/lake','<blockquote class="lake-alert lake-alert-info"><p>…</p></blockquote>')` 落盘得到**含内容高亮块**；
   配合 `getNodeContent(blockId,'text/lake')` + 非折叠选中该块，可**一次性把段落替换成「含原文的容器」**（DOM / `getDocument('json')` / 落盘 `.lake` 三处均含原文；分栏/折叠同理）。
3. **命令级仍无「转换并保留内容」**：`alert`/`columns`/`collapse` 源码语义 = 删选区 + 插**空**容器（内含新建空段落），从不搬运已有节点；只有 `quote` 走 `ia.wrapRootNode` 真包裹。
   `wrapRootNode`（`framework/kernel/src/model/utils/range/wrap-root-node.ts`）是**内部工具，未暴露**成命令/服务。
4. **代码块有解**：`insertAtSelection('text/markdown', <三反引号围栏> + 代码 + <三反引号围栏>)` 一次生成**含内容**代码块卡；
   或 `insertCard('codeblock')`（返回卡 id）+ `setCardValue(false, id, { code })` ⇒ 卡值归一为 `{"search":"","code":…,"heightLimit":true,"id":…}`。
   `queryCommandValue('cardValue', id)` 实测返回 `undefined`，读值看 `getDocument('json')`/落盘。
5. **规范 lake markup（实测落盘）**：高亮块 `<blockquote class="lake-alert lake-alert-info">`（type 见 `lake-alert-<type>`，默认 `info`）；
   分栏 `<article class="lake-columns">` + 子 `<article class="lake-column-item" style="width: 50.000000%">`；
   折叠块 `<details class="lake-collapse" open="true"><summary class="lake-summary">…</summary>…</details>`；
   代码块卡 `<card type="inline" name="codeblock" value="data:{…}">`。
6. **`queryCommandEnabled(name)` 不能用来判断命令是否存在**：`insertAtSelection`/`getNodeContent`/`setCardValue`/`moveCard` 返回 `false`，但 `execCommand` 实测生效（其 `getState` 恒为 `NOT_EXECUTED`）。
7. **命令注册表**：bundle 内约 **147 个命令名**（`kO({command:{…}})` 映射 + 命令式 `registerCommand('…')`，alert 族 `alert/alertDelete/alertType/alertMove` 走后者）；
   `editor._$commands` 只有 4 个编辑器级命令，不是内核注册表。**无** `convertBlock/wrapBlock/turnInto/toggleBlock/changeBlockType/callout`。
8. **原生移动命令确实存在**（更正 §5.8「内核没有移动块原生命令」）：`moveCard/moveCollapse/moveColumns/moveColumn/moveTable/moveImage`（及 `tableRowMoveTo`/`tableColumnMoveTo`）；
   但它们是**节点类型专属**且接收**模型 Position**，**没有通用「移动任意块」命令** —— vendor 拖拽停用的结论不变（原实现走整篇 JSON 路径）。
9. 官方文档无「转化/turn into」条目；`55 - 斜杠命令` 只把 `alert/columns/collapse` 作为斜杠**插入项**。`lake-main` 无 columns/collapse/alert 插件、无「转容器」实现可借鉴。

10. **260917 二次修正（用户实测三个问题，均已修，副本 e2e 覆盖）**：
    - **代码块要按卡片 value 生成**：`editor.execCommand('insertCard', cardName, value)` 的**第二参就是卡片 value**（`insert-card-command` 源码 `iP.insertCardNode(o, selection, t, n)`）；
      用 `insertAtSelection('text/lake', <card name="codeblock" value="data:{…}">)` 亦可。payload **不带 `hideToolbar`** ⇒ 内核物化时补 `hideToolbar:false`、`mode`、`lineNumbers`、`autoWrap` 等 ⇒ **工具栏与代码名称正常展示**。
      早前走的 markdown 围栏会写 `hideToolbar:true / mode:'plain'` ⇒ 不是完整展示（**已弃用**）。
    - **卡片源转「容器/正文/标题/引用/列表」一律先抽取文本**：代码块是**块卡**（DOM 里是 engine 直接子级，不在 `ne-p` 内；lake 虽写 `type="inline"`），
      把它整张塞进 alert 会**直接丢失**（实测卡计数 1→0 且文本无）；`getNodeContent(源id,'text/plain')` 能取到代码文本 ⇒
      用 `<p><span>line1<br />line2</span></p>`（换行转 `<br />`、文本转义）作为内容。容器/正文/标题走一次 `insertAtSelection`；
      **引用/列表**（`quote`/`unorderedList`/`orderedList`/`taskList`）对卡片源本身无效（引用 no-op、列表抛 `Cannot read properties of undefined (reading 'nodeName')`）⇒ 先抽取成段落（新段落会被自动选中）再执行内核命令。
    - **图片/文件是内联卡**（在 `ne-p` 内，`getNodeContent` 的 `text/plain` 为空）⇒ 沿用原 frag 嵌进容器**不会丢**（实测卡计数不变），无需抽取。
    - 规范引号/列表 markup（实测落盘）：引用 `<blockquote><p>…</p></blockquote>`；无序 `<ul list="…"><li fid="…">…</li></ul>`；有序 `<ol list="…">…`；
      任务 `<ul class="lake-list"><li class="lake-list-node lake-list-task"><card type="inline" name="checkbox" value="data:false"></card>…`。

### 5.8.2 块菜单归属 / 按块类型配置 / 剪切（260917 三次修正）

- **归属**：带「转化为」的**块悬浮手柄 + 块操作菜单不是内核能力**，是 vendor React 层（`BlockHoverHandle`/`BlockContextMenu`，我们 `blockHandleMount.ts` 手动挂载），内核只提供被调用的**命令**。
  内核自带的是**卡片/容器工具栏**（`.ne-card-toolbar`/`.ne-ui-toolbar`；`getCardToolbarConfig`/`getContainerToolbarConfig`/`registerToolbarWidget`，各处 `toolbar`/`cardSelect` 描述符）与**斜杠菜单**（`cardSelectItems`）——不受我们的块菜单控制，只能通过 `disabledPlugins`/config 有限影响。
- **块句柄滚动定位（261214；261218 缩短纯悬停延迟）**。手柄 `.ne-block-hover-handle` 通过 portal 挂在本实例的 `.ne-editor-wrap`，用正文内容坐标绝对定位。滚动由浏览器带着已绑定的句柄走：滚动/滚轮/缩放停稳 `HOVER_SCROLL_SETTLE_MS` = 350 ms 后、纯指针悬停停稳 `HOVER_POINTER_SETTLE_MS` = 150 ms 后（原共用 350 ms）才按视口坐标重新命中当前 DOM；滚动稳定期未结束时 mousemove 也不缩短延迟。菜单仍在 `.lake-block-handle-host`，文字浮栏的点击判断要同时覆盖句柄和菜单宿主。桌面小记编辑也传 `blockHandle: true`（同款块手柄/块菜单；移动端不传）。**261221 → 261222**：`NE-TABLE-HOLE` 句柄 top 上移 16px（`TABLE_HANDLE_TOP_OFFSET`，261221 初版 24 → 261222 回调；避开首行行号加号），应用 `editor.css` 把 `.ne-block-handle-inner` `translate` 改 `-5px 0`（离正文 4→约 9px；261221 -10 → 261222 回调）。
- **按块类型配置菜单**：`MENU_CONFIGS` 的 key = 块标签；卡片（`ne-card`）额外按 `data-card-name` 细分（`getBlockMenuKey` → `ne-card:<name>`，回退 `ne-card` → `default`）。
  `default` 已收敛为**基础项（无「转化为」）**——图表类/未知块不硬转；需要「转化为」的块必须显式登记（p/h/quote/list/codeblock/容器 `ne-alert-hole`/`ne-container-hole`/`ne-hole`）。要单独配某类卡片，加 `'ne-card:<name>'` 即可。
  ⚠️ **块卡的真实类型在内部 `ne-card` 上**：代码块/分割线/思维导图/画板等**块卡**在 DOM 里都是 `ne-card[data-card-type=block]` 包在 `ne-hole` 内，`findBlockNode` 解析出的是 `ne-hole`
  ⇒ 只按外层标签取菜单会让"图表类不给转化为"失效（全部命中同一菜单）。修法：`getBlockMenuKey` 对 `ne-card`/`ne-hole` **读内部 `ne-card` 的 `data-card-name`**，
  已知可转化的（`codeblock`/`hr`）映射到既有配置，其余走 `ne-card` 基础菜单（无「转化为」）。实测：思维导图卡 `[删除,复制,剪切,在下方添加]`；代码块 `[转化为,删除,复制代码,剪切,在下方添加]`。
- **容器源不能被"再套一层"**：容器 hole 的 `selectNodeContents` 只选到容器**内部**，插入新容器就成了「分栏套高亮块」（用户实测）。修法 = 容器源选中**容器节点本身**（`selectNodeInEditor` → `range.selectNode(blockquote/article/details)`）。
- **cmd+X 剪切失效（严重，已修）**：根因在**应用层**而非内核 —— `src/features/editor/EditorTab.tsx` 的 `cutHandler` 在 capture 阶段 `stopImmediatePropagation()` 抢在内核 `cut` 事件处理（`clipboard` 插件的 `_handleCut`，内核里确实有）之前，却用 `document.execCommand("delete")` 做 **DOM 级删除** ⇒ 现象 = 选区文字消失（DOM 删了）→ 点块后被内核模型重绘回来（模型没删，`bytes` 不变），转换后的内容同样受影响。
  修法 = 删除改走内核命令（`ed.kernel.execCommand("delete")`，`execCommand`/`document.execCommand` 仅兜底）；副本实测：cut 后**内存模型 + 落盘都删掉**（4400→4381B）。护栏：`src/features/editor/editorCut.test.ts`。
- **原生移动块 / 拖拽（260917 已实现，分支 `feat/block-drag-native`）**：内核**有**移动能力 —— `moveCard(cardId, position)`（卡片，实测**逐字节保真**，含卡 id）、`moveCollapse`/`moveColumns`/`moveColumn`/`moveTable`/`moveImage`（各自类型）；**通用文字块无 move 命令**，用纯原生「读-插-删」（`getNodeContent('text/lake')` + `insertAtSelection` + `deleteByRange`）。
  落点 `position` 由「目标元素前/后的折叠 DOM range」`transformDOMRange(...).start` 得到。注意：插入的副本会复用原块 id，**必须插入前固化原块模型 range** 再 `deleteByRange`，否则按 id 反查会删到副本（表现＝没移动）。 **不要用 `insertAtSelection` 折叠光标做块移动**：它会把内容吸附进相邻块（段落融合丢换行、列表项文本追加到目标项）；改用 `insertAtPosition(position, format, data)`（走 `insertINodeByPosition` 的块级插入/补 hole）。列表项要抽**裸 `<li>`**（`getNodeContent` 返回的是整段 `<ul>` 包一个 `<li>`）且**先删源再插**（插入同列表会重建节点、源 range 失效）；其它块**先插后按插入前固化的源 range 删**（段落删除会留一个空段落）。
  实测：拖思维导图卡后仍 634B/hash 不变；拖段落成功且卡片零改动。**禁用** `blockDoc.moveBlock` 的整篇 JSON 读改写（实测自定义卡 634B→8859B、抹掉未注册卡）。完整调研见 `docs/LAKEX-CONTRACT.md`。

### 5.8.3 列表父项 = 一个整块：嵌套在 `ne-level` 上，整段用跨元素 range（Issue 3，260917 实测）

**内核列表的 DOM 形态（关键）**：所有列表项都是 `.ne-engine` 的**平级子节点**（`NE-ULI`/`NE-OLI`/`NE-TLI`），
DOM 里**没有**列表容器元素、也没有 `data-lake-indent`；嵌套层级渲染在**项自身**的 `ne-level="N"`
（一级缺省 = 0）。模型里同样是平级兄弟，缩进编码在 `attrs.level` / `parentIndex`。

**由此产生的坑**：`getNodeContent(父项id, 'text/lake')` 只返回父项那一行（`<ul><li>父项</li></ul>`），
**不含任何子项** ⇒ 删除/转化/复制/拖拽父项时子项被落下（与云端「父项手柄代表整个条目」不一致）。

**整段口径（已落地，纯 DOM、不读整篇 JSON）**：
- `blockSpanElements(el)`：非列表项返回 `[el]`；列表项返回「自身 + 紧随其后、`ne-level` 更大且同族
  （`ne-uli-c`/`ne-oli-c`/`ne-tli-c`）的连续项」。
- `spanDomRange(span)`：`setStartBefore(首)` / `setEndAfter(末)` 的跨元素 outer range（**恒为非折叠**；
  列表项用 `selectNode` 变换后是折叠的，会触发 `deleteByRange` 断言）。
- `selectBlockSpanInEditor` / `selectWholeBlockForEdit`：多元素时把该 range 设为内核选区。
- **读取整段用 `getSelectionContent(format)`**（`getNodeContent` 只能取单节点）。
- `deleteBlockByRange` / `copyDomBlock` / `movableFragment` / `moveBlockNative` /
  `convertBlockPreservingContent` 全部改走整段；手柄高亮与拖拽 ghost 也覆盖整段。

**实测（副本，`scripts/e2e-block-list-span.mjs`）**：三级父项（level 0/1/2）→ 手柄高亮 3 项；
「转化为 → 高亮块」后落盘 `<blockquote class="lake-alert lake-alert-info"><ul list=…>…</ul>…</blockquote>`
且**父项 + 2 子项文本都在容器内**；「删除」整段全部移除；原件 hash 不变。
- ⚠️ alert 的落盘形态属性顺序是 `<blockquote data-lake-id="…" id="…" class="lake-alert …">`
  （`class` **不在**第一个属性）⇒ 断言正则要写 `<blockquote[^>]*class="lake-alert`。

**多块选区（跨多个顶层块）的聚合手柄 / 批量操作**见 §5.8.4。

### 5.8.4 多块选区 / 批量操作：整段选区就是「批量」原语（Issue 4，260917 实测）

**结论**：内核不需要「批量命令」。跨多个顶层块的 DOM 选区在内核里是**块选区**；用 `selection` 命令设好模型选区后，
`getSelectionContent` / `deleteByRange` / `insertAtSelection` 以及所有作用于选区的命令（`style`/`quote`/
`unorderedList`/`alert`/`columns`/`collapse`…）都**按整个选区**工作 ⇒ 批量 = 一次命令，不逐块搬运。

**识别（纯 DOM，不读 JSON）**：
- `selectedTopBlocks()`：从 `window.getSelection()` 的 range 起点找到 `.ne-engine`，返回**与 range 相交**的顶层块（`TOP_BLOCK_TAGS` 过滤）。
- `hasMultiBlockSelection()`：选到 ≥2 个顶层块，且它们**不属于同一个列表父项整段**（否则按 §5.8.3 的「一个整块」处理）。

**批量动作落点**：
- 读取：`readBlockContent` 在多块选区时直接 `getSelectionContent(format)`；
- 复制/删除：`copyDomBlock` / `deleteBlockByRange` 用 `currentSelectionRange()`；
- 转化：`runMultiBlockConvert` —— `p/h` 走 `style`、引用/列表走 `quote`/`unorderedList`/`orderedList`/`taskList`、
  容器/代码块走 `convertBlockPreservingContent`（`insertAtSelection` 一次替换整个选区）。

**手柄聚合（关键交互坑）**：跨块拖选后手柄要落在**首块**（`selectionchange` 监听）；但**点击手柄会让编辑区失焦、
浏览器清掉选区** ⇒ 手柄的 `onMouseDownCapture` 先 `preventDefault` 并 `selectBlocksInEditor(editor, blocks)` 还原选区，
`handleMenuAction` 在执行前再还原一次；动作完成后退出多块选区。
（「选区一收缩就清 multi」的写法会误伤点击手柄 —— 已改为「在编辑区内按下鼠标（非手柄）才清」。）

**实测（副本，`scripts/e2e-block-multi-select.mjs`，真实鼠标拖选）**：拖选 3 段（诊断显示相交 4 块）→ 聚合手柄
`@353,391`、高亮 4 块；批量「删除」3 段文本全部消失；批量「转化为 → 高亮块」后 3 段文本都在**同一个**
`<blockquote class="lake-alert lake-alert-info">` 内。

**未做**：多块选区的**拖拽**（批量拖动整段）—— 菜单批量删除/复制/剪切/转化已可用；拖拽仍按单块。云端 Lake 也未实现此交互；可行性/风险/触发条件记录在 `HANDOFF.md` §3 第 11 条（低优先级，暂不做）。

### 5.8.5 整块删除 / 拖拽的「多出一条空行」根因 + 内核节点级删除（260918 实测）

**用户实测现象**：菜单「删除 / 剪切」与**拖拽**都会在原位留下一条空行（拖拽 上→下 时空行在原位上方、下→上 时在原位下方）。

**根因（bundle 复读 + 落盘实测）**：`kernel.execCommand('deleteByRange', range)` 的语义是**删内容**，不是删节点。
`framework/kernel/src/model/utils/range/delete-content.ts` → `delete-content-by-range.ts` 尾部：

```js
h = !u.node.hasCategory([Root, LikeRoot]);
return ( h ? n && (u = oB(e, u, !0))
           : e.acceptNode(u.node.nodeName, e.defaultElementName)
             && (u = e.insertNodeByPosition(u, e.createElement(e.defaultElementName))), ... );
```

即：范围覆盖**根级整块**时，内核会在删除位置**补插一个默认段落**（保证光标有落点）。
实测（副本、以落盘正文解析）：删一个段落 → `顶层块 63→63、空段落 +1`；拖拽 → `63→64`。
（列表项的 `deleteByRange` 能整项消失 —— 差别在是否落在 Root/LikeRoot 层。）

**正规替代 = 内核自己的节点级删除（命令上下文就是模型事务）**：`CommandManager.execute` 里
`n.execute(this._model.editing, ...args)` ⇒ 命令的 `e` 参数 = **`kernel._model.editing`**，它提供
`startTransaction/commit/rollback` 与 `newJob()`；job 提供 `getNodeById(id)` / `removeChild(parent, node)` /
`newPosition` / `newRange` / `newSelection` / `setSelection`（`deleteAlert` / `deleteCollapse` / `deleteCard` /
`deleteEmptyParagraphs` 全部是这套）。宿主侧同一条路径：

```js
const editing = editor.kernel._model.editing;
const txn = editing.startTransaction();
const job = editing.newJob();
const node = job.getNodeById(blockId);            // blockId = DOM 上的 id（= data-lake-id）
job.removeChild(node.parentNode, node);
job.setSelection([job.newRange(job.newPosition(node.parentNode, node.offset))]); // ← 必须
editing.commitJob(job);
txn.commit();
```

**⚠️ 必须先把内核算子挪出被删节点**：否则 `commitJob` 在 `framework/engine/src/view/selection/index.ts` 断言失败，
**整个事务回滚** —— 症状是「点了删除没反应」，且**此后所有块操作继续报错**（实测「复制 → 剪切 → 删除」序列 100% 复现；
删除后的下一次拖拽一并失败），渲染层异常还会让页面重载（CDP 侧表现为 `window.__xxx is not a function`）。
内核自己的命令同理：`alert-command`/`alert-delete-command` 都是先 `deleteContent` 把选区挪走、再 `removeChild`。

**`deleteEmptyParagraphs` 不能拿来兜底**：它是 `job.getNodesByName('p')` 全篇扫描并删除**所有**空段落
（`paragraph` 插件），会把文档里有意为之的空行一起删掉。

**拖拽的顺序口径（260918 改）**：落点 position 是 `(父节点, 子索引)` 形式，**先插后删会让落点索引位移** ⇒ 改为
「**先摘掉源节点 → 再按删除后的目标位置 `insertAtPosition`**」。目标元素在内核重渲染后可能换 DOM 节点，要按 id
在**同一个 engine 根**内重新取（多 tab 同时打开时 `document.getElementById` 会取到隐藏 tab 的同 id 元素 → 误删/误改）。

**列表手柄锚点（260918 修正 §5.8.3 的结论）**：手柄要锚 **项目符号（`ne-uli-i/ne-oli-i/ne-tli-i`）的左缘**。
§5.8.3 曾锚「内容元素（`ne-uli-c`）左缘」，但符号本身占的就是内容左侧那 32px ⇒ 手柄正好压在符号上
（实测 icon 中心落在 marker 内 16px）。锚 marker 后 icon 中心 = `marker.left − 16`，与段落一致
（三级实测 marker.left 387/419/451 → iconCenter 371/403/435）。

**实测（修复后）**：删除 `顶层块 63→62`、拖拽 `63→63`、空段落两者都不变；三个 e2e 套件
（`e2e-block-list-span` / `e2e-block-menu-smoke` / `e2e-block-multi-select`）全绿。

### 5.8.6 引用内块独立编辑 + 引用内「转化为」裁剪 + 手柄顶对齐/选中样式（261004 云端实测）

来源 = browser-skill 驱动 Microsoft Edge 实测云端语雀编辑态（主要做 hover / 开菜单；**经用户授权**在云端对该引用做过一次「取消引用」实测，内部块原样提升、未丢内容）。

**云端 DOM（新 brick 版）**：块手柄 = `.ne-brick-toolbar`（`data-testid=<blockId>`；`position:absolute` + `transform:translate(-100%,0)`），点开 = `.ne-brick-toolbar-overlay > ul.ne-brick-menu.ne-brick-actions`；「转化为」子菜单 = `.ne-ui-turn-into-menu`（图标项 `.ne-ui-turn-into-icon[data-testid]` + 常规项 `.ne-ui-turn-into-normal[data-testid]`，当前项带 `selected`）。
> 注：我们 vendored 的是**旧 brick 实现**（`.ne-block-hover-handle` / `.ne-block-context-menu`），上面的类名仅供对照，**不要照搬**。

**四条已核实行为（照此复刻）**：
1. **引用的首个子块 = 整个引用的合并手柄；其余子块各自出柄**：hover 引用**第一行**（首个 `ne-p`）→ `data-testid` 是外层 `ne-quote`；hover 引用内**非首**的 `ne-tli` → `data-testid` 就是该 `ne-tli`。即「容器第一行手柄 = 合并手柄，其他行仍可单独块编辑」（用户 261004 口径）。
2. **「转化为」按上下文裁剪**：引用**外** 15 项 = h1–h6 / 正文 / 有序 / 无序 / 任务 / 代码块 / 高亮块 / 引用 / 分栏 / 折叠块；引用**内** 11 项 = 去掉 **代码块 / 引用 / 分栏 / 折叠块**（= 用户图 2）。
3. **手柄顶对齐块首行**：实测列表项块 `y=464` → 手柄 `y=464`；引用块 `y=266` → 手柄 `y=266`。**不是**按块高垂直居中。
4. **主操作菜单 6 项**：`转化为 / 删除 / 复制 / 剪切 / 缩进 / 在下方添加`（云端该处没有「取消缩进 / 在上方添加」入口）。
5. **取消引用**：引用第一行手柄 → 转化为 → 「引用」是**回显(selected)** 状态（`.ne-ui-turn-into-normal[data-testid="quote"].selected`）→ 点一下取消引用（实测 `ne-quote` 消失、内部块提升到顶层）。

**我方落地（vendor LOCAL-CHANGES #23）**：`NE-QUOTE` 移出 `STRUCTURAL_BLOCK_TAGS`（非首子块各自出柄）**但保留父块上提**（首个子块 → 整个 `ne-quote`，即合并手柄）；`BlockContextMenu` 的 `QUOTE_HIDDEN_CONVERT_VALUES`（codeblock/quote/columns/collapse）按 `isInsideQuote` 裁剪；**「转化为」不再走子菜单，整体内联到第一级**（沿用原样式：正文/标题/列表/代码为紧凑图标格，「高亮块/引用/分栏/折叠块」为图标 + 文字卡片格；用户 261004 要求）；`updateHandlePosition` 的 `top` 改顶对齐；`selectedTopBlocks` 增加 `blockContainerOfRange`（支持同一引用内部多选）；**块编辑只在「鼠标触达块句柄」时触发**（用户 261004 口径）：`selectionchange` **不扫描块选区、不高亮**（只做选区收缩时的廉价清理），多块判定挪到 `handleMouseMove` 的「松开按键后的普通移动」（`e.buttons === 0`），拖选中不判定 ⇒ 不影响跨行选择性能；选中样式只在鼠标进入手柄时上（`highlightedRef` 记录、每次先全清再重记），并覆盖所有行级块（正文/标题/列表），用 `box-shadow: 0 var(--ln-brick-hl-extend)` **动态**补段间距 —— 扩展量 = 与「下一个高亮行」的实际空隙（单行 / 末尾 / 空隙过大 → 0 ⇒ 只用行高本身，不无谓加高）⇒ 相邻行连成一片且不溢出；`BlockHoverHandle.css` 直接给 `ne-tli/ne-uli/ne-oli` 上 `.ne-brick-highlight` 的**整块背景**（内核只覆盖 p / 标题 / `ne-card` / `ne-collapse` / `ne-columns` / `ne-quote[ne-indent]`，列表项原本没有规则）；⚠️ **不要**照抄内核 `ne-p` 的 `::before + z-index:-1` 画法 —— 在列表项上会被引擎背景盖住、完全不可见（实测像素全白），改用元素自身 `background-color`；新增 `unwrapQuote` 实现取消引用（内部块按原类型提升，不丢列表结构）。

**顺带修掉一个真 bug（261004 实测）**：`getCurrentConvertValue` 原先**无条件** `blockElement.querySelector('ne-oli-i/ne-uli-i/ne-tli-i')` 下探，会把**含列表的引用**误判成 `ol/ul` —— 表现为引用第一行「转化为」回显成「有序」、点「引用」不取消反而再包一层。已收窄为「**块自身是列表项**时才下探」。

**选中样式（用户 261004 明确）**：多块合并的选中样式是**整个块的背景色**（比选中文字浅），不是只盖文字 —— 对应内核 `ne-p.ne-brick-highlight::before` 的画法（`--lakex-editor-background-focus` @ 0.4，`left:-6px; right:0` 铺满整行）；列表项原本没有这条规则，本项目已补齐。

**仍未复现**：云端「多块拖选 → 句柄合并」的确切手势（browser-skill 无法做真实鼠标拖拽；用户口径：多选多行即自动合并，引用这类容器第一行手柄本来就是合并手柄）。

### 5.9 内核命令注册表（43 插件 / 147 条 kO 命令 + 4 条命令式 = 151，bundle 实测枚举，260917）

来源 = `vendor/lakex-doc-react/src/components/lakex/lakex.js` 里 `kO({ pluginName:'X', command:{…} })` 的**括号配对解析**（脚本见本节末），补上 §5.8.1 第 7 条「只给计数、没给清单」的缺口。**新增块级能力前先在这张表里找命令；表里没有才写 wrapper 层。**

| 插件 | 命令 |
|---|---|
| alignment | `alignment` |
| basicTextStyle | `bold`, `italic`, `underline`, `strikethrough` |
| bgColor | `bgColor`, `clearBgColor` |
| breakLine | `breakLine` |
| card | `setCardValue`, `insertCard`, `insertCardAfter`, `focusCard`, `deleteCard`, `cardValue`, `moveCard`, `cardIsExist`, `cardBatchApply` |
| clearFormat | `clearFormat` |
| clipboard | `copy`, `cut`, `paste` |
| code | `code` |
| collapse | `collapse`, `moveCollapse`, `deleteCollapse`, `collapseOpen`, `collspseClosable`, `collapseBreakLine`, `collapseToggleWidthMode`, `tryUnfoldCollapse` |
| color | `color`, `clearColor` |
| columns | `columns`, `columnsWidths`, `columnsAddColumn`, `columnDelete`, `columnDeleteByIndex`, `selectColumnEnd`, `deleteColumns`, `moveColumns`, `moveColumn`, `columnsToggleWidthMode` |
| content | `wordCount`, `wordCountSelection`, `isEmpty`, `getNodeContent`, `getSelectionContent`, `insertAtSelection`, `insertAtPosition`, `markdownSplit` |
| correction | `applyCorrection`, `editorApplyCorrection`, `editorIgnoreCorrection`, `correctSelection` |
| dateCard | `dateCard`, `getSelectDateCard` |
| delete | `delete`, `deleteByRange`, `deleteToBlockEnd` |
| dropFile | `dropFile` |
| file | `insertFile` |
| focus | `focus` |
| fontsize | `fontsize`, `defaultFontsize`, `clearDefaultFontsize` |
| formatPainter | `paintFormat` |
| history | `redo`, `undo`, `rollbackHistory` |
| hr | `hr` |
| image | `image`, `imageTask`, `moveImage`, `insertImage`, `imageTitleBreakLine`, `updateImageData`, `insertAfterImage` |
| indent | `indent`, `outdent`, `canIndent`, `firstIndent` |
| input | `input`, `canInput`, `insertText`, `autoSpacing`, `autoClosing` |
| layout | `layout` |
| lineHeight | `lineHeight` |
| link | `link`, `unlink`, `insertLink`, `linkText`, `updateLink`, `cardToLink`, `selectionPureLink` |
| list | `orderedList`, `unorderedList`, `taskList`, `orderedListIndexType`, `orderedListIndexQuery`, `taskStatus` |
| markdownDataSource | `markdownStream` |
| markdownPasteParse | `markdownPasteParse` |
| paragraph | `plainText`, `deleteEmptyParagraphs` |
| quote | `quote` |
| save | `save` |
| search | `search`, `replaceText`, `replaceAll` |
| selectAll | `selectAll`, `selectAllDoc` |
| selection | `selection` |
| slash | `insertSlash`, `canInsertSlash` |
| subscript | `sup`, `sub` |
| table | `tableBorderVisible`, `tableClearContent`, `tableColumnMoveTo`, `tableColumnWidth`, `tableDeleteColumn`, `tableDeleteRow`, `deleteTable`, `tableEquallyColumn`, `tableInsertBeforeColumn`, `tableInsertAfterColumn`, `tableInsertBeforeRow`, `tableInsertAfterRow`, `tableMergeCell`, `moveTable`, `tableRowHeight`, `tableRowMoveTo`, `tableSpacing`, `tableCellBgColor`, `tableSetQueueNo`, `table`, `tableToggleWidthMode`, `tableUnmergeCell`, `tableVerticalAlign`, `tableRowHead`, `tableColHead`, `tableColumnAdaptation` |
| textDataSource | `text` |
| thirdparty | `linkToThirdparty` |
| typography | `typography`, `paragraphSpacing` |

命令式注册（**不在**上表，走 `registerCommand({…})`）：`alert`、`alertDelete`、`alertType`、`alertMove` ⇒ 合计 **151**。

**261017 B6 实测（移动端 dock 接入，真机 CDP）**：`style(h5/h6)` / `clearFormat` / `sup` / `sub` / `indent` / `outdent` / `firstIndent` / `lineHeight` 均可用；引擎标记 = `ne-h5|ne-h6`、`ne-bold`、`ne-sup`/`ne-sub`（**互斥**）、`ne-indent`、`ne-text-indent`、`ne-line-height`。`lineHeight` 取值域 = **`[1, 1.15, 1.5, 2, 2.5, 3]`**（bundle `Ik.values`）；`paintFormat` 是**两步模式**（激活后去点目标）。

**块编辑相关命令 → 我们现状**：

| 我们的动作 | 内核命令 | 现状 |
|---|---|---|
| 删除块 / 剪切 | `delete`, `deleteByRange`, `deleteToBlockEnd` | ⚠️ `deleteByRange` **只删内容**（根级整块会在原位补空段落，见 §5.8.5）；整块删除改走**模型事务** `job.removeChild` + 选区复位（`removeBlockNodesNative`），`deleteByRange` 仅兜底 |
| 复制/剪切到剪贴板 | `copy`, `cut`, `paste` | ✅ 已用 |
| 取块内容 | `getNodeContent`, `getSelectionContent` | ✅ 均已用：`getSelectionContent` 用于块菜单取 Markdown（`blockHandleMount.ts:47`；261017 纠正原「未用」结论） |
| 插入/替换块 | `insertAtSelection`, `insertAtPosition` | ✅ 已用 |
| 「转化为」容器/卡片 | **无** convert 命令；= `getNodeContent` + `insertAtSelection` | ✅ 已用（`convertBlockPreservingContent`） |
| 卡片移动 | `moveCard`（+`cardValue`/`setCardValue`/`insertCard`/`insertCardAfter`/`focusCard`/`deleteCard`） | ✅ `moveCard` 已用 |
| 容器/表格移动 | `moveCollapse`, `moveColumns`, `moveColumn`, `moveTable`, `moveImage` | ⚠️ **未用**：`moveBlockNative` 对非卡片块统一「摘节点 → 落点插入」（260918 起为节点级删除，见 §5.8.5） |
| 全选 | `selectAll`（上下文感知）, `selectAllDoc` | ⚠️ **未用**（261017 审计 B3 结案：不做——手工 Range 无缺陷证据、无消费方）；`selectAll` 仅卡片菜单 1 处在用 |
| 选区内写入模型 | `selection` | ✅ 已用 |
| 缩进 | `indent`/`outdent`/`canIndent`/`firstIndent` | ✅ 已用 |
| 行内样式 / 列表 / 引用 | `bold`/`italic`/…, `unorderedList`/`orderedList`/`taskList`, `quote`, `plainText`, `hr` | ✅ 已用 |
| ⚠️ `code`（行内代码）的**状态判据** | **`queryCommandState('code')`**（Executed=1 / Unavailable=-1），**不是** `queryCommandValue('code')` | ✅ 已用（261003 修） |
| 选区字数 / 空判 | `wordCount`/`wordCountSelection`, `isEmpty` | ✅ `wordCount` 已接（B1 状态栏/属性）；`wordCountSelection` **未用**（261017 审计 B5 结案：无选区字数 UI，不做） |
| 批量卡片应用 | `cardBatchApply` | ⚠️ 语义**待实测**：当前只查到 `getValue` = `getNodesByName(name).some(isConnected)`（工具栏 enable 判定） |

**两条容易踩空推断**：
- `ISelectionHelperService`（bundle 类 `eRD`）实例方法只有 `registerToolbar`/`closeToolbar`/`destroy`/`disable`/`enable`/`init`/`isSame` ⇒ 它是**卡片/容器工具栏注册服务**，**不是块选择 API**；不要拿它做「多选块」。
- 多块选择的运行时信号 = **跨多个顶层块的 DOM Range** + 插件事件 `blockSelectionChange`/`unblockSelectionChange`（内核按 `_blockReset` 标记区分块选区/普通选区）；`selectAll` 上下文感知（表格单元格/整列/容器 hole 时选上层结构，否则根节点内容），`selectAllDoc` 整篇。**内核没有**「把块选区批量转成某类型」的命令 ⇒ 批量转化只能对每个选中块逐个走 `convertBlockPreservingContent`（app 层编排，不是重复造内核）。

**候选原生化改造（未做，按用户「能走内核就走内核」原则登记）**：
1. `selectBlockInEditor`/`selectNodeInEditor`：把光标放进目标块后可直接 `execCommand('selectAll')`（上下文感知、容器 hole 自动选对层级）；仅「选中节点本身（非内容）」无对应命令，仍需手工 range。
2. 容器重排优先用 `moveCollapse`/`moveColumns`/`moveColumn`/`moveTable`/`moveImage`，而非统一「读-插-删」（更省且保内部节点 id）。
3. ~~选区取内容/字数改用 `getSelectionContent`/`wordCountSelection`~~ **已核（261017）**：`getSelectionContent` 已在用；`wordCountSelection` 无消费方、审计 B5 结案不做。

> **261017 复核**：本清单 1/2/3 已由 `LAKEX-CONTRACT.md` 的 B3/B4/B5 逐条核过，结论**均为不做**（理由见该文档 §3.2）。

**枚举脚本（可复现）**：

```js
const s = require('fs').readFileSync('vendor/lakex-doc-react/src/components/lakex/lakex.js', 'utf8');
const plugs = [...s.matchAll(/pluginName: '([^']+)'/g)].map((m) => ({ name: m[1], idx: m.index }));
const balanced = (from) => { let d = 0; for (let i = from; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) return s.slice(from, i + 1); } };
const out = {};
for (let k = 0; k < plugs.length; k++) {
  const seg = s.slice(plugs[k].idx, k + 1 < plugs.length ? plugs[k + 1].idx : s.length);
  const ci = seg.indexOf('command: {');
  if (ci < 0) continue;
  const block = balanced(plugs[k].idx + ci + 'command: '.length);
  if (!block) continue;
  out[plugs[k].name] = [...new Set([...block.matchAll(/[A-Za-z_$][\w$]*\s*:\s*'([^']+)'/g)].map((x) => x[1]))];
}
console.log(out); // 43 插件 / 147 条
```

### 5.10 浮动工具栏：内核有什么、没有什么（260919 bundle 枚举 + 三端实机）

> 起因：用户要「钉钉那种选中文本弹出的浮动工具栏」，问内核是否自带、能否扩展。

**结论先行（三条）**

1. 内核**有**浮动工具栏基建，但**只有卡片/容器那一类**（复制/剪切/删除/复制链接/间距/全屏/宽度/评论）——它是「块级操作栏」，不是「文字格式栏」。
2. 内核**没有文本选区的浮动格式栏**（bundle 里不存在 selection bubble 这类浮层类型；`FrameworkUiLib` 的浮层原语里也没有）。
3. 语雀云端（编辑态 + 阅读态实测）**同样没有**选区浮栏 —— 与内核一致；云端选择文本时只有顶部固定工具栏（编辑态）与产品级 AI 入口。⇒ **要钉钉那种，只能在 wrapper 层自研。**

**一、内核 miniToolbar 插件（卡片/容器浮动栏）**（bundle 枚举）

- 插件名 `miniToolbar`；服务 `IMiniToolbarService`。命名空间 `MiniToolbar` 的导出：`MiniToolbarEditorPlugin` / `MiniToolbarViewerPlugin` / `IMiniToolbarService` / `cardToolbarCardUIAddon` / `containerToolbarCardUIAddon` / `containerRightToolbarCardUIAddon` / `toolbarControllerCardUIAddon` / `toolbarBoxUIAddon` / `editToolbarPresetAddon`。
- 插件 option：`miniToolbar: { disabledItems: [...] }`（`OptionName = 'miniToolbar'`）。
- service 方法：`setDisabledMiniToolbarItems` / `addDisabledMiniToolbarItems` / `removeDisabledMiniToolbarItems` / `registerFilterMiniToolbarItems`；改完发 `miniToolbar.requestRefreshToolbar` 事件刷新。
- 触发时机：**`showMiniToolbarWhen` ∈ `hover | never | focus | always`**（常量 `MINI_TOOLBAR_TRIGGER`，由 toolbar 插件命名空间导出）。浮层类型按触发器动态拼名：`${trigger}CardToolbar` / `${trigger}ContainerBar`。
- 内置条目（uilib 的 `itemConfig`，即「卡片浮栏能放什么」）：
  `copy(复制) · delete(删除) · copyLink(复制链接) · cut(剪切) · spacing(添加间距, switch) · maximize(全屏) · widthMode(标宽/全宽展示) · comment(评论)`
  ⇒ 全是**结构性操作**，一条文本格式命令都没有。

**二、uilib 浮层原语：可以从 `Doc.FrameworkUiLib` 拿到**（bundle 枚举）

`Doc.FrameworkUiLib`（bundle 内变量 `td`）导出：`OverlayBar` / `OverlayBarButton` / `OverlayBarDivider` / `OverlayManager`、
`MiniToolbar` / `CardToolbar(+View)` / `ContainerToolbar(+View)` / `ContainerRightToolbar(+View)`、
`BoundaryPopover`（定位实现 `calc-position-by-node.ts` / `calc-position-by-point.ts`）、以及 `Button/Dropdown/Menu/Popover/Checkbox` 等。

⇒ 想省样式，可以用 `OverlayBar` + `BoundaryPopover` 拼一个浮栏。但注意层级：`FrameworkUiLib` 本身在 `Doc` 顶层导出表里，而 `OverlayBar` / `MiniToolbar` / `BoundaryPopover` **只是这一层的成员**（不在顶层表里）⇒ 属**内部件**，升级内核时要复核。

**三、固定工具栏的两条官方路（与浮栏无关，别混）**

- 配置：`toolbar: { agentConfig: { default|table|codeblock|simple|note: { items: [...] } } }`（官方文档 04；`TOOLBAR_AGENT` 的五个 agent 名）。
- 增删：`ToolbarOptionHelper.start().removeItems(...).insertBefore([...], anchor).getOption()`（官方文档 05）。
- 自定义按钮：继承 `ToolbarUIDescriptor<'Button'|'StatusButton'|...>`，实现 `getInitUIState / getUIState / onEvent`（`onEvent` 里调 `editor.execCommand(...)`）。
- ⚠️ 官方 `toolbarItems` 清单里**没有 `code`（行内代码）**，但内核有 `code` 命令 —— 官方文档 05 的示例正是用自定义 `StatusButton` 调 `execCommand('code')` 做出来的。要做钉钉那种 `</>` 按钮，走自定义 descriptor 或 wrapper 自研按钮。

**四、钉钉的选区浮栏（对照基线，260919 实机）**

- 条目（截图实测）：`正文(段落样式) | 字号 | B 加粗 | I 斜体 | S 删除线 | U 下划线 | 链接 | </> 行内代码 | A 字体色 | 对齐 | ⋮ 更多 | ↗`
- 实现在钉钉自己的 `wd3-*` 设计系统组件里（`BaseTextSelect` / `wd3-toolbar-item` 等），**不是 lakex**。
- 触发：选中文本后浮在选区上方；固定顶栏同时在（顶栏样式/字号下拉会变成"正文 / 字号"占位态）。

**五、我们这边的现状（260919 实机）**

- 我们的应用选中文本后**没有任何浮层**（DOM 实测 `.ne-card-toolbar` / `.ne-ui-overlay-bar-wrap` / `MiniToolbar` 计数全 0）。
- 我们已有的自研浮层只有：**块悬浮手柄 + 块菜单**（wrapper `BlockHoverHandle`，§5.8）、**卡片右键菜单**（`CardContextMenu`）、**卡片悬浮桥**（`setupCardToolbarHoverBridge`，`lakeRuntime.ts`）。
- ⇒ 要做钉钉式选区浮栏，落在 wrapper 层，做法与 §5.8 同型：监听选区变化 → 定位（`FrameworkUiLib.BoundaryPopover` 或自算）→ 按钮调 `editor.execCommand`（可用命令见 §5.9 与官方 `toolbarItems`）。注意沿用 §5.8 的两条经验：`onMouseDownCapture` 保选区、多 tab keep-alive 下按「当前可见 engine 根」取元素。

**证据（复查方法）**

```bash
cd vendor/lakex-doc-react/src/components/lakex
rg -o --text "plugins/[a-z0-9-]+/src" lakex.js | sort -u | grep toolbar     # plugins/toolbar
rg -o --text "framework/uilib/src/[A-Za-z0-9/._-]+" lakex.js | sort -u      # mini-toolbar / overlay-bar / boundary-popover
python3 -  # 搜 showMiniToolbarWhen / MINI_TOOLBAR_TRIGGER / itemConfig / IMiniToolbarService
```

实机：语雀编辑态与阅读态选中文本均无浮栏（编辑态只出现分栏容器工具「列等宽/自适应宽度」）；钉钉选区浮栏见上文条目；我们应用选区后 DOM 无浮层。

**六、inline 图片卡片：没有「选中浮条」，只有 ⋯ popover（260924 桌面实测，隔离实例）**

- 图片是 `ne-card[data-card-name="image"] data-card-type="inline"`。hover/点击 **不会**出现 `.ne-card-toolbar` 或 overlay bar（实测计数恒 0）——
  §5.10 一的 miniToolbar 只覆盖 block 卡片/容器，**不含 inline 图片卡**。
- 唯一入口 = 卡片内 28×28 的 `.ne-ui-image-more` 按钮；点开是 `.ne-ui-image-inner-menu` popover，**只有「删除 / 复制」两项**。
- 可用命令（`editor.execCommand`，实测）：
  | 命令 | 签名 | 结果 |
  |---|---|---|
  | `updateImageData` | `(cardId, { style: "left"/"center"/"right" })` | ✅ 落成 `.ne-image-style-*` |
  | `updateImageData` | `(cardId, { width: N })` | ✅ `img[width]=N`、`cardData.getUserWidth()=N`（`{src}` / `{url}` **无效**） |
  | `deleteCard` | `(cardId)` | ✅ 卡片移除 |
- `cardData`（`_neRef._virtualNode._instance.cardData`）暴露 `getSrc/getOriginalWidth/setDisplayWidth/setStyle/setImageInfo/...`；
  `setImageInfo({src})` 直接断言失败（`plugins/image/src/kernel/image-card-data.ts:470`）。**替换图片 v1 未接入。**
- 复制/下载走宿主 native：`copyAssetImage(noteId, filename)` / `saveAssetAs(noteId, filename)`（filename 从 canonical URL 解析）。

**七、桌面文字命令实测（260924，隔离实例；供浮动工具栏取用）**

- **有效**：`bold→<strong>`、`italic→<em>`、`underline→<u>`、`strikethrough→<del>`、`color→<span style="color:…">`、
  `bgColor→background-color`、`style "h1"`（p→h1）、`alignment "center"`（段落 `text-align`）、`clearFormat`。
- **`fontsize`**：`execCommand('fontsize', 22)` 落成 `class="lake-fontsize-16"`（= px × 0.75，pt 口径）；**`queryCommandValue('fontsize')` 返回 px（22）**，active 判定用它。
- **`code`**：需**内核自己的选区**；用 DOM Range 伪造选区会插入空 `<code>`。真实用户选区可用；跨多段 selectAllDoc 返回 false。
- **`link` / `unlink` / `insertLink` / `linkText`**：官方 docs/08 有，但 `editor.execCommand` 上多种参数形态实测**均返回 false、正文无变化** ⇒ 链接按钮暂停，待找到内核入口再上（禁止静默 no-op）。
- **active 态取值**（`queryCommandValue`）：mark = `"true"` / `""`；`style` = `"p"`/`"h1"`；`fontsize` = px 或 `"null"`；`alignment` = `""`/值；`color`/`bgColor` = `"null"`/色值。
  **不要用 `queryCommandState`**（实测返回 `0/1/2`，语义不等同 active）。

**八、图片卡片 `updateImageData` 全能力（260924 桌面实测；对齐云端语雀图片浮栏调研）**

云端语雀（`todoo.yuque.com`）图片 hover 浮栏 = 裁剪 · 旋转 · 宽高 · 链接 · 描述 · 对齐 · 样式 · 边距 · 批量应用。
其工具栏组件（`ne-t-image-*` / `ne-t-*` 图标）**不在我们 pin 的 v1.99.0**（bundle 0 命中），但**底层能力都在**：

| 能力 | 调用 | 实测 |
|---|---|---|
| 旋转 | `updateImageData(id, { rotation: 90 })` | ✅ `getRotation()=90` |
| 裁剪（交互） | 卡实例 `_$cardUI.setCro(true)` | ✅ 实测弹出 `.ne-ui-image-crop-box`、`getCroping()=true`；退出用 `_setCroping({croping:false})`。数据裁剪另可 `{ crop }` |
| 宽高 | `updateImageData(id, { width: N })` | ✅ `img[width]` / `getUserWidth()` |
| 链接 | `updateImageData(id, { link, linkTarget })` | ✅ lake 序列化含 link |
| 描述 | `updateImageData(id, { title, showTitle })` | ✅ `getTitle()/showTitle()` |
| 边距 | `updateImageData(id, { margin: { top, bottom } })` | ✅ 命令返回 true |
| 样式 | `updateImageData(id, { style })` | ✅ 内核 CSS 值：`none` 无样式 / `stroke` 图片描边 / `shadow` 图片阴影（dist/style.css 已定义）；另有 left/center/right |
| 批量 | `cardBatchApply(name, patch)` | ✅ = 把 patch 合并进**同名所有卡片**（bundle：`getNodesByName` → `setAttribute(l,'value',{...l.attrs.value,...patch})`）。`cardBatchApply('image',{style})` / `{width}` = 云端「同步到全文」 |

**文字链接（260924 实测，补齐）**：内核 `link` / `insertLink` 都可用，**先用 `queryCommandEnabled` 把门**——
有选区时 `queryCommandEnabled('link')=true` → `execCommand('link', url, true, true)` 把选区包成 `<a target="_blank">`；
光标折叠时 `link` 为 false 而 `queryCommandEnabled('insertLink')=true` → `execCommand('insertLink', text, url, true, true)`。
（此前误判「link 是 no-op」是因为既没按 4 参契约调、也没先查 enabled。）

**前端坑（260924，务必记住）**：用 `requestAnimationFrame` 合并刷新，在 **Electron 窗口未绘制/被遮挡时会暂停** ⇒ 首次刷新永不执行、后续全被 in-flight 守卫吞掉 ⇒ 选区内联浮层**完全不出现**。这类"事件驱动 + 轻量 DOM 读取"的 UI 应**同步刷新**，不要用 rAF 合并。

---

**九、颜色控件（文字色 / 背景色）：本体 vs 下拉三角 + 内核默认色 + 共用记忆（260924 桌面实测 + bundle）**

固定工具栏的颜色按钮是「本体 + 下拉三角」两件（bundle `plugins/color`、`plugins/bg-color` 的 `*-toolbar-descriptor`）：

- **本体**（`.ne-ui-toolbar-color-show-button`）`_clickHandler → onSelect(props.color)`：**直接应用「当前色」，不弹面板**。
- **下拉三角**（`.ne-ui-toolbar-color-dropdown-button`）才打开调色板（`overlayClassName: ne-ui-toolbar-color-picker-overlay`）。
- 「当前色」= 插件上下文 `pluginContext.getColor()` 保存的**上次使用色**，初值 = 内核主题令牌默认色：

  | 控件 | 令牌 | light | dark |
  |---|---|---|---|
  | 文字色 | `editor.color.default` | `#DF2A3F` | `#CA3F4F` |
  | 背景色 | `editor.bgColor.default` | `#FBDE28` | `#C2AC19` |

  文字色清除判定另用 `editor.text.color`（light `#262626` / dark `#E2E2E2`）。
- **清除语义**（`onEvent('select')`，命令收**持久值**）：
  - 文字色：所选视觉值 == `editor.text.color` ⇒ `execCommand('clearColor')`；否则 `execCommand('color', 持久值)`（**非 toggle**）。
  - 背景色：持久值空/transparent，或**已等于当前** `queryCommandValue('bgColor')` ⇒ `execCommand('clearBgColor')`；否则 `execCommand('bgColor', 持久值)`（**是 toggle**）。
  - UI 显示用 `editor.theme.toVisualValue(持久值)`。
- **图标**：固定栏用 `FrameworkUiLib.EmbedIcon`（= bundle `erj`），`type='t-font-color'|'t-bg-color'` + `fill=当前色` ⇒ **下划线随当前色变化**；`fontColorIcon`/`bgColorIcon` 是同一套 SVG 函数。sprite 的 `icon-editor-color`/`icon-editor-bgColor` 是**静态**红/黄，不随色变，颜色按钮别用它。
- **运行时读写内核「上次使用色」（浮动栏与固定栏共用一份）**：

  ```js
  const svc = editor.getService({ value: "IToolbarEditorService" }); // Doc.Plugins.Toolbar.IToolbarEditorService.ID 同款
  const defs = svc.plugin._toolbar._descriptorDefines;               // key: color / bgColor
  defs.color.pluginContext.getColor();   // 持久值（视觉值走 editor.theme.toVisualValue）
  defs.color.pluginContext.setColor(/* 持久值 */);
  ```

  `getService(e)` 只看 `e.value` ⇒ `{ value: "IToolbarEditorService" }` 即可。**固定栏 disabled 时**颜色插件拿不到工具条服务、**不建 pluginContext**（`defs.color` 缺失）⇒ 需退回自持内存记忆 + 令牌默认。桌面隔离实例实测：`colorRaw=#DF2A3F`、`bgRaw=#FBDE28`；浮动栏选色后固定栏图标即变（共用成立）。
- **选区变化后的取值时机（260924 实测）**：内核 `queryCommandValue` 在**选区刚变化时晚一拍**才更新——只读一次会停在「上一次选区的样式/字号」。固定栏在内核 `selectionchange` 上刷新；浮栏若只在 `pointerup` 读一次，就会「固定栏对了、浮栏要再点一下」。正解：**立刻刷 + ~90ms 延迟补读**，并订阅内核 `editor.on('selectionchange')`（与固定栏同源）。真实鼠标拖选 A 段↔B 段实测浮栏与固定栏一致。

---

### 5.11 小记版式（note UI）：`uiSwitch` + `fullscreen` + note 工具条（260919 实机 + bundle 实测）

> 起因：把小记写作区做成「默认一小块（图片/待办 + 右上角展开）→ 展开成完整 Lake 编辑器」，
> 对齐语雀云端小记。**结论：这一整套都在内核里，三条 option 就能开出来；但有两个坑会让它"看起来完全没生效"。**

**一、开 note 版式的三件套（缺一不可）**

```ts
{
  uiSwitch: { default: "note" },            // OptionName = 'uiSwitch'；值 ∈ 'simple' | 'note' | 'small' | null
  fullscreen: { enable: true },             // OptionName = 'fullscreen'；uiType ∈ 'flow'(默认) | 'toolbar'
  toolbar: { agentConfig: { note: { items: [...] }, default: { items: [...] } } },
}
```

- `uiSwitch.default='note'` 的作用（handler 类 `EDITOR_CLASSNAME='ne-note-ui'`）：给编辑根加 `.ne-note-ui`
  （版式 CSS 全挂在它下面）、用 `toolbarType='note'` 注册工具条、并把 `.ne-ui` 里的工具条改成**静态极简**
  版式（图片/待办等 note 项，其余按钮由 CSS 收掉）；同时扩展 `editor.isMiniEditor()/isNoteMiniEditor()`。
- **挂载点必须带 `ne-doc-note-editor`**：note 版式 CSS 全写成 `.ne-doc-note-editor .ne-note-ui …`，
  展开整窗规则是 `.ne-doc-note-editor.ne-ui-fullscreen{position:fixed;z-index:1010}`。内核把
  `.ne-ui-fullscreen` 加在 **`editorNode.parentNode`**（= 我们传给 `createOpenEditor` 的 mount），
  所以这个类必须打在 mount 上（我们：`lake-editor-mount ne-doc-note-editor lakex-note-editor`；
  其中 `lakex-note-editor` 只用来命中内核唯一一条 `.lakex-note-editor .ne-ui-enter-fullscreen{top:6px;right:6px}`）。
- **展开/收起是同一实例切 UI**：`fullscreen` 插件（uiType=`flow`）在 init 时把 `.ne-ui-enter-fullscreen`
  / `.ne-ui-exit-fullscreen` 两个浮动盒挂到编辑根；点击 → `editorNode.parentNode` 加 `.ne-ui-fullscreen`
  （内核 CSS：`position:fixed!important; inset:0; z-index:1000`）→ 发 `enterFullscreen` → note handler
  `hide()`（摘掉 `.ne-note-ui`）⇒ 工具条自动切回 `agentConfig.default`（完整工具栏）、正文回到文档版式；
  收起反向 `show()`。**别用 `uiType:'toolbar'`**：那样退出按钮是 note 工具条里的一项，而展开后工具条
  已切走 ⇒ 没有退出入口。

**二、两个"看起来完全没生效"的坑（都是本轮实际踩到的）**

1. **`document.ready` 不触发 ⇒ note 版式整块失效**。`uiSwitch` 的注册动作、`fullscreen` 的图标渲染
   都挂在 `kernel.once('document.ready')` 上；而**空编辑器不调用 `setDocument` 就永远不会 ready** ——
   症状是「工具条整条空白、右上角展开按钮不渲染、键入也不回传（contentchange 不来）」。
   ⇒ 小记这种"新建即空"的场景必须**无条件 `setDocument` 一次**（我们传单一来源的空正文
   `emptyLakeBody(ownerId)`，见 `src/core/lakeDocForm.ts`）。这也是 HANDOFF §3「小记输入被判定为空」
   的真因。判据：DOM 里 `.ne-editor` 有 `ne-note-ui` 且 `.ne-ui-enter-fullscreen` 有子节点（图标）。
2. **`toolbar.agentConfig` 是整体替换，不是深合并**。只传 `agentConfig.note` ⇒ `getConfig('default')`
   返回 `{}` ⇒ **展开后是一条空工具栏**。必须把 `default` 项一起给出（= 内核内置 `xP` 那一套，
   我们抄成 `DEFAULT_TOOLBAR_ITEMS` 并加护栏单测；内核已 pin，暂不担心漂移）。

**三、note 专用图标不可用（重要）**

内核给 note 版式定义了专属项 `note-image` / `notetaskList` / `note-file`（图标 `note-image` /
`note-checkbox` / `note-file`），但**这些 symbol 不在 kernel bundle 的图标表里**（实测我们页面 416 个
symbol 无一个 `note-*`；语雀页面里的 `#ne-note-image` / `#ne-note-checkbox` 是**语雀 App 自己的 sprite**）。
用了它们 = 按钮有布局、无图形（呈现为空白工具条）。
⇒ 我们改用标准项 **`image`（`#icon-image`）+ `taskList`（`#icon-editor-taskList`）**，二者在 note 版式下
样式与 note 项同源（都带 `ne-ui-toolbar-image` / `ne-ui-toolbar-list` / `ne-ui-toolbar-toggle-button`）。

**附件是例外：必须用 `note-file`**（file 插件只注册了这一个工具项，`toolbar: 'note-file'`，没有别名；
它的 `getInitUIState()` 写死 `icon: 'note-file'`，`onEvent('file', file)` → `insertCardByUI{type:'FileItem'}`）。
缺的那枚 symbol 我们**自补**：`ensureNoteFileIcon()` 往 `<body>` 注入一个同 id 的 `<symbol>`（lucide 纸夹
路径）—— `use` 的片段 id 在**同一文档**内解析，所以不需要任何内核 API 或补丁。多实例幂等（按 id 判重）。

**顺带实测（260930）：内核里没有「文档类型图标」。** 页面 sprite 共 **325 个 `symbol[id]`**，
按 `file|pdf|doc|ppt|word|excel|zip|video|audio|attach` 过滤只命中 `icon-card-mention-doc` 一个；
`ne-card[data-card-name='file'] .ne-card-file-icon` 用的也只是一个通用 `note-file`（就是上面自补的那枚）。
⇒ 云端附件那种「彩色页 + 类型字形（P / 图片 / doc…）」图标属于**语雀 App 自己的 sprite**，内核不提供，
**别再去 bundle 里翻**；要用就用自己的图标库（本仓用 lucide-react，见 `src/features/bitable/FileKindIcon.tsx`）。

**四、语雀云端小记的两种版式（对照基线，260919 实测）**

- **小记视图**：左＝写作卡（工具条 = 图片/待办/书签/附件；右上角展开）+ 发布行，右＝卡片流（时间 + 正文 + 勾选框）。
- **列表视图**（标题右侧分段控件切换）：左＝**索引列表**（约 254px：标题/预览 + 右对齐时间「今天 HH:MM」或「MM-DD」，
  选中行灰底）+ 标签/搜索/更多工具行；右＝**全尺寸编辑器**（完整默认工具栏，无发布按钮 ⇒ 云端是自动保存）。
- 我们按同一套做：`小记` = 写作卡 + 卡片流；`列表` = `b3-list--background` 索引 + `editorMode="document"` 编辑器
  （完整工具栏）；版式是**本机展示偏好**（localStorage，不进 S3）。差异：我们保留显式「保存/小记一下 + 取消」
  （小记是手动保存语义，见 AGENTS §4；原 QUICK-NOTES-SPEC 已被 261024 方案 B / 261105 标签库取代），云端无此按钮。

**五、附件「按类型成卡」的路由在内核哪里（260919 实测）**

- file 插件的工具项固定发 `insertCardByUI{ item:{type:'FileItem', name:'file'} }` ⇒ **一定落附件卡**；
  类型分流在**前置文件读取器**（preFileReader）里，判据是 `category` 与 `from`（`from` 常量 `'ui'`）：
  - image：`from !== 'ui' || category === 'image'` → `uploadImageByFile`
  - video：`(category ∈ {localDoc, video} || useMediaCard) && (from === 'ui' || useMediaCard)` → `uploadVideoByFile`
  - audio：`(category ∈ {audio, localDoc}) && from === 'ui'` → `uploadAudioFile`
  - file：后缀在附件白名单（`acceptUtil.getAttachmentFileAccept`）内 → 附件卡
  file 插件监听**泛化事件** `insertCardByUI`：`execCommand('insertFiles', files, { from: 'ui', category: item.category || item.name })`。
- ⇒ 想让附件按类型成卡，**只需带上正确的 `category` 重发一次 `insertCardByUI`**；`from` 由 file 插件自己补
  （我们拿不到那个常量，也不需要）。两个必须注意的点：
  ① **`name` 必须给**（`{item, name, args:[[file]]}`）——custom-card 插件也监听泛化 `insertCardByUI`
     并执行 `t.name.replace(/^custom-/, "")`，缺 `name` 直接抛 `Cannot read properties of undefined (reading 'replace')`；
  ② 直接 `execCommand('insertFiles', files, {category})` **不带 `from:'ui'` 时不生效**（video/audio 读取器会跳过）。
- 我们落在 `installAttachmentTypeRouting()`（`lakeRuntime.ts`）：在捕获阶段拦「附件」按钮（`.ne-ui-toolbar-file`）
  的 `change`，按 MIME/扩展名算出 image/video/audio/file，非 file 时 `stopPropagation` 后重发上面那条事件；
  图片按钮不接管（内核自己就走图片卡）。实测：paperclip 选 png/mp3/mp4 分别得到图片卡/音频卡/视频卡，
  pdf 仍走附件卡；视频卡拿到 `<video>`、音频卡拿到 `<audio>`（走我们配置的 `createUploadPromise` → 小记 staging）。
- 上传响应约定（沿用文档侧）：**`filename` = 展示名（原始文件名）**、**URL/磁盘名 = `{13ts}_{8hex}.ext`**
  （`electron/resourceRepository.ts` 的 `attachmentOutput` 同口径；小记 `stageFile` 已对齐，展示名经
  `sanitizeDisplayName` 清洗）。
- ⚠️ **媒体卡是两阶段的（260919 实测，写 `.lake` 前必须知道）**：插入图片/视频/音频/附件时，内核**先落一张
  `status:"pending"` 的卡片节点**（`url: null`、只有 `taskId/taskType`），**上传 promise 完成后才回填 url**
  （成功 `status:"done"`，失败 `status:"error"`）。⇒ 在这中间调 `getDocument('text/lake')` 会拿到
  「有卡无 url」的正文：存下来就是一张**永久 pending 的坏卡**（卡片流看不到、一进编辑器就"消失"）。
  判据（`category` 与状态都在卡片值里，两种编码形态都要认）：
  `%22status%22%3A%22pending%22` / `%22status%22%3A%22uploading%22`。
  **结论（我们已落地）：保存前必须等正文里没有 pending/uploading 的媒体卡**（`QuickNotesWorkspace.saveDraft`），
  并且**资源清单以正文引用为准**（`electron/quickNotes.ts`：staging 目录 sidecar ∪ 渲染层 ids，再按
  `body.includes(filename)` 过滤）——两个方向的不一致都能收敛。

**六、我们这边的入口**

**七、小记的白名单与「内核写 / 我们读」分工（260919 用户定稿）**

- **分工**：小记**编辑态挂内核**（保证产出是标准 lake 标记，不手拼），**卡片预览不挂内核**（自研只读渲染）。
  ⇒ 代价从"每张卡一个内核实例（≈+5MB RSS/实例，见 AGENTS §4；原 QUICK-NOTES-SPEC 已被 261024 方案 B / 261105 标签库取代）"
  变成"一个纯字符串解析器"；同时因为没有手拼标记，也就没有"被内核改写"的风险。
- **编辑态外观（260919 最终定稿）**：小记走内核 **note 版式**（`mount.ne-doc-note-editor.lakex-note-editor`
  + `uiSwitch.default='note'` + `fullscreen.enable`）——
  **小卡片 = 最小工具条**（图片 / 待办 / 有序 / 无序 / 分割线，实测 6 个按钮），
  **展开 = 完整工具栏**（`DEFAULT_TOOLBAR_ITEMS` 逐字等于内核默认 `xP`，实测 27 个按钮，与文档页一致）。
  文档编辑器**一个 option 都不加**（挂载点 `ne-doc-major-editor`，能力全量）。
- **对齐手段 = 「+」面板白名单**（`QUICK_NOTE_TOOLBAR_ITEMS` 只管小卡片那条最小工具条；
  「+」面板由 `filterQuickNoteInsert` 过滤，两种状态都生效）：能插的只有
  图片 / 附件 / 视频 / 音频 / 正文·标题 / 有序·无序·任务列表 / 引用 / 分割线。
  **已有内容里的超范围块**（表格/代码块/公式/自定义卡）在预览里降级为占位条，编辑态与保存**原文原样保留**。
  ⚠️ 展开态的完整工具栏里仍有**预览不覆盖**的格式（字号/颜色/背景/对齐/行高/删除线/缩进/素材库/大纲）——
  内容不丢，只是卡片预览看不到这些样式；若要"所见即所得"，可把这些也从展开态工具条收掉。
- **两个裁剪点**（都只在 `restrictedFormats` 分支里；注释见 `lakeRuntime.ts`）：
  ① 工具栏 `toolbar.agentConfig.default.items`（内核这一层是**整体替换**，必须显式给 default）；
  ② 「+」插入面板 `slash.filterOption`（内核官方钩子，签名 `(parsedConfig) => parsedConfig`）
     → `src/features/quickNotes/quickNoteInsertFilter.ts`（按 `mainSearch` 前缀 + 中文 label 兜底过滤）。
  ⚠️ **不要**为了"不给插"而摘掉 `customCard` 注册 —— 未注册的卡在任何一次编辑保存后都会丢（§5.8 末段）。
- **预览解析器的规格 = 内核真实输出**（fixture 见 `src/features/quickNotes/quickNotePreview.test.ts`）：

| 白名单格式 | 内核实际标记 |
|---|---|
| 标题 | `<h1 data-lake-id id><span …>文字</span></h1>`（h1–h6 同形） |
| 无序/有序列表 | `<ul list="u…"><li fid data-lake-id id><span …>…</span></li></ul>`（有序为 `<ol>`） |
| 待办 | `<ul list="u…" class="lake-list"><li … class="lake-list-node lake-list-task"><card type="inline" name="checkbox" value="data:true\|false"></card><span …>…</span></li></ul>` |
| 引用 | `<blockquote data-lake-id id>…内部仍是 p/ul/ol…</blockquote>`（高亮块是 `class="lake-alert …"` 变体） |
| 分割线 | **是块卡**：`<card type="block" name="hr" value="data:%7B%22id%22…"></card>`（不是 `<hr>` 标签） |
| 加粗/斜体/下划线/行内代码 | `<strong>` / `<em>` / `<u>` / `<code>` |
| 删除线 | `<del>…</del>` |
| 字号 | `<span … class="lake-fontsize-18">`（类名里的数字 = px） |
| 字体色 / 背景色 | `<span … style="color: #FF0000">` / `<span … style="background-color: #FFFF00">`（可嵌套，合并时后者覆盖） |
| 对齐 / 行高 | 写在**段落或列表项**上：`style="text-align: center"` / `class="lake-lineheight-2"` |
| 缩进（列表层级） | `<ul list="u…" data-lake-indent="1">`（层级在**列表容器**上；实时 DOM 里是项自身的 `ne-level`） |
| 图片/附件/视频/音频 | `<card type="inline" name="image\|file\|video\|audio" value="data:%7B%22src%22…">`（`src` 里是资源 URL，文件名用于在资源清单里取回真实资源） |
| 日期卡 | `<card type="inline" name="dateCard" value="data:%7B%22date%22%3A1789…%7D"></card>`（`date` 时间戳，可带 `time` / `reminderType`） |
| 表情卡 | `<card type="inline" name="unicodeEmoji" value="data:%7B%22emoji%22%3A%22%F0%9F%98%80%22%7D"></card>`（注意：当前小记工具条表情按钮插的是文本 `<span>😀</span>`，不产此卡；此分支覆盖旧/外部数据） |
| 状态标签卡 | `<card type="inline" name="label" value="data:%7B%22label%22%3A%22…%22%2C%22colorIndex%22%3A0%7D"></card>`（`label` 为实体化文本；`colorIndex` 0–5 六色；空 label 显示「设置状态」占位） |

（仍不覆盖：`materialLibrary`（素材库）、`toc`（大纲）——卡片预览里显示占位条。）

- **内核只读兜底触发规则（261227 更新）**：`parseQuickNotePreview` 产出任一 `unsupported`（含引用内递归；列表项/标题里拆出的卡同样判定）⇒ 整条小记改挂 Lake 只读视图。触发面只有两类：① 顶层块标签不在 `p/h1–h6/ul/ol/blockquote` 白名单（如 `table`、`pre`、`div`、`section`、`figure`、`ne-card-root`，以及任何未知块标签）；② 卡名不是 `hr`、`image/video/audio/file/localdoc`、`dateCard`、`unicodeEmoji`、`label`（task `li` 内的 `checkbox` 在列表解析时消费，不算 unsupported）。因此日历 `calendar`、表格、`codeblock`、`math`、分栏/折叠、第三方嵌入、画板/流程图/UML/思维导图/文本绘图、数据表 3 种、加密文本、文档引用、AI 助手、页签卡、书签/语雀内联卡、素材库、大纲等都会整条回退（部分内核内置卡按 `name` 或未知块标签两种形态出现）。白名单内的块/卡不会因为未知行内标签触发（`parsePreviewRuns` 透明跳过）；`blockquote.lake-alert` 高亮块仍走引用分支。**当前快路径不补表格/代码块（用户 261227 裁决：复杂先不动）；日历卡（含日程事件）仍走兜底。**
- **261227 行内叶卡实现**：`dateCard` / `unicodeEmoji` / `label` 解析为 `PreviewRun.card`（`PreviewInlineCard`），留在段落/标题/列表项的同一段 runs 中按序与文字混排，不再拆成兄弟块；`hasUnsupportedNodes` 不再为它们触发 Lake。渲染：`.quick-note-preview-date`（`CalendarDays` 图标 + 当年 `M月D日` / 跨年 `YYYY年M月D日`，支持 `time` 与 `reminderType` 的 `AlarmClock` 图标）、`.quick-note-preview-label[data-color]`（空 label 显示「设置状态」且 `is-empty` 降透明度 0.45；六色取自内核 label 调色板，令牌 `--lake-label-color{0..5}-{bg,text}` 落在桌面/移动 light·dark（桌面含 warm））；表情按文本原样渲染。**注意当前小记工具条表情插文本而不是 `unicodeEmoji` 卡**（`quickNoteToolbarWidgets.ts`），所以普通表情本来就走快路径；`unicodeEmoji` 支持只覆盖旧/外部数据中带 `emoji` 值的卡。护栏：`quickNotePreview.test.ts`（行内混排/列表项）、`quickNoteInlineCards.render.test.tsx`（3 例：三类卡、跨年/空标签、列表项）。`cssLayers.test.ts` 与 `mobileLayers.test.ts` 基线已按新增声明数同步。
- **261227 文字渐变色**：内核把渐变序列化成 `style="color: c1,c2"`（不是 CSS `linear-gradient` 函数）。`readSpanStyle` 按内核 `E6` 规则拆成 `run.color`（首色，兼降级色）+ `run.gradientEnd`（第二色）；支持 rgb()/rgba() 内含逗号，`var(` 开头不拆，内层普通颜色覆盖外层渐变时清掉第二色。渲染只在无 `background-color` / 下划线 / 删除线时按内核 CSS 设置 `background-image: linear-gradient(90deg, c1 0%, c2 100%)` + `background-clip:text` + `-webkit-text-fill-color:transparent`；有背景色/下划线/删除线时按内核 `:not(...)` 规则只显示首色，不再把逗号色值交给浏览器变成继承黑色。用户 261227 小记核对：`1232322` 为双色渐变；带绿色背景的 `代发打发打发` 在内核编辑态也只显示首色橙（内核 CSS 对 `ne-bg-color` 禁用渐变），预览已对齐；该小记 parser 无 `unsupported`、DOM 无内核挂载点（未触发 Lake 兜底）。护栏 `quickNotePreviewGradient.render.test.tsx`（3 例）+ `quickNotePreview.test.ts` 渐变/嵌套断言。
- **261227 内核只读兜底的失败出口**：`QuickNoteKernelPreview` 接受 `onError` 并传给 `useReadOnlyKernelViewer`；`QuickNotePreview` 在 onError 时切回快路径（经典=原 unsupported 片；槽位=占位文本）；`QuickNoteKernelErrorBoundary` 接住懒加载 chunk reject / 渲染期抛错并同样回退。失败状态随 `body`/`noteId` 重置；被 React 缓存的 chunk reject 需刷新页面。护栏 `quickNoteKernelFallbackError.render.test.tsx`（2 例）。

- **261218 方案 A：行内媒体卡也按序拆出（列表项/标题/引用）**。真实现场：待办 `<li>` 里「文字 + `<card image>`」，旧 `parseListItems` 只剥 checkbox 后整段 `parsePreviewRuns`（不拆 card）；`parsePreviewRuns` 的标签正则只看 `slice(lt, lt+400)` —— image 卡的 `data:` 开标签可达 711+ 字符 ⇒ 匹配失败、整段 `<card …>` 当文字落进 runs（超长链接）；短卡则静默丢。修：list item 用 `parts`（text runs + media/unsupported…，复用 `splitParagraphCards` + `parseCardNode`），`hasUnsupportedNodes` 递归 list parts；heading 也拆；`parsePreviewRuns` 改 `indexOf('>')` 找完整 tag，未闭合 `<card>` 残片丢弃。列表里的未知卡仍产 `unsupported` ⇒ 内核只读兜底。
- **预览槽位（移动端）**：`.quick-note-preview-image` 必须带 `height:auto`（HTML width/height 属性只是比例盒；CSS 只写 width:auto/max-width 会把小屏 height 钉在原值，object-fit:contain 上下大空白）。`QuickNotesVirtualList`：`items` 新数组会触发 `virtualizer.measure()` 把已测行高打回 168 估值，RO 不回未变行 ⇒ totalSize 偏小/错位/展开内容被裁；`measure()` 后 rAF 遍历 `elementsCache` 逐行 `measureElement`（TanStack 公共字段）。`QuickNotePreview` 展开态跳过 RO 复测（否则 `overflowing` 变 false→「收起」按钮消失）；F-H 高度动画本身不变。
- **编辑态待办**：`.app-shell .quick-note-editor .ne-checkbox.ne-checkbox-checked .ne-checkbox-inner` 在 kit 层改 border/background 为 `--lake-kernel-brand-green`（与预览一致），几何 16/1px/4px 保持内核；不动普通文档和 app 表单。

- **反向约束**：内核 note 版式工具条项若用 `note-image` / `notetaskList` 等**语雀私有图标**项，本地会渲染成空白
  （见 §5.11 三）；白名单里除 `note-file`（file 插件唯一工具项，自补 symbol）外全部用标准项。
- **展开（fullscreen）必须限定在我们的内容区**（260919 用户报「盖住红绿灯、顶栏也看不到、收起不了」）：
  内核 `.ne-ui-fullscreen{position:fixed;inset:0;z-index:1000}` 是"无外壳编辑器"口径 ⇒
  在小记面板里改成 `position:absolute; inset:0; z-index:30`（容器 `.quick-notes-pane` 加 `position:relative`），
  退出按钮 `.ne-ui-exit-fullscreen` 从 `fixed` 改为面板内 `absolute; top/right:6px`
  （与文档侧 `.ne-ui-max-view` 的适配同款，见 `src/styles/app/editor.css`）。
- **261013 实测修订：上面的 `absolute` 必须带 `!important`。** vendor `src/assets/lakex-doc.css` 的 `.ne-ui-fullscreen` 明确写了 `position:fixed!important`，普通层叠的 absolute 无效（真实 Electron 计算值仍 fixed，mount 顶部 0、退出按钮顶部 6）；`src/styles/app/quick-notes.css` 的现有桌面作用域就地改为 `position:absolute!important`，定位基准回到 `.quick-notes-pane`（窗口顶部 38，= topbar + 4px 拼接缝），底部仍贴面板。属于压过第三方 important 的必要例外，不改 vendor、不另加平台分支；普通小记与移动端不受影响。
- ⚠️ **小记编辑器必须 `disableVirtualRendering: true`**（260919 用户报「输入一个字整片空白 + 编辑态顶部大空白」）：
  虚拟渲染靠 `scrollNode` 量视口，小记没有 Lake 内部滚动容器、fallback 到 `.document-pane` 会量错 ⇒
  正文被替换成 `.ne-virtual-render-placeholder`（顶部被顶下 190px；一输入触发重渲染就整片变占位）。
  移动端早已为此置位（构建/设备口径见 `docs/MOBILE-OPS.md`）——**任何"非文档页里的 Lake 编辑器"都要记得关虚拟渲染**。

- `src/features/editor/lakeRuntime.ts`：`LakeEditorPrefs.quickNoteUi`（`"card" | "full"`）/ `QUICK_NOTE_TOOLBAR_ITEMS` /
  `DEFAULT_TOOLBAR_ITEMS` / mount 类名分支 / `customOptions` 的 note 三件套 / `ensureNoteFileIcon()`。
- `src/features/quickNotes/QuickNoteEditor.tsx`：`{ disableNativeToc:true, quickNoteUi: ui, disableVirtualRendering:true }`
  + 无条件 `setDocument` + **首次可见后才建实例**（`active` 闩，见 §5.12.1）。
- `src/components/app/QuickNotesWorkspace.tsx`：版式切换（`VIEW_KEY`）+ 列表索引 + 附件上传分流（`stageQuickNoteFile`）
  + 卡片交给 `QuickNotePreview`（自研只读渲染，零内核实例）+ 保存前 `hasPendingMediaCard()` 等待
  + 编辑器句柄按草稿 id 存（`draftEditorsRef`）。
- `src/features/quickNotes/quickNotePreviewParser.ts`（只读解析）+ `QuickNotePreview.tsx`（渲染）+ 同名测试（fixture 取自内核真实输出）。
- 护栏：`quickNoteNoteUi.test.ts` / `quickNotesView.test.ts`（源码级）、`electron/quickNotes.test.ts`（stageFile 往返）。
- 卡片预览 = **自研只读渲染器**（零内核实例）：按 `body` 解析白名单块（段落/标题/列表/待办/引用/分割线/
  行内格式/媒体卡），白名单外的块显示占位条。**不挂 viewer/viewer 的替代路线已被用户否掉**
  （每卡一实例 ≈ +5MB RSS，见 AGENTS §4；原 QUICK-NOTES-SPEC 已被 261024 方案 B / 261105 标签库取代）；
  因此「预览显示不了的格式」必须同时从**工具栏**与**「+」面板**收掉（`filterQuickNoteInsert`），
  卡片注册保持全量（§5.8：不能摘，否则老内容里的表/自定义卡一编辑就被内核丢弃）。

**证据（复查方法）**

```bash
cd vendor/lakex-doc-react/src/components/lakex
python3 -  # 搜 uiSwitch / EDITOR_CLASSNAME / 'ne-note-ui' / initFlowButton / enterFullscreen 附近
rg -o --text "ne-doc-note-editor[^{]*\{" ../assets/lakex-doc.css | head
```

实机：小记卡 DOM = `mount.ne-doc-note-editor.lakex-note-editor` > `.ne-editor.ne-note-ui`；
note 工具条 `data-toolbar-name="note"`（2 项），default 工具条 `display:none`；
点展开后 mount 加 `.ne-ui-fullscreen`、`.ne-editor` 摘掉 `ne-note-ui`、工具栏切回 default（27 钮）、
右上角出现 `.ne-ui-exit-fullscreen`（42×42，fixed）。

---

### 5.12 小记二审（260920）实测出的三个内核行为坑

> 起因：用户报「列表页**第一次**打开小记，右侧编辑区左右宽度不适配（换一条小记就正常）」。
> 三条都是"只看源码看不出来、必须实测"的结论，改动前务必先读。

**1) 工具条溢出布局**只在**实例创建时算一次**，之后不随容器宽度重算。**
实测（本机 1413px 窗口、列表视图右侧 1015px）：实例若在 **0 宽**容器里创建，
`.ne-ui-toolbar` 的 `scrollWidth=1064 > clientWidth=961`、`.ne-editor` 横向溢出 76px
（工具条右端被裁、正文区可横向滚动）；容器随后变成 1015px 也不重算，派发 `window resize` 同样不重算，
只有**换一条小记（= 重建实例）**才正常。
⇒ **绝不要在隐藏容器里创建 Lake 实例**。本项目 App 的 keep-alive 视图正是 `display:none`
（`.workspace-view--hidden`，小记工作区在应用启动时就已经挂载、宽度 0），
所以 `QuickNoteEditor` 用 `active`（一路来自 `App.tsx` 的 `visible={desktopWorkspace === "quick-notes"}`）
闩到**首次可见之后**才建实例；并且**一旦建过就不再销毁**（卸载会用陈旧的 `initialBody` 重建 ⇒ 丢正在写的正文）。
判据（复查脚本）：`document.querySelector(".ne-editor").scrollWidth === clientWidth`
且 `.ne-ui-toolbar` 的 `clientWidth === scrollWidth`；任一不等 = 曾在错误宽度下创建过。

**2) 媒体卡 value 的字段名按卡类型不同**（真实 `.qnote` 采样，9 张卡实测）：

| 卡 | 资源 URL 字段 | 展示名字段 |
| --- | --- | --- |
| `image`（行内） | `src` | 无（`name` 也是磁盘名） |
| `file`（行内附件） | `src` | `name`（"报告.pdf"） |
| `video`（块卡） | **`url`** | `name` |
| `audio`（行内） | **`audioId`**（= canonical URL） | `fileName` |

只读 `src` ⇒ 视频/音频卡解析不出文件名 ⇒ 卡片预览一律显示「附件（资源缺失）」（二审现场：一条小记 9 个资源只有 1 个能显示）。
另外 `width/height`：图片才有，附件/视频/音频恒为 `null`（`validateQuickNoteImage` 已按此校验）。

**3) 行内媒体卡是插进「当前段落」的**：「先打字、再点图片/附件」产出的正文形如
`<p><span>文字</span><card type="inline" name="image" …></card><card type="inline" name="file" …></card></p>`；
多张卡也可能落在同一个 `<p>` 里。⇒ 解析段落时**不能**假设"段落里只有一张卡"
（旧实现这么假设，混排段落的卡片会被整段静默丢掉；现改为按卡切分、文字与媒体各自成节点）。

**4) 「附件」按类型成卡要**每个编辑器实例**自己装路由**（260920 用户报「插入附件 mp4 没转视频卡」）：
内核「附件」路径的原始调用是 `execCommand("insertFiles", files, {from:"ui", category:"file"})` ⇒ 一律产出 file 卡
（图片/音频/视频都落成附件条），而原生卡片才内嵌播放/显示。按类型改写 category 的路由在
`src/features/editor/mediaCardRouting.ts`（听 `editing.on("beforeExecCommand")`，改 `args` 或按连续类型段重发），
**仓库里文档侧（`EditorTab`）与移动端各自装了它，小记这套新编辑器当时漏挂** ⇒ 小记里 mp4 永远是附件条、
但卡片预览（按 MIME 渲染）却是可播放的视频 ⇒ 两边观感不一致。修法：`QuickNoteEditor` 里同样
`const detach = installMediaCardCategoryRouter(editor)` 并在卸载时 `detach()`。
实测（小记编辑器内直接 `insertFiles(...,{from:"ui",category:"file"})`）：mp4→`video` 卡、mp3→`audio` 卡、
png→`image` 卡、pdf→仍是 `file` 卡，全部符合预期。

**5) 工具条的「…」溢出菜单没有独立内容**：它是 `ne-ui-toolbar-more-button` 打开的浮层，
`content: this.props.widgets`（bundle 实测）⇒ **装的就是同一批工具项**。所以"收工具栏入口"只要收
`toolbar.agentConfig.*.items`，溢出里自然一起消失（小记因此再去掉 `toc` / `materialLibrary` 两个会插入
预览还原不了内容的入口）。

**6) 卡片里的「展开」定位基准 = 最近的定位祖先**：`.ne-ui-fullscreen` 是 `position:absolute; inset:0`，
而分块视图的卡片 `.quick-note-entry` 是 `position:relative` ⇒ 展开只覆盖**卡片那一小块**（实测 793×274），
工具条被挤成溢出、正文区不够高，页脚动作行还压在正文上（用户 260920 截图 3）。
修法：展开期间让卡片退出定位上下文（`.quick-note-entry.editing:has(.ne-ui-fullscreen){position:static}`）⇒
展开层与页脚都落到 `.quick-notes-pane`，与左侧写作卡展开的观感一致（整面板编辑器 + 右下角动作行 + 右上角收起）。

**7) ⚠️ 实例销毁后热键查表会炸整棵工具条**（260920 实测，用户报「点保存反复闪、保存/取消都点不动」）：
内核 hotkey 插件的 `destroy()` 会 **`delete this._named`**（bundle line ~154560），而工具条每个按钮渲染时都要
`getTooltip → renderer.getHotKeyByName(name) → this._named[name]`（line ~112132 / 154613）⇒ **销毁之后再渲染一次**
就抛 `TypeError: Cannot read properties of undefined (reading 'undo'/'slash'/'hr'/…)`。
这是 **React 渲染期抛错**：整棵工具条（进而整个小记面板）崩掉并不断重试 ⇒ 用户看到面板**反复闪烁**、
而且 `hasExtendMethod("getHotKeyByName")` 仍为 true（插件先于 hub 销毁），所以每次渲染都会再抛。
现象特征：控制台/日志里出现**一串**（每个工具项一条）同名错误，而不是一条。
复现：列表视图里连续「保存 → 取消 → 换条目」（本会话实测 12 秒内 20+ 条，脚本化复现一次 41 条）。
**修法**（`src/features/editor/lakeRuntime.ts` 的 `hardenDestroyedHotKeyLookup`，对每个实例生效、对健康实例透明）：

```ts
const r = editor.renderer;
const orig = r.getHotKeyByName;
r.getHotKeyByName = function (name) { try { return orig.call(this, name) ?? null; } catch { return null; } };
```

⇒ 迟到的渲染只丢一个快捷键提示，不再炸 UI（实测同一压力脚本错误数 41 → **0**，分块视图 4 轮编辑/展开/保存/取消同样 0）。
**任何"销毁旧实例 + 立刻重建新实例"的编辑器生命周期都有这个风险**（小记切草稿、换条目、保存后重建都算），
所以补丁挂在 `createLakeDocument`（文档与小记共用）而不是只挂小记。

**8) ⚠️⚠️ 展开层的定位基准会被**任意祖先的 `transform` 悄悄改掉**（260920 最终定位的真凶）：
`.ne-ui-fullscreen` 是 `position:absolute; inset:0`，按**最近的定位祖先**定位；而 CSS 规范里
**`transform`（以及 `filter`/`perspective`/`contain:paint`/`will-change:transform`）会让元素成为
绝对定位后代的定位基准** —— 即使它是 `position:static`。
我们的卡片有一条「按压缩放」反馈（`src/styles/quick-notes.css` 的 `.quick-note-entry:active{transform:scale(.98)}`）
⇒ **鼠标一按下**，卡片瞬间变成展开层的定位基准 ⇒ 展开层高度 810 → 约 220（塌回卡片那一小块）、
鼠标下的「保存/取消」跟着跑掉 ⇒ **真鼠标点击完全没反应**（mousedown 落在按钮上、mouseup 时同一点已经是卡片，
`click` 派发到共同祖先，按钮的 onClick 永不触发），而且伴随**面板一闪一闪**（按压缩放来回切换）。
⚠️ 迷惑点：**合成 `element.click()` 绕过命中测试，所以脚本/自动化测着是"好的"** —— 这类问题必须用
**真鼠标事件**验证（CDP `Input.dispatchMouseEvent` 或人手点）。
修法：编辑态卡片禁止按压缩放（`.quick-note-entry.editing, .quick-note-entry.editing:active { transform: none }`）。
排查口径：任何"挂在内核展开层/绝对定位层旁边的自定义 UI 点不动"，先量**祖先的 computed transform**
（`getComputedStyle(el).transform !== "none"`）+ 对比 `mousedown`/`mouseup` 两帧的 `elementFromPoint`。

**9) 媒体卡是"两阶段"的：先 `status:"pending"` + `url:null`，上传完成后才回填 `url`**（260919/260920 实测）。
⇒ 保存策略要和大盘对齐：**文档侧（`useWorkspaceState`/`EditorTab`）对 pending 卡不做任何等待/拒绝**，正文原样存下；
小记同理 —— 只有"本会话真的在传"才等（15s 上限 + 刚传完 2s 内的 1.2s 收尾窗口），
**上次会话中断留下的死卡**（无上传在传）直接照存 + 提示，绝不把编辑器锁死。
死卡的判据：正文里能搜到 `%22status%22%3A%22pending%22` / `"status":"pending"`（或 uploading）而本次会话没有上传在进行。

```bash
# 复查：直接读某条小记的正文/资源清单（dev 库）
cd ~/Library/Application\ Support/lakex-local-notes-dev/workspace-default/quick-notes
python3 - <<'PY'
import json,re,urllib.parse
d=json.load(open('items/<id>.qnote'))
for m in re.finditer(r'<card\b[^>]*>', d['body']):
    tag=m.group(0); raw=re.search(r'value="([^"]*)"',tag).group(1)
    print(re.search(r'name="([^"]*)"',tag).group(1), json.loads(urllib.parse.unquote(raw[5:])))
PY
```

**10) 内核没有"不建实例就把文本转成 Lake 正文"的能力**（260920，小记轻量框选型核实）：
官方两条路都依赖实例 —— `setDocument('text/markdown'|'text/plain'|…)` 需要**编辑器实例**
（`yuque-developer-docs/docs/07 - API与事件`）；`markdownStream`（`markdownDataSource` 插件）需要先创建
**阅读器实例**（官方 `docs/09 - markdown流展示`：*"在完成阅读器的创建之后"*）。
⇒ 没有内核实例的写入者（移动端轻量速记框、主进程）**无法让内核产出正文**，只能走
`src/core/lakeDocForm.ts` 的**卡片容器**单一来源（`quickNoteBodyFromTextAndImages` 即此），**绝不自造裸标签媒体**。

### 5.14 图片浮动工具栏：云端结构 / 图标 / 子菜单（260924 浏览器实拍 + 仓库源码核对）

> 结论先行：**云端图片工具栏是 `.ne-card-toolbar` 一族（不是文字栏的 `.ne-ui-toolbar`）**，而且它的
> 结构类、图标、文案**大部分本来就在我们 vendored 包里**；只有 2 个图标本地没有、只能从云端运行时抓。

**1) 结构 / 顺序（云端实拍 DOM，2026-09-24）**
```
.ne-card-toolbar
  .ne-card-toolbar-item                          纯图标（旋转 / 裁剪）
  .ne-card-toolbar-dropdown-item[-has-title]     图标（+文字），可下拉（宽高 / 链接 / 边距）
  .ne-card-toolbar-select-item[-has-title]       图标（+文字）+ .ne-card-toolbar-arrow-down-icon（对齐 / 样式 / 批量）
  .ne-ui-card-toolbar-divider                    1×16 分隔线
顺序：旋转 · 裁剪 · 宽高 | 链接 · 描述 | 对齐 · 样式 · 边距 · 批量
```
- 样式**全在内核 CSS** `vendor/lakex-doc-react/src/assets/lakex-doc.css`（`grep -c ne-card-toolbar` = **76**）：
  容器 `inline-flex; padding:6px 12px; radius:4`；`-item` 28×28 + `margin-right:4`；`-dropdown-item` 28×28/padding 5；
  `-select-item` 38×28；`-has-title` = `width:auto; line-height:28` + `span{margin-left:4}`；`input` 宽 54。
- 下拉箭头 = `.ne-card-toolbar-arrow-down-icon`，背景图是远程 svg `…/d5fce5b0-cd60-43b0-a351-9463486be4d2.svg`
  （**本地已镜像**：`public/vendor/cdn/zos/bmw-prod/d5fce5b0-….svg`）。

**2) 图标（`vendor/lakex-doc-react/src/components/lakex/icon.tsx`，13 个本地 `ne-*` symbol）**
- **本地已有**：`ne-t-image-crop / -rotation / -size / -title / -style / -reset`、`ne-t-link`、`ne-t-batch-apply`、
  `ne-check`、`ne-o-unlink`、`ne-o-visit-link`、`ne-card-tb-card-view / -title-view`。
- **本地没有、只能从云端运行时抓**（精确 `<symbol>` 路径已落地 `src/features/editor/selectionToolbar/imageIcons.tsx`）：
  **`ne-t-alignment-center`（对齐）** 与 **`ne-c-tb-spacing`（边距）**。抓法：浏览器 → 语雀编辑态 → 选中图片 →
  `browser_inspect html` → 页面内联 sprite 里的 `<symbol id="ne-…">`（viewBox 有 256 与 14 两种）。

**3) wrapper 里另有一套自研实现（走了我们不走的路径）**
- `vendor/lakex-doc-react/src/components/plugin/imageToolbar/ImageToolbar.tsx`(30KB) + `ImageToolbar.css`(8.6KB)：
  自带 `.ne-image-toolbar` 类 + **硬编码色**（`#ffffff/#e5e6eb`），含宽高（百分比）/样式/链接弹层；文案在
  `components/plugin/i18n.ts`（`image.size.title=宽高`、`image.link.placeholder=请输入网址`…）。
- 它**只被 vendor 的 `LakexEditor` 引用**；我们应用直接 `Doc.createOpenEditor`（`lakeRuntime.ts:105/977`）⇒ 从不运行（261029 bundle 复核：其 i18n 串 `image.size.title` / `image.link.placeholder` 在 `dist` 与 `dist-mobile` 的 **JS 里 0 命中**，`ne-image-toolbar` 只在 CSS 命中 —— **CSS 在 ≠ 组件在**，库构建会把全部组件 CSS 抽进 `style.css`）。
  **教训**：vendor 组件可能挂在「不用的入口」上 —— 按能力找，不要按调用栈找。

**4) 子菜单内容（云端实拍，260924）**
- 宽高：`宽 [600]` `高 [450]` + 百分比 `25% / 50% / 75% / 100%`（档位高亮）。
- 链接：输入框占位「请输入网址」+ ☐「在当前页面打开」（勾选 ⇒ `linkTarget:""` 本页打开）。
- 对齐：左对齐 / 居中对齐（✓）/ 右对齐，**每项带对齐图标**。
- 样式：无样式（✓）/ 图片描边 / 图片阴影。
- 边距：「为图片添加上边距」/「为图片添加下边距」两个**开关**。
- 批量应用：同步图片样式到全文 / 同步图片宽度到全文。
- **描述：没有弹窗** —— 直接在图片下方出现内联编辑框（内核 `.ne-image-title` 里的 `.ne-image-title-content`，空时显示占位「添加图片描述」）。

**5) 两个易错的语义（别用自造字段）**
- **对齐是块级属性**：`alignment` 命令 → 块上 `ne-alignment`（CSS `[ne-alignment='center']{text-align:center;justify-content:center}`）；
  `cardValue` **没有** `alignment` 字段（曾误写进 `cardValue.style`，与「样式」互相覆盖）。
- **边距是 card spacing**：`cardValue.__spacing` ∈ `both/top/bottom`（cardData `setCardSpacing`，值枚举 TOP/BOTTOM/BOTH）；
  `updateImageData({margin})` **内核不认**（曾用错字段）。

**6) 图片卡右上角内层「复制」按钮：写内核私有 `ne-clipboard`，必须改接我们的入口（260924 实测）**
- **DOM**：`.ne-image-wrap > .ne-ui-image-inner-button-wrap > button.ne-ui-image-inner-button`，图标 `div.ne-icon-action-copy` / `.ne-icon-action-delete`；
  小图（显示宽或高 ≤46）合成「更多」菜单 `.ne-ui-image-inner-menu`（antd portal 到 body），菜单项复用同一图标。
- **按钮动作**（bundle 152968 `ef2.copy.execute`）：`range.selectNode(cardRootNode.parentNode); editor.execCommand('copy', range)`；
  clipboard 插件命令表 `pluginName:'clipboard', command:{copy:'copy',cut:'cut',paste:'paste'}`（bundle 78175）。
- **实测结果**：剪贴板只得到 `text/html` = `<meta charset=utf-8><ne-clipboard data="<percent-encoded fragment>">`，
  图片在片段里是 `"src":"http://127.0.0.1:<port>/…webp"`（canonical URL）⇒ **粘到外部应用（微信/Word/浏览器）拿不到图片**
  （内核仍提示「复制成功」）；我们的 `copyRichSelection` 捕获处理器在这条路径上不生效（内核不把 DOM 选区设成该 range）。
- **修法（应用侧，不改内核；AGENTS §3 #18）**：`src/features/editor/imageCopyBridge.ts` —— 接管**两条**路径，均改调 `native.copyAssetImage`
  （与右键「复制图片」同路；webp/avif 会转 PNG）：① document **捕获阶段** click 命中 `.ne-icon-action-copy` 时 `stopPropagation` 阻止内核 onClick；
  ② **捕获阶段 keydown** 命中 mod+C（⌘C / Ctrl+C）且**无文字选区**时 `preventDefault + stopPropagation`，拦截内核键盘复制。
  实测两条路径剪贴板都由 `ne-clipboard` 变成 `image/png`；**文字选区 / 外链 / data URL 图不接管**、交回内核（指针落回正文会清除「当前图片卡」）。
- ⚠️ 该 bridge 只装在**桌面入口** `src/main.tsx`（移动端未装，移动端是另一套复制链路）。
- **小记图卡（261218 修）**：小记已存 URL 是 `/quick-notes/{uuid}/{file}`、编辑中新图是 `/quick-notes/staging/{draftId}/{file}`；旧 `parseAssetRef` 的 UUID 正则把前缀丢掉 ⇒ `copy_asset_image` 去 `note-assets/<uuid>/` 找文件，报「附件文件不存在」。现在 `parseAssetRef` 委托 `core/assetUrl.parseLocalAssetUrl`，`assetIpcSpace(ref)` 映射为 `quickNotes` / `quickNotesStaging`；`copy_asset_image` 第 3 参 `space`，`copy_asset_path` / `show_attachment_in_folder` / `open_attachment` / `save_asset_as` 同口径支持 staging。`QuickNoteEditor` 桌面还复用 `useEditorContextMenu`（CardContextMenu / TextContextMenu，与 EditorTab 同一份）；`floatingToolbar` 暂未接（AI 资产引用仍写死 note-assets）。

### 5.15 粘贴内容的样式处理：内核会剥离字体族（260924 实测）

> **结论：内核在粘贴/解析 HTML 时就把 `font-family` 全部剥掉**（解析 → DOM → 落盘三处都没有字体族）⇒ 我们的 MiSans
> （CSS 令牌 `--lake-font-family`）不会被外部字体污染，**应用层无需做任何适配**。

实测方式：在**一次性临时笔记**里合成 `paste` 事件，注入带各种字体写法的 HTML，再读渲染 DOM 的 `getComputedStyle` 与落盘的 `.lake`（验完即 purge）。
- **保留**：`font-size` → `class="lake-fontsize-N"`（N = px×0.75，pt 口径）；`color` / `background-color` → `<span style="color:…; background-color:…">`；加粗/斜体/下划线/删除线/链接等 mark。
- **剥离**：`style="font-family:…"`（含 `!important` / `inherit`）、`font:` 简写、`<font face="…">`、Word 的 `mso-fareast-font-family` / `mso-bidi-font-family`、`<style>` 块、外部 `class` 名 —— 渲染后 `fontFamily` 恒为 `MiSans…`，落盘 `.lake` 里 `font-family|font:|mso-|<foreign font name>` **0 命中**。
- **机制**：内联样式经内核样式映射器 `Bn`（bundle 95165）转换，仅 `background-color`/`font-size`/`text-decoration` 有专门映射，其余落通用分支；`font-family` 不在模型支持集、**不会写回**（`ne-text` 的 `style` 只剩 color/bg）。
- **取舍**：这是对的 —— 字体应来自主题（我们 = `--lake-font-family` 令牌），内容只承载字号/颜色等语义。**不要**为"让粘贴匹配当前格式"再加
  `font-family: var(--lake-font-family) !important` 之类覆盖：会压掉代码块等合法的等宽字体，且属过度设计（AGENTS §3 #17）。

---

### 5.53 图片上传任务的生命周期与扩展点契约（261114 正式数据【IO】现场 + 隔离实例实测）

**症状**：粘贴整页网页后，某张远程图最终显示「图片上传失败」，但 `note-assets/<noteId>/` 里文件完整（字节数/尺寸正确，登记为 orphan）；重新打开文档仍是 error。

**内核事实（读 `lakex.js` + 隔离实例实测）**：

1. `image` 插件解析 HTML/卡片时用 `option.image.createUploadTask(type, data, …)` 建任务，并把 `task.id` 写进卡片 `taskId`；`uploadManager` 随后调 `task.run()`。任务对象必须同时实现 WY 同款接口：`id / run() / getStatus() / on / off / destroy / getResourceURL / abort / isPending / isRunning / isSuccess / isError / isAborted / isTimeout / isCompleted`。**缺 `off` 会在卡片 render 里 assert（`bind-event-for-react-component.ts:23`），缺 `isError` 等会 TypeError。**
2. **扩展点优先级**：`createUploadPromise` 优先于 `createUploadTask`（`lakex.js` 153296 附近：`if (a) return new ef6(a, e, t)`）。vendor 默认 `image` 配置合并进来时带一个**直通 URL 的 `createUploadPromise` 桩**（`type==="url"` ⇒ `{url: data, size: 0, filename: "image.png"}`）⇒ 只加 `createUploadTask` 不置 `createUploadPromise: undefined`，远程图会变成「src=原 URL / size 0 / status done」的**假成功卡**，根本不会下载（实测踩到）。
3. 卡片进入上传中时，pre-reader 会 `delete card.src`、置 `status=UPLOADING`、写 `clientId=kernel.id`；**原 URL 不落正文**。
4. 编辑器实例重建后，新实例对 `status=UPLOADING` 且带 `taskId/clientId` 的卡建 **virtual task**（`W0`）；若没有 alive checker，约 3×1s 后 `emit("timeout")` ⇒ image 卡 `_handleUploadError("failed to upload")`，而 `setUploadError(e)` 取的是 `e?.message`（字符串没有 `.message`）⇒ 卡片落成 `status:"error", errorMessage:"unknown error", src:""`。此时旧实例的上传 Promise 若稍后成功，回调只属于旧卡/旧实例，正文不会更新 ⇒ 字节留在 note-assets 成为 orphan，UI 永久失败。
5. 因此宿主必须在**应用层**接管远程图片上传：任务对象自持（编辑器销毁后仍跑完）、taskId 可持久化（localStorage 日志）、打开文档时按 taskId 回填正文、晚到结果触发一次重建。实现 = `src/features/editor/imageUploadTask.ts` + `uploadJournal.ts` + `uploadCardRepair.ts`（契约/红线见 AGENTS §4「图片上传可恢复」）。
6. **上传线程并发固定 5（261114 实测补记）**：内核 upload thread 默认 `{ parallel: 5 }`（`lakex.js` 111252 / `dist/index.es.js` 84908，插件 `new WZ()` 不传 options ⇒ 改不了）。`addTask` 只入队并 `setTimeout(_checkFinish, 100)`（111325-111335），`_checkFinish` 每次只启动一个、纯完成驱动（111337-111344）⇒ 粘贴 N 张图的墙钟 ≈ `ceil(N/5) × 单张下载耗时`，慢图会占住槽位堵住队尾。**结论：客户端的下载并发要自己管**——`imageUploadTask` 现在在**构造时**就把 URL 图丢进自管预取池（8 并发、同 note 同 URL 去重），内核的 5 个槽位只决定「卡片何时翻成成功」，不再决定「字节何时开始下载」。

**复验脚本（本地）**：隔离 `LAKE_USER_DATA` + `LAKE_RENDERER=scheme` 起 Electron（CDP 9222）；合成 paste HTML 含远程图 → 校验 localStorage 日志 done + DOM `img.ne-image` 为本地资产；再离线把正文卡改为 `src:""/status:error/errorMessage:"unknown error"`（保留 taskId）→ 重启 → 打开文档应自动回填并保存；把日志改成 pending + 卡片同 taskId → 重启 → 自动重下并回填。

### 5.54 Yuque 书签卡（bookmarkInline / bookmark）导入 + 卡片工具条（261114 实测）

**症状**：① 从语雀复制整篇文档粘贴，行内链接卡只剩**普通文本**（`ne-link`，无图标/卡片外观）；② 卡片拿到手后**没有菜单**，无法像语雀那样「转为链接/标题/卡片」；③ 块级链接卡（语雀里展开的卡片）粘贴后也退化。

**根因（bundle grep + 隔离实例 CDP 实测）**：
1. 语雀剪贴板 `ne-clipboard` 的链接卡节点带 `{ mode:'title'|'card', src, text, detail }`。内核 bookmark 插件在 `afterInit` 只给 **lake 格式**注册读取器（`registerLakeCardReader('bookmarkInline', new GN())` / `('bookmarklink', new GC())`）；**INode 格式**（粘贴走的 `C$` 服务）只有 `yuqueInline` 有效读取器（`Gj`/`GF`，`bookmark.recognizeYuque && 无 yuque 插件` 时注册），而 `bookmark`/`bookmarkInline` 两个 INode 读取器 `Gh`/`Gv` 是**空实现**（继承 `_D.read` 恒 true）⇒ 卡被吞掉，落到兜底/链接文本。
2. **卡工具条**：内核 v1.99.0 的 bookmark 卡没实现原生 `getCardToolbarConfig`（`lakex.js:69407` 仅当非 null 才初始化 hover 工具条）；vendored 包装层为此自实现了 `BookmarkToolbar`（转链接/标题/卡片/打开/编辑），但它只挂在 `LakexEditor` 组件里——**我们直接 `Doc.createOpenEditor`，包装层不运行** ⇒ 卡永远没有菜单。
3. 261112 曾因「卡是死卡」加了 `installBookmarkCardDegrade`：粘贴后把所有 bookmark 卡 `cardToLink` 降级成普通链接（commit 126e906f）。这正是「导入后只剩链接文本」的直接原因。

**修法（261114，应用层 + vendor 最小补丁）**：
- **导入**：`lakeRuntime` 的 `bookmark` 配置 `recognizeYuque: true`；粘贴预处理 `clipboardHtml.normalizeYuqueClipboardCards`（挂在 `upgradePastedHtml`）把可确定的 `bookmarkInline`（mode=title+src）改名为 `yuqueInline`；块级/行内 `bookmark`/`bookmarkInline` 的 INode 读取器在 vendor 侧补上（`page` 见下一行，`Gh`/`Gv` 的 `read` 按 lake 读取器同口径 `createCard(..., GA.fromLake(value, {type}))`）。
- **卡工具条**：vendor 包装层导出 `BookmarkToolbar`（`src/index.ts`），宿主 `EditorTab` / `LakeEditor` 各自挂载（`containerRef` + 编辑器实例 + `useKernelDarkTheme()` 的 dark）。
- **撤销降级**：删除 `installBookmarkCardDegrade` 的安装/清理（保留同文件的热键兜底 `hardenDestroyedHotKeyLookup`）。

**实测（隔离实例 + 真实语雀【IO】剪贴板 / 合成块卡）**：
- 行内卡：正文 `<card type="inline" name="bookmarkInline" value="data:...">`；DOM `ne-card[data-card-name="bookmarkInline"][data-card-type="inline"]` + `ne-card-bookmark-title-view`。
- 块卡：`ne-card[data-card-name="bookmark"][data-card-type="block"]` + `ne-card-bookmark-card-view`（缩略图/标题/描述/站点），与语雀展开态一致。
- 工具条（trusted hover/click 后出现在卡上方）：行内卡 = 转为链接 / 卡片 / 打开链接 / 编辑链接；块卡 = 转为链接 / 标题 / 打开链接 / 编辑链接。点「转为链接」→ 卡消失、`ne-link` 出现；点「标题」→ block 卡变 inline 卡（实测 block 0 / inline 1）。
- 工具条图标：组件原用 `ne-t-link`/`ne-o-visit-link`，本应用图标 sprite 里没有 ⇒ 改成存在的 `icon-editor-link`/`icon-o-visit-link`（`icon-tb-card-view`/`icon-tb-title-view`/`icon-o-edit` 本来就有）。

**已知限制 / 注意**：① 链接→卡片方向依赖内核 link toolbar 的扩展按钮（`bookmark` 插件 `_extendLinkHandler`），本应用未逐一验收；卡→链接/标题/卡片三个方向已验收。② 没有 `detail` 的卡（手输 URL 新建）用 `fetchDetailHandler` 兜底成「标题=URL」的最小 detail，工具条仍可用。③ 护栏：`src/features/editor/bookmarkCardToolbar.test.ts`（两个宿主都挂载工具条、无降级、vendor 导出 + `Gh/Gv` 读取器仍在）、`clipboardHtml.test.ts`（卡片改名/不误伤）。

---
## 6. 使用守则（所有会话遵守）

1. **动手前查**：改 `src/features/editor/**`、移动端 `src/mobile/editor/**`、或涉及编辑器内核行为前，先读 §2/§4/§5。
2. **报错先查表**：lakex 抛错 / 命令 no-op / DOM 不符 → 先查 §5；查不到再做新定位。
3. **新观测必须回填**（防止知识再次散落）：定位到新行为后，按 §6.5 的流程更新本文件对应小节，并在可写会话补 `lakex-contract.d.ts` 的类型；回填时写证据（bundle 位置/断言串/复现步骤）。
4. **反编译定位的标准姿势**（PROGRESS 方法论）：CDP/页面内实测复现 → 在 `vendor/lakex-doc-react/src/components/lakex/lakex.js`（内核 ESM 转换产物，类名/路径/文案可搜；`doc.umd.js` 为原始 UMD）用字符串 grep 定位→ 对照断言里的源码路径 → 得出结论再改代码。
5. **不要做**：不要给 vendor 内核打补丁（除既有最小 hack 模式，且需注释 + 记录）；不要复制大段 bundle 源码进仓库；不要在本文件写易过期事实（版本号/计数/分支放 HANDOFF §0）。
6. **资料检索顺序（260916 用户立规，与 AGENTS §2 一致）**：涉及调用内核 API/配置项/命令时按三级走 ——
   ① **官方出处**：语雀开发者文档本地副本（仓外，形如 `<repo>/../yuque-developer-docs/`）（语雀开发者文档本地副本：`65 - 大纲（toc)`、
   `47 - 通用配置`、`07 - API与事件`、`08 - 命令列表` 等）**先确认官方有没有该能力及其语义，官方有就用官方途径**；
   ② **本文件**（已核实契约 + 实测坑，新观测必须回填）；
   ③ **源码字典对照** `lake-editor-main/`（VSCode yuque-editor 插件）、`lake-main/`（开源 lakelib，仅机制字典、
   序列化方言已分叉勿套用）。最终仲裁 = vendor bundle `vendor/lakex-doc-react/src/components/lakex/lakex.js` + 运行时实测。

---

## 7. 待落地任务与关联实验

- **任务 T1（待办，HANDOFF §3）**：新增 `src/features/editor/lakex-contract.d.ts`（§4 清单），替换 lakeRuntime 等处的 `as any`，纯类型改动 + 门禁全绿。
- **实验 E1/E2（换核决策前置）**：真实 .lake ↔ lakelib 双向解析；lakelib 大文档渲染。详见工作区根 `lake-kernel-swap-analysis-260908.md` §9。
- 本文件由 260908 只读评估生成；落地/回填后在此追加更新日志（一行一条，勿删历史）。
- 2026-09-11：新增 §5.1（原生编辑 TOC 侧栏填充时序：空 toc 创建 + 1s 节流 + 直接 `_tocSidebar.update` 绕过节流），§4.2/§5 表补对应条目。来源：HANDOFF §2.15–2.16、lakeRuntime.ts `refreshTocSidebar`/`findNativeTocSidebar`。
- 2026-09-16：§5.1 修订「点击定位」为 `allowModifyHash` 真相（内核 TOC 点击会写 `location.hash` → 触发锚点导航滚 html，导致整壳上移；修法 = 关 `allowModifyHash` + 锁 `html,body` overflow），补「`toc` option 是扁平 schema」；新增 §5.4（阅读态 Viewer 大纲：另一套类名/挂载时机、官方 `toc.getContainer` 与 `boundaryTopOffset`、点击跳转链路）与 §5.5（编辑态↔阅读态渲染模型差异、节点锚点恢复位置、窗口后台不渲染的 CDP 陷阱）；§6.6 更新为三级资料检索顺序（用户立规）。来源：260916 会话核实的 bundle 行号与 CDP 实测。
- 2026-09-17：新增 §5.8（块级编辑：能力在 wrapper 层而非内核；动作→实现路径映射；`utils/blockDoc` 整篇 JSON 读改写的实测破坏 —— 正文 6032B→12288B、思维导图卡载荷 634B→8859B、未注册卡被整张抹掉；「转化为」各目标的原生命令实测表与代码块缺口；`editor.execCommand` 与 `renderer.execCommand` 在 indent/outdent 上的差异；`breakLine` 实现「在下方添加」而官方 `insertAtSelection` 实测无效；未注册遗留卡在任何一次保存后丢失）。来源：260917 会话在副本上的实测（`scripts/e2e-block-menu-smoke.mjs`）+ `yuque-developer-docs` 命令列表三级检索。
- 2026-09-17（复核）：新增 **§5.8.1** —— **更正**「`insertAtSelection` 实测无效」为**有效**（`readData`→`insertINode`；折叠=插入、非折叠=替换、失败返回 `null`）；确认它是「插入带内容容器」的正规通道（内核自动补 `alertHole`/`containerHole`），配 `getNodeContent` 可一次性把段落替换成含原文的 alert/columns/collapse；命令级仍无转换命令（`quote` 是唯一 wrap）；代码块可用 markdown 围栏或 `insertCard`+`setCardValue` 写入；补规范 lake markup、`queryCommandEnabled` 不可靠、147 命令注册表、原生 `moveCard/moveCollapse/moveColumns/...` 的存在。来源：`docs/LAKEX-CONTRACT.md`（副本 CDP 实测 + bundle 源码）。
- 2026-09-17（命令清单）：新增 **§5.9** —— 用 balanced-brace 解析 bundle 的 `kO({pluginName, command})`，落地**完整命令注册表 = 43 插件 / 147 条 kO 命令 + 4 条命令式（alert 族）= 151**；给出「块编辑命令 → 我们现状」（已用 / 未用 / 内核无对应）与三条候选原生化改造；澄清 `ISelectionHelperService` 是**工具栏注册服务、不是块选择 API**；记录多块选择 = DOM Range + `blockSelectionChange`/`unblockSelectionChange`，**内核无批量转化命令**。来源：`vendor/lakex-doc-react/src/components/lakex/lakex.js` 静态解析（脚本随 §5.9）。
- 2026-09-19：新增 **§5.10**（浮动工具栏：内核 miniToolbar 只覆盖卡片/容器，无文本选区浮栏；`Doc.FrameworkUiLib` 浮层原语；固定工具栏的两条官方路；对照钉钉/云端实测）与 **§5.11**（小记版式 note UI：`uiSwitch.default='note'` + `fullscreen.enable` + `toolbar.agentConfig.note` 三件套；`ne-doc-note-editor` 挂载点类；展开 = `.ne-ui-fullscreen` 挂 `editorNode.parentNode` 且同一实例切回默认工具栏；**两个坑** —— 空编辑器不 `setDocument` 则 `document.ready` 不触发导致 note 版式整块失效、`agentConfig` 是整体替换导致展开后工具栏为空；**note 专用图标 `note-*` 不在 kernel sprite**（语雀 App 私有）⇒ 图片/待办改用 `image`/`taskList`、**附件只能自补 `#note-file` symbol**；附录一：云端小记「小记视图 / 列表视图」两种版式的对照基线；附录二：**附件按类型成卡的路由**（pre-reader 按 `category`+`from:'ui'` 分流、泛化 `insertCardByUI` 必须带 `name`、直接 `insertFiles` 不带 `from` 不生效、展示名 vs 磁盘名约定））。来源：本会话 bundle 静态解析 + 真实 Electron 实测 + 语雀云端小记对照（browser-skill 观察）。

### 5.13 画板（Drawnix/Plait）：内核卡片 ↔ 独立画板文档（260920 调研 + 实机）

**结论：画布引擎与 Lake 内核完全解耦，可以脱离编辑器独立挂载（`kind=board` 独立画板文档）。**

1. **组件契约**：`vendor/lakex-doc-react/src/cards/DrawingBoard/DrawnixBoardCore.tsx` 的 props = `{ value, readOnly, locale, theme, ai, onChange, onViewportPersist }`。
   它**不 import 内核**（`lakex.js` / `Doc` 计数 0），其 5 个本地子组件也只依赖 `@plait/*` + `lakex-drawnix` + `react-dom`。
   卡片侧那层 `DrawingBoardEditor` 才需要 `ICardProps`（`cardValue`/`updateCardValue`/`editor`）与 `CardResizer` —— 独立文档用不到。
2. **「只做画图」是原设计的自然结果**：`.lakex-drawnix-core .app-toolbar { display:none !important }`（文件/分享菜单在卡片阶段就被隐藏）。
   实机工具条 = 手型 / 选择 / 思维导图 / AI 助手 / 文本 / 画笔 / 箭头 / 形状 / 图片 / 导出（PNG·SVG）；「形状」开图形库（基础图形 + 流程图 + UML 符号）。
3. **数据格式互通**：卡片值 `plaitValue` == 独立正文的 `elements`；`src/core/boardDoc.ts` 提供双向搬运 + 归一化。
4. **`previewImage` 是卡片专用**：卡片每次改动 250ms 后把整幅画布导出成 PNG data URL 写回卡片值；
   实测一篇带画板卡的 `.lake` = **455KB，其中 413KB（91%）是这张 PNG**，而 `plaitValue` 只有 10KB 级。
   独立画板正文（1 个矩形）= **271 字节**，只有 `kind/version/engine/preset/elements`。
5. **分包与懒加载（务必守住）**：`DrawnixBoardCore-*.js` 343KB raw / 118KB gzip + `drawnix-*.js` 1488KB / 415KB gzip，**必须留在独立 chunk**。
   ⇒ vendor 对外暴露画布核心**只能用懒加载器**（`loadDrawnixBoardCore()`）；写成 `export { DrawnixBoardCore }` 会让 vendor 入口静态依赖它，
   构建立刻报 `INEFFECTIVE_DYNAMIC_IMPORT`，`DrawnixBoardCore-*.js` 分包消失、首屏多背 ≈500KB gzip（实测复现过）。
6. **CSP**：`lakex-drawnix` / `lakex-drawnix-react-board` / `@xiangfa/mindmap` 的 `eval`、`new Function` 计数均为 0（画板不受无 `unsafe-eval` 约束影响）。
7. **视口**：`onViewportChange` 是 no-op（LOCAL-CHANGE #8，防 pan/zoom 触发保存）。独立画板若要「记住上次看到哪」，
   用**被动回调** `onViewportPersist` 存 ref、只在保存时写进正文，**不要回灌 value**。
8. **图片**：工具条有图片入口（文件选择 / 粘贴 / 拖放），引擎把图**内联成 data URL** 写进场景元素（`data/image.d.ts` 的 `insertImage`/`buildImage`）。独立画板文档由宿主做**提升**：data URL → `note-assets/{noteId}/` 资产文件（写盘口径 = canonical URL，内存口径 = data URL，见 `docs/STORAGE-LAYERS.md` §九）。
   ⚠️ **导出/预览会 fetch `<img src>`**（`convertImageToBase64`）⇒ ① 跨源资产 URL 会被资产服务的 CORS 规则拦（所以内存保留 data URL）；② `connect-src` 必须放行 `data:`，否则画板带图导出 PNG/SVG 静默失败（既有缺陷，260920 已修）。
9. **语雀侧的文档类型枚举**：内核 `getIconClassName` 白名单 = `['doc','sheet','design','thread','board','mind']`，镜像含 `doc-type-{default,sheet,table,board}.svg` ⇒ 画板/思维导图在官方形态里本就是文档类型。
10. **蓝点快创（auto-complete）的提交语义**（260920 bundle 静态解析 + 实机）：
    plait 的 `withArrowLineAutoComplete`（`@plait/draw`）分两条路——① 在蓝点上**按下并拖动**（> `PRESS_AND_MOVE_BUFFER*2`）只建**连线**；
    ② **悬停**蓝点会出现幽灵形状（`BOARD_TO_PRE_COMMIT`），**再单击**才同时插入「连线 + 形状」。
    提交时的形状由 `createDefaultGeometry(board, points, originElement.shape)` 决定 ⇒ **永远复制源形状的类型**（圆→圆、方→方），
    plait **没有**「先选形状再创建」的钩子。云端语雀的做法是弹「最近使用 / 基础图形」面板让用户挑。
    - **不补丁的做法（LOCAL-CHANGES #20，兜底/或不想动上游时）**：判定「选择态下 pointerup 后画布新增了单个 geometry」= 快创提交 →
      弹面板 → 选中后 `addSelectedElement` + `DrawTransforms.switchGeometryShape(board, shape)`
      （内部 `Transforms.setNode({shape})` + 重算已绑定连线）+ `memorizeLatestShape`。缺点：形状先落地成副本、选完再替换。
    - **补丁的做法（LOCAL-CHANGES #21，当前采用）**：`patches/@plait+draw+0.93.4.patch` 给上游加一个注册表
      `setAutoCompleteCommitHost(board, host)`：`globalPointerUp` 里 pre-commit 的插入块改为「有 host 就交给 host」，
      host 拿到 `{clientX, clientY, shapeElement, arrowLineElement, commit(shape?)}` —— 宿主弹面板，**选完才 `commit(shape)`**，
      `commit()` 不带形状 = 上游原行为（源形状副本）。补丁不碰几何/连线/绑定：`commit` 内部仍复用原来的
      `Transforms.insertNode(arrow)` + `insertElement(shape)`（只是把 `shape` 换掉，元素 id 不变 ⇒ 绑定不破）。
      效果：**点蓝点只弹面板、画布上还没有新形状**；Esc/点外面 = 落地源形状副本（老习惯不变）。
      补丁另给 host 加了 `hoverPreview: false`：**关掉悬停预览的全部视觉**（放大蓝点 / crosshair / 幽灵形状 / 预览连线；连线预览由 `handleArrowLineCreating` 自己 append，补丁给它加了 `suppressPreview` 形参），但保留「悬停→预提交、单击→提交」的状态机 —— 实测悬停期间画布 SVG 元素数不变（104→104）、无 crosshair；我们传了 `hoverPreview: false`。
      文档内嵌的画板卡与独立画板共用同一个 `DrawnixBoardCore` ⇒ **该能力两端同时生效**（卡片实测：卡内画矩形 → 点蓝点 → 选「判断」⇒ 卡片 value 变为 `[rectangle, elbow, decision]`）。

实机验证（隔离 userData + CDP 驱动真实 Electron）与剩余风险见 `docs/STORAGE-LAYERS.md`。

---

## 8. 证据来源与复查方法

- bundle：`vendor/lakex-doc-react/src/components/lakex/lakex.js`（内核 ESM 转换产物；grep 类名/路径/断言串采样即可，勿整读）；原始 UMD 为同目录 `doc.umd.js`。
- 类型/README：`vendor/lakex-doc-react/src/components/lakex/*.d.ts`（含 9 行 lakex.d.ts 自白）、`vendor/lakex-doc-react/dist/index.d.ts`、`README.md`、`LICENSE`。
- 应用锚点：`src/features/editor/lakeRuntime.ts`（实例化 540-815、私有字段 466-905、命令 454-538）、`EditorTab.tsx`、`LakeEditor.tsx`、`editorCommands.ts`、`canvasInteractionGate.tsx`、`mediaCardRouting.ts`、`attachmentPreviewController.ts`。
- 镜像/注入：`public/vendor/cdn/**`、`electron/cdnRedirect.ts`、`electron/assetServer.ts`。
- 评估全文档：工作区根 `lake-kernel-swap-analysis-260908.md`（差距矩阵/换核结论/许可观察）。
---

### 5.13.1 画板 AI 助手：内核只给一个 `generate` 钩子（261003 接通 + 实机验收）

- **配置驱动**：`DrawnixBoardCore` 的 `ai?: DrawingBoardAIConfig` 给了才渲染 `LakexAIBoardAssistant`（工具栏绿色徽标 + 生成面板 + `applyAIGeneratedElements` 落元素）；**不给就连按钮都不渲染**（不是"有按钮点了没反应"）。dist 里对应 `P = l ? (...lakex-ai-board-trigger-wrap)`。
- **契约**（`vendor/.../components/lakex/types.ts`）：`DrawingBoardAIConfig = { generate(request) => Promise<string | Record<string, unknown>> }`；`request = { description, systemPrompt, contextPrompt?, history?, currentBoard?, locale, signal? }`。
  - `systemPrompt` = 内核自带的画板 JSON 规范（实测 **8450 字符**，源自 `docs/lakex-drawing-board-json-format-skills.md`，可直接当 system message）。
  - `contextPrompt` = 历史需求 + **当前画布唯一一份最新 JSON** + 本轮需求；内核注释：**业务侧应优先把它当 user message 发送**（我们照做）。
  - `signal` = 关闭面板时 abort，用于取消业务侧请求。
  - 注释原话：「前端画板不会保存 API Key，也不绑定具体模型」⇒ 与本项目「Key 只在主进程」的架构天然对齐。
- **返回值形态**由 `parseAIBoardResponse` 判定：① 原生 `{ plaitValue | elements: [...] }`；② 中间格式 `{ version:1, diagramType?, nodes:[≤80], edges:[≤120] }`（JSON 字符串或对象皆可）。中间格式约束：`node.id`/`edge.id` 只允许 `[A-Za-z0-9_-]+` 且全局唯一、`source/target` 必须指向已声明节点且不能自环、`shape` 取 `shapeMap` 白名单（`rectangle`/`roundRectangle`/`ellipse`/`diamond`/`terminal`/`decision`/`process`…）；给了 `diagramType` 时形状还必须属于该图类型白名单。
- **本项目的接法**（`src/features/board/BoardEditor.tsx`，唯一改动点）：`ai={{ generate }}` → 组 `[system=systemPrompt, user=contextPrompt ?? description]` → 交给**既有** `runAiChat`（主进程 `ai_chat`，Key 不出主进程、不新增 IPC）；`request.signal` abort → `cancelAiChat`；**只读（锁定/回收站）不传 `ai`**（AI 会往正文落元素，属写操作）。
- **长度**：主进程 `ai_chat` 入参上限 = 40 条消息 / 20 万字符 ⇒ 大画板会把整张画布 JSON 顶到上限，接的时候要先算总长并给中文提示（本项目阈值取 19 万）。
- 实机（261003 · mock）：mock OpenAI 兼容端点收到 `stream:true` + system 8450 / user 243 字符；生成后画布出现「开始→判断→是→结束」；取消时上游连接**真的被中断**（服务端观测到 abort）；锁定画板徽标消失、解锁复现。
- 实机（261003 · **真实 DeepSeek**）：`deepseek-flash` + 思考默认开（effort=high）下，喂「用户登录流程图（含失败重试）」**约 10s** 返回 18 个元素，「是/否」两个分支 + 失败回环 + 「锁定账号」终止都正确，并自动落盘 5.9KB；同一把 Key 在编辑器选区 AI 上「翻译成英文」6s 返回正确译文。
  ⚠️ **模型不传 `width` 时按本文件默认 180px 出节点**，长文本会被截断（实测「输入账号和密码」→「输入账号和密」）。要修应在宿主侧按文本估宽，别改 vendor 的 `aiBoardSchema`。

---

### 5.17 AI 供应商侧（非内核）：真实 DeepSeek 实测结论（260930）

> 这一节记的是**供应商 API**（不是 lakex 内核）的真实行为，来自「本地 mock 端点 + 真实 DeepSeek 账户」实测。

- **`GET {baseUrl}/models` 可用**：`https://api.deepseek.com/v1/models` 与 `/models` 都 200；返回**富结构**：`{ id, name, context_window, max_output_tokens, input_modalities, output_modalities, effort: { supported_levels: ["low","high","max"], default_level }, api_capabilities }`。
  ⇒ 官方 `openai` SDK 的 `client.models.list()` 能解析（实测 `deepseek-flash, deepseek-v4-pro`）。
- **思考相关参数**（官方文档 + 实测均确认）：`reasoning_effort: low|high|max`（思考模式默认开、默认 `high`）；开关是 `thinking: { type: "enabled"|"disabled" }`；**思考模式下 `temperature` 不生效**（传了不报错、也不生效）。我们默认发的 `thinking:enabled + reasoning_effort:high` 被 `deepseek-chat` / `deepseek-v4-pro` 正常接受。
- **模型名写错返回 400 而不是 404**，body 是英文原文：`The supported API model names are deepseek-flash, deepseek-v4-pro, but you passed <name>.` ⇒ 只按状态码归类会漏；`src/core/aiErrors.ts` 因此改为**先按错误类名、再按文案关键词**（含 `supported api model names`），归到 `not_found` + 中文前缀（保留原文里的支持列表）。
- **Key 无效**：`401`，归到 `auth`（"API Key 无效或已失效"）；`aiTestProvider` 回传 `retryable:false`，UI 硬拦保存。
- **账户现状**（260930）：模型为 `deepseek-flash`、`deepseek-v4-pro`；旧名 `deepseek-chat` 仍可作别名调用但**不在 /models 列表里**。静态兜底目录已据此更新，**拉取成功时以接口返回为准**。

---

### 5.16 AI 助手：内核插件形态 + 「替换/后插选区」的正确接法（260930 云端 bundle 取证 + 真机验证）

**云端语雀的 AI 面板是内核插件，不是页面自己写的**（扒云端 240 个 bundle，命中 `doc_editor.*.async.js`）：

- 注册：`pluginRegister({ pluginName:"ai", command:{ aiInsert, aiInsertCard, aiDelete }, service:{ IAIEditorService, IAIViewerService }, toolbar:{ deepSeek } })`，默认选项 `{ api:"", showSelectToolbar:true }`；工具条项类名 `ne-ui-toolbar-deep-seek`。
- 「替换选中内容」= `kernel.execCommand("aiInsert", { dataType:"text/plain", data, select, insertAtAfter:false })`；「插入选区下方」= 同命令 `insertAtAfter:true`。
- `AIInsertCommand.execute` 拿 **job 的当前选区**做 `SelectionUtil.insertINode`（非折叠=替换）；插件自设 `plugin.ignoreSelectionChange = true` 护住选区 ⇒ 浮层抢焦点也不塌。

**我们 vendored 内核（`@alipay/lakex-doc` v1.99.0）这几样全无**：`aiInsert`/`aiInsertCard`/`aiDelete`/`deepSeek`/`ignoreSelectionChange` 实测计数皆为 0；公开 npm 也没有（同族 `@lakex-react/core@0.2.1` 同样为 0）。

**自己拼的正确接法（已真机验证 ✅）**：

1. **打开 AI 面板前**捕获**内核模型选区** `kernel.document.selection.firstRange` 的 `{start:{node,offset}, end:{node,offset}}`（模型态；浮层抢焦点也不丢）—— `aiModelSelection.ts` 的 `captureModelRange()`。
2. **替换**：用内核 `selection` 命令把选区设回 `{start, end}`，再 `insertAtSelection("text/plain", text)` —— 非折叠即替换（`applyModelRange()`）。
3. **插到选区之后**：把内核选区设成**折叠在 `end`**（`{start: end, end: end}`）再 `insertAtSelection`（`applyModelRangeAtEnd()`）。
4. 真实鼠标选中下实测：替换成立，且焦点在编辑器时 **⌘Z 可撤销**。

**反面教材（都试过、都不通）**：`renderer.toViewRange`/`engine.transformDOMRange` 一律返回 null（`dM→dF→cv` 拿不到 view node）；`createModelRange(...)` 当第三参传 `insertAtSelection` → no-op；浏览器 `insertText` / 聚焦+恢复 DOM Range → 插到起点或 no-op；官方 `insertText`/`insertAtSelection` 都依赖「内核当前选区」，而**合成 DOM 选区同步不进内核模型**（CDP 合成拖选后 `firstRange` offset 恒 0/0）⇒ **自动化验证不了，必须真实鼠标**。

**261005 补充（AI「插入到选区后」破坏原块格式的实测与正确接法）**：

- **症状**：选 4 项无序列表 → 点「插入到选区后」→ 4 项被压成 **1 项**（多行变 `<br />` 软换行、只剩一个项目符号）、每行块句柄消失；标题/有序列表/引用同样被降级（用户 261005 报「格式绝对是错误了」）。
- **根因**：旧实现把「原文（`window.getSelection().toString()` = **纯文本**，块结构已丢）+ 空行 + AI」整体 `insertAtSelection("text/markdown", …)` **替换原选区**；markdown 再把连续行并成一个段落/列表项。
- **正确接法（已实施）**：「插入到选区后」**只插新块、绝不碰原块** —— `insertAtPosition({ id: 父节点, offset }, "text/markdown", aiText)`，其中 `offset` = 选区末端所在**顶层块**在父节点 `_children` 里的下标 **+ 1**。AI 结果仍按引用格式（`> ` 逐行）。整篇正文逐字节保留原块（列表 4 → 4、标题/有序/引用/混合均不变；真实 UI + mock AI 实测 31/31）。
- ⚠️ **`transformDOMRange` 对「某元素之后」少 1**：`setStartAfter(el)` 映射出的 `offset` 是 **el 自己的下标**（不是下标+1）——实测 4 项列表得 `offset:3`，会插到第 3 项之后。块级插入落点**按模型父子关系算**（`node._parent` / `parent._children.indexOf(block) + 1`），不要用 DOM→模型映射的「之后」。列表在模型里是**一个 `<ul>`**、在 DOM 里被摊平成多个兄弟项，更要按模型算。
- ⚠️ **`selection` 命令必须走 `kernel.execCommand`**：`editor.execCommand("selection", { ranges:[{start:{node,offset},end:{node,offset}}] })` 会拿模型节点去 `Range.setStart`（要 DOM 节点）→ 抛 `setStart: parameter 1 is not of type 'Node'`；包在 try/catch 里会**静默失败**（此前 `applyModelRange` 一直是 no-op）。`editor.kernel.execCommand("selection", {…})` 实测正确设回模型选区。
- 代码单一来源：落点 `aiModelSelection.ts` 的 `positionAfterModelRange()`；写回 `SelectionToolbar.tsx` 的 `onInsertAfter`；单测 `aiModelSelection.test.ts` + 源码护栏 `selectionToolbar.wiring.test.ts`。
- **内核 Markdown 原生支持表格、但表格不属于任何容器**（261005 实测）：`| a | b |` + `| --- | --- |` 经 `insertAtSelection/insertAtPosition("text/markdown", …)` 落成真 `<table class="lake-table">`（连每行 `> ` 前缀的引用表格也认）；但容器里放不下表格 —— `<alert><table/></alert>` 会连表格带容器一起消失，引用里的表格会被「拎」到引用外、前后文字并进同一引用（`tableHole.parents:[Root]`）。⇒「表格 + 容器式标记」二选一时只能放弃容器；本项目 261005 起插入改用「分隔线（hr 块卡） + AI 生成提示 + 原生正文 + 分隔线」，替换不加标记。


### 5.18 剪贴板格式与 Markdown→内核格式转换（261005 实测）

> **用途：实现「复制为 Lake」——把 AI 输出转成内核格式放剪贴板，粘到 Lake 是原生样式、不再弹「是否需要做样式转换」。**

- **内核粘贴的格式优先级**（`plugins/clipboard/src/kernel/commands/paste-command.ts`，bundle L78340）：
  `['text/ne-inode', 'text/lake', 'text/html', 'text/aone', 'text/plain', 'Files']` —— 按序取第一个「存在 + 在 payload.types 里 + 在 `kernel.getSupportedReaderTypes()` 里」的格式，再 `readData(fmt, data)` → `insertINode`。
- **解析入口 / 序列化出口**：`kernel.readData(fmt, data, opts)`（字符串→inode）、`kernel.writeData(fmt, nodes, opts)`（inode→字符串）。Markdown→内核格式 = `writeData('text/ne-inode'|'text/lake'|'text/html'|'text/plain', readData('text/markdown', md), { since:'copy' })`。实测 `text/ne-inode` 与 `text/lake` 往返都能完整保留 `<strong>`/列表结构；**`text/html` 往返不干净**（内核解析自己的 HTML 会多套一层 `<p>`），不要用 HTML 做原生还原。
- **`navigator.clipboard.write` 写不了自定义类型**：`ClipboardItem({ 'text/lake': … })` → `NotAllowedError: Type text/lake not supported on write`；只放行 `text/plain`/`text/html`。
- **内核的绕法（bundle L205138 `eSz`）**：把 `text/ne-inode` 负载 URL-encode 后**当作 `text/html` 前缀**：
  `'<ne-clipboard data="' + encodeURIComponent(neInode) + '" source="' + encodeURIComponent(location.href) + '"></ne-clipboard>' + html`
  粘贴时 `process()`（L204598）用正则把它取出、还原成 `text/ne-inode` ⇒ 原生直插。**于是 `text/html` 这条可写通道就能携带内核原生负载。**
- **实测达标**：按上面的配方 `navigator.clipboard.write` 写入、再 `read` 读回，`<ne-clipboard data=…>` 外壳**幸存**（只多一个 `<meta charset="utf-8">`）；`text/plain` 用内核 `writeData('text/plain')`（无 markdown 语法）⇒ 不命中内核的 markdown 转换提示。
- **触发「是否需要做样式转换」的判据**（bundle L211374-211555）：粘贴文本命中 14 条宽松正则**任一**即弹（行首 `- `/`1.`/`# `/`> `、链接、代码围栏、表格、`:::`、行内反引号、`**bold**` 等）；`text/html` 前 100 字符含 `lake-content` 或 `types` 含 `text/ne-inode` 则跳过。
- **⚠️ 未证实**：真实按 ⌘V 粘贴回原生样式这一环没在自动化里跑通（CDP 驱动不了真实粘贴），是内核自身标准路径但需真机手验。
- **落地**：`src/features/ai/aiLakeClipboard.ts`（配方 + 护栏单测）；内核实例经 `src/features/editor/editorRegistry.ts` 按挂载点取。

### 5.19 块菜单的 AI 透传口 + DOM→模型选区（261005 实测）

> **用途：块句柄菜单唤起 AI 助手（本项目对所有块开放；云端 Lake 只给标题用）。**

- **上游本来就留了业务接入口**：`BlockContextMenu` 的 `BlockMenuAction` 含 `aiOutline`，`BlockHoverHandle.handleMenuAction` 也有 `case 'aiOutline':`（注释："由业务层接入具体 AI 服务；下方的 onBlockAction 会携带当前块"），并在动作末尾 `onBlockAction(action, data)` 透传；`BlockHoverHandleProps` 有该 prop。缺的只是**菜单项**（上游第 730 行注释「"大纲写作法"入口暂不展示」）。⇒ vendor 只需「放行 + 注入菜单项」（LOCAL-CHANGES #27），AI 面板与落库全在宿主。
- **块 DOM 元素带模型 id**：段落等块元素是 `<ne-p id="<nodeId>-body" ne-role="render-unit">`；`engine.transformDOMRange(range)`（`range.selectNodeContents(el)`）返回**非折叠**的 `{start,end}`，交给 `kernel.execCommand('selection', { focus:'end', anchor:'start', ranges:[mr] })` 即可设成块选区（与 vendor `selectBlockInEditor` 同口径）。
- **⚠️ 菜单点击会把模型选区压成折叠**：`kernel.document.selection.firstRange.start === end`（实测 offset 都落在块末）。⇒ **用选区前必须判折叠**，折叠就自己按块元素选整块；否则 `insertAtSelection` 会退化成「光标处插入」——症状＝AI「替换选区」变成把结果**追加**在原块内容后面（实测 "原始段落内容。AI写的替换内容"）。
- **多块选区**由 vendor 在自己的 `handleMenuAction` 里先 `selectBlocksInEditor(editor, multi)` 还原（非折叠）⇒ 宿主直接 `captureModelRange` 即可拿到整段；`getSelectionContent('text/markdown')` / `insertAtSelection` / `deleteByRange` 均按整段工作。

### 5.20 图片浮栏弹层定位：`.ne-card-toolbar` 自带 `transform`，`position: fixed` 会相对它定位（261005 实测）

- **现象**：图片浮栏（`.selection-toolbar[data-kind=image]` 的内层是内核 `.ne-card-toolbar`）的下拉弹层（对齐/样式/批量，以及宽高/链接/边距）组件已算出**视口坐标**，却出现在错误位置（用户截图：跑到最左）。
- **根因（实测）**：内核 `.ne-card-toolbar` 自带 `transform` ⇒ 对它内部 `position: fixed` 的后代，**包含块从视口变成 `.ne-card-toolbar`**（实测弹层 `offsetParent === ne-card-toolbar`；inline `left:531/top:169` 的最终 `getBoundingClientRect` = 工具栏 `232/128` + `531/169` = `764/298`）。组件按视口算的坐标被**再加一次工具栏偏移**。
- **正确接法**：把 `position: fixed` 的弹层渲染在 `.ne-card-toolbar` **外面**（作为其兄弟节点；父级 `.selection-toolbar` 无 transform ⇒ `offsetParent === null` 即正确）。**不要**用 `!important`/改 CSS 去压 —— 问题在包含块选择，不在样式优先级。
- **旁证**：文字浮栏（`.selection-toolbar` 直接作父级、无 transform）的同类弹层一直正常 ⇒ 不是「浮层原语」的问题，纯粹是「塞进了带 transform 的内核容器」。
- 落地：`src/features/editor/selectionToolbar/SelectionToolbar.tsx`（`renderImage` 返回 Fragment：`.ne-card-toolbar` 只放条目，弹层在其后）+ 护栏 `selectionToolbar.wiring.test.ts`。

### 5.21 图片裁剪：本构建**实际可用**（推翻 vendor 注释的「空桩」说法，261005 实测）

- vendor `src/components/plugin/imageToolbar/ImageToolbar.tsx` 的 crop 分支注释写「本构建中原生 crop 通道是空桩，`_cropImageOp` 恒为 null」，并走 `cardUI._$cardUI._setCroping({croping})`。
- **实测不成立**：直接调 `cardUI._$cardUI.setCro(true)`（= 我们 `imageCardOps.enterImageCrop` 的路径）后：`_isCroping === true`、`getCroping() === true`、`_cropImageOp` 由 `null` 变为**已设置**、裁剪相关 DOM 节点 **11 个**。⇒ **crop 通道可用**；vendor 那句是过期结论（或只针对 `_setCroping` 的某条分支）。
- 结论：图片浮栏的「裁剪」按钮**保留**（不是死按钮）。后续若有人报「裁剪不可用」，先按本口径复核，**不要**据 vendor 注释删按钮。

### 5.22 卡片删除：用内核命令 `deleteCard(cardId)`（**单卡**）；块级删除 / `delete` / `deleteByRange` 都不对（261005 实测）

- 背景：图片上按 Cmd+X 无效。根因是宿主 capture 的 `cut` / `copy` handler 都要求**非折叠 DOM 选区**，而点图片不会建立选区；内核原生 cut 拿到卡片时只把 `image/png` 写进剪贴板，**不删卡片**。
- 强行 `selectNode(卡片)` 后再走这些路径，实测**都不删卡片**：
  - `kernel.execCommand("delete")`（宿主 cut handler 现用）→ 卡片原样留下；
  - outer range → `transformDOMRange` → `createModelRange` → `kernel.execCommand("deleteByRange")` → 不删卡片节点；
  - `editor.execCommand("deleteCard", cardId)`（用**卡片实例自己的 editor**）→ **正确**：只摘这一张卡 ✓。
- ⚠️ vendor 的 `blockMenuHelpers.removeBlockNodesNative`（模型事务）删的是**整块**，**不能**用来删单张卡；它的兜底 `deleteByRange` 又删不掉卡片节点。
- **落地（261005 最终版）**：宿主 `SelectionToolbar` 的 Cmd/Ctrl+X = `selectNode(卡片)` + `execCommand("copy")` 写剪贴板 → `deleteCardNative(cardEl, cardId, editor)`（取**卡片实例自己的 editor** 调 `execCommand("deleteCard", cardId)`）。**不需要任何 vendor 改动**（一度导出过 `deleteBlockByRange`，因**整块删除会连坐同段其它图片/文字**被用户否掉，vendor 已整体还原）。
- **覆盖所有卡片类型（261005）**：`SelectionToolbar` 在 `pointerdown`(capture) 记「最近点过的 `ne-card`」（`activeCardRef`）；Cmd+X 时**图片优先用浮栏 target、其它类型用它**，仅命中卡片才拦（有非折叠文字选区且不在该卡上则让位；卡片内标题等可编辑元素不抢）。真实端实测同文档 **image/file/video/audio 各 2 张**逐个切：计数 `2,2,2,2 → 1,2,2,2 → 1,1,2,2 → 1,1,1,2 → 1,1,1,1`，每类只掉目标 1 张、其余类型零变化。内联卡（父 `NE-P`）与块卡（`NE-HOLE` 包裹）都只删目标卡。
- ⚠️ **踩过的坑**：处理器最初用 `el.closest("input, textarea, [contenteditable='true']")` 当「别抢输入框」守卫，但**主编辑器引擎本身就是 contenteditable** ⇒ 守卫恒真、Cmd+X 永远进不来（表现为「处理器根本没跑」）。守卫必须**排除 `.ne-engine`**。另：e2e 验证剪贴板前要先**清空系统剪贴板**，否则读到跨次运行的残留、误判成「已写入」。
- 真实端实测（可信 CDP 输入）：一个段落 3 张图，Cmd+X **中间那张** → 落盘只剩 seed_1/seed_3、**块内文字保留**、DOM 剩 2 张、剪贴板拿到含 `<img>` 的 `text/html`。
- 另：早期一度判定 `deleteCard`「只移除 DOM、落盘仍有图片」是**误判** —— 当时 handler 因上面那条守卫从未执行，且落盘读得太早。
### 5.23 自定义卡片（配置式）：注册契约 + 面板/序列化实测（261008 实测；落地「文档引用」卡）

**官方出处** `yuque-developer-docs/docs/69 - 开发自定义卡片`；**同款模板** `vendor/lakex-doc-react/src/cards/MindMapCard/index.ts`。

- **描述字段**（`CustomCardConfig`，`types.ts:451`）：`name` / `cardType: 'inline'|'block'` / `slash: { icon, mainSearch?, keywords?, label, description? }`（**`icon` 是 sprite 符号 id 字符串**，不是 React 组件）/ `initValue`（**不得用 `$name` 保留字段**，不放函数与循环引用）/ `editorComponent` / `viewerComponent`（props = `{ editor|viewer, cardValue, updateCardValue, cardType }`，`updateCardValue` 触发重渲染）/ `writeText` / `writeHtml`；`readHtml` 暂未支持。
  卡片以 **`{ config, icon? }` 包装**进 `customCard.cards`（新 vendor 形状）：`lakeRuntime.prepareCustomCards` 把 `label/description` 的函数形态归一化成字符串，`ensureCustomCardIcons` 把包装上的 `icon` 组件渲成 sprite。
- **只配 `slash` 不会出现在面板里**：斜杠项名必须是 `custom-${name}`，**还必须把它加进 `slash.cardSelect.<组>.groups[].items`**。我们的落地 = `lakeRuntime` 的 `customOptions.slash.cardSelect.{general,table}.groups` 里追加（那是"拷默认分组再过滤 `third-party-services`"的地方）。
  ⚠️ **「小工具」组的 `name` 与「程序员」组重名**（都是 `group-files`，`configs/slash.ts` 默认如此）⇒ **只能按 `title` 找**（我们固定 `GetDefaultEditorConfig("zh-cn")`）。
  - **多个入口可自成一组（261209 实测）**：同一套卡有多个插入入口时，别一项一项往「小工具」里堆（组会挤成一坨，且面板靠内滚动才够得着）；用 `customCardUtils` 的 `withCustomCardSlashGroup` 建独立组（幂等、按 title 定位、追加到面板末尾）。内联数据表三项 = 「数据视图」组（`name: 'group-datatable'`）；实测面板组序 **基础 → 布局和样式 → 画板 → 程序员 → 小工具 → 数据视图**，且「小工具」里不再出现这三项。
- **面板触发**：`/` 键入在本构建**不可靠**（keydown 与 insertText 两种注入实测都没触发；且光标须落在可触发块内）；**可靠入口 = 工具栏 `.ne-ui-toolbar-card-select-button`**（同一份 `cardSelect.general` 配置）。
  面板 DOM：`.ne-ui-toolbar-card-select`（`.ne-ui-search-card-menu`）、`.ne-menu-item-group`、**`.ne-menu-item-container`（整行可点，内含 `…-title` / `…-content`）**。
  ⚠️ 面板内容**内部滚动**：靠后的分组（如「小工具」）渲染在可视区之外（实测 rect y=1249，面板可视 [161,691]）⇒ CDP 点击前必须 `scrollIntoView` 再重新量 rect，否则会点到文档上并顺手关掉面板。
- **`.lake` 序列化形态**（与 §5.3 一致，本卡实测）：`<card type="block" name="customBlock" customName="lake-note-ref" value="data:%7B%22%24name%22…">`，percent 解码后是 `{$name, $htmlStr, …我们的字段}`。
- **React 实例**：卡组件由内核自己的 React 树渲染，但**与我们共用同一个 React 实例**（实测：本卡内的 `useState/useMemo` + 我们的 `Dialog`(Overlay) 浮层、受控输入、列表交互全部正常）⇒ 可直接用应用侧 React 组件，但**拿不到应用的 context/props** ⇒ 宿主数据只能走**模块级注册表**（我们照 `imagePreview` 的姿势做 `setNoteRefHost`）。
- **内核没有"引用同库文档"的现成卡**（261008 bundle 排查 + 实测）：`mention` 在本构建的「小工具」组里是**被注释掉**的；`category === 'localDoc'` + `ne-card-local-doc(-btn-download/-preview)` 是**「本地文档（上传文件）」卡**（走 `checkFileSize(eZ.localDoc, file.size)`），**不是引用**；云端那张「插入可访问的语雀内容」（`/yq`、`insert-yuque` 图标）是**拉语雀线上内容**，本地没有解析通道 ⇒ "引用同库文档（含表格/多维表/画板）"只能自建自定义卡（本项目已按本套契约实现：`src/features/editor/noteRef.ts` + `noteRefCard.tsx`）。
### 5.24 内核链接的两个浮层：动作条 = 卡片工具栏类、编辑器 = `.ne-link-editor`（261008 源码定位 + 真实端实测）

- **`.ne-link-editor` 的 CSS 就在 vendored 源码里**（`vendor/lakex-doc-react/src/assets/lakex-doc.css` ~L15755；本项目 HANDOFF 早前「类名在、规则没定位到、可能运行时注入」的说法**作废**）：
  `width: 365px` / `max-width: calc(100vw - 32px)` / `border-radius: 5px` / `padding: 16px 12px` / `font-size: 14px`，
  表面 = `--lakex-editor-background-foreground` + 1px `--lakex-editor-border-primary` + `0 8px 16px 4px rgba(0,0,0,.04)`；
  `.ne-link-editor-field` 与 `.ne-link-editor-field-title` 一律 **`margin-bottom: 16px`**。
  JSX 结构（`lakex.js` ~L209363）：`div.ne-link-editor > (div.ne-link-editor-field > label > div.ne-link-editor-field-title + Input) × 2 + Button(「确定」)`。
- **横向动作条 = 卡片工具栏**：`.ne-card-toolbar` / `.ne-card-toolbar-item`（同一文件 ~L1000）：`padding: 6px 12px`、`border-radius: 4px`、
  `display: inline-flex`、条目 **28×28**、条目间距 **margin-right: 4px**（`:first-child`/`:last-child` 收边）、**图标 16px**、
  hover `--lakex-editor-background-tertiary`、`backdrop-filter: blur(50px)`、`box-shadow: 0 8px 16px 4px rgba(0,0,0,.04)`。
  ⚠️ 条目**不要用原生 `<button>`**：该规则只给几何、不重置 UA 的底/边 ⇒ 会多一圈系统灰底（要去覆盖就变成"又写一套样式"）。用 `div[role=button]`（同 `SelectionToolbar` 的 `CardItem`）。
- ⚠️ **内核链接的 hover 菜单不是这条横向工具条**：`plugins/link` 的 `_openMenu`（`lakex.js` ~L209789）用 `euH` 渲染**竖向** `.ne-ui-mode-menu-panel`
  （每项 = 16px 图标 + 文案，首项是 `disabled` 的「链接」标签；`_getTargetNode()` 取 `ne-text` ⇒ 贴文字）。横向排的那条是**卡片工具栏**（图片卡/阅读态同一套）。
  复刻"链接那种浮层"前先认准要的是哪一套，别把两套混成一个。
- **主题桥（关键）**：内核把浅色 schema 以 `.lakex-default-theme{…}` 的 `<style>` 注入（`colorRegistry.toStyleValues(selector, scheme)`，`lakex.js` ~L36220，`selector = 'lakex-default-theme'`）。
  那是**普通类选择器** ⇒ portal 到 `document.body` 的浮层只要自己带上 `lakex-default-theme` 类，就能吃到 `src/styles/kernel-theme.css` 的 `--lakex-editor-*` 主题映射。
  **实测**（暗色）：`.ne-card-toolbar` 背景 `#1e1f23`、字色 text-1、边框 `#2d2f34`。不带这个类 = 暗/暖色下浮层仍是内核浅色字面值。
- **锚点坑**：同一个回调 ref（`titleRef`）挂在外层卡片 div 与标题 span **两层**时，最终锚点漂到**卡片块**（实测浮层比文字低 6~8px）；
  只挂标题文字 + `usePopoverPosition({ gap: 2 })` 才得到"贴文字"（= 内核卡片工具栏默认 offset 2）。
- 落地：`src/features/editor/noteRefCard.tsx`（`surfaceClassName="ne-card-toolbar"` / `"ne-link-editor"` + `className="lakex-default-theme"`）+ `noteRefCardActions.css`（只剩 1 条 cursor）；护栏 `noteRef.test.ts` 卡住"不许用自造几何替换这两组类"。
- **自定义卡的插入面板图标（261008 五改实测）**：
  · `CustomCard.icon`（`types.ts:515`）是**一个 React 组件**，且组件**不画可见图形**，只渲染一个 `<symbol id=... viewBox=...>`；
    它由我们自己的 `lakeRuntime.ensureCustomCardIcons()` 收进隐藏 sprite `#icon-lakexui-custom-cards`（prepend 到 body；
    ⚠️ 必须在 `prepareCustomCards` **之前**调 —— 后者把 `{ config, icon }` 包装解包成 config，icon 就丢了）。
  · `slash.icon` 的解析（`lakex.js` ~L227974 的图标组件）：先把 kebab 名 camelCase 化去查内核别名表（`card-mention-doc → icon-card-mention-doc` 那类）；
    **查不到就原样当 symbol id 用** ⇒ 自绘图标填**全限定 id**（我们：`icon-lake-note-ref`）即可，渲染成 `<use xlink:href="#<id>">`。
  · **尺寸不是固定像素**：卡片选择面板的图标盒 = `.ne-menu-item-container-icon` **36×36 / radius 7**，
    `div.ne-icon { width:1em; height:1em; font-size:36px }`，而 `div.ne-icon .ne-icon-symbol { width:1em; height:1em; fill:currentColor }`
    ⇒ **symbol 按 font-size 缩放**。所以设计稿按 72 网格画、描边 2 → 实测描边 1px；图标**自带底框**（与内核 `日历/表情` 那些彩色面板图标同姿势）才像一块"贴片"。
  · **复核姿势**：面板不在 DOM 里时要先开它 —— 程序化 `button.click()` **不生效**（开关只挂在 React 处理链上）；
    直接调 React 的 `onMouseDown/onClick`（`btn[__reactProps$…].onClick({ preventDefault(){}, stopPropagation(){}, currentTarget:btn, target:btn, button:0, nativeEvent:{} })`），
    再用 `use.getBBox()` / `document.getElementById(<symbol id>).getBBox()` 量真实几何（实测：`use` 35×35 / symbol 70×70 / viewBox `0 0 72 72`）。
  · **卡片的"刚插入"状态怎么认（261008 实测）**：内核给**新插入**的卡挂 `ne-focused`（插入后由内核 `focusCard` 设置），
    **打开既有文档时卡上没有**该类；但 `ne-focused` 语义是「**当前聚焦的卡**」（点另一张会转移、原卡失去）⇒ 只能与「首见该 DOM 元素」配合用，不能单独当插入信号。
    另：插入时内核**可能先把卡渲进游离节点再挂进文档**（挂载那一刻 `closest("ne-card")` 为 null）⇒ 宿主侧判定要**轮询一小段窗口**，一次性判定会漏。
  · ⚠️ **`autoFocus` 在浮层里不可靠**：`usePopoverPosition` 首帧表面是 `visibility:hidden` 占位，此时 `focus()` 会被浏览器**静默忽略** ⇒
    "打开即聚焦"必须等它的 `placed`（或下一帧再 focus）。
  · ⚠️ **symbol 内容活在 `<use>` 的 shadow 树里**：**CSS 选择器打不到它**（`[data-theme=dark] .你` 之类一律无效），
    而 **`var()` 也不能写在 presentation attribute 上**（`fill="var(--x)"` 浏览器不认）⇒ 想要"随主题换色"只有一条路：
    元素用 **`style="fill:var(--x)"`**，变量定义在主题文件（`themes/base.css` + `themes/dark.css`），靠**继承**进 shadow 树。
    本项目落地见 `src/features/editor/noteRefIcon.tsx`（浅色=设计稿原值 / 深色=重绘一套，两套都实测过）。

### 5.25 表格（Univer 内核，非 lakex）图片粘贴：落点写死在命令里，只能在 DOM 层收口（261010 读码 + 真实端实测）

- **内核行为**（`@univerjs/sheets-drawing-ui` v1.0.3）：图片粘贴钩子 `onPasteFiles(pasteTo, files, payload)` 只要剪贴板里有图片文件，
  **无条件**返回 `{ redos: [{ id: "sheet.command.insert-float-image", params: { files } }] }` ⇒ 默认**永远落浮动图**（跟"有没有选中单元格"无关）。
- **钩子层加不了自己的规则**：`@univerjs/sheets-ui` 的 `_executePaste` 是**聚合语义** —— 把所有 enabled hook 返回的 undo/redo mutations
  push 进同两个数组后**一起执行**（`redoMutationsInfo.every((m) => executeCommand(m.id, m.params))`）
  ⇒ 我们再注册一个 `onPasteFiles` 只会「单元格图片 + 浮动图」**两张都插**，压不掉内核那条。
- **命令本身也换不掉**（读码 + 运行时实测三条）：
  ① `CommandRegistry.registerCommand` 对**已存在 id 抛错**（必须先 `unregisterCommand`）；
  ② 注入进来的 `CommandService` **没有 `getCommand`**（`getCommand` 只在 registry 上；运行时实测报 `d.getCommand is not a function`）⇒ 拿不到原实现做兜底委托；
  ③ `beforeCommandExecuted` 的返回值**被忽略**（实现是 `listeners.forEach((l) => l(...))`，不检查返回值）⇒ 不能用它取消命令。
- **本项目收口方式 = window 捕获阶段拦 `paste`**（早于内核任何 document / 元素监听），只接管这一种情况：
  「剪贴板里有图片文件 **且** 纯图片（无 `text/plain` / `text/html`）**且** 事件目标或当前焦点在本表格宿主内 **且** 单图 **且** 有活动单元格」
  ⇒ `preventDefault + stopImmediatePropagation` → `uploadLakeResource` 提升成资产 → `activeRange.insertCellImageAsync(资产URL)`。
  其余（没有选中单元格 / 一次多图 / 带文本）一律**放行**给内核默认（浮动图，保证一张都不丢）。
  落地：`src/features/usheet/usheetImagePaste.ts`（判据，纯函数可单测）+ `UniverSheetEditor.tsx` 的 `onPaste`。
- **正文形态（验收判据）**：
  · **单元格图片** = `cellData[r][c].p` 里的**内联 drawing**（`drawingType: DRAWING_IMAGE` / `layoutType: INLINE` / `docTransform`）；
    它**不出现在** `workbook.resources` 里 ⇒ 落盘断言看 `cellData` 有没有 `p`、`drawingType` 计数即可。
  · **浮动图** = `workbook.resources` 里 `name: "SHEET_DRAWING_PLUGIN"` 的 `data`（JSON 字符串）内的 drawings（每个 `drawingId` 一张）。
- **实测验收**（隔离 userData + 真实 Electron + CDP）：单图粘贴 → 正文 230B → 2920B，`cellRichText: true / cellKeys: 1`（单元格图片）；
  双图粘贴 → `cellRichText: false`，`SHEET_DRAWING_PLUGIN` 里 **2 个 drawingId**（两张都保留）。
  ⚠️ 调试姿势：窗口没有 OS 焦点时**真实 ⌘V 不会产生原生 paste 事件** ⇒ 自动化要用
  `new ClipboardEvent("paste", { clipboardData })` + `DataTransfer.items.add(file)` 合成事件驱动（本构建能跑通内核整条粘贴链）。

### 5.26 表格（Univer）工作表默认尺寸 / 单元格图片 / 右键菜单：三个已核实的接口（261010 读码 + 实测）

- **新建工作表（标签「＋」）的默认尺寸只能从 preset 的 footer 配**：内核 `SheetBar` 读
  `useConfigValue(SHEETS_UI_PLUGIN_CONFIG_KEY)`，用 `footer.addSheetButtonConfig.{show,defaultRowCount,defaultColumnCount}`
  （默认 **1000×20**），随后 `executeCommand("sheet.command.insert-sheet", { sheet: { rowCount, columnCount } })`。
  `@univerjs/core` 里那两个 `DEFAULT_WORKSHEET_ROW_COUNT(_KEY)` **不参与**这条路径（只有常量，没读配置服务）。
  ⚠️ 传 `footer` 时要**给全** `sheetBar/statisticBar/menus/zoomSlider` 四个开关，否则会把它们顶掉。
  （本项目取 35×16（261103 由 50 改），与 `core/usheetDoc.ts` 的空表是同一组常量 ⇒ 单一来源。）
- **单元格图片是"整格覆盖"语义**：`insertCellImageByUrl(url, location)` 每次都 `createDocumentModelWithStyle("")`
  新建空文档，`BuildTextUtils.drawing.add` 后 `syncExecuteCommand(SetRangeValuesCommand, { p: 新文档, t: 1 })`
  ⇒ ① **一格只能放一张**，第二张替换第一张；② 格内原有文字 `v` 仍留在数据里，但 `t:1` 让单元格渲染富文本
  ⇒ **界面上文字被图片顶掉、看不见**（实测：二次插入后 `cellData[0][0]` 字段恒为 `p,t,v`，`p` 里 drawing 数恒 1）。
  ⇒ 宿主侧要"多图也进格"只能自己决定落到相邻格（本项目：多图回退浮动图，不静默丢图）。
- **右键菜单加项的官方路径**：facade `univerAPI.createMenu({ id, title, icon, action, order }).appendTo(path)`；
  `action` 传**字符串 = 已注册命令 id**（不会新建命令）；`appendTo` 收**路径数组、逐段单个 key**
  （`["contextMenu.mainArea","contextMenu.layout","sheet.menu.cell-insert"]`；写成点号整串会挂到错误层级）。
  ⚠️ `createMenu` 必须**作为方法调用**：解构出来会丢 `this` ⇒ `Cannot read properties of undefined (reading '_injector')`（实测踩到）。
- **计算条（sheet bar）高度是行内样式** `style="height: 36px"`（不是类、也没有 CSS 变量）：我们压到 30px 时
  只能 `!important`（`.usheet-editor section:has([data-u-comp="slide-tab-bar"])`），并把 `slide-tab-bar` 的
  `padding-block` 收到 1px，让 28px 的标签在 30px 里装得下（实测 30 = 28 + 1×2）。

### 5.27 `envAdapter` 官方适配口全量 + 我方覆盖率取证（261010 官方文档核对 + 仓库实测；**只取证、未改行为**）

**官方出处**（本地副本 `yuque-developer-docs/docs/48 - 适配器（envAdapter）`，第 11–33 行）：
「编辑模式和阅读模式都有自己的适配器」，事件由 `viewer` / `editor` 抛出、`EnvAdapter` 初始化时监听。

| 适配口 | 阅读模式 | 编辑模式 | 我方实现 |
| --- | --- | --- | --- |
| `openLink(url, isExternal)` | ✅ | ✅ | ❌ 未接 —— **实测无需接**（壳层已接管，见下） |
| `openMentionLink(url, isExternal)` | ✅ | ✅ | ❌ 未实现 |
| `openLocalLink(url)` | — | ✅ | ❌ 未实现 |
| `openBookmarkLink(url)` | — | ✅ | ❌ 未实现 |
| `openThirdpartyLink(url)` | — | ✅ | ❌ 未实现 |
| `previewImgs(imgs, index)` | ✅ | ✅ | ✅ **已实现**（`src/features/editor/imagePreview.ts` → 共享 Lightbox） |
| `longPressCard(params)` | ✅ | ✅ | ❌ 未接 —— **官方语义是「使用方自实现 UI」**（原文见下），我方自写手势等价 ⇒ 保留 |

**覆盖率 = 1/7。** 关键：**这个缺口一直没暴露，是因为桌面走了壳层而不是内核适配口** ——
`electron/main.ts` 的窗口级 `setWindowOpenHandler` + will-navigate 把应用页之外的地址一律交给
`shell.openExternal`（L302–326）。所以「编辑器里的链接能打开」是**壳层**的功劳，不是 `envAdapter` 的。

**两条待办的取证结论（261010 均已实测收口）**：

1. **移动端外链：实测「无缺陷」⇒ `envAdapter.openLink` 不必接。**
   实测方法：探针文档 `外链探针 261010`（正文含 `<a href="https://example.com/261010" target="_blank">` 的外链），
   从 **书架 → 最近文档** 打开（文档树抽屉的自动化打不开，改走这条入口），再用 `Input.dispatchMouseEvent` 真点按链接中心。
   ⚠️ **判据必须看前台窗口**：`adb shell dumpsys window | grep mCurrentFocus`。
   Intent 场景下 `location.href` 与 CDP target 列表**都不会变** —— 只看这两个会得出「点了没反应」的**错误**结论
   （本轮就误判过一次，见本节末的修订记录）。
   结果：点前 `com.lakexlocalnote.electron.android/MainActivity` → 点后 **`com.android.chrome/ChromeTabbedActivity`** ⇒ 系统浏览器正常打开。
   对照 A/B：`<a target="_blank">` 与 `window.open(…, "_blank")` **两条路径都能**打开系统浏览器
   （各自从 App 前台切到 Chrome）⇒ Capacitor 已把外部 origin 转成 Intent。
   ⇒ **单一姿势 = 都靠壳层**（桌面 Electron 窗口钩子 / 移动 Capacitor Intent）。
   仅当将来要「自定义打开方式」（应用内浏览器、域名白名单）才是新需求，那时再接 `openLink`。
2. **`longPressCard`：取证结论 = 保留自写实现（官方口本来就要求使用方自实现 UI）。**
   官方原文（`48 - 适配器`）：「卡片长按事件。提供给移动端使用。入参需要自定义，可以参考 editUI和viewerUI
   **实现一个UI**，然后在UI中通过 `this.viewer.emitEvent('longPressCard', args);` 传递参数、触发该方法的执行。」
   ⇒ 它**不是**「内核自带长按 UI、我们接一下就行」，而是「由使用方实现 UI 并回传参数」。
   我方 `src/features/editor/longPress.ts`（450ms / 位移 < 10px / 吞掉随后的 click；经 `LakeEditor.tsx` 的 `attachLongPress` 挂载）
   做的正是这件「给移动端实现长按交互」的事 ⇒ **保留**。且**无公开证据**表明本构建会主动抛该事件
   （文档给的是「由我方 emit」的用法），要接必须先验证它真会抛，否则接了也不触发。

> 探针文档（261010 建的，按 AGENTS §4 不自动删除）：`外链探针 261010` = `0b69d3ca-cd8b-45b1-8123-5f1b84a1f411`
> （正文 = `<p><a href="https://example.com/261010" target="_blank">外链测试</a></p>`，可直接用它补做手工实测）。

> 修订记录（261010）：本节初稿曾把「移动端外链点了没反应」写成结论 —— **那是观测缺陷**（只看 `location.href`/CDP target，
> 没看前台窗口）。已改判为「工作正常」。留此记录提醒：**验证「是否打开了外部应用」必须看系统层（前台窗口 / Intent），
> 不能只看页面内指标**。

> 方法学提醒：查官方适配口这件事**方向做对了**（两处都查、都有结论）—— 结论是外链不用接、长按本就该自实现。
> **涉及内核交互能力时先查官方适配器清单，再决定要不要自建**；查完得出「官方有但不需要」同样是有效结论。

### 5.28 「+」插入面板：条目来自内核、工具条**没有**日期/表情 id、面板会翻到屏幕外（261010 读码 + 设备实测）

**面板条目 = 内核注册表**（`configs/slash.ts` 的 `groups[].items`，由各卡插件 `registerCardSelect` 注册）。
vendor 原文（`configs/slash.ts:103-113`）的「小工具」组：

    { title: i18nMap[lan]['tools'], name: 'group-files', type: 'normal', items: ['calendar', 'dateCard', 'unicodeEmoji'] }

别名（`lakex.js` 三处 `registerCardSelect`）：**`/rl` 日历 · `/rq` 日期 · `/bq` 表情**；
dateCard 的 value 形态 = `{date: <epoch ms>}`（`insertCard('dateCard', { date })`，`lakex.js:193641`），
unicodeEmoji = `{emoji}`（`insertCardNode(t,n,'unicodeEmoji',{})`，`:121559`，初值为空对象）。
⇒ **「移动端没有日期/表情」不是内核缺能力**，是我们自己的面板白名单（`quickNoteInsertFilter`）把它们裁掉了；
261010 已删除该白名单（面板 = 内核全量）。移动端小记「+」面板实测 **25 项 / 1294px 高**。

**工具条 id 是另一套**：`toolbar.agentConfig.*.items` 里放未知 id 会被**静默丢弃**（实测 11 个候选只渲染 6 个，
`file`/`attachment`/`dateCard`/`date`/`emoji` 全不是有效工具项 id）⇒ 日期/表情/附件的唯一入口是 `cardSelect`（「+」面板）。

**面板浮层定位（踩坑）**：`.ne-ui-boundary-popover` 默认 `position:absolute; top:-999999999px`，真实位置由内核 JS 写**行内**
`top`/`bottom`；它挂在 **portal 到 `body` 的 `.ne-overlay-container`** 下（实测该容器 `position:fixed` 且 **0 尺寸**、位于视口左上）。
面板过高时内核把它翻到 caret 上方 —— 用**负 `bottom`** 表达：24 项面板实测 `bottom:-84.76px` ⇒ 渲染在 `top=-558`（视口 842），
**顶部整段出屏、「基础」那些条目点不到**。**只夹高度解决不了**（翻转判定不吃高度，钳制后仍是 `top=-558`），必须同时：
① `max-height` + `overflow-y:auto`（面板自身 1225px 高，`clientH=scrollH` 时内部根本不能滚）；
② 改锚点 `top:120px !important; bottom:auto !important`（压内核行内样式）。
内核没有定位/高度配置项（官方文档 `55 - 斜杠命令（slash）` 只给 `groups`/`disableQuickInput`）⇒ 我方落在
`src/mobile/mobile-kit.css`、作用域 `body.lake-mobile`。
> （261012 收尾：`mobile-kit.css` 已在移动端 UI 独立化 P5 整份删除，这两条内核修正现落在 `src/mobile/mobile.css` 末尾；规则本身未变。）

**推论（本仓机制）**：内核浮层不在我们的组件树里 ⇒ **移动端要覆盖内核浮层必须用 body 级选择器**（260923 起只有组件树内样式，够不到浮层）。
移动端入口已加 `body.lake-mobile` 标记（`src/mobile/main.tsx`）。

### 5.29 工具条「自定义工具项」契约 + `unicodeEmoji` 卡是**死占位**（261010 读码 + 设备实测）

**内核怎么把 items 变成控件**（`_createToolbarUI` 160955-160974、`createWidget` 160497-160503）：
`agentConfig.<mode>.items` 的元素有三种写法 ——
① 字符串 ⇒ 查 `_descriptorDefines`（内置注册表）；
② **函数/类** ⇒ `new Cls(editor, itemId)` 再 `init()`；
③ 对象 `{clazz, pluginContext}` ⇒ `new clazz(editor, name, pluginContext)`。
之后按 `descriptor.constructor.Type` 选控件（`'Button'` / `'StatusButton'` / `'FileButton'` / `'EmojiButton'` / `'CardSelect'` / …）。

**`Button` 控件真正调用的 descriptor 接口**（159794-159883 + 控制器 160611-160651）：
`getInitUIState()` / `getUIState()` / `onEvent('click', target)` / `isReady()` / `on('statechange', fn)` /
`name` / `disabled` / `toolbarNode`（160706 写入）/ **`enable()` / `disable()` / `destroy()` / `close()` / `refresh()`**。
⚠️ **漏 `enable()`/`disable()` 会整块白屏**（设备实测 `TypeError: e.enable is not a function`：控制器在工具条
建好那一刻就逐个 `enable()`）。`icon` 给**字符串**时由内核图标组件渲染（`<m1 type={icon}/>`）⇒ 直接用内核图标名
（`editor-main-date` / `editor-main-expression` / `editor-main-attachment`，与插入面板同款）；
`tooltip` 形状 = **字符串数组**（`ToolbarUIDescriptor.getTooltip` 147920 返回 `[文案, 快捷键?]`）。
⚠️ 本包**没有导出** `ToolbarUIDescriptor`（`dist/index.d.ts` 只有 `ToolbarItemSpec` 等类型）⇒ 用方按上述接口
自实现最小基类（我方 `src/features/quickNotes/quickNoteToolbarWidgets.ts`）。

**`unicodeEmoji` 卡 = 「插入表情」占位卡，不是表情容器**（设备实测 + 读码）：
它的 `render` 写死 `createElement(m1, { type: 'card-emoji-insert' })`（200615-200625），**从不渲染 value**；
内核自己的选择器逻辑是「选中 emoji ⇒ `execCommand('insertText', emoji, pos)` ⇒ 删掉这张卡」（200891-200897）。
⇒ 在没有内核表情选择器上下文的宿主里插这张卡，只会得到一个**点不开的死框**（插入面板的「表情」项同样如此，实测两次）。
**要表情就插文本**：走内核通用插入通道 `execCommand('insertAtSelection','text/lake', frag)`（与块菜单同一个口）。
⚠️ 原生 `document.execCommand('insertText')` 在本内核模型下**不生效**（实测：选完表情正文无变化）。

**工具条条目间距**：每条内置项自带 `margin: 8px 0 8px 12px` ⇒ 每项占 **44px**（按钮 32 + 间距 12）。
9 项 = 396px > 手机写作卡内容宽 363px ⇒ 内核把最后几项收进「···」。移动端小记把间距收到 6px
（原 `src/mobile/mobile-kit.css`，261012 P5 起已收编进 `src/mobile/mobile.css`；作用域 `body.lake-mobile .mobile-qn-composer`）即一行放得下 —— 注意**桌面写作卡
根类叫 `quick-note-composer`、移动端叫 `mobile-qn-composer`**，写错作用域规则静默不生效（本轮踩过）。

**副作用（用户已知并接受，261010 定稿）**：紧凑工具条按用户指定的九项做，**不含** `cardSelect`（面板按钮），
移动端又不再展开 ⇒ **移动端小记没有插入面板入口**；而 `/` 斜杠在本构建**不可靠**（§5.23 早先实测，
261010 用 keydown + `Input.insertText` 两种注入复测**都没唤起**）⇒ 表格 / 代码块 / 公式 / 高亮块 / 分栏 /
折叠块 / 画板 / 思维导图 / 日历 / 文档引用 在移动端小记里**插不了**（**显示**不受影响：预览走内核只读兜底）。
要插这些格式目前走桌面写作卡（可展开 → 完整工具条里的面板）。**别再提议往移动端工具条加回「＋」**（用户明确否掉：突兀）。


### 5.30 移动端输入面实测：dock 是唯一入口、`/` 不可用、内核工具栏/块手柄/选区浮栏在移动端不挂载（261010 设备实测）

> 详表见 `docs/MOBILE-TECH-STACK.md` 八、覆盖矩阵；装置 `scripts/mobile-lake-coverage.mjs`。

1. **移动端编辑态没有内核固定工具栏**：`DocumentEditor` 传 `showToolbar: !editing`，而 `lakeRuntime.ts` 里
   `showToolbar === false ⇒ disabledPlugins: ["save","toolbar"]` ⇒ 编辑态 `.ne-ui-toolbar` 计数 **0**。
   桌面固定栏 27 项（撤销/重做/格式刷/清除格式/段落样式/字号/B/I/S/U/行内代码/字色(分体)/背景色(分体)/对齐/
   无序/有序/缩进/行高/待办/链接/引用/分割线/搜索/插入面板）在移动端**整条不存在**。
2. **块悬浮手柄与选区浮栏是 opt-in**（`mode === "editor" && prefs?.blockHandle` / `prefs?.floatingToolbar`）：
   移动端 prefs 只传 `fontSize/showToolbar/disableVirtualRendering/attachment` ⇒ 两个宿主计数 **0**。
   配合 §5.10（内核本身没有文本选区浮栏）⇒ 移动端**没有任何块级操作入口**（长按正文实测无菜单）。
3. **`/` 斜杠面板在移动端不可触发**：`adb shell input text '/' `（真实 IME 路径）后正文出现**字面 `/`**，
   `.ne-overlay-container` 面板计数 **0**；小记与文档都一样（用户 261010 确认）⇒ **移动端输入面 = dock**。
4. **移动端插入面板 = dock 的 11 项**（图片/拍照/附件/表格/音频/视频/高亮块/状态/引用/分割线/代码块），
   字体面板 17 项（正文 + H1–H4 + 五个行内标记 + 引用/列表/有序/待办/分隔线 + 撤销重做）；桌面插入面板 22 项里
   **缺 12 项**（分栏卡片/折叠块/画板/流程图/UML 图/思维导图/公式/文本绘图/日历/日期/表情/文档引用）
   —— 这些格式移动端**能显示、不能插入**。
5. **展示无缺口**：同一批格式在移动端全部正常渲染，含真实文件的图片/PDF 附件/音频/视频、Drawnix 画板 `canvas`、
   mermaid `svg`、表格 `table.lake-table`、折叠块、分栏、公式/日历/日期/表情卡片。

**观测（待确认，别当结论）**：内容以 `<h1>` 开头、缺 `-body` 段落的文档，出现过「标题栏对该篇、正文为空折叠块」；
同内容补 `-body` 段后移动端正常，桌面渲染一直正常，设备 DB 内容完好（无损坏）。自动化未稳定隔离 ⇒ 需人工复核。

### 5.31 移动端内嵌画板卡（Drawnix/Plait）：261019 P0 已接通编辑与文档插入

- **卡片组件按模式选**：`cards/DrawingBoard/index.ts` 的 `editorComponent: DrawingBoardEditor` / `viewerComponent: DrawingBoardViewer`；
  编辑态 `DrawingBoardEditor` 渲染 `DrawnixBoardCore` **不传 `readOnly`**，阅读态 `DrawingBoardViewer` 才传 `readOnly`。
  我们这边由 `lakeRuntime.ts` 的 `createLakeDocument(mode)` 决定，`BOARD_CARD_NAMES = {drawing-board, flowchart-board, uml-board, drawing-mindmap-board}` 走 `withCanvasWheelGate`。
- **261019 P0 已修复两个阻断点**（vendor LOCAL-CHANGES #28）：
  1. `DrawnixBoardCore` 根节点加 `data-prevent-swipe`，非只读 `.viewport-container` 加 `touch-action:none` ⇒ 移动端外壳不再抢画板横滑，Drawnix 能收到完整指针手势；
  2. 移动端创建栏不再同时写 `top:auto; bottom:14px`，保留 Drawnix 的 `top:20px` ⇒ 不再上下拉满覆盖画布。
  设备实测：画笔工具在 AVD `lake_gate` 上可画出连续笔迹；画布右拖平移、目录抽屉不出现。
- **文档插入入口**：`EditorDock` 的「更多 → 画板族」已解禁 **画板 / 流程图 / UML 图 / 思维导图** 4 项。
  正确插入路径不是 `insertCard('drawing-board', …)`，而是 custom-card 插件的正式入口：
  `insertCard('customBlock', { $name: '<卡片注册名>', $htmlStr: '', ...cardValue }, true)`；随后 `focusCard(cardId)`。
  `cardValue` 由 `core/boardDoc.ts` 的 `cardValueFromBoardDoc(createBoardDoc(preset))` 生成；flowchart/UML/mindmap 的预设模板由
  `DrawnixBoardCore.afterInit` 自动落地。
- **文本绘图（261114 解禁）**：它是独立的 `TextToDiagram` 卡片（Mermaid/Flowchart/PlantUML/Graphviz），不是 Drawnix 场景。移动端 dock「更多 → 画图族」已接正式入口：`insertCard('customBlock', { $name:'text-to-diagram', $htmlStr:'', code, type:'mermaid', cardHeight:500, showEditor:true, showPreview:true })`（卡注册名 = vendor customCard 的 `name`，**不是** slash 的 `custom-text-to-diagram`）。桌面布局是「代码｜预览」左右分栏 + 不换行工具栏，在 370px 卡里会撑破右边缘 ⇒ 移动端由 `mobile/editor/edit-surface-kernel.css` ⑥ 改工具栏换行 + 上下分栏（设备实测卡宽 368、panels flex-direction: column、文档无横向溢出）。
- **落盘实测**：4 张卡在正文中分别保存为
  `<card type="block" name="customBlock" customName="drawing-board|flowchart-board|uml-board|drawing-mindmap-board" value="data:...">`，
  value 解码后含 `$name` 与 `plaitValue`；流程图/UML/思维导图首开分别生成 31 / 36 / 26 个场景 `<g>`（含连线/节点），不是空卡。
- **仍未做**：CardResizer 的高度拖动目前仍是鼠标事件（移动端触控暂不保证可调高）。
- **文档内嵌画板卡的工具条几何（261114 用户图1「工具栏错位」）**：移动端没有 `@layer` ⇒ 依赖包 lakex-drawnix 的 `.drawnix .draw-toolbar{top:36px;left:50%;transform:translate(-50%)}` 与内核 `style.css` **同特异性且后加载**（内核样式在 DocumentEditor chunk、drawnix 样式在画板懒 chunk）⇒ 卡内创建栏被切成卡顶横轨，370px 卡里 11 项撑到 ~590px 被卡边裁掉（独立画板文件有 `mobile/board/board.css` 的宿主修复所以正常）。修法 = `mobile/editor/edit-surface-kernel.css` ⑤ + `styles/feature.css` 各一组高特异性规则，把卡内工具条钉成左侧竖向轨（`top:50%`、`left:18px`、`transform:translateY(-50%)`、卡内纵向滚动、`.stack_horizontal` row flow、隐藏 radio 的流内占位）；选择器必须用 `ne-card[data-card-name]`（卡片是自定义元素，没有 `.ne-card` 类，写错会静默不生效）。设备实测：toolbar 46×446 位于卡内、11 项全部可见；桌面同口径（现网本来就是竖轨，属显式兜底）。护栏 `mobile/editor/mobileBoardInsert.test.ts`。

### 5.32 移动端「文本增强」五项命令实测：能干活，但**内核对选区的认账有时序**（261012 设备实测）

> 装置：AVD `lake_mobile` + App `com.lakexlocalnote.electron.android` + CDP（`scripts/emu-cdp.sh 9335`）；走的是 dock 同一条路径
> `window.__mobileEditor.renderer.execCommand`，并用 `queryCommandValue/queryCommandEnabled` 回读。

**① 五项命令都有效**（返回 true 且正文确实改变）：

| 能力 | 命令 | 落盘形态 |
|---|---|---|
| 字号 | `fontsize 12/22/32/48` | `<span class="lake-fontsize-N">` |
| 对齐 | `alignment 'center'` | 块上 `style="text-align: center"` |
| 字色 | `color '#ff0000'` | `style="color: #ff0000"` |
| 背景色 | `bgColor '#ffff00'` | `style="background-color: #ffff00"` |
| 链接 | `link url,true,true` | **行内** `<a href target="_blank" data-lake-id>`（不是卡片） |

**② `lake-fontsize-N` 不是 px，禁止解析它。** 实测 12→`-9`、22→`-16`、32→`-24`、48→`-36`（≈ **px × 0.75**）；
而 `queryCommandValue('fontsize', false)` **回读的就是原始 px**（12/22/32/48 精确一致）⇒ 面板高亮/回显只能读它。
⚠️ 官方 `08 - 命令列表` 写 fontsize 取值 **10 档**（缺 48），**bundle 是 12 档** `[12,13,14,15,16,19,22,24,29,32,40,48]`
（`lakex.js` 与 `dist/index.cjs.js` 一致）⇒ 以 bundle 为准，官方文档滞后。

**③ 内核只认「真实用户选区」或内核自己建立的选区。** 纯 DOM Range（`selectNodeContents` + `addRange`）在**内核模型里不生效**：
同一批命令在这种选线下**全部返回 false**；换成真实指针选区 / `selectAllDoc` 后全部生效。
⇒ dock 的 `snapshotSelection/restoreSelection`（存的就是真实选区）方向正确。

**④ ⚠️ 从我们自己的输入框交还选区后，内核要等一拍才认（最容易踩的一条）。** 链接编辑行里点「确定」时，
「还原选区 → `execCommand('focus')` → **同一个 tick 内**执行 `link`」实测返回 **false、链接不落地**；
同样的还原与 focus、**等一拍（实测 150ms）再执行**就成功（返回卡 id 并写出 `<a href>`）。
⇒ 移动端链接确认必须**失败重试一次**（`EditorDock.confirmLink`，间隔 160ms）；桌面浮栏同 tick 执行正常，**不要**改成两边都延迟。

**⑤ `queryCommandEnabled` 在上述时序下会误报 false。** 同一时刻 `queryCommandEnabled('link')`/`('insertLink')` 都是 false，
而紧接着执行 `link` 完全成功 ⇒ **不能拿它当"能不能用"的门**（桌面旧实现正是用它把门，照搬到移动端会把可用功能整个挡掉）。
共享实现 `selectionToolbar/linkEditor.ts` 因此改为「按选区形态决定 `link`/`insertLink` 先后 + 用**命令自身返回值**判成败」；
配套：两端执行器都必须**回传内核返回值**（`useSelectionToolbar.run` / `EditorDock` 的 `useEditorExec`），
吞掉返回值就会退化成"两条都算成功" = 静默 no-op。
命令返回值的语义（实测）：`link`/`hr` 回**卡片 id 字符串**、简单命令回 `true`、失败回 `false` ⇒ 判据用 `=== false` 表示"内核明确拒绝"。

**⑥ `unlink` 在"整篇跨块全选"这种选区下返回 false。** 正常选区下的取消链接未逐项复核（登记为待验收）。

**⑦ 生成字色/背景色快捷行用的是 `src/core/colorPalette.ts` 的实色阶**（新增 `QUICK_TEXT_COLORS` 单一来源）。
⚠️ **后续已改**：移动端色板改为**照抄语雀排布**（见 §5.33），不再使用 `LakeColorBoard`；颜色仍全部取自内核色阶。

### 5.33 语雀 App 的色板实测 → 内核色阶就近映射（261012 设备采样；移动端色板照此复刻）

> 装置：用户提供 `yuque-android-1.2.2.710-release.apk`（`com.yuque.mobile.android.app`）装在 AVD `lake_mobile`，
> 编辑态格式面板展开后用 `adb exec-out screencap -p` 采样（540px 宽 / density 210 ⇒ **1.3125 px per dp**）。

**排布 = 2 行 × 7 格**（上面还有一排「字色快捷 A」＝ 默认 + 灰/红/琥珀/绿/蓝 + 背景色方块）：

| 排 | 语雀实测（7 格，从左到右） |
|---|---|
| 浅色系 | **无填充** `#FFFFFF` · 粉 `#FBE4E7` · 杏 `#FDE6D3` · 黄 `#F9EFCD` · 绿 `#E8F7CF` · 蓝 `#D9EAFC` · 紫 `#E6DCF9` |
| 实色系 | 灰 `#D8DAD9` · 红 `#DF2A3F` · 橙 `#ED740C` · 琥珀 `#ECAA04` · 绿 `#74B602` · 蓝 `#117CEE` · 紫 `#601BDE` |
| 字色快捷 A | 默认 `#262626` · 灰 `#8A8F8D` · 红 `#DF2A3F` · 琥珀 `#ECAA04` · 绿 `#74B602` · 蓝 `#117CEE` · 背景色方块 `#BFBFBF` |

**几何（实测）**：色块**圆形**，直径 **49px≈37dp**；列距 **68px≈52dp**；行距 **63px≈48dp**（排间净空 ~11dp）。

**★ 关键发现：语雀用的就是同一套 lakex 色板** —— 实测默认字色 `#262626` 与背景色方块 `#BFBFBF`
**逐字节等于**内核色阶 `COLOR_BOARD_GROUPS[0]` 里的值（ΔE 0.0 / 0.9）。其余色按 Lab ΔE 就近取内核色：

| 语雀 | 内核（取用） | ΔE | | 语雀 | 内核（取用） | ΔE |
|---|---|---|---|---|---|---|
| #FBE4E7 | #FFE8E6 | 2.9 | | #D8DAD9 | #D9D9D9 | 0.9 |
| #FDE6D3 | #FFECE0 | 4.4 | | #DF2A3F | #FF4D4F | 10.8 |
| #F9EFCD | #FFEFD1 | 3.0 | | #ED740C | #D46B08 | 9.0 |
| #E8F7CF | #E4F7D2 | 2.1 | | #ECAA04 | #D4B106 | 14.3 |
| #D9EAFC | #DEE8FC | 2.6 | | #74B602 | #73D13D | 13.8 |
| #E6DCF9 | #EFE1FA | 3.2 | | #117CEE | #096DD9 | 6.3 |
| | | | | #601BDE | #722ED1 | 14.9 |

**口径（用户 261012 定）**：**色板照抄语雀的排布与格数，但颜色一律取内核色阶、不自己造色** ⇒ 落在
`src/core/colorPalette.ts` 的 `MOBILE_BOARD_LIGHT` / `MOBILE_BOARD_SOLID` / `QUICK_TEXT_COLORS`（颜色字面量只在该文件）。
移动端色板**不再使用** `LakeColorBoard`（内核色卡是 10 列 × 7 组 ≈ 70 色，与语雀 2×7 的观感与触达尺寸都差很远）；
复刻件在 `src/mobile/editor/EditorDock.tsx` + `editor-dock.css`，**应用语义仍复用** `colorApplyCommand` + `colorMemory`
（清除/无填充、最近使用色、持久值与视觉值的区分都走同一套）。副作用：面板内容高度 **875px → 489px**。

**两处 ΔE 偏大、可人工换档**（留档，未改）：`#ED740C` 取 `#D46B08`（ΔE 9.0，视觉偏棕；次优 `#FA8C16` ΔE 10.2 更接近语雀的亮橙）、
`#DF2A3F` 取 `#FF4D4F`（ΔE 10.8，视觉偏亮；`#F5222D` ΔE 17.0 但更接近语雀的绛红）。

### 5.34 内核两族 mount 类与「桌面引擎几何」在移动端的实测（261013；设备实测 + 读码）

**① ne-doc-major-editor-mobile / ne-doc-major-viewer-mobile（156 / 203 条）：实测零收益 ⇒ 不启用。**
这两族几乎全部（editor 156/156、viewer 201/203）挂在 `.ne-paragraph-spacing-relax.ne-typography-classic` 上；
而我们运行的实例是 **`ne-typography-traditional`**（设备实测 `.ne-viewer` 类名 = `ne-viewer lakex-default-theme fz16 ne-viewer-layout-mode-fixed ne-typography-traditional`）
⇒ 选择器根本不匹配。设备实测：给宿主加上 `ne-doc-major-editor-mobile` 后，h1 / p 的 font-size / line-height / margin **逐项不变**。
⇒ 这两族**不是**可用的「现成移动端排版」，别再当低成本抓手提（AGENTS §3#17：证不了收益就不做）。

**② ne-doc-major-viewer（19 条）：官方要求阅读器带它，我们 viewer 用的是 editor 类 —— 但移动端直接换类是净负。**
- 官方文档 59 要求「阅读器容器带 `ne-doc-major-viewer`、编辑器带 `ne-doc-major-editor`」。
- **读码核对**：非 -mobile 的 `.ne-doc-major-editor` 规则共 160 条，其中**指向 `ne-viewer` 的 0 条** ⇒ 换类不会丢任何阅读态样式。
- 但那 19 条**全部按桌面 750 版心**写：`.ne-viewer-body{padding:0 50px}`（412px 屏上正文只剩 312px）、
  `ne-table-hole.ne-full-width ne-table-wrap{min-width:750px}`、`ne-root-card-hole.ne-full-width > ne-card{min-width:750px}`
  （后两条在手机上必然溢出，且会被我们的 `.ne-editor-wrap{overflow-x:hidden}` 静默裁掉）。
- ⇒ 移动端要换必须**同时中和这三条**，收益（4 条 `ne-*-hole.ne-full-width{max-width:100%}`）与新增复杂度不成比例 ⇒ **本批不做**；
  桌面端换类才可能吃到「750 版心」的正当收益 ⇒ **留给桌面会话单独验收**（本条即实验记录）。

**③ 引擎几何残留（已修）：`.ne-layout-mode-fixed/.ne-layout-mode-adapt .ne-engine { min-height:1024px; padding:20px 70px 90px 70px !important }` 是按桌面写的。**
我们原先只压了左右内距 ⇒ 手机（视口约 790）上短文档会多出约 230px 幻觉滚动，再叠加 90px 底内距＝双份底部空白。
设备级联实测（把合成的 `.ne-layout-mode-fixed > .ne-engine` 放进 `.mobile-doc-body` 读计算值）：
改前 `min-height:1024px` / `padding-bottom:90px`；改后（`mobile.css` 加 `min-height:0!important; padding-bottom:0!important`）= **0 / 0**。
小记写作卡用的是 **note 版式**（`.ne-doc-note-editor`），引擎几何是 16/8/24、min-height 实测 336.9px（不是 1024）⇒ 不受本条影响。
- **桌面同样中招（261111）**：桌面文档面板可视高常 < 1024（本机 706）⇒ 空文档 scrollHeight 1025 / clientHeight 706，凭空多出 **319px** 可滚区（用户报「新建的文档什么都没写就能往下滚」）。
  修法在 src/styles/app/editor.css（legacy 层、晚于内核样式导入 ⇒ 普通声明即可胜）：文档版式四层盒子 .ne-editor-outer-wrap-box / .ne-editor-wrap-box / .ne-editor-box / .ne-engine-box 钉 height:100%，引擎 .ne-engine { min-height:100% } ⇒ 引擎撑满可视区、内容多时继续长。实测 706 可视区：overflow 319→**0**、engine 1024→**705**。
  **不能只写 min-height:0**：引擎只剩内容高（177），正文下方空白区点不到光标（实测点到的是 .lake-selection-toolbar-host）。移动端能归零是因为手机面板另有整屏容器；桌面要的是「填满可视区」。
  作用域限 .lake-editor-mount.ne-doc-major-editor（小记 note 版式的 40vh 口径不动）。

**④ 为什么这里必须 `!important`（机制，别记错）**：内核 CSS **未分层**（由内核/入口直接注入），我们的移动端样式在 `@layer` 里。
按 CSS Cascade 5：**普通声明：未分层 > 分层**；**`!important` 声明：分层 > 未分层（层序反转）**。
所以「分层里的 `!important`」能压未分层的内核 CSS，而分层里的普通声明压不过 —— 这是 `mobile.css` 那 18 条 `!important` 的共同由来。

### 5.35 内核「表情面板」的类契约 + 我方姿势（261013 复用 → **261014 桌面已解耦**；读码 + 设备实测）

**结论：内核表情面板不是导出的组件，但它是一套「类名即契约」的 DOM + 已随内核分发的 CSS ⇒ 可以整体复用。**

**① 它不是公开组件**：`vendor/lakex-doc-react/dist/index.d.ts` 里**没有任何 emoji / picker 导出**；面板是内核内部 React 件
（props 有 `emojiGroups` / `onEmojiSelect` / `disableRecent` / `disableTabs`；`_renderFooter` 里 `tabs = Object.keys(emojiGroups)`，
有最近记录时才前置「最近」），只在点击 `unicodeEmoji` 占位卡时才由内核挂出来（§5.29）⇒ **不能 import，但可以照它的 DOM 结构自己渲染**。

**② 类名族（`dist/style.css` 共 21 条规则，已随我们的构建进包）**：
`.ne-ui-unicode-emoji-panel`（418px / radius 8 / 自带边框 + 投影 + `--lakex-editor-background-foreground` 底）＞
`-panel-header`（padding 16 16 0，内放 `-search`）· `-panel-content`（**固定高 266px** + `overflow-y:scroll` + padding 0 16）＞
`-group` ＞ `-label`（caption 色 / 12px）+ `-content`（**只写 `display:grid`，列数由 JS 内联 `repeat(N, 1fr)` 给**）＞
`-item` ＞ `span`（**32×32 / radius 4 / font-size 26px** / hover 用 `--lakex-editor-background-primary-hover`）；
`-panel-footer` ＞ `-tabs`（flex / space-between / gap 10）＞ `-tab-item`（26 高 / min-width 40 / **选中 700 字重 + text-color**）。

**③ ⚠️ 复用姿势已于 261014 **废弃**（桌面也不再复用内核类；①②仍是内核事实，保留）**：
261013 桌面那份确实按 §5.24 noteRefCard 的姿势复用过（`surfaceClassName="ne-ui-unicode-emoji-panel"` + `className="lakex-default-theme"`）；
**261014 用户点单「这两个面板可以分离了，做到互不影响」后解耦**：
· 根因 = 复用只能靠**全局覆盖**（`.ne-ui-unicode-emoji-item > button` / `-tabs` / `-search input`，写在未分层文件里）
  与**给该表面钉 5 个 `--lakex-editor-*` token** —— 这两样**同时命中文档里内核自己的表情面板**（内核在正文里用同一套类挂它自己的面板）。
· 现在（自有面板）：表面走 Overlay 默认的 `.ln-popover`、输入走 kit 的 `.ln-input`、类型页签走 kit 的 `.ln-tabs`，
  两页（表情符号 / 图标）的网格在 `src/components/ui/nodeIcon.css`；**几何沿用原观感**（418 宽 / 内距 16 / 正文固定 266 高 / 8 列 / 32 格）
  ⇒ 不依赖任何内核 token，三主题一律由 `--lake-*` 决定。上面那 3 条全局覆盖与 5 个 token 已删除。
· 内核这套类**现在只属于内核自己的面板**（移动端 261013 起也是自有的微信样式面板）⇒ **别再加耦合**。
· **261015 桌面应用层更新（含第二轮用户截图修订）**：顶部页签栏右侧（`.ln-tabs__action` / `.ln-btn--ghost`）为EyeOff +「移除」，两页共用；底部仅保留表情分组跳转。自定义图标走`NodeIconGlyph`的**飞书参考浅渐变圆角底块 + 白色线性轮廓**，选择器/目录/标签单一来源，八档底色三主题同源；32×32圆角方色板按用户截图排列，显式code保持落库色号独立于展示顺序。隔离Electron `lakexlocalnote-electron://app`实测：表情页418×392 / 图标页418×358，正文仍266高、表情仍26px/1055格；渐变预览与两页移除落库正常。来源：`src/components/{app/Sidebar.tsx,ui/NodeIconGlyph.tsx,ui/nodeIcon.css}` + `.css-audit/node-icon-soft-261015/results.json`（真实点按/计算值/截图）；旧实色证据在`.css-audit/node-icon-tile-261015/`。未改内核API或样式。
· **261015第三轮交互**：目录选择器选图标/表情/移除后保持打开，用更新的picker值即时更新选中格；仅点击外部（含其他浮层）/Esc关闭。实现是Sidebar + Overlay既有外点机制，不影响正文内核表情面板；运行时证据`.css-audit/node-icon-stay-261015/results.json`。
· **261015第六轮应用层定位**：目录图标选择器不再按鼠标点击点定位，改为真实图标元素锚点 + `usePopoverPosition`既有右侧定位，距图标右缘8px。底部/窄窗仍不遮挡锚点；1315×860/760×600/560×600实測相交面积0。色板在采样渐变基础上累计混白约41%。来源`Sidebar.tsx` / `themes/base.css` + `.css-audit/node-icon-anchor-261015/results.json`；不涉及内核改动。
· **261015第七轮应用层图形尺寸**：`NodeIconGlyph`两类共用1.15em居中槽，图标缩小、表情字号放大。目录两类17.82px / 标签两类14.95px；选择器图标底块23px，表情选择格仍26px字号。来源`NodeIconGlyph.tsx` / `nodeIcon.css` / `themes/base.css` + `.css-audit/node-icon-size-261015/results.json`（真实Electron计算值/截图）；不影响内核表情组件。
· **261015移动节点能力接入（用户追加定稿）**：移动`ui/NodeIconPicker.tsx`/`NodeIconGlyph.tsx`/`nodeIcon.css`自有实现，40图标/8浅渐变，节点表情页不import输入态`EmojiPanel`、不使用`mb-emoji-*`类。只共享资源表与编解码，最近记录写`icon`桶；文内输入表情组件未改。两端共同初始页判据`nodeIconPickerMode(nodeType)`：笔记本/分组→图标，所有文档类型→表情（不被当前值覆盖）。知识库、目录、标签列表、新建知识库预览都解析短图标值，选后保持打开。专用Android设备实测来源`.css-audit/mobile-node-icons-261015/{results.json,desktop-defaults.json,create-scroll.json,*.png}`；无内核API或正文改动。
· **261015最新桌面位置修订**：节点选择器真实锚点改为整条`.tree-row`，**贴齐该行左缘，在整行下方8px**（跟随缩进，替代上面的右侧方案）。共用定位`side:"below-fixed"`限制剩余高度，不翻到行上方，内容可滚；其他面板默认定位保留。色板回调深一档（采样版累计混白约30%），两端同档。真实Electron的行名/图标未被面板覆盖、靠底三宽可滚选最后项，来源`.css-audit/node-icon-below-261015/results.json`；仍不涉及内核改动。
列数：**桌面 8 列**（418 − 32 内距 = 386 ⇒ 格宽 ≈48，与内核截图一致）。
⚠️ **移动端最终没有走这条复用路线**（用户 261013 第二轮改口："移动端做成微信样式、分类放顶部，更适合输入"）⇒ 移动端是**自有的微信样式面板**
（261013当时形态：顶部分类按钮 + 选中浅底、正文灰底大格子/表情28px）—— **不复用内核类，也不需要那3个内核token桥**。261015起节点设置使用上面的独立`MobileNodeIconPicker`，文内输入仍使用自己的`EmojiPanel`；两者互不引用。
⇒ §5.35 的正文分两部分：①② 是**内核事实**（长期有效）；③④⑥ 是**当年的复用姿势**（261014 起作废，留作历史与教训）。

**④ 两处内核 CSS 的坑（261013 我们曾就地纠偏；261014 解耦后**与我们无关**，仅记录内核事实）**：
· `-tabs` 写的是 **`overflow-y: scroll`**（横向 tab 行，显系笔误）⇒ 带「最近」共 9 个 tab 时会**溢出到面板之外**；补 `overflow-x: auto`。
· 搜索框是内核**内部输入组件**（自带满宽/边框/内距），我们渲染原生 `input` ⇒ 需自己补盒子（宽度/内距/边框/圆角）。

**⑤ 设备实测（261013；隔离桌面实例 + 门禁 AVD + 用户 AVD）**：
· **桌面**（复用内核面板）：418×266 / 32px 格 / 26px 表情 / 选中 tab `700` / 三主题面板底 `#fff`·`#1e1f23`·`#fff`；
· **移动**（微信样式）：分类按钮 **44×44**、格子 **51×44** / 表情 **28px** / 正文底 `--lake-bg-block`(`rgb(244,246,248)`) / 分类 10 个（搜索·最近·8 组）横向可滚。
两端入口：桌面=目录行首图标本身；移动=目录每行**⋯→设置图标**（文档/分组）、首页知识库卡片**长按→设置图标**（笔记本）、新建知识库里的选择图标。移动目录的笔记本图标只展示，编辑入口在首页长按（用户261014定稿）。

**⑥（261014 起作废，仅留教训）⚠️ 这些 token 是「编辑器挂载时才注入」的 ⇒ 当年复用内核表面的那份面板会**间歇性变透明**（261013 用户实拍 + 复现 + 已修；解耦后自有面板走 `.ln-popover` + `--lake-bg-panel`，不存在该问题）**：
内核把 schema（`.lakex-default-theme{ --lakex-editor-*: … }`）作为 `<style>` **在编辑器初始化时**注入（实测页面里同时存在 HEAD 与编辑器子树两份，**没有编辑器时 tag 数 = 0**）。
⇒ 那一刻面板的 `background-color: var(--lakex-editor-background-foreground)` **失效**（computed = `rgba(0,0,0,0)`），整块**透明**、底下的树行/正文透出来；
等有编辑器挂载后又「自己好了」—— 所以是**间歇**的（复现：全新实例刚启动、tag 数 0 时 `panelBg=rgba(0,0,0,0)`；禁用那两份 style 后同样复现）。
**修法**：在**未分层**的 `src/styles/kernel-theme.css` 里给这个表面**钉住 5 个 token**（`.ne-ui-unicode-emoji-panel.lakex-default-theme{…}`，值走 `--lake-*`）——
未分层才能在 cascade 里压过内核自己的 0-1-0 普通声明（层序优先于特异性），0-2-0 + 只作用于该浮层 ⇒ 不进编辑器树。
修后实测：**把内核那两份 style 禁掉，面板依旧实心**（`panelBg=rgb(255,255,255)`，caption = 我们的 `--lake-text-3`）。
⇒ 通用教训：**凡是我们自己渲染、却依赖内核注入 token 的表面，都要显式钉一份兜底**（`noteRefCard` 那两个浮层同理，只是它们恰好没被发现在无编辑器时打开）。

**⑦ 一处有意偏离内核的行为（用户 261013 定）**：内核的页脚 tab 是 `Object.keys(emojiGroups)`，**只有存在最近记录时才前置「最近」**（`_renderFooter` 里 `!disableRecent && i.length > 0` 才插入）；
我们两侧面板**始终显示「最近」**（空的也留位置，并给一句「用过的图标会出现在这里」）—— 理由是"面板上看不到就等于没有这个能力"。记录在此，避免下次核对内核行为时误判成我们的 bug。

**⑤ 复查命令（只读）**：`grep -c 'ne-doc-major-editor-mobile' vendor/lakex-doc-react/src/assets/lakex-doc.css` ·
`grep 'ne-doc-major-editor-mobile' … | grep -c 'ne-typography-classic'` · `sed -n '5095,5100p' …/lakex-doc.css` ·
`grep -n '^\.ne-doc-major-viewer[ ,{]' …/lakex-doc.css`

### 5.36 面板命令后内核会**抢回焦点** ⇒ 移动端输入法闪出、面板塌陷（261014 设备实测；已在本层收口）

**内核行为（AVD lake_mobile / adjustResize，CDP 事件日志实测）**：在 dock 面板里执行任意一条命令（本例
`execCommand('insertAtSelection','text/lake','<span>😀</span>')`）后，内核会把焦点抢回正文 `ne-engine`：
**一次点按触发 2–3 次 `focusin`**（实测 t+145ms、t+254ms、t+4554ms 各一次，中间夹我们自己的 blur）。若此时没有拦住，
Android 认为"用户要输入"⇒ 输入法弹出（窗口 innerHeight **842 → 530**）。

**我们这层的连锁反应（= 用户看到的"表情栏闪烁"）**：面板高度由 `--kb-offset` 驱动
（`usable = max(0, innerHeight - base + panelHeight)`，语义 = 面板"接管"键盘让出的区域；`.med-panel{height:var(--kb-offset)}`）⇒
输入法一弹出，这个值从 **312px 塌到 0px** ⇒ 面板整块消失（实测 `panelH 312 → 1`），等 blur 生效、输入法收起（约 200ms）再恢复。
原兜底是 `keyboardOpen` 的 effect（`useKeyboard` 报告键盘弹出后再 blur）：实测 **t+1247 才 blur**（`focusout` 时
innerHeight 已是 530、`win-resize` 已在 t+1310 发生）⇒ **晚约 1s，必闪**。

**收口（单一来源 = `EditorDock` 既有的 focusin 守卫）**：非"用户手指点正文"的聚焦，在**面板开着**时于 focusin 的
**同一个任务内**立刻 `blurActiveEditable()`（面板态用 ref 镜射——监听只挂一次）；用户点正文 → 仍按原语义收面板。
护栏 `src/mobile/editor/dockPanelFocusGuard.test.ts`（6 例，自证：改回旧写法 ⇒ 2 例红）。

**⚠️ 与守卫配套的一条硬约束：面板态必须"同步"写进 ref，且只有 `setPanel` 一个写入口。**
`togglePanel` 收起面板是 `setPanel(null) → focusEditor()` **同一个 tick**（要"键盘与面板动画同时开始"）；若 ref 靠 React 渲染才同步，
守卫在那一刻读到的还是旧面板态 ⇒ **把刚 focus 起来的键盘又收掉 ⇒ 收起面板后键盘回不来**（本修复自查发现的真回归，已用
"同步写 ref + 单一写入口"修掉，并用设备实测复核：收起面板后 innerHeight 842 → **530**、焦点回 `ne-engine`、面板 `data-panel=none`）。
⇒ 以后新增面板态写入点，一律走 `setPanel`。

**修后设备实测（同脚本同入口，两处入口都测)**：
· 小记写作卡：`focusin` 3 次，每次 **5–20ms 内**被 blur；全程 **0 次 `resize`/`visualViewport.resize`**、
  innerHeight 恒 **842**、`--kb-offset` 恒 **312px**、`panelH` 恒 312 ⇒ 不闪；
· 文档编辑器（探针文档，测完已移回收站）：`panelH` 恒 **280** / `--kb-offset` 恒 280px / innerHeight 恒 842 / **0 次 resize**。
（对照：修前同一脚本测得 `win-resize` 530 → 842、`panelH` 312 → 1 → 312。）

**口径**：面板的语义是"占住键盘区 = 键盘不显示"（用户 260914 定）。任何让正文重新拿到输入焦点的内核行为都必须在这一处被吞掉；
**不要**去改 `--kb-offset` 的公式 —— 公式本身是对的（键盘真弹出来时面板确实该让位），错的是"让键盘弹出来"这件事发生了。

### 5.37 内核 note 版式的 `min-height: 40vh`：**40vh 跟视口走** ⇒ 移动端"键盘⇄面板"切换时写作卡会长高（261014 设备实测；已收口）

**内核规则（vendor `lakex-doc-react/src/assets/lakex-doc.css:6205`）**：
``.ne-doc-note-editor .ne-note-ui .ne-engine { min-height: 40vh }`` —— 小记用的 **note 版式**给引擎一个按**视口**算的最小高。

**为什么在移动端会坏事**：Android adjustResize 下**只有输入法会让 WebView 变矮**（实测 842 → 530），
我们自己画的面板（`.med-panel`，fixed 占键盘区）**不让视口变矮**。于是：
- 输入法态：40vh = **212px**；面板态：40vh = **337px** ⇒ 小记写作卡 **320 → 428**（用户报的"编辑区跳动"）。

**收口口径（我们这层，不动 vendor）**：把 40vh 换成**稳定外壳高的 40%** ——
``.quick-note-editor .ne-doc-note-editor .ne-note-ui .ne-engine { min-height: calc(var(--mb-app-h, 100%) * 0.4) }`
（`--mb-app-h` = 键盘收起时的外壳高 − 当前底部占用，由 `EditorDock` 在 `useLayoutEffect` 里写到 `:root`；
选择器必须比内核那条更具体：`body.lake-mobile` 前缀 = 0-5-0 > 内核 0-3-0）。
修后设备实测：两种状态下引擎 min-height 恒 **212px**、写作卡恒高（398），切换不再跳。

**同源教训（一般化）**：凡是**内核写的 vh / dvh / %** 定高，在移动端都可能在"键盘⇄面板"切换中变形。
判据 = **问它按什么基准算**：按视口算的（vh/dvh）一律要换成按我们的稳定外壳算（`--mb-app-h`）。
另有同类：`.mb-emoji-body { height: 42vh }`（只在面板态出现，视口恒 842 ⇒ 目前无碍，登记备查）。

**② 内核 note 版式的**滚动口高度与上限**也是按视口算的（261014 深挖到的真凶）**：
`.ne-editor-wrap-content`（note 版式里**真正滚动的那个元素**，`overflow-y: auto`）实测：
- `clientHeight` = **260（键盘态 530）⇄ 572（面板态 842）**，`max-height` 计算值 **260.286px ⇄ 572.286px**（≈ 视口高 − 270）；
- 视口一变内核就**重新锚定**：`scrollTop 1264 → 978`、正文首块位移 **285px** ⇒ 这就是用户报的"长内容下编辑区还在跳"
  （短内容看不出来：没超出一屏时它不滚）。

**收口（我们这层，CSS 钉住容器链 + 解除上限）**：
```css
body.lake-mobile .quick-note-editor > .lake-editor-mount { flex: 1 1 auto; min-height: 0; height: 100%; }
body.lake-mobile .quick-note-editor .ne-editor,
body.lake-mobile .quick-note-editor .ne-editor-body,
body.lake-mobile .quick-note-editor .ne-editor-wrap,
body.lake-mobile .quick-note-editor .ne-editor-wrap-content { height: 100%; min-height: 0; box-sizing: border-box; max-height: none !important; }
```
- `max-height` **必须 `!important`**：那条上限来自内核注入的样式，普通声明压不过（我们 0-5-1 也没赢）；
  这正是「目标是内核/第三方样式」的例外（AGENTS §3#14）——夹取本身在移动端就是错的（高度由外壳 `--mb-app-h` 给定）。
- **自证（设备实测）**：改前 `wrap.clientHeight 260 ⇄ 306`、首块 Y 位移 46px；改后**键盘态/面板态/收回态三者
  `clientHeight=306 / scrollTop=1218 / engTop=-1141 / firstBlockY=-1125` 逐项完全相同（位移 0）**。
- ⚠️ 另一条同批教训：**不要给它再加第二个滚动容器**。我一度把 `.quick-note-editor` 也设成 `overflow-y:auto`，
  两层滚动打架（外层 st 0 → 239、sh 318 → 584）——内核的滚动口就让它滚，我们只负责框住高度。

### 5.38 移动端「收输入法但**留住光标**」：`inputmode="none"` + blur/focus（261014 设备实测；两轮才收口）

**要解决的问题**：dock 面板要占住键盘区（面板展开时键盘不显示），但**正文的光标必须留着** ——
用 `blur()` 收输入法会把焦点与光标一起收掉（用户原话："点了 ＋ 之后编辑区的光标会消失"）。

**实测口径（AVD lake_mobile，纯 JS 可做，不需要原生插件）**：给内核正文宿主（`.ne-engine`，即 contenteditable）
加 `inputmode="none"` 再 `blur() → focus()`：

| 状态 | innerHeight | activeElement | 选区 | 光标矩形 |
| --- | --- | --- | --- | --- |
| 聚焦（键盘开） | 530 | `.ne-engine` | 有 | [164,182] |
| **加 inputmode=none + blur+focus** | **842（键盘收了）** | **`.ne-engine`（焦点还在）** | **有** | **[164,182]（逐项不变）** |
| 去掉该属性 + blur+focus | 530（键盘回来） | `.ne-engine` | 有 | [164,182] |

**两条必须记住的坑（都踩过，别再犯）**：
① **不要用布尔量判「用户点了正文」**：面板期正文一直有焦点，点它**不会再触发 focusin**；而那个布尔量会被上一次点击留下 `true`，
   再被**我们自己**抑制输入法时的 blur/focus 触发 ⇒ 误判 ⇒ **面板开了 ~630ms 自己关掉**（逐帧时间线实测：
   `mode=insert/panels=1` 只维持了 630ms 就变回 `none/0`）。⇒ 判据放 **pointerdown**、只用当次事件；
   focusin 分支只服务「内核命令后抢焦点」这一件事，且**只写 `inputmode` 属性、不 blur**。
② **抑制函数自身要防重入**：blur/focus 会**同步**触发 focusin，若 focusin 分支再调抑制函数 ⇒ 无限递归。
   用模块级 `inSetback` 标志包住（本仓已加，落点 `src/mobile/editor/useEditSurface.ts` 的 `suppressImeNow`）。
   P2/P3 之后这三件事（外壳高度 / 面板状态机 / 输入法抑制与焦点守卫）**只有 useEditSurface 一个实现**，
   几何算术在 `editSurfaceModel.ts`（纯函数 + 单测），内核几何收口在 `edit-surface-kernel.css`（doc/note 共用 marker）；
   行为由 `scripts/mobile-audit/edit-surface-invariants.mjs` 的五条不变量卡住（261112 重标定：I1 改为「面板态稳定 + 收回后恢复」，见 §5.38.1）。
③ 收面板要收敛成**一个出口**（`closePanel()`：× / 再点 ＋ / 用户点正文三处共用）：`setPanel(null) → focusEditor()`
   （后者负责清抑制 + 重新聚焦把键盘放回来）→ 等键盘真回来再清占位（§5.36 的口径）。

### 5.38.1 展开键盘必须先摘 `inputmode`；稳定外壳高会被 IME 过渡的 `innerHeight` 污染（261015 用户报「键盘只能收不能展」）

**现象**：⌨ 按钮「有键盘时点一下能收、没键盘时点一下不弹」（用户报）。两层根因，都在设备上量出来了：

1. **展开路径漏了"摘抑制"**：收键盘走 `suppressImeNow(true)` —— 它给正文宿主写 `inputmode="none"`（这是"留住光标"的关键）。
   展开时只 `focusEditor()`、**没摘掉该属性** ⇒ 系统认定该宿主不接受软键盘，`focus()` 也不弹
   （修复前两连点实测：`ih` 仍 842、`inputmode` 仍 `none`、按钮标签仍「展开键盘」）。
   ⇒ 正确顺序：**先 `restoreIme()`（摘属性 + blur/focus），再聚焦**；再补 `showNativeKeyboard()` 作兜底（程序化 focus 不保证弹）。
2. **稳定外壳高基准被污染 ⇒ `keyboardOpen` 永久为真**：`viewportShell` 的"单调取历史最大值"会被
   **IME 过渡里单独失真的 `window.innerHeight`** 记牢（本机反推：基准 **866**，真实稳定值 **842**；
   由 `--mb-app-h` / `--kb-offset` 两组读数 + `capturePanelHeight` 的下限 280 解出）。一旦记进去就再也降不下来
   ⇒ `keyboardOpen = shellHeight() − innerHeight > 8` 恒真 ⇒ ⌨ 永远走「收键盘」分支、永远弹不出来。
   ⚠️ 这个污染**不表现在几何上**：`--mb-app-h = shell − occupation` 里两项互相抵消、恒等于 `innerHeight`
   （所以界面看不出来，是"点一下没反应"这种纯行为缺陷 —— 只看截图/Stylesnap 是发现不了的）。
   **修法**：`noteViewport(innerHeight, visualViewport.height)` —— **只在两通道一致（差 ≤8px）时才抬高基准**；
   两通道在 adjustResize 下恒等、edge-to-edge 下只差键盘高，正好拿来做一致性校验（不引入新机制）。
   **判据**：`scripts/mobile-audit/keyboard-toggle.mjs`（K1 收+留光标 / K2 弹+摘属性 / K3 可反复开合）
   **必须与 `edit-surface-invariants.mjs` 联跑**（稳定外壳高是它的地基：I1 自 261112 重标定为「面板态稳定 + 收回后内容区高度严格回原值 / 滚动位移 ≤120px」——261014 的「三态逐项相同」前提已被全屏写作卡 + 覆盖式面板取代）。
3. **面板开着时 ⌨ 不能走「只收键盘」那条路**（261015 用户报「点了 ＋/T 再点键盘 ⇒ 一块空白」）：
   `closePanel("hide")` 的设计语义是"**无面板时**只收键盘、留住光标"；面板开着用它 ⇒ 面板虽然关了，
   但**占位要等 2.5s 兜底才释放、且键盘不回来** ⇒ 用户看到的正是那块空白
   （实测：点后 0.3s / 1.2s 都还是 `--kb-offset:280px / --mb-app-h:562px / inputmode:none`，直到 3.0s 才复位）。
   ⇒ **面板开着时 ⌨ 必须走 `closePanel("restore")`**（与 × / 点正文同一条路：关面板 + 放回输入法）。
   修复后实测：0.3s 内即 `ih 530 / --kb-offset 0 / inputmode null`、面板关闭、工具栏回到键盘上方，**无空白**。
   判据：`dockPanelFocusGuard.test.ts` 断言该分支为 `closePanel("restore")`，且仓内不再有 `dismissKeyboard`。

### 5.39 内核「查找替换」面板：开箱可用，但只有真实按键能唤起（261016 实测；**宿主入口评估后不做**）

**内核能力**：插件 `search`（`toolbar: 'search'`，命令 `search`/`replaceText`/`replaceAll`）自带完整面板 `.ne-ui-search-panel`：
「查找 / 替换」两个页签、`请输入` 输入框、命中计数（`N/M`）、上一个/下一个；输入即高亮。热键由它的 toolbar descriptor 注册：
本构建开着虚拟渲染 ⇒ 热键是 **⌘F**（源码 `virtualRendering ? ['cmd','F'] : shift+cmd+F`）。该命令族**不在官方 08 命令列表**里。

**四条实测（隔离 lakexlocalnote-electron://app + CDP，261016）**：
1. **只有真实按键能唤起**：trusted 按键可打开；页面内 `new KeyboardEvent(...)`（untrusted）无效。
2. **没有可编程的打开口**：`hotKey` 插件自身**未注册 service**（`kO({ pluginName: 'hotKey' })` 无 `service`）；
   `renderer._$services[]` 里能扫到 hotKey 管理器（有 `triggerHotKey`/`getKeyByName`），但 `triggerHotKey('openSearchPanel')` 返回 undefined、面板不出现。
3. **要求编辑器持有焦点**：焦点在顶栏按钮上时 ⌘F 无反应（要 `.ne-engine` 持有焦点）。
4. `search`/`replaceText`/`replaceAll` 的入参是**选区/ranges**（`execute(e,t,n)` 里 `t.forEach(range)`），不是关键词 ⇒ 可复用单位是「面板」，不是命令。

**结论（用户 261016 定）：宿主不做入口。** 内核查找替换**当前即可用**（⌘F，面板自带高亮与计数），
为它做"顶栏按钮 + 主进程注入 trusted ⌘F"属于多余（该实现曾提交为 `d62d06e`，已整体回滚）。
移动端同样不做：工具栏被关（`disabledPlugins:["save","toolbar"]`）⇒ descriptor 不注册、无面板也无热键；要做只能自研。

**261029 更新（移动端已接内核查找，UI 仍自研）**：上面「要做只能自研」指的是**面板**；命中计算不必自研 —— 运行时实测移动端编辑器实例里仍挂着内核 search 服务，路径（私有）：
`editor._$commandUnderlay._renderer.getService({ value: 'ISearchService' })`。
服务提供 `onSearch(query)` → context：`count`（命中数）、`jumpTo(index, true)`（切到第 N 个，内核负责高亮与滚动）、`destroy()`；
这正是桌面工具栏查找面板内部用的同一套逻辑（见 yuque-re/kernel 的 `LAKEX-CAPABILITY-MAP.md`：无**公开**命中定位 API，但服务实例可这样取到）。
移动端 `MobileFindBar` 现为「内核优先 + DOM 降级」：取不到服务（内核升级/异常实例）才退回原 TreeWalker + CSS Highlight 实现，不白屏。
设备实测（lake_gate，261029）：编辑态输入「查找」→ `1/3`（内核高亮：当前条红/其余黄）→ 下一个 `2/3` → 关闭正常；`onSearch/jumpTo` 均成功。
⚠️ 这是**私有路径**，内核升级（vendored v1.99.0）时必须重验；契约测试用假编辑器锁形状，运行时取不到即自动降级。

**移动端（261016 已落地）**：移动端关掉了工具栏插件 ⇒ 面板与热键都不存在 ⇒ 宿主自研 `src/mobile/editor/MobileFindBar.tsx`：
DOM 文本节点扫描（移动端文档 `disableVirtualRendering:true`，整篇正文在 DOM 里）+ CSS Custom Highlight API 双高亮（全部/当前）+ `n/m` + 上/下一个；
入口 = **工作区顶栏右上角**（工作区胶囊是定稿四格、不放搜索）。设备实测：搜「人类」`1/3` → 下一个 `2/3` → 关闭后 `CSS.highlights.size=0`；
移动 6 态快照门禁因顶栏多一个按钮而按配方重烤基线，冷启动后 0 差异。
（附录·实现备忘：那次回滚掉的姿势 = 渲染层先 `execCommand('focus')` 再把焦点交给主进程 `webContents.sendInputEvent({ keyCode: 'F', modifiers: ['meta'|'control'] })` 注入 trusted 按键；
若将来移动端要复用内核面板，这条是唯一可行路径。另注：让出一拍**不要用 `requestAnimationFrame`** —— CDP 依附/隐藏窗口下 rAF 不触发，会静默失效。）

### 5.40 图片放大预览：本构建**不派发** `envAdapter.previewImgs`（261016 实测；B8 结案）

**内核侧静态事实**：`envAdapter.previewImgs(imgs, index)` 是官方适配口，内核把它当**编辑器事件**转发
（bundle @1482481：`editor.on('previewImgs', (e,n) => t.previewImgs(e,n))`）；图片卡选项默认 `allowClickToMaximize: true`（bundle @5865257）。

**两条实测（隔离 `lakexlocalnote-electron://app` + CDP）**：
1. 在活动宿主内挂 `editor.on('previewImgs')`，对 inline 图片卡（64×64 真图，鼠标落在其中心）真实点击 ⇒ **事件 0 次**。
2. 临时给 `createOpenEditor` 补上 `envAdapter.previewImgs` 并重建后复测 ⇒ **仍然 0 次**（回调与事件都没有）。临时改动已回滚、源码与产物残留检查均为 0。

**结论**：本构建点击 inline 图片卡**不会派发真预览事件** ⇒ 宿主自研的 `.ne-image` DOM 点击 + `extractImagesFromContent()`（从正文取图，
规避 `cardLazyInit` 与虚拟渲染）**是必需路径**，不是"重复实现内核能力"。**不要**按官方口接 `previewImgs` 再把自研预览删掉（会退回"点了没反应"）。

### 5.41 块/容器「移动」命令族的真实语义 + 宿主不入（261016 读码 + 实测）

**语义（读码；注意命令类体在 `Object.defineProperty(Cls,'ID',…)` 之前，按 ID 名往回找类体）**：
- `moveCollapse/moveColumns/moveTable(targetId, nodes)` = **目标侧插入**：把 `nodes` 插到目标容器/卡片**所在位置**并选中它（保节点 id）；前置是目标类型匹配（collapse/columns/table）。
- `moveCard(cardId, position)` / `moveImage(cardId, position)`：把卡片移到 position；**`moveImage` 是 `moveCard` 的子类、无自有 execute**；position 是**内核内部对象**。
- `moveColumn(columnsId, from, to)` = 容器内列重排（越界 false）；`tableRowMoveTo(i)` / `tableColumnMoveTo(i)` = 当前选区所在表格的行/列移动。

**实测（261016，隔离 `lakexlocalnote-electron://app` + CDP）**：`moveImage(cardId, …)` 试了 ① DOM 节点 `{node,offset}`、② `engine.transformDOMRange(range).start`（模型 position）、③ `{start,end}` 三种形状，
**全部抛 `setStart: parameter 1 is not of type 'Node'`**；`.lake` 序列化逐字节未变、`undo=false` ⇒ 该 position **无法从公开面构造**。

**结论：宿主不入这套命令。** 我们的「摘-插」模型事务覆盖所有块类型，而内核没有"任意块移动"接口（非卡片块完全没有）。
将来若要做**容器内重排**，直接用 `moveColumn` / `tableRowMoveTo` / `tableColumnMoveTo`（走内核撤销栈、保 id），不要再自研。

### 5.42 偶发 `IndexSizeError: getRangeAt: 0 is not a valid index`（内核选区竞态，不是宿主代码；261023）

**现象**：偶发一条渲染层未捕获异常：

    [window] 未捕获异常 error="IndexSizeError: Failed to execute 'getRangeAt' on 'Selection': 0 is not a valid index." stack="at HTMLDocument.value (lakexlocalnote-electron://app/assets/index-*.js:…)"

**为什么容易误判成"我们的代码"**：
1. 帧来自 `index-*.js` —— 本仓库把**闭源内核打进了入口 chunk**（`vite.config.ts` 的 `exclude` 只是 optimizeDeps 的事；产物里 `plugins/selection/...` 这些内核源码标签都在 `dist/assets/index-*.js`）。
2. 函数名显示为 `.value` —— 内核经 Babel 编译，类方法以 `Object.defineProperty(..., { key, value: function … })` 形式挂载，匿名函数在 V8 里就叫 `value`；`HTMLDocument` 只是调用时的 receiver（挂在 document 上的 handler）。

**根因（产物取证）**：在 `dist/assets/index-*.js` 里数 `getRangeAt(0)` 共 **59** 处，其中 **31** 处前后没有 `rangeCount` 守卫；带内核源码标签的落点集中在
`plugins/selection/src/common/dom-selection-helper.ts:1205` 与
`plugins/selection/src/render/selection-observer/keyboard/{table,columns}-keyboard/.../move-{left,right,up,down}.ts`。
⇒ 内核在 selection observer / 键盘移动路径里**假设 DOM 选区恒有 ≥1 个 range**；当选区被清空（切标签、焦点转移、窗口激活、程序化 `removeAllRanges()`）而内核 handler 仍在跑 ⇒ 抛 IndexSizeError。

**宿主侧不是来源**：桌面自有代码里 `getRangeAt` 共 8 处，**全部先判 `rangeCount`**
（`EditorTab.tsx` copy/cut、`LakeEditor.tsx` copy/cut、`selectionToolbar/useSelectionToolbar.ts`、`selectionToolbar/linkEditor.ts`、`SelectionToolbar.tsx` 三处）。排查时**不要**再去动这些守卫。

**触发与频率**：少见竞态。261023 本机只在"自动化建文档 + 机器同时有其他负载"时见过 1 次；随后 10+ 轮受控复现（新建 / 多标签快速切换 / 清空选区）均为 **0** 次。原先"隔离实例必现"的判断不成立。

**处置**：不 patch 内核（闭源 + 需改 vendor；证据只到"内核未守卫"这一层）。该异常已由渲染层 `window.onerror` 兜底记录（见 `docs/LOGGING.md` §5），应用继续运行、不丢数据；同一异常会留两条日志（我们的 `[window] …` + 浏览器 `Uncaught …`），以带 `stack` 字段的那条为准。
若将来**频繁出现**（日志里可数）再考虑：先在 vendor 里定位到具体 observer 函数，按 `vendor/lakex-doc-react/LOCAL-CHANGES.md` 做单点最小 guard。

### 5.43 「加密文本」卡：内核只有占位，语雀是服务端加密（261023 调研 + 自研落地）

**用户问题**：截图里的「加密文本」卡片（标题 + 「未设置密码，将明文显示」/「输入密码 · 解锁」/「锁住」三态）怎么实现的、我们能不能做。

**① 内核侧：只有"身份证"，没有任何实现**（v1.99.0）：
| 位置 | 内容 |
|---|---|
| `lakex.js:76632-76636` | `LOCKED_TEXT:{NODE_NAME:'lockedtext',UI_NAME/OPTION_NAME/LAKE_NAME:'lockedtext'}`（与 VOTE / LOCAL_DOC / TRANSFER / THREE 同组，都是宿主 App 侧卡片） |
| `lakex.js:122918` | 表格版式 cardSelect 的**按名移除**清单里有 `'lockedtext'`（不是"默认面板含它"） |
| `lakex-doc.css:667 / :20698-20703` | `.ne-svg-icon-insert-lockedtext` 图标类、分栏内 `ne-card[data-card-name='lockedtext']` 的 `min-width:380px`（**没有** `.ne-card-lockedtext`） |
| `icon.tsx:1855/1880` + `public/vendor/lakex-doc/kitchen-iconfont.js` | 共享 sprite 里的 `icon-加密文本`（sprite 连内核不认识的卡片图标都有 ⇒ 不能当能力证据；语雀 App 实际用 `editor-main-encrypted-text`，我们全仓 0 命中） |

- **为什么面板里没有它**（可复用机制）：插入面板渲染时按名查注册表，查不到直接 `return null` 再 `filter(Boolean)`（`lakex.js:165979-166007`，`_transformConfig`）⇒ **未 `registerCardSelect` 的项不可能出现**。我们的面板 = 内核默认 groups 只过滤 third-party（`lakeRuntime.ts:855-871`）。
- **内核无任何 crypto 原语**：`password|secret|AES|PBKDF2|importKey|deriveKey` 全 0（唯一 "Encrypt" 是 React 的 `onEncrypted` 属性表）。
- **未知卡不丢数据**：fallback reader（`lakex.js:85085-85100`）读成通用 `block/inline` 节点并保留 `{cardName, cardValue}`，写回原样输出（`:85143-85146`）；界面显示「该卡片暂时无法显示」。副作用：`data-card-name` 退化为 `block`。
- **产物侧也没有懒加载卡包**：`public/vendor/lakex/alipay/**`（195 个 svg/字体文件、0 目录）+ `public/vendor/cdn/**`（35 文件、4 个 js）全量检索 `lockedtext|加密|密码` = 0。

**② 语雀产品侧（`yuque-re/android/out/nebula-offline/p__webapp__mobile_app__noteEdit.async.js`，5.9MB 单行，APK 1.2.2/710 快照）**：
- 卡名：`PluginName "lockedText"` / `cardName "lockedtext"`；DOM `ne-card[data-card-name='lockedtext']` + `.ne-card-locked-text`；状态 `editing / set-password / unlock / read`；底部小把手 = **高度 resizer**（`getResizerConfig(){return{min:240}}`），不是折叠。
- 值形状：`{originData, cryptoData, locked}`；`toLake(e){return e.cryptoData ? {originData:"", cryptoData:e.cryptoData, locked:true} : e}` ⇒ **未设密码时明文直接落 `originData`**（截图文案属实）。
- **加解密不在客户端**：`POST /api/services/crypto`（`action: encrypt|decrypt|autoSave`），请求体含 `{pwd,text,action}`；`AES|PBKDF2|WebCrypto|CryptoJS` 在包内 0 命中 ⇒ **服务端持密码与明文，不是端到端**；算法/KDF/盐不可见。
- 其它：密码只在 React state（不落 localStorage/IDB）；新密码仅 placeholder 建议 6 位；错 5 次 → 60s 冷却；忘记不可恢复（UI 明示）；3s 防抖自动保存；无自动锁定/无独立改密入口；导出降级文案「此处为语雀加密文本卡片，点击链接查看：」。

**③ 我们的落地（用户 261023 定稿：加密存储 / 无密码不可见正文 / 多端同一密码 = 端到端）**：
- **不复用语雀卡名**（`lockedtext` 是服务端密钥，谁也无法互通；复用只会制造"能解开"的错觉）⇒ 自有卡 `lake-locked-text`。
  ⚠️ 语雀那张卡**不会**走到本卡节点上：内核按**节点名**（`lockedtext`）分派，未注册就进 unknown-card fallback
  （「该卡片暂时无法显示」+ 原值原样保留，见上文 ①）⇒ 本卡**没有**（也不需要）「语雀旧卡态」，别把它当功能写进 UI。
- 单一来源 `src/core/lockedText.ts`：PBKDF2-SHA256(210k, 参数随值存) + AES-GCM-256 + 随机 salt/iv + AAD `lake-locked-text:v1`；值只含 `{v,alg,kdf,iter,salt,iv,ct}`，**密码/派生密钥绝不进正文**。
- **会话缓存派生密钥**：设密码/解锁时跑一次 PBKDF2，之后每次保存只做 AES-GCM（实测 210k ≈ 69–87ms；单次 AES 远小于 1ms）⇒ 未落盘窗口从"KDF 级"降到"亚毫秒级"。
- **生命周期补写（评审 B1）**：`features/editor/lockedTextFlush.ts` 注册表；`closeTab` / `toggleNoteLock` 在 F01 持久化闸门**之前** await flush，并在 flush 发生时强制 persist 一次。
  （不这么做时：明文只在组件 state、`tab.dirty` 还是 false ⇒ 关标签/锁文档直接跳过保存，最后 250–600ms 明文静默丢失。）
- 明文只活在组件内存；唯一落盘 = 加密后 `updateCardValue(cipher)`；`writeText/writeHtml` 只给占位 ⇒ 不进 md_cache/text_cache/FTS/剪贴板/导出。
- **外部改动跟随**：解锁态若 `cardValue.ct` 不是本卡刚写出的值（撤销/重做/他端同步/历史恢复），用会话 key 重解密刷新；
  salt/iter 变了（别处改过密码）则锁回并提示，**绝不拿旧明文覆盖新密文**。
- 密码按 **NFC** 归一（macOS 偏 NFD、Android 偏 NFC；不归一会让"多端同一个密码"失败）。
- 实测（隔离 scheme 实例）：`.lake`、`md_cache`、`text_cache`、`notes_fts` 对明文 **0 命中**；锁住/重载后回 locked；错密码「密码错误」；改密码后旧密码失效。

**④ 判据（以后碰这个功能先看）**：内核`lockedtext` 常量 ≠ 能力；面板项必须有 `registerCardSelect` + `customCard.cards` 两处才算"插得进、存得住、读得回"；"加密"必须逐项证明**没有明文路径**（正文/历史/快照/搜索缓存/导出/剪贴板），只用 UI 遮挡一律判为假加密。
**另一个常被漏掉的口子 = 生命周期**：卡片自己 dedupe 的防抖窗口里，文档 tab 还是"干净"的 ⇒ 关标签/锁文档/退出必须先把卡内未落盘内容补写（见 ③ 的 flush 注册表）。

### 5.44 画板（Drawnix）移动端：工具条几何按「视口宽 720」分叉、手型工具按 UA 摘除（261103 实测）

**现象**：平板（1280×800）画板编辑态左侧竖向工具条顶部被裁（`rect=[18,-131,61,406]`），素材库 / AI / 选择 / 思维导图几项在视口外；用户报「无法使用手型工具移动画布」。

**① 几何分叉点 = 视口宽 `720px`，不是 UA、也不是形态档**：
- draNX 产物 CSS 只在 `@media (width<=720px)` 把 `.draw-toolbar` 改成顶部横轨；**>720px 一律回桌面几何**（`top:50%; left:18px; transform:translateY(-50%)`）。
- 上游 Drawnix 的 `.drawnix--mobile .draw-toolbar{top:20px}` 特异性高于桌面那条 —— 它改掉了 `top`，**但 `translateY(-50%)` 留了下来** ⇒ 竖向轨以「y=20」为中线排布，上半截必然顶出视口。
- 所以「手机竖屏工具条被裁」**不成立**（412×843 命中 ≤720，是正常顶部横轨）；裁剪只会出现在**移动壳视口 >720px**：平板 / 折叠屏展开 / 手机横屏 / 分屏。
- 我们的收口 = `src/mobile/board/board.css`（`@media (min-width:721px)`：取消遗留 translateY、`top:12px`、`max-height:calc(100% - 24px)`、`overflow-y:auto`）。**不要再按形态档（`data-form-factor`）判据**：分叉条件是视口宽。

**② 手型（hand）工具原本被 vendor 按 UA 摘除 —— 已用依赖补丁恢复（261103 定稿）**：
- 工具条构建处原本是 `isMobile && pointer === hand ⇒ null`，`isMobile` 来自 `mobileDetect(navigator.userAgent)`；移动 UA 下 `.drawnix` 含 `drawnix--mobile`、`[title*="手形"]` 计数 = 0。
- **定稿 = 打依赖补丁**：`patches/lakex-drawnix+0.1.0.patch` 删掉 `index.mjs`（ESM）与 `index.js`（CJS）两处 UA 过滤 ⇒ 移动端工具条 = **桌面同款**（项序 素材库/AI/手形/选择/思维导图/文本/画笔/箭头/形状/图片/导出）；排布仍由 vendor 媒体查询决定（**手机顶部横轨可横滑**、**>720px 左侧竖排**，配合 `src/mobile/board/board.css` 的 max-height + overflow-y 可纵滚）。**升级 lakex-drawnix 后必须复核**：两处过滤 grep 计数 = 0，且设备上工具条出现「手形工具 — H」、选中后单指拖动改 `.viewport-container` 的 scroll。
- **反面案例（已撤回）**：261103 一轮曾不改 vendor、由宿主自制「平移画布」开关（44×44 悬浮按钮 + 透明手势层）——用户判定"不伦不类"并否决，且该层会盖住工具条。**不要再自制第二套画板平移工具**。
- **③ 竖向轨图标「左右错位」的根因 = 隐藏 radio input 参与 flex 布局（261103 用户图1）**：每个工具项是 `<label class="tool-icon">` 里放一个 `input.tool-icon_type_radio`（15px，视觉上是隐藏选项）+ `.tool-icon__icon`（36px）。label 是 `display:flex; justify-content:center`，但 **input 仍占 15px 宽度** ⇒ 图标被挤到右侧 15px、label 宽度也被撑成 51px（实测按钮中心 48.5 / 图标中心 56，白卡 61 宽且图标偏心）。修法 = 把该 input 改成视觉隐藏（`position:absolute; 1px; opacity:0`，label 加 `position:relative`），列宽回 36px、卡片回 46px、图标左右余量 9/9；**不要**用 margin/translate 硬掰图标位置。
- **判据**：凡涉及 drawnix 工具栏「某项不见了」，先查 UA 过滤与 `@media (width<=720px)` 两条，不要先怀疑样式层叠；「某一项偏了」则先看项内是否有不可见但占位的表单控件。

### 5.45 移动端 dock 文本格式实测：格式刷（paintFormat）无参 = no-op、首行缩进全文级、clearFormat 只清行内（261104 设备实测）

**口径**：lake_mobile（Pixel6/API36，emulator-5554）+ 现成 debug APK 0.0.2（11-03 21:31 构建，与 HEAD 1adcde27 同批）`adb install -r`；点按走 CDP `Input.dispatchMouseEvent`、输入 `Input.insertText`、坐标取 `getBoundingClientRect()`、截图 `adb exec-out screencap -p`。判据 = 引擎内 `ne-*` 属性/类 + `getComputedStyle`，**不是按钮是否高亮**。证据截图（临时）：`/tmp/probe/{08-paras,10-aapanel,12-fontsize,13-supsub,14-paint}.png`。

**① 已确认生效（以后别再列为缺口）**：bold/italic/underline/strikethrough/行内代码（`ne-bold` 等，fw 500→700）、段落样式 p/h1/h2/h3/h6（`ne-p`16px → `ne-h1`28px / `ne-h2`24px / `ne-h6`15px）、alignment left/center/right（`ne-alignment`）、无序/有序/待办（`ne-tli`/`ne-oli`/`ne-checkbox`）、color（inline rgb）、bgColor（`ne-bg-color`）、fontsize 22（`ne-fontsize="22"` → 22px）、lineHeight 2（`ne-line-height="2"` → 32px）、indent/outdent（`ne-indent` 1→2，padding-left 32→64px）、**sup/sub**（`ne-sup`/`ne-sub`，12px + `vertical-align: super/sub`）、clearFormat（清行内 mark）。

**② 格式刷 = 唯一 no-op（本次实测最重要的一条）**
- 复现：选中已加粗段 → 更多 → 格式刷 → 再选/点另一段 ⇒ 目标仍 `font-weight:500`、无 `ne-bold`；点「格式刷」后引擎根节点全程没有 `.ne-paint-formatting`（MutationObserver 0 次）、无 toast、不抛错。
- 根因（bundle 实据）：formatPainter 插件注册为 `kO({ pluginName: 'formatPainter', command: { paintFormat: 'paintFormat' }, toolbar: 'formatPainter' })`；**「记录格式」入口是 toolbar descriptor 的 `onEvent('click')` → `service.recordPaintFormat()`**（记录后给引擎根节点加 `.ne-paint-formatting`，进入刷形态）；命令 `paintFormat` **只在带 `_activeFormat` 参数时用于「应用」**。移动端 dock 直接无参 `execCommand('paintFormat')` ⇒ 既不记录也不应用，静默无反应。
- 修复方向：dock 改走内核 toolbar item 的 click 语义（`recordPaintFormat`），或自行 `queryCommandValue('paintFormat')` 后带参调用；**不要继续无参 exec**。验收：选中已加粗文字 → 格式刷 → 点另一段，目标变加粗并退出刷形态。

**③ 首行缩进（firstIndent）= 全文级且不可取消**
- bundle 实现是对文档 root 下**所有 `p`** `setAttribute('text-indent', true)`（标题/列表不受影响），设备实测确认全文正文段一起缩进 32px；命令只 set 不 remove ⇒ **二次点击不能取消**。
- 移动端把它放在「更多」面板，与「当前段」直觉不符 ⇒ 要么改选区级实现、要么去掉入口（产品语义待定）。

**④ clearFormat 只清行内，不清块级**：加粗后清除 → `ne-bold` 移除、fw 回 500，但 `ne-alignment` / `ne-indent` / `ne-line-height` / 段落样式（`ne-h1`…）全部保留。若产品期望「一键回正文」，需另做或扩展。

**⑤ Aa 面板可达性**：面板可视高 312px、内容 354px ⇒ **字号行默认被裁在屏外**；不滚动直接按坐标点会落在面板外（表现为「点了没反应」——首测曾因此误判 no-op，滚动 42px 后点 22px 立即生效）。改面板高度/滚动时别再把这行挤出去。

**⑥ 未接入口（对照桌面/内核）**：justify（`ALIGN_ITEMS` 只 3 档）、unlink（两端皆无）、replaceAll/replaceText（移动 MobileFindBar 只查不换）、style→code/quote 段型、表格块级命令族、分栏 3/4、alert 类型选择、插入面板表格行列可选；`firstIndent` 则为**移动领先桌面**（桌面无入口）。

**复跑方法**：`bash scripts/emu-up.sh`（AVD lake_mobile）→ `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` → `bash scripts/emu-cdp.sh 9335` → 首页 ＋ 新建文档；逐项点 dock 后读 `document.querySelector('.ne-engine')` 的 outerHTML/计算样式。

**⑦ 修复（261104 已落地，设备复验通过）**
- 实现：新增 `src/mobile/editor/formatPainter.ts` —— `formatPaintService(editor)` 按内核 hub 的 service token 取 `IFormatRenderService`（`editor.renderer.getService({ value: "IFormatRenderService" })`，hub 实际用 `token.value` 做键）；`beginFormatPainter` = 已在刷形态 → `clearPaintFormat()`（"cancelled"），否则 `recordPaintFormat(true)`（"recorded"），服务缺失 → "unavailable"。dock 的「格式刷」改走它，**不再无参 execCommand('paintFormat')**。
- **时序坑（本修复的关键，不写下来会重犯）**：记录后**不能**紧接着收面板/还焦点。内核 formatPainter 订阅 `afterExecCommand`：收到 `commandName === 'selection'` 且 `_mouseDown` 为假时，会**立刻**把已记录格式应用到当前选区，并在 `_once` 时 `clearPaintFormat()`。收面板（hide 档）产生的 selection 命令会把刚记录的刷子当场消费掉——首版实现正是这样：toast 已提示「已开启」，但 `.ne-paint-formatting` 立刻消失、点目标无效。⇒ 记录用 `setTimeout(..., 160)` 排在面板收起之后；已在刷形态的「取消」不必等待（0ms）。
- 设备复验（同一 AVD，重建 APK 后）：点「格式刷」→ 250ms 后 `.ne-paint-formatting` 在、`_activeFormat` = `{"blockNodeName":"p","textAttrs":{"bold":true}}`；点目标段 → 目标 `ne-bold="true"`、刷形态自动退出；再次点「格式刷」→ 取消并提示「已退出格式刷」。护栏：`src/mobile/editor/formatPainter.test.ts`（7 例：token/服务缺失/抛错/记录/取消/不可用）。

### 5.46 lineHeight 可查询/可重置、alignment 接受 justify、firstIndent 只作用于全文（261104 设备实测 + 读码）

**口径**：lake_mobile（emulator-5554）+ debug APK，CDP 驱动；editor 实例取自 dock 的 React fiber（`memoizedProps.editor`），命令走 `editor.execCommand` / `queryCommandValue`。

- **lineHeight 可查询**：`queryCommandValue("lineHeight")` 在默认（未设置）时返回 **null**，设置后返回数值（如 `2`）。这给了移动端步进器回显的判据，不用解析 DOM。
- **lineHeight 的重置 = 不传参**：`execCommand("lineHeight")` / 传 `undefined` / `null` / `0` 都能清掉 `ne-line-height`（回到默认）；**传 `"default"` 会抛** `lakex_editor_assert_error setAttribute lineHeight failed: lineHeight is not a valid attribute for p`（kernel helper node.ts:304）。内核工具栏下拉里的「default」槽只是 UI 值，落到命令必须转成无参调用。
- **档位值域 = `[1, 1.15, 1.5, 2, 2.5, 3]`**（bundle `Ik.values`）；内核下拉把 `default` 插在 1.5 与 2 之间（`emQ = [1,1.15,1.5,default,2,2.5,3]`）。
- **alignment 接受 `justify`**：`execCommand("alignment","justify")` 生效（DOM `ne-alignment=justify`、computed `text-align: justify`）——官方 08 只列 left/center/right，实测四档（移动端 Aa 对齐已补第 4 档）。
- **firstIndent 是整篇操作**：命令实现（bundle）为 `document.rootNode.children.filter(nodeName==="p").forEach(node => job.setAttribute(node, "textIndent", true))` —— 对**所有** `p` 生效、**只 set 不 remove**；实测 `outdent` 前后 `ne-text-indent` 计数不变（2 → 2），没有撤销路径 ⇒ UI 文案必须写「全文首行缩进」，不能当"当前段开关"。
- **clearFormat 只清行内 mark**：实测清除加粗后 `ne-bold` 移除，但 `ne-alignment` / `ne-indent` / `ne-line-height` / 段落样式保留（与 Word/语雀的"清除字符格式"一致，不算 bug）。
- **columns 命令接数量**：`execCommand("columns", 3)` 生效（落盘 `ne-columns data-cols="3"`，下挂 3 个 `ne-column`）。2/3/4 都可用（移动端已接内联「两栏/三栏/四栏」选择行）。
- **alert 类型表**：bundle `Cf = ["info","warning","danger","success","tips","color1".."color5"]`（命令默认 info）；落盘是 `ne-alert ne-alert-type="<type>"`（**不是 class**，别按 class 判类型）。移动端先用 5 个语义档（info/tips/success/warning/danger）。
- **unlink 在本项目 host 侧不可用**：`queryCommandEnabled("unlink")` 返回 true，但 `execCommand("unlink")` 在折叠光标 / 双击选词 / 三击选段等选区内都返回 **false**、DOM 链接保留 ⇒ 只有内核自带的链接面板/工具栏那条路能删链接；**不要在 host 再包装 unlink**。
- **replaceAll 走 ranges 而非文本**：`execCommand("replaceAll", "旧", "新")` 抛 `t.forEach is not a function`（实现期待 ranges 数组 / 搜索服务结果）。移动端查找面板是宿主自研（DOM 扫描），拿不到内核范围 ⇒ 不做替换（不绕过内核模型改正文）。
### 5.47 移动端表格阅读条与「本机视图 vs 文档数据」语义（261104 用户裁决 + 261021 实测）

**裁决（261104，长期）**：表格的 **排序、冻结、单元格/行列保护 = 文档数据**（进正文、随 S3 同步）；**阅读态只读**——排序/冻结一律回编辑态做，**不提供移动端保护入口**；阅读态**筛选是唯一例外**，只对本机生效、绝不写正文（261021 定稿，机制见下）。**不要**再为「本机化排序/冻结」或「移动端保护行列入口」立项。

- **阅读条 5 项**（`src/mobile/usheet/MobileSheetReadingBar.tsx`）：视图（走工作区胶囊）/ 筛选 / 排序 / 冻结 / 查找。只有「筛选」可用（且文档本身已存筛选时置灰并给理由）；排序/冻结置灰理由 = 会改文档数据，回编辑态。
- **读态筛选的实现口径**（`src/mobile/usheet/usheetReadFilter.ts` + `useSheetReadFilter`）：筛选条件只存在于 Univer 运行时 `SHEET_FILTER_PLUGIN` 的 plugin resource；任何落盘路径前（capture / 切回编辑态 / 卸载）先 **同步** `remove-sheet-filter` 还原 ⇒ `book.save()` 与打开时逐字节一致，不标脏、不进 S3。恢复必须走 `syncExecuteCommand`，否则 capture 先跑会把筛选写进正文。
- **为什么排序/冻结不能本机化**：Univer 的排序是**改单元格值与顺序**（不是视图层排序），冻结是 worksheet 快照字段；要「本机视图」化只能在落盘前逆向还原，语义假（切走/换端就丢）且与 AGENTS §4「冻结属文档数据」冲突。保护同理（workbook/worksheet resource，跨端应一致）。
- **桌面侧**：Univer 内建右键菜单已提供「保护行列」；本项目不额外包一层，也不在移动端复制入口。

### 5.48 块菜单「复制」与正文 ⌘C 统一到同一套剪贴板管线（261106 用户报「块级多选复制到微信图裂」）

**现象**：跨多个顶层块拖选 → 点块手柄菜单「复制」→ 粘贴到微信，图文混排**图裂**；同一选区按 ⌘C 正常。

**根因（两条链路不一致）**：
- ⌘C = 浏览器 `copy` 事件 → `EditorTab` / `LakeEditor` 的捕获处理器接管 → `buildClipboardPayload`（= `normalizeClipboardHtml`：本地资产物化成 `data:`、去内核隐藏节点与零宽字符）→ 写剪贴板。
- 块菜单「复制」= vendor `copyDomBlock` → 内核 `renderer.execCommand("copy", range)`：内核直接写它自己的剪贴板，HTML 里图片仍是 `http://127.0.0.1:19876/…`（无 base64）⇒ 外部应用取不到图。

**修法（应用侧；不改内核、不 patch vendor）** = `src/features/editor/blockCopyBridge.ts`，由 `mountBlockHoverHandle` 挂到每个编辑器实例：
1. 菜单项 `mousedown` 时对标签为「复制」的项**快照当前 DOM 选区**（`Range.cloneRange`）——菜单按下可能触发 vendor 清选区/清高亮，click 时再取可能已丢；
2. `click`（捕获阶段，`preventDefault + stopImmediatePropagation` 阻止 vendor `copyDomBlock`）时取 `window.getSelection()` 非折叠选区，失效则用 mousedown 快照，再退化为 `.ne-brick-highlight` 多块重建（与 vendor `selectBlocksInEditor` 同口径：首块之前 → 末块之后）；
3. 把该 Range 设成浏览器选区后执行一次 `document.execCommand("copy")` ⇒ 走回 ① 的 copy 捕获处理器 ⇒ 剪贴板内容与 ⌘C **同一份 payload**（图片同样变 `data:`）；
4. 清掉借用高亮 + Esc 关菜单；`execCommand` 返回 false 时回退 `navigator.clipboard.write(ClipboardItem)`（仍是同一份 payload）。

**单块分两类（261106 A/B 实测后定稿）**：
- **单张图片块**（菜单「复制」/「复制图片」）⇒ 改走 `native.copyAssetImage`（与 ⌘C 图片复制**同一入口**，剪贴板是 `image/png` 位图）。跟踪口径 = 持续记录最近悬停/按下的 `<img>`（同 `imageCopyBridge` 思路）+ `.ne-brick-highlight` 兜底 —— **必须独立跟踪**，因为块菜单 mousedown 会触发 vendor 的 document 捕获清理（清高亮/收手柄），只靠高亮会漏。
- **单块文本** ⇒ **不接管**，保持 vendor 内核 `ne-clipboard` 原生格式（Lake→Lake 回粘保真）；「复制代码 / 复制表格」等按标签精确排除。

**为什么单图走位图而不是 HTML（同一张 110,478 B PNG 的 A/B 实测）**：

| 维度 | A 位图（⌘C / 现在单图菜单复制） | B HTML base64（多块混排走这条） |
| --- | --- | --- |
| 剪贴板 flavors | `image/png` 63,422 + macOS 8 种位图 | `text/html` 147,418 + `text/plain` 0（**无位图**） |
| 回粘 Lake 后 img src | 本地资产 URL（86 字符） | `data:image/png;base64,…`（**147,326 字符**） |
| 正文 .lake 增量 | **+806 B** | **+157,708 B**（base64 以百分号编码进 card value） |
| 资产 | +1 文件，被正文引用 | 另造 1 个同 sha 重复资产、正文不引用（潜在孤儿） |
| 外部应用 | 拿得到真图 | 微信/Word 拿不到位图 |

⇒ 图片复制一律位图（外部唯一可用形态 + 正文最小）；图文混排/多块才走 HTML base64（微信能渲染，代价是正文带 base64 —— 这是外部可用的必要代价）。

**边界 / 未做**：剪切（cut）**未**统一；bridge 的「选区被折叠→高亮重建 / execCommand 失败→ClipboardItem」两条兜底**未被真实路径触发过**（有单测覆盖）；「同一 ClipboardItem 同写 image/png + text/html」可两者兼得，但未实测、未立项。护栏：`src/features/editor/blockCopyBridge.test.ts`（19 例：选区直取 / mousedown 快照 / 高亮回退 / mouseover 跟踪（高亮被清仍能命中）/ 单图位图 / 单文本与其他菜单项不接管 / 卸载 / execCommand 失败兜底 / 挂载接线）+ `clipboardHtml.test.ts` 的 `buildClipboardPayload` 3 例。

**实测（261106，dev 实例 CDP 真实鼠标 + navigator.clipboard.read）**：
- 多块文本 3 段：菜单复制与 ⌘C 的 text/html **逐字节相等**（250 字符，去 Chromium 补的 `<meta charset="utf-8">`）；text/plain 也相等。
- 图文混排（真实拖入本地 PNG）：两者均 22151 字符、均含 `data:image/png;base64,`、均**无** `127.0.0.1:19876`、无 `ne-clipboard`。
- 对照组（vendor 内核路径，同选区）：2421 字符、含 `<ne-clipboard data="…">` 与 `http://127.0.0.1:19876/…` 的 img ⇒ 外部应用取不到图（微信图裂）已坐实。
- 点击瞬间 `window.getSelection()` **非折叠**（menu 根节点 mousedown `preventDefault` + 手柄还原多块 range）⇒ 主路径命中；菜单自动关闭、高亮无残留。
- **已知缺口**：单块菜单复制仍走内核 ⇒ 单图片块复制到微信仍会裂图（1458 字符、含本地 URL）；单块文本仍保留内核 `ne-*` 格式（关系到 Lake→Lake 粘贴语义，未擅自改）。是否扩展待用户裁决。

### 5.49 块 id 与「创建副本」：内核保留给定 id / 缺 id 时生成新 id（261106 实测）

**背景**：同一窗口多 tab（keep-alive）与分屏会让源文档与副本**同时挂载**；若副本照抄源的块 id，DOM 里会出现两份相同 id。实测内核 bundle 有 `scrollByNodeId`（大纲跳转/滚动定位）等走 `document.getElementById`，会命中 DOM 里第一个匹配节点 ⇒ 可能滚错文档（仅 UI 定位问题，不影响数据/保存/S3）。

**离屏内核实测（dev 实例，`markdownImportPipeline` 的容器 + 临时内核 `setDocument("text/lake") → getDocument("text/lake")`）**：
- **带 id 的正文**：输出 id 与输入一致（`u1…` 原样保留；个别容器节点会被内核规范化，如 `ul` 的 id 被去掉但 `list` 引用保留）。
- **不带 id 的正文**：内核会给每个块**生成新 id**（`h82QU`、`ubeb332b6` 等形态）；对产物再跑一遍 round-trip，**id 稳定不变**（第二次输出与第一次逐字节相等与否取决于其它规范化，但 id 集合稳定）。
- 图片卡（`value="data:%7B…"`）round-trip 后 src 保持；卡片值可能被重新序列化（JSON 空白/顺序），不改变资源指向。

**结论（D 方案落地）** = **不引入离屏内核**，复制时在主/移动端数据层把 Lake 正文的块 id **全量重映射**：`src/core/duplicateNotes.ts` 的 `remapBlockIds`（`id`/`data-lake-id`/`list`/`fid` 属性值；同一旧 id 的**所有出现**一起替换；URL/data:/路径不动）→ 副本块 id 与源完全不相交。实测：复制欢迎文档后源/副本正文 13 个块 id **交集 0**；同时在两个 tab 打开时，新副本的块 id 未出现在 DOM 重复 id 列表里（列表里剩下的都是图标/画布等既有全局 id）。

### 5.50 阅读态（锁定 Viewer）能「分帧渲染」，但**接不上 `virtualRendering`**（261111 读码 + 隔离实例实测）

**背景**：用户问「锁定态能否也接虚拟渲染，从而比编辑态更省」。结论 = 内核层面接不上，但有一个**只改时间维度**的
官方内部开关 `tileRendering`，且必须给两套大纲与位置恢复补配套（已落地 `src/features/editor/lakeTileRender.ts`）。

- **`virtualRendering` 是引擎渲染器的 option，Viewer 链路没有消费者 ⇒ 传给 Viewer 是静默 no-op**：
  消费点全在 `renderer.option.virtualRendering`（lakex.js 145671）、`engineOption`（48281–48285 三选一、52567 getter、
  181194、212625、225381、226868）；ViewerOption 默认表（55602–55612）与 getter 列表（55636–55715）里**只有
  `tileRendering`，没有 `virtualRendering`**。实测（980×706，300/800/1500 三档）：`viewer ± virtualRendering` 的 DOM 块数、
  `scrollHeight`、就绪耗时**完全一致**（差异在噪声内）⇒ 传了不报错、也不生效（最坏的失败模式）。
- **Viewer 的渲染器只有两个 controller**：`ViewerRenderer`（lakex.js 57200 `pW`，在 viewerDoc ready 后创建）按
  `viewer.option.isTileRendering()` 二选一（57222–57224）：tile（57085 `pH`）/ direct（57027 `pU`）。
- **`tileRendering: true`（阅读态顶层 option，默认 false；官方 75 篇与 README 均未收录）**：每帧只渲 **30** 个顶层块
  （`_tileSize` 硬编码 57095），每帧发 `firstRender`、铺完发 `ready`；**DOM 总量与 direct 完全一致**。
  - 实测 2000 段文档：blocks 60→90→180→300→480→720…（≈30/帧）；完整 DOM 2061 与 direct 相同；1500 块时首帧 **8.6ms**、
    铺完 **830ms**（direct 首帧同步阻塞 ≈135ms）。
  - 应用侧可拿 `ed.renderer._renderController`：`tileRender()` 同步渲一批，`_currentTileIndex / _tileCount / _total /
    _tileSize` 可读 ⇒ 支持「按需推进到目标块」与「全量 flush」（`flushViewerTiles`）。
- **必须配套的两处定位**（否则收集期静默失效，用户会以为「大纲点了不跳」）：
  1. **阅读态大纲点击** `_scrollTo(id)` 用 `viewer.domRootNode.querySelector('[id="…"]')`，命中不到**静默不滚**
     （lakex.js 236848–236876）⇒ 应用侧捕获点击、延后一帧先 flush 到目标块出现再按几何对齐（实测收集期
     「720/2061 块已渲染」时点击，60ms 内落到 delta 0）。
  2. **锁/解锁的阅读位置恢复**：锚点块未渲染时 `EditorTab.restoreByAnchor` 只能退回「按比例映射」⇒ 必须**全量 flush**
     后再对齐。实测 flush 后锚点屏幕偏移 365px **恒定不变**（100→2000ms 八档采样），与关闭 `tileRendering` 的基线逐档一致。
- **内核事件差异**：viewer 实例只抛 `firstRender` / `ready`；`renderer.on('tileRenderCompleted'/'generalRenderCompleted')`
  是**引擎渲染器**的（编辑态虚拟渲染用），阅读态收不到 ⇒ 自建大纲高亮要订阅实例级事件（`useOutline` 已补）。
- **移动端暂不启用**（`isDesktop()` 门）：移动端「文档内查找」是自研 DOM 扫描 + 文本高亮，以「全文已在 DOM」为前提；
  要开必须另做查找兜底并过设备门禁（AGENTS §21④）。

### 5.51 图片「显示缩略」：内建钩子 `image.onBeforeRenderImage`（261111 实验 3×3 轮 + 正式包设备验收）

**结论**：本构建 image 插件有一个**未文档化内建** option `onBeforeRenderImage(src, isCapture) => src`，是渲染期唯一改写点；**只影响显示、不影响模型/保存**。官方 62/48/47 均未收录（48 的 `previewImgs` 语义相近但本构建不派发，见 §5.40）。

- **链路**：卡 `value.src` → `cardData.getSrc()` 原串；显示走 `getDisplaySrc/getPreviewSrc → toDisplaySrc = onBeforeRenderImage(src, isCaptureImageURL(src)) || src`（lakex.js 72214–72231）；渲染 `img.ne-image`（150940–150960）；保存序列化写**模型 attrs**（75224），显示 URL 只存 cardUI/组件 state ⇒ 显示改写不进正文。
- **两个出口都过钩子**：`getDisplaySrc` 与 `getPreviewSrc` 都调 `toDisplaySrc` ⇒ 若将来接 `envAdapter.previewImgs`（§5.40 记录本构建不派发），其 `src/msrc` 也会是缩略；应用侧大图预览因此走**正文 resolver**（`imagePreview.extractImagesFromContent`），不依赖内核 payload。
- **⚠️ 已知副作用（必须先 allowlist 规避）**：卡缺 `original`（`originWidth/originHeight`）时，内核会用**当前显示图**的 naturalWidth/Height 补写原尺寸并 `sync(true)`（150833→151778→72365）。实测缺 origin 卡：不加缩略打开补 4032×3024；若显示图是 1024 缩略则补成 **1024×768**，用户保存后会写进正文。⇒ 只能对**卡片已有正数 origin** 的图加缩略（`core/quickNoteImageThumb.imageThumbAllowFiles`）。
- **资产服务**：两端均支持 `?w=128|256|512|1024`（GIF/SVG 不缩；**都不放大**）。⚠️ 两端对小图的行为**不一致**：Android `AssetServer.kt`（`probe.outWidth <= targetWidth` 短路）直接回**原文件字节**；桌面 `electron/assetServer.ts` 的 `thumbnailBuffer` 走 sharp `resize({withoutEnlargement:true})`，同尺寸也会**重编码**（JPEG 有损、PNG 变字节）。⇒「w ≥ 原宽 = 无损」只对 Android 成立，别写进跨端结论。261111 起**移动端写作卡 + 移动端文档编辑器**启用 1024（`mobile/home/QuickNoteComposer.tsx` / `mobile/editor/DocumentEditor.tsx` → `lakeRuntime.image.onBeforeRenderImage`），桌面编辑器不传 = 零变化。
- **实测（任务-26，5554；A/B/C 各 3 轮 + 正式包 A/B 1 轮）**：A（有 origin）显示 URL 带 `w=1024`、persisted/body 未变、dirty 0、original 仍 4032；B（缺 origin）**不加 w**、打开后 model 补 4032（既有）、保存后 persisted original=4032（不是 1024）；C（3 图）3/3 加 w、body 未变。PSS 前后 on/off 在噪声内（缩略内存收益按图片像素量决定，待真实带图小记再量）。
- **allowlist 键 = 本地资产 filename**（命名 `{13位时间戳}_{8位hex}.{ext}`，每次上传唯一）⇒ 同一图片重传不会互相放行；**复制旧卡**会连同 origin 一起复制（内核卡值整体复制）所以安全；只有「同 filename 且新卡缺 origin」才危险，当前上传路径不会产生这种组合（边界 A 的 tracker 另做身份校验：见下条与 §5.52）。
- **覆盖边界（261111 收口后）**：allowlist 在挂载时按 `initialBody` 解析；**会话内新插入的图片**由 `editor/imageThumbUploadTracker` 在上传 resolve 时按「正文里恰好一张上传中且已有正数 origin 的卡」即时确认后放行（判据来源见 §5.52），并发/异常退避重试；**移动端文档编辑器**同档启用（编辑+阅读；桌面不传 = 零变化）。剪贴板复制统一走 `editor/selectionClipboard` + `?base64=1` 取原图（见 §5.52），不再把 1024 缩略写进剪贴板。

- **护栏**：`src/features/editor/lakexImageRenderThumb.test.ts`（bundle 含 hook / runtime fail-safe / 移动传 1024 / 移动文档编辑器启用 / 桌面不传 / 本节含 hook）；内核升级后此测试先红，再按 §8 复发实测流程复查。

### 5.52 图片「上传时 origin」与「剪贴板物化」两条实测事实（261111；缩略 A/B/C 判据来源）

**结论**：① 新插入图片的 **origin 在上传 promise resolve 前**就由内核按原 File 解码写入（src 仍空），因此可在 resolve 时安全放行缩略；② 复制到外部应用时**取显示图 = 可能拿到 1024**，两端统一改为取原图字节。

- **上传时序（5554 实测，file / base64 两类任务）**：卡创建后上传预览用 `URL.createObjectURL(file)`（`lakex.js:152323`，另有 152495/153040），其 onLoad 在 `width` 缺省且协议为 `blob:` 时调 `onImageSizeResolved({naturalWidth})`（`lakex.js:149055–149068`）→ `setImageOriginSize`（`lakex.js:151778`）。实测 upload promise resolve 时正文卡 `src=""`、`originWidth/Height` = 真实尺寸（640×480 / 320×200），约 100ms 后 src 才回填；`?w` 从未参与该测量。
- **例外（必须按正文判、不能凭类型）**：① 卡带显式 `width` 属性（如粘贴 HTML `<img width=…>`）时上传预览跳过尺寸解析 ⇒ origin 可能缺；② `url` 类任务 resource URL 就是原 URL（非 blob）⇒ 不触发该解析（只有 `file`/`base64` 任务会转 blob）；③ 大图 blob 解码可能晚于上传 resolve。⇒ 放行判据 = 正文里**待上传（src 空）image 卡总数恰好 1**（`imageThumbPendingCount(b) === 1`，证明那张就是我这张；遗留的失败 pending 卡会让计数变 2 ⇒ 自动放弃）**且**该卡已有正数 origin；否则退回「等 src 回填后按正文 origin 放行」；失败就本会话不缩（允许的降级）。
- **剪贴板物化（双保险）**：两端 `?base64=1` 分支都在 `?w=` 之前（桌面 `assetServer.ts` / Android `AssetServer.kt`）⇒ 即使请求 URL 带 w 也拿原图；应用侧仍先 `canonicalAssetUrlForCopy` 去掉 w/date 再请求。移动端旧路径 `imageToPngDataUrl(canvas)` 画的是当前显示 `<img>` ⇒ 显示缩略时剪贴板写 1024（微信里糊）；桌面 `electron/assetServer.ts` 的 `?base64=1` 分支**忽略 w、读原文件**（webp/avif→PNG）已保真。⇒ 统一为「本地资产先同步 XHR `?base64=1` 取原图（请求前 `canonicalAssetUrlForCopy` 去掉显示用 `w`/`date`、保留 token），失败才回退 canvas」；Android `AssetServer.kt` 本轮补同等 `?base64=1`（webp/avif→PNG，24MP 上限，超限/失败返回非 200 让 JS 回退）。
- **落地**：`editor/selectionClipboard.ts`（copy/cut 单一来源：LakeEditor / 移动文档编辑器 / QuickNoteEditor）、`editor/imageThumbUploadTracker.ts`（新插入放行）、`clipboardHtml.canonicalAssetUrlForCopy`、`core/quickNoteImageThumb.imageThumbPendingOrigins`。护栏：`selectionClipboard.test.ts`、`imageThumbUploadTracker.test.ts`、`clipboardHtml.test.ts`、`lakexImageRenderThumb.test.ts`。
- **剩余边界**：XHR 失败/旧包时 canvas 回退仍可能是显示尺寸；复制多张大图会同步阻塞（剪贴板 API 限制）。

### 5.55 打开文档的延迟 contentchange 与大纲二次位移（261117 正式数据复现）

**结论**：初始化 `setDocument` 之后仍可能在约 200–300ms 再发一次 `contentchange`；它不是用户编辑。大纲点击后的懒卡片/图片布局也会在初滚后继续改高度，固定延时校正不够。

- **打开即保存点（正式数据 `af54a5da-8b5c-4423-9bb3-6126a3e15f37.lake` 隔离副本）**：打开后标签先保持 `dirty=false`，约 250ms 变为 dirty，约 1.25s 后自动保存并清掉 dirty；主进程记录 `note.save chars=177092`，但正文文件 SHA-256 前后均为 `886d39d4ef91105e8e399a664e0d7707ff56301c66f137753c1eb0874d9c8321`，`NoteContentRepository.save()` 走无变化早退。根因 = `EditorTab` 的同步 `setting` 标志在 `setDocument()` 返回后立即关闭，晚到的初始化 `contentchange` 被当成用户编辑。
- **护栏写法**：`EditorTab` 新增 `userContentIntent + initialBaseline`。无用户意图时，当前 `getDocument("text/lake")`（去 access token）与打开基线**逐字节相同**才忽略；内容真的变化或序列化失败时继续通知 `onChange`，宁可多保存一次也不能漏数据。显式自愈（上传卡回填）仍直接调用 `onChange`。真实输入验证仍会 dirty→1s 后保存。
- **大纲跳动（JVM 文档隔离副本）**：点击标题后先对齐到 `targetTop=0`；约 250ms 后正文引擎高度从 `23584` 变为 `23538`，目标变成 `targetTop=-27`。原实现只在 50/200ms 各校正一次，正好漏掉这次布局变化。
- **护栏写法**：`stabilizeNodeAlignment()` 用 `ResizeObserver(.ne-engine)` + rAF 持续把目标块锚定到滚动容器顶部；最后一次布局变化后安静 1s 才停，最多观察 2.2s；用户 pointerdown/keydown/wheel/touchstart 立即取消。自建大纲与 Lake 原生大纲点击共用该路径，不再使用固定 50/200ms 双校正。
- **实测**：修复后同一目标在布局变化时短暂采样到 `-27px` 后回到 `0px`；打开文档不再触发 `note.save`，真实输入仍正常触发保存。护栏：`editorOpenDirtyGuard.test.ts`、`lakeTileRender.test.ts`。
- **退出兜底**：`useDesktopLifecycle` 的 unmount / beforeunload 草稿原先写 `tab.content`；doc 的该字段只是最后已提交版本，会丢未满 1s 的最新输入。现统一 `captureContent(noteId) ?? tab.content`，正常关闭仍走 `persistTab`，草稿只做崩溃兜底。

### 5.56 Lakex 视频卡自适应、缩放与对齐（261117 用户反馈 + 真实数据实测）

- **官方文档边界**：官方 `68 - 视频（video）` 只提供 `accept / uploadFileURL / createUploadPromise / crawlVideo / useOriginSrc` 等上传配置，没有卡片尺寸或 `object-fit` 配置项；这是内核表现层规则，不是 upload 配置问题。
- **vendored CSS 事实**：`.ne-card-video-content` 与内部 `video` 在桌面固定 `height: 450px`；移动端媒体查询虽把高度放开，但仍保持整行宽度。默认 `object-fit: contain` 会把 16:9 视频塞进任意高的卡里，出现上下白边；竖屏视频若铺满正文宽，则出现左右白边。
- **模型事实**：video `H2.toLake(value)` 原样返回 value，`fromLake` 也 spread 全部字段；通用 `cardData.resetCardValue(next)` + `sync(false)` 会经内核 `setCardValue` 正常写回文档并触发保存/同步。因此不需要改闭源内核，也不需要整篇 JSON 读改写。
- **持久化契约**（应用扩展字段）：
  - `__videoWidth: number`：相对**正文可用宽度**的百分比，夹取 10–100；缺省 100。
  - `__videoAlign: "left" | "center" | "right"`：卡片在正文块内的对齐；缺省 left。
  - 两字段与 `__spacing` 同级；其他阅读器不识别时仍按原视频正常显示，不破坏数据。
- **渲染口径**：`src/features/editor/videoCardOps.ts` 读取 cardData 后把宽度投影成 DOM `--lake-video-max-width`（正文可用宽度的百分比），再以 `min(100%, …)` 封顶；完成态按 intrinsic ratio 自适应。**100% = 铺满正文栏，不是视频原始像素尺寸**；不再叠加 `72vh / 720px` 高度上限，否则竖屏视频的 75% 与 100% 会被二次压成同一宽度。
- **桌面/触屏交互**：把手与几何见 §5.58（261117 重构：只在会动的边出把手、1:1 跟手、拖动锁）；范围 10–100%，键盘 ←/→ 每次 5%、Home/End 到 10/100%。`SelectionToolbar` 同时保留尺寸输入 + 25/50/75/100 档位和左/中/右对齐。上传中/失败态保持原状。
- **新插入视频闪烁根因（261117 正式数据对比）**：同一视频文件字节 SHA-256 完全一致；旧文档重开后的视频为 `status:"done"`、UploadObserver `_taskManager` 无任务；新插入视频仍是 `status:"uploaded"`，已完成上传任务永久残留在 taskManager。对同卡做 50 次宽度变更：旧卡约 138ms，新卡约 231ms；清空残留 taskManager 后降到约 149ms。上传结束归一 `done + 清理任务` 后，新卡生命周期与旧卡一致。
- **拖动预览**：视频拖动阶段直写 `--lake-video-max-width` **真布局**（卡片/把手/下方间隔实时变化；合成层 transform 预览已试并回退——冻结布局、放大被裁、松手剧变）；「拖动锁」（§5.58）保证拖动中无布局回写打架，松手一次写回零跳变。
- **落点**：模型桥 `src/features/editor/videoCardOps.ts`；浮动栏 `selectionToolbar/{SelectionToolbar.tsx,useSelectionToolbar.ts,selectionToolbar.css}`；桌面 `src/styles/feature.css`，移动端 `src/mobile/editor/edit-surface-kernel.css` ⑦。Android 阅读/编辑态共享持久化布局（目前调整入口在桌面浮动栏，和图片精确缩放入口同端）。
- **实测（正式开发数据）**：当前竖屏视频（720×1280、正文栏约 515px）75% 为卡片 `386×685`，100% 为 `513×910`，两者已明确不同；边缘拖动 +7.8% 后实时变宽，松手写入 `__videoWidth:83`（验收后已还原用户原值 75%）。此前横屏 `1279×720` 的 25% 档为 `130×73`，右对齐贴正文右缘。护栏 `videoCardOps.test.ts`（含拖动/取消/键盘）、`videoCardFit.test.ts`、selection-toolbar wiring；桌面/移动 CSS 层围栏同步登记。

### 5.58 图片/视频媒体缩放（261117 用户反馈；同日用户动图复核后整体重构）

- **重构动机（261117 用户动图取证，旧实现三个结构性问题）**：① 映射基准错 —— `valuePerPixel = 图宽/卡宽` 且逐帧重算，拖动不跟手、缩小时系数漂移「越缩越快」、粗取整突变；护栏测试因 jsdom 未 mock 卡片 rect 走 fallback 分支，从未测到真实映射。② 把手贴**卡片盒**而非**图片盒**（图片卡正文满宽、img 更窄 ⇒ 把手离图片边缘几十 px）。③ 视频「布局回写互相打架」—— `mountVideoCardLayoutSync` 的 MutationObserver/contentchange 扫描把持久化旧宽度重新投影到拖动中的卡片 ⇒ 整卡跳回原尺寸（动图连帧 f_008/009 实锤：84%→87% 拖动中突然弹回起点），transform 预览与真布局预览两版共享此根因。内核原生四角 resizer 另有「画框预览 + 松手跳变」与右缘把手覆盖右上/右下命中区的问题。
- **几何单一来源** `src/features/editor/mediaResizeGeometry.ts`（纯函数）：值 = **起点快照 + 光标总位移 × 符号 × 对齐系数**（思源 multiple 语义：左/右对齐 1、居中 2）；把手只出现在**宽度变化时会移动的边**（左对齐 = 右缘长条 + 右上/右下角点；右对齐 = 左侧 3 个；居中 = 两侧 6 个），被拖边缘与光标 1:1 贴合。拖动中**零布局读取**（系数/纵横比/基准在 pointerdown 一次性快照）。
- **图片**：预览 = 直写 `img.style.width`（真布局，实测稳定）；把手盒（`.lake-media-resize-box`）按 **img 实测盒** 锚定（card→img 偏移 + 跟宽解析位移：左 0 / 中 0.5 / 右 1）；松手一次 `updateImageData(cardId,{width})`，Esc 取消精确还原原始内联样式。**内核原生 `.ne-ui-image-resizer*` 四角点/命中区由 CSS 隐藏接管**（保留 selection box 描边；旧角点预览锚定与提交锚定不一致，tl/bl 必然跳变）。
- **视频**：预览 = 直写 `--lake-video-max-width`（**真布局**）——卡片、把手盒（inset-0 自动跟随）与下方间隔**全部实时走位**（261117 复核点单「上下位置间隔实时变化」）；拖动中零布局读取 ⇒ 样式写入被浏览器合并为每帧一次布局，暂停视频改尺寸与图片同级稳定。松手一次 `resetCardValue + sync(false)`，预览值 = 提交值零跳变。`__videoWidth` 归一化放宽为 10–100 夹取 + **1 位小数**（旧整数值照常读写）。**图片与视频的预览/跟踪逻辑有意分开维护**（261117 用户裁决：不强求公共方法）：图片 = 直写 `img.style.width` + 手动把手盒跟踪（实测「非常稳定」）；视频 = 布局变量 + 自动跟随。合成层 transform 预览路线已试并**回退**（冻结布局 ⇒ 下方间隔不动、放大被裁、松手剧变，261117 复核二轮）。
- **拖动锁（复核根因③的修复）**：拖动期间 `videoCardOps.lockVideoLayout(cardEl)` 禁止 `applyVideoLayout` 回写该卡（扫描/内容变更不得重置拖动中的宽度）；`mountMediaCardResize` 自身扫描也跳过拖动中的卡片。
- **中断语义**：Esc = 显式取消（精确还原）；pointercancel / 窗口失焦 = **按当前值提交**（与「绝不静默丢弃编辑」同口径）；提交失败不弹回预览值。键盘 ←/→ ±step、Home/End = 10/100 直接提交；拖动中除 Esc 外不响应键盘步进。
- **视觉**：边缘长条（3px accent 竖条；桌面命中 16px / 移动 44px）+ 角点（8px accent 圆点）；拖动中被拖把手显示数值气泡（`data-value`），`body[data-resize-cursor]` 按把手方向给光标（ew/nesw/nwse）。`lake-media-selected` 由 SelectionToolbar 的图片/视频 target 维护。
- **护栏**：`mediaResizeGeometry.test.ts`（纯几何：1:1 / 不跑飞 / 夹取取整 / 把手清单）+ `mediaCardResize.test.ts`（把手集合分型、线性与逐像素不跑飞、transform 预览零重排、拖动锁、Esc 取消、中断提交、键盘、阅读态、内核 resizer 共存、两端 CSS 接管声明）+ `videoCardOps.test.ts` / `videoCardFit.test.ts`。上传任务生命周期归一（uploaded→done + 清残留任务）见 `videoCardOps.finalizeUploadedVideoCards()`，不变。

### 5.57 附件超限的统一拦截与提示（261117 用户反馈）

- **适用范围**：文档/小记/表格/多维表/画板/手写板中，从本地选择或粘贴的图片、视频、音频、PDF 和普通附件。上传入口统一先过 `src/lib/attachmentLimit.ts`，再读大字节、进上传队列或重试。
- **上限事实**：设置里的 `maxAttachmentBytes`（25/50/100 MiB）是本地插入上限；底层协议硬上限仍为 100 MiB。此前文档编辑器图片另有写死 25 MiB 的入口限制，会让“调到 50/100 MiB”对图片失效；261117 起本地图片也按该设置执行，保留 `MAX_IMAGE_BYTES=25 MiB` 仅作网络图片下载/小记旧入口的内存护栏。
- **提示口径**：`AttachmentLimitExceededError` 统一生成“无法插入「文件名」：文件大小为 X MiB（比上限多 Y），当前附件上限为 Z MiB。可在「设置 → 常规 → 附件大小上限」中调整。”桌面 `useDesktopShell` 订阅后显示 8 秒通知并提供「打开设置」，移动端 `MobileApp` 显示 12 秒 error toast。
- **移动桥**：`assertResourceBytes(bytes, filename)` 对直接走 `bridge.uploadResource` 的多维表/表格/画板/手写板入口同样生效；错误先发全局提示，再按原路径返回失败。
- **实测**：开发版当前上限 50 MiB，插入 50 MiB+1 B 的 PDF 时提示“文件大小 50 MiB（比上限多 1 B），当前附件上限 50 MiB”，桌面通知含「打开设置」并确实打开常规设置；测试文件未落盘（首轮误放行的测试资产已清理）。
- **护栏**：`attachmentLimit.test.ts`、`resourceUpload.limit.test.ts`、`attachmentLimitWiring.test.ts`、移动 `attachmentLimit.test.ts`、PDF 导入与跨端资源行为契约。

### 5.59 卡工具条弹层家族几何与提交语义（261119 读码 + 实测；已核实行为）

- **CardMenu 内核家族几何**（`.ne-card-toolbar-select-menu` 下拉菜单；样式源 = vendored `lakex-doc.css` `.ne-card-toolbar-select-menu*` 规则 + `antd.css` `.ant-dropdown-menu`，非自造）：**5px 圆角**（`lakex-doc.css:842`，压 antd 基础的 2px）/ **无 hairline**（`antd.css` `.ant-dropdown-menu` 只有白底 + 三层 box-shadow、无 border，`lakex-doc.css` 也不补边）/ **30px 行**（菜单项 `line-height: 30px`、`padding: 10px 20px 10px 30px`，`lakex-doc.css:845-851`）/ **14px 字**（`.ne-card-toolbar-select-item-label` `font-size: 14px; line-height: 22px`，`lakex-doc.css:885-889`）/ **30px 对勾槽**（`.ne-card-toolbar-check-icon` 常驻 `width: 30px`、`left: 2px` 绝对定位、`opacity: 0→1` 由选中态翻转，几何不动，`lakex-doc.css:860-875`）。出处：`src/features/editor/selectionToolbar/cardMenu.tsx` 头注释 + 云端图片工具栏逐字同构实测。
- **图片 imgsize「宽高」弹层提交语义**（`MediaSizePop.tsx:3-12` 实测）：**Enter 提交**（`isImeConfirming` 判据统一收口）；**IME 组字期不提交**；**无应用按钮、无可见脚注**（语义提示走输入框 `title` → 全局 `.ln-tip` 悬停气泡，样板没有可见说明脚注）。25/50/75/100 预设档点选即应用，收起由调用方应用语义负责。
- **内核 antd KButton 可作卡弹层按钮 + 输入行可复用**：`FrameworkUiLib.Button`（= 内核 antd Button，`er4`）可直接作卡弹层按钮——实例 = 链接编辑弹层「确定」（`kernelUiAtoms.tsx:125,158`）；`.ne-card-toolbar-input` + `.ne-card-toolbar-input-title` 输入行是内核同一条共享规则，可在卡弹层复用（实例 = `MediaSizePop` 输入行，`MediaSizePop.tsx:7`）。
- **护栏**：`videoSizeMenu.render.test.tsx` / `cardContextMenu.test.ts`（同家族表面）。

### 5.60 内核文内表情面板（unicode-emoji）的搜索机制 + 补丁口径（261119 读码 + bundle 实测；已核实行为）

> 用户报「Lake 文档里的表情筛选什么都筛不出来」（搜「火」空结果）。面板 = `5.35 ①② 的 `ne-ui-unicode-emoji-panel`（unicodeEmoji 占位卡唤起，底部 tab 表情/人物/自然/食物/旅行/活动/物品/符号）；**与「目录选表情」面板（`src/lib/emojiSearch.ts` + `NodeIconPicker`，另一套数据另一条流）无关**。

- **搜索链路**：搜索框（`ePX`）→ `onInputChange(value)` → `getDisplayGroupArray` → `getDisplayEmojiGroups` → **`getSearchItems`**（`lakex.js`）：`new Fuse(items, { includeMatches, includeScore, distance: 12, keys: ['keywords'] }).search(q).filter(score <= 0.1)`；空查询直接回全量。Fuse 是**内核自带的 fuse.js 6.6.2**（bundle 内 `class eid`，`eid.version = '6.6.2'`）。
- **数据**：面板 props `emojiMap`/`emojiGroups` 来自 `unicodeEmoji` 插件 option（`eRn`：`new eRn(config)` 做 Object.assign 合并；编辑器 config 的 `unicodeEmoji: { emojiGroups, emojiMap }` 会经 `lG.extend`（`framework/editor/src/editor-option.ts:117`）注入 `plugin.option._option` ⇒ **存在未文档化的官方数据注入面**）。不注入时走面板 defaultProps：`emojiMap = ePW`（`JSON.parse(inflate(base64))`，**1467 条** emoji → 空格分隔的英文短名 + CLDR 中文词，**1460/1467 含中文**，如 🔥 = `fire flame tool hot cook 旅行 地点 火`）+ `emojiGroups` 8 组（表情/人物/自然/食物/旅行/活动/物品/符号，与用户截图一致）。
- **病灶（原实现为什么什么都筛不出）**：Fuse 评分 = `errors/len + |命中位置 − location(0)|/distance(12)`，且 Fuse 自身 `threshold` 0.6 先行判 `isMatch` ⇒ 命中位置离开词条开头就丢分、**超过 ~0.7 字符整条 0 命中**；中文关键词全在词条尾部 ⇒「火」0 命中；英文也只有词条首词能过 `score <= 0.1` 滤网（fire ✓ / apple ✗）。字段长度归一（最终 score = bitap^norm）另把长词条的满分抬过 0.1 ⇒ 表现 =「什么都筛选不出来」（浏览/分类/空查询不受影响）。
- **补丁口径（`vendor/lakex-doc-react/LOCAL-CHANGES.md` #34）**：`getSearchItems` 的 Fuse options 加 **`ignoreLocation: !0` + `ignoreFieldNorm: !0`**（位置/字段长度不计分；`score <= 0.1` 保留 = 「≤10% 错字」紧口径）。**实测口径**（从 bundle 抽 Fuse+ePW 跑，护栏 `src/features/editor/emojiPanelSearch.test.ts` 可复跑）：火→9 条（🔥/🌋/🧯/🚀/❤️‍🔥…）、苹果→🍎🍏、house→🏠 等 7 条、fire→13 条、空查询→1467 全量、house/fire 不出 🍎。**数据无需补中文别名**：ePW 已含中文关键词，不用桥接 `src/lib/emojiSearch.ts`（那是「目录选表情」面板的数据层，两套面板两套数据，勿混勿并）。
- **扩展点结论**：`unicodeEmoji` 插件 option 只能注入 `emojiMap`/`emojiGroups` **数据**，救不了评分语义（除非把 1467 条数据整份搬到宿主重建成逐 token 短词条）⇒ 搜索函数本身无扩展点，走 LOCAL-CHANGES 最小补丁（同 #32 例外）。重转内核后 `emojiPanelSearch.test.ts` 会红提醒重放；`doc.umd.js` 有同一函数但不在构建链路、未打补丁。

### 5.61 书签卡封面「闪烁环」真身、「未变才写」守卫与「两级皆败静默隐藏」（261119 录屏取证 + 隔离实例复现 + 用户裁决；已核实行为）

> 用户报「文档里卡片的闪烁问题」（录屏 `Screenrecorder-2026-11-19-18-48-16-295.mp4`，Lake 文档阅读态，书签卡在视野内）。

- **真身 = 书签卡封面 img 的 onError 兜底同值重写环（不是布局回写扫描）**：内核 `_getCoverElement`（`lakex.js` 两处：块卡/h5 卡）的 `onError` **无条件** `coverRef.current.src = 兜底图`（`gw.alipayobjects.com/…A*MfA2QIGNXcE…`，构建期被 `lakexLocalize` 本地化为 `/vendor/lakex/alipay/A_MfA2…`）。封面 URL 失败（CSP/断网/防盗链）且兜底图也拉不到时：error → **同值**重写 src → 浏览器**重新拉取**（实测 `img.src = img.src` 会重新走一次加载）→ 再 error → 再同值重写……**网络往返节奏（实测 ~0.4–0.8s/圈、无上限）的加载/破图闪烁环**；封面盒在「loading 空盒 ↔ 破图盒」交替 = 用户看到的卡片闪烁。
- **复现（隔离实例，dev 数据含录屏同款文档 `01--IO基础` + mmbiz 封面）**：断网态下 15s 窗口实测 **28 次 img-error + 27 次同值 src 重写**（写次数对齐网络节奏）；修复后同窗口 **2 error + 2 写（mmbiz→兜底各一）后静止**。
- **修法 = AGENTS I2「未变才写」+ 261119 用户裁决「两级皆败 ⇒ 静默隐藏缩略框」，应用层运行期 DOM 补丁**（`src/features/editor/bookmarkCoverFallbackGuard.ts`，挂在 `createLakeDocument` 的 mount，桌面/移动/预览共用）：① 给封面 img 挂**元素级 src 访问器**，赋值与 attribute 现值一致时直接跳过（不触发浏览器重拉）；内核 onError 语义不变——首次失败照常写兜底（值不同），兜底再失败时同值写被吞、环终止。② **两级皆败不再停在破图/兜底图（261119 用户裁决：静默隐藏缩略框，卡片只留标题/来源行）**：每次 error 分发结束时看内核 onError 有没有把下一级写上路（分发内**异值**写 = 兜底接力中；同值写被吞/根本没写 = 无下一级）⇒ 无下一级即给封面 img 加 `lake-bookmark-cover-failed` **静默隐藏**（样式单一来源 `styles/feature.css`：display:none + 兄弟 `.ne-card-bookmark-body` 摘封面间距 = 无封面排版；@layer feature 压内核 legacy 层，无 !important）；单级失败兜底图照常显示，真实换图（异值写）/加载成功（load）摘类恢复显示。隐藏只动封面 img 本体：卡壳 102/78px 定高不变、标题/来源行不塌、隐藏后零跳版。**不动内核产物**（LOCAL-CHANGES §二.1 应用层优先）。移动端已有同款镜像（`src/mobile/editor/edit-surface-kernel.css` 三条同名规则 + mobileLayers 基线登记，261119 集成补齐——移动端样式层不加载桌面 CSS，镜像 parity 见 `bookmarkCoverFallbackGuard.test`）。
- **录屏取证修正（证伪「0.8s 布局回写环」假设）**：录屏 24.35fps/200帧，逐帧差分的「每 24 帧周期尖峰」= **H.264 GOP 关键帧再量化伪影**（全帧 ±1–2 luma、幅度在第 4 位小数抖动、静止段逐位相同、>8 luma 的变化像素只集中在 ~3150px 的封面盒）⇒ **不是整页重排、不是应用侧定时器**；真实 DOM 变化全部在书签卡封面盒（`tblend` 全帧差分 >8 luma 阈值与封面盒逐帧统计一致）。扫描器家族（`mountVideoCardLayoutSync` / `mediaCardResize`）已同步补「未变才写」（`applyVideoLayout` 与把手属性同值不写，护栏 `layoutWriteOnce.test.ts`：静置扫描 N 次 = 0 DOM 写、真实变化正常写）。
- **护栏**：`src/features/editor/bookmarkCoverFallbackGuard.test.ts`（写次数断言：无守卫环 20 error = 20 写、有守卫 = 1 写、隐藏后 error 风暴仍 1 写；单级失败兜底图仍显示 / 两级皆败隐藏 / 真实换图与 load 恢复显示；隐藏态类与 `styles/feature.css` 的接线 pin；内核 onError 前提 pin——重转内核后提醒复核）+ `layoutWriteOnce.test.ts`。

## 5.62 面板态必须「开面板当帧」显式钉 --mb-app-h（§5.36 家族；261119 设备逐帧实测）

- **现象**：移动端编辑态点 dock「＋」展开插入面板 ⇒ 正文滚动口突然长高、Chrome 把 scrollTop 钳到新下限（实测 491→179=sh−ch，短文档整屏跳到文首）＝「编辑区跳走/不可见」；收面板时恢复逻辑再反向跳一次。引入点 = 261111 流畅性批 f7d39f45（`--mb-app-h` 同值跳过/键盘态不写变量优化），随 v1.5.0 线携带。
- **根因（两层）**：① `useEditSurface.ts` 的「target ≈ innerHeight ⇒ 清除 --mb-app-h（100% 等价）」短路分支 + effect 依赖数组缺 [innerHeight, 面板态]——键盘在面板**背后**收起（innerHeight 530→842）时 effect 不重跑，变量停在键盘态「已清除」⇒ 外壳回退 100% ⇒ 滚动口 +面板高；② 即便 effect 会重跑，resize→layout effect 之间仍有 **≥1 帧「变量缺席」窗口**，浏览器在该帧钳 scrollTop（钳位瞬时不可逆）⇒ 只修依赖不够。
- **口径**：**面板态（panelMode||closing）必须在点「＋」当帧（键盘未收）显式把 --mb-app-h 钉成字面量**；「100% 等价」短路只许用于**无面板的纯键盘态**；effect 依赖含 innerHeight 与面板态。261111 的「键盘动画期间同值跳过/零写」收益保留（ref 守卫同值跳过）。
- **护栏**：`useEditSurface.test` 回归用例（键盘态点＋ ⇒ 面板开当帧显式写、收起后回 100% 等价；去掉依赖即红）+ 复现装置 `scripts/mobile-audit/dock-panel-stability.mjs`（CDP：scrollTop 位移≤2px / 滚动口恒定 / `.ne-engine` 同实例不重挂 / 面板态变量显式在位；同机同文档修前 FAIL×4、修后 ALL PASS，冷启动复跑稳）。

- **261216 补充**：拿到键盘高度时直接用实测值，免除面板内容对高度的下限要求。收起键盘后重开面板沿用本次编辑测得的键盘高度，面板最多占稳定视口的一半，剩余内容在面板内纵向滚动。恢复键盘时等占位交接再撤掉面板。Android 16 设备实测键盘和面板均为 312 CSS px，切换前后工具栏上沿均为 474.3 CSS px。表情插入后系统返回先回插入面板，再次返回收起工具栏面板，正文和编辑会话保留。

## 5.63 `insertAtSelection` / `insertCard` 在「选区触卡」时 = 整卡替换或静默丢失（261123 用户现场 + 模拟器实测 + 官方语义）

> 用户报（真机小米）：「正在加密文本卡里打字 → 点 dock ＋ → 表情 → 选一个表情 ⇒ 表情把整个加密块替代了，加密块消失」（数据破坏级）。复现装置：模拟器 `lake_mobile`，文档内「加密文本」自研卡（`lake-locked-text`，卡内正文是 React `<textarea>`）。

- **官方语义（`docs/lakexEditor-developer-docs/08 命令列表`，insertAtSelection 条）**：「**如果选区非折叠，被选中的内容将会被替换为插入内容**」。整卡选中在内核模型里就是一段**非折叠选区包住卡片节点** ⇒ 插入 = 替换整卡。`insertCard` 同走选区插入/替换，同病。
- **三种实测结果（同一入口，按内核选区形态分叉）**：
  1. **内核选区 = 整卡选中（非折叠包卡）** ⇒ **整卡被插入物替换**（用户现场：加密文本卡被 `<span>😀</span>` 顶掉；卡内明文/密文一并消失）。
  2. **卡片聚焦态**（点卡头后 DOM 选区折叠在 `NE-CARD.ne-focused`）⇒ **插入静默丢失**（模拟器实测：表情 🍇、日期卡都没落进正文任何位置，`execCommand` 疑似返回 null；卡片仍在）。
  3. 正文普通光标/文本选区 ⇒ 正常插入（含「折叠光标在卡旁段落」也正常落在段落里）。
- **触发面的焦点细节（修复依据）**：在卡内 textarea 打字时，DOM 选区锚点仍在**卡片 DIV**（textarea 不产生文档选区）；点 dock「＋」后 `useEditSurface.applyImeSuppression` 旧路径把 textarea 的 `closest([contenteditable])` 当宿主回焦 ⇒ **焦点被内核宿主抢走**，后续插入物一律按「内核选区」落位（= 上面 1/2 的坏分支）。
- **应用层口径（261123 修复，不动内核）**：① 表情等小文本落点 = **输入面优先**——焦点在 textarea/input 时走 `setRangeText` + 冒泡 `input` 事件插进输入面光标处（`src/features/editor/fieldInsert.ts`），一个内核命令都不发；② **卡片保护区**——`insertAtSelection`/`insertCard` 在「选区触卡」（折叠光标在卡内 / 非折叠选区与卡相交）时**一律不执行**，明确提示不静默（`src/features/editor/insertGuard.ts`，桌面/移动/小记共用判据；挂在文档 dock 的 exec 层 + 小记写作卡工具项）；③ IME 抑制「谁聚焦就抑制谁」（`useEditSurface` 字段分支，焦点/光标留在卡内输入面）。
- **同类入口排查结论（261123 P1-B 复测补全）**：内核**通用插入通道全部同语义**——`insertAtSelection`（表情）、`insertCard`（状态/日期/代码块/日历/文本绘图等）、`insertFiles`（图片/拍照/附件/音频/视频的唯一通道，`EditorDockHost.insertFile`）、`table`（表格）在「整卡非折叠选中」下**全部把整卡顶掉**（模拟器实测逐个复现：`range@NE-HOLE` 选中加密文本卡 ⇒ 插图片/插表格后 `card:false, holes:0`，插入物顶在原位）；「卡聚焦折叠态」则是插入静默丢失（表情/日期实测）。⇒ 守卫覆盖：文档 dock exec 层（insertAtSelection/insertCard）+ `EditorDockHost` 的 `insertFile`/`onInsertTable`（媒体五项与表格）+ 小记写作卡的 表情/日期/附件（`quickNoteToolbarWidgets.ts`）——被拦提示走**可注入通道**（移动端 `src/mobile/main.tsx` 装 showToast；桌面宿主未装 = 静默拦下，卡片安全优先，桌面接线待补）。**已知边界**：小记写作卡的「图片」是内核内置工具项（字符串 id `image`，插入走内核内部路径，无我方可拦入口）⇒ 整卡选中态下它仍可能吞卡，**不在我方守卫面**（内核未文档化插入拦截点）；文档编辑器的内核图片工具条/桌面端媒体链同理，桌面批另行收口。
- **护栏**：`src/features/editor/insertGuard.test.ts`（7 例：卡内折叠/卡包装折叠/普通光标/跨卡选区/纯文本多段选区不误伤/无选区/提示通道注入）、`src/features/editor/fieldInsert.test.ts`（5 例）、`src/mobile/editor/dockInsertGuard.test.ts`（文档 dock / EditorDockHost 媒体与表格 / 小记工具项的接线静态契约 + 移动端提示通道）。

## 5.64 表格「悬停删除行/列」后选中变红/像选不中：内核 mouseleave 不派发 + 浅色 token 未覆盖（261211 用户动图 + 运行时实测）

**现象**（261211 用户）：表格行正常选中是蓝条；光标只是**悬停**删除按钮（图标变红、未点击），再选任何行都变红/像选不中；关闭文档重开恢复。

**双层根因（Electron 44 + lakex v1.99.0）**：
1. **内核删除按钮的 `mouseleave` 在表格 UI 内实测不派发**：`mouseenter` 正常（`ne-ui-selection-highlight-row` 加到 `ne-table-wrap`、`.ne-table-highlight` 显示）；移开鼠标只派发 `pointerleave` / `mouseout`，`mouseleave` 在删除按钮、行条、祖先上都不出现（同页 body 上的普通 div 正常）。内核只用 `mouseleave` 移除 ⇒ 类名永久残留。之后任何行/列被选中都命中 `.ne-ui-selection-highlight-row .ne-ui-table-row-bar.ne-ui-selected { background: var(--lakex-editor-table-bar-danger) !important }` ⇒ 选中条变「删除红」；同时 `.ne-ui-table-row-bar-move` 被同一类名隐藏（拖拽手柄消失）。文档重开 = wrap 重建 ⇒ 恢复。
2. **261210 的「去红」只覆盖 dark/warm**：`--lakex-editor-table-bar-danger` 当时写在 `[data-theme=dark]/warm .lakex-default-theme`，浅色主题没有映射；运行时 `getComputedStyle` 实测浅色仍是内核内联 schema 的 `#E4495B5A`。`.ne-table-highlight` 的 `opacity:0` 只藏了覆盖层，藏不掉残留类名带来的 danger 条。

**收口（不动 vendor bundle）**：
- 新增 `src/features/editor/tableSelectionHighlightGuard.ts`，在 `createLakeDocument` 里挂到 mount：删除按钮的 `pointerout`/`mouseout`（relatedTarget 在按钮外）、非删除区的 `pointerdown`、容器 `scroll`、窗口 `blur`/页面隐藏时，移除 wrap 上的四个 `ne-ui-selection-highlight-*` 类并 `display:none` 覆盖层；只清 DOM 状态，下一次 hover 的 `show()` 会重新建立。内核将来修好 mouseleave 也无害。
- `kernel-theme.css` 把 `--lakex-editor-table-bar-danger` 改成**主题无关**的 `:root .lakex-default-theme / :root .lake-editor-mount`（0-2-0 压内核 0-1-0 内联 schema，light/dark/warm 一起生效）；`.ne-table-highlight` 同样用 `:root` 抬特异性做 `opacity:0`，不再新增 `!important`（ui-metrics 允许清单仍 5/5）。

**运行时实测（dev 浅色主题，真实表格）**：悬停删除按钮 ⇒ wrap 有 `ne-ui-selection-highlight-row`，选中条 `color(srgb 0.247 0.373 0.627 / .35)`（accent，不是 red）；移开 ⇒ wrap 回到 `ne-table-focus ne-focused`、覆盖层 `display:none`、选中条回 `rgba(47,142,244,.8)`；再点第 3 行正常蓝选中。

**护栏**：`src/features/editor/tableSelectionHighlightGuard.test.ts`（8 例：pointerout/mouseout/按钮内不清/pointerdown/删除按钮 pointerdown 不清/scroll+blur/dispose/接线）、`src/styles/kernelButtonColorPins.test.ts`（主题无关映射 + `:root .ne-table-highlight` 无 !important）、`src/styles/cssLayers.test.ts`、`ui-metrics`。


## 5.65 编辑态 DOM 骨架：工具栏在 `.ne-editor-body` 之外，正文列 `.ne-editor-wrap-content` 才是内容几何（261214 文档标题调位时实测）

**挂载点会被内核重建**：创建时内核在传入的 root 上 `innerHTML = ''`（bundle 38466）再 append 自己的 `.ne-editor` ⇒ **React 不能把子节点渲染进挂载点**（下一次重建即被抹掉），需要自定义块时用 portal 挂进内核容器并幂等重新落位。

实测层级（编辑态）：

```text
<root = 我们传入的 .lake-editor-main>
  .ne-editor
    .ne-editor-header   // 「返回文档」等
    .ne-ui              // 内核工具栏（.ne-ui-toolbar …）—— 在 body 之外
    .ne-ui-extra
    .ne-editor-body     // position: relative
      .ne-editor-wrap   // **滚动容器**（resolveScrollNode 的编辑态基准，overflow-y:auto）
        .ne-inner-overlay-container     // absolute
        .ne-editor-wrap-content         // ← **正文列**：居中/限宽/给大纲让位后的真实内容盒
          .ne-editor-outer-wrap-box > .ne-editor-wrap-box > (.ne-editor-extra-box | .ne-editor-box | footer)
```

**对齐不能按 `.ne-editor-wrap` 量**：1280 宽窗口 + 大纲常显实测 wrap `left=262 / w=1018`，而 `.ne-editor-wrap-content` `left=665 / w=605`（正文列被居中 + 让位大纲）；正文文字左沿 = `content.left + .ne-engine padding-left(56px)`。所以要与正文左内距对齐的自定义块必须挂在**正文列**里（挂 wrap 上会贴到编辑器最左，实测标题与正文错开 400px）。

**工具栏位置**：`.ne-ui` 在 `.ne-editor-body` 之外 ⇒ 往正文列顶部插块天然就是「工具栏之下、正文之上」，且随正文滚动（滚动容器是 wrap）。

**重建语义**：卡片变更后 `.ne-editor-wrap` 可能被重建（EditorTab 既有观测）⇒ 自定义块必须幂等重新落位 + 只观察 `.ne-editor-body` 的**直接子节点**（打字与瓦片渲染不触发，避免 MutationObserver 过热）。

**参照实现**：文档标题（261214 用户点单）= `DocumentTitle` 经 portal 挂进正文列第一个子节点（`features/editor/docTitleHost.ts`；`src/styles/uiPrimitives.test.ts` 的 portal 白名单登记，理由：不是浮层、无遮罩/定位/层序）；锁定态是 Viewer（无 `.ne-editor-body`）⇒ 宿主判 null、回退原位渲染。**261226 修**：锁定态是 Viewer（无正文列）⇒ 宿主挂在 `.ne-viewer` 下、`.ne-viewer-body` **紧前面**（滚动容器是 `.ne-viewer`，即滚动内容第一块，随正文滚走）；不要回落到 `.lake-editor-main` 之前（固定悬浮，用户明确不要），也不能放 main 之后（被 `flex:1` 的正文挤到最底）。编辑态仍走正文列 portal。护栏：`docTitleHost.test.ts` 的 Viewer 用例。

### 5.62 文档导出的本地资产端口错配与 GFM 表渲染（261222 用户反馈定位）

- **症状**：dev 实例（assetPort 19877）导出「Markdown 资料包」的 `images/` 为空；导出 PDF 无图。正文里明明有图。
- **根因**：保存时 `stripAssetAccessToken` 会把 md_cache 里本机资产 URL 全归一到 canonical 19876；而 `electron/noteExport.ts` 的 `localAsset*Re` 只按 `currentAssetServerPort()`（19877）匹配 ⇒ 0 命中且 `skipped=0`（连缺图提示都没有）。prod 19876 掩盖此 bug。
- **修复**：`localAssetPortAlternation(port)` 取 `[19876, port]` 去重（不放开任意端口，避免误认正文 localhost 链接）；`localAssetLakeSrcRe` / `localAssetHtmlImgRe` / `localAssetMdImgRe` 三个工厂都同时认当前端口与 canonical。回归 `electron/noteExport.port.test.ts`（port=19877 时 md 包复制 `images/pic.png` 并改写相对路径；PDF HTML 得 data URI）。
- **附带**：`mdToHtml` 此前完全不支持 GFM 表格（转文档表格后 HTML/PDF 导出会显示成管道符段落）⇒ 加 table 分支（table/thead/tbody/th/td、转义 `\|`、单元格 `![]()` 由 inline 处理）并在 `wrapHtmlPage` 加表格字面量 CSS；回归 `src/core/mdToHtml.test.ts`。发版前 review 补：分隔行列数必须 = 表头列数（GFM），否则 `| a | b |\n|---|` 误当表格；`delim.length === header.length` + 回归。

### 5.63 首进视口的 fit-width 表：未连接时 0 宽测量被 _map 夹成 40px 超长表（261222 用户反馈）

- **复现**：fresh dev 打开 `bc571b75-...`（擅长把想法整理成结构清）下滑到表：`ne-table-wrap` 宽 465/731，但 `<col width="40,40,40,39">`、单元格 40px，表高 3616（731 宽时）；正常应为 116×4 / 182×4。初始 `_updateFitWidth` 日志 `w:0, isConnected:false` ×4，`_map([187…], 0)` 因 `Math.max(40,…)` 每列触底，随后被写进全局 `colWidthsMap` + DOM；约 300ms 后 ResizeObserver（`dg(...,300)`）才 `updateSizeChange → _updateFitWidth` 恢复，所以看到「先超长、再闪正」。
- **根因**：虚拟渲染先建表再挂载；`_updateFitWidth` 的 rAF 在连上前执行、宽 0，`_map` 的输出伪合法（全 40），`fitWidth` 路径直接落盘。
- **修法（vendor LOCAL #40）**：当 map 结果全列 ≤40 且 `!e._rootNode.isConnected || width<=0` 时**不写 colWidthsMap/DOM**，按帧重测（`_fitRetry`，上限 240 帧）；挂载后第一帧量到 465 → 116,116,116,116 立即定列。连上且真正窄窗（全列触底）仍走原逻辑。
- **实测**：补丁后 reload 采样首帧 `465|465|1346|465|116,116,116,116|116`（t=551ms），全程无 40px 态；之前同场景 t=558 起 `…|160|40,40,40,39|40` 持续到 t=2512。护栏：`src/features/editor/tableFitWidthGuard.test.ts`（source + dist）。

## 5.66 画板思维导图：结构 / 分支 / 形状 / 标记 / 概要（261222 重做 + 261222 B 布局改版）

> 注：261222 B2 已再改版（§5.68）：不再把按钮塞进 `.popup-toolbar`（那条 bar 过长、会被左侧工具条覆盖）；改独立 40px contextual toolbar，加文字样式，标记改 `data.emojis` 原生内联。本节其余 transform/模型/概要结论仍成立。

> 对象是**画板内**的思维导图（`@plait/mind@0.93.4` + `lakex-drawnix`），不是 Lake 内核的 `ne-card` ⇒ 不改 `lakex.js`，也不存在 lakex 官方命令。全部走 plait 原生 `MindTransforms` / `MindQueries`（官方文档的“11 种结构 / 3 种形状”上游只有 9 / 2，先用原生的）。

- **入口（261222 B 起）**：右键菜单不再有「思维导图」入口。选区全为导图节点时，`LakexMindMapFloatingToolbar` 用 portal 挂进 Drawnix 的 `.popup-toolbar .stack_horizontal`，显示 5 个紧凑按钮：结构 / 分支 / 形状 / 标记 / 添加概要（`data-mind-toolbar-action`，`order:-1` 排在文字工具前；28px 按钮、gap 0，host `:has(.lakex-mind-toolbar)` 把 stack 的列 gap 从 4 压到 2）。点按钮在按钮下方开固定定位的 `.lakex-mind-toolbar-panel`（内为 `LakexMindMapMenu`，`initialView=layout|branch|shape|markers`）。
- **右键菜单（261222 B）**：只剩通用项：添加文字/添加图形/添加连线、创建副本、添加到素材库、**删除**；原「实际尺寸」「自适应」与导图子菜单已移出。删除 = `board.deleteFragment(actionSelection)`（plait mind-aware deleteFragment；实测 mind 节点、geometry、arrow-line 都能删）。
- **选区会被菜单点击清掉（关键坑）**：左键预选后右键/点菜单，pointerup 先 `clearSelectedElement` ⇒ `getSelectedElements(board)` 变空；`MindTransforms.setLayout/setShape/setBranchShape` 只作用在**当前选区**。右键菜单在 `position` 变化时 `selectionSnapshot` 快照（删除/复制用它）；悬浮条在 `pointerdown` 时 `setPinned(getMindSelection(board))`，且 `ensureMindElementsSelected(board, elements)` 把捕获的 elements 用 `clearSelectedElement + addSelectedElement` 放回 `BOARD_TO_SELECTED_ELEMENT`。`applyMindMarker/clearMindMarkers/insertAbstract` 用传入的 elements/path（marker 动作也 ensure，保持选中）。
- **结构**：9 个 `MindLayoutType`：`standard` / `right` / `left` / `upward` / `downward` / `right-top-indented` / `right-bottom-indented` / `left-top-indented` / `left-bottom-indented`；根节点全 9 个，子节点用 `MindQueries.getAvailableSubLayoutsByElement` 过滤（右侧子节点实测只给 `right,right-top-indented,right-bottom-indented`）。`MindTransforms.setLayout(board,type)` 写入 `element.layout`（`standard` 根还会设 `rightNodeCount`）；子节点可独立设（嵌套），实测给 `子节点C` 设 `right-top-indented` 后读回生效。当前值：`MindQueries.getCorrectLayoutByElement`（多个选区不一致则为 null）。
- **分支样式**：`BranchShape` 只有 `bight`（弯）与 `polyline`（折线）。⚠️ **属性在父节点上**：`drawLogicLink/drawIndentedLink` 读 `getBranchShapeByMindElement(board, parent.origin)` ⇒ 选中的节点 = 它到所有子节点的连线样式（不是它的入边）。所以 `MindTransforms.setBranchShape(board, shape)` 作用在选中的（父）节点上；根节点选 = 整图，子节点选 = 这一支。写之前必须先 `ensureMindElementsSelected`。
- **形状**：`MindElementShape` = `round-rectangle` | `underline`（`MindTransforms.setShape`）。`underline` 在 plait 里是“沿分支的下划线”，根没有入边所以看起来没效果：我们把它镜像到画板容器 `data-root-shape="underline"`，CSS 给 `svg g.root .plait-text-container` 补 `text-decoration: underline`（未改正文）。
- **标记（自定义数据）**：存在 `element.data.mindMarkers = { priority?: 1-7; progress?: 1-7; flag?: 1-7 }`（随 `plaitValue` 序列化，不改协议）。三类各最多一个；主标记面板里选同值 = 取消，选同类其它值 = 替换（多选以“是否全部已有该值”判定，统一设置/统一清除）；`清除标记` 清空全部。`mindMapMenuModel.ts` 校验坏数据。
  - 渲染（261222 B）：按 `getTopicRectangleByElement` 的**文字框**定位，把标记放在**文字前面**的左侧留白（`topicRect.x - size - 2`；1 个 16px，多个按竖向列、用剩余高度缩到 10-16px）——不再浮在节点上沿、也不盖文字。`PlaitElement.getElementG(element)` 的 g 里 append `<g class="lakex-mind-markers">`（SVG 坐标，缩放/平移自动走）。「优先级=彩色圆底+白数字；进度=时钟/绿环/完成勾；旗帜=色底白旗」。
  - 点击换标记（261222 B）：marker g 上 `pointerdown stopPropagation`、`click` 派发 `MIND_MARKER_CLICK_EVENT`（`lakex:mind-marker-click`，detail = {board, element, kind, value, rect}）；`LakexMindMapFloatingToolbar` 收到后在标记下方弹 `.lakex-mind-marker-edit`：同类型 1-7 + 删除（trash），Delete/Backspace 也删；点当前值只是关掉。
  - 同步：`DrawnixBoardCore` 在 `[board, scene]` 的 rAF 里 `syncMindMapDecorations`（形状/文本/结构改变都重画），另在 host SVG 上挂 `MutationObserver`（每实例一个）幂等补回；用 `dataset.lakexMindSign` 比对数据+几何签名，同值不动 DOM（否则自己触发的 mutation 会成环）。
- **概要**：`MindTransforms.insertAbstract(board, elements)`（多选；`canSetAbstract` 要求不是根、不是 abstract、未被现有 abstract 覆盖才可点）。选中同一侧的连续子节点（实测右向布局 子节点A+B）→ 一个 `start=0,end=1` 的「摘要」`mind_child`；再选 `子节点C` 可再建一个 `start=2,end=2` 的 → **多个概要并存**。⚠️ plait 在 `standard`（平衡图）里若选区跨左右两侧会拆成两个抽象（0-0 + 1-1）——上游语义，不是重复 bug。
- **插入预设**：`preset === "mindmap"` 改为 `createEmptyMind(board,[600,320])` 默认单根（「中心主题」）；旧「主题+需求/方案/计划」模板删除。
- **右上角 zoom 左侧（261222 B）**：`LakexBoardZoomActions` portal 进 `.zoom-toolbar .stack_horizontal`（`order:-1`，36px），1:1 按钮 → `BoardTransforms.updateZoom(board,1)`；框选按钮 → `BoardTransforms.fitViewport(board)`。实测：zoom-in×2 由 100→120，点 1:1 → 100，fit → 69。
- **验收**（隔离 Electron 可见窗口 CDP，`LAKE_USER_DATA=/tmp/lake-mind-test-1`）：结构 upward→standard→right、子节点 right-top-indented；根/子分支 polyline；根 priority3+progress7+flag2、标记 DOM、同值取消/再设；多选两子节点→摘要 0-1，再添摘要 2-2；根 underline 显示并撤回；261222 B：zoom 两按钮、悬浮条 5 按钮+结构面板 9 项、内联标记（3 个竖列，不盖字）、点标记改 3→5、trash 删除 priority、右键删 leaf 节点/geometry/arrow-line 各计数各 -1；以上 reload 后全在。⚠️ **`document.hidden` 的窗口 rAF 不跑**（数据已变但 DOM 不更新）——验收必须用可见窗口（或 `--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling`）。
- **护栏**：`src/features/board/mindMapMenuModel.test.ts`（纯模型）、`mindMapMenu.render.test.tsx`（jsdom 菜单/删除）、`mindMapFloatingToolbar.render.test.tsx`（zoom portal、悬浮条、结构面板、概要禁用）、`mindMapDecorations.test.ts`（接线/CSS/preset 源码级）；重建 `npm --prefix vendor/lakex-doc-react run build`。

## 5.67 @plait 依赖升级评估（261222 B）

- 当前：`@plait/{core,common,layouts,draw,mind,text-plugins}` = **0.93.4**（vendor `^0.93.1` 的锁版本）。npm 最新 = **0.94.2**（2026-12-14）。
- 逐字节比对：`@plait/mind` 的 0.94.0 / 0.94.1 / 0.94.2 `plait-mind.mjs` 与 0.93.4 **完全相同**（类型、实现都相同；只有 package.json/source map）⇒ 升 @plait/mind 无任何能力/修复收益。
- 全套 0.94.2：layouts / mind / text-plugins 的 JS 尺寸与内容相同；**core（+630B）、common（+303B）、draw（-2679B）有改动**（core `moveToCenter` 行为、common animate、draw 的 hover preview/auto-complete 等）。
- 升级阻力：`patches/@plait+draw+0.93.4.patch`（蓝点快创 `setAutoCompleteCommitHost` 等本地补丁）在 0.94.2 的 draw 上已改动相关代码，必须整组 6 包同升 + 重做补丁 + 全量实测。**结论：为了思维导图能力升级 0.94.2 没有收益，先不升**；以后若为 bug 修/统一版本，按上述路径走。

## 5.68 对照云端语雀复刻思维导图 contextual toolbar（261222 B2，用户给链接+2张导图）

> 261222 B5 已回滚这条「独立条」：见 §5.70（改回 Drawnix 原 popup-toolbar 合并，保留所有原控件）。本节 B2 的观察记录保留。

参考页：`https://www.yuque.com/higaotianyu/eykur8/tfpqu9rbftih83a8`（用户在 Edge 登录；用 browser-skill 在真页面试过 2 张导图，测完已把改的概要/标记删掉）。

- **语雀真页观察（边聊边做）：**
  - 选中导图节点 = `.lake-diagram-board-contextual-toolbar`：**独立浮层**，`display:flex; height:40px; padding:0 6px`，白底 `border-radius:8px`、极轻 1px 边 + shadow；**不是**塞进网页/通用的 popup bar。7 按钮（`data-testid`）：`contextual-mindmap-layout`（当前结构小图）→ `contextual-mindmap-tree-edge` → 竖线 → `contextual-mindmap-shape` → 竖线 → `font-style` → `add-icon` → `add-link` → 竖线 → `add-abstract`。无文字 label；hover 才在按钮上方出黑底 tooltip（如「结构」「分支」「节点形状」「添加标记」）。
  - 菜单：结构 = 无 label 的图标网格（子节点可见 4 个 `standard-r` / `indent-br` / `indent-tr` / `timeline-r`）；分支 = 2 个线型 + 数字线宽 `3` + 颜色方块；形状 = 3 个（线 / 方 / 圆）；添加标记 = 优先级 1-7（红→橙→黄→灰 4-7）/ 进度 1-7（灰钟→绿环→✓7）/ 旗帜 1-7（红橙黄绿蓝紫灰）——和我们前一轮 21 个 swatch 的排序同。图标资源是 alipay CDN 的 21 个 svg（`insert-icon-priority-0..6` 等）。
  - **标记是文字前的内联 icon**：`.lake-diagram-mindmap-icon-container` 是同一 node g 里的 `foreignObject x=6 y=4.5 width=20 height=20`，文字 `foreignObject x=28` —— 节点因有 emoji 自动变宽，文字自动右移；不是 overlay 量坐标画在文字上面。点标记 → 节点下方（离 8px 左右、居中）出现白色圆角条：同类型 7 个 + 竖线 + 垃圾桶。点当前值/别值时更换；点 delete 删除。
  - **hover/选择**：hover 未选节点只出右侧浅灰 `+`（加子节点）；选中出现右上角小圆 resize handle、蓝色描边、上方 contextual toolbar；文字编辑时这一整条不显示。右键菜单：插入/添加概要/折叠/剪切/复制/复制为其它格式/粘贴/另存为图片/删除/删除单个节点（我们此次只做用户点名的「删除」）。加概要后选中抽象的 toolbar 会少掉结构/分支（我们未做细区分）。
  - 顶部 zoom 条：手形、fit、− 100% +、sparkle、>>；`1:1`（实际尺寸）与 fit 来自用户上一轮点单，我们保留在 −100% 左边。
- **我们的改法：**
  - `LakexMindMapFloatingToolbar` 改为**独立 `position:fixed` 的 40px 高白色圆角条**（`.lakex-mind-toolbar`，z-index 1200），不再 portal 到 Drawnix `.popup-toolbar`；用 `PlaitElement.getElementG(el).getBoundingClientRect()` 的选区并集中心定位：`top=anchor.top−52`（顶部放不下则 `bottom+12`），水平 clamp 视口；按钮 32×32、hover 底色、`data-tooltip` 上方黑气泡。
  - 选中导图节点时 `root.dataset.lakexMindContext='true'` ⇒ CSS `.lakex-drawnix-core[data-lakex-mind-context=true] .popup-toolbar{display:none}`：**隐藏原 Drawnix 长 popup-toolbar**（之前挂在里面 5 个按钮导致条太长、还会被左侧 draw-toolbar 盖住）；不再用 `:has` 压 gap。
  - 新条 6 个按钮：结构/分支 | 形状 | **文字样式** / 添加标记 | （canAddAbstract 时）添加概要。根/被摘要覆盖的节点 **隐藏**「添加概要」（语雀同款，不再 disabled 占位）。`hasBeenTextEditing(board)` 时 `getMindSelection` 不返回 → 文字编辑期间不盖住。
  - 文字样式 = 8 档字号（12..32，`TextTransforms.setFontSize`）+ B/I/U（`setTextMarks`）+ 7 个预设文字色（`setTextColor`）；走同一 `getTextEditorsByElement` 编辑器，实测把根 14→16。
  - 标记：`element.data.emojis` 存 `{name:'lakex-mind-marker:priority:3'}`（新前缀，`mindMapMenuModel` 解析）；`mindMapMenuActions.applyMindMarker` 同时写 `data.mindMarkers` 与 `data.emojis`，清标记也清两端。`installMindMarkerEmojiRenderer(board)` 覆盖 `board.renderEmoji`：lakex 前缀画我们的 16px 标记 svg，其它 emoji 回原实现。`getEmojisWidthHeight` / `NodeSpace` 于是**原生给文字前留宽、节点自动变宽**（=语雀同款）；不再用 `mindMapDecorations` 的 SVG overlay 量 rect。
  - 旧笔记：`migrateMindMarkersToEmojis(board)`（在 board 稳定后的 250ms setTimeout effect 里；**不能放 afterInit 同步**：会让 MIND_ELEMENT_TO_NODE 失效，卡片整张报 `can not get node from …`）把旧 `data.mindMarkers` 补成 `data.emojis`。`readMindMarkers` 两端都读（emojis 优先）。
  - marker click：`renderEmoji` 的 span 上 `pointerdown` 捕获 stopPropagation（防 clearing selection）+ `click` 抛 `MIND_MARKER_CLICK_EVENT`(detail {board,element,kind,value,rect})；FloatingToolbar 接到后把 `.lakex-mind-marker-edit` 放在**节点中心下方**（left=节点中心、translateX(-50%)，top=node.bottom+8），7 个同类 swatch + 垃圾桶。
- **实测**（隔离 Electron 9231，可见窗口）：迁移后旧 progress7/flag2 变成 `.lakex-mind-marker-emoji`（2 个，16px，位于文字左；节点宽度自动为 emoji 留位）；选常规节点→独立条（`data-lakex-mind-context=true`，native popup display none）；点结构→9 项面板→仍 setLayout；文字样式点 16→node.topic.children[0]['font-size']=16；直接触发 marker click→7 项条→选 5（data.emojis progress:5）、再开再点 trash（要真点请等选中布局不遮挡）→ emoji 变少。
- **注意/未做**：`link` 按钮、结构菜单 9 项 vs 语雀 4 项、形状 2 项 vs 语雀 3 项（@plait/mind 原生只支持 2 个 shape）；右击菜单的其它项；摘要 node 的 toolbar 区别 —— 均语雀上游功能但 plait 无对应能力/不是用户本轮点单，先不做。

## 5.69 261222 B3：导图悬浮条「点了没效果」的根因 = Plait pointerup 先清选区；分支图标照语雀重画

- **复现（用户报「点击悬浮框没效果」，附 GIF）**：正常单击选 `子节点A` → bar 出现（5 按钮）→ 点「结构」→ bar 消失、没有面板（之前用 `applyMindLayout` 后（ensure 选区）再点又能开，所以上一轮验收漏了）。
- **根因**：`LakexMindMapFloatingToolbar` portal 在 `document.body`，`pointerdown/pointerup` 会冒泡到 Plait 的全局 pointer handler → 在事件到达 React `onClick` 前先 `clearSelectedElement`。我们 `onPointerDown={rememberSelection}` 是 React 的根委托（比 document capture 晚），读到的选区已空 ⇒ `pinned` 空 ⇒ `openPanel` 的 `getMindSelection() ?? selectionRef.current ?? pinned` 全 null ⇒ 直接 return。
- **修法**：在 `window` 的 **capture** 阶段给 `.lakex-mind-toolbar, .lakex-mind-toolbar-panel, .lakex-mind-marker-edit` 内的 `pointerdown/pointerup/mousedown/mouseup` 调 `stopPropagation()`（压在 Plait 的 document listener 之前）；pointerdown/mousedown 顺手 `getMindSelection(board)` 存 `setPinned`。**只 stopPropagation、不 preventDefault，也不拦 click** ⇒ React onClick 照常触发。不要挂在 React 的 onPointerDown 上（太晚）。
- **实测**：修后 正常单击选 A → 点结构 → 面板出现（3 个 child 结构）→ 点 `right-top-indented` → 关闭、布局已改（toolbar 的分支 icon 也变 polyline 的 `E` 状）。
- **分支图标**：`BranchGlyph` 重画成云端同款——`bight` = 左顶点出发的 3 条三叉（上弧/中横/下弧）；`polyline` = 左竖脊 + 上中下三条横（`M10 5V19` + `M4 12H20` 等）。旧的一根 `M2 12C10 12 10 4 22 4` 单弧已删除。
- 回归护栏：`mindMapDecorations.test.ts` 加 `window.addEventListener(type, stop, true)`／旧 path 不得存在等源码断言；聚焦 4 files / 27 tests 通过。

## 5.70 261222 B5：回滚「替身条」——在 Drawnix 原 popup-toolbar 上合并（原功能全保留），并重新居中

- **用户否决 B2 独立条**：原条能改字号/字体色/边框/填充颜色/链接/更多，换条会让功能少了。最终：不隐藏 `.popup-toolbar`，自己的 fixed 条撤掉；回到把 结构/分支/形状/标记/摘要 portal 进 `.popup-toolbar .stack_horizontal` 最前（`order:-1`）的**合并条**。
- **原控件全部在**：字号 stepper、字体颜色 A、边框、填充颜色、链接、更多选项（DOM aria-label 实测都在，hit-test true）。B2 独立的「文字样式」面板从组件里删除（不再有 data-mind-text-*; actions 里的 TextTransforms helper 留着未用）。
- **改小**：只在 `data-lakex-mind-context=true` 时设 `--lg-button-size:30px; --lg-icon-size:16px; padding:2px; border-radius:8px; column-gap:1px`、font-size input 26 / stepper 12；我们自己按钮 28×28。整条 332×36（原条单独 272×46；B1 420 过长）。
- **定位坑（重要）**：Drawnix PopupToolbar 的 floating-ui 把它按 `left-start` 放在选中节点**左边**；加宽 117px 后 popup 宽 332，floating-ui 给出 `translate(-58px,242px)` → 绝对 x=287 < `.drawnix.left` 345，被父级 `.drawnix{overflow:hidden}` 裁掉：**elementFromPoint 变成 ne-engine，点不到看不见**。修：`placeMindPopup()` 在 150ms check（+MutationObserver）里用本节点 `.plait-text-container` 的 union bbox，`popup.style.transform = translate(left−parentLeft, top−parentTop)` 摆到节点上方居中（top=anchor.top−52；顶部放不下才 bottom+12；夹在 root 内）——不要信 `getElementG` 的 bbox（含整棵子树，B4 曾离目标远），也不要信加宽后的 floating-ui x。实测：1445 宽、节点中心 689 → 条 x523..855，按钮 elemFromPoint hit=true。
- 合并后 B3 的 window capture pointer stop 继续管 `.lakex-mind-toolbar`；原条自带 stop 不需动。
- **新建节点**（B4）：不再 hasBeenTextEditing→null；新建时空 `mind_child` 的 getMindSelection 仍在（`[{type:'mind_child',text:''}]`），`data-lakex-mind-context` 保留，5 个 action (layout/branch/shape/markers/abstract) + 原条 14/A/link 等也在。实测 add → 新空节点不会只剩原条。
- **返回**：四个子面板（layout/branch/shape/markers）删掉「‹ 返回」按钮+顶部 divider，`onBack` prop 删除；仍可 Esc/外点关闭。
- 验证：full Vitest 1,231 files / 8,129 passed / 35 skipped；双 tsc、双 build、check:bundle/core/mobileui/ui-metrics/diff-check 全过；隔离 Electron：normal select → 合并条 → 点结构 → 3 项面板(back=0) → action 生效；原条 6 个 aria-label hit-test true；add node → actions 5 且 popup 仍 true。

## 5.71 261222 B6：T 文字样式回归（字号/样式/文字色）+「外观」一个按钮合并边框/背景/链接

- 用户（截图红框）：① 把之前自建的 T 加回来（字号、文字颜色、样式），删掉原条第一红框的「14 字号」+「A 字体颜色」；② 第二红框的「边框颜色、背景色、链接」融合成一个按钮，点击与 T 类似弹面板。
- 实现：
  - `TextGlyph` + `TextStylePanel` 从 B2 版本恢复：8 档字号、B/I/U、7 个文字色（`TextTransforms.setFontSize/setTextMarks/setTextColor`），`data-mind-toolbar-action="text-style"`。
  - 新增 `AppearanceGlyph` + `AppearancePanel`（`data-mind-toolbar-action="appearance"`，面板 `.lakex-mind-appearance`）：边框颜色 7 色+∅、背景颜色 7 色+∅（`PropertyTransforms.setStrokeColor / setFillColor`，actions `applyMindStrokeColor/applyMindFillColor`），下面「链接」一行点击派发 PointerEvent('pointerup') 给原隐藏的 Drawnix link 按钮（aria-label 链接 / Insert Link）→ 原链路输入面板 `.link-popup` 打开（实测 linkPopup=true）。
  - CSS：`[data-lakex-mind-context=true] .popup-toolbar` 里 `display:none` 原 `.popup-font-size`、字体颜色、边框、填充颜色、链接 (中英文 aria-label 都匹配)，**更多选项** 保留。其余 `--lg-button-size30` / 28px 按钮等 B5 紧凑化不动。
  - 隐藏后条宽 215×36（B5 332×36；B1 420 宽）；actions 6个（有 abstract 时 7）。
- 实测（隔离 9231，view 1445）：选子节点→合并条215×36；T→面板 8字号/3 mark/7 颜色→点16→node font-size=16；外观→界/背 8+8、link；点边框#d83931→节点边框变红（截图）；点链接→原 `.link-popup` 出现（空 input + trash）；旧 aria-label 控件 visibleOld=[]。
- 护栏：`mindMapFloatingToolbar.render.test.tsx` 加 T/外观 panels；`mindMapDecorations.test.ts` 加 B6 source asserts。

## 5.72 261222 B7：颜色改回 Drawnix 原 ColorPicker（色盘+不透明度滑条）；链接移入「更多」；标记放大

- 用户反馈：色号盘应该有对应组件，能否复用；边框/背景两色原来还能调深浅（拖动条）也要保留；链接放到「更多」里；标记放大一点。
- **复用原 ColorPicker**：`revealNativeColorPicker(kind,isZh)`——原被 CSS 隐藏的字体色/边框/填充 `.property-button` 临时 `display:inline-flex` 做 Popover 锚点，dispatch `pointerup` 调它自己的 onPointerUp；于是用的是**原 ColorPicker 组件**（15 个色盘 + 顶部「不透明度」slider，`color-select-item` / `.slider-range` 实测存在），不再是手绘 swatch。
  - T 面板「文字颜色」button + code `data-mind-text-color-trigger`；外观面板改两个 row: 边框颜色 `data-mind-stroke-color-trigger` / 背景颜色 `data-mind-fill-color-trigger`（删掉原来的 7+∅ swatches 和 链接 行）。
  - `check` 的 150ms tick：当 `.color-select-item` 不在（picker 关了）且距离触发 >500ms → 把临时 button 的 inline display 移除 + 删 data-lakex-color-trigger（恢复紧凑 215 宽）。实测打开时 font-color 按钮 display inline-flex（出现锚点）、Esc 关后变 none、宽回 215；`不透明度`滑条存在。
  - 关闭 picker 后 (Esc/外点) 恢复原样；ColorPicker 本身可调深浅/透明度。
- **链接移入更多**：`injectMoreMenuLink(isZh)` 在 check 里发现 `.popup-toolbar-more-options-menu` 无 `data-lakex-mind-more-link` 时往 `.menu-container` append 一个同 class 的 `button.menu-item`（文字「链接」）。点击：
  - 对「更多选项」按钮 dispatch pointerdown（它的 handler 会把原菜单关掉）；60ms 后对原隐藏 link button dispatch pointerup，再 80ms 补一次（第一次可能被时序吞）→ 原 `.link-popup`（空 input + 铅笔/垃圾桶）打开（实测）。
  - window capture stopper 的 selector 加上 `.popup-toolbar-more-options-menu`，让菜单项 pointerdown 不先清选区。外观面板不再有链接。
- **标记放大**：`.lakex-mind-marker-grid button` 24→**26**，svg 18→**22**；7 个共 204px，仍在 216 面板内（scrollWidth=204，无溢出）。
- 实测（隔离 9231）：T→文字颜色→原 ColorPicker 15 色+slider（选中色有效）；外观→边框色→同原 picker（改边框色）；Esc 后 csi=0、字体色按钮 display none、bar 215；更多菜单 4 项含「链接」→点它 menu false→link-popup true；标记 21 个 26px 无溢出。
- 全量 Vitest 1,231 files / 8,132 passed / 35 skipped；双 tsc、双 build、gates 过。

## 5.73 261222 B8/B9：颜色平铺（15 个 13px 小圆点一行）+ 不透明度滑条，不再弹颜色子菜单

- 用户反馈：上一版「文字颜色 / 边框颜色 / 背景颜色」是入口按钮、要再弹一层 ColorPicker 子菜单；「颜色就直接平铺就行了，不要再出子菜单了」；随后「稍小的圆形，一行下能放下就行了」。
- `LakexMindMapFloatingToolbar.tsx` 新增 `MindFlatColorPicker`；T 面板（`kind="text"`）和 外观面板（`stroke` / `fill`）都直接嵌它：
  - 15 色取自 Drawnix 原 ColorPicker 的 li 色盘（∅/黑/白/灰/深蓝/红/绿/黄/紫/橙/粉/青/棕/森绿/浅灰），按 `MIND_FLAT_COLORS` 顺序平铺；`data-mind-color-kind` + `data-mind-color-value` + `data-mind-opacity-slider=kind`。
  - **一行 15 个 13px 圆形**（flex，gap 2，`border-radius:50%`；251 宽内可用 228，实测 scrollWidth=clientWidth=228 不溢出）；选中用 outline 环。之前 5 列 26px 方块（B8 初版）被用户否掉。
  - 不透明度 range 0–100 step5，把 alpha 拼到 6 位 hex 后交给原 actions：文字色 `applyMindTextColor`（签名放宽为 `string | null`）、边框 `applyMindStrokeColor`、背景 `applyMindFillColor`；选色/拖条后 panel 保持打开：`refreshSelection` 同时刷新 selection 与 pinned，保证之后的操作引用最新元素。实测 #FF4500 + 50% → `rgba(255, 69, 0, 0.5)`。
  - 删除 B7 的 `revealNativeColorPicker` 调用/trigger row；不再出原 ColorPicker popover；链接仍在「更多」（B7 注入）。
- Panel 定位：新增 `panelRef` + `useLayoutEffect`，实测 bottom 超出 `innerHeight-8` 时自动上移 top（hook 必须在 `if (!board) return null` 之前，移错会造成 hooks-count 事故——实测修复）。压平后 appearance panel 高 141，落回 toolbar 下方无遮挡（top 494，bottom 636）。
- 测试：floating render 断言 text/stroke/fill 各 15 `data-mind-color-value` + 各自 opacity slider；source 断言 `MindFlatColorPicker`、`data-mind-color-kind`、`data-mind-opacity-slider`、不含 `revealNativeColorPicker`。全量 Vitest 1,231 files / 8,132 passed / 35 skipped；双 tsc、双 build、gates 过。

## 5.74 261222 B10：色盘改 2 行 24px 圆点 + 导图文字编辑 Enter 退出 / Cmd(Ctrl)+Enter 换行

- 用户：① 13px 一行圆点太密恐，放大、做 2 行；② 导图快捷键：编辑时 Enter 现在是换行 → 改成 Enter 确认并退出编辑，再按 Enter 直接创建同级节点；编辑时 Command+Enter 才换行。
- **色盘**：`lakex-mind-flat-color__grid` 改 flex-wrap 居中；`gap:6px 4px`；swatch 13→**24px** 圆形。可用宽 220（252 面板内），8×24+7×4=220 → 第1行8个，第2行7个居中（实测 tops=2，rowCounts=[8,7], scrollWidth=clientWidth=228）。文字颜色/边框颜色/背景颜色都生效；面板高度 237.5，仍不遮工具条。
- **快捷键**：新增导出 `handleMindTextEditingEnter(board,event)` + 组件内 window-capture `keydown` 监听（effect 在 `if (!board) return null` 之前）。只在 `PlaitBoard.hasBeenTextEditing(board)` 且存在正在编辑的 `TextManage`（`getTextManages(element).find(m=>m.isEditing)`）时生效：
  - 无修饰 Enter：`preventDefault` + `stopPropagation` → `editing.exitCallback?.()` 只退出编辑；不传事件给 board，因此同一次 Enter 不会立刻 insertSiblingNode。
  - `metaKey||ctrlKey` Enter：`preventDefault` + `stopPropagation` → `editing.editor.insertBreak()`（与旧 Enter 换行同一 Slate 调用）；保持编辑。
  - `isComposing || keyCode===229`、alt、shift：直接返回不拦截。所以 IME 的 Enter 确认与 Shift 行为不变。
  - 退出编辑后再按 Enter：由 Drawnix board.keyDown 原逻辑走 `MindTransforms.insertSiblingNode` → 实测 n 16→17、新同级节点进入编辑。
- 实测（隔离 9231，1280×820）：双击子节点 A 进入编辑 contenteditable=true → Enter → contenteditable=false、节点数不变、文本仍在 → 再 Enter → n+1 新同级节点编辑；编辑中 ABC + Cmd+Enter → text 含换行且仍 contenteditable=true。
- 测试：floating render 增 Enter/Cmd+Enter handler 单测（mock getTextManages）；旧 `hasBeenTextEditing` 源码断言改为允许 B10 守卫（总出现2次）。全量 Vitest 1,231 files / 8,133 passed / 35 skipped；双 tsc、双 build、gates 过。

## 5.75 261222 B11/B12：回原单独选色卡 + 原「边框」「填充颜色」两原按钮；T 改语雀两行（B/I/S/U + 字号步进 + A + 对齐）并侧放不遮挡

- 用户最终裁决：①「还是使用单独的选色卡，也使用原始样式；边框背景分开，用最原始的 2 个按钮」；②「点击 T 使用和图中云端语雀一模一样的样式，不遮挡改变的文字和节点节点样式；字号右边放上下按钮，原始栏里就有」。
- **回退**：删掉 B6 的 appearance 合并按钮、AppearanceGlyph/AppearancePanel/`PanelView "appearance"`、B8 的 MindFlatColorPicker 及其整块 CSS；`PanelView` 回到 `MindMenuView | "text-style"`。CSS 隐藏列表回到只隐藏 `popup-font-size`、字体颜色（中英）、链接（中英）——原 `.property-button[aria-label="边框"]` 与 `[aria-label="填充颜色"]` 恢复显示，点击就是 Drawnix 原 ColorPicker（15 色盘 + 不透明度滑条，`color-select-item`/`slider-range`）。链接仍在原「更多」菜单。T 的「文字颜色」按钮仍用 `revealNativeColorPicker("font")` 调原 ColorPicker。条宽 249。
- **T 面板（语雀式）**：改 `TextStylePanel` 为 316×90 两行：
  - 上排 `B I S U` — `MindTextMark` 增加 `strike`；顺序按语雀截图；开启用 `data-mind-text-mark` + `data-active`（active 浅蓝底），S 加 line-through。
  - 下排：数值输入 `16px`（min8 max78，`data-mind-text-size-input`）紧跟上下步进箭头（`.lakex-mind-textstyle__stepper-button`，aria-label 字号 +/-，`data-mind-text-size-step=up/down`）；`A` 文字色（原 ColorPicker）；切换对齐（`data-mind-text-align-cycle`，读 `data.topic.align`，点击循环 left→center→right；新 actions：getCommonMindTextAlign/applyMindTextAlign，调用 TextTransforms.setTextAlign）。
  - 覆盖 base `.lakex-board-context-menu button` 的 34px min-height 后，步进按钮实测 16×15、色块 30×28、字样式 32×30。
- **不遮挡**：`selectionAnchor` 增加 left/right；openPanel 对 text-style 以 12px gap 试候选：节点右 → 节点左 → 下方 → 上方（816 宽高的 316×104 候选全部在视口内才用）。实测 1280×820：panel x=734.9,top=372.4,w316,h90；anchor (663.9..722.9, 376..400)，交集面积 = 0。
- **改完立即可见（修 stale selection）**：Plait 的 selected-elements WeakMap 在 Transforms 替换 element 对象后仍握旧引用 → 字号/对齐/删除线改完面板读旧数据（关闭重开才回旧值）。`refreshSelection` 现按 id 从 board.children 递归找新 element，clear+addSelectedElement 重塞选区；T 里 transform 后 `refreshSoon` 用 0/60ms 两次 onRefresh 等 board onChange 落定。实测 before align right → click → left immediate；size 18→19；A → csi15+slider。
- 测试：floating T test 改断言 4 marks（含 strike）+ 2 size steps + size input + color trigger + align cycle（mock setTextAlign 调用）；`getCommonMindTextAlign`/apply 新 helper；全量 Vitest 1,231 files / 8,133 passed / 35 skipped（其中一次 perf.integration noop 计时比值偶发 fail，重跑全量通过）；双 tsc、双 build、gates 过。

## 5.76 261222 B13/B14：二级菜单缩到主条尺度 + 统一节点左右侧弹；手形工具搬到右上角（只读可用）

- 用户反馈：二级菜单「怎么这么大，尤其是 T」；所有二级菜单要和悬浮条（249×36）差不多大小、间距同理；T 的侧边弹出很好，把「标记、边框、背景色」这些需要看效果的二级弹窗都用同一套节点左/右侧弹出方案。另：把手形工具从左栏搬到右上角栏（拖拽不是编辑，只读下也要能用）。
- **B13 缩放**：`--mind` 公共面板 216→208；`.lakex-board-context-menu--mind button` min-height 34→30、gap10→6、font13→12；heading 10px/padding 2-6；glyph 22→18；layout grid 按钮 30、svg 20；marker grid gap2→1/pad 6→2。T 面板 316×90 → **252×80**（与 toolbar 249 宽基本一致）：mark 32×30→30×28、字号输入/步进/文字色/对齐间距同步收紧（control gap14→8、颜色/对齐 30×28→28×26、stepper 15×14）。实测各面板：layout 208×61、branch/shape 208×89、markers 208×141、text-style 252×80。
- **B13 全量侧边定位**：`selectionAnchor` 已有 left/right；提取 `chooseMindSidePosition(anchor,w,h)`，按 **节点右 → 节点左 → 下方 → 上方** 依次试，整块在视口内（8px 边距）即用。openPanel 所有 view 都走它（不再只有 text-style）；实测 5 个面板 overlap=0。
- **原 Drawnix ColorPicker 也侧边**：`placeNativeColorPickerBesideMind(live)` 在 check()：发现 `.color-select-item` → 取 `.island.plait-board-attached` 的父 div（floating-ui 定位层）→ 取自身 rect + 节点 anchor → 同一个 chooseMindSidePosition → 用 **CSS 独立 `translate`** 属性叠加偏移（`outer.style.setProperty("translate", ...)`），dataset `lakexSidePlaced=1` 防重复。⚠️ 不能改 `style.transform`：floating-ui 会在之后重置它（实测 translate 属性才留得住）。实测边框 picker (186×250) 与填充 (186×222) 的 overlap 均 0。
- **B14 手形工具**：`LakexBoardZoomActions` 的 zoom 栏新增第 3 颗按钮（`data-lakex-zoom-action="hand"`，title `手形工具 — H`，aria-pressed + data-active），使用原 Drawnix hand SVG（4764 字符 path）；`findDrawTool` 按 `input[type=radio][aria-label^=手形工具|Hand]` 找原工具；`activateDrawTool` 对原 label 派发 pointerdown/pointerup/mousedown/mouseup/click 复现原工具切换；active 用 `input.checked` 每 200ms 同步；再点激活态按钮切回「选择 — V」radio。CSS 用 `:has(input[aria-label^="手形工具"])` 隐藏左栏原手形项；`.lakex-board-zoom-action[data-active=true]` 高亮。`LakexBoardZoomActions` 本来就无条件渲染（在 `{!readOnly && ...}` 之外），所以只读也可用。
- **只读实测**：给 root 加 `.lakex-drawnix-core--readonly` + `board.options.readonly=true` → drawToolbar display none、zoom 栏显示手形 36px；点它 → hand.checked true；拖拽 → viewport.origination 变化（zoom:1 保持），证明只读可拖视图。正常模式 click hand → checked/active true → 拖 60px 节点左移 48；再点 → select 选中、active 取消。
- 测试：zoom render 2→3 颗 + 新增 hand 切换单测（pointer 事件监听）；mindMapDecorations 新增 B13/B14 source assertions。全量 Vitest 1,231 files / 8,135 passed / 35 skipped；双 tsc、双 build、gates 过。

## 5.77 261222 B15：多标记间隔与「标记→文字」恒定距离（修 NodeSpace emoji 槽未填满的累积空隙）

- 用户：多个标记之间要有合适的间隔（照云端语雀）；标记到文字的距离不应「每加一个标记就增加」，必须恒定。
- 根因：NodeSpace 给每个 emoji 的槽宽是 `getEmojiFontSize(element)`（根 20 / 子 16），容器总宽 = fontSize*count + (count-1)*spaceBetweenEmojis(4)。但 `mindMapMarkerEmoji.renderEmoji` 的 span 固定 `svg 16px`：根节点每槽空 4px、容器 `display:flex` 没有 gap、子节点也没 gap → 标记互相贴住，所有空余都堆在文字前（root 2个标记时 text 前 20px；3个→28；child 也按 count-1 增）。
- 修法：`mindMapMarkerEmoji.ts` 的 span 设 `width=height=props.fontSize` + `flex:0 0 props.fontSize px`（svg 已有 width/height:100% 随之缩放）；CSS 给 `.lakex-drawnix-core .node-emojis-container { gap:4px }`（=Drawnix 插件选项 spaceBetweenEmojis 4）正好把容器宽度用满。
- 实测：中心主题 2 个 marker：children 20×20，gap=4，最后一个右边到 text=8（根 emojiAndText）；子节点A 通过菜单加 3 个 marker（priority3/progress4/flag6）→ 16×16 ×3，gaps=[4,4]，lastToText=6（子节点 emojiAndText），cw=56=3*16+2*4。加第 2/3 个不再推远文字。
- 测试：mindMapDecorations source 断言 `span.style.width = `${props.fontSize}px`` / `span.style.flex` / `.node-emojis-container` gap 4。全量 Vitest 1,231 files / 8,135 passed / 35 skipped；双 tsc、双 build、gates 过。

## 5.78 261222 B16：放大悬浮条 / 压 T 第一行间距 / 仅 T+标记侧弹 / 修 ColorPicker 侧弹拉坏画布 / 去掉对齐

- 用户反馈：① 边框/背景侧弹得离谱；② 结构、分支、形状前 3 个不用侧边弹出，照常正常显示；③ 图2 悬浮条整体大一点；④ 图3 T 菜单第一行 B/I/S/U 继续压缩间距；⑤ 去掉对齐（没用）。
- **侧弹范围收窄**：openPanel 只对 `text-style` 与 `markers` 走 `chooseMindSidePosition`（节点右→左→下→上）；`layout/branch/shape` 回到原居中下拉（left=按钮中心−width/2，top=按钮下+6）。实测 layout 208×61，中心与按钮一致、位于下方正常位置。
- **悬浮条放大**：`.lakex-mind-toolbar__btn` 28×28→**32×32**（svg 17→19）；原 `.property-button` `--lg-button-size 30→34`、`--lg-icon-size 16→18`；popup `padding 2→3`、radius 8→9、stack column-gap 1→2、字号 input 26/12→28/13、stepper 12→14；完整 286×42（B5 为 249×36）。placeMindPopup 改 `anchor.top - popupRect.height - 16` 自适应高度，仍居中在节点上方。
- **T 第一行压缩**：`.lakex-mind-textstyle__marks { justify-content:center; gap:8px; padding:0 4px 2px }`（原 space-around 撑满 252）；实测 4 个 mark 之间 gap 均 8，整组居中。
- **去掉对齐**：删 `TextAlignGlyph`、`getCommonMindTextAlign/applyMindTextAlign` imports、cycleAlign、`.lakex-mind-textstyle__align` 按钮；T 底部只剩字号步进 + A 文字色。相关测试带 `setTextAlign` mock/断言一并删。
- **ColorPicker 侧弹定位根因+修**：上一版在 floating-ui 的 absolute 浮层上叠 `style.translate`，这个浮层在 `.plait-board-container` 的可滚动溢出内 ⇒ 一 translate 就把整个画布 `scrollLeft` 从 0 顶到 430.5、节点左移 430px（侧弹飞到极右外）。改为：浮层 `position:fixed; left:0; top:0; z-index:1400`，用 translate=side 绝对视口坐标；**并在 CSS 里 `[data-lakex-side-placed="1"]{transform:none!important}`**（floating-ui autoUpdate 会重写 inline `style.transform` 并吞掉 inline !important，只靠 inline 不够）。position:fixed 不进入 scroll 溢出；实测 border: anchor right795.9 → picker left807.9 top369.9，overlap0，scrollLeft 仍 0；fill 同理（186×222）。点击色盘仍生效。
- 测试：B5 紧凑测试改按 32/34/2gap；render T 测试断言无 `data-mind-text-align-cycle`；source 断言仅 T+markers 侧弹、fixed 定位。全量 Vitest 1,231 files / 8,135 passed / 35 skipped；双 tsc/build/gates 过。

## 5.79 261222 B17：字号/文字色回一级原条；T 只留 B/I/S/U；T 边缘收缩；恢复后左右压紧

- 用户：① 把字号和颜色也放回一级 → 相当于恢复最原始的浮动工具栏；② 点击 T 只保留 加粗/倾斜/删除线/下划线；③ 同时收缩 T 展开二级菜单的边缘；④ 这条加了 2 个之后一定变长，所以左右空间压缩、收缩两个按钮之间的间隙。
- **一级恢复**：CSS 隐藏列表删掉 `.popup-font-size`、`[aria-label=字体颜色]`、`[aria-label=Font Color]`，只保留 link 隐藏（链接仍在更多）。Drawnix 原字号数字+上下步进控件、原字体颜色按钮（原 ColorPicker）回到原条（顺序：自建工具条 → 字号 → 字体色 → 边框 → 填充颜色 → 更多）；B5/B16 对字号 input 的 28/13、stepper 14 和 `--lg-button-size34` 继续生效。
- **T 精简**：删 TextStylePanel 的字号 state/input/步进、文字色 trigger、divider/controls（B16 已删对齐），只保留 `MIND_TEXT_MARKS` B/I/S/U（strike 在 B12 加）；删 applyMindFontSize/getCommonMindFontSize/getCommonMindTextColor imports 和 `revealNativeColorPicker` 及其调用/check reset 块（字体色回原按钮后不再有临时显示触发器）。T 面板点一下 mark 后仍用 refreshSoon（0/60ms）刷新 active。
- **T 边缘收缩**：`[data-panel-view=text-style]` 252→**168**，`.lakex-mind-textstyle` padding 4/3/2→3/2/2，marks padding 0 4 2→0 2 1。实测 T 168×46（原 252×80），4 个 mark 仍 gap8 居中，仍侧边 overlap0。openPanel text-style width 同步 168。
- **加2个后压缩**：未压时 toolbar 376 宽（font-size52 + 4×34 原按钮 + 168 own + gaps2）；改 `.stack_horizontal column-gap 2→0`、`.lakex-mind-toolbar` padding/margin right 2→0、separator margin 0 2→0 1。实测 **360×42**，buttons 首尾相接（gap=0），无重叠；整体仍比 B16 未恢复时 286 宽（这是用户预期：加了两个必变长，所以压缩 gap 已做满）。
- 测试：T test 改为只断言 4 marks，无 size/color/align；B11 source test 改 B17：not contain revealNativeColorPicker/data-mind-text-color-trigger、not hidden font-size/font-color CSS、contain data-mind-text-mark；width 252→168；B16 gap test 改 column-gap 0。全量 Vitest 1,231 files / 8,135 passed / 35 skipped；双 tsc、双 build、gates 过。

## 5.80 261222 B18：恢复字号/字色后浮条 360 太长 → 仅左右压缩到 312（按钮更窄，高度 40）

- 用户：恢复字号/字色后浮条太长，「做好左右空间压缩，缩短一点浮动条」。
- 在 B17 已把 column-gap 压到0 的基础上再收横向：`.lakex-mind-toolbar__btn` 宽 32→**28**（高 32 保留）、原 `.property-button` 宽 34→**30**（高34保留，加 mind-context scoped width），字号 input 28→22/font13→12、stepper 14→10；popup padding 3→2。高度 42→40（仍比 B5 的36大）。
- 实测：总宽 376（未压）→360（B17 gap0）→**312×40**（stack 306）。children：字号42 + 字体色30 + 边框30 + 填充30 + 更多30 + 自建 toolbar 144；gap均0；图标18/19不变。
- 全量 Vitest 1,231 files / 8,135 passed / 35 skipped；双 tsc/build/gates 过。

## 5.81 261222 B19：调整字号时浮动条闪一下（位置闪回默认左侧位）修复

- 用户（gif）：「调整文字大小浮动条闪烁」。复现 trace：点字号步进后 x=608→**308**（一帧）→610；`tf` 从 translate(263.42px,92px)→translate(-37px,141.5px，Drawnix 自己的默认 left-start 位置)→回来。Drawnix 的 Popover autoUpdate/re-render 在字号改变后重写 `.popup-toolbar` 的 inline transform，我们的 check 下一次(150ms)才改回来 ⇒ 一帧闪。
- 修：`placeMindPopup` 不再只写 `popup.style.transform`，改把计算出的 `translate(...)` 写进 CSS 自定义属性 `--lakex-mind-popup-transform` 并设 `popup.dataset.lakexPopupPlaced="true"`；CSS 加 `.lakex-drawnix-core[data-lakex-mind-context="true"] .popup-toolbar[data-lakex-popup-placed="true"] { transform: var(--lakex-mind-popup-transform) !important; }` 压过 Drawnix 的 inline transform（即使它被重写，CSS 变量仍指我们中心位置）。
- 实测 trace（20ms）：字号 22→23，x unique [610,612]（612 只是字号变大后重新居中 +2），不再出现 308；check 不再需要抢时间。
- 全量 Vitest 1,231 files / 8,135 passed / 35 skipped；双 tsc/build/gates 过。

## 5.82 261222 B19 复核 cleanup（不改行为）

- 按用户要求复核 B5→B19 全部改动代码（FloatingToolbar / Marker / ZoomActions / actions / CSS / tests）。
- 清理已因 B17 还原原控件而不再使用的 helpers：`mindMapMenuActions` 删 `MIND_TEXT_SIZES`、`MIND_TEXT_COLORS`、`MindTextAlign`、`getCommonMindFontSize` / `applyMindFontSize`、`getCommonMindTextColor` / `applyMindTextColor`、`applyMindFillColor` / `applyMindStrokeColor`、`getCommonMindTextAlign` / `applyMindTextAlign`，以及随之未用的 `FontSizes` / `PropertyTransforms` / `getDefaultFontSizeForMindElement` import。只留实际用到的 `MindTextMark`、`getCommonMindTextMark`、`toggleMindTextMark`。
- 修正 B5/B17 后失效的注释（旧「独立悬浮条/不在 popup-toolbar」与 pointerdown 位置说明）；确认 B19 CSS 变量 + `!important` 是压第三方 inline transform 的例外，有注释。
- 复核后 `npx tsc --noEmit` 0、全量 1,231 files / 8,135 passed / 35 skipped、双 build、ui-metrics/check:core/check:mobileui/check:bundle/check:arch、git diff --check 全过。


## 5.83 261223：思维导图 5 项修复（偶发菜单 / 手形最左 / 字号与节点尺寸 / 删除线 / 样式继承）

- **偶发悬浮菜单不出现（三处叠加）**：① `check()` 以前按 id 拼 signature 比同，Transforms 换掉 element 对象（同 id）后不重塞选区 → `selectionAnchor` 的 `getElementG` 可能读不到、`placeMindPopup` 直接 return，popup 留在默认位（被 overflow 裁掉=看不见）。现在每次 `freshMindElements(board, getMindSelection(board))` 按 id 从 board.children 找新对象，changed 就 clear+addSelectedElement；状态也用 `sameMindSelection` 比 element 身份（不再只比 id）。② `selectionAnchor`/marker 定位的 `getElementG` 失败时按 DOM `[plait-data-id]` 兜底（`findElementG`）。③ 依赖 `lakex-drawnix` 补丁：PopupToolbar pointerMove 置隐藏 state `i=true`，pointerUp 却用滞后 ref `s.current` 判断复位；快速拖动时 i 还没 commit（s.current=false）⇒ 永不复位 ⇒ 菜单再也不出现。改 pointerUp 无条件 `(isMovingElements||isDragging) && a(!1)`。
- **手形工具最左**：`LakexBoardZoomActions` DOM 顺序改 hand → actual → fit（原来 actual、fit、hand）；三者都是 `order:-1` ⇒ 手形在 zoom 栏最左（实测 x=540 < 580 < 620 < 原 zoom 按钮 660）。
- **字号显示对不上**：Drawnix 原条字号 `currentFontSize = Vo(marks)`：没有 font-size mark 时 undefined → 回落 `DEFAULT_FONT_SIZE=14`，但 plait 中心节点默认 18 ⇒ 显示 14、点 + 调 `setFontSize(15, 14)` → 字从 18 变 15 反而变小。`LakexMindMapFloatingToolbar.check()` 的 `syncMindFontSizeDisplay` 用 plait `getFontSizeByMindElement(board, elements[0])`（mark 或 root 18 / child 14）校准 `.popup-font-size__input`（原生 value setter + input event 同步 React 受控值）；`hasBeenTextEditing` 时不覆盖选区字号，input 聚焦中不覆盖。
- **改样式后节点大小不实时（内容被裁）**：根因 = `font-overrides.css` 把 `.plait-text-container` 字体设为 `--lake-font-family`（MiSans…），而 plait `NodeSpace.getNodeHeight / getTopicDynamicWidth / getTopicHeight` 的 `getElementSize` 量文本用 `DEFAULT_FONT_FAMILY`（系统栈）⇒ 非粗体宽度恰好够、加粗后真实 165 只量到 158 → 右缘被 foreignObject 裁掉。补丁 `@plait/mind` 用 `getMindMeasureFontFamily()` 读 actual computed fontFamily（`.plait-text-container` → `.drawnix` → document.documentElement → CSS `--lake-font-family`；初装时文本 DOM 未在，做候选回退）。实测 Hello… 加粗后 158→167 与 scrollWidth 一致。
- **删除线**：`@plait/text-plugins` 有 strike mark、CSS 有 `[plait-strike]`，但 `lakex-drawnix-react-text` 的 renderLeaf 只渲染 bold/italic/underlined，**没有 strike 分支** ⇒ 点 S 后 data-active 变 true（mark 已写）却无 `<s>`。补丁 renderLeaf：`t.strike && (e = jsx("s", {children:e}))`（ESM/CJS 都改）。实测 `<s><strong>…` 出现。
- **子节点默认继承上一个节点样式**：`@plait/mind` 的 `insertMindElement(board, inheritNode, path)` 只在 `!PlaitMind.isMind(inheritNode)` 时复制 `INHERIT_ATTRIBUTE_KEYS`（fill/strokeColor/strokeWidth/strokeStyle/shape/layout/branchColor/branchWidth/branchShape）⇒ 从中心节点插子节点什么也不继承（根设 polyline、一级 child 的 branchShape 是默认 bight → 二级起变曲线）。补丁删掉 root 特判，一律复制再 `delete newNode.layout`（8 项样式）。
- **依赖补丁（6 处）**：新增 `patches/@plait+mind+0.93.4.patch`、`patches/lakex-drawnix-react-text+0.1.0.patch`；`patches/lakex-drawnix+0.1.0.patch` 加 pointerUp hunk。重建 `PATH=/usr/bin:$PATH npx patch-package --patch-dir patches`（补丁打上但未命中不报错，必须实测）；vendor 重建 `npm --prefix vendor/lakex-doc-react run build`。
- **护栏**：`mindMapFloatingToolbar.render.test.tsx`（手形顺序、字号 input=18、换对象后重塞选区）、`mindMapDecorations.test.ts`（font sync/fresh/anchor、react-text strike、mind 继承/字体族 source asserts）。`npx tsc --noEmit` 0；`src/features/board` 15 文件 98 通过。


## 5.84 261223：画板导出菜单被 draw-toolbar 的 overflow 裁掉（「点下载没反应」+ 滚动条 + 下方空白）

- **现象**：文档内嵌画板的左栏「导出」按钮点下去像没反应；draw-toolbar 里冒出滚动条，往下滚是空白。复现（dev Electron 测试附属卡）：aria-expanded=true 后 `.lakex-drawnix-export__menu` 存在（132×94）但 x=160 落在 draw-toolbar 右边界（111..167）外，`elementFromPoint` 命中的是画布 svg；toolbar scrollHeight 404→458、scrollWidth 44→180。
- **根因**：`src/styles/feature.css` 给文档内嵌画板 `.draw-toolbar` 加了 `max-height:calc(100% - 24px); overflow-y:auto; overflow-x:hidden`（261114 窄卡片竖轨）。`LakexExportMenu` 原先和触发按钮一起 portal 进 `.draw-toolbar .stack_horizontal`，菜单 `position:absolute; left:calc(100% + 8px); top:0`（在左栏右侧弹出）→ 被 overflow-x 裁掉；绝对定位菜单仍进入 scrollable overflow，撑出滚动条（下方空白）。
- **修法**：菜单改为 portal 到 `.lakex-drawnix-core`（仍在 BoardEditor host 内 ⇒ `triggerBoardExport(host)` 的 `.lakex-drawnix-export__menu [role=menuitem]` 查询照旧），用触发按钮 rect 相对 core 的坐标内联 left/top（trigger.right+8, trigger.top）；新增 `.lakex-drawnix-export__menu--floating { z-index:200 }`。开菜单的 `useLayoutEffect` 量菜单高度，越过 core 下沿时上推（4px 留白）。打开时监听 document pointerdown capture 外点关闭、Escape、window scroll(capture)/resize 关闭。触发按钮原样式/aria-expanded 不变。
- **实测**（dev Electron）：菜单 parent=`.lakex-drawnix-core`、不在 `.draw-toolbar` 内；menu 132×94 at (161,625) 在 core (92..821,186..737) 内；elementFromPoint 菜单内为 BUTTON；draw-toolbar scrollHeight 404=clientHeight 404，offsetWidth 46 = clientWidth 44+2px 边（无滚动条）；点「导出 SVG」后菜单关并调用 saveAsSvg。
- **护栏**：`src/features/board/lakexExportMenu.render.test.tsx`（2 test：portal 到 core + 定位；SVG/PNG 菜单项走 saveAsSvg/saveAsPng、Esc/外点关闭）；`boardExport.test.ts` 原 host 查询测试仍过。


## 5.85 261223（二）：T 行与 A 字体色融合成一体；链接恢复原条

- 用户（两张图 + 文字）：「把 T 和 A 融合了吧…上边是原 T 的，下边是原 A 的。然后图标用原始的 A 就行了。同时把链接恢复了。这样就相当于原始浮动栏不变，只是添加了功能。」；随后「T 和 A 子菜单合并起来，做成一体的。」
- **删 T 按钮**：自建 `data-mind-toolbar-action="text-style"` 按钮移除；点原条「字体颜色」A（原图标）打开原 Drawnix ColorPicker；T 的 B/I/S/U 行不再单独 panel。
- **一体实现**：`document pointerup capture` 记录刚点的 `.popup-toolbar .property-button` 是否字体颜色（`colorPickerSourceRef`，区分边框/填充，别误弹）；check 在 `live && source==="font" && .color-select-item` 所在 `.island.plait-board-attached` 时写 `dataset.lakexMindTextPicker="true"` 并 `setTextPickerHost(island)` → **`TextStylePanel` 直接 portal 进这个 ColorPicker island 里**。CSS：`island[data-lakex-mind-text-picker="true"]{display:flex;flex-direction:column}`，`> .lakex-mind-textstyle{order:-1;padding:4px 2px 4px;margin-bottom:4px;border-bottom:1px solid ...}` → 一张卡：上 B/I/S/U、下原 slider + 15 色盘（原 186×222 岛内）。
- 旧 `.lakex-mind-toolbar-panel[data-panel-view="text-style"]` 样式移除；`PanelView` 删掉 `text-style`（panel 只放结构/分支/形状/标记）。window capture stop 选择器加 `.lakex-mind-textstyle`（点击 T 行不把 Plait 选区清掉）；其它面板 openPanel 前若 textPicker 开着 → dispatch Escape 收掉原生 picker。
- **链接恢复**：删 B17 的 CSS 隐藏 `property-button[aria-label="链接"]` 规则 + 删除 `injectMoreMenuLink` 注入（连带 `findPopupPropertyButton`、`TextGlyph`）；链接原按钮原位显示（实测 display flex）。
- 测试：render test 改「字体颜色 pointerup → 假 ColorPicker island → T 行在 island 内、4 个 mark → 点 bold setTextMarks；边框/填充 picker 不误弹；关 picker 后 portal 撤」。source assertions：无 text-style action；有 findNativeTextColorPicker / colorPickerSourceRef / setTextPickerHost；CSS island rule；CSS 不再隐藏链接。
- 门禁：`npx tsc --noEmit` 0；board 16 files / 100 pass；全量 Vitest 1,232 files / 8,141 passed / 35 skipped；双 build + ui-metrics/check:core/check:mobileui/check:bundle 过。
- ⚠️ 最终「island 内一体」版的 dev Electron 实测被锁屏挡住（`cua.getCapabilities().sessionLocked=true`；document.hidden、屏幕黑）→ 仅单测/构建级验证。锁屏前已实测前一步（两框版）：A 点开原色板 186×222，T 面板 168×46、gap6，字号 input 18 等；改一体后未做界面复验。


## 5.86 261223（二续）：island 内 T 行恢复原 T 面板的按钮样式

- 用户图（B/I/S/U 带灰框的丑按钮）：「做的太丑了，保持原来的样式就行了。」
- 根因：T 行原来在 `.lakex-board-context-menu` wrapper 里，按钮基线 `border:0; background:transparent; justify-content:center; border-radius:5px; font:inherit` 来自 `.lakex-board-context-menu button`。portal 进 ColorPicker island 后丢了这层 → 刚补的 30×28 尺寸还在，但露出 UA 默认 button 边框/底色。
- 修：`.island[data-lakex-mind-text-picker="true"] .lakex-mind-textstyle__mark` 加回 `display:flex; align-items:center; justify-content:center; gap:0; padding:0; border:0; border-radius:5px; background:transparent; color:inherit; cursor:pointer; font-family:inherit`。原有 `[data-active="true"]` 浅蓝底/蓝字 与 hover 规则不变。实测 computed：border 0px, backgroundColor rgba(0,0,0,0), 30×28, display flex center；截图确认无框、分隔线下就是原 slider/色板。
- 续（用户：加粗后应该有样式变化）：island 级 reset 的 specificity 压过了通用 `.lakex-mind-textstyle__mark[data-active="true"]{background:#eaf2ff;color:#3370ff}` → active 高亮丢了。补 `.island[data-lakex-mind-text-picker="true"] .lakex-mind-textstyle__mark[data-active="true"]{background:#eaf2ff;color:#3370ff}`。实测点 B：data-active=true，computed background rgb(234,242,255)、color rgb(51,112,255)。

## 5.87 261223（三）：画板内文字选区不再弹文档选区浮栏

- 用户图（节点文字「链接」被蓝底选中，上方出现文档的选区工具栏）： 「画板这里的文字选中不要弹出文档的浮动工具栏了。」
- 根因：`selectionToolbar/useSelectionToolbar.ts` 的 `EXCLUDED_SELECTOR` 只排除 codeblock/table/.ne-table；画板 Slate 文字选区（window.getSelection 非折叠且 anchor 在 container 内）照样通过 → `computeTarget` 返回 text target → 文档 `.selection-toolbar` 出现。
- 修：`EXCLUDED_SELECTOR` 加 `.lakex-drawnix-core`（画板内所有文字选区被排除）。
- 实测（dev Electron，解锁后）：双击思维导图节点文字进入编辑 → Range 选中「阿迪」→ `.selection-toolbar` 数量 0；随后选文档正文段「哎」→ `.selection-toolbar` 数量 1（普通正文浮栏未受影响）。
- 护栏：`selectionToolbar.wiring.test.ts` 增「EXCLUDED_SELECTOR 含 .lakex-drawnix-core」断言。门禁：tsc 0；selectionToolbar+board 24 files / 179 pass；全量 Vitest 1,232 files / 8,142 passed / 35 skipped；双 build + ui-metrics/check:core/check:mobileui/check:bundle 过。


## 5.88 261223（四）：蓝点快创面板「不选就取消」，点其它位置不再自动落图形

- 用户（gif：梯形→椭圆）：点蓝点弹更多图形面板没问题，但「我没有选择图形，点了其他位置，却直接出来了一个图形」。
- 根因：`DrawnixBoardCore.handleQuickShapeDismiss` 曾是 `setQuickShape(null); target?.commit?.()`（旧假设：关掉不选 = 保持上游「源形状副本」行为）。补丁路径下 `commit()` 不传 shape 会把 `preCommitRef` 的源形状副本 + 连线真正 `Transforms.insertNode` 落进画布 → 点外面就冒出一个图形。
- 修：`handleQuickShapeDismiss` 只 `setQuickShape(null)`，不调用 commit；不选就是取消、什么都不落（点面板里的形状仍走 `handleQuickShapePick → target.commit(shape)` 先选后建）。
- 护栏：`quickShapePicker.test.ts` 改断言：CORE 不得有 `target?.commit?.()`；dismiss 函数体含 `setQuickShape(null)` 且不含 commit。
- 门禁：tsc 0；board 16 files / 100 pass；vendor 已重建。


## 5.89 261224：思维导图移动端适配——Drawnix 移动 UA 隐藏 `.zoom-toolbar`

- 261222/261223 的 `LakexBoardZoomActions`（手形工具 / 实际尺寸 / 自适应）portal 进 `.zoom-toolbar .stack_horizontal`，但 Drawnix 的 `.drawnix--mobile.drawnix .zoom-toolbar{display:none}` 在移动 UA 下整栏隐藏；B14 的 `.draw-toolbar .tool-icon:has(input[aria-label^="手形工具"]){display:none}` 又没留移动端例外 ⇒ 手机上连手形工具也没有（回归）。
- 修在 `src/mobile/board/board.css`：`body.lake-mobile .lakex-drawnix-core .zoom-toolbar{display:flex; top:12px; right:12px}`（特异性 0,3,1 压过隐藏规则）；`@media(max-width:720px)` 编辑态 `top:74px` 避让顶部创建栏（top:20 + 高 46），只读态回 top 12；>720px 创建栏是左侧竖轨，不冲突。
- 设备实测（lake_mobile，412×842）：编辑态 zoom 栏 rect 135,134 / 266×46，draw-toolbar 14,80 / 384×46 不重叠；点手形 → `.plait-board-container.pointer-hand`，再点 → `pointer-selection`；放大 100→110→120、1:1→100、自适应→100（`.zoom-menu-trigger` 文本）；阅读态 zoom 栏 y=72 可见。文档内嵌 `drawing-mindmap-board` 卡同显（左侧竖轨 + 顶右 zoom 栏）。共享部分设备复核：悬浮条 313×40、结构/分支/形状/标记面板都在 412 视口内、标记可设可改。
- 护栏：`mobileBoardViewer.test.ts` 2 例（vendor 的隐藏规则 + mobile CSS 恢复/定位）；`mobileLayers` 的 board.css 声明基线 38→42。全量 Vitest 1,232 files / 8,145 passed / 35 skipped；tsc 0；check:mobileui/check:core/check:bundle 过。

## 5.90 261224：移动端代码块横滑被误判成抽屉手势——CodeMirror 6 的滚动层是 `.cm-scroller`

- 用户录屏（文档「AI渗透测试」）：在长代码行上左右滑看代码，横滑会同时拉出大纲/目录（"没有办法实现代码块左右查看代码"）。
- 根因：`src/mobile/hooks/gestureCore.ts` 的 `HSCROLL_CONTENT` 只列 `.ne-codeblock` / `.ne-codeblock-content` 等**外框**。手机 CodeMirror 6 的实际横向滚动容器是 `.cm-scroller`（overflow-x:auto；实测 scrollWidth 2068 / clientWidth 367；外框 getComputedStyle overflow visible 且 scrollWidth===clientWidth）⇒ closest 命中不滚的外框 ⇒ `isHorizontalScrollable` false ⇒ `usePanelDrag` 当抽屉手势（同时原生滚动也可能发生）。
- 修：HSCROLL_CONTENT 加 `.cm-scroller` 与旧 CodeMirror 5 的 `.CodeMirror-scroll`（closest 由近到远，cm-scroller 先命中）。判定沿用思源 touch.ts 的方向条件：dx<0（手指左滑）且右侧还有代码可看 → true；dx>0 且 scrollLeft>1 → true；到边缘才返回 false 把余下横滑让给抽屉。当时不做通用祖先遍历；261224 改为「名单 + 通用 overflowX 祖先」判定（仍要求 scrollWidth>clientWidth+1），见 §5.92。
- 设备实测（lake_mobile 412×842）：阅读态 scrollLeft 0→158、编辑态 0→166（左滑都只滚代码、大纲不开）；滚到最右后再左滑 → 大纲才开；scrollLeft=0 右滑 → 照常开目录；自动换行/无溢出 → 仍按抽屉手势。阅读态 + 编辑态两种都验过。
- 护栏：`src/mobile/hooks/gestureCore.hscroll.test.ts` 7 例（起点/中段/右边缘/换行无溢出/1px 误差/头部不在 scroller 内）+ `usePanelDrag.test.ts` 2 例（scroller 可滚时不动抽屉；到边缘才提交 outline）。全量 Vitest 1,233 files / 8,154 passed / 35 skipped；tsc 0。

## 5.91 261224：粘贴超链接用链接格式（两端；261114 书签卡规则仍保留）

- **用户**：「超链接粘贴进来使用链接格式，不要直接使用卡片，粘贴的原则应该是尽量原样粘贴，然后后期可以根据需要自己调整。」
- **根因**：vendor 默认编辑器配置 `GetDefaultEditorConfig` 的 `bookmark.pasteLinkConvert = true`。link 插件的 text-read-proxy 对「整段文本恰好只有一个 URL」调 `createCard('bookmark', …)` 得块卡；`lakeRuntime` 的 `bookmark` customOptions 没写这个键，`deepMerge(defaultConfig, customOptions)` 继承了 true。
- **修**：`src/features/editor/lakeRuntime.ts` 的 bookmark 配置显式 `pasteLinkConvert: false`（**必须显式**：删掉会被默认 true 合并回来）。同一个 `createLakeDocument` 同时供桌面 EditorTab 与移动 LakeEditor ⇒ 两端生效；URL 文本走 `_generateLinkNode` 得普通行内 `link` 节点。
- **未动**：261114 的语雀 bookmarkInline/block 卡规则（`recognizeYuque` / normalizeYuqueClipboardCards / 卡工具条）保持——「原样粘贴」把原本就是卡片的语雀链接保留为卡；仅关闭「把 URL 文本自动升成卡」。
- **设备实测（mobile，412×842）**：合成 paste `text/plain=https://example.com/link-paste-test` → DOM 只有 `ne-link`（链接文字=URL，href=URL），`ne-card[data-card-name=bookmark|bookmarklink]` = 0；保存后的 getDocument HTML 是 `<a href=… target=_blank><span>…</span></a>`。另贴 HTML `<a href="https://example.com/anchor-target">链接文字</a>` → `ne-link` 2、文字保留「链接文字」、无卡。
- 护栏：`bookmarkCardToolbar.test.ts` 增「粘贴超链接用链接格式——显式关闭 bookmark.pasteLinkConvert」断言（并继续禁止旧 installBookmarkCardDegrade）。

## 5.92 261224：移动端画板横滑同型问题 + 其他插入块横滚排查

- **症状**：文档内嵌画板（Drawnix，含思维导图卡）左右横滑会拉出目录/大纲，和 5.90 的代码块同型。
- **根因**：DrawnixBoardCore 根节点有 `data-prevent-swipe`，`usePanelDrag` 的 `EXCLUDE` 也含它——但 261103 的 `useWorkspaceChrome.allowFrom` 对 `.doc-pane.active` 里任何目标都返回 true，豁免了整套 EXCLUDE（包括 data-prevent-swipe）⇒ 嵌入画板的硬 opt-out 失效，横滑落入抽屉手势。
- **修**：1) `usePanelDrag`：把 `[data-prevent-swipe]` 拆成 HARD_EXCLUDE，`onStart` 在 allowFrom 之前先判并永远取消；allowFrom 只豁免 input/contenteditable 的排除。2) `isHorizontalScrollable`：升级为「名单 + 沿祖先找 computed overflowX ∈ auto|scroll|overlay 且该方向还有滚动量」（思源 touch.ts isHorizontalScrollable 口径）；仍强制 scrollWidth > clientWidth+1 防 1px 误差，overflow visible 不算。覆盖：数据表卡 `.lake-data-table__tablewrap` / `__viewbar` / `__kanban-columns` / `__attachments`、原生表 ne-table-inner-wrap、文本绘图、内联公式、.av__scroll/kanban、CodeMirror 等。
- **设备实测（lake_mobile 412×842）**：内嵌画板（data-prevent-swipe=true）横滑后 outline/sidebar=false；选「手形工具」后横滑 viewport scrollLeft 218→392（仍可平移）。数据表卡 tablewrap sw594/cw359 → 左滑 scrollLeft 0→158，outline=false。
- **护栏**：gestureCore.hscroll.test.ts 9 例（+ 通用 overflow 祖先 2 例）、usePanelDrag.test.ts 6 例（+ hard exclude 1 例）。

## 5.93 261224：移动端撤销跳回文档顶部（窗口稳定）

- **根因**：`useSnapshotUndo.scrollContainerOf()` 返回 `.doc-pane.active .ne-editor-wrap, .ne-editor-wrap`；手机 DocumentEditor 的真实滚动盒是 `section.mobile-doc-body`（`overflow-y:auto`；实测长文 scrollHeight 1212 / clientHeight 782），`doc-pane.active .ne-editor-wrap` 不存在 ⇒ 得 null ⇒ 撤销前 scrollTop 永远按 0 记，setDocument 重建 DOM 后自然到顶。
- **修**（`src/mobile/editor/useSnapshotUndo.ts`）：`scrollContainerOf` 先取 `.doc-pane.active .mobile-doc-body`，没有才退旧 .ne-editor-wrap（别在同一 querySelector 选择器列表里比 DOM 顺序）；`editor.setDocument()` 同步换 DOM 后**立刻**把 scrollTop 写回（原来只在 60ms 的 caret 恢复回调里写），restoreCaret 后、60ms focus 后再兜。60ms 的 `execEditorCommand('focus')` 可能 scroll-into-view，所以后面还要再写一次。
- **设备实测（60 段长文，编辑态）**：scrollTop=600 时在可见段内改字（execCommand insertText）→ 点击「撤销」：t0 600、30ms 599.2、80ms 593.9、之后到 480ms 稳定 593.9；字符已撤掉；不再回 0。修前 scrollContainerOf=null。
- **护栏**：snapshotUndoModel.test.ts 增 source assert（.doc-pane.active .mobile-doc-body 与 scrollTop 写回存在、旧 selector 串不再出现）。

## 5.94 261225：代码块高度可拖拽（桌面/移动 × 编辑态；阅读态不能改；高度设备本地不同步）

- **用户口径**：桌面/移动的编辑态都能拖；阅读态两端都不能改；**高度不同步**（只存设备本地）；默认高度按内核。
- **内核已有把手**：codeblock editor UI 实现 `getResizerConfig()`（没 CodeMirror 滚动节点或 collapsed 时 null，否则 `{ min: 30 }`，lakex.js 170486 附近）、`resizeTarget` = `.cm-scroller`（170469 附近），`card-resizer` 在 `ne-card-root` 下挂 `.ne-card-resizer` / `.ne-card-resizer-trigger`。**viewer UI 没有 `getResizerConfig`**（所以阅读态没有把手）。默认高度 = `isHeightLimit()` 走 `.ne-codeblock-height-limit .cm-scroller { max-height: 3936px }`（viewer 12600px）。
- **旧 CSS 把把手藏了**：`src/styles/app/editor.css` 里 `ne-card[data-card-name="codeblock"] .ne-card-resizer… { display:none }` 的块已删（否则把手和命中区都是 0）。
- **实现**：`src/features/editor/codeblockHeightResize.ts`，在 `createLakeDocument` 挂载（桌面 EditorTab / 移动 LakeEditor 共用，`mode === "editor"` 才装 pointer）。host 捕获 `pointerdown`（`.ne-card-resizer-trigger`）→ window `pointermove/up` 把 `.cm-scroller.style.height` 设为 `startHeight + dy`（min 30），同时 `maxHeight:none`；pointerdown 时 `preventDefault + stopPropagation`，并捕获拦掉内核原生的 `mousedown` / `dragstart`（内核那边是 mousedown + HTML5 drag，触屏用不了，而且会写 `cardData.__height`）。高度写 `localStorage`：`lakex-local-notes-v3.codeblock-height.<noteId> = { [ne-card.id]: px }`；重开/切态由 MutationObserver 重放（虚拟渲染重建 `.cm-scroller` 也会重放）。阅读态 interactive=false：只重放、不装 pointer。**不写 `cardData.__height`，不改 fromLake** ⇒ 不进正文、不同步。
- **移动端**：`src/mobile/editor/edit-surface-kernel.css` 把触屏命中区放大到 24px；trigger 挂 `data-prevent-swipe` 硬排除，防 `usePanelDrag` 抢手势。内核按 mouseenter/mouseleave hover 显隐、手机没有 hover：`codeblockHeightResize.ts` 的 scan 在 `body.lake-mobile` 下若 resizer 被 leave 置 `display:none` 就改回 `block`；pointerdown 到代码块任意处也把它重新显示（不靠 200ms hover 定时器）。**不写 !important**（ui-metrics 移动端 !important 只许降）。桌面编辑态的 hover 显隐仍走内核自己的 show/hide。
- **验证**：`codeblockHeightResize.test.ts` 7 例（本地存储读写/清洗、pointer 拖拽、min30、拦内核 mousedown/dragstart、虚拟重建重放、移动端 display:none 再显、阅读态不可改）；本机 dev built（`LAKE_RENDERER=scheme` + CDP）实测：拖 +100px → `cm-scroller` style 1331px，localStorage `{"CBTEST":1331}`；重启后重放 1331；锁定 → viewer 无 resizer、同高 1331；文档文件无 `__height`。⚠️ 未做 Android 模拟器实机点按。

## 5.95 261225：正式包 2.1.5 全选「安全培训」粘到无标题文档只剩第一张表

- **用户复现**：在正式 2.1.5 里打开「安全培训」→ 全选 → 复制 → 去无标题文档粘贴 → 8 张表只剩 1 张；dev 版过。文档 `5775609d-…` 原文有 8 个 `table.lake-table`。
- **正式包 2.1.5 实锤**（隔离拷贝用户数据 + 正式 app + CDP）：⌘A 后 DOM `Selection` 只有 522 字（virtualRendering 只挂载视口窗口）；`document.execCommand('copy')` 的文案节点显示 copy 事件 `defaultPrevented=false` 这条不重要，关键是剪贴板 text/html 只有 515 字、**1 张表**（`<table border="1" style="border-collapse:collapse">…` 模块表）。
- **根因**：`src/features/editor/selectionClipboard.ts` 的 `selectedTableForClipboard(host)` DOM 分支是 `range.cloneContents().querySelector('table.ne-table, table.lake-table')` ⇒ **选区里只要有任何一张表**就被误判成「整表选择」。`EditorTab` 在 copyHandler 之前挂的 `attachTableCopy`（D-03）用这张表写 `text/html` + `text/plain` 并 `stopImmediatePropagation()`，抢先跳过了 EditorTab 261224 的 `getSelectionContent` 全量兜底。虚拟渲染的 ⌘A DOM Range 恰好只包含第一张表（522 字）⇒ 其余 7 张表全丢。dev 是否触发只取决于当时 DOM Range 是否碰到那张 `table.lake-table`（窗口/滚动差异），代码并不分 dev/prod。
- **修**：`selectedTableForClipboard` DOM 分支现在要求 `cloneContents` 里**恰好一张表**，并 clone 出 probe 去掉表/隐藏节点后要求无非空白 text、无 img/picture/video/audio/pre/blockquote/h1..6/p/ul/ol/li/ne-p/ne-quote/ne-codeblock/ne-table-hole/hr 才认（全篇多表或表前后有正文一律 null）。fake-table/fake-cell 内核伪选择标记原路径不变。之后 EditorTab copyHandler 接管 → `getSelectionContent('text/html')` + `normalizeClipboardHtmlString`。
- **验证**：新增 `selectionClipboard.tableSelection.test.ts` 6 例（整篇多表 null、单表命中、正文跨表 null、跨两张表 null、单元格文字 null、fake-table 仍命中）；dev-scheme + 同一份数据副本复验：修后 ⌘A→copy 的 ecLog 出现 `getSelectionContent text/plain` 17,728 字 + `text/html` 38,855 字 → 剪贴板 HTML 26,294 字、**8 张表**（修前 515 字 / 1 张表）。`document.execCommand('copy')` 路径实测；自动化里 CDP ⌘V / `webContents.paste` 在无焦点窗口没生效，**尚未做真实窗口焦点下的 UI ⌘V 端到端**。
- **未回滚的现状**：v2.1.5 正式包仍带此 bug；修在 master，等下一版。

## 5.96 261225：虚拟渲染审计（v2.1.6 之后）——4 个「DOM=全文」残留

用户要求继续排查虚拟渲染（virtualRendering + cardLazyInit，编辑态开）可能导致的其他问题。审计了 `getSelection` / `range.cloneContents()` / `querySelectorAll` 等 DOM 读点，以下 4 个属实并已修：

### ① 表格复制按「DOM 第几张」去正文取 → 滚到第 5 张会复制成第 1 张
- 实测「安全培训」8 张表：文档顶 DOM tables = [bGJEo, QIR85]；滚到底 DOM = [w5kdb, NzUVH, Cq3A7, CW9O7]（**正文第 5–8 张**）；中间 DOM = [IN4Ud]（第 4 张）。`tableIndexInHost` 只数 `host.querySelectorAll('table')` ⇒ 滚到底它是 0，但正文 index 是 4。
- `attachTableCopy.payloadOf` / `blockCopyBridge` 旧路径的 `tableMatrixFromBody(body, index)` 因此会给错表（`(getBody() tabMatrix,0)` = 第一张）；另 DOM-range 选中的 `table` 是 `cloneContents` 的 clone，`tableIndexInHost` 恒 -1 ⇒ 旧实现从没走正文（只落在 DOM 矩阵，大表行不全是旧的 261122 问题）。
- **修**：`tableClipboardModel.tableMatrixFromBodyById(body, id)`（按 id / data-lake-id 找表）；attachTableCopy 与 blockCopyBridge 先 byId，再 index 回退。clone 也带 table id ⇒ 真正走全文矩阵。测试 `tableClipboardModel.test.ts` +1（DOM 第 0 张 ↔ 正文第 5 张模拟）。

### ② 全局搜索点结果在虚拟渲染下来回走：DOM TreeWalker 找不到屏外命中就不 scroll
- `editorViewport.locateEditorSearchHit` 原来用 `document.createTreeWalker(host)` 扫当前 DOM，只视口块在 DOM ⇒ 屏外命中 0 个，useTabLifecycle 重试 8×120ms 都 false → 用户点全局搜索的结果完全没反应。
- **修**：`editorViewport` 加 `rememberEditorForViewport(host, editor)`（EditorTab 建/销毁实例时登记）；DOM 扫不到时 `getDocument('text/lake')` 用 DOMParser 找首个含词块 id → `headingUnfold` + `renderer.scrollByNodeId(id)`；本函数先返回 false，让 useTabLifecycle 的下一次 120ms 重试在虚拟窗口挂出该块后走原来的 DOM 高亮。重试 8→40（约 5s）。
- 测试 `editorViewport.test.ts` +2（虚拟命中 + 无 editor 回旧路径）。

### ③ AI 选区附带的图片只有首屏：collectSelectionImageRefs(range) 也是 cloneContents
- SelectionToolbar 点 AI 时 `collectSelectionImageRefs(aiRangeRef.current)` 从 DOM Range 取图，整篇选区只有视口块 ⇒ 屏外图片全丢。
- **修**：点 AI 时取 `editor.execCommand('getSelectionContent','text/html')`（模型选区全文，约 38k 的 html 也有）→ `collectSelectionImageRefs(range, selectionHtml)` 用 DOMParser 解析，失败才回退 range.cloneContents。测试 `selectionImages.test.ts` +1。

### ④ 共享 selectionClipboard（移动端文档编辑器 / LakeEditor）没有 261224 的模型选区兜底
- 桌面 EditorTab 在 261224 加了「getSelectionContent 比 DOM 长 32 字 → 用模型全文」；但移动端从 261029 也开了 virtualRendering，走的是 `attachSelectionClipboard`（只在 selectionHasImage(range) 时接管）——没有模型兜底：`selectionHasImage(range)` 只看 DOM 窗口，图在屏外就不接管；图在视口且选区跨出视口时 `buildClipboardPayload(range)` 只写窗口 DOM（长文案丢失）。
- **修**：`SelectionClipboardOptions.getSelectionContent` 新通道，`editorHostSurface` 从 editor.execCommand('getSelectionContent', fmt) 注入；`selectionPayload(range)` 同时看 `domHasImage` 与 model HTML `<img` → `modelHasImage`，模型 plain 比 domPayload.plain 长 32+ 时改用 `normalizeClipboardHtmlString(modelHtml)` + modelPlain；copy / cut 共用。测试 `selectionClipboard.virtualCopy.test.ts` 2 例（DOM 无图、模型有图长文 → 接管；无 getSelectionContent → 维持旧不接管）。

- **未改（记录）**：`insertGuard.selectionTouchesCard` 仍只用 DOM 选区判断是否触卡——虚拟渲染下全篇选区只含视口块，可能漏判屏外 ne-card。尚未有现场复现，未在本轮改（要拿模型选区里 card 的稳定判据后再动）。语雀/其它 DOM 全文假设点已持续排查中。

## 5.97 261226：页签卡（lake-tabs）——复刻思源页签块（插入 → 布局和样式）

- **入口**：桌面 Lake「+」插入面板「布局和样式」分组新增「页签卡」（斜杠项 `custom-lake-tabs`，主搜索 `/tabs`，label 页签卡，description 多页内容，点击切换）；`lakeRuntime` 的 general + table 两套 `cardSelect.groups` 都调用 `withTabsCardSlashItem(...)`，`registerTabsCard(mergedOptions)` 必须在 `prepareCustomCards` / `ensureCustomCardIcons` 之前。移动端 dock「＋」面板另有「页签卡」项（`DockPanels.tsx` → `insertCard("customBlock", { $name: "lake-tabs", $htmlStr: "", ...createTabsCardValue() }, true)`）；同一张卡、同一份 core 模型，移动入口**不引卡 UI**（只引 core/tabsCard 纯函数，守入口静态图预算）。
- **卡值**：`TabsCardValue = { version: 1, tabs: { title, content }[], active }`（`src/core/tabsCard.ts`，卡注册名 `lake-tabs`）。默认两页、active=0；空标题显示思源同款占位「页签项块」（不写进卡值）；新增页签追加末尾并选中；删当前页优先后一页否则前一页，至少一页；切页写 `active` 到卡值（与 DataTable activeViewId 同口径）。`writeText / writeHtml` 展开全部页（含未选中页），供搜索/导出。
- **交互**（`src/features/editor/tabsCard.tsx`）：顶部 tablist，`role=tab` + `aria-selected` + `role=tabpanel`；单击切页（←→ Home End 也可）；双击标题进入 inline `<input>`（Enter/失焦提交、Esc 放弃、IME 组合期不提交）；＋ 新增后立刻选中并进入标题编辑；hover/focus-within 出现删除 ×（>1 页才显示）。内容 = 多行**纯文本** textarea（300ms 防抖，失焦/切页/卸载 flush，IME 组合中只记 pending、compositionend 后再排）。**用户 261226 定稿：Lakex 暂不接入 tiptap3-note 新编辑器；页签卡内容为纯文本（rich 尝试已回退）**；不做嵌套 Lake 块。
- **Viewer 锁定态**（`TabsCardViewer`）：局部切页可临时切换（本地 state，不写回）、无输入/新增/删除；内容用 `.lake-tabs-card__read` 纯文本（`white-space: pre-wrap`）渲染，空内容用 `.lake-tabs-card__empty` 显示「暂无内容」。
- **内核接缝**：`updateCardValue` 的 props 回显按 JSON 忽略；撤销/重做不会推新 cardValue ⇒ 与 DataTable 同款：`editor.on("contentchange")` + `kernel.document.getNodeById(cardEl.id).attrs.value` 读回；有 pending 本地输入时不拿旧模型值覆盖。
- **样式**：`src/features/editor/tabsCard.css`（134 decls、0 dup；0.5px 边框 + `--lake-*` 令牌；无 !important）已在 `cssLayers.test.ts` 登记基线；`body.lake-mobile` 窄屏 tab/add 36px，删除常显 24px。
- **验证**：`core/tabsCard.test.ts` 6 例、`tabsCardRegistration.test.ts` 4 例、`tabsCard.render.test.tsx` 17 例、`dockTabsCardInsert.render.test.tsx` 3 例。dev CDP 实插：插入面板 →「布局和样式 → /tabs 页签卡 多页内容，点击切换」→ 默认两页（页签项块 / 页签项块）；点第二页 → active 写盘 → 双击改「我的心页面」→ ＋新增「新页签」并进标题编辑 → textarea 两行内容 500ms 写盘 → reload 后仍在 → 锁定后 Viewer 只读切页不写回。261226 rich 尝试回退后全量复验：Vitest 1,265 passed files（19 skipped）/ 8,336 tests passed / 35 skipped，`npx tsc --noEmit` 与 `git diff --check` 过。Android 模拟器 lake_mobile：`android-build.sh --sync --install` 成功，设备 CDP 实测 dock「＋」→「页签卡」→ 默认两页卡片（设备级截图）。


## 5.98 261226 晚：页签卡富文本（EmbeddedLakeEditor） + 每篇 10 卡上限 + 多维表 richText 字段

- **页签富文本落地**（用户「可以开始推进」）：TabsCardTab.format?: 'text' | 'lake'（缺省 text=旧纯文本；createTabsCardValue / emptyTabsCardTab / addTabsCardTab 新页签默认 lake）。TabsCardEditor 对 lake tab 懒加载 EmbeddedLakeEditor（src/features/editor/embeddedLakeEditor.tsx）：active tab 内 createLakeDocument（showToolbar:true、disableNativeToc、collapseNativeToc、disableVirtualRendering、embeddedEditor:true；不再 floatingToolbar）。noteId 从 [data-note-id] / 外层 editor 兜底，也可显式传（多维表）。contentchange → getDocument('text/lake') → TabsCard 的 300ms apply 防抖；空 content 用 emptyLakeBody(noteId) 起内核；外部 body 变化 setDocument 跟进（外层 undo 等）。TabsCardViewer 对 lake tab 改挂 readOnly EmbeddedLakeEditor（viewer mode），旧 text tab 原样 textarea（不迁移）。
- **embeddedEditor prefs**：createLakeDocument 新 prefs.embeddedEditor:true ⇒ 不 registerTabsCard、withTabsCardSlashItem 的 general/table 两套也不注入（防递归嵌套页签卡）；selection toolbar 的 allowAi=false。readOnly 走 createLakeDocument('viewer')。
- **选区浮栏不串层 + 261226 晚改：内层改固定工具栏**：useSelectionToolbar 的 isForeignEmbeddedNode(node, container) —— selection anchor 或图片卡位于 [data-embedded-lake] 且该 host 不 contain 当前 container ⇒ 外层 computeTarget 返回 null（保留）。EmbeddedLakeEditor 改 showToolbar:true（Lake 固定工具栏），不再传 floatingToolbar（页签卡/多维表富文本同一份）。实测：Lake 文档内 2 个 lake-embedded 实例 → .lake-embedded-editor .ne-ui-toolbar = 2；选中内层文字后 .selection-toolbar = 0（没有浮栏）。
- **每篇 10 个页签卡上限**：src/features/editor/tabsCardLimit.ts（TABS_CARD_LIMIT=10，TABS_CARD_LIMIT_MESSAGE=「每篇文档最多创建 10 个页签卡」）。countTabsCardsInLakeBody 数 getDocument('text/lake') 里 <card ... customName="lake-tabs">（不数 DOM —— 虚拟渲染只有视口块）。createLakeDocument 在 editor 且非 embedded 时 installTabsCardLimit(editor) 包 execCommand：insertCard('customBlock', {$name:'lake-tabs'}) 达上限 → notifyTabsCardLimit() + return false。桌面 useDesktopShell 订阅 → showNotice；移动 DockPanels.insertTabsCard 前 tabsCardLimitReached → showToast。实测：第 11 次 execCommand 返回 false、doc 计数保持 10、document-notice-toast 显示该文案。
- **多维表富文本字段**：BitableFieldType 新 richText（BITABLE_FIELD_TYPES 末尾追加，label 富文本；FieldTypeIcon FileText）。bitableValueText 的 richText → lakeHtmlToPlainText（展示/搜索/排序/筛选/统计同文本域）；filter.ts 的 filterValueKindFor / filterOperatorsFor / evaluateFilter 三处文本域加 richText（与 markdown/ai 同组）；fieldHasData 对 richText 用 lakeHtmlIsEmpty（空段落不算有数据）。bitableCells.RichTextCell = 摘要纯文本 + 展开按钮 → ExpandPanel 内 RichTextExpandPopover → 懒加载 EmbeddedLakeEditor（传 noteId）→ 300ms 防抖 onChange 写回记录；readOnly 时 EmbeddedLakeEditor viewer。lakeHtmlText.ts 抽出统一 lakeHtmlToPlainText / lakeHtmlIsEmpty（tabsCard 也改 import）。移动端：richText 不进 MOBILE_EDITABLE_FIELD_TYPES（只读显示走 bitableFieldText），mobileFieldNote 返回「富文本字段：移动端暂只读，请在桌面编辑」。
- **验证**：dev CDP（隔离 LAKE_USER_DATA）：新 tab 插入 → EmbeddedLakeEditor 挂；选中内层文字 → 只有 inner-host 有浮栏子节点；第 11 个页签卡被拦 + toast；bitable 新建 richText 字段 + 样例行 → 单元格摘要=纯文本 → 展开 → Lake 编辑器 → 输入 → 300ms 后 readNote 的 record values 含新值 → reload 后仍在。261226 再定（用户）：**移动端不做页签卡编辑，只读；不能插入页签卡**。实现：TabsCardEditor 在 isCapacitorNativePlatform() 时直接渲染 TabsCardViewer（无 textarea/新增/改名/写回；仍可本地切页）；mobile/editor/DockPanels 删除「页签卡」dock 项与 insertTabsCard；移动端 dock→inner 路由不做。内层图片/附件资产上传未实测。


## 5.99 261227：重卡注册裁剪减负实验（liteCards 试验）—— 无可测收益

> 后续 §5.100：liteCards/摘注册已删，lite 改为 forbiddenCardNames 动态「只禁插、不摘注册」。

- 试验开关 `LakeEditorPrefs.liteCards`，`src/features/editor/liteCardProfile.ts`：`HEAVY_CARD_NAMES` 13 张 = 内置 6（mindmap-card / text-to-diagram / drawing-board / flowchart-board / uml-board / drawing-mindmap-board）+ 应用 7（lake-locked-text / lake-note-ref / lake-ai-assistant / lake-data-table / lake-data-table-gallery / lake-data-table-kanban / lake-tabs）。`applyLiteCardProfile` 从 `customCard.cards`（两种形状都认）和 `slash.cardSelect` 所有面板/分组/childMenus 删这些卡。**未接任何 UI/默认**；只做实验，不改「未注册卡会被丢」的既有语义。
- **实测（dev Vite Electron 隔离数据 + CDP；8 轮 tiny + 16 轮 sample，交替 full/lite，GC 后 Runtime.getHeapUsage）**：full→lite：customCard 13→0；slash `_cardSelectDefinitions` 72→59；slash._option 3406→2321 字符（drawing/tabs/data 都不在 slash）。**createLakeDocument 8.4→8.4ms（sample 中位），setDocument 8.65→8.6ms，heapDelta 1,353,822→1,355,570 B（trim mean 1,357,184→1,367,156），DOM 349→349**；tiny 同样 (create 8.5→8.4, setDoc 1.40→1.45, heap 939,544→927,858 B, 节点 120→120)。偶发离群两边都有，不系统。**结论：减少注册不带可测减负，不要为性能做；只做能力限制/菜单简化。bundle 不变（注册模块仍静态 import）。**
- **顺带修（重要）**：vendor `customCard` 是模块级单例，不 override 时 `deepMerge` 只浅拷贝 → register/prepare 会原地改它，cards 跨 create 累积（实测 137），lite filter 也会污染后续 full。修：`customOptions.customCard = {}` 触发 deepMerge 的 cards 新数组分支 → 每实例独立（实测 full 13 → lite 0 → 再 full 13）。`liteCardProfile.test.ts` 2 例。
- 报告已按 AGENTS §2 删除（git 可查）；原始 /tmp/lakex-litebench-results2.json、-results3.json。


## 5.100 261227：lite 动态禁插 + 多实例/长会话（forbiddenCardNames）

- **API**：`LakeEditorPrefs.forbiddenCardNames?: readonly string[]`（已删 liteCards 试验开关）；按上下文只禁「插入」——不动 customCard 注册。`applyForbiddenCardInserts` 清掉 `slash.cardSelect` 全 3 面板（general/table/collapse，含 childMenus 的 custom-*）+ `installForbiddenCardInsertGuard` 包 execCommand：`insertCard('customBlock', {$name:<禁用>})` 返回 false 且原件不调用（insertCard 其他类型/其它命令照常）。`EmbeddedLakeEditor` 新增同名 prop，effect key = join。
- **上下文预设**：`TABS_INSERT_FORBIDDEN_CARD_NAMES` = lake-tabs + 画板分组 4 项（drawing-board / flowchart-board / uml-board / drawing-mindmap-board）。`BITABLE_RICH_TEXT_FORBIDDEN_CARD_NAMES` = lake-data-table / lake-data-table-gallery / lake-data-table-kanban。页签卡/多维表富文本调用 `<LazyEmbeddedLakeEditor forbiddenCardNames={...}>`；其它编辑器不传。**不摘注册**的原因：未注册卡使已有正文会被内核丢（§5.8），且 §5.99 实测摘注册无性能收益。
- **实测验证**：baseline slash._option 3406 chars/customCard 13；页签上下文 2864/12（drawing/flow/tabs 无；data/locked/noteRef 在；12 是 embeddedEditor 本来不发 tabs）；bitable 富文本 3052/12（data3 无、drawing 在）；只给 [`drawing-board`] 时只少 drawing。给 bitable 实例 execCommand insertCard(lake-data-table) → false，getDocument 前后一致。`liteCardProfile.test.ts` 5 例（filter 保 customCard/childMenus、空集不变、guard、重复 install union）+ `embeddedLakeEditor.wiring.test.ts` 3 例。
- **多实例**（accurate embedded prefs, fresh reload, GC heap，3轮中位）：tiny N=1 1.31MB / N=3 3.62MB / N=5 4.89MB / N=10 9.02MB（0.90MB/个）；sample N=1 1.78MB / N=3 4.35MB / N=10 11.65MB（1.17MB/个）。n=10 create 总 ~55-57ms（单例 8.6ms）。基本线性，无超线性；单实例成本可控。
- **长会话（重复 create→setDocument→destroy，GC 后）**：dev Vite 数值持续升（warm3+tiny25+sample10: 117.18→127.96MB）。**heap snapshot 证据**：dev 在 1.5s+GC 后 token 仍在，retainer 经 `helpersByRoot` (Vite React Refresh 的 Map) → FiberRootNode → updateQueue → widgets → descriptor → editor —— **dev-only**，不能当生产泄漏。生产（scheme 构建）中 destroy 后立刻有 200/300ms 等 pending timer（DOMTimer）持有 editor；**等 1.5s+GC 后 snapshot 无 token**（可回收）。生产 after-drain：前 8 轮 29.00→32.35MB（冷缓存/JIT），再 20 轮 34.81→35.05MB（+0.23MB，平台），20 轮 rapid 35.05→36.26MB（+1.2MB 但无 editor token 残留）；无持续 per-editor 保留的证据，未完全排除其它小 cache。**以后不要拿 dev heap 当生产泄漏结论，先看 React Refresh 保留路径。** 报告已删除（git 可查）。


## 5.101 261227 晚：页签块 UI 调整 + 50 文档压力夹具

- **底部留白**：嵌入 Lake 把整页文档的 ne-engine 的 90px 底部 padding 继承进来（.lake-editor-mount .ne-engine padding:20px 56px 90px）→ 页签卡默认 271px；改为只对 .lake-embedded-editor .lake-editor-mount .ne-engine 设 padding-bottom: var(--lake-space-xxl)（20px），卡 271→201px。
- **拖拽高度**：TabsCardEditor 底部 .lake-tabs-card__resize（role=separator）→ pointerdown 后 window pointermove/up；拖时改 root 的 --lake-tabs-card-panel-height（data-tabs-card-resized=true，fixed height 时高度链 100%/min-height0 接 .ne-editor-wrap 内部滚动）。只记设备本地：lakex-local-notes-v3.tabs-card-height.<noteId> → {cardId: height}，clamp 仅下限 120（**261227 修：删 1600 上限**）；TabsCardViewer 重放，无句柄。新增 tabsCardHeight.ts/test + tabsCard.resize.render.test.tsx 3 例。**闪缩根因**：旧 clampTabsCardHeight 在 pointerdown 就把 1862px 自然高 clamp 到 1600 → 未拖动先缩 262px（与代码块不同，代码块无上限）；回归测试：1862 pointerdown→1862，move -10→1852。
- **页签块 + 号**：新增 LakeEditorPrefs.hideCardSelect（只页签上下文传）。页签工具栏 = DEFAULT_TOOLBAR_ITEMS 去 cardSelect 与后面的第一个分隔符（hideCardSelect && !quickNoteUi → toolbar.agentConfig.default.items）。多维表富文本不传。TABS_INSERT_FORBIDDEN_CARD_NAMES 改为 ["lake-tabs"]（用户「仅页签卡禁用」→画板 4 项解禁；forbid filter 仍挡 lake-tabs）。
- **浮动工具栏** 恢复：EMBEDDED_LAKE_PREFS 再次 floatingToolbar:true（固定工具栏仍在）；update wiring test。
- **压力数据集**：新笔记本 页签压力测试 · 50×5×10（id 62432cb…）：50 文档×5 页签块×10 页签=250 块/2500 页签；总计 38.37MB（每文档 764,321B；doc50 之后回填 htmlStr 917,588B）。每文档 11 类自定义卡各 5、50 table、50 codeblock、50 image、600 p、150 h。固定 tab 顺序：01 加密文本→02 画板→03 流程图→04 UML→05 思维导图→06 文本绘图→07 数据表→08 画册→09 看板→10 引用+AI；active0 取加密文本（轻）以降低首开成本（未做 heavy active 的受控对照；早期 eval timeout 不能当耗时证据）。**实测**：clean reload 后单文档到 5 embedded engines 1275ms，DOM 14182，heap +24.04MB（141.38→165.43MB），5 次 inner-create 33-37ms；切 02 画板 118ms（measure 67ms）；再开一篇压力文档 918ms、+16.58MB（186.07→202.66MB）。结论：单文档可用；多开 ~16-24MB/篇，3 篇 ~200MB（dev）→ 不要 50 篇全开；报告 docs/LAKE-TABS-STRESS-DATASET.md。数据在 dev 数据（可删）。
- 注：此节覆盖 §5.100 中 TABS 含画板的旧口径与「无 floating」旧口径（261227 晚用户改判）。

## 5.102 261227：Android 阅读态点图片抛 `miniToolbarPreOption is not a function`

- **现象**：Android 阅读态单击图片，图片预览正常打开，但移动端崩溃日志多出一条 `window` 错误：`TypeError: this.miniToolbarPreOption is not a function`（`lakeRuntime`，栈在内核 `getCardToolbarConfig` → `_showToolbar`）。不是偶发；每次点图片都能复现，桌面编辑态单点图片不触发。
- **根因**：vendor `imageToolbar` 用 `miniToolbar: []` 关闭原生图片浮动栏（`vendor/lakex-doc-react/src/components/plugin/imageToolbar/index.ts`），类型 `ImageConfig.miniToolbar` 也写成数组；但内核 `image.editUI` 把 `option.image.miniToolbar` 原样赋给 `miniToolbarPreOption`，随后按 `if (!this.miniToolbarPreOption) return null; this.miniToolbarPreOption(this)` 调用。空数组为真值 ⇒ 真调用 ⇒ TypeError。本应用直接调 `createOpenEditor/Viewer`，不经过 vendor 里带 `<ImageToolbar>` 的 `LakexEditor` 包装层；原生栏本来就只需关闭（`showMiniToolbarWhen: "never"`）。
- **修**：`lakeRuntime` 在 `deepMerge` 后把 `mergedOptions.image.miniToolbar` 覆写为 `() => null`（保留 `showMiniToolbarWhen: "never"`，只把“关闭”从数组改成内核可调用的函数）。没有改 vendor pin，也不改桌面图片工具条配置。
- **验证**：`src/features/editor/imageMiniToolbarGuard.test.ts` 2 例（钉住覆写发生在 deepMerge 之后 + vendor 仍是数组）；`tableMiniToolbar.test.ts` 2 例通过。Android 重装 debug 包后真实点按图片：lightbox 正常打开、`localStorage` 崩溃日志为空；修复前同一操作必现。
- **备注**：桌面窗口错误走 `rlog.error("window", …)`，不进移动端 `localStorage` 崩溃缓冲；若日后升级 vendor 把该字段改成函数，`imageMiniToolbarGuard.test.ts` 会提醒移除兜底。

## 5.103 261228：内核两处序列化 / 选区实测（空正文规范化；代码块内 getSelectionContent = 整卡）

- **空正文**：用 `editor.setDocument("text/lake", '<p id="x-body" class="ne-p"><br></p>')` 打开空文档后，`getDocument("text/lake")` 返回 `<p data-lake-id="x-body" id="x-body"><br></p>`（补 `data-lake-id`、去 `class`、属性顺序变化）；小记编辑器与文档编辑器共用这一序列化。→ `emptyLakeBody` 已对齐该输出；判断「打开后是否被改过」时必须把只有空段落的两种壳视为等价，否则空小记一进页面就常脏并卡死退出。
- **代码块内复制**：CodeMirror 编辑区（`.cm-editor` / `.CodeMirror`）内的 DOM 选区不会同步成内核模型选区；此时 `editor.execCommand("getSelectionContent", "text/plain" | "text/html")` 返回整张 `codeblock` 卡内容（模型选区仍是卡片）。→ 选区任一端点在代码块编辑器 / 代码块卡内时，复制必须用 DOM Range（`clipboardHtml.selectionInCodeEditor`），不能套用虚拟渲染的模型全文兜底，否则任意部分选区 ⌘C 都复制整块。

## 5.104 261228：画板/导图卡重开与只读报 `can not get node from`

- **现象**：包含思维导图的画板卡（`drawing-board`）在只读、解锁后或重启应用后可能整卡显示「卡片渲染失败（drawing-board） / can not get node from {id,type:"mind",…}」；导图根节点带有 `fill` / `strokeColor`（边框、填充色）。
- **复现**：用户卡片的 `plaitValue` = 带 `fill:"#00CED1"`、`strokeColor:"#808080"` 的导图根 + 一个 geometry；`e2e-drawnix-smoke` 的带色导图夹具在修复前稳定复现。只去掉根节点这两个字段即可正常，说明 geometry 不是原因。
- **根因**：`DrawnixBoardCore` 在 `afterInit` 同步调用 `BoardTransforms.updateThemeColor`（挂载时主题 effect 也会执行一次）。`@plait/mind` 的 `withMind.applyTheme` 对带 `fill`/`strokeColor`/`branchColor` 的导图根调用 `Transforms.setNode` 清这些属性；此时 `MIND_ELEMENT_TO_NODE` 节点映射 / 导图节点尚未挂载，随后的 `board.getRectangle` 调 `MindElement.getNode` 抛错（日志先有 `mind element has not been mounted`；编辑态还会先报 `Cannot find a descendant at path [3]` / `Unable to find the path for Plait node`）。只读/解锁只是重新挂载触发同一路径。
- **修复**：Drawnix `lT` 建板时已把当前 `theme` 写入 `board.theme`，首帧不需要再清一次；删除 `afterInit` 的同步 `updateThemeColor`，主题 effect 用 `appliedThemeRef` 只在 `themeColorMode` 真正变化时调用（此时导图已挂载）。保留导图根的 fill/strokeColor，不再把打开卡片变成一次清理写盘。
- **验证**：隔离 Electron（本地 scheme 构建）创建干净笔记注入用户完整卡片（mind + geometry）：修复前整卡错误；修复后编辑器 / 只读 viewer / 解锁回来均正常，DOM 根填充 `#00CED1`、描边 `#808080` 保持，`readNote` 中根字段未被抹；`e2e-drawnix-smoke.mjs` 增加带色导图夹具并通过。护栏：`mindMapDecorations.test.ts` 的「主题只在真正变化时更新」+ `e2e-drawnix-smoke.mjs`。
- **运行期主题切换（261228 board-review 补）**：`preserveMindRootPaint(board)` 永久包装 `board.applyTheme`；之后切换 light/dark 只执行 `set_theme` 并更新 `board.theme`，导图根不再被 `withMind.applyTheme` 的 `setNode` 清掉 `fill`/`strokeColor`/`branchColor`，也不因此触发自动保存。单测 `mindRootPaint.test.ts`。
- **文档内画板暗色跟随（261228 board-review 补）**：`DrawingBoardViewer` / `DrawingBoardEditor` 统一传 `theme="host"`；`DrawnixBoardCore` 的 `useHostDark` 监听 `html[data-theme]`（并读取初值），不再依赖 createOpenViewer 未注入的 `editor.theme`。独立 `BoardEditor`/`MobileBoardViewer` 仍传各自按 `data-theme` 计算的主题。隔离 Electron 实测 `light → dark → light`：画板卡 `.drawnix` 从 `theme--default` 切到 `theme--dark` 再切回，导图根 fill/stroke 全程保持，无错误。
- **多画板 ColorPicker 作用域（261228 board-review 补）**：`LakexMindMapFloatingToolbar` 的 `.color-select-item` 只在当前 `rootRef` 内查找；`pointerup` 记录字体色/边框/填充来源也限定当前画板，并排画板不再互相挪浮层。`mindMapDecorations.test.ts` 源码护栏。
- **回归覆盖（261228）**：e2e-drawnix-smoke 的带色导图夹具在编辑态与锁定只读重挂后都断言根 fill `#00CED1` 且无 `.ne-card-error-fallback`；隔离 Electron 逐卡（drawing-board / flowchart-board / uml-board / drawing-mindmap-board / mindmap-card / text-to-diagram / lake-data-table / lake-data-table-gallery / lake-data-table-kanban / lake-tabs / lake-note-ref / lake-locked-text / lake-ai-assistant）编辑、只读、解锁三态通过；页签卡内嵌画板、原生 h2/p/blockquote/list/table/codeblock 也通过。已知低优先残余：旧 `mindMarkers`→emoji 迁移只覆盖导图根且只读跳过（正式版 261222 起同时写 emojis），多导图根的下划线装饰为 board 级。
- **多画板原生字号浮层（261228 二轮）**：`syncFontSizeAfterNativePopup` 只读本画板 `rootRef.current` 内的 `.popup-font-size__input`；document 级 pointerup/blur/keydown 捕获先以 `rootRef.contains(target)` 判归属，再处理 `.popup-font-size` / `.popup-font-size__stepper-button`。并排画板不会互改字号或被回退。（`.lakex-mind-marker-edit` 仍 portal 到 body，相关 Delete 保护仍用 document 查询，这是有意的全局浮层。）
- **浮层 Esc 的残留（261228 二轮）**：`openPanel` 仅在本画板存在 `[data-lakex-mind-text-picker]` 时向 document 发 Esc。原生 ColorPicker 只认全局 Esc，因此两张画板同时各开着文字色 picker 的极端情况下，打开一侧面板仍可能关掉另一侧；不影响数据，登记为已知低优先。
- **e2e 稳健性（261228 二轮）**：`e2e-drawnix-smoke.mjs` 以 `waitFor`（最长 60s/120s）等待夹具画板根 fill `#00CED1` 与无 `.ne-card-error-fallback`，覆盖编辑重开 → 锁定只读重挂 → 解锁回编辑三段；夹具画板取最后挂载的 `.lakex-drawnix-core`，避免欢迎笔记已有其它画板时测错对象。

## 5.105 261231：桌面选区浮栏改版——正文/标题独立 + 列表三合一 + 更多收低频项

- 用户回看 260930 的「格式」合并（commit `5760415e`）后定稿：恢复「标题与列表分开」，并把低频项集中收起；本轮只改 Lake 文档浮栏（`src/features/editor/selectionToolbar/`），本地 Markdown 浮栏暂未动。
- 一级顺序：`清除格式 | 正文/标题▾ | 加粗 倾斜 中划线 下划线 | 文字颜色 背景色 | 列表▾ | ⋯ 更多 | AI`。浮栏宽度实测 392px（合并版 426px / 更早 466px）。
- `正文/标题▾`：独立下拉（`PARAGRAPH_STYLES`，内核 `.ne-ui-item-*` 字号预览）；触发图标只跟段落样式走（正文=`editor-paragraph`，H1–H6=`editor-h1..h6`），列表/引用不再污染入口。列表项选区时 `queryCommandValue('style')` 返回 `"uli"`，菜单无选中项（与固定栏空值一致），触发图标回退段落图标。
- `列表▾`：无序/有序/待办收成一个下拉（`TOOLBAR_LIST_ITEMS`，无序第一位），菜单内切换；触发图标跟当前列表类型、无列表用 `editor-unorderedList`；active/disabled 仍走 `queryCommandState` / `queryCommandEnabled`（与固定栏同判据）。
- 颜色按钮的浅底只在弹层打开时显示（`active={menu === "color"|"bgcolor"}`）；不能用 `Boolean(state.color)` 判 active——内核 `queryCommandValue('color')` 对普通正文也返回默认色 `#000000`，会常亮（用户 261231 报）。A 下划线/高亮条已负责显示当前色。
- `⋯ 更多`（`more-horizontal`，active 覆盖引用/上标/下标/行内代码/链接）：字号（当前值 + `字号 16px ›` 二级菜单，12 档复用 `FONT_SIZE_OPTIONS` 与内核 fontsize 菜单样式，标题态禁用）、上标/下标/行内代码（顺序/图标/判据沿用内核固定栏 `mixedTextStyle`）、引用、链接。`t-moremark` 仍留给内核原生 mixedTextStyle。
- 状态读取收口为 `useSelectionToolbar.readToolbarState()`：上标/下标与行内代码同用 `queryCommandState('sup'|'sub'|'code')`（1=生效 / -1=置灰）；`linkActive = queryCommandState('link')===1`；新增单测 `selectionToolbarState.test.ts`，wiring/editorCommands 护栏同步更新。
- 实机（dev CDP 9222，当前文档选中无序列表文字）：浮栏 392×36；列表下拉 227×86（3 项，无序列表打勾）；更多菜单 212×174（字号行 + 上标/下标/行内代码 + 引用/链接）；字号二级菜单 93×320（12 档，16px 打勾）。截图在 `../lakex-toolbar-review/`（仓库外）。本地 Markdown 选区浮栏已按同一结构收口（261231 同轮二批）：`清除格式 | 正文/标题▾ | B/I/S/U | 文字颜色 高亮 | 列表▾（无序/有序/待办）| 更多（字号›、上标/下标/行内代码、引用/链接）`；字号二级菜单用 `side:"right"` 弹出，当前值在行内显示；颜色按钮仍只在弹层打开时垫底。拖选期间（pointerdown→pointerup）隐藏浮栏、松开才显示（Lakex 同口径）；图标 sprite 缺新符号时自愈重注，避免 HMR 旧 sprite 让「更多」变空白方块。
- **261231 同轮三批（Markdown 字体对齐 Lakex，纠正“全空间 MiSans”）**：用户指出 MD 不是 MiSans、要求代码块和 KaTeX 等与 Lakex 对齐。CDP 实测 Lakex：正文 `.ne-engine/.ne-p` = `MiSans` **weight 500**（16px/29.6px）；strong/标题内层 = 700；行内代码 `ne-code-content` = `JetBrains Mono` weight 500；代码块 `.cm-editor/.cm-content/.cm-line` = `JetBrains Mono` weight 500（content/line 14px/20.3px），`.cm-scroller/.cm-gutters/.cm-gutterElement` 是 CodeMirror 基础 mono 栈 Menlo（同一 500）；KaTeX = `KaTeX_Main/KaTeX_Math/KaTeX_Size2`。MD 已对齐：`.ProseMirror` / 源码 `.cm-editor/.cm-content` 显式 weight 500（`--lake-font-weight-medium`）；`--crepe-font-code` 与 `theme.ts` 的 `t.monospace` 都指回 `--lake-font-family-mono`；代码块行号/滚动容器沿用 CM 基础 mono 栈（不再强制 JetBrains）；KaTeX 保留 `KaTeX_*`、无 MD 作用域覆盖。上一轮加在 `localMarkdown.css` 的「代码 / 源码 / 插入提示全 MiSans」规则已撤除。注：MiSans 子集仍缺 `？`（U+FF1F）/ `～`（U+FF5E），全站同源回退系统字体；emoji 同理。

## 5.106 261231：六空间统一空间头（空间类型 + 名称）+ MD 字体对齐 Lakex

- 用户反馈六空间名称展示混乱（小记 18px 大标题、知识库 12px「目录」、标签 14px「标签 4」、AI 写作 18px 标题、本地文件 12px「本地文件（不同步）」、日记只有一排图标），要求统一空间类型与名称的展示，并参考 flomo / Day One / ChatGPT / Claude / Obsidian / 语雀 / Notion 等侧栏头做法。调研结论：沿用现有设计系统，不新造导航/尺寸；六空间统一一行「空间图标 + 空间名 + 可选计数/状态 + 右侧动作」。
- **统一空间头**：`src/components/app/SpaceHeader.tsx`（`SpaceTitle` 单独给小记）+ `spaceHeader.css`；`SpaceGlyph` 从 `src/desktop/` 迁到 `src/components/ui/SpaceGlyph.tsx`，活动轨与空间头同源。几何：34px 工具行、左 12 / 右 6、0.5px `--lake-border-1` 底线；图标 15px `--lake-text-3`；空间名 `h1` 14px / 600 / `--lake-text-1`（单行省略 + title）；meta 12px / 500 / `--lake-text-3`；动作 `.ln-iconbtn--compact` 26px。`ln-space-head` 未新增原语，样式在独立组件 CSS（已登记 cssLayers 基线）。
- **逐空间**：知识库从「目录」改为「知识库」；新建常驻（title 写明新建笔记本）。**同日二改**：用户「知识库这边还是用回原来的按钮样式，不要都放在更多里」⇒ 固定 / 取消固定目录、刷新目录、全部收起、定位到当前文档与新建直接平铺常驻（原 4 个动作按钮恢复；不再设「更多」菜单；旧「目录」标题与 hover 显隐不恢复）。标签保持新建/标签管理/刷新三个动作，标题带计数；AI 写作标题 18→14 + 图标，历史/置顶/日期分组标题 14→12，全宽「新对话」保留；本地文件标题改为「本地文件」+ 18px 中性 chip「不同步」（不再塞括号），刷新/全部收起常驻，打开目录/打开文件保持一行、高度 36→32；日记补回「日记」空间头（261214 去掉标题作废），右侧 搜索/日历/更多（日记本设置，MoreHorizontal），头下新增全宽主按钮「写今天」（与 AI 写作「新对话」同构，`onCreateEntry(today)`），日历仍负责选日期；小记用 `SpaceTitle`（图标 + 14px 名称）替换 18px h1，版式分段开关保留在旁。
- **文档**：DESIGN §Navigation「空间类型与名称 = 统一空间头」、DIARY §决策5/交互补充、AI-WRITING 左栏、LOCAL-MARKDOWN 侧栏；护栏新增 `spaceHeader.render.test.tsx`（原 `.test.tsx` 因 Vitest 只收 `*.test.ts` / `*.render.test.tsx` 而未被收集，二改时更名）、`sidebarHeaderActions.render.test.tsx`，同步 tagsSpaceWiring / DiaryWorkspace.render / LocalMarkdownWorkspace.render / quick-notes 样式测试；e2e-sidebar-interaction-smoke / e2e-sidebar-hover / packaged-performance 脚本改走 `.space-head` 直接按钮（固定目录 `.pin-btn` / 刷新目录 / 全部收起 / 定位）。
- **字体对齐（同轮纠正）**：用户指出 MD 不是 MiSans、要求代码块/KaTeX 与 Lakex 对齐（详 §5.105 同轮三批）。MD 实测最终：正文 MiSans 500；行内 code / 代码块 CM line JetBrains Mono 500（代码块中文回退 PingFang SC、行号 Menlo，与 Lakex 相同）；源码正文 MiSans 500、code token JetBrains Mono 500；KaTeX 保留 KaTeX_*；MiSans 子集缺 `？`/`～` 仍系统回退。
- **验证**：CDP 9222 六空间头部实测均 34px / 14px·600 / 图标在 / 底线 0.5px（小记 31px 行高在内容列顶部）；初版知识库更多菜单 4 项齐全、刷新目录/新建菜单动作可用；**261231 二改后**见下条；MD 平台字体实测正文 = MiSans Medium、标题 = MiSans、行内 code = JetBrains Mono、代码块中文回退 PingFang SC、代码块行号 = Menlo、源码正文 MiSans 500 / code token JetBrains Mono 500；`document.styleSheets` 确认 KaTeX_Main/Math CSS 在载。全量 Vitest **1366 文件（1352 passed / 14 skipped）/ 9207 passed / 30 skipped**（顺手把移动端日记页「12-31 今日卡」造成的日期敏感断言限定为 2025 年段行，仅改测试）；`npx tsc --noEmit` 0；`npx vite build` 通过；`check-arch` 通过（desktop 首屏 589,440B / 预算 592,000B）；`ui-metrics`、`cssLayers`、`primitives` 通过；`git diff --check` 0。视觉证据 `../lakex-toolbar-review/space-*.png`、`space-headers-montage.png`、`md-lakex-aligned.png`。
- **261231 二改（知识库恢复原目录按钮）**：用户截图反馈「知识库这边还是用回原来的按钮样式，不要都放在更多里」。实现：`Sidebar.tsx` 知识库 `SpaceHeader` 内直接平铺 固定 / 取消固定目录（`.pin-btn`）、刷新目录（`.refresh-btn`）、全部收起（`.collapse-all-btn`）、定位到当前文档（`.locate-btn`）与新建菜单（`＋`，仅新建笔记本）；删除「更多目录操作」菜单及 `headerMoreOpen` / `moreButtonRef` / `moreMenuPos` 与 `usePopoverPosition` 依赖；空间名仍为「知识库」，`SpaceHeader` 几何不变。旧「目录」标题与 hover 显隐不恢复。护栏：新增 `sidebarHeaderActions.render.test.tsx`（按钮 aria / 顺序、无更多菜单、固定 / 刷新回调），把 `spaceHeader.test.tsx` 更名为 `spaceHeader.render.test.tsx` 使其被 Vitest 收集（原 `.test.tsx` 不在 include 内，上一轮未被跑过）；e2e / perf 脚本恢复直接按钮；`docs/DESIGN.md` 同步。验证：CDP 9222 实测标题「知识库」、5 个 26×26 按钮常驻（head 宽 243 / 名称宽 42）、无「更多目录操作」、刷新目录 / 新建菜单（新建笔记本）/ 定位到当前文档可用，dev 窗口停在知识库；全量 Vitest **1368 文件（1354 passed / 14 skipped）/ 9212 passed / 30 skipped**；`npx tsc --noEmit` 0；`git diff --check` 0。截图 `../lakex-toolbar-review/knowledge-buttons-restored.png`。

## 5.107 261231：六空间空间体验批（小记 Q1–Q10 / 知识库 K1–K9 / 标签 T1–T8 / AI 写作 A1–A10 / 本地文件 F1–F11 / 日记 D1–D9）

- **用户裁决（261231）**：先修 Q1、T1、T2、D1 全部做；小记不做搜索多词 AND，其他都做；知识库不做最近打开（K1 Recents 与 K7 都排除；不新增任何最近数据 / UI）；标签全部做；本地文件全部做并优先 F4 大纲（仿知识库自建大纲样式）；AI 写作全部做；日记全部做（允许大改，D1 选 A）。逐项实施口径与后置项 = `docs/SPACE-UX-PROPOSAL.md` §10.1；空间细目 = `docs/AI-WRITING.md` / `docs/DIARY.md` / `docs/LOCAL-MARKDOWN.md` / `docs/TAG-SYSTEM-DESIGN.md` / `docs/DESIGN.md`。
- **新 IPC（唯一新增；通道数 225 → 226）**：`reset_quick_note_tag_order`（`electron/ipc/registerQuickNotes.ts` → `quickNoteTagService.resetOrder()` → `quickNoteTagsStore.resetManualOrder()`：只 `DELETE FROM device_state WHERE key='quick_tags_manual_order'`，不重写 `sort_order`、不计待同步、不进 wire）。同步处：`electron/preload.cjs`、`electron/webApiServer.ts`、`src/lib/native.ts`、`electron/ipc/ipcChannelParity.test.ts`（226）。护栏：`electron/quickNotes.test.ts`「标签顺序 = 设备本地」补 `resetOrder()` 断言。
- **设备本地键（新增 / 扩展；均不进 DB / S3 / 便携包）**：
  - 知识库 K6 树排序：`lakex-local-notes-v3.sidebar-sort`（`manual` 默认 / `name` / `updated`；只改展示顺序，不写 `sort_order`；非手动模式停用拖拽并提示）。
  - 标签 T3 目录排序：`lakex-local-notes-v3.tags-dir-sort`（`default` 新的在前 / `manual` / `name` / `count`；只改展示，不写 `sort_order`）。
  - 标签 T5 选择态：沿用既有 `lakex-local-notes-v3.tags-state`，形状从 `{tagId}` 扩为 `{tagIds, mode}`（旧 `tagId` 读作单元素；`mode` = `and` / `or`，默认 `and`）。
  - AI A1 按会话草稿：`lakex-local-notes-v3.aiwriting.drafts-v1`（`{ [会话 id 或 "__new__"]: { text, hadAttachments? } }`；不存附件字节 / token；发送成功、删会话、清空历史时清理）。
  - 本地文件：`lakex.localMarkdown.sidebarWidth`（F5）、`lakex.localMarkdown.outlineOpen`（F4）、`lakex.localMarkdown.hideAssetDirs`（F9）、`lakex.localMarkdown.recent`（F6，最多 8 条）。
  - K2 关闭页签栈（最多 10、会话内、不进任何存储）、D6 往年今日折叠态：仅会话内内存；小记置顶沿用既有 `lakex-local-notes-v3.quick-notes-pinned`（Q4 只补入口 / 图钉 / 置顶组头）。
- **共享契约 / 公共 API 变化**：
  - `useDocumentTabs.closeTab` 改为 `async (noteId) => Promise<boolean>`（保存闸拦下时为 `false`）；`useSplitTabs.closeTabBase` 兼容返回 `Promise<boolean> | boolean | void`，`closeSplit` 语义不变。K2 的关闭栈在 `App` 经 `useClosedLibraryTabs` 记录；「重新打开关闭的页签」入口 = 右键页签 / 页签切换器 / 空态 / `⌘⇧T`。知识库空态 `MultiTabEditor` 不再收 `emptyAction`，改为 `libraryHasDocs` + `onCreateNote` + `onOpenSearch` + `closedTabCount` / `onReopenClosedTab`；`useBootstrap` 新增 `onTreeLoaded` 供 K1 区分「目录树未加载」。
  - `CalendarPanel` 新增可选 `hasDot?: (dateKey) => boolean`（不传 = 零变化）；`kit.css` 增 `.ln-calendar__day-dot`（中性点、`aria-hidden`、不拦截点击）。日记 D5 / D9 用 `entryDateKeys` 喂点。
  - 小记：`QuickNotesWorkspace` / `DesktopQuickNotes` 新增 `onOpenGlobalSearch`（空结果出口，App 注入 = 打开全局搜索）；`DesktopQuickNotes` 在 `App.tsx` 改为 `React.lazy` 边界（**仍常驻挂载**，不改变 `visible` 透传 / `quickNotesRef` / 隐藏时不建内核实例的语义），把 `QuickNotesWorkspace` 及新选择器移出入口静态图；护栏 `quickNotesView.test.ts`。首屏资源图 599,013 → **568,004B**（预算 592,000B；entry-js 286,070 → 255,061B）。
  - 标签：`App` 注入 `onAddTagToItem`（T6 批量添加；文档走 `setNoteTags`、小记走 `setQuickNoteTags`）、`onNotify`（操作结果轻提示）、`onResetTagOrder`（T7 恢复默认，走新 IPC）。
  - `kind` 触点：`src/features/editor/noteKindTouchpoints.test.ts` 清单更新为 `App.tsx` 3 / `tagsModel.ts` 1 / `TagsWorkspace.tsx` 10（T8 文档行按 docKind 取树图标，只决定行图标、不碰正文）。
  - CSS 基线（`src/styles/cssLayers.test.ts`）：`aiWriting.css` 583→757、`diary.css` 130→248、`tags.css` 181→300、`quick-notes.css` 685→754（dupGroups 6）、`shell.css` 351→357、`chrome.css` 509→535、`kit.css` 788→798；无新增 CSS 文件（`localMarkdown.css` 仍不在层围栏清单）。跨所有权覆盖门禁保持 0 新增（标签多选条「清除」用专属 `.tags-aggregate__clear-btn`，不以 `.ln-btn` 作主体）。
  - 测试文件：`spaceHeader.test.tsx` 更名 `spaceHeader.render.test.tsx`（原文件不被 Vitest `*.render.test.tsx` 收集规则选中）；新增 `sidebarHeaderActions.render.test.tsx` 等（见各空间文档）。
- **各空间要点（细节见对应文档）**：
  - 小记（无独立文档，实施口径落本批提案 §10.1）：Q1 选择 / 全选 / 批量转换 / 批量删除 / 批量标签 / 计数统一取可见 `listItems`，筛选变化清选区，默认打开取 `listItems`；Q2 批量标签选择器（禁新建、三态、确认）；Q3+Q7 一条筛选摘要栏（默认快筛 + 激活 chips + 单删 / 清除 / 空结果「用全局搜索」），搜索 220ms 防抖、Enter 立即 / Esc 清空、高亮命中、预览清洗 `[ ]`（**不做多词 AND**）；Q4 卡片 / 列表行置顶入口与图钉；Q5 placeholder「记下此刻的想法…」、行内「已保存 HH:MM」、重挂焦点归还、⌘/Ctrl+Enter 提示；Q8 今天 / 昨天 / 本周 / 更早 + 置顶组头（sticky，窗口化）；Q9 列表行二层（最多 2 个标签 + 附件 / 清单计数）；Q10 那年今日 + 随机回顾（仅本地过滤）。**后置**：Q4b 可折叠置顶分区（现有置顶单独成组 + 图钉，不折叠）、Q6b 空间内全文搜索（既有 FTS 多词 AND 与用户裁决冲突；空结果出口走全局搜索）。
  - 知识库：K1 空态三态（无活跃文档 / 有文档无页签 / 树未加载），**无最近打开**；K2 关闭栈 + 重开；K3 面包屑祖先链（最多 4 段、不重复当前标题、不增行高、先保存闸）；K4 大纲保留固定 / 筛选 /「层级」菜单；K5 置顶 / 钉住术语与 tooltip；K6 树纯视图排序（见上）；K8 `＋` 菜单 = 新建文档（⌘N）/ 新建笔记本；K9 目录多选批量条（移动到… / 删除 / 导出… / 取消）。K7 不做。**（第四轮更新见 §5.110：空态「最近打开」已实施，推翻二轮「不做」；侧栏最近分区 / 搜索空态 Recents / K7 仍不做。）**
  - 标签：T1 真实总数 + tab 计数 + 真实空 / 筛选空分型；T2 `tagManageCopy.ts` 统一合并 / 撞名确认（目录、行内、管理弹窗共用）；T3 目录搜索 / 排序 / 未使用筛选；T4 预览概览 + 摘要行标签名 + ↑↓ / Home / End 联动 + 全标签 chips 跳转；T5 多标签 AND / OR；T6 聚合多选批量移除 / 添加；T7 未使用批量删除 / 合并 + ⌥↑↓ / 菜单重排 + 恢复默认（新 IPC）；T8 文档行按 docKind 图标 + 相对时间。
  - AI 写作：A1 草稿、A2 1Hz 计时、A3 最新回复操作条常显、A4 docs 资料 chip（Popover，只展示现有数据；发送后截断脚注）、A5 3 改写 + 2 追问（写入输入框不自动发送）、A6 输入卡只读模型行、A7 空态 6 + 更多 / docs 先选文档、A8 主区顶行会话标题 + ⋯ 菜单、A9 日期组折叠 / 粘性头 + 删除确认、A10 重新生成标明新分支 + 完成轻提示。**后置**：A9 完整首条提问检索、A10 原地覆盖重试（保留分支语义）。（**二轮已补齐，见 §5.108**）
  - 本地文件：F1 路径按钮 reveal、F2 「阅读」→「编辑」+ 源码、F3 ⌘F 查找（ProseMirror / CodeMirror decoration，两态共用，**不替换**）、F4 只读大纲（右侧停靠默认开、复用全局 `outline.css` 自建样式、点击跳转 / 高亮 / 折叠 / 筛选 / 空态）、F5 侧栏 `SplitHandle` 200–420、F6 最近打开、F7 空态「新建 Markdown」弹窗、F8 ⌘P 快开（全部已打开目录；不含单独打开的文件 / 附件）、F9 「单独打开的文件」+ assets 默认折叠 + 隐藏开关、F10 状态栏 UTF-8 / BOM、LF / CRLF、约 n 分钟、F11 本地专注（顶栏 / ⌘⇧Enter / Esc；隐藏侧栏 / 页签 / 大纲 / 状态栏）。**后置**：F11 与全局壳层专注（工作区菜单 / 全局 `⌘⇧Enter`）联动未接；无 IPC 新增（仍 17 个 `local_md_*`），主进程 `electron/localMarkdownService.ts` 未改。**（第四轮更新见 §5.110：F8 已整体移除；F9 改名「历史打开」并改图标 / 文件样式；新增 `.md` 拖拽与 `local_md_register_dropped_files`，`local_md_*` 17→18、总 228→229。）**
  - 日记：D1（A）写今天 = open 幂等 + 独立新建入口（今日卡「再写一篇」/ 日历当天 / 条目 ⋯ / 0 篇确认）；D2 空态去技术化 + 今日一问（静态、当日轮换、不写正文）+ 日历次入口；D3 今日卡替换全宽按钮；D4 条目行（日号 + 星期 / 今天 + 时刻 + 行尾 ⋯，title / aria 完整日期）；D5 日历先识别已有（≥1 篇当天面板：打开最新 / 再写一篇；0 篇保留新建确认）；D6 往年今日折叠；D7 aria「搜索日记」+ 空间作用域搜索文案；D8 主区 `.diary-readhead` 人话日期 + 阅读列宽 760px / 行高（隐藏旧 `.doc-title-row`，未改 `EditorTab.tsx`）；D9 `CalendarPanel` 可选 `hasDot`。**后置 / 边界**：移动端 D5 / D9 未同步；D8 专注模式未做。
- **验证（261231 收口）**：
  - `npx vitest run`：**1,406 文件**（1,392 passed + 14 skipped）/ **9,516 passed / 30 skipped**（9,546 项），exit 0。
  - `npx tsc --noEmit`、`npx tsc -p tsconfig.electron.json --noEmit`：0 错；`npx vite build`：exit 0。
  - `npm run check:bundle`：app-js **255,061 / 307,200B**、app-css 312,295 / 2,000,000B、drawnix-js 302,867 / 1,400,000B；vendor CSS 审计 OK；`check-arch` 桌面首屏 **568,004 / 592,000B**（余 23,996B；entry-js 255,061 / css 312,295 / preload 648）、移动首屏 338,978 / 340,000B（余 1,022B）、defer 407,375 / 450,000B；import 违规 0。
  - `node scripts/ui-metrics.mjs` exit 0（内联 style 74/74、桌面颜色字面量 0、`!important` 5/5）；`cssLayers.test.ts` / `primitives.test.ts` / `uiPrimitives.test.ts`、`layer-baseline.mjs --check`、`npm run check:core`、`npm run check:mobileui`、`git diff --check` 全过。
  - CDP 9222 六空间实机（截图在仓库外 `../lakex-toolbar-review/`）：小记筛选摘要栏 / placeholder / 日期组 / 图钉；知识库五按钮常驻 + `＋` 两项；标签目录搜索 / 排序 / 未使用 / 真实计数 / 多标签条；AI 顶行标题 / 最新操作条 / 改写 chips / 模型行；本地 `Markdown 示例.md` 路径按钮 / 大纲 4 项（复用自建样式）/ ⌘F 查找条 / 状态栏元信息；日记今日卡 / 条目行 / 人话日期阅读态 / aria「搜索日记」；核心界面与数据正常。控制台偶发既有 Lakex 只读 viewer 断言（`lakex_editor_assert_error ... viewer-tile-render-controller/index.ts:31`，日志在 14:40–14:46 本批改动前已出现；无 UI / 数据影响，见 `docs/HANDOFF.md` §2）。
- **后置 / 明确排除**：小记 Q4b 可折叠置顶分区、Q6b 空间内全文搜索；小记搜索多词 AND 与知识库最近打开 / K7（用户裁决排除）；移动端 D5 / D9 未同步；本地 F11 全局壳层专注联动；AI A9 首条提问检索、A10 原地重试。其余全部落地。**二轮补齐与最终裁决见 §5.108**（专注模式、多词、知识库最近打开按用户裁决不做）。

## 5.108 261231 二轮：六空间后置项补齐（Q4b / Q6b / A9 / A10 / 移动 D5；不做专注模式 / 多词 / 知识库最近打开）

- **用户二轮裁决（261231）**：「不做专注模式，不做多词，不做知识库最近打开。其他继续」。据此：**Q4b / Q6b / A9 / A10 / 移动端 D5 已补齐**（D9 移动端 HEAD 已有并核对）；**不做**：专注模式（F11 全局壳层联动、D8 日记专注；本地 F11 空间内专注保留既有实现）、小记多词拆词 AND、知识库最近打开（K1 Recents / K7）。提案实施记录 = `docs/SPACE-UX-PROPOSAL.md` §10.2；AI 细目 = `docs/AI-WRITING.md`；日记 / 移动 D5 = `docs/DIARY.md`；小记无独立文档，口径落本节与提案 §10.2。
- **新 IPC（226 → 228；两条）**：
  - `search_quick_notes(query, limit?)` —— 小记空间内正文搜索（Q6b）。注册 `electron/ipc/registerQuickNotes.ts` → `quickNotes.searchPhrase` → `searchQuickNotesPhrase`（复用既有 `quick_notes_fts` / 账本，无新表 / 无新索引）；返回 `{id, snippet}[]`，`limit` 经 `clampSearchLimit` 封顶 200、query 上限 500（渲染层超长跳过 IPC，主进程兜底拒绝）；索引异常抛 `IpcInputError("正文搜索暂不可用，可在设置中重建搜索索引")`，渲染层降级轻量搜索 + 重试。接线：preload / webApiServer / native / argValidation（含 `WEB_METHODS.searchQuickNotes`）。
  - `ai_writing_search(query)` —— AI 会话首条提问检索（A9）。注册 `electron/ipc/registerAiWriting.ts` → `repo.searchFirstQuestion(query)`；只读既有 `ai_writing_conversations` / `ai_writing_messages`，按会话首条 user 消息（`sort_order ASC, created_at ASC, id ASC LIMIT 1`）做 `LIKE ? ESCAPE '\'`，返回 `AiWritingQuestionMatch[] = {conversationId, snippet}[]`；不建 FTS / 索引、不改 schema、不拆多词；`% _ \` 转义；空 / 纯空白 → `[]`；顺序 = 会话 updated_at DESC。接线：preload / webApiServer / native / argValidation。A10 复用既有 `ai_writing_delete_last_assistant`（无新通道；native 封装已在）。
  - `electron/ipc/ipcChannelParity.test.ts` 计数更新为 **228**（注释登记两条新通道）。
- **查询语义（重要，防止回退）**：
  - 用户裁决 **不做多词**：Q6 轻量搜索保持整条字符串 `includes`；Q6b 正文搜索使用 `buildPhraseMatchExpression`（`src/core/search/query.ts`）—— 整条查询只产出一个 FTS5 词项：CJK / 多词 / 混合包成一条引号短语（token 相邻），单拉丁 / 数字词沿用前缀；保留字 / 引号安全；纯符号 → null。**不按空白拆词做 AND**；全局 `search` 的多词 AND 口径未改。A9 的 LIKE 也按整条 query 匹配，不拆词。摘要 `buildSnippet` 仅展示层按空白高亮。
  - **不做知识库最近打开**：本轮无任何知识库 recents 数据 / UI / 存储改动。
- **设备本地状态**：本轮无新增 localStorage / DB / wire 字段。Q4b 置顶折叠 = 会话内 `useState(false)`（不持久化）；A9 搜索 / 置顶折叠状态均为组件内会话态；移动 D5 不新增存储。
- **共享契约 / 公共 API 变化**：
  - 小记：`QuickNotesWorkspace` 搜索 = 轻量命中 ∪ 正文命中（`useQuickNoteBodySearch`，220ms 防抖沿用）；`useQuickNoteFilters` 新增 `bodyHitIds` / `pinnedCollapsed` 入参与 `pinnedMatchedCount` / `pinnedTotal` / `pinnedCollapseActive` / `baseTotalCount`；`QuickNotesVirtualList` 新增 `leadingGroup`（可折叠置顶组头，`button[aria-expanded]`）与 `groupOf` 行 `collapsible` / `collapsed` 元数据；`QuickNoteCard` 新增 `bodySnippet`；`core/quickNoteSearch` 新增 `filterQuickNotesBySearch(notes, query, bodyHitIds)`（旧 `filterQuickNotesByQuery` 保留）；新纯函数 `quickNoteVisibility.ts`、`useQuickNoteBodySearch.ts`。
  - AI：`core/aiWriting.ts` 新增 `AiWritingQuestionMatch`；`AiWritingSidebar` 新增必需 prop `searchQuestions`（workspace 用稳定 `useCallback` 注入 `native.aiWritingSearch`）；`AiWritingSidebar` 新增 `questionSearching` 状态与「正在检索提问…」/「提问命中」小标记；`useAiWriting` 返回 `retryInPlace(assistantId): boolean`；`AiMessageList` / `AiMessageView` 新增 `onRetryInPlace`；`AiMessageView` 在最新助手回复给「原地重试」（确认 Popover 复用 `.aiw-confirm`），并让 reasoning-only 回复也进入 footer；`useAiWriting` 复用 `ai_writing_delete_last_assistant` 删旧回复后调用既有 `runAssistant`（不新建会话 / 不追加 user / 不建分支）。
  - 移动端日记：`DiaryPage` 日历阶段 `calendarStage`（calendar / day / confirm）；使用 `diaryEntriesOnDate`（`src/core/diary.ts` 已有）；`MonthCalendar` 仅注释同步（`hasDot` 早已存在）；无新 IPC / schema / CSS；桌面 `DiaryWorkspace` 未改。
- **CSS 基线**：无新增 CSS 文件。`styles/app/quick-notes.css` 754 → **788**（dupGroups 6；置顶组头切换按钮 + 正文摘要 / 搜索状态条）；`features/aiWriting/aiWriting.css` 757 → **766**（`.aiw-hist__hit`、`.aiw-hist__search-error`、`.aiw-actions` `flex-wrap`）；移动端无 CSS 增量。`cssLayers.test.ts` 已同步；`layer-baseline --check`、`ui-metrics`、跨所有权门禁通过。
- **测试**：新增 4 个测试文件（全量 1,406 → **1,410** 文件）：`src/features/quickNotes/quickNoteVisibility.test.ts`、`useQuickNoteBodySearch.render.test.tsx`、`electron/ipc/registerAiWriting.search.test.ts`、`src/features/aiWriting/useAiWriting.inPlaceRetry.render.test.tsx`；扩充 quickNotes / quickNotesView / QuickNotesWorkspace / QuickNotesVirtualList / QuickNoteCard / AiWritingSidebar / AiMessageView / AiMessageList / AiWritingWorkspace / aiWritingRepository / argValidation / webApiServer / ipcChannelParity / query / quickNoteSearch / mobile diary 等。全量 **1,410 文件（1,396 passed + 14 skipped）/ 9,582 passed / 30 skipped**，exit 0。
- **验证（261231 二轮）**：`npx tsc --noEmit`、`npx tsc -p tsconfig.electron.json --noEmit` 0 错；`vite build` exit 0；`npm run check:bundle`：app-js **255,099 / 307,200B**、app-css 312,467 / 2,000,000B、drawnix-js 302,866 / 1,400,000B、vendor CSS OK；`check-arch` 桌面首屏 **568,214 / 592,000B**（余 23,786B；entry-js 255,099B / css 312,467B / preload 648B）、移动 338,978 / 340,000B（余 1,022B）、defer 407,375 / 450,000B、import 违规 0；`ui-metrics` exit 0（内联 74/74、颜色 0、`!important` 5/5）；CSS / primitives、layer-baseline、check:core、check:mobileui、`git diff --check` 全过。
- **实机 / 设备**：CDP 9222 —— 小记 `APG` 命中正文摘要（列表 / 卡片 snippet）、`APG 葡萄` 0 结果（不拆词 AND）、Esc 还原；置顶组折叠 / 展开 / 取消置顶（折叠后 `共 8 条`、置顶组头 `1 条`、aria-expanded 切换）；AI `火山引擎` 命中「五云存储价格对比」+「提问命中」tooltip、`火山引擎 不存在词` 0 命中、清空还原；「原地重试」确认气泡显示 / 取消，未确认覆盖；页面无新增异常。Android `lake_mobile` 已 `bash scripts/android-build.sh --sync --install`：日历选 2026-12-31 空日期 → 新建确认（返回日历 / 新建）；创建一篇后日期有点，再选 → 当天面板（写于 16:17 / 返回日历 / 再写一篇 / 打开最新一篇）；截图在 `../lakex-toolbar-review/followup-*.png`。
- **后置 / 不做**：专注模式（F11 全局联动、D8）、多词拆词 AND、知识库最近打开（K1 Recents / K7）按用户二轮裁决不做；本地 F11 空间内专注保留既有实现。A9 LIKE 为逐会话线性匹配、不建索引（会话量极大时另评估）；Q6b 正文摘要按空白逐词高亮仅为展示。**第三轮 AI 反馈见 §5.109**（模型选择、A8 移除、重试文案；本地文件侧栏建议待选）。**第四轮更新见 §5.110**：知识库最近打开改为仅空态（推翻二轮排除；侧栏 / 搜索空态 / K7 仍不做）；本地 F8 移除、顶栏五动作、历史打开、`.md` 拖拽。

## 5.109 261231 第三轮：AI 写作模型选择 + 移除 A8 主区标题 + 「重试」文案

- **用户反馈（261231 第三轮）**：「1、AI写作可以做模型选择，可以把AI配置里改成默认模型，然后这里可以选择同同供应商的其他模型，模型选择放到提示词后边吧，不要重新起一行。2、AI写作右上角这是什么玩意？3、图4就叫重试就行。4、图5，本地文件这块有点乱，有什么优化建议？」随后追加：「右侧移动，放在附件左侧吧。」已实施 1–3；4 只给建议（提案 §10.4，待用户选择，未改 UI）。
- **模型选择（设置默认 + 写作区会话覆盖）**：
  - 设置 → AI 助手 → 「模型与参数」的 AI 模型保持为**默认模型**（不改设置数据形状）。AI 写作输入卡新增模型选择药丸 `ln-pill aiw-model-pill`：**最终位置按追加要求 = 右侧发送组、附件按钮左侧**（左组：深度思考 → 提示词 → docs 文档胶囊（如有）；右组：模型 → 添加附件 → 发送/停止）；同一行、不新起行。原 A6 只读模型行（`.aiw-composer__meta` / `.aiw-provider`）删除；不支持深度思考的提示改由禁用「深度思考」药丸 title/aria 承担。
  - 新文件 `src/features/aiWriting/aiWritingModels.ts`：`mergeAiWritingModelOptions`（`aiListModels()` 懒加载结果 → 静态 `aiProviderDef.models` 兜底 → 默认模型 → 当前模型；去重保序；不混其他供应商）；`fetchAiWritingModels`（按 provider 缓存 + 在途去重、失败静默 `[]`）；`invalidateAiWritingModelCache`。菜单复用 Overlay + `.ln-menu__item`（`role=menuitemradio` + 选中勾 + 会话级说明 + 底部「管理模型…」→ 设置 → AI）。
  - 会话覆盖：`useAiWriting` 新增/调整控制器 API —— `modelName` 现为**生效模型**（会话覆盖 ?? 设置默认）、`modelOptions`、`loadModels()`、`selectModel(model | null)`、`modelListLoading`；覆盖只存在 React 内存（与「深度思考」同口径；不落库、不写 localStorage、不进 S3），切会话 / 新建保持，离开空间或刷新回默认；设置默认模型 / 供应商变化时清空覆盖，只改 Key/温度保留覆盖。`AiComposer` 新增 `model` / `modelOptions` / `modelListLoading` / `onLoadModels` / `onSelectModel` / `thinkingUnsupported`，保留 `onOpenSettings`（管理模型…）。
  - 设置变更即时刷新：新增 `src/lib/aiSettingsEvents.ts`（`AI_SETTINGS_CHANGED_EVENT = "lakex:ai-settings-changed"`、`notifyAiSettingsChanged()`，仅 window 自定义事件，非 IPC、不入存储）；`useSettingsPanelScope.saveAi` 成功后与 AI 总开关切换后派发；`useAiWriting` active 时监听并 `refreshReadiness` + 作废旧模型列表缓存/在途状态。
  - 请求链路：`src/core/aiProviders.ts` 的 `AiChatRequestOptions` 增可选 `model?: string`（仅本次请求覆盖当前 provider 的 model；不改 Key/baseUrl/provider id、不落设置）；`useAiWriting` 把生效模型放进发送/重试请求快照；`aiWritingTurn` 透传；主进程 `electron/ipc/registerAi.ts` 用新 `electron/ai/aiModel.ts` 的 `parseModelOverride`（trim / 空 / 非字符串 / 控制字符 / 500 上限 ⇒ undefined 忽略）仅替换本次 `provider.model` 后调用 `aiChat`。**不传 / 非法值行为逐字节不变**；全局 AI 助手不受影响；**未新增 IPC（仍 228）、未改通道参数个数、未改 schema/sync/wire**。
- **A8 移除**：主区右上「当前会话标题 + ⋯」是上一轮 A8 所加；因与左栏重复、长标题截断后难理解，按用户第三轮反馈整块移除 —— 删除 `.aiw-main__title*` JSX / CSS、`activeTitle`、`mainMenu` 状态/effect、`AiWritingWorkspace` 对 `AiWritingConversationMenu` 的使用/import（组件与左栏菜单保留）。顶行只留模式分段与左侧收起操作组；会话标题、置顶 / 重命名 / 删除只在左栏。
- **「重试」文案**：A10 按钮可见文案「原地重试」→「**重试**」；title / aria「重试（覆盖当前回复，原回复不保留）」；Popover label「重试确认」；确认标题仍「覆盖当前回复？」；正文「重试会重新生成这条回复并覆盖当前内容，原回复不保留。」；按钮「取消 / 重试」。逻辑不变（仅最新助手回复且为最后一条、显式确认、不静默覆盖、保留分支「重新生成（新对话分支）」）；内部 `retryInPlace` 命名保留；`useAiWriting.inPlaceRetry.render.test.tsx` 等测试同步。
- **测试**：新增 4 个测试文件（全量 1,410 → **1,414** 文件）：`electron/ai/aiModel.test.ts`、`electron/ai/aiModelIpc.test.ts`、`src/features/aiWriting/aiWritingModels.test.ts`、`src/features/aiWriting/useAiWriting.models.render.test.tsx`；扩充 `AiComposer.prompt.render`、`aiComposerLayout`、`AiMessageView.render`、`AiMessageList.render`、`AiWritingWorkspace.pillars/searchOpen`、`aiWritingPillars.style`、`aiWritingTurn`、`cssLayers` 等。全量 **1,414 文件（1,400 passed + 14 skipped）/ 9,601 passed / 30 skipped**，exit 0。
- **门禁 / 统计（261231 第三轮）**：`npx tsc --noEmit`、`npx tsc -p tsconfig.electron.json --noEmit` 0 错；`vite build` exit 0；`npm run check:bundle`：app-js **255,160 / 307,200B**、app-css 312,473 / 2,000,000B、drawnix-js 302,866 / 1,400,000B、vendor CSS 审计 OK；`check-arch` 桌面首屏 **568,281 / 592,000B**（余 23,719B；entry-js 255,160 / css 312,473 / preload 648）、移动 339,124 / 340,000B（余 876B；entry-js 44,684 / preload ×8 157,476 / css 136,964）、defer 407,375 / 450,000B、import 违规 0；`ui-metrics` exit 0（内联 74/74、颜色 0、`!important` 5/5）；`cssLayers` / `primitives`、`layer-baseline --check`、`check:core`、`check:mobileui`、`git diff --check` 全过；IPC **228**（无新通道）。CSS：`features/aiWriting/aiWriting.css` **766 → 754**（净 −12；删 A6/A8 声明、加模型药丸/菜单/发送组布局与容器查询兜底，已同步 `cssLayers.test.ts`）；无新增 CSS 文件。
- **CDP 9222 实机**：主区无 `.aiw-main__title` / 无「当前对话操作」；输入卡无 `.aiw-composer__meta` / `.aiw-provider`；`.aiw-composer__tools` = [深度思考, 提示词]，`.aiw-composer__send` = [模型药丸, 添加附件, 发送]；打开模型菜单显示同供应商模型（`mimo-v2.6-flash` 打勾、`mimo-v2.6-pro` 等 + 静态兜底 + 「管理模型…」 + 会话级说明），选择 `mimo-v2.6-pro` 后药丸即时更新、恢复 `mimo-v2.6-flash`；最新助手回复显示「重试」，确认气泡「覆盖当前回复？…重试会重新生成这条回复并覆盖当前内容，原回复不保留。」，取消后回复数不变；页面无新增异常。截图 `../lakex-toolbar-review/followup2-ai-*.png`。
- **风险 / 边界**：① 模型列表含供应商 `/models` 返回的全部模型（可能包含 TTS/ASR 等非对话模型；只做同供应商不混，未按模型能力过滤）；② 模型选择是会话级内存覆盖（离开空间/刷新回默认，按用户「配置里默认 + 这里选其他模型」口径）；③ 极窄（底行 ≤ 430px）时左组允许换行兜底避免溢出（正常宽度同一行）；④ 移动首屏因共享产物变化到 339,124 / 340,000B（余 876B），后续移动端改动需注意预算；⑤ 本地文件侧栏优化建议见提案 §10.4，尚未实施（**已被第四轮裁决取代，见 §5.110**）。

## 5.110 261231 第四轮：本地文件顶栏五动作 / 历史打开 / 移除 F8 / 拖拽；知识库空态「最近打开」

- **用户反馈（261231 第四轮）**：「1、单独打开的文件改成历史打开。2、空态就这样，所以有数据了之后可以把2个按钮放到顶栏里去。3、所以顶栏就是隐藏，刷新，收起，打开目录，打开文件。4、支持md拖拽打开。」随后追加：「顶栏改名【本地】，不同步也对应缩小一点，给5个标志腾出位置，打开目录和文件的2个按钮就不要了，包括快速打开文件，也不了，整体模仿目录，把打开的目录当做笔记本的管理形式就行了。」「知识库记录打开历史，空态展示就行了。同理我看md这边已经有了。」「去掉历史打开说明，同时改图标，文件样式，但是和目录做区分。」
- **本地文件顶栏「本地」+ 缩小「不同步」+ 5 个常驻动作**：
  - `LocalMarkdownWorkspace` 的 `SpaceHeader` 名称「本地」（活动轨 / 空间对外名 / `aria-label="本地文件"` 保持）；`meta` = 「不同步」chip，**保留但缩小**（`--lake-font-size-micro` 11px / 16px 高 / 横向 4px；title 仍「本地文件只保存在本机，不参与云同步」）。
  - 顶栏动作始终为 5 个且顺序固定：**隐藏附件目录（眼，开合带 is-selected / aria-pressed）→ 刷新目录 → 全部收起 → 打开目录（FolderOpen）→ 打开文件（FilePlus）**；使用既有 `.dock-icon-btn ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent` + Tooltip + aria-label。全部状态常驻，不按有没有数据隐藏。
  - **删除体部 `.mdstudio-open-actions`**：JSX 与 CSS 全部移除；空态与有数据态都不再渲染「打开本地目录 / 打开 Markdown 文件」两个大按钮。空态中心只保留 F7「新建 Markdown」（有已打开目录时）；空态根提示「点击顶栏打开文件，或将 .md 文件拖进来」。
  - 头部样式（`localMarkdown.css`）：`.mdstudio-sidebar .space-head.mdstudio-sidebar-toolbar { gap: var(--lake-space-sm); }`、`.space-title__meta` margin-left 2px、chip 11px / 16px 高 / 横向 4px；动作保持 26px。
  - **实测**：CDP 9222（侧栏 266px）标题「本地」`scrollWidth = clientWidth = 28`、chip 42px、动作区 138px（5×26+4×2）、最右按钮 right 294 ≤ 头部 right 300；headless 260px 夹具：标题区 97px（余量约 3px），无截断 / 重叠 / 溢出。24px 动作备选也通过；不隐藏 chip。**风险：标题余量约 3px，再加动作或加长 chip 文案需重测。**
- **`单独打开的文件` → `历史打开`，并去掉说明、改图标 / 文件样式与目录区分**：
  - 可见文案全部改「历史打开」：根行、F1 顶栏路径按钮 fallback、移除记录 aria / tooltip（「移除历史打开记录（不删文件）」/「移除历史打开记录 X」）、树导航 aria（「本地目录与历史打开」）、空态提示、测试 / 文档；内部 `tempFiles` / `ROOT_TEMP_KEY` / `temp:` key 保留。
  - 根仍**默认且一直存在、固定置底**、带计数、可折叠；悬停「打开文件」行内动作保留（与目录根「新建」同档；不在 `.mdstudio-open-actions` 范围内）。
  - **用户追加「去掉历史打开说明」**：删除 `tempFiles.length > 0` 时渲染的「只登记引用，移除记录不会删除磁盘文件」段落与 `.mdstudio-temp-hint`；空态操作提示保留。
  - **用户追加「改图标，文件样式，但是和目录做区分」**：根行由 `type-notebook` 改为 **`type-group` + `mdstudio-history-row`**（27px 常规分组，不再 29px 笔记本根）+ `History` 图标 + `14px / 500 / --lake-text-2`；历史文件行加 `mdstudio-history-file` + `FileClock` 图标 + `14px / --lake-text-2`、图标 `--lake-text-4`。目录根仍 `type-notebook` + `Folder/FolderOpen` + 15px `--lake-text-1`；目录文件仍 `FileText` + 15px。打开目录仍按**笔记本管理形式**；历史打开是独立分组，不冒充目录。
- **移除 F8 快速打开（整项删除）**：删除 `LocalMarkdownQuickOpen.tsx`、`quickOpen.ts`、`quickOpen.test.ts`、侧栏「快速打开文件」行、打开状态 / 渲染、`⌘P` / `Ctrl+P` 快捷键处理、范围说明与全部 `.mdstudio-quickopen*` 样式；**不保留隐藏快捷键**，本地空间内按 `⌘P` 不再被拦截 / 消费。F6 最近打开保留。
- **`.md` / `.markdown` 拖拽打开**：
  - 预加载：`electron/preload.cjs` 引入 `webUtils`，暴露同步桥 `localMdGetDroppedFilePath(file)`（`webUtils.getPathForFile`，异常 / 无路径返回空串；不是 IPC 通道）；`src/lib/native.ts` 增可选类型 + 同步 fallback（不带 `api().` 包装，避免 parity wrapper 扫描）。
  - 新 IPC `local_md_register_dropped_files`：`(paths: string[]) => LocalMarkdownOpenTempResult`（与 `local_md_open_temp_files_dialog` 同形）；`electron/ipc/registerLocalMarkdown.ts` 过滤非字符串 / 空 / 单条 >4096、同批去重、最多 50 条；`argValidation.ts` 校验数组容器 + ≤50；**复用 `service.registerTempFiles`**（realpath 归属、`.md` / `.markdown` 大小写不敏感、常规文件、去重、持久化），`electron/localMarkdownService.ts` 未改。preload / native / `webApiServer.WEB_METHODS` / parity 接线。
  - 渲染层：`.mdstudio-space` 接 `dragenter` / `dragover` / `dragleave` / `drop`；仅 md 走 IPC、支持多文件；保存闸 `saveCurrent` → 登记 → 与「打开文件」共用 `applyOpenedTempFiles`（状态更新 → 历史打开根展开定位 → 追加标签 → 激活第一个）；非 md 不调 IPC、轻提示「仅支持拖入 .md / .markdown 文件」；取不到路径提示从顶栏打开；md / 非 md 文件的 drop + dragover 均 `preventDefault` 防 Electron 把文件当页面导航；子层已处理（编辑器内图片拖放）时按 `defaultPrevented` 让路；window 级 guard 在本地空间可见时阻止页签条等壳层区文件导航（只防导航不打开）；遮罩 `.mdstudio-drop-overlay`（`role=status`、`pointer-events:none`、`--lake-z-dropdown`；文案「松开以打开 Markdown 文件」/「仅支持拖入 .md / .markdown 文件」）；一次最多登记前 50 个；同批重复去重；md 与非 md / 图片混合以 md 优先。
  - **IPC 计数**：`local_md_*` 17 → 18，总通道 228 → **229**；`electron/ipc/ipcChannelParity.test.ts` 三处 229（注明同步桥不计通道）。
  - **实测（CDP 9222）**：拖入 `/tmp/lak-drop-verify-261231.md` 时遮罩「松开以打开 Markdown 文件」；drop 后新标签 `lak-drop-verify-261231.md` 激活、正文读取成功、历史打开计数 1→2、新记录置顶、历史根展开；测试产生的标签 / 历史 / 最近记录已清理。
- **知识库空态「最近打开」（推翻二轮「不做」）**：
  - 键 `lakex-local-notes-v3.library-recent`：`[{ noteId, title, openedAt }]`，最多 8 条、去重、最近在前；**仅设备 localStorage**；不写 DB / S3 / 便携包 / 搜索索引 / 遥测，不新增 IPC。标题渲染优先取当前目录树标题（改名即时生效）；文档删 / 回收站 / gone / 无效 id 自动裁剪；日记不入库不显示。
  - 记录以「激活的知识库文档」为信号（树 / `openNote`、搜索、面包屑、AI、恢复标签、切 tab）；树加载中不记录 / 清洗 / 展示；启动恢复多标签只记录活动标签（已知限制）。同名激活持续时不刷新 `openedAt`。
  - **仅在空态展示**：`MultiTabEditor` 无打开页签且有效记录非空时，在空态主 / 次操作（新建文档 / 重新打开关闭的页签 / 搜索笔记 ⌘K）之后渲染「最近打开」+「清空记录」；行 = 文档图标 + 当前标题 + 相对时间 + ×；点击行 `openNote`，× 移除，清空记录；树加载中 / 无记录不占位。**不做侧栏最近分区、不做搜索空态 Recents、不做 K7**。
  - 新文件：`src/features/editor/libraryRecent.ts`（读写 / 清洗 / 上限 / 去重 / 移除 / 清空 / 相对时间）、`src/hooks/useLibraryRecent.ts`（记录 / 验证 / 持久化）、`src/features/editor/LibraryRecentList.tsx`；`MultiTabEditor` 增可选 props `recentNotes` / `onOpenRecentNote` / `onRemoveRecentNote` / `onClearRecentNotes`（兼容旧测试）；`DesktopLibrary.tsx` 透传；`App.tsx` 接线（`libraryRecentDocuments` 来自 `sidebarTreeNodes` 非日记 note；`onOpenRecentNote` 走 `openNote`）。
  - 样式：`src/styles/app/shell.css` 新增 `.library-recent*`（容器 / 头 / 标题 / 列表 / 行 / 名称 / 时间 / 移除；复用 kit `.ln-row` / `.ln-btn` / `.ln-iconbtn`），+33 声明，`cssLayers.test.ts` 的 shell.css 357 → **390**；无新 CSS 文件。
  - **实测（CDP 9222）**：打开 3 篇知识库文档（DataTable Spike 261209 / P1 数据表卡实测 / P1 三视图实测）→ localStorage 写入 3 条、最近在前；关闭全部页签 → 空态显示「继续写」+「新建文档 / 重新打开关闭的页签 / 搜索笔记（⌘K）」+「最近打开」3 行（刚刚）+「清空记录」；点「P1 数据表卡实测」行 → 打开并激活该文档、记录置顶；关闭后点 × 移除「P1 三视图实测」；清空后列表消失、`library-recent` 键移除；知识库侧栏无「最近打开」；测试产生的页签 / 记录已清理，知识库恢复原空态。
- **测试**：新增 `electron/ipc/registerLocalMarkdown.test.ts`（3 项：通道 / 返回形状、复用 `registerTempFiles` 过滤 / 去重 / 倒序 / 持久化 / 重启读回、50 上限与超长跳过）；更新 `LocalMarkdownWorkspace.render.test.tsx`（50 项，含顶栏 5 动作 / 无体部按钮 / 无 F8 / 历史打开文案与图标样式 / 5 个拖拽用例）、`argValidation.test.ts`、`ipcChannelParity.test.ts`、`recent.test.ts`；删除 `quickOpen.test.ts`。知识库新增 `libraryRecent.test.ts`、`useLibraryRecent.test.ts`、`libraryRecentWiring.test.ts`；更新 `libraryEmptyState.render.test.tsx`、`closedTabsWiring.test.ts`（移除旧「不列最近」断言）。定向：本地 Markdown + 主进程相关 **24 文件 / 486 项**；知识库 **49 文件 / 348 项**。
- **验证**：renderer / electron tsc 0；`git diff --check` 通过；`node scripts/ui-metrics.mjs` 退出 0；`cssLayers.test.ts` 3 项通过；全量 Vitest / build / bundle / arch / core / mobileui / layer-baseline 见 HANDOFF §1（本批最终）。
- **风险 / 边界**：① 顶栏标题余量约 3px（见上）；② 拖入 >50 只取前 50；同批重复路径去重；混合拖入以 md 优先；拖到页签条等壳层区只防导航不打开；③ 编辑器内图片拖放依赖 Crepe 子层 `defaultPrevented` 让路（真实图片拖放需目检）；④ 知识库启动恢复多标签只记录活动标签；⑤ 历史打开根行悬停「打开文件」动作保留，如只保留顶栏入口可一行删除；⑥ 改动未提交。

## 5.111 261231 第五轮：代码块 Lakex 浅色 / `/` 斜杠菜单对齐 + 面板 / 图片直选 / 图标与拖拽；历史仅本地

- **用户反馈（261231 第五轮）**：「1、md代码块好像有点问题，可以模仿lakex的样式来做。2、md的斜杠/命令，也对齐+号的样式。3、添加图片或者附件直接打开文件系统，流程类似lakex就行。4、图标操作接入lakex的样式也，拖拽等。5、多Agent协同工作，或者使用团队模式。6、补充一点，历史记录不用跨端啊，仅本地。」
- **① 代码块 Lakex 浅色样式**：新增 `src/features/localMarkdown/localCodeBlockTheme.ts`（CodeMirror 浅色视窗主题：透明底 / 等宽 500 14px 1.5 / 行号 `--lake-text-4` / 浅色选区·当前行·搜索面板 / 隐藏 fold gutter；复用 `theme.ts` 的 `localMarkdownHighlighting`（`--syn-*`）+ 代码补充 highlighter；无 oneDark、无颜色字面量）与 `src/features/localMarkdown/localMarkdownCodeBlock.css`（浅色卡片 0.5px 边 / 6px 圆角；**38px 头部**：左语言、右「复制」含图标+文字常显；浅色代码区；占位同规格；语言弹层 Lakex 浅色菜单/搜索框 240px 宽 / 400px 限高 / 36px 行；全部限定 `.mdstudio-wysiwyg .milkdown .milkdown-code-block`；零 `!important` / 零颜色·字号字面量 / 零装饰性过渡）。接入 `LocalMarkdownEditor.tsx`：`import "./localMarkdownCodeBlock.css"`、`import { localCodeBlockTheme }`、`featureConfigs[Crepe.Feature.CodeMirror] = { theme: localCodeBlockTheme }`（**不传 `languages`**，保留 Crepe 默认 143 语言；覆盖 `theme` 即替换默认 oneDark）。对照 Lakex：`vendor/lakex-doc-react/src/assets/lakex-doc.css` 的 `.ne-codeblock` / `.codeblock-menu`（38px 头部、浅灰底、细下边）/ `.ne-codeblock-copy`；Lakex 浅色默认实为 `default`（Github Light 为 Pro）；本地取 Github Light 白底 + default 浅灰头，采用 viewer 口径常显（Lakex 编辑态聚焦后才出现控件）。新增 `localCodeBlock.style.test.ts` 4 项护栏。复制成功反馈：Crepe `CodeMirror.onCopy` → `LocalMarkdownEditor.onCopyCode` → Workspace `showActionNotice("已复制代码")`（2.2s 状态横幅；Lakex viewer「复制成功」同口径；不改变复制内容）。
- **② `/` 斜杠菜单对齐 `+` 面板**：新增 `localSlashPlugin.ts`（`handleTextInput` 在顶层空正文/标题输入 `/` 时直接消费、不写文档不进撤销；`appendTransaction` 对 IME/粘贴已落空块的 `/` 兜底删除，`addToHistory=false`；非空块 / 列表 / 引用 / 代码块 / 表格 / Callout 内不触发）与 `LocalMarkdownSlashMenu.tsx`（复用 `LocalMarkdownInsertPanel` 的 Lakex SearchCardMenu；顶部 **12 个 Lakex 线性图标**：正文、H1–H6、无序/有序/待办、链接、行内代码；分组 基础（图片/表格）/ 布局和样式（引用/分割线/高亮块›）/ 程序员（代码块/公式）/ 文档（文档属性）；中文/拼音/英文/Lakex 旧助记搜索、最近使用（与 `+` 共用存储）、↑↓/Enter/Esc、点外关闭、**无结果保留空态「暂无匹配的搜索结果」不关闭**）。`LocalMarkdownEditor.tsx` 停用 Crepe 默认 slash：`Crepe.Feature.BlockEdit` 的 `textGroup/listGroup/advancedGroup/componentGroup` 置 `null` + 空 `renderMenu`（Crepe 的 SlashProvider 仍监听但分组为 0 自动 hide；CSS 兜底隐藏 `.milkdown-slash-menu`）。`insertMenuData.ts` 新增 `LAKEX_SLASH_QUICK_ITEMS` / `LAKEX_SLASH_GROUPS` / `LAKEX_SLASH_ITEM_BY_KEY` / `searchLakexSlashItems`；`editorToolbar.ts` 新增 `paragraph` / `heading1`–`heading6` / `frontmatter` 命令；`+` 面板仍只有原 7 项、不显示图标行。选中：文本/标题/列表/引用/代码/公式/行内代码/链接改当前块或设当前 mark；图片/表格/分割线/高亮块/文档属性替换当前块；不残留 `/`。
- **③ 图片直选（系统文件选择器；不新增 IPC）**：新增 `localImageInsert.ts`：`pickLocalMarkdownImageFiles()` 临时隐藏 `<input type=file accept="image/*" multiple>` 直接弹系统选择器（`cancel` 事件 + window focus 兜底，取消 resolve `[]`，用完移除）；`pickAndInsertLocalImages` 逐个既有 `importImage → local_md_import_asset` 落 `assets/<笔记名>/`，一次事务按序插入 image-block（`src` / `alt:null` / `caption:""` / `ratio:1`）。空块替换、非空块 /「在下方添加」插到后面、末尾无文字块补空段落；取消无变化；失败跳过、保留既有「插入图片失败：…」横幅、不插空占位；多选 / 部分失败保留成功项。`+` 面板图片项说明同步改为「从本机选择图片或粘贴截图」。入口 picker-first：`LocalMarkdownToolbar.tsx`（`+` 面板 `onPickImages`）、`LocalMarkdownSlashMenu.tsx`（replace 当前空块）、`LocalMarkdownBlockHandle.tsx`（块菜单：空块 replace / 非空与在下方添加 below）；`LocalMarkdownEditor.tsx` 以 `pickImages(target)` 接线。粘贴 / 拖入仍走原 `ImageBlock.onUpload → importImage`。**非图片附件不做**（本地 Markdown 只有图片资产模型；Lakex 附件卡无对应落盘结构，需单独立项）。
- **④ 图标与拖拽 Lakex 化**：斜杠菜单改 Lakex SearchCardMenu + Lakex 图标；Crepe ImageBlock 的图片占位/上传/说明/确认图标换 Lakex 图标（`blockImageIcon`/`inlineImageIcon` = `editor-image`、`blockCaptionIcon` = `editor-paragraph`、确认 = `check`），占位表面 / 上传按钮 / 说明输入用 `--lake-*`；块句柄 / 块菜单保持既有 Lakex 图标与样式；**保留** Milkdown `plugin-block` 拖拽重排与 `.crepe-drop-cursor` 落点线，**不重写拖拽**（未做 Lakex 克隆 ghost / 48px 自动滚动）；未做 Lakex 图片旋转 / 裁剪 / 链接 / 样式工具条。
- **⑤ 历史仅本地核对**：`历史打开` 只存 `userData/local-markdown.json`；F6 recent 只存 `lakex.localMarkdown.recent`；知识库最近打开只存 `lakex-local-notes-v3.library-recent`；三者均无 DB / S3 / 便携包 / 搜索索引 / 同步路径；本轮未改知识库或历史存储，不新增版本历史 / 快照。
- **⑥ 团队协作**：impl-codeblock（task-20，代码块）、impl-local（task-21，斜杠 / 图片 / 图标拖拽 / 历史）、lakex-ref（task-22，Lakex 源码与验收对照；报告 `/tmp/lakex-ref-report.md`，一次性产物未入库）+ lead 集成 / 实机 / 文档。
- **测试**：新增 `localCodeBlock.style.test.ts`（4）、`slashMenu.render.test.tsx`（9）、`localImageInsert.test.ts`（9）；更新 `insertMenuData.test.ts`（9）、`insertPanel.render.test.tsx`（8）、`blockHandle.render.test.tsx`（9）、`editorToolbar.render.test.tsx`（23）等。`npx vitest run src/features/localMarkdown` = **21 文件 / 406 项全过**（含新增「复制成功轻提示」1 项）；定向含 `electron/localMarkdownService.test.ts`、`src/desktop/localFilesSpaceWiring.test.ts`、`electron/ipc/argValidation.test.ts`、`electron/ipc/ipcChannelParity.test.ts` = **25 文件 / 481 项全过**。
- **验证**：renderer / electron tsc 0；`node scripts/ui-metrics.mjs` 退出 0；`git diff --check` 通过；`npx vite build` exit 0；`npm run check:bundle` exit 0（app-js **256,544 / 307,200B**、app-css 312,656 / 2,000,000B、drawnix-js 302,864 / 1,400,000B；`check-arch` 桌面首屏 **569,848 / 592,000B**（余 22,152B；entry-js 256,544 / css 312,656 / preload 648）、移动首屏 **339,124 / 340,000B**（余 876B）、import 违规 0）；`scanCssDeclarations(localMarkdown.css)` = `{ decls: 1120, dupGroups: 5 }`（第四轮 1094 / 5），新增 `localMarkdownCodeBlock.css`（不在 `cssLayers.test.ts` 层围栏清单，`layer-baseline --check` 100 文件通过）；`shell.css` 390 不变；IPC 仍 **229**（无新增）。隔离 Electron CDP（独立 `LAKE_USER_DATA` / asset 19941 / web 19951 / CDP 9223）：`/` 面板 12 图标 + 分组 + 搜索框聚焦、无 `/` 残留、Crepe 默认菜单隐藏；`bt2`→H2、`wxlb`→无序列表、`yy`→引用、`fgx`→分割线、`bg`→3×3 表格、`dmk`→代码块、`gs`→公式块、`高亮块`→Callout、`文档属性`→frontmatter，落盘正确；无匹配保留空态；图片多选经 `Page.fileChooserOpened` 拦截 + `DOM.setFileInputFiles` → `assets/another/pick-a.png`、`pick-b.png` 落盘并按序插入、无空占位；取消无插入；坏文件横幅且不插入。lead dev 9222 实测代码块：卡片白底 0.5px 边 / 6px 圆角、头部 38px、语言 14px 500 常显、复制 24px 常显、代码区 `.cm-scroller` JetBrains Mono 500 14px / 21px、行号 `rgb(143,151,165)`、关键色 `rgb(51,73,127)`（`--syn-keyword`）、无 oneDark 深底（截图 `../lakex-toolbar-review/r5-codeblock-light.png`）；用户 9222 实例在验证期间被用户关闭（未留测试状态）。**按用户「抓紧时间，不用跑全量测试」：全量 Vitest / 移动端未跑；`check:bundle` 已跑并过**。
- **风险 / 边界**：① 真实系统文件选择器窗口 / 取消按钮未实机点选（CDP 拦截 + cancel 事件模拟；单测覆盖）；真实图片拖拽/粘贴与块菜单 picker 未重新实机点验（路径未改，渲染测试覆盖）；② `/` 仅顶层空正文/标题触发，列表/引用/代码块/表格/Callout 内按普通字符插入；③ 无匹配保留空态（对齐 `+` 面板；Crepe 原行为是关闭）；④ 块拖拽未重写：无 Lakex 克隆 ghost / 自动滚动；图片占位仍为 Crepe ImageBlock 结构（仅图标 / 表面 Lakex 化）；图片工具条、非图片附件不在范围；⑤ 代码块复制文案仍「复制」（Crepe locale；Lakex viewer 为「复制代码」）、无复制成功 toast；初始语言标签显示围栏原文别名（如 `javascript` 小写）；⑥ `localMarkdownCodeBlock.css` 为新 CSS 文件（不在层围栏清单）；⑦ 改动未提交；合并前需补跑全量 Vitest / build 已过 / check:bundle。
