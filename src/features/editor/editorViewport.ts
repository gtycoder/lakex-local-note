import { escapeId } from "../../lib/cssEscape";

/**
 * 编辑器「视口」域（261028 DT-14）：滚动记忆 + 全局搜索命中定位。
 *
 * 为什么独立成模块：这两件事原本住在 1114 行的 `EditorTab.tsx` 里，被 App /
 * useTabLifecycle / useNoteLifecycle 反向 import —— 只想用两个小函数，却把整个组件模块
 * （连同 lakeRuntime 依赖面）拖进依赖图。现在归到「编辑器视口」域：**不依赖 React、不依赖
 * lakeRuntime**，只碰内存 Map 与已渲染的 DOM，可单独跑 jsdom 用例。
 */

/** 宿主对应的内核实例（只用于全局搜索的模型定位；不引 lakeRuntime，保持本模块轻依赖）。 */
type SearchLocateEditor = {
  getDocument?: (format: "text/plain" | "text/markdown" | "text/lake") => unknown;
  execCommand?: (name: string, ...args: unknown[]) => unknown;
  renderer?: { scrollByNodeId?: (id: string) => unknown };
};
const editorByHost = new WeakMap<HTMLElement, SearchLocateEditor>();

/** 261225：虚拟渲染下 global-search 的 DOM 扫描只能看到视口块 ⇒ 需要找内核 model 里的命中块。
 *  EditorTab 建好/销毁实例时在这里登记（host 按 noteId 唯一）。 */
export function rememberEditorForViewport(host: HTMLElement, editor: SearchLocateEditor | null): void {
  if (editor) editorByHost.set(host, editor);
  else editorByHost.delete(host);
}

/** 跨 remount（外部刷新/冲突重载）保留滚动位置；仅内存态，关闭应用后不保留。 */
const scrollMemory = new Map<string, number>();

/** 记录某文档的滚动位置（tab 的滚动监听每次滚动都会调用）。 */
export function rememberEditorScroll(noteId: string, top: number): void {
  scrollMemory.set(noteId, top);
}

/** 读取滚动记忆：没有记录 = undefined（调用方自行决定回退，别把 0 当「没记过」）。 */
export function readEditorScroll(noteId: string): number | undefined {
  return scrollMemory.get(noteId);
}

/** tab 关闭/淘汰时清理滚动记忆条目，防长会话缓慢累积（remount 不受影响）。 */
export function clearScrollMemory(noteId: string): void {
  scrollMemory.delete(noteId);
}

/**
 * 定位全局搜索命中（不改 Lake 编辑器 API）：
 * 高亮全部命中块（上限 200）、长词优先、滚动到第一个命中。
 *
 * 只认 `.lake-editor-tab[data-note-id]` 宿主：分屏/keep-alive 下同时存在多个编辑器，
 * 按 noteId 精确定位才不会把别的文档滚走。
 */
function modelSearchBlockId(host: HTMLElement, terms: string[]): string | null {
  const editor = editorByHost.get(host);
  if (!editor || typeof editor.getDocument !== "function") return null;
  let html: unknown;
  try { html = editor.getDocument("text/lake"); } catch { return null; }
  if (typeof html !== "string" || !html) return null;
  let doc: Document;
  try { doc = new DOMParser().parseFromString(html, "text/html"); } catch { return null; }
  const walker = doc.createTreeWalker(doc.body ?? doc, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const value = node.nodeValue ?? "";
    if (!value) continue;
    const lower = value.toLocaleLowerCase();
    if (!terms.some((term) => lower.includes(term))) continue;
    const block = node.parentElement?.closest<HTMLElement>("[data-node-id], .ne-p, .ne-h, .ne-block, h1, h2, h3, h4, h5, h6, p, pre, blockquote, table, li");
    const id = block?.id || block?.getAttribute("data-lake-id") || "";
    if (id) return id;
  }
  return null;
}

export function locateEditorSearchHit(noteId: string, query: string): boolean {
  const host = document.querySelector<HTMLElement>(`.lake-editor-tab[data-note-id="${escapeId(noteId)}"]`);
  if (!host || !query.trim()) return false;
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length);
  if (terms.length === 0) return false;
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const blocks: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();
  const MAX_BLOCKS = 200;
  let node: Text | null = null;
  while ((node = walker.nextNode() as Text | null)) {
    const value = node.nodeValue ?? "";
    if (!value) continue;
    const lower = value.toLocaleLowerCase();
    if (!terms.some((term) => lower.includes(term))) continue;
    const block = node.parentElement?.closest<HTMLElement>("[data-node-id], .ne-p, .ne-h, .ne-block, p, h1, h2, h3, h4, h5, h6") ?? node.parentElement;
    if (!block || seen.has(block)) continue;
    seen.add(block);
    blocks.push(block);
    block.classList.add("lake-search-hit-target");
    if (blocks.length >= MAX_BLOCKS) break;
  }
  if (blocks.length === 0) {
    // 261225：虚拟渲染下只有视口块在 DOM ⇒ 原来直接 false，全局搜索点结果若命中在文末就完全没反应。
    // 改从内核 model (`getDocument("text/lake")`) 找第一个含词的块 id，并 scrollByNodeId 让它进入
    // 虚拟窗口；本函数返回 false 让 useTabLifecycle 的 120ms 重试再扫 DOM → 块出现后走上面同一条高亮。
    const blockId = modelSearchBlockId(host, terms);
    if (blockId) {
      try { editorByHost.get(host)?.execCommand?.("headingUnfold", blockId); } catch { /* 折叠标题能展开就展开 */ }
      try { editorByHost.get(host)?.renderer?.scrollByNodeId?.(blockId); } catch { /* 没有 renderer 的实例走 DOM 路径 */ }
    }
    return false;
  }
  blocks[0].scrollIntoView({ block: "center", behavior: "smooth" });
  window.setTimeout(() => { for (const block of blocks) block.classList.remove("lake-search-hit-target"); }, 1800);
  return true;
}