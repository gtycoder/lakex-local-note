/**
 * 生产用 CPU 任务客户端：Electron 主进程 → utilityProcess；其它环境 / 启动失败 → 进程内回退。
 *
 * - 本模块不静态 import electron / unpdf / mammoth / read-excel-file：Electron 运行时经
 *   createRequire 按需取 utilityProcess，进程内回退实现经动态 import 加载 cpuTaskRunner；
 * - 首次任务才 fork worker（懒启动），不阻塞 app ready；进程退出钩子只回收子进程；
 * - 非 Electron（vitest / 纯 Node）下 spawner 返回 null ⇒ 宿主永久走进程内回退并警告一次。
 */
import path from "node:path";
import { createRequire } from "node:module";
import { ELECTRON_CPU_TASK_WORKER_FILE } from "./buildTarget.js";
import { CpuTaskHost, type CpuTaskRunOptions, type CpuWorkerProcess } from "./cpuTaskHost.js";
import type { CpuTaskKind, CpuTaskPayloads, CpuTaskResults } from "./cpuTaskProtocol.js";

type ElectronModule = typeof import("electron");

interface ElectronRuntime {
  app: ElectronModule["app"];
  utilityProcess: ElectronModule["utilityProcess"];
}

let electronRuntimeCache: ElectronRuntime | null | undefined;

function electronRuntime(): ElectronRuntime | null {
  if (electronRuntimeCache !== undefined) return electronRuntimeCache;
  if (!process.versions.electron) {
    electronRuntimeCache = null;
    return null;
  }
  try {
    const require = createRequire(import.meta.url);
    const electron = require("electron") as ElectronModule;
    electronRuntimeCache = electron.app && electron.utilityProcess
      ? { app: electron.app, utilityProcess: electron.utilityProcess }
      : null;
  } catch {
    electronRuntimeCache = null;
  }
  return electronRuntimeCache;
}

function spawnElectronCpuTaskWorker(): CpuWorkerProcess | null {
  const electron = electronRuntime();
  if (!electron) return null;
  if (!electron.app.isReady()) {
    // utilityProcess.fork 只能在 app ready 之后；抛错走宿主「启动失败→冷却后重试」分支，
    // 不在这里阻塞等待（调用方都是就绪后的 IPC，正常不会走到）。
    throw new Error("Electron app 尚未 ready，utilityProcess 暂时不可用");
  }
  const workerPath = path.join(electron.app.getAppPath(), ELECTRON_CPU_TASK_WORKER_FILE);
  // 每次真正 fork 才留一行（懒启动/崩溃重建，低频）；打包后经 console bridge 落 info 日志，便于验收与排障。
  console.info("[cpu-task] 启动 utilityProcess worker：" + workerPath);
  const child = electron.utilityProcess.fork(workerPath, [], {
    serviceName: "LakexLocalNote CPU Task",
    stdio: ["ignore", "inherit", "inherit"],
  });
  return child as unknown as CpuWorkerProcess;
}

async function runCpuTaskInProcess(kind: CpuTaskKind, payload: unknown): Promise<unknown> {
  const runner = await import("./cpuTaskRunner.js");
  return runner.runCpuTask(kind, payload as CpuTaskPayloads[CpuTaskKind]);
}

const host = new CpuTaskHost({
  spawnWorker: spawnElectronCpuTaskWorker,
  fallback: runCpuTaskInProcess,
});

process.once("exit", () => host.shutdownWorker());

/** 统一入口：pdfText / documentImportScan 共用这一份 host（单 worker、懒启动、可复用）。 */
export function runCpuTask<K extends CpuTaskKind>(
  kind: K,
  payload: CpuTaskPayloads[K],
  options?: CpuTaskRunOptions,
): Promise<CpuTaskResults[K]> {
  return host.run(kind, payload, options);
}
