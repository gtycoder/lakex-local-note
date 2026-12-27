/**
 * 主进程 CPU 重任务宿主（与 Electron 解耦，spawner / 进程内回退都可注入）。
 *
 * 策略（唯一实现，pdfText / documentImportScan 共用）：
 * 1. 懒启动：首个任务才 fork；单 worker 串行处理并复用；就绪握手 5s 超时；
 * 2. 有界：待处理队列默认最多 32 个；超出的任务回退主进程内执行并警告一次（不丢任务、不扩大 worker 队列）；
 * 3. 超时：任务开始执行后才计时；worker 超时 = kill 掉（CPU 停不下来只能回收进程）并拒绝本次任务；
 *    进程内回退无法抢占，超时只拒绝调用方，底层计算继续（与迁移前 pdfText.withTimeout 同语义）；
 * 4. 取消：AbortSignal 取消排队任务（移出队列）；取消 worker 内任务同样 kill worker；
 * 5. 崩溃：已就绪 worker 异常退出 ⇒ 当前任务在新 worker 上重试一次（maxCrashRetries=1），
 *    再次失败则以 CpuTaskWorkerCrashError 显式拒绝；排队任务继续由新 worker 处理；
 * 6. 启动失败（spawn 抛错 / 启动超时 / 未就绪即退出）⇒ 当前队列全部回退进程内执行，
 *    记录一次警告，冷却 60s 后再尝试 worker（避免反复 fork）；spawner 返回 null 视为
 *    环境不支持（非 Electron / 单测），直接永久回退进程内，同样只警告一次。
 */
import type {
  CpuTaskErrorInfo,
  CpuTaskKind,
  CpuTaskPayloads,
  CpuTaskRequest,
  CpuTaskResults,
} from "./cpuTaskProtocol.js";
import { isCpuTaskReadyMessage, isCpuTaskResponse } from "./cpuTaskProtocol.js";
import { TaskCancelledError } from "../src/core/taskControl.js";

/** Electron UtilityProcess 的最小结构接口（测试可传替身）。 */
export interface CpuWorkerProcess {
  postMessage(message: unknown): void;
  kill(): unknown;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "exit", listener: (code: number | null) => void): unknown;
  on(event: "error", listener: (...args: unknown[]) => void): unknown;
}

export interface CpuTaskRunOptions {
  /** 从任务真正开始执行（派发给 worker 或进入进程内回退）起计时；未设置则不超时。 */
  timeoutMs?: number;
  /** 超时错误文案（调用方用于保持既有用户可见语义）。 */
  timeoutMessage?: string;
  signal?: AbortSignal;
}

export interface CpuTaskHostOptions {
  /** 返回 null = 当前环境不支持 worker（永久回退进程内）；抛错 = 本次启动失败（冷却后重试）。 */
  spawnWorker: () => CpuWorkerProcess | null;
  /** 进程内实现（非 Electron / worker 不可用 / 启动失败时使用）。 */
  fallback: (kind: CpuTaskKind, payload: unknown) => Promise<unknown>;
  warn?: (message: string) => void;
  startupTimeoutMs?: number;
  failedStartupCooldownMs?: number;
  maxPending?: number;
  maxCrashRetries?: number;
}

export class CpuTaskTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CpuTaskTimeoutError";
  }
}

/** 与统一任务契约同源：name = "AbortError"，可被 isTaskAbortError 识别。 */
export class CpuTaskCancelledError extends TaskCancelledError {
  constructor() {
    super("CPU 任务已取消");
  }
}

export class CpuTaskWorkerCrashError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CpuTaskWorkerCrashError";
  }
}

/** worker 里抛出的错误跨进程后的还原形态；appErrorKind 用于重建 AppError。 */
export class CpuTaskRemoteError extends Error {
  readonly appErrorKind: string | undefined;
  constructor(info: CpuTaskErrorInfo) {
    super(info.message);
    this.name = info.name || "Error";
    this.appErrorKind = info.appErrorKind;
  }
}

type JobState = "queued" | "worker" | "fallback" | "done";

