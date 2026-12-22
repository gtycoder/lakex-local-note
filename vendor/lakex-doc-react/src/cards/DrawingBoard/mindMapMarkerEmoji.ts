import type { PlaitBoard } from "@plait/core";
import type { EmojiProps } from "@plait/mind";
import {
  MIND_FLAG_COLORS,
  MIND_PRIORITY_COLORS,
  MIND_PROGRESS_RATIOS,
  mindMarkerAriaLabel,
  parseMindMarkerEmojiName,
  type MindMarkerKind,
} from "./mindMapMenuModel";
import { MIND_MARKER_CLICK_EVENT } from "./mindMapDecorations";

const SVG_NS = "http://www.w3.org/2000/svg";

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function prioritySvg(value: number): SVGElement {
  const g = el("g", { "data-mind-marker": "priority", "data-value": value });
  g.append(el("circle", { cx: 8, cy: 8, r: 8, fill: MIND_PRIORITY_COLORS[value] ?? "#8a929c" }));
  const text = el("text", { x: 8, y: 8.2, "text-anchor": "middle", "dominant-baseline": "central", "font-size": 10.5, "font-weight": 700, fill: "#fff" });
  text.textContent = String(value);
  g.append(text);
  return g;
}

function progressSvg(value: number): SVGElement {
  const g = el("g", { "data-mind-marker": "progress", "data-value": value });
  if (value <= 1) {
    g.append(el("circle", { cx: 8, cy: 8, r: 8, fill: "#989fa8" }));
    g.append(el("path", { d: "M8 4.6 V8 L10.6 9.6", fill: "none", stroke: "#fff", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    return g;
  }
  if (value >= 7) {
    g.append(el("circle", { cx: 8, cy: 8, r: 8, fill: "#1fa55e" }));
    g.append(el("path", { d: "M4.6 8.3 L7.1 10.7 L11.5 5.8", fill: "none", stroke: "#fff", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    return g;
  }
  const ratio = MIND_PROGRESS_RATIOS[value - 1] ?? 0.5;
  g.append(el("circle", { cx: 8, cy: 8, r: 6.4, fill: "none", stroke: "#cfd5dc", "stroke-width": 2.4 }));
  g.append(el("circle", { cx: 8, cy: 8, r: 6.4, fill: "none", stroke: "#1fa55e", "stroke-width": 2.4, "stroke-linecap": "round", pathLength: 100, "stroke-dasharray": `${Math.round(ratio * 100)} 100`, transform: "rotate(-90 8 8)" }));
  return g;
}

function flagSvg(value: number): SVGElement {
  const g = el("g", { "data-mind-marker": "flag", "data-value": value });
  g.append(el("circle", { cx: 8, cy: 8, r: 8, fill: MIND_FLAG_COLORS[value] ?? "#8a929c" }));
  g.append(el("path", { d: "M5.1 4.2 V11.8 M5.1 4.4 C6.7 3.2 8.1 5.2 10.7 4.1 V8.2 C8.1 9.3 6.7 7.3 5.1 8.5", fill: "none", stroke: "#fff", "stroke-width": 1.35, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  return g;
}

export function buildMindMarkerSvg(kind: MindMarkerKind, value: number): SVGSVGElement {
  const svg = el("svg", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": "true", focusable: "false" });
  svg.append(kind === "priority" ? prioritySvg(value) : kind === "progress" ? progressSvg(value) : flagSvg(value));
  return svg;
}

type EmojiRef = { destroy: () => void; update?: (props: EmojiProps) => void };

/**
 * 覆盖 board.renderEmoji：lakex 私有 name 的 emoji 画成我们的标记 SVG，其它 emoji 交回
 * Drawnix 原实现。因为走 plait 的 EmojiGenerator，NodeSpace 会自动给文字前留位、节点自动变宽，
 * 与语雀的内联图标行为一致。
 */
export function installMindMarkerEmojiRenderer(board: PlaitBoard): void {
  const anyBoard = board as PlaitBoard & {
    renderEmoji?: (container: Element | DocumentFragment, props: EmojiProps) => EmojiRef;
    __lakexMindMarkerEmojiInstalled?: boolean;
  };
  if (anyBoard.__lakexMindMarkerEmojiInstalled) return;
  const original = anyBoard.renderEmoji;
  anyBoard.__lakexMindMarkerEmojiInstalled = true;
  anyBoard.renderEmoji = (container, props) => {
    const parsed = parseMindMarkerEmojiName(props?.emojiItem?.name);
    if (!parsed) {
      if (original) return original.call(board, container, props);
      throw new Error("No implementation for renderEmoji method.");
    }
    const span = document.createElement("span");
    span.className = "lakex-mind-marker-emoji";
    span.dataset.mindMarker = parsed.kind;
    span.dataset.value = String(parsed.value);
    span.setAttribute("aria-label", mindMarkerAriaLabel(parsed.kind, parsed.value, true));
    span.style.display = "inline-flex";
    // 261222 B15：NodeSpace 按 props.fontSize 给每个 emoji 留槽（根20/子16）。
    // 原来 span 固定 16 → 根 20 槽有 4px 空余，且没有 gap，多个标记粘在一起、空余都堆到文字前（越加越多）。
    span.style.width = `${props.fontSize}px`;
    span.style.height = `${props.fontSize}px`;
    span.style.flex = `0 0 ${props.fontSize}px`;
    span.append(buildMindMarkerSvg(parsed.kind, parsed.value));
    const stop = (event: Event) => event.stopPropagation();
    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const rect = span.getBoundingClientRect();
      window.dispatchEvent(new CustomEvent(MIND_MARKER_CLICK_EVENT, {
        detail: { board, element: props.element, kind: parsed.kind, value: parsed.value, rect },
      }));
    };
    span.addEventListener("pointerdown", stop, true);
    span.addEventListener("click", onClick);
    container.appendChild(span);
    return {
      destroy: () => {
        span.removeEventListener("pointerdown", stop, true);
        span.removeEventListener("click", onClick);
        span.remove();
      },
    };
  };
}
