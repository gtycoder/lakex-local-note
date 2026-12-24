import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight } from "lucide-react";
import { OutlineController, type OutlineNode } from "./OutlineController";
import { escapeId } from "../../lib/cssEscape";
import { createFrameScheduler } from "../../lib/frameScheduler";
import { OutlineHeightIndex } from "./outlineVirtualWindow";

interface OutlineListProps {
  controller: OutlineController;
  onNavigate: (id: string) => void;
}

const INDENT_STEP = 10;
/** 层级竖线对齐其父级（depth = d-1）折叠箭头中心。 */
const GUIDE_X = 15;

/** 层级引导线颜色：与徽标同一套主题令牌（中性），随浅/深/暖自动变。
 *  260923：原先这里是 5 个硬编码 rgba 的"第二套按层级配色"，与徽标配色不一致、也不随主题，
 *  已收敛为单个中性令牌（层级的区分交给缩进 + 竖线位置，不再用颜色）。 */
const GUIDE_COLOR = "var(--lake-outline-guide)";

interface GuideSeg { x: number; y: "full" | "bottom" }

/** 计算某条目的层级竖线（纯竖线，不用折线）：
 *  - 每个包含该行的层级组画一条贯穿整行的竖线（组从首行延续到末行）；
 *  - 展开的父行额外画“箭头中心→行底”的半段，把竖线接到子列表。 */
function computeGuides(
  items: OutlineNode[],
  index: number,
  isCollapsed: (id: string) => boolean
): GuideSeg[] {
  const node = items[index];
  if (!node) return [];
  const segs: GuideSeg[] = [];
  for (let d = 2; d <= node.depth; d += 1) {
    segs.push({ x: GUIDE_X + (d - 2) * INDENT_STEP, y: "full" });
  }
  if (node.hasChildren && !isCollapsed(node.id)) {
    segs.push({ x: GUIDE_X + (node.depth - 1) * INDENT_STEP, y: "bottom" });
  }
  return segs;
}

function guideStyle(segs: GuideSeg[]): React.CSSProperties | undefined {
  if (segs.length === 0) return undefined;
  return {
    backgroundImage: segs.map(() => `linear-gradient(${GUIDE_COLOR}, ${GUIDE_COLOR})`).join(", "),
    backgroundSize: segs.map((s) => (s.y === "full" ? "1px 100%" : "1px 50%")).join(", "),
    // background-position 百分比按 (容器-图片) 比例计算：下半段需 100%。
    backgroundPosition: segs.map((s) => `${s.x}px ${s.y === "bottom" ? "100%" : "0"}`).join(", "),
    backgroundRepeat: "no-repeat",
  };
}