interface Job {
  id: number;
  kind: CpuTaskKind;
  payload: unknown;
  timeoutMs: number | undefined;
  timeoutMessage: string | undefined;
  signal: AbortSignal | undefined;
  attempts: number;
  state: JobState;
  timer: ReturnType<typeof setTimeout> | undefined;
  onAbort: (() => void) | undefined;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

interface WorkerState {
  proc: CpuWorkerProcess;
  ready: boolean;
  discarded: boolean;
  readyTimer: ReturnType<typeof setTimeout> | undefined;
  running: Job | null;
}

const DEFAULT_STARTUP_TIMEOUT_MS = 5_000;
const DEFAULT_FAILED_STARTUP_COOLDOWN_MS = 60_000;
const DEFAULT_MAX_PENDING = 32;
const DEFAULT_MAX_CRASH_RETRIES = 1;

function displayError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export class CpuTaskHost {
  private readonly spawnWorker: () => CpuWorkerProcess | null;
  private readonly fallback: (kind: CpuTaskKind, payload: unknown) => Promise<unknown>;
  private readonly warn: (message: string) => void;
  private readonly startupTimeoutMs: number;
  private readonly failedStartupCooldownMs: number;
  private readonly maxPending: number;
  private readonly maxCrashRetries: number;
  private nextId = 1;
  private readonly queue: Job[] = [];
  private readonly fallbackJobs = new Set<Job>();
  private worker: WorkerState | null = null;
  private workerUnsupported = false;
  private cooldownUntil = 0;
  private warnedFallback = false;
  private warnedQueueOverflow = false;
  private disposed = false;

  constructor(options: CpuTaskHostOptions) {
    this.spawnWorker = options.spawnWorker;
    this.fallback = options.fallback;
    this.warn = options.warn ?? ((message) => console.warn(message));
    this.startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
    this.failedStartupCooldownMs = options.failedStartupCooldownMs ?? DEFAULT_FAILED_STARTUP_COOLDOWN_MS;
    this.maxPending = Math.max(1, options.maxPending ?? DEFAULT_MAX_PENDING);
    this.maxCrashRetries = Math.max(0, options.maxCrashRetries ?? DEFAULT_MAX_CRASH_RETRIES);
  }

  /** 提交任务并等待结果（自动选择 worker / 进程内回退）。 */
  run<K extends CpuTaskKind>(kind: K, payload: CpuTaskPayloads[K], options: CpuTaskRunOptions = {}): Promise<CpuTaskResults[K]> {
    if (this.disposed) return Promise.reject(new CpuTaskCancelledError());
    if (options.signal?.aborted) return Promise.reject(new CpuTaskCancelledError());
    return new Promise<CpuTaskResults[K]>((resolve, reject) => {
      const job: Job = {
        id: this.nextId++,
        kind,
        payload,
        timeoutMs: options.timeoutMs,
        timeoutMessage: options.timeoutMessage,
        signal: options.signal,
        attempts: 0,
        state: "queued",
        timer: undefined,
        onAbort: undefined,
        resolve: resolve as (value: unknown) => void,
        reject,
      };
      if (job.signal) {
        job.onAbort = () => this.cancelJob(job);
        job.signal.addEventListener("abort", job.onAbort, { once: true });
      }
      if (!this.worker && this.shouldFallbackImmediately()) {
        this.startFallback(job);
        return;
      }
      const pendingCount = this.queue.length + (this.worker?.running ? 1 : 0);
      if (pendingCount >= this.maxPending) {
        this.warnQueueOverflowOnce();
        this.startFallback(job);
        return;
      }
      this.queue.push(job);
      if (this.worker) this.dispatch();
      else this.startWorker();
    });
  }

  /** 进程退出钩子用：回收子进程（不等待/不拒绝未完成任务）。 */
  shutdownWorker(): void {
    const state = this.worker;
    if (!state) return;
    state.running = null;
    this.discardWorker(state);
  }

  /** 测试/宿主关闭用：取消未完成任务并 kill worker。 */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const state = this.worker;
    if (state) {
      const running = state.running;
      state.running = null;
      if (running && running.state === "worker") {
        this.clearJobWatch(running);
        running.state = "done";
        running.reject(new CpuTaskCancelledError());
      }
      this.discardWorker(state);
    }
    for (const job of this.queue.splice(0)) {
      if (job.state !== "queued") continue;
      this.clearJobWatch(job);
      job.state = "done";
      job.reject(new CpuTaskCancelledError());
    }
    for (const job of this.fallbackJobs) {
      if (job.state !== "fallback") continue;
      this.clearJobWatch(job);
      job.state = "done";
      job.reject(new CpuTaskCancelledError());
    }
    this.fallbackJobs.clear();
  }

