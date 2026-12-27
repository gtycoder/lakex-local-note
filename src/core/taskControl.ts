/**
 * 长任务统一控制契约（主进程 / 渲染层 / 测试共用；纯逻辑，不依赖 node:* / electron）。
 *
 * - 取消：主进程内部用标准 AbortSignal（AbortController.abort()）；跨 IPC 不能传 AbortSignal，
 *   所以渲染层生成 taskId 随长任务参数传入，再用 `cancel_task(taskId)` 让主进程 abort 对应 controller。
 * - 错误：统一 name = "AbortError"（TaskCancelledError），调用方用 isTaskAbortError 判定，
 *   不要按 message 文案匹配；跨 IPC 的 name 由 IPC envelope 保真。经 Electron contextBridge 时
 *   Error.name 可能被剥离（只保留 message）⇒ preload 在 message 尾部追加 ABORT_ERROR_MARKER 兜底，
 *   展示文案前由 nativeErrors 剥离；真实 name=AbortError（同进程/普通 DOMException）照常识别。
 * - 进度：各长任务自己的 onProgress 回调 + 同名事件频道（纯对象，可结构化克隆）。
 * - 安全检查点：只在可原子的收尾位置 throwIfTaskAborted（网络批次之间 / 写盘前 / 原子提交点）；
 *   不可抢占的同步段（SQLite VACUUM INTO、单次 S3 批删）会执行到下一个安全点再放弃结果。
 */
export const TASK_CANCELLED_MESSAGE = "任务已取消";
/** contextBridge 只保留 message 时，AbortError 的兜底标记（electron/preload.cjs 同步写入）。 */
export const ABORT_ERROR_MARKER = "__LAKE_ABORT_ERROR__";

export class TaskCancelledError extends Error {
  constructor(message: string = TASK_CANCELLED_MESSAGE) {
    super(message);
    this.name = "AbortError";
  }
}

/** 仅按标准 name 判取消（跨进程 / 跨实现都能识别；不看错误类原型）。 */
export function isTaskAbortError(error: unknown): error is Error {
  if (typeof error !== "object" || error === null) return false;
  const value = error as { name?: unknown; message?: unknown };
  if (value.name === "AbortError") return true;
  // Electron contextBridge 只保留 message：preload 对 AbortError 追加标记（见文件头）。
  return typeof value.message === "string" && value.message.includes(ABORT_ERROR_MARKER);
}

/** 在安全点检查取消；已取消则抛出 name=AbortError 的 TaskCancelledError。 */
export function throwIfTaskAborted(signal: AbortSignal | undefined, message: string = TASK_CANCELLED_MESSAGE): void {
  if (signal?.aborted) throw new TaskCancelledError(message);
}

let taskCounter = 0;

/** 生成跨 IPC 的任务 id（渲染层随长任务参数传入；cancel_task 用它定位）。 */
export function createTaskId(prefix = "task"): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") return prefix + "-" + cryptoObj.randomUUID();
  taskCounter += 1;
  return prefix + "-" + Date.now().toString(36) + "-" + taskCounter.toString(36);
}

/** 数据库备份进度（主进程 electron/autoBackup.ts → 渲染层进度事件）。 */
export type BackupProgressPhase = "prepare" | "main" | "main-verified" | "quick" | "quick-verified" | "rotate" | "done";
export interface BackupProgress {
  phase: BackupProgressPhase;
}
