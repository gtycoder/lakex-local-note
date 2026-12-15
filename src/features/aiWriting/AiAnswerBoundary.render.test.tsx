// @vitest-environment jsdom
/**
 * AI 输出白屏回归（261215）：答案 viewer 的 lazy chunk 拉取失败必须被错误边界兜住，
 * 只回退 Markdown，不能把异常冒到根节点卸载整棵 React 树。
 */
import { act, lazy, Suspense, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiAnswerBoundary } from "./AiAnswerBoundary";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(() => {
  act(() => { root?.unmount(); });
  host?.remove();
  root = null;
  vi.unstubAllGlobals();
});

function mount(node: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => { root!.render(node); });
}

describe("AiAnswerBoundary", () => {
  it("正常渲染子组件，不调用 onError", () => {
    const onError = vi.fn();
    mount(<AiAnswerBoundary onError={onError}><span>答案正文</span></AiAnswerBoundary>);
    expect(host.textContent).toBe("答案正文");
    expect(onError).not.toHaveBeenCalled();
  });

  it("lazy chunk 加载失败时捕获并回退，不让错误冒到根", async () => {
    const onError = vi.fn();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const FailingViewer = lazy(() => Promise.reject(new Error("chunk load failed")));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    try {
      await act(async () => {
        root!.render(
          <AiAnswerBoundary onError={onError}>
            <Suspense fallback={null}><FailingViewer /></Suspense>
          </AiAnswerBoundary>,
        );
        // 等 lazy import 的 reject 走完 React 的 Suspense 重试与错误边界捕获。
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(onError).toHaveBeenCalledTimes(1);
      expect(host.textContent).toBe("");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
