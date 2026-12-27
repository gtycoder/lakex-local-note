import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AppError } from "../src/core/storeErrors.js";
import { attachCpuTaskWorker, runCpuTask, serializeCpuTaskError, type CpuTaskWorkerPort } from "./cpuTaskRunner.js";

/** 内嵌最小 PDF（与 pdfLocalAttachment.integration.test.ts 同一份 1 页 Helvetica 文本）。 */
const PDF_BASE64 = "JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSA1IDAgUiA+PiA+PiAvQ29udGVudHMgNCAwIFIgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCAzNjggPj4Kc3RyZWFtCkJUCi9GMSAxMiBUZgo3MiA3NjAgVGQKKFBoYXNlIDIgUERGIEF0dGFjaG1lbnQgU2FtcGxlKSBUagowIC0yMCBUZAooVGhpcyBQREYgaXMgdXNlZCB0byB2ZXJpZnkgQUkgd3JpdGluZyBhdHRhY2htZW50IHBhcnNpbmcuKSBUagowIC0yMCBUZAooS2V5IHBvaW50OiBQREYgdGV4dCBpcyBleHRyYWN0ZWQgaW4gdGhlIG1haW4gcHJvY2VzcywpIFRqCjAgLTIwIFRkCih0aGVuIHNlbnQgdG8gdGhlIHByb3ZpZGVyIGFzIGEgcGxhaW4gdGV4dCBibG9jayB3aXRoIGZpbGVuYW1lIGFuZCBwYWdlIGNvdW50LikgVGoKMCAtMjAgVGQKKEJ1ZGdldDogbWF4IDMyTUIgc291cmNlLCA2MDAwMCBjaGFycyBleHRyYWN0ZWQsIDEwcyB0aW1lb3V0LikgVGoKRVQKZW5kc3RyZWFtCmVuZG9iago1IDAgb2JqCjw8IC9UeXBlIC9Gb250IC9TdWJ0eXBlIC9UeXBlMSAvQmFzZUZvbnQgL0hlbHZldGljYSA+PgplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQxIDAwMDAwIG4gCjAwMDAwMDA2NTkgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo3MjkKJSVFT0YK";

interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: { name?: string; message: string; appErrorKind?: string };
}

/** 模拟 utilityProcess 的 process.parentPort：测试 worker 侧消息协议与真实解析。 */
function fakePort() {
  let listener: ((event: { data: unknown }) => void) | undefined;
  const posted: unknown[] = [];
  const waiters: Array<{ id: number; resolve: (response: WorkerResponse) => void }> = [];
  const port: CpuTaskWorkerPort = {
    on(_event, next) { listener = next; },
    postMessage(message) {
      posted.push(message);
      const response = message as Partial<WorkerResponse>;
      if (typeof response.id !== "number" || typeof response.ok !== "boolean") return;
      const index = waiters.findIndex((waiter) => waiter.id === response.id);
      if (index < 0) return;
      const [waiter] = waiters.splice(index, 1);
      waiter.resolve(response as WorkerResponse);
    },
  };
  return {
    port,
    posted,
    send(data: unknown) { listener?.({ data }); },
    request(request: { id: number; kind: string; payload: unknown }): Promise<WorkerResponse> {
      return new Promise((resolve) => {
        waiters.push({ id: request.id, resolve });
        listener?.({ data: request });
      });
    },
  };
}

describe("CPU worker 入口（cpuTaskRunner.ts）：握手 / 请求响应 / 错误序列化", () => {
  it("attach 后立即通知 ready；PDF 请求通过真实 unpdf 返回结果", async () => {
    const harness = fakePort();
    attachCpuTaskWorker(harness.port);
    expect(harness.posted[0]).toEqual({ ready: true });
    const response = await harness.request({
      id: 7,
      kind: "pdfText",
      payload: { bytes: new Uint8Array(Buffer.from(PDF_BASE64, "base64")) },
    });
    expect(response).toMatchObject({ id: 7, ok: true, result: { pages: 1, truncated: false } });
    expect((response.result as { text: string }).text).toContain("Phase 2 PDF Attachment Sample");
  });

  it("任务抛错时回 ok:false（不挂起、不带崩 worker）；非法消息直接忽略", async () => {
    const harness = fakePort();
    attachCpuTaskWorker(harness.port);
    const before = harness.posted.length;
    harness.send({ nonsense: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(harness.posted).toHaveLength(before);
    const missing = path.join(os.tmpdir(), "lake-cpu-task-missing-" + process.pid + ".docx");
    const response = await harness.request({ id: 8, kind: "docxDescribe", payload: { absPath: missing } });
    expect(response).toMatchObject({ id: 8, ok: false });
    expect(response.error?.message).toBeTruthy();
    expect(response.error?.appErrorKind).toBeUndefined();
    // worker 仍可继续服务下一个请求
    const invalidFile = path.join(os.tmpdir(), "lake-cpu-task-empty-" + process.pid + ".xlsx");
    fs.writeFileSync(invalidFile, Buffer.from("not a zip"));
    try {
      const second = await harness.request({ id: 9, kind: "xlsxDescribe", payload: { absPath: invalidFile } });
      expect(second).toMatchObject({ id: 9, ok: false });
    } finally {
      fs.rmSync(invalidFile, { force: true });
    }
  });

  it("serializeCpuTaskError 保留 AppError 的 kind；未知任务名显式报错", async () => {
    expect(serializeCpuTaskError(new AppError("InvalidInput", "PDF 里没有可提取的文字（可能是扫描件）"))).toEqual({
      name: "AppError",
      message: "PDF 里没有可提取的文字（可能是扫描件）",
      appErrorKind: "InvalidInput",
    });
    expect(serializeCpuTaskError(new TypeError("bad"))).toEqual({ name: "TypeError", message: "bad" });
    expect(serializeCpuTaskError("raw")).toEqual({ message: "raw" });
    await expect(runCpuTask("unknown" as never, {} as never)).rejects.toMatchObject({ name: "AppError" });
  });
});
