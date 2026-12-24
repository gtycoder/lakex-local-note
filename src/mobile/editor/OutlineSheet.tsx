/**
 * 移动端大纲面板（对齐原型 fab-outline）：读 Lake TOC（kernel.getDocExtraContent().toc）
 * → 标题列表（按 depth 缩进）→ 点击跳转（headingUnfold + scrollByNodeId）。
 *
 * 两种形态：底部 sheet（缺省）与右侧抽屉（side，工作区用）。底部形态的 scrim / 右滑 / 返回栈 /
 * 焦点与滚动锁统一由 MobileSheet 负责；side 抽屉由全局 usePanelDrag 管手势，不套本原语。
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, Pin, PinOff } from "lucide-react";
import { lakeBridge, resolveScrollNode, type LakeEditorInstance } from "../../features/editor/lakeRuntime";
import { stabilizeNodeAlignment } from "../../features/editor/lakeTileRender";
import { pulseOutlineSource } from "../../features/editor/outlineSourcePulse";
import { execEditorCommand } from "./execCommand";
import { MobileSheet } from "../ui/MobileSheet";
import { reportMobileActionError } from "../lib/reportMobileActionError";
import { EmptyState } from "../ui/EmptyState";
import { TopBarIconButton } from "../ui/TopBarIconButton";
import { createFrameScheduler } from "../../lib/frameScheduler";
import { OutlineHeightIndex } from "../../features/outline/outlineVirtualWindow";


const OUTLINE_ROW_ESTIMATE = 44; // --mb-ctl-h（.med-outline-item 的 min-height + line-height）

/** 261224 · 移动端点：与桌面 OutlineList 同一套 OutlineHeightIndex 虚拟窗口。
 * 滚动容器是 .mb-sheet__body / .side-panel-body（由 ref 传入，不改变这两者结构）。 */
function VirtualOutlineList({ entries, onJump, scrollElement }: {
  entries: TocEntry[];
  onJump: (id: string) => void;
  scrollElement: HTMLElement | null;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const heightIndexRef = useRef<OutlineHeightIndex | null>(null);
  if (!heightIndexRef.current || heightIndexRef.current.count !== entries.length) {
    heightIndexRef.current = new OutlineHeightIndex(entries.length, OUTLINE_ROW_ESTIMATE);
  }
  const heightIndex = heightIndexRef.current;
  // 首帧就用视口高估一个窗口：height=0 会先 slice(0, entries.length) 全量挂 500 个按钮，下一帧才 windowed。
  const [viewport, setViewport] = useState({ top: 0, height: typeof window !== "undefined" ? window.innerHeight : 0 });
  const [, setMeasurement] = useState(0);
  const windowed = viewport.height > 0 && entries.length > 0;
  const range = windowed ? heightIndex.window(viewport.top, viewport.height) : null;
  const start = range?.start ?? 0;
  const end = range?.end ?? entries.length;
  const topGapRef = useRef<HTMLDivElement>(null);
  const bottomGapRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!scrollElement) return;
    const scheduler = createFrameScheduler();
    // 列表就是滚动内容的起点（.mb-sheet__body / .side-panel-body 内只有这一个列表）⇒ 不需要
    // 在 scroll 事件里读 getBoundingClientRect（避免 layout read）；top 直接 = scrollTop。
    const read = () => setViewport((prev) => {
      const next = { top: scrollElement.scrollTop, height: scrollElement.clientHeight };
      return prev.top === next.top && prev.height === next.height ? prev : next;
    });
    const schedule = () => scheduler.schedule(read);
    read();
    scrollElement.addEventListener("scroll", schedule, { passive: true });
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    ro?.observe(scrollElement);
    return () => {
      scheduler.cancel();
      scrollElement.removeEventListener("scroll", schedule);
      ro?.disconnect();
    };
  }, [scrollElement]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const rows = new Map<number, number>();
    for (const el of list.querySelectorAll<HTMLElement>(".med-outline-item[data-outline-index]")) {
      const i = Number(el.dataset.outlineIndex);
      const h = el.getBoundingClientRect().height;
      if (Number.isInteger(i) && h > 0) rows.set(i, h);
    }
    const measured = heightIndex.measure(rows, range?.firstVisible ?? 0);
    if (topGapRef.current) topGapRef.current.style.height = windowed ? (range?.offsetTop ?? 0) + "px" : "0px";
    if (bottomGapRef.current) bottomGapRef.current.style.height = windowed ? Math.max(0, heightIndex.totalHeight() - heightIndex.rowTop(end)) + "px" : "0px";
    if (measured.delta && scrollElement) scrollElement.scrollTop += measured.delta;
    if (measured.changed) setMeasurement((v) => v + 1);
  });

  return (
    <div ref={listRef} className="med-outline-list">
      <div ref={topGapRef} data-outline-gap="top" aria-hidden="true" />
      {entries.slice(start, end).map((e, localIndex) => {
        const i = start + localIndex;
        return (
          <button
            key={String(e.id)}
            className={"med-outline-item lv" + Math.min(e.depth ?? 1, 3)}
            data-outline-index={i}
            onClick={() => onJump(String(e.id))}
          >
            {String(e.text)}
          </button>
        );
      })}
      <div ref={bottomGapRef} data-outline-gap="bottom" aria-hidden="true" />
    </div>
  );
}

