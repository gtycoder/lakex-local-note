// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { OUTLINE_SOURCE_PULSE_MS, pulseOutlineSource } from "./outlineSourcePulse";

function block(id: string): HTMLElement {
  const el = document.createElement("div");
  el.id = id;
  el.textContent = "heading";
  return el;
}
function stubAnimate(el: HTMLElement) {
  const cancel = vi.fn();
  const animate = vi.fn((_keyframes: Keyframe[] | PropertyIndexedKeyframes | null, _options?: number | KeyframeAnimationOptions) => ({ cancel }) as unknown as Animation);
  Object.defineProperty(el, "animate", { configurable: true, value: animate });
  return { animate, cancel };
}

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

describe("outlineSourcePulse（大纲跳转源头脉冲）", () => {
  it("命中块后做一次 2150ms 背景色淡出；取消会 cancel 动画", () => {
    const host = document.createElement("div");
    const target = block("h1");
    host.append(target);
    document.body.append(host);
    const { animate, cancel } = stubAnimate(target);
    const stop = pulseOutlineSource(host, "h1", { reducedMotion: false });
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: OUTLINE_SOURCE_PULSE_MS, fill: "none" });
    expect((animate.mock.calls[0][1] as KeyframeAnimationOptions).easing).toBe("ease-out");
    stop();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("WAAPI 抛错也不阻断调用方（装饰性脉冲不能中断大纲导航）", () => {
    const host = document.createElement("div");
    const target = block("h1");
    host.append(target);
    document.body.append(host);
    Object.defineProperty(target, "animate", { configurable: true, value: () => { throw new TypeError("bad easing"); } });
    expect(() => pulseOutlineSource(host, "h1", { reducedMotion: false })).not.toThrow();
  });

  it("prefers-reduced-motion 时不创建动画", () => {
    const host = document.createElement("div");
    const target = block("h1");
    host.append(target);
    document.body.append(host);
    const { animate } = stubAnimate(target);
    pulseOutlineSource(host, "h1", { reducedMotion: true });
    expect(animate).not.toHaveBeenCalled();
  });

  it("目标晚一帧进 DOM 会重试命中；反复导航可取消旧重试", () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    document.body.append(host);
    const stop = pulseOutlineSource(host, "late", { reducedMotion: false });
    vi.advanceTimersByTime(100);
    const target = block("late");
    host.append(target);
    const { animate } = stubAnimate(target);
    vi.advanceTimersByTime(100);
    expect(animate).toHaveBeenCalledTimes(1);
    stop();

    const host2 = document.createElement("div");
    document.body.append(host2);
    const stop2 = pulseOutlineSource(host2, "never", { reducedMotion: false });
    expect(vi.getTimerCount()).toBe(1);
    stop2();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
  });
});
