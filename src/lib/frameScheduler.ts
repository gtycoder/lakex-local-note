/**
 * 261224 · rAF 合帧 + 隐藏窗口兜底（借鉴 Aexus-Reader 的 createGraphFrame / readerFrame）。
 *
 * - 同一帧内多次 schedule：只替换要执行的 work，不重新排队（保留原帧截止时间）。
 * - rAF 挂起（窗口隐藏/被遮挡、WKWebView 暂停）时，FRAME_FALLBACK_MSms 定时器兜底执行，避免永久 pending。
 * - cancel 同时清掉 rAF、定时器与待执行 work。schedule 可在 work 内再次调用。
 */
export const FRAME_FALLBACK_MS = 64;

export interface FrameScheduler {
  /** 把 work 安排到下一帧；已有待执行帧时只替换 work（不重置截止时间）。 */
  schedule: (work: () => void) => void;
  /** 丢弃待执行 work 并取消已排的 rAF / 定时器。 */
  cancel: () => void;
}

export function createFrameScheduler(fallbackMs = FRAME_FALLBACK_MS): FrameScheduler {
  let pending: (() => void) | null = null;
  let rafId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  /** 每次排队/取消都推进代次；异步 rAF 与定时器谁先到谁生效，另一次代次已过期。 */
  let generation = 0;

  const clearScheduled = () => {
    if (rafId !== null) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const flush = (token: number) => {
    if (token !== generation) return;
    generation += 1;
    clearScheduled();
    const work = pending;
    pending = null;
    work?.();
  };

  const arm = () => {
    const token = generation;
    if (typeof requestAnimationFrame === "function") {
      const id = requestAnimationFrame(() => flush(token));
      // 同步桩（测试里有）会在 requestAnimationFrame 返回前就 flush；此时这次 id 已作废。
      if (token === generation) rafId = id;
      else if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
    }
    const timer = setTimeout(() => flush(token), fallbackMs);
    if (token === generation) timerId = timer;
    else clearTimeout(timer);
  };

  return {
    schedule(work) {
      pending = work;
      if (rafId === null && timerId === null) arm();
    },
    cancel() {
      generation += 1;
      pending = null;
      clearScheduled();
    },
  };
}