/** 大纲条目列表：层级引导线（子弹线）+ 级别徽标 + 折叠 + 选中高亮。 */
export function OutlineList({ controller, onNavigate }: OutlineListProps) {
  const version = useSyncExternalStore(controller.subscribe, controller.getVersion, controller.getVersion);
  const items = controller.getVisibleItems();
  const selectedId = controller.getSelectedId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const smoothNextRef = useRef(false);
  const topGapRef = useRef<HTMLDivElement>(null);
  const bottomGapRef = useRef<HTMLDivElement>(null);
  const heightIndexRef = useRef<OutlineHeightIndex | null>(null);
  if (!heightIndexRef.current || heightIndexRef.current.count !== items.length) {
    heightIndexRef.current = new OutlineHeightIndex(items.length);
  }
  const heightIndex = heightIndexRef.current;
  const [viewport, setViewport] = useState({ top: 0, height: 0 });
  const [, setMeasurement] = useState(0);
  void version;
  const windowed = viewport.height > 0 && items.length > 0;
  const range = windowed ? heightIndex.window(viewport.top, viewport.height) : null;
  const start = range?.start ?? 0;
  const end = range?.end ?? items.length;

  // 261224：滚动只改虚拟窗口（rAF 合帧 + 隐藏窗口兜底），不再每帧重排整列 1000 个节点。
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const scheduler = createFrameScheduler();
    const read = () => setViewport((prev) => {
      const next = { top: body.scrollTop, height: body.clientHeight };
      return prev.top === next.top && prev.height === next.height ? prev : next;
    });
    const schedule = () => scheduler.schedule(read);
    read();
    body.addEventListener("scroll", schedule, { passive: true });
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    ro?.observe(body);
    return () => {
      scheduler.cancel();
      body.removeEventListener("scroll", schedule);
      ro?.disconnect();
    };
  }, []);

  // 实测当前窗口的行高；前缀和更新后若首可见行之前的高度变了，用 scrollTop 补偿保锚。
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const rows = new Map<number, number>();
    for (const el of body.querySelectorAll<HTMLElement>(".outline-item[data-outline-index]")) {
      const i = Number(el.dataset.outlineIndex);
      const h = el.getBoundingClientRect().height;
      if (Number.isInteger(i) && h > 0) rows.set(i, h);
    }
    const measured = heightIndex.measure(rows, range?.firstVisible ?? 0);
    if (topGapRef.current) topGapRef.current.style.height = windowed ? (range?.offsetTop ?? 0) + "px" : "0px";
    if (bottomGapRef.current) {
      bottomGapRef.current.style.height = windowed ? Math.max(0, heightIndex.totalHeight() - heightIndex.rowTop(end)) + "px" : "0px";
    }
    if (measured.delta) body.scrollTop += measured.delta;
    if (measured.changed) setMeasurement((v) => v + 1);
  });

  useLayoutEffect(() => {
    if (!selectedId) return;
    const body = bodyRef.current;
    const el = body?.querySelector(`.outline-item[data-id="${escapeId(selectedId)}"]`) as HTMLElement | null;
    if (!body) return;
    if (!el) {
      const i = items.findIndex((node) => node.id === selectedId);
      if (i < 0) return;
      const center = heightIndex.rowTop(i) - Math.max(0, (body.clientHeight - heightIndex.rowHeight(i)) / 2);
      body.scrollTop = Math.max(0, center);
      setViewport((prev) => {
        const next = { top: body.scrollTop, height: body.clientHeight };
        return prev.top === next.top && prev.height === next.height ? prev : next;
      });
      return;
    }
    const vp = body.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top <= vp.top + 10 || r.bottom >= vp.bottom - 10) {
      const delta = r.top - (vp.top + vp.height / 2);
      if (smoothNextRef.current) {
        body.scrollTo({ top: body.scrollTop + delta, behavior: "smooth" });
        smoothNextRef.current = false;
      } else {
        body.scrollTop += delta;
      }
    }
  }, [selectedId, version, heightIndex]);

  return (
    <div ref={bodyRef} className="outline-list">
      {items.length === 0 ? (
        <div className="outline-panel__empty">{controller.getFilterText() ? "无匹配条目" : "暂无大纲"}</div>
      ) : (
        <>
          <div ref={topGapRef} data-outline-gap="top" aria-hidden="true" />
          {items.slice(start, end).map((node, localIndex) => {
            const i = start + localIndex;
            const indent = 8 + (node.depth - 1) * INDENT_STEP;
          const selected = node.id === selectedId;
          const segs = computeGuides(items, i, (id) => controller.isCollapsed(id));
          return (
            <div
              key={node.id}
              className={`outline-item${selected ? " outline-item--selected" : ""}${node.hasChildren ? " has-children" : ""}`}
              data-id={node.id}
              data-outline-index={i}
              style={{ paddingLeft: indent, ...guideStyle(segs) }}
              onClick={() => {
                smoothNextRef.current = true;
                controller.setSelected(node.id);
                controller.expandAncestorsOf(node.id);
                onNavigate(node.id);
              }}
              title={node.text}
            >
              {node.hasChildren ? (
                <button
                  className={`outline-item__fold${controller.isCollapsed(node.id) ? " is-collapsed" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    smoothNextRef.current = false;
                    controller.toggleCollapsed(node.id);
                  }}
                  tabIndex={-1}
                  aria-label={controller.isCollapsed(node.id) ? "展开" : "折叠"}
                >
                  <ChevronRight size={13} />
                </button>
              ) : (
                <span className="outline-item__fold-slot" aria-hidden="true" />
              )}
              <span className={`outline-item__level outline-item__level--${Math.min(Math.max(node.level, 1), 6)}`}>H{node.level}</span>
              <span className="outline-item__text">{node.text || "\u00a0"}</span>
            </div>
          );
          })}
          <div ref={bottomGapRef} data-outline-gap="bottom" aria-hidden="true" />
        </>
      )}
    </div>
  );
}
