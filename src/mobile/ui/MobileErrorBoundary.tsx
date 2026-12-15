/**
 * 移动端错误边界（261105）：**局部隔离**，绝不连累其它视图。
 *
 * 桌面同款思路见 src/features/editor/EditorErrorBoundary.tsx（按 noteId 隔离编辑器）。
 * 移动端此前 0 个 ErrorBoundary ⇒ 任意组件渲染异常会让 React 卸载整棵树（白屏），
 * 用户只能强杀重开；这里给「这一段加载失败」+ 重试 + 复制诊断。
 *
 * 用法：包住「大面板/编辑区」各自一层（根层再兜一层）。切换内容要重置状态时给 `key`。
 * 只用既有 kit 类（.mb-empty / .mb-btn / .mb-form__desc），不新增 CSS。
 */
import { prepareModuleRetry } from "../../lib/retryableLazy";
import { Component, Fragment, type ErrorInfo, type ReactNode } from "react";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { showToast } from "./toastBus";

const diagnostics = () => import("./copyCrashDiagnostics");

export interface MobileErrorBoundaryProps {
  /** 隔离域（写进崩溃记录，便于排障定位）：如 app / workspace / settings / search / ai。 */
  scope: string;
  /** 标题；缺省按 scope 给一句人话。 */
  title?: string;
  children: ReactNode;
  onClose?: () => void;
}

interface State {
  failed: boolean;
  /** 重试 = 换 generation 强制重建子树（与桌面 EditorErrorBoundary 同款）。 */
  generation: number;
  message: string;
}

export class MobileErrorBoundary extends Component<MobileErrorBoundaryProps, State> {
  state: State = { failed: false, generation: 0, message: "" };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { failed: true, message: getNativeErrorMessage(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    prepareModuleRetry(error);
    const stack = info.componentStack ?? "";
    void diagnostics()
      .then(({ reportBoundaryCrash }) => reportBoundaryCrash(this.props.scope, error, stack))
      .catch(() => console.error("[mobile]", this.props.scope, error));
  }

  private retry = (): void => {
    this.setState((state) => ({ failed: false, generation: state.generation + 1, message: "" }));
  };

  /** 复制诊断：隔离域 + 本段错误 + 最近几条全局崩溃记录 + 环境。 */
  private copyDiagnostics = async (): Promise<void> => {
    try {
      const { copyCrashDiagnostics } = await diagnostics();
      await copyCrashDiagnostics(this.props.scope, this.state.message);
    } catch { showToast("无法加载诊断，请记录屏幕上的错误信息", { type: "error" }); }
  };

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <div className="mb-empty workspace-empty" role="alert">
          <div>{this.props.title ?? "这一段加载失败"}</div>
          {this.state.message && <p className="mb-form__desc">{this.state.message}</p>}
          <div className="mb-set-block__actions">
            <button type="button" className="mb-btn mb-btn--primary" onClick={this.retry}>重试</button>
            {this.props.onClose && <button type="button" className="mb-btn mb-btn--ghost" onClick={this.props.onClose}>关闭</button>}
            <button type="button" className="mb-btn mb-btn--secondary" onClick={() => void this.copyDiagnostics()}>复制诊断</button>
          </div>
        </div>
      );
    }
    return <Fragment key={this.state.generation}>{this.props.children}</Fragment>;
  }
}
