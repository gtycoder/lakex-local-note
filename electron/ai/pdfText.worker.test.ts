import { beforeEach, describe, expect, it, vi } from "vitest";

// 模拟「Electron worker 路径」：只验证 pdfText 对宿主错误类型的还原，不触碰真实 utilityProcess。
const mocks = vi.hoisted(() => ({ runCpuTask: vi.fn() }));
vi.mock("../cpuTaskClient.js", () => ({ runCpuTask: mocks.runCpuTask }));

const { CpuTaskRemoteError, CpuTaskTimeoutError, CpuTaskWorkerCrashError } = await import("../cpuTaskHost.js");
const { clearPdfTextCache, extractPdfText } = await import("./pdfText.js");

beforeEach(() => {
  mocks.runCpuTask.mockReset();
  clearPdfTextCache();
});

describe("PDF 文本抽取：worker 错误 → 既有用户可见语义", () => {
  it("宿主超时还原为 AppError（InvalidInput / 读取 PDF 超时）", async () => {
    mocks.runCpuTask.mockRejectedValue(new CpuTaskTimeoutError("内部超时文案"));
    await expect(extractPdfText(Buffer.from("%PDF-1.4"))).rejects.toMatchObject({
      name: "AppError", kind: "InvalidInput", message: "读取 PDF 超时",
    });
  });

  it("worker 里的 AppError(InvalidInput) 跨进程后仍是 AppError；其它 worker 失败原样抛出", async () => {
    mocks.runCpuTask.mockRejectedValueOnce(new CpuTaskRemoteError({
      name: "AppError", message: "PDF 里没有可提取的文字（可能是扫描件）", appErrorKind: "InvalidInput",
    }));
    await expect(extractPdfText(Buffer.from("%PDF-1.4"))).rejects.toMatchObject({
      name: "AppError", kind: "InvalidInput", message: "PDF 里没有可提取的文字（可能是扫描件）",
    });

    mocks.runCpuTask.mockRejectedValueOnce(new CpuTaskWorkerCrashError("CPU 任务 worker 异常终止：exit 137"));
    await expect(extractPdfText(Buffer.from("%PDF-1.4"))).rejects.toBeInstanceOf(CpuTaskWorkerCrashError);
  });

  it("缓存命中不进入 worker；成功结果按原样缓存并返回", async () => {
    mocks.runCpuTask.mockResolvedValue({ text: "cached from worker", pages: 3, truncated: false });
    await expect(extractPdfText(Buffer.from("%PDF-1.4"), "note/file.pdf/12")).resolves.toEqual({
      text: "cached from worker", pages: 3, truncated: false,
    });
    await expect(extractPdfText(Buffer.from("%PDF-1.4"), "note/file.pdf/12")).resolves.toEqual({
      text: "cached from worker", pages: 3, truncated: false,
    });
    expect(mocks.runCpuTask).toHaveBeenCalledTimes(1);
  });
});
