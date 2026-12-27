/**
 * AI 流式增量合帧（261227）：每个请求约 16ms 一帧，首个 delta 立即发。
 *
 * 动机：供应商每个 token 都可能回调一次 onDelta；直接 event.sender.send 会让 IPC/SSE 被
 * 高频小包打满（每包一次序列化 + 跨进程序列化）。按帧聚合后，正文与思考（reasoning）分别聚合，
 * 帧内保持到达顺序（相邻同类合并、异类按原顺序分开发）。完成/出错/取消前调用方必须 flush/close。
 */

export const AI_STREAM_FRAME_MS = 16;

/** ai:stream 推送载荷（与 preload/渲染层消费的字段保持一致）。 */
export interface AiStreamPacket {
  requestId: string;
  delta: string;
  reasoning?: boolean;
}

export interface AiStreamFramerOptions {
  requestId: string;
  send: (packet: AiStreamPacket) => void;
  /** 帧间隔（测试可调小；默认 16ms）。 */
  frameMs?: number;
  /** 时钟注入（测试用；默认 Date.now）。 */
  now?: () => number;
}

export interface AiStreamFramer {
  pushText(delta: string): void;
  pushReasoning(delta: string): void;
  /** 立即发出所有待发片段（不清 close 状态）。 */
  flush(): void;
  /** 强制 flush 并停止接收后续 delta（完成/出错时调用）。 */
  close(): void;
}

interface PendingSegment {
  delta: string;
  reasoning: boolean;
}

export function createAiStreamFramer(options: AiStreamFramerOptions): AiStreamFramer {
  const frameMs = Math.max(0, options.frameMs ?? AI_STREAM_FRAME_MS);
  const now = options.now ?? (() => Date.now());
  let pending: PendingSegment[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let closed = false;

  const emit = (segment: PendingSegment): void => {
    try {
      options.send({
        requestId: options.requestId,
        delta: segment.delta,
        ...(segment.reasoning ? { reasoning: true } : {}),
      });
    } catch { /* 窗口已关：丢弃这一帧 */ }
  };

  const clearTimer = (): void => {
    if (timer !== null) { clearTimeout(timer); timer = null; }
  };

  const flush = (): void => {
    clearTimer();
    if (pending.length === 0) return;
    const out = pending;
    pending = [];
    for (const segment of out) emit(segment);
    lastSentAt = now();
  };

  const schedule = (): void => {
    if (timer !== null || closed) return;
    const delay = Math.max(0, frameMs - (now() - lastSentAt));
    timer = setTimeout(() => { timer = null; flush(); }, delay);
  };

  const push = (delta: string, reasoning: boolean): void => {
    if (closed || !delta) return;
    const at = now();
    // 空窗后的首个 delta 立即发（不额外等一帧）；密集增量才进帧缓冲聚合。
    if (pending.length === 0 && at - lastSentAt >= frameMs) {
      emit({ delta, reasoning });
      lastSentAt = at;
      return;
    }
    const last = pending[pending.length - 1];
    if (last && last.reasoning === reasoning) last.delta += delta;
    else pending.push({ delta, reasoning });
    schedule();
  };

  return {
    pushText: (delta) => push(delta, false),
    pushReasoning: (delta) => push(delta, true),
    flush,
    close: () => {
      closed = true;
      flush();
    },
  };
}
