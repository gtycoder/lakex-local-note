/**
 * 小记空草稿 placeholder（261231 Q5）：与内核 placeholder 插件**同一套 DOM 契约**——
 * 在空段落节点上挂 `data-placeholder`，由内核样式 `.ne-engine [data-placeholder]::before` 画出。
 * 只写展示属性，不写正文、不改模型；有内容或出现卡片/媒体时摘掉。
 */
const BLOCK_SELECTOR = "ne-p, ne-h1, ne-h2, ne-h3, ne-h4, ne-h5, ne-h6, ne-uli-c, ne-oli-c, ne-tli-c";

export function syncQuickNotePlaceholder(host: HTMLElement, placeholder: string): void {
  const engine = host.querySelector<HTMLElement>(".ne-engine");
  if (!engine) return;
  const existing = Array.from(engine.querySelectorAll<HTMLElement>("[data-placeholder]"));
  const text = (engine.textContent ?? "").replace(/[\uFEFF\u200B-\u200D\s]/g, "");
  const hasMedia = !!engine.querySelector("ne-card, ne-image, ne-table-hole, img, video, audio, iframe");
  const block = text || hasMedia ? null : engine.querySelector<HTMLElement>(BLOCK_SELECTOR);
  if (!block) {
    for (const node of existing) node.removeAttribute("data-placeholder");
    return;
  }
  const target = block.firstElementChild instanceof HTMLElement ? block.firstElementChild : block;
  if (target.getAttribute("data-placeholder") !== placeholder) target.setAttribute("data-placeholder", placeholder);
  for (const node of existing) if (node !== target) node.removeAttribute("data-placeholder");
}
