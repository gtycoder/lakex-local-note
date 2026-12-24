/**
 * 左右分栏（可拖动）：回收站 / 历史版本 / 资源 三处的「列表 | 预览」共用这一套实现。
 *
 * 视觉与行为**复用知识库侧栏的把手**（`.ln-split-handle`，见 kit.css）与唯一分隔条实现
 * （`SplitHandle`）：零布局占位 + 绝对定位的 10px 命中带 + 居中 2px 药丸。
 *
 * 宽度**设备本地**：存 `lakex-local-notes-v3.split.<key>`（与「表格本机视图 / 多维表导航」同族：纯展示，
 * 不进正文、不进 S3）。没拖过时**不给内联变量** ⇒ 各站点用自己 CSS 里的默认宽度。
 */
import { Children, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { SplitHandle } from "./SplitHandle";

const KEY_PREFIX = "lakex-local-notes-v3.split.";

function readStored(key: string): number | null {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + key);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch { return null; }
}

export interface SplitPaneProps {
  /** 分隔条的可访问名（如「调整资源列表宽度」）。 */
  ariaLabel: string;
  /** 设备本地的记住键（`lakex-local-notes-v3.split.<key>`）。 */
  storageKey: string;
  /** 没有已保存宽度时的默认左栏宽（px）。缺省 = 沿用各站点 CSS 默认（如 history 320px）。 */
  defaultWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  /** 右栏最小宽度：拖拽时用它夹取，避免把预览压到没边。 */
  minRight?: number;
  /** 整个分栏暂时隐藏（回收站按页签切换用）。 */
  hidden?: boolean;
  /** 左栏收起时隐藏分隔条，保留已记住的宽度。 */
  showHandle?: boolean;
  /** 容器类名，默认 `history-split`（既有分栏原语）。 */
  className?: string;
  children: ReactNode;
}

export function SplitPane({ ariaLabel, storageKey, defaultWidth, minWidth = 240, maxWidth = 960, minRight = 240, hidden = false, showHandle = true, className = "history-split", children }: SplitPaneProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(() => readStored(storageKey) ?? defaultWidth ?? null);
  const [resizing, setResizing] = useState(false);

  const clamp = useCallback((w: number, containerWidth: number) => {
    const upper = Math.min(maxWidth, containerWidth > 0 ? containerWidth - minRight : maxWidth);
    return Math.max(minWidth, Math.min(Math.max(minWidth, upper), w));
  }, [minWidth, maxWidth, minRight]);

  // 容器变窄（窗口缩放 / 切空间）时把存量宽度重新夹回合法区间：拖出来的宽度不能反过来把预览挤没。
  useEffect(() => {
    const el = ref.current;
    if (!el || !showHandle || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      setWidth((prev) => (prev == null ? prev : clamp(prev, el.getBoundingClientRect().width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [clamp, showHandle]);

  const commit = useCallback((next: number | null) => {
    // 双击复位 = 删本机偏好并回到站点默认宽（传了 defaultWidth 的小记历史面板不再掉回 320）。
    setWidth(next ?? defaultWidth ?? null);
    try {
      if (next == null) localStorage.removeItem(KEY_PREFIX + storageKey);
      else localStorage.setItem(KEY_PREFIX + storageKey, String(Math.round(next)));
    } catch { /* 配额/隐私模式：记不住也不影响本次会话 */ }
  }, [storageKey, defaultWidth]);

  /** 左栏当前宽度：拖过的用存值，没拖过就按 CSS 默认量一次真实几何（比例默认也能量准）。 */
  const measureLeft = useCallback(() => {
    const first = ref.current?.querySelector<HTMLElement>(":scope > *");
    return first ? first.getBoundingClientRect().width : minWidth;
  }, [minWidth]);

  const style = (hidden || width != null)
    ? ({ display: hidden ? "none" : undefined, "--split-left": width != null ? width + "px" : undefined } as CSSProperties)
    : undefined;

  /** 261224（Aexus preview→commit）：拖拽中只写 CSS 变量，不走 setState / 重渲染整棵子树；松手才 commit。 */
  const previewWidth = useCallback((next: number) => {
    ref.current?.style.setProperty("--split-left", next + "px");
  }, []);

  // ⚠️ 把手必须**夹在两个面板之间**（零宽 flex 项）：挂在末尾会被排到行尾（实测落在容器右缘，根本拖不到）。
  const [leftPane, rightPane] = Children.toArray(children);
  return (
    <div ref={ref} className={className + (resizing ? " is-resizing" : "")} style={style}>
      {leftPane}
      {showHandle && <SplitHandle
        className={`${className}-handle`}
        ariaLabel={ariaLabel}
        minWidth={minWidth}
        maxWidth={maxWidth}
        minRight={minRight}
        containerRef={ref}
        width={width}
        measureLeft={measureLeft}
        onPreview={previewWidth}
        onCommit={commit}
        onResizingChange={setResizing}
      />}
      {rightPane}
    </div>
  );
}
