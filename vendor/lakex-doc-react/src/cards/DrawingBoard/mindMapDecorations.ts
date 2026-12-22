/**
 * 画板思维导图的自定义标记渲染（DOM → SVG）。
 *
 * - 数据：element.data.mindMarkers（见 mindMapMenuModel.ts）。
 * - 落点：直接 append 到 plait 的 element g 里（SVG 坐标/缩放/平移自动跟着画布走）。
 * - 颜色/图形不依赖 React，不进 plait 内部状态，选择/拖拽/导出截图不干扰。
 * - 根节点 underline 形状：plait 的 underline 语义是「沿分支的下划线」，根没有入边，
 *   于是把根形状镜像到宿主 data-root-shape，由 CSS 给根文字补一条下划线。
 */
import { PlaitBoard, PlaitElement } from "@plait/core";
import { getRectangleByElement, getTopicRectangleByElement, PlaitMind } from "@plait/mind";
import type { MindElement } from "@plait/mind";
import {
  MIND_FLAG_COLORS,
  MIND_PRIORITY_COLORS,
  MIND_PROGRESS_RATIOS,
  readMindMarkers,
} from "./mindMapMenuModel";

const SVG_NS = "http://www.w3.org/2000/svg";
export const MIND_MARKER_LAYER_CLASS = "lakex-mind-markers";
/** 标记被点击 → 悬浮条弹「同类型 1-7 + 删除」的更换条。 */
export const MIND_MARKER_CLICK_EVENT = "lakex:mind-marker-click";

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

/** 优先级：圆底 + 白色数字（和云端语雀的 1–7 色顺序一致）。 */
function drawPriorityMarker(value: number): SVGGElement {
  const group = svgEl("g", {
    class: "lakex-mind-marker lakex-mind-marker--priority",
    "data-mind-marker": "priority",
    "data-value": value,
  });
  group.append(svgEl("circle", { cx: 8, cy: 8, r: 8, fill: MIND_PRIORITY_COLORS[value] ?? "#8a929c" }));
  const text = svgEl("text", {
    x: 8,
    y: 8.2,
    "text-anchor": "middle",
    "dominant-baseline": "central",
    "font-size": 10.5,
    "font-weight": 700,
    fill: "#ffffff",
  });
  text.textContent = String(value);
  group.append(text);
  return group;
}