interface TocEntry {
  id?: string;
  text?: string;
  level?: number;
  depth?: number;
  type?: string;
  [k: string]: unknown;
}

export interface OutlineSheetProps {
  open: boolean;
  editor: LakeEditorInstance | null;
  onClose: () => void;
  /** 渲染为右侧抽屉(.side-panel--right)而非底部 sheet。缺省为底部 sheet。 */
  side?: boolean;
  /** 平板：渲染为右栏（悬浮覆盖层；`pinned` 时停靠进布局）。由工作区在 expanded 下挂载。 */
  rail?: boolean;
  /** 平板右栏是否固定（停靠）：固定后占布局、收窄可编辑空间；不固定则悬浮覆盖。 */
  pinned?: boolean;
  onTogglePin?: () => void;
}

export function OutlineSheet({ open, editor, onClose, side, rail, pinned = false, onTogglePin }: OutlineSheetProps) {
  const [entries, setEntries] = useState<TocEntry[]>([]);
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const cancelJumpRef = useRef<(() => void) | null>(null);
  const cancelPulseRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { cancelJumpRef.current?.(); cancelPulseRef.current?.(); }, []);

  useEffect(() => {
    if (!open) return;
    let attempts = 0;
    let timer: number | undefined;
    // 内核 toc 就绪可能晚于面板打开：空则短轮询重试（≤ 20 次 × 200ms ≈ 4s），避免只读一次得到“暂无标题”。
    const read = (): void => {
      try {
        const toc = lakeBridge(editor ?? undefined).kernel?.getDocExtraContent?.().toc;
        const next = Array.isArray(toc) ? (toc as TocEntry[]) : [];
        setEntries(next);
        if (next.length === 0 && attempts < 20) { attempts += 1; timer = window.setTimeout(read, 200); }
      } catch (error) { reportMobileActionError("读取大纲", error); setEntries([]); }
    };
    read();
    return () => { if (timer !== undefined) window.clearTimeout(timer); };
  }, [open, editor]);

  // Esc 单一 owner：手机抽屉/Sheet 自己收；**平板 rail 交给工作区**（usePadShortcuts 逐层收），
  // 不再两处监听同一键（261103 评审 W1/W2）。
  useEffect(() => {
    if (!open || rail) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, rail]);

  const jump = (id: string) => {
    try {
      const renderer = lakeBridge(editor ?? undefined).renderer;
      execEditorCommand(editor, "headingUnfold", id);
      renderer?.scrollByNodeId?.(id);
    } catch (error) { reportMobileActionError("大纲跳转", error); }
    // 与桌面同一套稳定锚定：懒卡片水合会在初滚后继续改高度，固定 50/200ms 会漏掉。
    try {
      const host = document.querySelector(".doc-pane.active .mobile-doc-body") ?? document.querySelector(".mobile-doc-body");
      if (host instanceof HTMLElement) {
        const scroller = resolveScrollNode(host);
        cancelJumpRef.current?.();
        cancelJumpRef.current = stabilizeNodeAlignment(host, scroller, id);
        cancelPulseRef.current?.();
        cancelPulseRef.current = pulseOutlineSource(host, id);
      }
    } catch (error) { reportMobileActionError("大纲跳转位置校正", error); }
    onClose();
  };

  const validEntries = entries.filter((e) => e.id && e.text);
  const list = entries.length === 0 ? (
    <EmptyState inset>暂无标题</EmptyState>
  ) : (
    <VirtualOutlineList entries={validEntries} onJump={jump} scrollElement={scrollElement} />
  );

  // 平板右栏：无遮罩/无滑动的**悬浮覆盖层**（position:fixed，不挤压正文；开合由 NotebookWorkspace 顶栏管）。
  if (rail) {
    return (
      <aside
        className={"pad-outline" + (open ? " is-open" : "") + (open && pinned ? " pad-outline--pinned" : "")}
        aria-label="大纲"
        aria-hidden={open ? undefined : "true"}
      >
        <div className="pad-outline__head">
          <span>大纲</span>
          {onTogglePin && (
            <button
              className={"mb-iconbtn" + (pinned ? " is-on" : "")}
              onClick={onTogglePin}
              aria-label={pinned ? "取消固定" : "固定大纲"}
              title={pinned ? "取消固定（改回悬浮）" : "固定（停靠，占布局）"}
            >{pinned ? <PinOff size={16} /> : <Pin size={16} />}</button>
          )}
          <button className="mb-iconbtn" onClick={onClose} aria-label="收起大纲" title="收起大纲"><ChevronLeft size={16} /></button>
        </div>
        <div className="side-panel-body" ref={setScrollElement}>{list}</div>
      </aside>
    );
  }

  // side 变体始终渲染（靠 .on 滑入/滑出，动画可达）；底部 sheet 仍按 open 条件渲染。
  if (side) {
    return (
      <div className={"side-mask" + (open ? " on" : "")} data-panel-mask="right" onClick={onClose}>
        <div className={"side-panel side-panel--right" + (open ? " on" : "")} onClick={(e) => e.stopPropagation()}>
          {/* 侧栏头 = 思源 #sidebarRight .toolbar 口径：标题 + 箭头关闭（左栏收右箭头、右栏收左箭头） */}
          <div className="toolbar toolbar--border toolbar--dark" data-prevent-swipe data-mb-topbar data-edge="overlay">
            <div className="toolbar__scroll"><span className="toolbar__text">大纲</span></div>
            <TopBarIconButton label="收起" icon={<ChevronLeft />} onClick={onClose} />
          </div>
          {/* 261030：侧栏变体**不挂 .mb-sheet__body**（那是底部 Sheet 的正文原语，floating.css 后加载会把
              底部安全区从 .side-panel-body 的 24 覆盖成 16）。这里唯一来源 = .side-panel-body：
              .mb-list 也去掉 —— 它在 kit.css 里排在 .side-panel-body 之后，会再压成 4px（且本元素没有
              .mb-list-item 子项，mb-list 只是容器语义，不需要）。 */}
          <div className="side-panel-body" ref={setScrollElement}>{list}</div>
        </div>
      </div>
    );
  }

  // MOB-11：底部形态的 scrim / 右滑关闭 / 返回栈 / 焦点与滚动锁统一由 MobileSheet 负责
  //（此前打开后按返回键会落到父层）；类名与 DOM 结构沿用原手写版（.mb-scrim + .mb-sheet，视觉不变）。
  return (
    <MobileSheet open={open} title="大纲" className="med-outline-sheet" onClose={onClose} bodyRef={setScrollElement}>
      {list}
    </MobileSheet>
  );
}
