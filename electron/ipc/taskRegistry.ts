/**
 * 主进程长任务注册表：把渲染层拿到的 taskId 映射到本进程内的 AbortController。
 * 跨 IPC 不能传 AbortSignal，所以 cancel_task(taskId) 是唯一取消入口；任务结束必须 finish() 清理登记。
 */
import { IpcInputError } from "../ipcLimits.js";

const activeTasks = new Map<string, AbortController>();

export interface TrackedTask {
  signal: AbortSignal;
  finish(): void;
}

/** 开始一个可取消任务；taskId 省略 = 不可从 IPC 取消（内部/测试调用）。 */
export function startTrackedTask(taskId: string | undefined): TrackedTask {
  const controller = new AbortController();
  if (taskId !== undefined) {
    if (activeTasks.has(taskId)) throw new IpcInputError("任务 id 已在使用中");
    activeTasks.set(taskId, controller);
  }
  return {
    signal: controller.signal,
    finish: () => {
      if (taskId !== undefined && activeTasks.get(taskId) === controller) activeTasks.delete(taskId);
    },
  };
}

/** 取消指定任务；无此任务/任务已结束返回 false（幂等）。 */
export function cancelTrackedTask(taskId: string): boolean {
  const controller = activeTasks.get(taskId);
  if (!controller) return false;
  controller.abort();
  return true;
}

/** 测试/诊断用：当前登记的任务数。 */
export function activeTrackedTaskCount(): number {
  return activeTasks.size;
}
