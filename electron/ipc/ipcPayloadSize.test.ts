import { describe, expect, it, vi } from "vitest";
import { estimateIpcPayloadSize, IPC_PAYLOAD_BYTE_CAP } from "./ipcPayloadSize.js";

describe("estimateIpcPayloadSize：有界载荷体量估算", () => {
  it("字符串按 UTF-8 字节、二进制按 byteLength、对象/数组递归累计", () => {
    expect(estimateIpcPayloadSize(["你好", { n: 1 }, new Uint8Array(10)])).toEqual({ bytes: 6 + 1 + 8 + 10, args: 3, capped: false });
    expect(estimateIpcPayloadSize([Buffer.alloc(32)])).toEqual({ bytes: 32, args: 1, capped: false });
    expect(estimateIpcPayloadSize([])).toEqual({ bytes: 0, args: 0, capped: false });
  });

  it("大二进制直接封顶并标 capped=true（O(1) 不遍历）", () => {
    const big = new Uint8Array(IPC_PAYLOAD_BYTE_CAP + 1);
    expect(estimateIpcPayloadSize([big])).toEqual({ bytes: IPC_PAYLOAD_BYTE_CAP, args: 1, capped: true });
  });

  it("超大字符串只扫描前缀（8K 字符）即封顶，不扫全串", () => {
    const huge = "a".repeat(20_000_000);
    const result = estimateIpcPayloadSize([huge]);
    expect(result.args).toBe(1);
    expect(result.capped).toBe(true);
    expect(result.bytes).toBe(8192);
  });

  it("绝不调用 JSON.stringify（避免巨大 payload 二次序列化）", () => {
    const stringify = vi.spyOn(JSON, "stringify");
    const payload = { content: "x".repeat(5_000_000), list: Array.from({ length: 5000 }, (_, i) => ({ i })) };
    const result = estimateIpcPayloadSize([payload]);
    expect(result.capped).toBe(true);
    expect(stringify).not.toHaveBeenCalled();
    stringify.mockRestore();
  });

  it("循环引用安全、深层/超多键会封顶", () => {
    const circular: Record<string, unknown> = { name: "x" };
    circular.self = circular;
    // key "name"(4) + "x"(1) + key "self"(4)；循环引用的 self 只访问一次不递归。
    expect(estimateIpcPayloadSize([circular])).toEqual({ bytes: 4 + 1 + 4, args: 1, capped: false });
    const deep = { a: { b: { c: { d: { e: 1 } } } } };
    expect(estimateIpcPayloadSize([deep]).capped).toBe(true);
    const many = Object.fromEntries(Array.from({ length: 500 }, (_, i) => ["k" + i, 1]));
    expect(estimateIpcPayloadSize([many]).capped).toBe(true);
  });

  it("Map / Set 有界遍历", () => {
    const result = estimateIpcPayloadSize([new Map([["a", 1]]), new Set(["bb"])]);
    // Map: key 'a'(1) + scalar(8) + size*8(8)；Set: 'bb'(2) + size*8(8)
    expect(result).toEqual({ bytes: 1 + 8 + 8 + 2 + 8, args: 2, capped: false });
  });
});