  private shouldFallbackImmediately(): boolean {
    return this.workerUnsupported || Date.now() < this.cooldownUntil;
  }

  private warnFallbackOnce(reason: string): void {
    if (this.warnedFallback) return;
    this.warnedFallback = true;
    this.warn("[cpu-task] " + reason + "；CPU 重任务回退到主进程内执行（本进程只警告一次）");
  }

  private warnQueueOverflowOnce(): void {
    if (this.warnedQueueOverflow) return;
    this.warnedQueueOverflow = true;
    this.warn("[cpu-task] worker 待处理队列已达上限（" + this.maxPending + "）；后续任务改在主进程内执行（本进程只警告一次）");
  }

  private startWorker(): void {
    if (this.disposed || this.worker) return;
    if (this.shouldFallbackImmediately()) {
      this.fallbackQueued();
      return;
    }
    let proc: CpuWorkerProcess | null;
    try {
      proc = this.spawnWorker();
    } catch (error) {
      this.onStartupFailure(error);
      return;
    }
    if (!proc) {
      this.workerUnsupported = true;
      this.warnFallbackOnce("当前环境没有 Electron utilityProcess");
      this.fallbackQueued();
      return;
    }
    const state: WorkerState = { proc, ready: false, discarded: false, readyTimer: undefined, running: null };
    this.worker = state;
    proc.on("message", (message) => this.onWorkerMessage(state, message));
    proc.on("exit", (code) => this.onWorkerExit(state, code));
    proc.on("error", (error) => this.onWorkerError(state, error));
    state.readyTimer = setTimeout(() => {
      if (this.worker === state && !state.ready) this.onStartupFailure(new Error("worker 启动超时（" + this.startupTimeoutMs + "ms 未就绪）"));
    }, this.startupTimeoutMs);
    state.readyTimer.unref?.();
  }

  private onStartupFailure(error: unknown): void {
    const state = this.worker;
    if (state) this.discardWorker(state);
    this.cooldownUntil = Date.now() + this.failedStartupCooldownMs;
    this.warnFallbackOnce("worker 启动失败：" + displayError(error));
    this.fallbackQueued();
  }

  private onWorkerMessage(state: WorkerState, raw: unknown): void {
    if (state.discarded || this.worker !== state) return;
    if (isCpuTaskReadyMessage(raw)) {
      if (state.ready) return;
      state.ready = true;
      if (state.readyTimer) { clearTimeout(state.readyTimer); state.readyTimer = undefined; }
      this.dispatch();
      return;
    }
    if (!isCpuTaskResponse(raw)) return;
    const job = state.running;
    if (!job || job.id !== raw.id) return;
    state.running = null;
    this.clearJobWatch(job);
    job.state = "done";
    if (raw.ok) job.resolve(raw.result);
    else job.reject(new CpuTaskRemoteError(raw.error));
    this.dispatch();
  }

  private dispatch(): void {
    const state = this.worker;
    if (!state || !state.ready || state.running || state.discarded) return;
    const job = this.queue.shift();
    if (!job) return;
    if (job.state !== "queued") {
      this.dispatch();
      return;
    }
    state.running = job;
    job.state = "worker";
    this.armJobWatch(job, () => this.onJobTimeout(job));
    try {
      const request: CpuTaskRequest = { id: job.id, kind: job.kind, payload: job.payload } as CpuTaskRequest;
      state.proc.postMessage(request);
    } catch (error) {
      this.handleWorkerLost(state, error);
    }
  }

  private armJobWatch(job: Job, onTimeout: () => void): void {
    if (job.timeoutMs === undefined || job.timeoutMs <= 0) return;
    job.timer = setTimeout(onTimeout, job.timeoutMs);
    job.timer.unref?.();
  }

  private clearJobWatch(job: Job): void {
    if (job.timer) {
      clearTimeout(job.timer);
      job.timer = undefined;
    }
    if (job.signal && job.onAbort) {
      job.signal.removeEventListener("abort", job.onAbort);
      job.onAbort = undefined;
    }
  }

