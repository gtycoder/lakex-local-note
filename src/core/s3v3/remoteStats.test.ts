import { describe, expect, it } from "vitest";
import type { RemoteObjectInfo, S3v3Remote } from "../s3v3Ports.js";
import { countRemoteOps, remoteOpSummary, resetRemoteOpStats, roundRequestCounts } from "./remoteStats.js";

/** 请求计数包装器只计数、不改语义；摘要只留分类计数（不带 key 明细）。 */
class MemoryRemote implements S3v3Remote {
  objects = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> { return this.objects.get(key) ?? null; }
  async put(key: string, bytes: Uint8Array): Promise<void> { this.objects.set(key, new Uint8Array(bytes)); }
  async list(prefix: string): Promise<RemoteObjectInfo[]> {
    return [...this.objects.entries()].filter(([key]) => key.startsWith(prefix)).map(([key, bytes]) => ({ key, size: bytes.length }));
  }
  async deleteMany(keys: string[]): Promise<void> { for (const key of keys) this.objects.delete(key); }
  async deleteByPrefix(prefix: string): Promise<number> {
    const keys = [...this.objects.keys()].filter((key) => key.startsWith(prefix));
    for (const key of keys) this.objects.delete(key);
    return keys.length;
  }
}

describe("remoteStats 请求计数", () => {
  it("分类计数 + roundRequestCounts 归一（delete 合并计数、零值可选键省略）", async () => {
    const counted = countRemoteOps(new MemoryRemote());
    await counted.remote.put("objects/n1", new Uint8Array([1, 2, 3]));
    await counted.remote.get("objects/n1");
    await counted.remote.get("objects/missing");
    await counted.remote.list("objects/");
    await counted.remote.deleteByPrefix("objects/none-");
    await counted.remote.deleteMany(["objects/n1"]);
    expect(counted.stats.total).toBe(6);
    expect(remoteOpSummary(counted.stats)).toBe("requests=6 get=2 put=1 list=1 del=2");
    expect(roundRequestCounts(counted.stats)).toEqual({
      total: 6, get: 2, put: 1, list: 1, del: 2,
    });
    // 摘要不暴露 key 明细（getKeys/putKeys 只在 stats 内部用于测试断言）。
    expect(counted.stats.getKeys).toHaveLength(2);
    expect(counted.stats.putKeys).toEqual(["objects/n1"]);
  });

  it("resetRemoteOpStats 清零所有计数与明细（复用同一 stats 对象）", async () => {
    const counted = countRemoteOps(new MemoryRemote());
    await counted.remote.put("k", new Uint8Array([1]));
    await counted.remote.get("k");
    await counted.remote.list("");
    await counted.remote.deleteMany(["k"]);
    resetRemoteOpStats(counted.stats);
    expect(counted.stats).toMatchObject({
      gets: 0, puts: 0, lists: 0, deleteMans: 0, deleteByPrefixes: 0,
      getRanges: 0, getToFiles: 0, putFromFiles: 0, total: 0,
    });
    expect(counted.stats.getKeys).toEqual([]);
    expect(counted.stats.putKeys).toEqual([]);
    expect(roundRequestCounts(counted.stats)).toEqual({ total: 0, get: 0, put: 0, list: 0, del: 0 });
  });
});
