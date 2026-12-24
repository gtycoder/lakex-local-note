// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { beginDocumentViewTransition } from "./documentViewTransition";

afterEach(() => { Reflect.deleteProperty(document, "startViewTransition"); vi.unstubAllGlobals(); });

describe("beginDocumentViewTransition（跨文档快照过渡）", () => {
  it("无 ViewTransition API 时直接 update（功能不受影响）", () => {
    const update = vi.fn();
    beginDocumentViewTransition(update, { reducedMotion: false });
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("支持时为 update 包 startViewTransition，并以 flushSync 完成切换", () => {
    const update = vi.fn();
    const start = vi.fn((cb: ViewTransitionUpdateCallback) => {
      cb();
      return { ready: Promise.resolve(), finished: Promise.resolve() } as unknown as ViewTransition;
    });
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: start });
    beginDocumentViewTransition(update, { reducedMotion: false });
    expect(start).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("prefers-reduced-motion 时不调用 startViewTransition", () => {
    const update = vi.fn();
    const start = vi.fn();
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: start });
    beginDocumentViewTransition(update, { reducedMotion: true });
    expect(start).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
  });
});
