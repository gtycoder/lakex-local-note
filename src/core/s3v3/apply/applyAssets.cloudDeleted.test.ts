import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../syncUtils.js";
import { assetKey, buildAssetDeclaration, declarationKey, type AssetDeclEntry } from "../protocol/index.js";
import type { SyncPlan } from "../plan/types.js";
import { applyAssets, type AssetPorts } from "./applyAssets.js";

/**
 * 261214 规则 2（回收站语义）：**云端已删除 ⇒ 仅本地**。
 * 判据 = 上次同步的声明（base，来自设备基线 assetsHash）里有 ∧ 当前云端声明里没有 ∧ 本机仍有该文件
 *      ⇒ 登记标记 + 不进新声明 + 不上传（这就是「A 彻底删除后，B 端不会把它重新推回云端」的护栏）。
 * 保守性：base 声明读不到 ⇒ 不判、不标记（宁可多传一次，也不误判成删除）。
 */
const enc = (s: string) => new TextEncoder().encode(s);
const H = (s: string) => sha256Hex(enc(s));
const entry = (filename: string, body: string): AssetDeclEntry => ({ filename, size: body.length, hash: H(body) });

class Fake implements AssetPorts {
  remote = new Map<string, Uint8Array>();
  bytes = new Map<string, Uint8Array>();
  local: AssetDeclEntry[] = [];
  puts: string[] = [];
  marks: Array<{ id: string; filenames: string[] }> = [];
  cloudDeleted: string[] = [];
  async getRemote(key: string) { return this.remote.get(key) ?? null; }
  async putRemote(key: string, bytes: Uint8Array) { this.remote.set(key, bytes); this.puts.push(key); }
  async listLocalAssets(_space: string, _id: string) { return this.local; }
  async readLocalAsset(_space: string, id: string, filename: string) { return this.bytes.get(id + "/" + filename) ?? null; }
  async writeLocalAsset() {}
  async listCloudDeletedAssets() { return this.cloudDeleted; }
  async markAssetsCloudDeleted(_space: string, id: string, filenames: string[]) { this.marks.push({ id, filenames }); }
  add(filename: string, body: string) { this.local.push(entry(filename, body)); this.bytes.set("a/" + filename, enc(body)); }
}

const plan = (over: Partial<SyncPlan> = {}): SyncPlan => ({
  version: 4, reads: [], writes: [], transfers: [], deletes: [], publishes: { lake: ["a"], quickNotes: [] },
  publish: null, intentChanges: [], warnings: [], total: { ops: 0, bytes: 0 }, ...over,
});

describe("261214 资产「云端已删除·仅本地」", () => {
  it("base 有 / 云端没有 / 本机有 ⇒ 登记 + 排除出声明 + 不上传", async () => {
    const ports = new Fake();
    ports.add("old.mp4", "OLD");
    ports.add("keep.png", "KEEP");
    const baseDecl = buildAssetDeclaration([entry("old.mp4", "OLD"), entry("keep.png", "KEEP")]);
    const remoteDecl = buildAssetDeclaration([entry("keep.png", "KEEP")]);
    ports.remote.set(declarationKey("lake", "a", baseDecl.declHash), enc(baseDecl.serialized));
    const r = await applyAssets(
      plan(),
      {
        declarations: [{ space: "lake", id: "a", declHash: remoteDecl.declHash, assets: remoteDecl.declaration.assets }],
        baseAssetsHash: { lake: { a: baseDecl.declHash } },
      },
      ports,
    );
    // 1) 已登记「云端已删除」
    expect(ports.marks).toEqual([{ id: "a", filenames: ["old.mp4"] }]);
    // 2) 永不 PUT 该文件
    expect(ports.puts.some((k) => k === assetKey("a", "old.mp4"))).toBe(false);
    // 3) 新声明只剩 keep.png
    const expected = buildAssetDeclaration([entry("keep.png", "KEEP")]);
    expect(r.assetsHashes).toEqual([{ space: "lake", id: "a", assetsHash: expected.declHash }]);
    expect(ports.puts.some((k) => k === declarationKey("lake", "a", expected.declHash))).toBe(true);
  });

  it("标记已存在（上一轮登记过）⇒ 即使 base 已推进，仍不声明/不上传", async () => {
    const ports = new Fake();
    ports.cloudDeleted = ["old.mp4"];
    ports.add("old.mp4", "OLD");
    ports.add("keep.png", "KEEP");
    const remoteDecl = buildAssetDeclaration([entry("keep.png", "KEEP")]);
    const r = await applyAssets(
      plan(),
      { declarations: [{ space: "lake", id: "a", declHash: remoteDecl.declHash, assets: remoteDecl.declaration.assets }] },
      ports,
    );
    expect(ports.puts.some((k) => k === assetKey("a", "old.mp4"))).toBe(false);
    expect(r.assetsHashes[0]?.assetsHash).toBe(buildAssetDeclaration([entry("keep.png", "KEEP")]).declHash);
  });

  it("新资产（base 没有）照常上传，不会被误判成「云端已删」", async () => {
    const ports = new Fake();
    ports.add("new.png", "NEW");
    const r = await applyAssets(plan(), { declarations: [] }, ports);
    expect(ports.marks).toEqual([]);
    expect(ports.puts).toContain(assetKey("a", "new.png"));
    expect(r.assetsHashes).toHaveLength(1);
  });

  it("base 声明读不到（404/损坏）⇒ 不判、不标记（宁可多传一次也不误判删除）", async () => {
    const ports = new Fake();
    ports.add("old.mp4", "OLD");
    const remoteDecl = buildAssetDeclaration([]);
    await applyAssets(
      plan(),
      {
        declarations: [{ space: "lake", id: "a", declHash: remoteDecl.declHash, assets: [] }],
        baseAssetsHash: { lake: { a: "missing-decl-hash" } },
      },
      ports,
    );
    expect(ports.marks).toEqual([]);
    expect(ports.puts).toContain(assetKey("a", "old.mp4"));
  });
});
