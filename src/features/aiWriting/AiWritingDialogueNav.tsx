/**
 * AI 写作 · 右侧「对话列表」。
 *
 * 模仿 DeepSeek 对话页右侧的 ScrollNav：
 *   - 默认只有右缘一条细轨，每条用户提问对应一根横线；
 *   - 鼠标悬停 / 键盘焦点进入时展开，显示提问列表；
 *   - 随滚动高亮当前阅读的提问（40% 阅读线）；点击平滑跳到对应消息。
 * 对话页面与 Markdown 渲染的整体参考/模仿项目（DeepSeek 开源，MIT）：
 *   https://github.com/deepseek-ai/chat-demo
 * 许可见 public/vendor/deepseek-chat-demo/LICENSE。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { AiWritingMessage } from "../../core/aiWriting";
import { aiWritingDialogueEntries, pickAiWritingDialogueActive } from "./aiWritingDialogueList";
import { createFrameScheduler } from "../../lib/frameScheduler";

export interface AiWritingDialogueNavProps {
  messages: readonly AiWritingMessage[];
  /** .aiw-scroll —— 右侧列表测量/跳转的目标滚动容器。 */
  scrollRef: RefObject<HTMLDivElement | null>;
}

/** 点击跳转后短暂冻结高亮，避免平滑滚动经过别条提问时高亮来回乱跳（DeepSeek 同款 800ms）。 */
const JUMP_LOCK_MS = 800;

export function AiWritingDialogueNav({ messages, scrollRef }: AiWritingDialogueNavProps) {
  const entries = useMemo(() => aiWritingDialogueEntries(messages), [messages]);
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const jumpLockRef = useRef(false);
  const jumpLockTimerRef = useRef<number | null>(null);

  const measure = useCallback(() => {
    if (jumpLockRef.current) return;
    const root = scrollRef.current;
    if (!root) return;
    const line = root.getBoundingClientRect().top + root.clientHeight * 0.4;
    const rects = new Map<string, { top: number; bottom: number }>();
    const known = new Set(entries.map((entry) => entry.id));
    root.querySelectorAll<HTMLElement>("[data-aiw-message-id]").forEach((node) => {
      const id = node.dataset.aiwMessageId;
      if (!id || !known.has(id)) return;
      const rect = node.getBoundingClientRect();
      rects.set(id, { top: rect.top, bottom: rect.bottom });
    });
    setActiveId(pickAiWritingDialogueActive(entries, rects, line));
  }, [entries, scrollRef]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    // 261224：统一调度器；隐藏窗口 rAF 被暂停时由 64ms 定时器兜底完成一次 measure。
    const scheduler = createFrameScheduler();
    const schedule = () => scheduler.schedule(measure);
    schedule();
    root.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    resizeObserver?.observe(root);
    return () => {
      scheduler.cancel();
      root.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      resizeObserver?.disconnect();
    };
  }, [measure, scrollRef]);

  useEffect(() => () => {
    if (jumpLockTimerRef.current !== null) window.clearTimeout(jumpLockTimerRef.current);
  }, []);

  const jumpTo = (id: string) => {
    const root = scrollRef.current;
    if (!root) return;
    const target = Array.from(root.querySelectorAll<HTMLElement>("[data-aiw-message-id]"))
      .find((node) => node.dataset.aiwMessageId === id);
    if (!target) return;
    setActiveId(id);
    jumpLockRef.current = true;
    if (jumpLockTimerRef.current !== null) window.clearTimeout(jumpLockTimerRef.current);
    jumpLockTimerRef.current = window.setTimeout(() => {
      jumpLockRef.current = false;
      jumpLockTimerRef.current = null;
      measure();
    }, JUMP_LOCK_MS);
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    }
  };

  if (entries.length < 2) return null;

  return (
    <nav
      className={"aiw-nav" + (open ? " is-open" : "")}
      aria-label="对话列表"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={(event) => {
        const next = event.relatedTarget as Node | null;
        if (!event.currentTarget.contains(next)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <h2 className="a11y-visually-hidden">对话列表</h2>
      <ol className="aiw-nav__list">
        {entries.map((entry) => {
          const active = entry.id === activeId;
          const title = entry.text.length > 200 ? entry.text.slice(0, 200) + "…" : entry.text;
          return (
            <li key={entry.id} className="aiw-nav__row">
              <button
                type="button"
                className={"aiw-nav__item" + (active ? " is-active" : "")}
                aria-current={active ? "location" : undefined}
                aria-label={"跳到第 " + entry.order + " 条提问：" + entry.text.slice(0, 80)}
                title={title}
                onClick={() => jumpTo(entry.id)}
              >
                <span className="aiw-nav__text">{entry.text}</span>
                <span className="aiw-nav__mark" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
