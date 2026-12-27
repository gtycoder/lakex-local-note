import { describe, expect, it, vi } from "vitest";
import {
  CpuTaskCancelledError,
  CpuTaskHost,
  CpuTaskRemoteError,
  CpuTaskTimeoutError,
  CpuTaskWorkerCrashError,
  type CpuWorkerProcess,
} from "./cpuTaskHost.js";

/** 可注入 worker 替身：记录 postMessage，手动触发 ready/响应/退出/错误。 */
class FakeWorker implements CpuWorkerProcess {
  readonly posted: Array<{ id: number; kind: string; payload: unknown }> = [];
  killed = 0;
  onPost: ((message: { id: number; kind: string; payload: unknown }) => void) | undefined;
  private messageListeners: Array<(message: unknown) => void> = [];
  private exitListeners: Array<(code: number | null) => void> = [];
  private errorListeners: Array<(...args: unknown[]) => void> = [];
  on(event: string, listener: (...args: any[]) => void): this {
    if (event === "message") this.messageListeners.push(listener as (message: unknown) => void);
    else if (event === "exit") this.exitListeners.push(listener as (code: number | null) => void);
    else if (event === "error") this.errorListeners.push(listener as (...args: unknown[]) => void);
    return this;
  }
  postMessage(message: unknown): void {
    const request = message as { id: number; kind: string; payload: unknown };
    this.posted.push(request);
    this.onPost?.(request);
  }
  kill(): boolean {
    this.killed += 1;
    return true;
  }
  emitMessage(message: unknown): void {
    for (const listener of this.messageListeners) listener(message);
  }
  emitExit(code: number | null): void {
    for (const listener of this.exitListeners) listener(code);
  }
}

function workerPool() {
  const workers: FakeWorker[] = [];
  const spawnWorker = vi.fn(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  return { workers, spawnWorker };
}

const PDF_PAYLOAD = { bytes: new Uint8Array([1, 2, 3]) };

describe("CpuTaskHost：worker 边界（成功 / 复用 / 懒启动）", () => {
  it("首个任务才 fork；ready 握手前不派发；同一 worker 复用到后续任务", async () => {
    const { workers, spawnWorker } = workerPool();
    const fallback = vi.fn(async () => ({ text: "fallback", pages: 0, truncated: false }));
    const warn = vi.fn();
    const host = new CpuTaskHost({ spawnWorker, fallback, warn, startupTimeoutMs: 500 });
    expect(spawnWorker).not.toHaveBeenCalled();

    const first = host.run("pdfText", PDF_PAYLOAD, { timeoutMs: 1000 });
    expect(spawnWorker).toHaveBeenCalledTimes(1);
    const worker = workers[0];
    expect(worker.posted).toHaveLength(0);
    worker.emitMessage({ ready: true });
    expect(worker.posted).toHaveLength(1);
    expect(worker.posted[0]).toMatchObject({ kind: "pdfText", payload: PDF_PAYLOAD });
    worker.emitMessage({ id: worker.posted[0].id, ok: true, result: { text: "hello", pages: 2, truncated: false } });
    await expect(first).resolves.toEqual({ text: "hello", pages: 2, truncated: false });

    const second = host.run("pdfText", { bytes: new Uint8Array([9]) }, { timeoutMs: 1000 });
    expect(spawnWorker).toHaveBeenCalledTimes(1);
    expect(worker.posted).toHaveLength(2);
    worker.emitMessage({ id: worker.posted[1].id, ok: true, result: { text: "again", pages: 1, truncated: false } });
    await expect(second).resolves.toEqual({ text: "again", pages: 1, truncated: false });
    expect(fallback).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    host.dispose();
  });

  it("worker 的 ok:false 响应还原成 CpuTaskRemoteError（name / message / appErrorKind）", async () => {
    const { workers, spawnWorker } = workerPool();
    const host = new CpuTaskHost({ spawnWorker, fallback: vi.fn(), startupTimeoutMs: 500 });
    const pending = host.run("pdfText", PDF_PAYLOAD, { timeoutMs: 1000 });
    const worker = workers[0];
    worker.emitMessage({ ready: true });
    worker.emitMessage({
      id: worker.posted[0].id,
      ok: false,
      error: { name: "AppError", message: "PDF 里没有可提取的文字（可能是扫描件）", appErrorKind: "InvalidInput" },
    });
    const error = await pending.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(CpuTaskRemoteError);
    expect(error).toMatchObject({ name: "AppError", message: expect.stringContaining("扫描件"), appErrorKind: "InvalidInput" });
    host.dispose();
  });
});

describe("CpuTaskHost：不可用 / 启动失败回退（不静默丢任务，只警告一次）", () => {
  it("spawner 返回 null（非 Electron / 测试环境）：直接进程内执行，重复调用不再尝试 spawn", async () => {
    const spawnWorker = vi.fn(() => null);
    const fallback = vi.fn(async (kind: string, payload: unknown) => ({ kind, payload }));
    const warn = vi.fn();
    const host = new CpuTaskHost({ spawnWorker, fallback, warn });
    await expect(host.run("docxDescribe", { absPath: "/a.docx" })).resolves.toEqual({ kind: "docxDescribe", payload: { absPath: "/a.docx" } });
    await expect(host.run("xlsxDescribe", { absPath: "/b.xlsx" })).resolves.toEqual({ kind: "xlsxDescribe", payload: { absPath: "/b.xlsx" } });
    expect(spawnWorker).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("utilityProcess");
  });

  it("fork 同步抛错：本次任务回退进程内，冷却期后重新尝试并恢复 worker，全程只警告一次", async () => {
    const workers: FakeWorker[] = [];
    const spawnWorker = vi.fn()
      .mockImplementationOnce(() => { throw new Error("fork boom"); })
      .mockImplementation(() => { const worker = new FakeWorker(); workers.push(worker); return worker; });
    const fallback = vi.fn(async () => "fallback-result");
    const warn = vi.fn();
    const host = new CpuTaskHost({ spawnWorker, fallback, warn, failedStartupCooldownMs: 200, startupTimeoutMs: 500 });
    await expect(host.run("docxDescribe", { absPath: "/a.docx" })).resolves.toBe("fallback-result");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("fork boom");

    await expect(host.run("docxDescribe", { absPath: "/b.docx" })).resolves.toBe("fallback-result");
    expect(spawnWorker).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setTimeout(resolve, 240));
    const pending = host.run("docxDescribe", { absPath: "/c.docx" }, { timeoutMs: 1000 });
    expect(spawnWorker).toHaveBeenCalledTimes(2);
    const worker = workers[0];
    worker.emitMessage({ ready: true });
    worker.emitMessage({ id: worker.posted[0].id, ok: true, result: { html: "<p>ok</p>" } });
    await expect(pending).resolves.toEqual({ html: "<p>ok</p>" });
    expect(fallback).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
    host.dispose();
  });

  it("worker 启动超时（无 ready 握手）：kill 并回退进程内", async () => {
    const { workers, spawnWorker } = workerPool();
    const fallback = vi.fn(async () => "fallback-result");
    const warn = vi.fn();
    const host = new CpuTaskHost({ spawnWorker, fallback, warn, startupTimeoutMs: 20 });
    await expect(host.run("pdfText", PDF_PAYLOAD)).resolves.toBe("fallback-result");
    expect(workers[0].killed).toBe(1);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("启动超时");
    host.dispose();
  });
});

