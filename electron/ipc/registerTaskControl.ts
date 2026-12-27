/** 长任务取消通道：cancel_task(taskId) → 主进程 AbortController.abort()。 */
import { IpcInputError } from "../ipcLimits.js";
import type { IpcRegistrar } from "./registrar.js";
import { cancelTrackedTask } from "./taskRegistry.js";

export function registerTaskControlIpc(ipc: IpcRegistrar): void {
  ipc.handle("cancel_task", (taskId: string) => {
    if (typeof taskId !== "string" || !taskId.trim() || taskId.length > 256) throw new IpcInputError("任务 id 无效");
    return cancelTrackedTask(taskId);
  });
}