  private timeoutErrorOf(job: Job): CpuTaskTimeoutError {
    return new CpuTaskTimeoutError(job.timeoutMessage ?? ("CPU 任务执行超时（" + String(job.timeoutMs ?? 0) + "ms）"));
  }

  private onJobTimeout(job: Job): void {
    job.timer = undefined;
    if (job.state === "worker") {
      const state = this.worker;
      if (!state || state.running !== job) return;
      this.clearJobWatch(job);
      state.running = null;
      job.state = "done";
      job.reject(this.timeoutErrorOf(job));
      this.discardWorker(state);
      this.resumeQueue();
      return;
    }
    if (job.state === "fallback") {
      // 进程内无法抢占：只拒绝调用方，底层 Promise 继续跑完并被忽略。
      this.fallbackJobs.delete(job);
      this.clearJobWatch(job);
      job.state = "done";
      job.reject(this.timeoutErrorOf(job));
    }
  }

  private cancelJob(job: Job): void {
    if (job.state === "done") return;
    if (job.state === "queued") {
      const index = this.queue.indexOf(job);
      if (index >= 0) this.queue.splice(index, 1);
      this.clearJobWatch(job);
      job.state = "done";
      job.reject(new CpuTaskCancelledError());
      return;
    }
    if (job.state === "fallback") {
      this.fallbackJobs.delete(job);
      this.clearJobWatch(job);
      job.state = "done";
      job.reject(new CpuTaskCancelledError());
      return;
    }
    const state = this.worker;
    if (!state || state.running !== job) return;
    this.clearJobWatch(job);
    state.running = null;
    job.state = "done";
    job.reject(new CpuTaskCancelledError());
    this.discardWorker(state);
    this.resumeQueue();
  }

  private onWorkerExit(state: WorkerState, code: number | null): void {
    if (state.discarded || this.worker !== state) return;
    if (!state.ready) {
      this.onStartupFailure(new Error("worker 未就绪即退出（退出码 " + String(code) + "）"));
      return;
    }
    this.handleWorkerLost(state, new Error("worker 异常退出（退出码 " + String(code) + "）"));
  }

  private onWorkerError(state: WorkerState, error: unknown): void {
    if (state.discarded || this.worker !== state) return;
    if (!state.ready) {
      this.onStartupFailure(error);
      return;
    }
    this.handleWorkerLost(state, error);
  }

  private handleWorkerLost(state: WorkerState, error: unknown): void {
    if (state.discarded || this.worker !== state) return;
    const job = state.running;
    state.running = null;
    this.discardWorker(state);
    if (job && job.state === "worker") {
      this.clearJobWatch(job);
      job.attempts += 1;
      if (job.attempts <= this.maxCrashRetries) {
        job.state = "queued";
        this.queue.unshift(job);
      } else {
        job.state = "done";
        job.reject(new CpuTaskWorkerCrashError("CPU 任务 worker 异常终止：" + displayError(error)));
      }
    }
    this.resumeQueue();
  }

  private discardWorker(state: WorkerState): void {
    state.discarded = true;
    if (state.readyTimer) {
      clearTimeout(state.readyTimer);
      state.readyTimer = undefined;
    }
    if (this.worker === state) this.worker = null;
    try { state.proc.kill(); } catch { /* 已退出 */ }
  }

  private resumeQueue(): void {
    if (this.disposed || this.worker) return;
    if (this.queue.length === 0) return;
    if (this.shouldFallbackImmediately()) {
      this.fallbackQueued();
      return;
    }
    this.startWorker();
  }

  private fallbackQueued(): void {
    const jobs = this.queue.splice(0);
    for (const job of jobs) this.startFallback(job);
  }

  private startFallback(job: Job): void {
    if (job.state !== "queued") return;
    job.state = "fallback";
    this.fallbackJobs.add(job);
    this.armJobWatch(job, () => this.onJobTimeout(job));
    Promise.resolve()
      .then(() => this.fallback(job.kind, job.payload))
      .then((result) => {
        if (job.state !== "fallback") return;
        this.fallbackJobs.delete(job);
        this.clearJobWatch(job);
        job.state = "done";
        job.resolve(result);
      }, (error) => {
        if (job.state !== "fallback") return;
        this.fallbackJobs.delete(job);
        this.clearJobWatch(job);
        job.state = "done";
        job.reject(toError(error));
      });
  }
}
