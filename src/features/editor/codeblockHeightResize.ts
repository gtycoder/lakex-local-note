/**
 * 代码块高度拖拽（261225 用户点单：桌面/移动 × 编辑态都能拖，阅读态不能改）。
 *
 * 口径：
 * - 内核 codeblock editor UI 自带底部 resizer 把手（`getResizerConfig` → { min: 30 }，DOM 是
 *   `ne-card[data-card-name=codeblock] > ne-card-root > .ne-card-resizer`）；本模块接管它的
 *   pointer 事件，桌面鼠标与移动触屏共用同一套逻辑。内核自带的是 mousedown + HTML5 drag，触屏
 *   用不了，且会写 `cardData.__height`；这里不写 cardData。
 * - 高度写 `cm-scroller.style.height` + `max-height:none`（与内核 resizer 的目标一致）；
 *   只存设备本地 localStorage（noteId + cardId），**不进正文、不同步**；重开/切编辑态从本地重放。
 * - 阅读态（viewer）不装 pointer / 键盘监听（内核 viewer 也没有 getResizerConfig 把手）；
 *   但本模块仍会把本地记住的高度重放到阅读态 DOM（编辑过的样子在阅读时保持一致）。
 * - 默认高度 = 内核的 heightLimit（未设置过高度就不写任何 inline style）。
 */
import { writeLocalStorage } from "../../lib/localStorageSafe";

export const CODEBLOCK_HEIGHT_KEY_PREFIX = "lakex-local-notes-v3.codeblock-height.";
export const CODEBLOCK_HEIGHT_MIN = 30;

const CARD_SELECTOR = 'ne-card[data-card-name="codeblock"]';
const SCROLLER_SELECTOR = ".ne-codeblock .cm-scroller";
const RESIZER_TRIGGER_SELECTOR = ".ne-card-resizer-trigger";
const HEIGHT_ATTR = "data-lake-codeblock-height";

export type CodeblockHeightMap = Record<string, number>;

export function readCodeblockHeights(noteId: string): CodeblockHeightMap {
  try {
    const raw = localStorage.getItem(CODEBLOCK_HEIGHT_KEY_PREFIX + noteId);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!parsed || typeof parsed !== "object") return {};
    const out: CodeblockHeightMap = {};
    for (const [cardId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "number" || !Number.isFinite(value) || value < CODEBLOCK_HEIGHT_MIN) continue;
      out[cardId] = Math.round(value);
    }
    return out;
  } catch {
    return {};
  }
}

export function writeCodeblockHeight(noteId: string, cardId: string, height: number): boolean {
  if (!cardId || !Number.isFinite(height)) return false;
  const next = readCodeblockHeights(noteId);
  next[cardId] = Math.max(CODEBLOCK_HEIGHT_MIN, Math.round(height));
  return writeLocalStorage(CODEBLOCK_HEIGHT_KEY_PREFIX + noteId, JSON.stringify(next));
}

interface DragSession {
  cardEl: HTMLElement;
  cardId: string;
  scroller: HTMLElement;
  pointerId: number | undefined;
  startY: number;
  startHeight: number;
  currentHeight: number;
}

function clampHeight(value: number): number {
  return Math.max(CODEBLOCK_HEIGHT_MIN, Math.round(value));
}

/**
 * 挂到一次 createLakeDocument 的 host 上；interactive=true 仅编辑态（viewer 只重放已存高度）。
 * 返回清理函数（与其它挂载点一样通过 appendDisposeExtras 挂到内核实例的销毁链）。
 */
