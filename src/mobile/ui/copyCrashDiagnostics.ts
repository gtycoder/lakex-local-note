import { formatCrashEntries, readCrashLog, reportCrash } from "../lib/crashLog";
import { showToast } from "./toastBus";

export async function copyCrashDiagnostics(scope: string, message: string): Promise<void> {
  const lines = [
    "时间：" + new Date().toISOString(),
    "隔离域：" + scope,
    "错误：" + (message || "未知"),
    "环境：" + (typeof navigator === "undefined" ? "unknown" : navigator.userAgent),
    "",
    "最近崩溃记录：",
    ...formatCrashEntries(readCrashLog(5)).slice(-5),
  ];
  try {
    await navigator.clipboard.writeText(lines.join("\n"));
    showToast("诊断信息已复制");
  } catch {
    showToast("复制失败，请记录屏幕上的错误信息", { type: "error" });
  }
}

export function reportBoundaryCrash(scope: string, error: unknown, componentStack: string): void {
  reportCrash({ scope: "boundary:" + scope, message: error,
    stack: (error instanceof Error ? error.stack ?? "" : "") + "\n组件栈:" + componentStack });
}