describe("CpuTaskHost：超时 / 取消 / 崩溃 / 排队上限", () => {
  it("worker 任务超时：kill worker 并以 CpuTaskTimeoutError 拒绝；下一个任务重新拉起 worker 成功", async () => {
    const { workers, spawnWorker } = workerPool();
    const fallback = vi.fn(async () => "fallback");
    const host = new CpuTaskHost({ spawnWorker, fallback, startupTimeoutMs: 500 });
    const first = host.run("pdfText", PDF_PAYLOAD, { timeoutMs: 25, timeoutMessage: "读取 PDF 超时" });
    const worker = workers[0];
    worker.emitMessage({ ready: true });
    expect(worker.posted).toHaveLength(1);
    const error = await first.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(CpuTaskTimeoutError);
    expect((error as Error).message).toBe("读取 PDF 超时");
    expect(worker.killed).toBe(1);
    expect(fallback).not.toHaveBeenCalled();

    const second = host.run("docxDescribe", { absPath: "/b.docx" }, { timeoutMs: 1000 });
    expect(spawnWorker).toHaveBeenCalledTimes(2);
    const next = workers[1];
    next.emitMessage({ ready: true });
    next.emitMessage({ id: next.posted[0].id, ok: true, result: { html: "<p>retry</p>" } });
    await expect(second).resolves.toEqual({ html: "<p>retry</p>" });
    host.dispose();
  });

  it("worker 崩溃：当前任务在新 worker 上重试一次并成功；再连续崩溃则以 CpuTaskWorkerCrashError 拒绝", async () => {
    const { workers, spawnWorker } = workerPool();
    const fallback = vi.fn(async () => "fallback");
    const host = new CpuTaskHost({ spawnWorker, fallback, startupTimeoutMs: 500, maxCrashRetries: 1 });
    const first = host.run("pdfText", PDF_PAYLOAD, { timeoutMs: 2000 });
    const firstWorker = workers[0];
    firstWorker.emitMessage({ ready: true });
    firstWorker.emitExit(1);
    expect(spawnWorker).toHaveBeenCalledTimes(2);
    const retryWorker = workers[1];
    retryWorker.emitMessage({ ready: true });
    expect(retryWorker.posted).toHaveLength(1);
    retryWorker.emitMessage({ id: retryWorker.posted[0].id, ok: true, result: { text: "recovered", pages: 1, truncated: false } });
    await expect(first).resolves.toEqual({ text: "recovered", pages: 1, truncated: false });

    const failing = host.run("docxDescribe", { absPath: "/a.docx" }, { timeoutMs: 2000 });
    retryWorker.emitExit(1);
    expect(spawnWorker).toHaveBeenCalledTimes(3);
    const thirdWorker = workers[2];
    thirdWorker.emitMessage({ ready: true });
    thirdWorker.emitExit(137);
    const error = await failing.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(CpuTaskWorkerCrashError);
    expect((error as Error).message).toContain("异常终止");
    expect(fallback).not.toHaveBeenCalled();
    host.dispose();
  });

  it("取消：排队任务被移出队列；运行中任务取消会 kill worker，其它任务不受影响", async () => {
    const { workers, spawnWorker } = workerPool();
    const host = new CpuTaskHost({ spawnWorker, fallback: vi.fn(), startupTimeoutMs: 500 });
    const first = host.run("pdfText", PDF_PAYLOAD, { timeoutMs: 2000 });
    const worker = workers[0];
    worker.emitMessage({ ready: true });
    // ready 后首个任务立即派发（posted[0]）。
    const queueController = new AbortController();
    const queued = host.run("docxDescribe", { absPath: "/queued.docx" }, { timeoutMs: 2000, signal: queueController.signal });
    queueController.abort();
    await expect(queued).rejects.toBeInstanceOf(CpuTaskCancelledError);
    worker.emitMessage({ id: worker.posted[0].id, ok: true, result: { text: "first", pages: 1, truncated: false } });
    await expect(first).resolves.toEqual({ text: "first", pages: 1, truncated: false });
    expect(worker.posted).toHaveLength(1);

    const runController = new AbortController();
    const running = host.run("pdfText", PDF_PAYLOAD, { timeoutMs: 2000, signal: runController.signal });
    expect(worker.posted).toHaveLength(2);
    runController.abort();
    await expect(running).rejects.toBeInstanceOf(CpuTaskCancelledError);
    expect(worker.killed).toBe(1);
    const next = host.run("docxDescribe", { absPath: "/next.docx" }, { timeoutMs: 2000 });
    expect(spawnWorker).toHaveBeenCalledTimes(2);
    const nextWorker = workers[1];
    nextWorker.emitMessage({ ready: true });
    nextWorker.emitMessage({ id: nextWorker.posted[0].id, ok: true, result: { html: "<p>next</p>" } });
    await expect(next).resolves.toEqual({ html: "<p>next</p>" });
    host.dispose();
  });

  it("已取消的 signal：直接拒绝且不拉起 worker；进程内回退取消只拒绝调用方", async () => {
    const { spawnWorker } = workerPool();
    const host = new CpuTaskHost({ spawnWorker, fallback: vi.fn(), startupTimeoutMs: 500 });
    const pre = new AbortController();
    pre.abort();
    await expect(host.run("pdfText", PDF_PAYLOAD, { signal: pre.signal })).rejects.toBeInstanceOf(CpuTaskCancelledError);
    expect(spawnWorker).not.toHaveBeenCalled();

    const fallbackHost = new CpuTaskHost({ spawnWorker: () => null, fallback: () => new Promise(() => undefined), warn: () => {} });
    const running = new AbortController();
    const pending = fallbackHost.run("docxDescribe", { absPath: "/a.docx" }, { timeoutMs: 2000, signal: running.signal });
    running.abort();
    await expect(pending).rejects.toBeInstanceOf(CpuTaskCancelledError);
    host.dispose();
    fallbackHost.dispose();
  });

  it("等待队列有上限：超出 maxPending 的任务回退进程内（不丢任务、不扩大 worker 队列）", async () => {
    const { workers, spawnWorker } = workerPool();
    const fallback = vi.fn(async (_kind: string, payload: unknown) => ({ html: "<p>fallback " + (payload as { absPath: string }).absPath + "</p>" }));
    const warn = vi.fn();
    const host = new CpuTaskHost({ spawnWorker, fallback, warn, startupTimeoutMs: 500, maxPending: 2 });
    const first = host.run("docxDescribe", { absPath: "/1.docx" }, { timeoutMs: 2000 });
    const second = host.run("docxDescribe", { absPath: "/2.docx" }, { timeoutMs: 2000 });
    await expect(host.run("docxDescribe", { absPath: "/3.docx" }, { timeoutMs: 2000 })).resolves.toEqual({ html: "<p>fallback /3.docx</p>" });
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    const worker = workers[0];
    expect(worker.posted).toHaveLength(0);
    worker.emitMessage({ ready: true });
    expect(worker.posted).toHaveLength(1);
    worker.emitMessage({ id: worker.posted[0].id, ok: true, result: { html: "<p>1</p>" } });
    await expect(first).resolves.toEqual({ html: "<p>1</p>" });
    worker.emitMessage({ id: worker.posted[1].id, ok: true, result: { html: "<p>2</p>" } });
    await expect(second).resolves.toEqual({ html: "<p>2</p>" });
    expect(fallback).toHaveBeenCalledTimes(1);
    host.dispose();
  });
});
