/**
 * 文档标题宿主落位（261214 用户点单：标题要在**文档里、工具栏下方**，与语雀一致）。
 *
 * 内核挂载时会 `innerHTML = ''` 清空挂载点（lakex.js 38466），所以标题不能由 React 直接渲染在
 * 挂载点内部；做法 = 在**内核正文列**（`.ne-editor-wrap-content`，滚动容器 `.ne-editor-wrap` 的子节点，
 * 滚动锚点/虚拟渲染都以 wrap 为基准，见 kernelConfig.resolveScrollNode）里插一个宿主 div 作为
 * **第一个子节点**：
 *   - 内核工具栏在 `.ne-editor-body` 之外（`.ne-ui` 层）⇒ 标题天然落在工具栏之下、正文之上；
 *   - 正文列已带「居中/限宽/让位大纲」的几何 ⇒ 标题与正文左内距（56px）自然对齐（实测：wrap 1018px
 *     宽时正文列 left=665，挂在 wrap 上会偏到最左，挂在正文列里才对）。
 *
 * 重建语义：卡片变更后内核可能重建 `.ne-editor-wrap`（EditorTab 已有同类观测）⇒ 调用方每次重建
 * 都要重新落位。本函数**幂等**（已在正确位置时不动 DOM），所以宿主元素可以长期复用、React portal
 * 不必重新挂载。
 */
export function docTitleWrap(mount: HTMLElement): HTMLElement | null {
  return mount.querySelector<HTMLElement>(".ne-editor-body .ne-editor-wrap-content")
    ?? mount.querySelector<HTMLElement>(".ne-editor-body .ne-editor-wrap");
}

/** 确保 `host` 是内核正文列的第一个子节点；找不到（锁定态 Viewer / 未挂载）返回 false。 */
export function ensureDocTitleHost(mount: HTMLElement, host: HTMLElement): boolean {
  const wrap = docTitleWrap(mount);
  if (!wrap) return false;
  if (host.parentElement !== wrap || wrap.firstElementChild !== host) wrap.prepend(host);
  return true;
}

/**
 * 标题框按 Enter 后把光标交给正文第一行：虚拟渲染下正文第一个顶层块可能是 ne-h1/ne-p；
 * 用 DOM 选区放到块首的文本节点，激活编辑根（内核按 selectionchange 同步模型选区）。
 */
export function focusFirstBodyLine(container: HTMLElement | null | undefined): boolean {
  const engine = container?.querySelector<HTMLElement>(".ne-engine");
  const block = engine?.firstElementChild as HTMLElement | null | undefined;
  if (!engine || !block) return false;
  const textWalker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let textNode: Node | null = null;
  while (textWalker.nextNode()) {
    if ((textWalker.currentNode.nodeValue ?? "").trim()) { textNode = textWalker.currentNode; break; }
  }
  const range = document.createRange();
  if (textNode) range.setStart(textNode, 0);
  else { range.selectNodeContents(block); range.collapse(true); }
  range.collapse(true);
  engine.focus();
  const selection = window.getSelection();
  if (!selection) return false;
  selection.removeAllRanges();
  selection.addRange(range);
  try { block.scrollIntoView?.({ block: "nearest" }); } catch { /* jsdom/测试环境可无 layout */ }
  return true;
}
