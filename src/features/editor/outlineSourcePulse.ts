import { findRenderedNode } from "./lakeTileRender";

/**
 * 261224 · 大纲跳转后的源头脉冲（借鉴 Aexus readerSourcePulse 的 2150ms 衰减）。
 *
 * 只给命中的标题块一个一次的 backgroundColor 淡出：用户从右侧大纲点了一项，滚到目标后仍可确认
 * 「就是这一段」。不做无限循环、不碰 transform/布局；prefers-reduced-motion 时完全跳过。
 * 目标在锁定态/折叠标题下可能晚一帧进 DOM，短重试（50ms × 16）等它。
 */
export const OUTLINE_SOURCE_PULSE_MS = 2150;
const RETRY_MS = 50;
const RETRIES = 16;

export interface OutlineSourcePulseOptions {
  reducedMotion?: boolean;
}

/** 找目标块；只认 host 当前挂载层（分屏/过渡旧层的同 id 不能误命中）。 */
function targetOf(host: HTMLElement, id: string): HTMLElement | null {
  return findRenderedNode(host, id);
}

/** 返回取消函数；用户再次导航或卸载时调用，取消计时与进行中的动画。 */
export function pulseOutlineSource(host: HTMLElement, id: string, options: OutlineSourcePulseOptions = {}): () => void {
  const reduced = options.reducedMotion ?? (typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  let stopped = false;
  let timer = 0;
  let tries = 0;
  let animation: Animation | null = null;

  const run = () => {
    if (stopped) return;
    const el = targetOf(host, id);
    if (!el) {
      if (tries++ < RETRIES) timer = window.setTimeout(run, RETRY_MS);
      return;
    }
    if (reduced || typeof el.animate !== "function") return;
    try {
      animation = el.animate(
        [
          { backgroundColor: "color-mix(in srgb, var(--lake-accent) 18%, transparent)" },
          { backgroundColor: "transparent" },
        ],
        // WAAPI 只接受已解析的 easing；CSS var() 会抛 TypeError 并打断整次大纲导航。
        { duration: OUTLINE_SOURCE_PULSE_MS, easing: "ease-out", fill: "none" },
      );
    } catch {
      // 脉冲是纯装饰，失败不能阻断滚动定位。
    }
  };

  run();
  return () => {
    stopped = true;
    if (timer) window.clearTimeout(timer);
    animation?.cancel();
  };
}
