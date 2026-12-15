import { Component, Fragment, Suspense, type ErrorInfo, type ReactNode } from "react";
import { NativeDialog } from "./Overlay";
import { prepareModuleRetry } from "../../lib/retryableLazy";
import { reloadRecoveredWindow } from "../../lib/recoveryReload";

interface Props {
  title: string;
  scope: string;
  children: ReactNode;
  onClose?: () => void;
  overlay?: boolean;
  hidden?: boolean;
  loading?: ReactNode;
}

export class DesktopRecoveryBoundary extends Component<Props> {
  state = { error: null as Error | null, attempts: 0, notice: "" };

  static getDerivedStateFromError(cause: unknown) {
    return { error: cause instanceof Error ? cause : new Error(String(cause)), notice: "" };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    prepareModuleRetry(error);
    console.error("[recovery]", this.props.scope, error, info.componentStack);
  }

  private copy = async () => {
    try {
      await navigator.clipboard.writeText([this.props.scope, this.state.error?.stack ?? this.state.error?.message].join("\n"));
      this.setState({ notice: "诊断信息已复制" });
    } catch { this.setState({ notice: "复制失败，可选中错误信息复制。" }); }
  };

  private reload = async () => {
    try { await reloadRecoveredWindow(); }
    catch (error) { this.setState({ notice: error instanceof Error ? error.message : String(error) }); }
  };

  render() {
    const { title, hidden, scope, overlay, onClose, loading, children } = this.props;
    const { error, attempts, notice } = this.state;
    if (error) {
      if (hidden) return null;
      const content = <section role="alert" aria-label={title} className="empty-workspace">
        <h2>{title}</h2>
        <p className="empty-workspace-hint">{error.message}</p>
        <div className="ln-dialog__foot">
          <button type="button" className="ln-btn ln-btn--primary" onClick={() => this.setState({ error: null, attempts: attempts + 1, notice: "" })}>重试</button>
          {onClose && <button type="button" className="ln-btn ln-btn--secondary" onClick={onClose}>关闭</button>}
          <button type="button" className="ln-btn ln-btn--ghost" onClick={this.copy}>复制诊断</button>
          {attempts > 0 && <button type="button" className="ln-btn ln-btn--ghost" onClick={this.reload}>重新加载窗口</button>}
        </div>
        {notice && <p role="status" className="empty-workspace-hint">{notice}</p>}
      </section>;
      return overlay && onClose ? <NativeDialog label={title} onDismiss={onClose}>{content}</NativeDialog> : content;
    }
    const fallback = hidden ? null : loading ?? <div role="status" className="empty-workspace-hint">正在加载{scope}…</div>;
    return <Fragment key={attempts}><Suspense fallback={fallback}>{children}</Suspense></Fragment>;
  }
}