export function mountCodeblockHeightResize(host: HTMLElement, noteId: string, interactive: boolean): () => void {
  let disposed = false;
  let scanTimer: number | undefined;
  let heights = readCodeblockHeights(noteId);
  let session: DragSession | null = null;

  const applyHeight = (card: HTMLElement, height: number): void => {
    const scroller = card.querySelector<HTMLElement>(SCROLLER_SELECTOR);
    if (!scroller) return;
    const next = clampHeight(height);
    const px = `${next}px`;
    if (scroller.style.height !== px) scroller.style.height = px;
    // 未设置过高度时内核靠 .ne-codeblock-height-limit 给 max-height（默认高度）；一旦用户拖过，
    // 必须让 max-height 不封顶，才能拖得比默认上限更高（与内核 _completed 清 maxHeight 同义）。
    if (scroller.style.maxHeight !== "none") scroller.style.maxHeight = "none";
    if (card.getAttribute(HEIGHT_ATTR) !== String(next)) card.setAttribute(HEIGHT_ATTR, String(next));
  };

  const scan = (): void => {
    scanTimer = undefined;
    if (disposed) return;
    host.querySelectorAll<HTMLElement>(CARD_SELECTOR).forEach((card) => {
      if (session && session.cardEl === card) return;
      const cardId = card.id || card.getAttribute("data-lake-id") || "";
      const height = cardId ? heights[cardId] : undefined;
      if (typeof height === "number") applyHeight(card, height);
      if (!interactive) return;
      // touch-action 不继承：根与触发器都要设，否则触屏拖动会被浏览器判成滚动。
      card.querySelectorAll<HTMLElement>(".ne-card-resizer, .ne-card-resizer-trigger").forEach((el) => {
        if (el.style.touchAction !== "none") el.style.touchAction = "none";
      });
      // 移动端没有 mouseenter/mouseleave hover 舞台；“leave”会把 inline display 置 none ⇒ 这里保证可见
      // （不用 CSS !important：ui-metrics 的移动端 !important 只许降）。
      const resizer = card.querySelector<HTMLElement>(".ne-card-resizer");
      if (resizer && document.body.classList.contains("lake-mobile") && resizer.style.display === "none") {
        resizer.style.display = "block";
      }
      const trigger = card.querySelector<HTMLElement>(RESIZER_TRIGGER_SELECTOR);
      if (trigger) {
        trigger.setAttribute("role", "separator");
        trigger.setAttribute("aria-orientation", "horizontal");
        trigger.setAttribute("aria-label", "拖动调整代码块高度");
        // 移动端 usePanelDrag 对 [data-prevent-swipe] 硬排除；拖动时不让抽屉手势抢。
        trigger.setAttribute("data-prevent-swipe", "");
      }
    });
  };

  const schedule = (): void => {
    if (disposed || scanTimer !== undefined) return;
    scanTimer = window.setTimeout(scan, 0);
  };

  function detachDragListeners(): void {
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("pointercancel", onPointerUp, true);
    window.removeEventListener("blur", onWindowBlur);
  }

  function finishDrag(commit: boolean): void {
    const current = session;
    if (!current) return;
    session = null;
    detachDragListeners();
    if (commit) {
      applyHeight(current.cardEl, current.currentHeight);
      writeCodeblockHeight(noteId, current.cardId, current.currentHeight);
      heights = readCodeblockHeights(noteId);
    }
    schedule();
  }

  function onPointerMove(event: PointerEvent): void {
    const current = session;
    if (!current) return;
    if (current.pointerId !== undefined && event.pointerId !== undefined && event.pointerId !== current.pointerId) return;
    if (!current.cardEl.isConnected) { finishDrag(false); return; }
    event.preventDefault();
    event.stopPropagation();
    const next = clampHeight(current.startHeight + (event.clientY - current.startY));
    if (next === current.currentHeight) return;
    current.currentHeight = next;
    const scroller = current.scroller;
    scroller.style.height = `${next}px`;
    if (scroller.style.maxHeight !== "none") scroller.style.maxHeight = "none";
    current.cardEl.setAttribute(HEIGHT_ATTR, String(next));
  }

  function onPointerUp(event: PointerEvent): void {
    if (!session) return;
    event.preventDefault();
    event.stopPropagation();
    finishDrag(true);
  }

  function onWindowBlur(): void {
    finishDrag(true);
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (session) return;
    const target = event.target as Element | null;
    const trigger = target?.closest?.(RESIZER_TRIGGER_SELECTOR) as HTMLElement | null;
    if (!trigger) {
      // 移动端点代码块任意处即可把被 leave 隐藏的把手重新显示（不依赖 200ms hover 定时器）。
      if (document.body.classList.contains("lake-mobile")) {
        const card = target?.closest?.(CARD_SELECTOR) as HTMLElement | null;
        const resizer = card?.querySelector<HTMLElement>(".ne-card-resizer") ?? null;
        if (resizer && resizer.style.display === "none") resizer.style.display = "block";
      }
      return;
    }
    const cardEl = trigger.closest(CARD_SELECTOR) as HTMLElement | null;
    if (!cardEl) return;
    const scroller = cardEl.querySelector<HTMLElement>(SCROLLER_SELECTOR);
    if (!scroller) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const cardId = cardEl.id || cardEl.getAttribute("data-lake-id") || "";
    if (!cardId) return;
    event.preventDefault();
    event.stopPropagation();
    const startHeight = scroller.getBoundingClientRect().height;
    session = {
      cardEl, cardId, scroller,
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight,
      currentHeight: clampHeight(startHeight),
    };
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerUp, true);
    window.addEventListener("blur", onWindowBlur);
  };

  // 内核 codeblock 原生的 mousedown + HTML5 drag 也绑在同一个触发器上：用捕获阶段拦掉，
  // 否则桌面拖动会同时改 cardData.__height（那会把高度带进正文；本功能只要设备本地）。
  const onMouseDownCapture = (event: MouseEvent): void => {
    const target = event.target as Element | null;
    const trigger = target?.closest?.(RESIZER_TRIGGER_SELECTOR) as HTMLElement | null;
    if (!trigger || !trigger.closest(CARD_SELECTOR)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const onDragStartCapture = (event: DragEvent): void => {
    const target = event.target as Element | null;
    const trigger = target?.closest?.(RESIZER_TRIGGER_SELECTOR) as HTMLElement | null;
    if (!trigger || !trigger.closest(CARD_SELECTOR)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const observer = new MutationObserver(schedule);
  observer.observe(host, { childList: true, subtree: true });
  if (interactive) {
    host.addEventListener("pointerdown", onPointerDown, true);
    host.addEventListener("mousedown", onMouseDownCapture, true);
    host.addEventListener("dragstart", onDragStartCapture, true);
  }
  scan();

  return () => {
    disposed = true;
    observer.disconnect();
    if (scanTimer !== undefined) window.clearTimeout(scanTimer);
    if (interactive) {
      host.removeEventListener("pointerdown", onPointerDown, true);
      host.removeEventListener("mousedown", onMouseDownCapture, true);
      host.removeEventListener("dragstart", onDragStartCapture, true);
    }
    if (session) finishDrag(true);
  };
}