/** 进度：1 = 灰色时钟，2–6 = 绿环进度，7 = 绿底白勾。 */
function drawProgressMarker(value: number): SVGGElement {
  const group = svgEl("g", {
    class: "lakex-mind-marker lakex-mind-marker--progress",
    "data-mind-marker": "progress",
    "data-value": value,
  });
  if (value <= 1) {
    group.append(svgEl("circle", { cx: 8, cy: 8, r: 8, fill: "#989fa8" }));
    group.append(
      svgEl("path", {
        d: "M8 4.6 V8 L10.6 9.6",
        fill: "none",
        stroke: "#ffffff",
        "stroke-width": 1.5,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
    );
    return group;
  }
  if (value >= 7) {
    group.append(svgEl("circle", { cx: 8, cy: 8, r: 8, fill: "#1fa55e" }));
    group.append(
      svgEl("path", {
        d: "M4.6 8.3 L7.1 10.7 L11.5 5.8",
        fill: "none",
        stroke: "#ffffff",
        "stroke-width": 1.8,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
    );
    return group;
  }
  const ratio = MIND_PROGRESS_RATIOS[value - 1] ?? 0.5;
  group.append(
    svgEl("circle", { cx: 8, cy: 8, r: 6.4, fill: "none", stroke: "#cfd5dc", "stroke-width": 2.4 }),
  );
  group.append(
    svgEl("circle", {
      cx: 8,
      cy: 8,
      r: 6.4,
      fill: "none",
      stroke: "#1fa55e",
      "stroke-width": 2.4,
      "stroke-linecap": "round",
      "pathLength": 100,
      "stroke-dasharray": `${Math.round(ratio * 100)} 100`,
      transform: "rotate(-90 8 8)",
    }),
  );
  return group;
}

/** 旗帜：色底 + 白色小旗。 */
function drawFlagMarker(value: number): SVGGElement {
  const group = svgEl("g", {
    class: "lakex-mind-marker lakex-mind-marker--flag",
    "data-mind-marker": "flag",
    "data-value": value,
  });
  group.append(svgEl("circle", { cx: 8, cy: 8, r: 8, fill: MIND_FLAG_COLORS[value] ?? "#8a929c" }));
  group.append(
    svgEl("path", {
      d: "M5.1 4.2 V11.8 M5.1 4.4 C6.7 3.2 8.1 5.2 10.7 4.1 V8.2 C8.1 9.3 6.7 7.3 5.1 8.5",
      fill: "none",
      stroke: "#ffffff",
      "stroke-width": 1.35,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    }),
  );
  return group;
}

function drawMarker(value: number, kind: "priority" | "progress" | "flag"): SVGGElement {
  if (kind === "priority") return drawPriorityMarker(value);
  if (kind === "progress") return drawProgressMarker(value);
  return drawFlagMarker(value);
}

/**
 * 给一个导图节点画一排标记（优先级 → 进度 → 旗帜）：**放在正文文字前面**（类似表情），
 * 垂直居中于文字框；点标记本身会抛 MIND_MARKER_CLICK_EVENT 让悬浮条弹更换条。
 */
function drawMindMarkersForElement(board: PlaitBoard, element: MindElement): SVGGElement | null {
  const markers = readMindMarkers(element);
  const ordered = (["priority", "progress", "flag"] as const)
    .map((kind) => ({ kind, value: markers[kind] }))
    .filter((item): item is { kind: "priority" | "progress" | "flag"; value: number } => item.value !== undefined);
  if (!ordered.length) return null;
  let nodeRect: { x: number; y: number; width: number; height: number };
  try {
    nodeRect = getRectangleByElement(board as never, element);
  } catch {
    return null;
  }
  let topicRect = nodeRect;
  try {
    topicRect = getTopicRectangleByElement(board as never, nodeRect as never, element);
  } catch {
    // 拿不到文字框时退回节点框（旧版/理论上）
  }
  // 文字前左边距（plait 的 textLeftSpace）：空间往往只有 ~18px。一个标记放 16px 圆；
  // 多个类型纵向排成一列（同一 marker stack），不再横向铺开盖住文字。
  const gapLeft = Math.max(0, topicRect.x - nodeRect.x - 2);
  let size = Math.min(16, Math.max(10, gapLeft - 1));
  const gap = 1;
  const column = ordered.length > 1;
  if (column) {
    const maxH = Math.max(12, nodeRect.height - 2);
    const fit = Math.floor((maxH - (ordered.length - 1) * gap) / ordered.length);
    size = Math.max(10, Math.min(size, fit));
  }
  const startX = topicRect.x - size - 2;
  const totalH = column ? ordered.length * size + (ordered.length - 1) * gap : size;
  const startY = Math.max(nodeRect.y + 1, topicRect.y + (topicRect.height - totalH) / 2);
  const layer = svgEl("g", {
    class: MIND_MARKER_LAYER_CLASS,
    "data-lakex-mind-markers": "true",
    transform: `translate(${startX} ${startY})`,
    style: "cursor:pointer",
  });
  ordered.forEach((item, index) => {
    const marker = drawMarker(item.value, item.kind);
    marker.setAttribute("transform", column ? `translate(0 ${index * (size + gap)})` : "translate(0 0)");
    const title = svgEl("title");
    title.textContent = `${item.kind}:${item.value}`;
    marker.append(title);
    layer.append(marker);
  });
  layer.addEventListener("pointerdown", (event) => event.stopPropagation());
  layer.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const hit = (event.target as Element | null)?.closest?.("[data-mind-marker]") as Element | null;
    if (!hit) return;
    const kind = hit.getAttribute("data-mind-marker") as "priority" | "progress" | "flag" | null;
    const value = Number(hit.getAttribute("data-value"));
    if (!kind || !Number.isFinite(value)) return;
    window.dispatchEvent(new CustomEvent(MIND_MARKER_CLICK_EVENT, {
      detail: { board, element, kind, value, rect: hit.getBoundingClientRect() },
    }));
  });
  return layer;
}

function walkMindElements(elements: unknown[], visit: (element: MindElement) => void): void {
  for (const raw of elements) {
    const element = raw as MindElement;
    if (!element || typeof element !== "object") continue;
    visit(element);
    if (Array.isArray((element as { children?: unknown[] }).children)) {
      walkMindElements(element.children as unknown[], visit);
    }
  }
}

/**
 * 全量重画（幂等）。调用点在 DrawnixBoardCore 的 board/scene effect（rAF 后），
 * 每次 scene 变化都会跑到；标记只占少数节点，成本可忽略。
 */
export function syncMindMapDecorations(board: PlaitBoard, rootEl: HTMLElement | null): void {
  if (rootEl) {
    const hasUnderlineRoot = (board.children as unknown[]).some(
      (raw) => PlaitMind.isMind(raw) && (raw as { shape?: string }).shape === "underline",
    );
    if (hasUnderlineRoot) rootEl.dataset.rootShape = "underline";
    else delete rootEl.dataset.rootShape;
  }
  walkMindElements(board.children as unknown[], (element) => {
    let g: SVGGElement;
    try {
      g = PlaitElement.getElementG(element as never) as SVGGElement;
    } catch {
      return;
    }
    const existing = g.querySelector(`:scope > .${MIND_MARKER_LAYER_CLASS}`) as SVGGElement | null;
    const markers = readMindMarkers(element);
    const markerSignature = JSON.stringify(markers);
    let rect: { x: number; y: number; width: number; height: number } | null = null;
    try {
      rect = getRectangleByElement(board as never, element);
    } catch {
      rect = null;
    }
    const signature = markerSignature + "|" + (rect ? [rect.x, rect.y, rect.width, rect.height].join(",") : "");
    // 幂等：同一份数据 + 同样的几何 ⇒ 不碰 DOM。观察器回调它自己就不会再触发死循环。
    if (existing && existing.dataset.lakexMindSign === signature) return;
    if (existing) existing.remove();
    if (!Object.keys(markers).length) return;
    const layer = drawMindMarkersForElement(board, element);
    if (!layer) return;
    layer.dataset.lakexMindSign = signature;
    g.appendChild(layer);
  });
}

/**
 * 在 board 的 host SVG 上观察 DOM 变化，防止 plait 重绘（文本编辑 / 布局重排）把标记层冲掉。
 * 每个 DrawnixBoardCore 实例各装一条（页面上可能同时有多个画板）；sync 幂等，所以观察器
 * 自己触发的“补标记”不会反复重画（签名相同就跳过）。
 */
export function observeMindMapDecorations(board: PlaitBoard, rootEl: HTMLElement): () => void {
  const host = PlaitBoard.getElementHost(board) as unknown as Node;
  let queued = false;
  let frame = 0;
  const schedule = () => {
    if (queued) return;
    queued = true;
    frame = window.requestAnimationFrame(() => {
      queued = false;
      syncMindMapDecorations(board, rootEl);
    });
  };
  const observer = new MutationObserver(schedule);
  observer.observe(host, { childList: true, subtree: true });
  schedule();
  return () => {
    observer.disconnect();
    if (frame) window.cancelAnimationFrame(frame);
  };
}