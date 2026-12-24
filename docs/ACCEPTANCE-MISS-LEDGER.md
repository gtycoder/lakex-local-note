# 验收漏检台账（Acceptance Miss Ledger）

> 借鉴 Aexus-Reader 的 `Docs/ACCEPTANCE_MISS_LEDGER.md`（261224）。
> **规则**：
> 1. 每次发布 / 每批动效与交互验收前，必须先完整读本台账，逐条执行「强制验收」；
> 2. 任何**用户实际报告**的漏检，必须新增一条（来源、为什么漏检、强制验收、护栏）；
> 3. 同类问题第二次出现 ⇒ 必须升级为自动化测试/门禁，不能只留提示；
> 4. 只有真实采样/截图/行为断言通过才能写「通过」，别只凭源码猜。
>
> 本台账只写**真实发现**的漏检，不是 idea backlog；修复已进 `docs/HANDOFF.md`。

## A-01 · 移动端撤销后跳回文档顶部（261224）

- **现象**：移动端编辑一段长文、滚到中段，点工具栏「撤销」→ 内容回到顶部，阅读位置丢失。
- **为什么漏检**：当时只用桌面滚动盒 `.ne-editor-wrap` 的单测/想象验证；移动端真正的滚动容器是
  `.doc-pane.active .mobile-doc-body`（实测 scrollHeight≈1212 / clientHeight≈782）。测试没在
  手机真实滚动容器上做「滚→改→撤」。另外只看撤销完成后的内容，没检查滚动几何和中间帧。
- **强制验收**：412×842 真机/模拟器，打开长文档 → 滚到中段（`scrollTop > 0`）→ 输入或编辑 →
  点工具栏撤销 → ① scrollTop 必须回到原值（±2px）；② 视口内同一阅读行/锚点没换；③ 撤销后
  现场无额外 `document.getAnimations()` running 残留；④ 再测 redo。
- **护栏**：`useSnapshotUndo.ts` 先找 `.doc-pane.active .mobile-doc-body`；`scrollAnchor.ts` 以
  视口 40% 线块 id+比例纠正重排；`snapshotUndoModel.test.ts` source guard。

## A-02 · 长代码块/画板横滑误拉大纲或目录（261224）

- **现象**：在移动端文档长代码行里左右滑看代码时，同时拉出大纲/目录抽屉。
- **为什么漏检**：只测了普通正文页的「拖边缘开抽屉」，没扫**自身可横向滚动**的块
  （CodeMirror `.cm-scroller` 实测 scrollWidth 2068 / clientWidth 367；画板 `data-prevent-swipe`）。
  手势判断的 `HSCROLL_CONTENT` 排除了旧的不完整列表；`allowFrom` 又在文档编辑态把
  `data-prevent-swipe` 豁免了。
- **强制验收**：在移动端文档分别放长代码块、画板，以及普通空白正文：
  ① 在可横滚块内从中间横向拖 ≥40px → 只横向滚内容，`.side-panel--left.on` / `.side-panel--right.on` 必须不出现；
  ② 在普通正文横滑 → 正常开对应抽屉；③ 纵向滚动仍正常、没有手势抢持。
- **护栏**：`usePanelDrag` 的 `data-prevent-swipe` HARD_EXCLUDE 先于 allowFrom；相关单测与实机手势。

## A-03 · 浮层退场时位置跳回视口外（261224）

- **现象**：工作区菜单按 Esc 退场，表面从 [84,35] 跳到 [0,820]（视口外），150ms 的退场动画在
  用户看不到的位置播放。
- **为什么漏检**：只看「打开前/关闭后」两张静帧，没采 30–150ms 的**中间帧 rect** 与
  `document.getAnimations()` 的 target；所以「关闭成功」掩盖了退场 target 离屏。
- **强制验收**：打开菜单 → Esc → 在 30ms 采 `getAnimations` 的 target rect 必须在原位置附近
  （`inView` 为真，不能是视口外）；150ms 后 running=0；再重复一次减少 motion。
- **护栏**：Overlay 的 lastSurfaceStyleRef 在 leaving 相位续用定位；`OverlayExit.render.test.tsx`
  「退场相位保留最近一次的定位 style」。

---

**新增条目模板**
```
## A-XX · <一句话现象>（YYYYMMDD）
- 现象：
- 为什么漏检：
- 强制验收（可执行步骤 + 数值断言）：
- 护栏：
```
