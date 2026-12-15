import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * AI 答案富文本 viewer 的错误边界。
 *
 * 答案正文原本已有 Markdown fallback；但 lazy(() => import("./AiAnswerViewer")) 的 chunk 拉取
 * 失败（开发服务断开、更新后 chunk 缺失等）会作为渲染期异常抛出，Suspense 不会捕获，之前会冒到
 * 根节点把整窗卸载成白屏（261215 实测：Vite 断开后 AI 回复返回即白屏）。
 * 这里捕获后通知父级切回 MarkdownView；父级已有的 !richReady/richFailed 兜底会保留答案正文。
 */
export class AiAnswerBoundary extends Component<{ children: ReactNode; onError?: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error("[ai-writing] AiAnswerViewer 加载/渲染失败，已回退 Markdown", error, info.componentStack);
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
