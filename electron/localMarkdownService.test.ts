import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HttpFetcher, HttpFetchOptions, HttpResponse } from "../src/core/httpFetcher.js";
import { LOCAL_MARKDOWN_MAX_ASSET_BYTES, LocalMarkdownService } from "./localMarkdownService.js";

let base: string;
let root: string;
let stateFile: string;
let service: LocalMarkdownService;
let directoryId: string;

const dirTarget = (relPath: string) => ({ kind: "directory" as const, directoryId, relPath });

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "lake-local-markdown-test-"));
  root = path.join(base, "vault");
  fs.mkdirSync(path.join(root, "docs", "deep"), { recursive: true });
  fs.writeFileSync(path.join(root, "README.md"), "# root\n");
  fs.writeFileSync(path.join(root, "docs", "note.md"), "# note\n");
  fs.writeFileSync(path.join(root, "docs", "deep", "child.md"), "child\n");
  fs.writeFileSync(path.join(root, "docs", "note.txt"), "ignored\n");
  fs.mkdirSync(path.join(root, ".hidden"));
  fs.writeFileSync(path.join(root, ".hidden", "secret.md"), "hidden\n");
  stateFile = path.join(base, "userdata", "local-markdown.json");
  service = new LocalMarkdownService(stateFile);
  directoryId = service.openDirectory(root).id;
});

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

describe("LocalMarkdownService（261228 本地 Markdown 文件服务）", () => {
  it("目录树只列 .md 与含 .md 的目录，忽略隐藏目录/非 md 文件；状态落盘可恢复", () => {
    const tree = service.listDirectory(directoryId);
    expect(tree.map((n) => n.name)).toEqual(["docs", "README.md"]);
    expect(tree[0].children?.map((n) => n.name)).toEqual(["deep", "note.md"]);
    expect(tree[0].children?.[0].children?.[0].relPath).toBe("docs/deep/child.md");
    const reloaded = new LocalMarkdownService(stateFile);
    expect(reloaded.getState().directories[0]?.id).toBe(directoryId);
    expect(reloaded.listDirectory(directoryId)).toHaveLength(2);
  });

  it("目录树展示 assets 附件目录与其中图片（忽略非图片/隐藏文件），目录名按 assetDir 标记", () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    fs.mkdirSync(path.join(root, "docs", "assets", "note"), { recursive: true });
    fs.writeFileSync(path.join(root, "docs", "assets", "note", "pic.png"), png);
    fs.writeFileSync(path.join(root, "docs", "assets", "note", "note.txt"), "ignored\n");
    fs.writeFileSync(path.join(root, "docs", "assets", "note", ".hidden.png"), png);
    const tree = service.listDirectory(directoryId);
    const docs = tree.find((n) => n.name === "docs")!;
    const assets = docs.children?.find((n) => n.name === "assets")!;
    expect(assets).toMatchObject({ type: "directory", assetDir: true });
    const noteFolder = assets.children?.find((n) => n.name === "note")!;
    expect(noteFolder).toMatchObject({ type: "directory", assetDir: true, relPath: "docs/assets/note" });
    expect(noteFolder.children?.map((n) => [n.name, n.type, n.relPath])).toEqual([["pic.png", "image", "docs/assets/note/pic.png"]]);
  });

  it("创建 md：自动补 .md、同名拒绝、路径分隔符拒绝、可建在子目录", () => {
    const created = service.createFile(directoryId, "docs", "新建笔记");
    expect(created.relPath).toBe("docs/新建笔记.md");
    expect(fs.existsSync(path.join(root, created.relPath))).toBe(true);
    expect(() => service.createFile(directoryId, "docs", "新建笔记.md")).toThrow(/同名/);
    expect(() => service.createFile(directoryId, "docs", "../逃逸")).toThrow(/文件名/);
    expect(() => service.createFile(directoryId, "docs", "a/b")).toThrow(/文件名/);
    expect(service.createFile(directoryId, "", "top.markdown").relPath).toBe("top.markdown");
  });

  it("读写：保留 BOM 与 CRLF，编辑器内部统一 LF；sha 用于冲突检测，force 可覆盖", () => {
    const raw = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from("# 标题\r\n\r\n正文\r\n", "utf8")]);
    fs.writeFileSync(path.join(root, "docs", "note.md"), raw);
    const read = service.readFile(dirTarget("docs/note.md"));
    expect(read.content).toBe("# 标题\n\n正文\n");
    expect(read.eol).toBe("crlf");
    expect(read.bom).toBe(true);
    const written = service.writeFile(dirTarget("docs/note.md"), "# 标题\n\n改过\n", read.sha256);
    expect(written.ok).toBe(true);
    const disk = fs.readFileSync(path.join(root, "docs", "note.md"));
    expect(disk[0]).toBe(0xEF);
    expect(disk.toString("utf8").slice(1)).toBe("# 标题\r\n\r\n改过\r\n");
    const conflict = service.writeFile(dirTarget("docs/note.md"), "new\n", read.sha256);
    expect(conflict).toMatchObject({ ok: false, reason: "conflict" });
    if (!conflict.ok) expect(conflict.sha256).toBe(written.sha256);
    expect(fs.readFileSync(path.join(root, "docs", "note.md"), "utf8")).toContain("改过");
    expect(service.writeFile(dirTarget("docs/note.md"), "forced\n", null)).toMatchObject({ ok: true });
    expect(fs.readFileSync(path.join(root, "docs", "note.md"), "utf8")).toContain("forced");
    expect(fs.readdirSync(path.join(root, "docs")).filter((n) => /\.tmp$/.test(n))).toEqual([]);
  });

  it("安全：目录 id 不匹配、越界路径、非 md 文件都拒绝", () => {
    expect(() => service.readFile({ kind: "directory", directoryId: "other", relPath: "README.md" })).toThrow(/已移除/);
    expect(() => service.listDirectory("other")).toThrow(/已移除/);
    expect(() => service.readFile(dirTarget("../outside.md"))).toThrow(/越界/);
    expect(() => service.readFile(dirTarget("docs/note.txt"))).toThrow(/Markdown/);
    expect(() => service.createFile(directoryId, "../escape", "x.md")).toThrow(/越界/);
    const before = fs.readFileSync(path.join(root, "README.md"), "utf8");
    expect(service.readFile(dirTarget("README.md")).content).toBe(before);
  });

  it("本地图片：相对 md 解析、限制在目录树内、只接受图片扩展名", () => {
    fs.mkdirSync(path.join(root, "assets"), { recursive: true });
    fs.mkdirSync(path.join(root, "docs", "assets", "note"), { recursive: true });
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    fs.writeFileSync(path.join(root, "assets", "pic.png"), png);
    fs.writeFileSync(path.join(root, "docs", "assets", "note", "local.png"), png);
    fs.writeFileSync(path.join(base, "outside.png"), png);
    const ok = service.readAsset(dirTarget("docs/note.md"), "../assets/pic.png");
    expect(ok.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(service.readAsset(dirTarget("docs/note.md"), "assets/note/local.png").dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(service.readAsset(dirTarget("docs/note.md"), "../../outside.png").dataUrl).toBeNull();
    expect(service.readAsset(dirTarget("docs/note.md"), "https://example.com/a.png").dataUrl).toBeNull();
    expect(service.readAsset(dirTarget("docs/note.md"), "../docs/note.md").dataUrl).toBeNull();
  });

  it("临时文件：打开登记不移动原文件、去重、可移除记录；重启后保留", () => {
    const loose = path.join(base, "Downloads", "loose.md");
    fs.mkdirSync(path.dirname(loose), { recursive: true });
    fs.writeFileSync(loose, "loose\n");
    const first = service.registerTempFiles([loose, path.join(base, "no-such.md")]);
    expect(first.added).toHaveLength(1);
    expect(first.state.tempFiles[0].path).toBe(fs.realpathSync(loose));
    expect(fs.existsSync(loose)).toBe(true);
    const again = service.registerTempFiles([loose]);
    expect(again.state.tempFiles).toHaveLength(1);
    expect(again.added[0].id).toBe(first.added[0].id);
    const tempTarget = { kind: "temp" as const, tempFileId: first.added[0].id };
    expect(service.readFile(tempTarget).content).toBe("loose\n");
    const reloaded = new LocalMarkdownService(stateFile);
    expect(reloaded.getState().tempFiles).toHaveLength(1);
    reloaded.removeTempFile(first.added[0].id);
    expect(reloaded.getState().tempFiles).toEqual([]);
    expect(fs.existsSync(loose)).toBe(true);
  });

  it("多目录：可同时打开多个目录，树/新建/读写按 directoryId 隔离；按 id 移除只删登记不删文件", () => {
    const secondRoot = path.join(base, "notes-two");
    fs.mkdirSync(path.join(secondRoot, "journal"), { recursive: true });
    fs.writeFileSync(path.join(secondRoot, "b.md"), "# b\n");
    fs.writeFileSync(path.join(secondRoot, "journal", "c.md"), "# c\n");
    const second = service.openDirectory(secondRoot);
    expect(service.getState().directories.map((d) => d.id)).toEqual([directoryId, second.id]);
    // 重复打开同一路径复用原 id，不新增条目。
    expect(service.openDirectory(secondRoot).id).toBe(second.id);
    expect(service.getState().directories).toHaveLength(2);
    // 两棵树互不串：各自只列自己的文件。
    expect(service.listDirectory(directoryId).map((n) => n.name)).toEqual(["docs", "README.md"]);
    expect(service.listDirectory(second.id).map((n) => n.name)).toEqual(["journal", "b.md"]);
    // 按 id 新建/读写只落在对应目录。
    const created = service.createFile(second.id, "journal", "new");
    expect(created.directoryId).toBe(second.id);
    expect(created.relPath).toBe("journal/new.md");
    expect(fs.existsSync(path.join(secondRoot, "journal", "new.md"))).toBe(true);
    expect(fs.existsSync(path.join(root, "journal", "new.md"))).toBe(false);
    expect(service.readFile({ kind: "directory", directoryId: second.id, relPath: "b.md" }).content).toBe("# b\n");
    // 重启后多目录与临时文件都保留。
    const reloaded = new LocalMarkdownService(stateFile);
    expect(reloaded.getState().directories.map((d) => d.id)).toEqual([directoryId, second.id]);
    expect(reloaded.listDirectory(second.id)).toHaveLength(2);
    // 移除第二个目录：只去掉登记，磁盘文件保留；第一个目录不受影响。
    const afterClose = service.closeDirectory(second.id);
    expect(afterClose.directories.map((d) => d.id)).toEqual([directoryId]);
    expect(fs.readFileSync(path.join(secondRoot, "b.md"), "utf8")).toBe("# b\n");
    expect(() => service.readFile({ kind: "directory", directoryId: second.id, relPath: "b.md" })).toThrow(/已移除/);
    expect(service.readFile(dirTarget("README.md")).content).toBe("# root\n");
  });

  it("临时文件保存同样原子写、保留行尾，冲突返回 conflict", () => {
    const loose = path.join(base, "loose.md");
    fs.writeFileSync(loose, "a\r\nb\r\n");
    const { added } = service.registerTempFiles([loose]);
    const target = { kind: "temp" as const, tempFileId: added[0].id };
    const read = service.readFile(target);
    expect(read.content).toBe("a\nb\n");
    expect(service.writeFile(target, "c\nd\n", read.sha256)).toMatchObject({ ok: true });
    expect(fs.readFileSync(loose, "utf8")).toBe("c\r\nd\r\n");
    expect(service.writeFile(target, "e\n", read.sha256)).toMatchObject({ ok: false, reason: "conflict" });
  });

  it("安全：符号链接目录/文件不可经普通读写或新建逃出授权根", () => {
    const outside = path.join(base, "outside");
    fs.mkdirSync(outside, { recursive: true });
    const secret = path.join(outside, "secret.md");
    fs.writeFileSync(secret, "SECRET\n");
    fs.symlinkSync(outside, path.join(root, "linkdir"), "dir");
    fs.symlinkSync(secret, path.join(root, "linkfile.md"), "file");
    expect(() => service.readFile(dirTarget("linkdir/secret.md"))).toThrow(/越界/);
    expect(() => service.writeFile(dirTarget("linkdir/secret.md"), "PWNED\n", null)).toThrow(/越界/);
    expect(() => service.createFile(directoryId, "linkdir", "new.md")).toThrow(/越界/);
    expect(() => service.readFile(dirTarget("linkfile.md"))).toThrow(/越界/);
    expect(fs.readFileSync(secret, "utf8")).toBe("SECRET\n");
    expect(fs.existsSync(path.join(outside, "new.md"))).toBe(false);
  });

  it("粘贴图片：写入 assets/、重名自动编号、相对路径可回读，拒绝伪图片与越界目录", () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const first = service.importAsset(dirTarget("docs/note.md"), "截图.png", png);
    expect(first).toEqual({ relPath: "assets/note/截图.png", name: "截图.png" });
    expect(fs.existsSync(path.join(root, "docs", "assets", "note", "截图.png"))).toBe(true);
    const second = service.importAsset(dirTarget("docs/note.md"), "截图.png", png);
    expect(second.name).toBe("截图-2.png");
    const third = service.importAsset(dirTarget("docs/note.md"), "截图.png", png);
    expect(third.name).toBe("截图-3.png");
    expect(service.readAsset(dirTarget("docs/note.md"), first.relPath).dataUrl).toMatch(/^data:image\/png;base64,/);
    // 名字里的路径分隔符被剥除，不会逃出 assets/
    const sanitized = service.importAsset(dirTarget("README.md"), "../../evil.png", png);
    expect(sanitized.relPath).toBe("assets/README/evil.png");
    const safeName = service.importAsset(dirTarget("README.md"), "my screenshot (1).png", png);
    expect(safeName).toEqual({ relPath: "assets/README/my-screenshot-1.png", name: "my-screenshot-1.png" });
    expect(() => service.importAsset(dirTarget("README.md"), "x.svg", Buffer.from("<svg/>"))).toThrow(/仅支持/);
    expect(() => service.importAsset(dirTarget("README.md"), "x.png", Buffer.from("not a png"))).toThrow(/不匹配/);
    expect(() => service.importAsset(dirTarget("README.md"), "big.png", Buffer.alloc(LOCAL_MARKDOWN_MAX_ASSET_BYTES + 1, 0))).toThrow(/20MB/);
    // assets 目录若是通向授权根外的符号链接，拒绝写入
    fs.rmSync(path.join(root, "assets"), { recursive: true, force: true });
    const outsideAssets = path.join(base, "outside-assets");
    fs.mkdirSync(outsideAssets, { recursive: true });
    fs.symlinkSync(outsideAssets, path.join(root, "assets"), "dir");
    expect(() => service.importAsset(dirTarget("README.md"), "x.png", png)).toThrow(/越界/);
    expect(fs.existsSync(path.join(outsideAssets, "x.png"))).toBe(false);
    // 子目录 note 的 assets 同样必须在授权根内
    fs.rmSync(path.join(root, "docs", "assets"), { recursive: true, force: true });
    fs.symlinkSync(outsideAssets, path.join(root, "docs", "assets"), "dir");
    expect(() => service.importAsset(dirTarget("docs/note.md"), "y.png", png)).toThrow(/越界/);
    expect(fs.existsSync(path.join(outsideAssets, "y.png"))).toBe(false);
  });

  it("临时文件的粘贴图片写在文件所在目录的 assets/，不写入授权根之外", () => {
    const loose = path.join(base, "loose-dir", "loose.md");
    fs.mkdirSync(path.dirname(loose), { recursive: true });
    fs.writeFileSync(loose, "loose\n");
    const { added } = service.registerTempFiles([loose]);
    const target = { kind: "temp" as const, tempFileId: added[0].id };
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const res = service.importAsset(target, "pasted.png", png);
    expect(res.relPath).toBe("assets/loose/pasted.png");
    expect(fs.existsSync(path.join(base, "loose-dir", "assets", "loose", "pasted.png"))).toBe(true);
    expect(service.readAsset(target, res.relPath).dataUrl).toMatch(/^data:image\/png/);
  });
});

const REMOTE_PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function remoteImageResponse(
  status: number,
  init: { headers?: Record<string, string | string[] | undefined>; chunks?: Uint8Array[] } = {},
): HttpResponse {
  const chunks = init.chunks ?? [];
  return {
    status,
    headers: init.headers ?? {},
    body: (async function* () { for (const chunk of chunks) yield chunk; })(),
    abort: () => undefined,
  };
}

function mockRemoteFetcher(handler: (url: string, options: HttpFetchOptions) => HttpResponse | Promise<HttpResponse>) {
  const fetch = vi.fn(async (url: string, options: HttpFetchOptions) => handler(url, options));
  const remoteFetcher: HttpFetcher = { fetch };
  return { fetch, remoteFetcher };
}

const serviceWithRemoteFetcher = (remoteFetcher: HttpFetcher) => new LocalMarkdownService(stateFile, { remoteFetcher });

const okPngResponse = () => remoteImageResponse(200, { headers: { "content-type": "image/png" }, chunks: [REMOTE_PNG_1X1] });

describe("LocalMarkdownService.importRemoteAsset（本地 Markdown 远程图片下载导入）", () => {
  it("成功写入 <笔记目录>/assets/<笔记名>/<alt>.png，返回相对路径，并沿用 15s × 3 下载预算", async () => {
    const { fetch, remoteFetcher } = mockRemoteFetcher(() => okPngResponse());
    const svc = serviceWithRemoteFetcher(remoteFetcher);
    const result = await svc.importRemoteAsset(dirTarget("docs/note.md"), "https://cdn.example.com/pics/cat.png", "猫图");
    expect(result).toEqual({ relPath: "assets/note/猫图.png", name: "猫图.png" });
    const abs = path.join(root, "docs", "assets", "note", "猫图.png");
    expect(fs.existsSync(abs)).toBe(true);
    expect(fs.readFileSync(abs).equals(REMOTE_PNG_1X1)).toBe(true);
    expect(svc.readAsset(dirTarget("docs/note.md"), result.relPath).dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe("https://cdn.example.com/pics/cat.png");
    expect(fetch.mock.calls[0][1]).toMatchObject({ timeoutMs: 15_000, maxRedirects: 5, bodyIdleTimeoutMs: 15_000 });
  });

  it("不传 name 时取 URL pathname 的文件名", async () => {
    const { remoteFetcher } = mockRemoteFetcher(() => okPngResponse());
    const svc = serviceWithRemoteFetcher(remoteFetcher);
    const result = await svc.importRemoteAsset(dirTarget("docs/note.md"), "https://cdn.example.com/pics/beach.png?imageView2/1");
    expect(result).toEqual({ relPath: "assets/note/beach.png", name: "beach.png" });
    expect(fs.existsSync(path.join(root, "docs", "assets", "note", "beach.png"))).toBe(true);
  });

  it("真实格式扩展名优先于 URL 后缀（URL a.jpg 返回 PNG → .png）", async () => {
    const { remoteFetcher } = mockRemoteFetcher(() =>
      remoteImageResponse(200, { headers: { "content-type": "image/jpeg" }, chunks: [REMOTE_PNG_1X1] }));
    const svc = serviceWithRemoteFetcher(remoteFetcher);
    const noName = await svc.importRemoteAsset(dirTarget("docs/note.md"), "https://cdn.example.com/gallery/a.jpg");
    expect(noName).toEqual({ relPath: "assets/note/a.png", name: "a.png" });
    const withName = await svc.importRemoteAsset(dirTarget("docs/note.md"), "https://cdn.example.com/gallery/a.jpg", "封面.jpg");
    expect(withName).toEqual({ relPath: "assets/note/封面.png", name: "封面.png" });
    expect(fs.readFileSync(path.join(root, "docs", "assets", "note", "a.png")).equals(REMOTE_PNG_1X1)).toBe(true);
    expect(fs.readFileSync(path.join(root, "docs", "assets", "note", "封面.png")).equals(REMOTE_PNG_1X1)).toBe(true);
    expect(fs.existsSync(path.join(root, "docs", "assets", "note", "a.jpg"))).toBe(false);
  });

  it("重复导入同名自动追加 -2 / -3", async () => {
    const { fetch, remoteFetcher } = mockRemoteFetcher(() => okPngResponse());
    const svc = serviceWithRemoteFetcher(remoteFetcher);
    const names: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const result = await svc.importRemoteAsset(dirTarget("docs/note.md"), "https://cdn.example.com/pic.png", "截图");
      names.push(result.name);
      expect(result.relPath).toBe("assets/note/" + result.name);
      expect(fs.existsSync(path.join(root, "docs", "assets", "note", result.name))).toBe(true);
    }
    expect(names).toEqual(["截图.png", "截图-2.png", "截图-3.png"]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each(["ftp://cdn.example.com/a.png", "file:///tmp/a.png", "data:image/png;base64,AAAA"])(
    "非 http(s) 地址拒绝且不触网：%s",
    async (url) => {
      const { fetch, remoteFetcher } = mockRemoteFetcher(() => okPngResponse());
      const svc = serviceWithRemoteFetcher(remoteFetcher);
      await expect(svc.importRemoteAsset(dirTarget("docs/note.md"), url)).rejects.toThrow(/仅支持 HTTP 或 HTTPS/);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("空地址直接拒绝且不触网", async () => {
    const { fetch, remoteFetcher } = mockRemoteFetcher(() => okPngResponse());
    const svc = serviceWithRemoteFetcher(remoteFetcher);
    await expect(svc.importRemoteAsset(dirTarget("docs/note.md"), "   ")).rejects.toThrow(/图片地址无效/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("目标未授权或越界时不触网、不创建 assets 目录", async () => {
    const { fetch, remoteFetcher } = mockRemoteFetcher(() => okPngResponse());
    const svc = serviceWithRemoteFetcher(remoteFetcher);
    const outside = path.join(base, "outside");
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "secret.md"), "secret\n");
    fs.symlinkSync(path.join(outside, "secret.md"), path.join(root, "docs", "escape.md"), "file");
    const cases: Array<[() => Promise<unknown>, RegExp]> = [
      [() => svc.importRemoteAsset({ kind: "directory" as const, directoryId: "no-such-dir", relPath: "docs/note.md" }, "https://cdn.example.com/a.png"), /已移除/],
      [() => svc.importRemoteAsset(dirTarget("../outside.md"), "https://cdn.example.com/a.png"), /越界/],
      [() => svc.importRemoteAsset(dirTarget("/etc/passwd.md"), "https://cdn.example.com/a.png"), /绝对路径/],
      [() => svc.importRemoteAsset({ kind: "temp" as const, tempFileId: "missing" }, "https://cdn.example.com/a.png"), /临时文件记录不存在/],
      [() => svc.importRemoteAsset(dirTarget("docs/escape.md"), "https://cdn.example.com/a.png"), /越界/],
    ];
    for (const [run, pattern] of cases) {
      await expect(run()).rejects.toThrow(pattern);
      expect(fetch).not.toHaveBeenCalled();
    }
    expect(fs.existsSync(path.join(root, "docs", "assets"))).toBe(false);
    expect(fs.existsSync(path.join(root, "assets"))).toBe(false);
    expect(fs.readFileSync(path.join(outside, "secret.md"), "utf8")).toBe("secret\n");
  });

  it("下载失败（HTML 页 / 404）向调用方抛错且不产生附件文件", async () => {
    const html = mockRemoteFetcher(() => remoteImageResponse(200, {
      headers: { "content-type": "text/html; charset=utf-8" },
      chunks: [Buffer.from("<html>blocked</html>")],
    }));
    const svcHtml = serviceWithRemoteFetcher(html.remoteFetcher);
    await expect(svcHtml.importRemoteAsset(dirTarget("docs/note.md"), "https://cdn.example.com/x.png", "x"))
      .rejects.toThrow(/网页而不是图片/);
    expect(html.fetch).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(root, "docs", "assets"))).toBe(false);

    const notFound = mockRemoteFetcher(() => remoteImageResponse(404));
    const svc404 = serviceWithRemoteFetcher(notFound.remoteFetcher);
    await expect(svc404.importRemoteAsset(dirTarget("docs/note.md"), "https://cdn.example.com/missing.png", "missing"))
      .rejects.toThrow(/HTTP 404/);
    expect(notFound.fetch).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(root, "docs", "assets"))).toBe(false);
    expect(fs.readdirSync(path.join(root, "docs")).sort()).toEqual(["deep", "note.md", "note.txt"]);
  });

  it("返回非图片字节时拒绝且不落盘", async () => {
    const { fetch, remoteFetcher } = mockRemoteFetcher(() => remoteImageResponse(200, {
      headers: { "content-type": "application/octet-stream" },
      chunks: [Buffer.from("not an image")],
    }));
    const svc = serviceWithRemoteFetcher(remoteFetcher);
    await expect(svc.importRemoteAsset(dirTarget("docs/note.md"), "https://cdn.example.com/fake.png", "fake"))
      .rejects.toThrow(/仅支持 PNG、JPEG、GIF、WebP 和 AVIF/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(root, "docs", "assets"))).toBe(false);
  });
});

const FILE_ACTION_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const realVaultRoot = () => fs.realpathSync(root);

function writeVaultAsset(filePath: string, bytes: Buffer = FILE_ACTION_PNG): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, bytes);
}

function registerLooseTempFile(svc: LocalMarkdownService, fileName: string, content = "loose\n") {
  const loose = path.join(base, fileName);
  fs.mkdirSync(path.dirname(loose), { recursive: true });
  fs.writeFileSync(loose, content);
  const { added } = svc.registerTempFiles([loose]);
  const tempTarget = { kind: "temp" as const, tempFileId: added[0].id };
  return { loosePath: fs.realpathSync(loose), id: added[0].id, tempTarget };
}

describe("LocalMarkdownService.renameFile（重命名文件）", () => {
  it("目录文件重命名：自动补原扩展名，返回新 target/relPath/tree/absolutePath，内容与附件目录保留", () => {
    fs.writeFileSync(path.join(root, "docs", "note.md"), "# note\n![pic](assets/note/pic.png)\n");
    writeVaultAsset(path.join(root, "docs", "assets", "note", "pic.png"));
    const result = service.renameFile(dirTarget("docs/note.md"), "改过的笔记");
    expect(result.changed).toBe(true);
    expect(result.name).toBe("改过的笔记.md");
    expect(result.relPath).toBe("docs/改过的笔记.md");
    expect(result.absolutePath).toBe(path.join(realVaultRoot(), "docs", "改过的笔记.md"));
    expect(result.target).toEqual({ kind: "directory", directoryId, relPath: "docs/改过的笔记.md" });
    const docsNode = result.tree?.find((node) => node.name === "docs")!;
    expect(docsNode.children?.some((node) => node.name === "note.md")).toBe(false);
    expect(docsNode.children?.find((node) => node.name === "改过的笔记.md")).toMatchObject({ type: "file", relPath: "docs/改过的笔记.md" });
    expect(fs.existsSync(path.join(root, "docs", "note.md"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "docs", "改过的笔记.md"), "utf8")).toBe("# note\n![pic](assets/note/pic.png)\n");
    // 附件目录不随重命名改名，正文相对链接仍可读。
    expect(fs.existsSync(path.join(root, "docs", "assets", "note", "pic.png"))).toBe(true);
    expect(fs.existsSync(path.join(root, "docs", "assets", "改过的笔记"))).toBe(false);
    expect(service.readAsset(result.target, "assets/note/pic.png").dataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it("缺扩展名沿用原扩展名（.markdown），显式扩展名与根目录文件也可重命名", () => {
    fs.writeFileSync(path.join(root, "docs", "legacy.markdown"), "legacy\n");
    const legacy = service.renameFile(dirTarget("docs/legacy.markdown"), "新名");
    expect(legacy).toMatchObject({ name: "新名.markdown", relPath: "docs/新名.markdown", changed: true });
    expect(fs.existsSync(path.join(root, "docs", "新名.markdown"))).toBe(true);
    const rootFile = service.renameFile(dirTarget("README.md"), "首页");
    expect(rootFile).toMatchObject({
      name: "首页.md",
      relPath: "首页.md",
      absolutePath: path.join(realVaultRoot(), "首页.md"),
      changed: true,
      target: { kind: "directory", directoryId, relPath: "首页.md" },
    });
    expect(fs.readFileSync(path.join(root, "首页.md"), "utf8")).toBe("# root\n");
    const explicit = service.renameFile(dirTarget("首页.md"), "index.markdown");
    expect(explicit).toMatchObject({ name: "index.markdown", relPath: "index.markdown", changed: true });
    expect(fs.existsSync(path.join(root, "index.markdown"))).toBe(true);
  });

  it("相同名字（含省略扩展名后等价）返回 changed:false，不改变磁盘", () => {
    const same = service.renameFile(dirTarget("docs/note.md"), "note.md");
    expect(same).toMatchObject({ changed: false, name: "note.md", relPath: "docs/note.md", target: { kind: "directory", directoryId, relPath: "docs/note.md" } });
    expect(same.absolutePath).toBe(path.join(realVaultRoot(), "docs", "note.md"));
    expect(same.tree).toBeDefined();
    const normalizedSame = service.renameFile(dirTarget("docs/note.md"), "note");
    expect(normalizedSame).toMatchObject({ changed: false, name: "note.md", relPath: "docs/note.md" });
    expect(fs.readFileSync(path.join(root, "docs", "note.md"), "utf8")).toBe("# note\n");
    const loose = registerLooseTempFile(service, "Downloads/loose.md");
    const tempSame = service.renameFile(loose.tempTarget, "loose.md");
    expect(tempSame).toMatchObject({ changed: false, name: "loose.md", absolutePath: loose.loosePath, target: { kind: "temp", tempFileId: loose.id } });
    expect(tempSame.relPath).toBeUndefined();
    expect(tempSame.tree).toBeUndefined();
    expect(fs.existsSync(loose.loosePath)).toBe(true);
    expect(service.getState().tempFiles[0]).toMatchObject({ id: loose.id, name: "loose.md", path: loose.loosePath });
  });

  it("非法文件名拒绝：空名、路径分隔符、点开头、非 Markdown 扩展名", () => {
    const cases: Array<[string, RegExp]> = [
      ["", /请输入文件名/],
      ["   ", /请输入文件名/],
      ["a/b", /路径分隔符/],
      ["a\\b", /路径分隔符/],
      [".hidden", /路径分隔符/],
      [".", /路径分隔符/],
      ["..", /路径分隔符/],
      ["a.txt", /Markdown 扩展名/],
      ["a.png", /Markdown 扩展名/],
    ];
    for (const [rawName, pattern] of cases) {
      expect(() => service.renameFile(dirTarget("docs/note.md"), rawName), rawName).toThrow(pattern);
    }
    expect(fs.readFileSync(path.join(root, "docs", "note.md"), "utf8")).toBe("# note\n");
    expect(fs.readdirSync(path.join(root, "docs")).sort()).toEqual(["deep", "note.md", "note.txt"]);
  });

  it("目标已存在其它同名文件时拒绝，不覆盖", () => {
    fs.writeFileSync(path.join(root, "docs", "other.md"), "other\n");
    expect(() => service.renameFile(dirTarget("docs/note.md"), "other")).toThrow(/同名文件已存在/);
    expect(() => service.renameFile(dirTarget("docs/note.md"), "other.md")).toThrow(/同名文件已存在/);
    expect(fs.readFileSync(path.join(root, "docs", "note.md"), "utf8")).toBe("# note\n");
    expect(fs.readFileSync(path.join(root, "docs", "other.md"), "utf8")).toBe("other\n");
  });

  it("同 inode 的大小写改名允许（macOS 大小写不敏感文件系统）", () => {
    const result = service.renameFile(dirTarget("docs/note.md"), "Note.md");
    expect(result).toMatchObject({ changed: true, name: "Note.md", relPath: "docs/Note.md", target: { kind: "directory", directoryId, relPath: "docs/Note.md" } });
    expect(fs.readdirSync(path.join(root, "docs"))).toContain("Note.md");
    expect(fs.readdirSync(path.join(root, "docs"))).not.toContain("note.md");
    expect(fs.readFileSync(path.join(root, "docs", "Note.md"), "utf8")).toBe("# note\n");
  });

  it("临时文件重命名：只改文件名、更新 tempFiles 的 name/path 并持久化", () => {
    const loose = registerLooseTempFile(service, "Downloads/loose.md", "loose\n");
    const newPath = path.join(path.dirname(loose.loosePath), "整理过.md");
    const result = service.renameFile(loose.tempTarget, "整理过");
    expect(result).toEqual({
      state: expect.objectContaining({
        tempFiles: [expect.objectContaining({ id: loose.id, name: "整理过.md", path: newPath })],
      }),
      target: { kind: "temp", tempFileId: loose.id },
      name: "整理过.md",
      absolutePath: newPath,
      changed: true,
    });
    expect(result.relPath).toBeUndefined();
    expect(result.tree).toBeUndefined();
    expect(fs.existsSync(loose.loosePath)).toBe(false);
    expect(fs.readFileSync(newPath, "utf8")).toBe("loose\n");
    const persisted = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { tempFiles: Array<{ id: string; name: string; path: string }> };
    expect(persisted.tempFiles).toEqual([expect.objectContaining({ id: loose.id, name: "整理过.md", path: newPath })]);
    const reloaded = new LocalMarkdownService(stateFile);
    expect(reloaded.getState().tempFiles).toEqual([expect.objectContaining({ id: loose.id, name: "整理过.md", path: newPath })]);
  });

  it("目录文件重命名同步更新指向旧路径的 tempFiles 记录并持久化", () => {
    fs.writeFileSync(path.join(root, "docs", "extra.md"), "extra\n");
    service.registerTempFiles([path.join(root, "docs", "extra.md")]);
    const oldAbs = path.join(realVaultRoot(), "docs", "extra.md");
    const newAbs = path.join(realVaultRoot(), "docs", "extra-renamed.md");
    expect(service.getState().tempFiles).toEqual([expect.objectContaining({ name: "extra.md", path: oldAbs })]);
    const result = service.renameFile(dirTarget("docs/extra.md"), "extra-renamed.md");
    expect(result.changed).toBe(true);
    expect(result.state.tempFiles).toEqual([expect.objectContaining({ name: "extra-renamed.md", path: newAbs })]);
    const persisted = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { tempFiles: Array<{ name: string; path: string }> };
    expect(persisted.tempFiles).toEqual([expect.objectContaining({ name: "extra-renamed.md", path: newAbs })]);
    const reloaded = new LocalMarkdownService(stateFile);
    expect(reloaded.getState().tempFiles).toEqual([expect.objectContaining({ name: "extra-renamed.md", path: newAbs })]);
    expect(fs.existsSync(oldAbs)).toBe(false);
    expect(fs.readFileSync(newAbs, "utf8")).toBe("extra\n");
  });

  it("不支持/不存在/越界目标报错，不产生改名副作用", () => {
    expect(() => service.renameFile(dirTarget("docs/missing.md"), "new.md")).toThrow(/文件不存在或已被移动/);
    expect(() => service.renameFile({ kind: "temp", tempFileId: "missing" }, "new.md")).toThrow(/临时文件记录不存在/);
    fs.mkdirSync(path.join(root, "docs", "folder.md"));
    expect(() => service.renameFile(dirTarget("docs/folder.md"), "new.md")).toThrow(/不是文件/);
    expect(() => service.renameFile({ kind: "directory", directoryId: "missing", relPath: "docs/note.md" }, "new.md")).toThrow(/已移除/);
    expect(() => service.renameFile({ kind: "bogus" } as unknown as Parameters<typeof service.renameFile>[0], "new.md")).toThrow(/目标无效/);
    const outside = path.join(base, "outside");
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "secret.md"), "SECRET\n");
    fs.symlinkSync(path.join(outside, "secret.md"), path.join(root, "docs", "escape.md"), "file");
    expect(() => service.renameFile(dirTarget("docs/escape.md"), "new.md")).toThrow(/越界/);
    expect(fs.existsSync(path.join(root, "docs", "note.md"))).toBe(true);
    expect(fs.existsSync(path.join(root, "docs", "new.md"))).toBe(false);
    expect(fs.readFileSync(path.join(outside, "secret.md"), "utf8")).toBe("SECRET\n");
  });
});

describe("LocalMarkdownService.filePathOf（授权绝对路径）", () => {
  it("返回目录文件与临时文件的绝对路径", () => {
    expect(service.filePathOf(dirTarget("docs/note.md"))).toBe(path.join(realVaultRoot(), "docs", "note.md"));
    expect(service.filePathOf(dirTarget("README.md"))).toBe(path.join(realVaultRoot(), "README.md"));
    const loose = registerLooseTempFile(service, "Downloads/loose.md");
    expect(service.filePathOf(loose.tempTarget)).toBe(loose.loosePath);
  });

  it("不存在/不是文件/未授权/越界目标报错", () => {
    expect(() => service.filePathOf(dirTarget("docs/missing.md"))).toThrow(/文件不存在或已被移动/);
    fs.mkdirSync(path.join(root, "docs", "folder.md"));
    expect(() => service.filePathOf(dirTarget("docs/folder.md"))).toThrow(/不是文件/);
    expect(() => service.filePathOf(dirTarget("../outside.md"))).toThrow(/越界/);
    expect(() => service.filePathOf(dirTarget("/etc/passwd.md"))).toThrow(/绝对路径/);
    expect(() => service.filePathOf(dirTarget("docs/note.txt"))).toThrow(/Markdown/);
    expect(() => service.filePathOf({ kind: "directory", directoryId: "missing", relPath: "docs/note.md" })).toThrow(/已移除/);
    expect(() => service.filePathOf({ kind: "temp", tempFileId: "missing" })).toThrow(/临时文件记录不存在/);
    const outside = path.join(base, "outside");
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "secret.md"), "SECRET\n");
    fs.symlinkSync(path.join(outside, "secret.md"), path.join(root, "docs", "escape.md"), "file");
    expect(() => service.filePathOf(dirTarget("docs/escape.md"))).toThrow(/越界/);
    const loose = registerLooseTempFile(service, "Downloads/gone.md");
    fs.rmSync(loose.loosePath, { force: true });
    expect(() => service.filePathOf(loose.tempTarget)).toThrow(/文件不存在或已被移动/);
  });
});

describe("LocalMarkdownService.moveFile（移动到目录）", () => {
  it("同目录移动到子文件夹：附件目录一并搬到目标 assets/<folder>/，正文链接仍可读", () => {
    fs.writeFileSync(path.join(root, "docs", "note.md"), "# note\n![本地](<assets/note/pic.png>)\n![远程](https://example.com/remote.png)\n");
    writeVaultAsset(path.join(root, "docs", "assets", "note", "pic.png"));
    const result = service.moveFile(dirTarget("docs/note.md"), directoryId, "docs/deep");
    expect(result.changed).toBe(true);
    expect(result.name).toBe("note.md");
    expect(result.relPath).toBe("docs/deep/note.md");
    expect(result.absolutePath).toBe(path.join(realVaultRoot(), "docs", "deep", "note.md"));
    expect(result.target).toEqual({ kind: "directory", directoryId, relPath: "docs/deep/note.md" });
    const deepNode = result.tree?.find((node) => node.name === "docs")?.children?.find((node) => node.name === "deep")!;
    expect(deepNode.children?.find((node) => node.name === "note.md")).toMatchObject({ type: "file", relPath: "docs/deep/note.md" });
    expect(result.state.directories.map((item) => item.id)).toEqual([directoryId]);
    expect(fs.existsSync(path.join(root, "docs", "note.md"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "docs", "deep", "note.md"), "utf8")).toBe("# note\n![本地](<assets/note/pic.png>)\n![远程](https://example.com/remote.png)\n");
    expect(fs.existsSync(path.join(root, "docs", "assets", "note", "pic.png"))).toBe(false);
    const movedAsset = path.join(root, "docs", "deep", "assets", "note", "pic.png");
    expect(fs.existsSync(movedAsset)).toBe(true);
    expect(fs.readFileSync(movedAsset).equals(FILE_ACTION_PNG)).toBe(true);
    expect(service.readAsset(result.target, "assets/note/pic.png").dataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it("跨已打开目录移动：按目标 directoryId 落盘并一并搬附件目录", () => {
    const secondRoot = path.join(base, "notes-two");
    fs.mkdirSync(path.join(secondRoot, "inbox"), { recursive: true });
    const second = service.openDirectory(secondRoot);
    fs.writeFileSync(path.join(root, "docs", "note.md"), "# note\n![pic](assets/note/pic.png)\n");
    writeVaultAsset(path.join(root, "docs", "assets", "note", "pic.png"));
    const result = service.moveFile(dirTarget("docs/note.md"), second.id, "inbox");
    const realSecondRoot = fs.realpathSync(secondRoot);
    expect(result.changed).toBe(true);
    expect(result.name).toBe("note.md");
    expect(result.relPath).toBe("inbox/note.md");
    expect(result.absolutePath).toBe(path.join(realSecondRoot, "inbox", "note.md"));
    expect(result.target).toEqual({ kind: "directory", directoryId: second.id, relPath: "inbox/note.md" });
    expect(result.state.directories.map((item) => item.id)).toEqual([directoryId, second.id]);
    const inboxNode = result.tree?.find((node) => node.name === "inbox")!;
    expect(inboxNode.children?.find((node) => node.name === "note.md")).toMatchObject({ type: "file", relPath: "inbox/note.md" });
    expect(fs.existsSync(path.join(root, "docs", "note.md"))).toBe(false);
    expect(fs.readFileSync(path.join(secondRoot, "inbox", "note.md"), "utf8")).toBe("# note\n![pic](assets/note/pic.png)\n");
    expect(fs.existsSync(path.join(root, "docs", "assets", "note", "pic.png"))).toBe(false);
    expect(fs.existsSync(path.join(secondRoot, "inbox", "assets", "note", "pic.png"))).toBe(true);
    expect(service.readAsset(result.target, "assets/note/pic.png").dataUrl).toMatch(/^data:image\/png;base64,/);
    const sourceDocs = service.listDirectory(directoryId).find((node) => node.name === "docs")!;
    expect(sourceDocs.children?.some((node) => node.name === "note.md")).toBe(false);
  });

  it("移动到目录根：无本地图片引用时按笔记名搬 assets/<stem>/；无附件时不建 assets 目录", () => {
    fs.writeFileSync(path.join(root, "docs", "plain.md"), "plain\n");
    writeVaultAsset(path.join(root, "docs", "assets", "plain", "pic.png"));
    const moved = service.moveFile(dirTarget("docs/plain.md"), directoryId, "");
    expect(moved).toMatchObject({
      changed: true,
      name: "plain.md",
      relPath: "plain.md",
      absolutePath: path.join(realVaultRoot(), "plain.md"),
      target: { kind: "directory", directoryId, relPath: "plain.md" },
    });
    expect(moved.tree?.find((node) => node.name === "plain.md")).toMatchObject({ type: "file", relPath: "plain.md" });
    expect(fs.existsSync(path.join(root, "docs", "plain.md"))).toBe(false);
    expect(fs.existsSync(path.join(root, "plain.md"))).toBe(true);
    expect(fs.existsSync(path.join(root, "docs", "assets", "plain", "pic.png"))).toBe(false);
    expect(fs.existsSync(path.join(root, "assets", "plain", "pic.png"))).toBe(true);
    fs.writeFileSync(path.join(root, "docs", "empty.md"), "empty\n");
    const noAsset = service.moveFile(dirTarget("docs/empty.md"), directoryId, "docs/deep");
    expect(noAsset).toMatchObject({ changed: true, relPath: "docs/deep/empty.md", name: "empty.md" });
    expect(fs.existsSync(path.join(root, "docs", "deep", "empty.md"))).toBe(true);
    expect(fs.existsSync(path.join(root, "docs", "deep", "assets"))).toBe(false);
  });

  it("同目录同路径移动返回 changed:false（含 ./ 与尾斜杠规范化）", () => {
    const same = service.moveFile(dirTarget("docs/note.md"), directoryId, "docs");
    expect(same).toMatchObject({
      changed: false,
      name: "note.md",
      relPath: "docs/note.md",
      absolutePath: path.join(realVaultRoot(), "docs", "note.md"),
      target: { kind: "directory", directoryId, relPath: "docs/note.md" },
    });
    expect(same.tree).toBeDefined();
    const normalized = service.moveFile(dirTarget("docs/note.md"), directoryId, "./docs/");
    expect(normalized.changed).toBe(false);
    expect(normalized.relPath).toBe("docs/note.md");
    expect(fs.readFileSync(path.join(root, "docs", "note.md"), "utf8")).toBe("# note\n");
  });

  it("目标已有同名文件拒绝，不移动文件也不搬附件", () => {
    fs.writeFileSync(path.join(root, "docs", "note.md"), "# note\n![pic](assets/note/pic.png)\n");
    writeVaultAsset(path.join(root, "docs", "assets", "note", "pic.png"));
    fs.writeFileSync(path.join(root, "note.md"), "existing\n");
    expect(() => service.moveFile(dirTarget("docs/note.md"), directoryId, "")).toThrow(/目标目录已有同名文件：note/);
    expect(fs.readFileSync(path.join(root, "docs", "note.md"), "utf8")).toBe("# note\n![pic](assets/note/pic.png)\n");
    expect(fs.readFileSync(path.join(root, "note.md"), "utf8")).toBe("existing\n");
    expect(fs.existsSync(path.join(root, "docs", "assets", "note", "pic.png"))).toBe(true);
    expect(fs.existsSync(path.join(root, "assets"))).toBe(false);
  });

  it("正文引用的本地图片不在同一 assets/<folder>/ 下时拒绝移动", () => {
    const cases: Array<[string, RegExp]> = [
      ["![x](pics/pic.png)\n", /不在 assets/],
      ["![x](../assets/note/pic.png)\n", /不在 assets/],
      ["![x](assets/../pic.png)\n", /不在 assets/],
      ["![x](assets/note)\n", /不在 assets/],
      ["![x](assets/note/a.png)\n![y](assets/other/b.png)\n", /多个附件目录/],
    ];
    for (const [content, pattern] of cases) {
      fs.writeFileSync(path.join(root, "docs", "refs.md"), content);
      expect(() => service.moveFile(dirTarget("docs/refs.md"), directoryId, "docs/deep")).toThrow(pattern);
      expect(fs.existsSync(path.join(root, "docs", "refs.md"))).toBe(true);
      expect(fs.existsSync(path.join(root, "docs", "deep", "refs.md"))).toBe(false);
    }
  });

  it("目标已有同名附件目录 assets/<folder>/ 时提前拒绝，文件与源附件不动", () => {
    fs.writeFileSync(path.join(root, "docs", "note.md"), "# note\n![pic](assets/note/pic.png)\n");
    writeVaultAsset(path.join(root, "docs", "assets", "note", "pic.png"));
    fs.mkdirSync(path.join(root, "docs", "deep", "assets", "note"), { recursive: true });
    fs.writeFileSync(path.join(root, "docs", "deep", "assets", "note", "existing.png"), "existing");
    expect(() => service.moveFile(dirTarget("docs/note.md"), directoryId, "docs/deep")).toThrow(/同名附件目录 assets/);
    expect(fs.existsSync(path.join(root, "docs", "note.md"))).toBe(true);
    expect(fs.existsSync(path.join(root, "docs", "deep", "note.md"))).toBe(false);
    expect(fs.readFileSync(path.join(root, "docs", "assets", "note", "pic.png")).equals(FILE_ACTION_PNG)).toBe(true);
    expect(fs.readFileSync(path.join(root, "docs", "deep", "assets", "note", "existing.png"), "utf8")).toBe("existing");
  });

  it("源附件目录不是普通文件夹（符号链接）时拒绝移动", () => {
    fs.writeFileSync(path.join(root, "docs", "linked.md"), "![pic](assets/linked/pic.png)\n");
    const outsideLinked = path.join(base, "outside-linked");
    fs.mkdirSync(outsideLinked, { recursive: true });
    fs.mkdirSync(path.join(root, "docs", "assets"), { recursive: true });
    fs.symlinkSync(outsideLinked, path.join(root, "docs", "assets", "linked"), "dir");
    expect(() => service.moveFile(dirTarget("docs/linked.md"), directoryId, "docs/deep")).toThrow(/附件目录不是普通文件夹/);
    expect(fs.existsSync(path.join(root, "docs", "linked.md"))).toBe(true);
    expect(fs.existsSync(path.join(root, "docs", "deep", "linked.md"))).toBe(false);
    expect(fs.existsSync(outsideLinked)).toBe(true);
  });

  it("临时文件不支持移动到目录", () => {
    const loose = registerLooseTempFile(service, "Downloads/loose.md");
    expect(() => service.moveFile(loose.tempTarget, directoryId, "docs")).toThrow(/临时文件不支持移动到目录/);
    expect(fs.existsSync(loose.loosePath)).toBe(true);
  });

  it("非法目标目录/父目录拒绝：assets 段、缺失、非目录、越界、符号链接逃逸、未登记目录", () => {
    for (const destParent of ["assets", "docs/assets", "docs/assets/note"]) {
      expect(() => service.moveFile(dirTarget("docs/note.md"), directoryId, destParent)).toThrow(/不能将文件移动到附件目录 assets 中/);
    }
    expect(() => service.moveFile(dirTarget("docs/note.md"), directoryId, "docs/nope")).toThrow(/目标文件夹不存在/);
    expect(() => service.moveFile(dirTarget("docs/note.md"), directoryId, "docs/note.txt")).toThrow(/目标位置不是文件夹/);
    expect(() => service.moveFile(dirTarget("docs/note.md"), directoryId, "../outside")).toThrow(/路径越界/);
    expect(() => service.moveFile(dirTarget("docs/note.md"), directoryId, "/tmp")).toThrow(/不允许使用绝对路径/);
    expect(() => service.moveFile(dirTarget("docs/note.md"), "missing-dir", "docs")).toThrow(/已移除/);
    const outside = path.join(base, "outside");
    fs.mkdirSync(outside, { recursive: true });
    fs.symlinkSync(outside, path.join(root, "docs", "linkout"), "dir");
    expect(() => service.moveFile(dirTarget("docs/note.md"), directoryId, "docs/linkout")).toThrow(/越界/);
    expect(fs.existsSync(path.join(root, "docs", "note.md"))).toBe(true);
    expect(fs.existsSync(path.join(root, "docs", "deep", "note.md"))).toBe(false);
  });

  it("移动目录文件同步更新指向旧路径的 tempFiles 记录并持久化", () => {
    fs.writeFileSync(path.join(root, "docs", "extra.md"), "extra\n");
    service.registerTempFiles([path.join(root, "docs", "extra.md")]);
    const oldAbs = path.join(realVaultRoot(), "docs", "extra.md");
    const newAbs = path.join(realVaultRoot(), "docs", "deep", "extra.md");
    expect(service.getState().tempFiles).toEqual([expect.objectContaining({ name: "extra.md", path: oldAbs })]);
    const result = service.moveFile(dirTarget("docs/extra.md"), directoryId, "docs/deep");
    expect(result).toMatchObject({ changed: true, relPath: "docs/deep/extra.md", name: "extra.md" });
    expect(result.state.tempFiles).toEqual([expect.objectContaining({ name: "extra.md", path: newAbs })]);
    const persisted = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { tempFiles: Array<{ name: string; path: string }> };
    expect(persisted.tempFiles).toEqual([expect.objectContaining({ name: "extra.md", path: newAbs })]);
    const reloaded = new LocalMarkdownService(stateFile);
    expect(reloaded.getState().tempFiles).toEqual([expect.objectContaining({ name: "extra.md", path: newAbs })]);
    expect(fs.existsSync(oldAbs)).toBe(false);
    expect(fs.readFileSync(newAbs, "utf8")).toBe("extra\n");
  });

  it("移动目标不存在/非文件/越界时拒绝", () => {
    expect(() => service.moveFile(dirTarget("docs/missing.md"), directoryId, "docs/deep")).toThrow(/文件不存在或已被移动/);
    fs.mkdirSync(path.join(root, "docs", "folder.md"));
    expect(() => service.moveFile(dirTarget("docs/folder.md"), directoryId, "docs/deep")).toThrow(/不是文件/);
    expect(() => service.moveFile(dirTarget("docs/note.txt"), directoryId, "docs/deep")).toThrow(/Markdown/);
    const outside = path.join(base, "outside");
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "secret.md"), "SECRET\n");
    fs.symlinkSync(path.join(outside, "secret.md"), path.join(root, "docs", "escape.md"), "file");
    expect(() => service.moveFile(dirTarget("docs/escape.md"), directoryId, "docs/deep")).toThrow(/越界/);
    expect(fs.existsSync(path.join(root, "docs", "deep", "note.md"))).toBe(false);
  });
});

describe("LocalMarkdownService.deleteFile（移入回收站）", () => {
  it("未注入 trashFile 时拒绝删除", async () => {
    await expect(service.deleteFile(dirTarget("docs/note.md"))).rejects.toThrow(/当前环境不支持移入回收站/);
    expect(fs.existsSync(path.join(root, "docs", "note.md"))).toBe(true);
  });

  it("目录文件删除：调用 trashFile(abs)，返回新树并移除指向该路径的 tempFiles 记录", async () => {
    writeVaultAsset(path.join(root, "docs", "assets", "note", "pic.png"));
    service.registerTempFiles([path.join(root, "docs", "note.md")]);
    const abs = path.join(realVaultRoot(), "docs", "note.md");
    const trashed: string[] = [];
    const trashFile = vi.fn(async (target: string) => {
      trashed.push(target);
      fs.rmSync(target, { force: true });
    });
    const deleting = new LocalMarkdownService(stateFile, { trashFile });
    expect(deleting.getState().tempFiles).toHaveLength(1);
    const result = await deleting.deleteFile(dirTarget("docs/note.md"));
    expect(trashFile).toHaveBeenCalledTimes(1);
    expect(trashed).toEqual([abs]);
    expect(fs.existsSync(abs)).toBe(false);
    expect(result.directoryId).toBe(directoryId);
    const docsNode = result.tree?.find((node) => node.name === "docs")!;
    expect(docsNode.children?.some((node) => node.name === "note.md")).toBe(false);
    expect(result.state.tempFiles).toEqual([]);
    const persisted = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { tempFiles: unknown[] };
    expect(persisted.tempFiles).toEqual([]);
    // 附件目录保留为磁盘孤儿（既有口径：删除只移走 md 文件）。
    expect(fs.existsSync(path.join(root, "docs", "assets", "note", "pic.png"))).toBe(true);
    const reloaded = new LocalMarkdownService(stateFile);
    expect(reloaded.getState().tempFiles).toEqual([]);
    expect(reloaded.getState().directories.map((item) => item.id)).toEqual([directoryId]);
  });

  it("临时文件删除：返回 state 并移除记录，不影响其它临时文件", async () => {
    const first = path.join(base, "Downloads", "first.md");
    const second = path.join(base, "Downloads", "second.md");
    fs.mkdirSync(path.dirname(first), { recursive: true });
    fs.writeFileSync(first, "first\n");
    fs.writeFileSync(second, "second\n");
    const { added } = service.registerTempFiles([first, second]);
    const firstAdded = added.find((item) => item.name === "first.md")!;
    const secondAdded = added.find((item) => item.name === "second.md")!;
    const firstTarget = { kind: "temp" as const, tempFileId: firstAdded.id };
    const trashFile = vi.fn(async (target: string) => { fs.rmSync(target, { force: true }); });
    const deleting = new LocalMarkdownService(stateFile, { trashFile });
    const result = await deleting.deleteFile(firstTarget);
    expect(trashFile).toHaveBeenCalledWith(firstAdded.path);
    expect(fs.existsSync(firstAdded.path)).toBe(false);
    expect(fs.existsSync(secondAdded.path)).toBe(true);
    expect(result.directoryId).toBeUndefined();
    expect(result.tree).toBeUndefined();
    expect(result.state.tempFiles.map((item) => item.id)).toEqual([secondAdded.id]);
    const persisted = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { tempFiles: Array<{ id: string }> };
    expect(persisted.tempFiles.map((item) => item.id)).toEqual([secondAdded.id]);
    const reloaded = new LocalMarkdownService(stateFile);
    expect(reloaded.getState().tempFiles.map((item) => item.id)).toEqual([secondAdded.id]);
  });

  it("目标不存在/未授权/越界时不调用 trashFile", async () => {
    const trashFile = vi.fn(async () => undefined);
    const deleting = new LocalMarkdownService(stateFile, { trashFile });
    const outside = path.join(base, "outside");
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "secret.md"), "SECRET\n");
    fs.symlinkSync(path.join(outside, "secret.md"), path.join(root, "docs", "escape.md"), "file");
    const cases: Array<[Parameters<typeof deleting.deleteFile>[0], RegExp]> = [
      [dirTarget("docs/missing.md"), /文件不存在或已被移动/],
      [dirTarget("../outside.md"), /越界/],
      [dirTarget("/etc/passwd.md"), /绝对路径/],
      [dirTarget("docs/note.txt"), /Markdown/],
      [dirTarget("docs/escape.md"), /越界/],
      [{ kind: "directory", directoryId: "missing", relPath: "docs/note.md" }, /已移除/],
      [{ kind: "temp", tempFileId: "missing" }, /临时文件记录不存在/],
    ];
    for (const [target, pattern] of cases) {
      await expect(deleting.deleteFile(target)).rejects.toThrow(pattern);
      expect(trashFile).not.toHaveBeenCalled();
    }
    expect(fs.existsSync(path.join(root, "docs", "note.md"))).toBe(true);
    expect(fs.readFileSync(path.join(outside, "secret.md"), "utf8")).toBe("SECRET\n");
    expect(deleting.getState().tempFiles).toEqual([]);
  });

  it("trashFile 抛错时 state 不变、文件与临时记录保留", async () => {
    service.registerTempFiles([path.join(root, "docs", "note.md")]);
    const beforeRaw = fs.readFileSync(stateFile, "utf8");
    const trashFile = vi.fn(async () => { throw new Error("回收站不可用"); });
    const deleting = new LocalMarkdownService(stateFile, { trashFile });
    const before = deleting.getState();
    await expect(deleting.deleteFile(dirTarget("docs/note.md"))).rejects.toThrow(/回收站不可用/);
    expect(trashFile).toHaveBeenCalledTimes(1);
    expect(deleting.getState()).toEqual(before);
    expect(fs.readFileSync(stateFile, "utf8")).toBe(beforeRaw);
    expect(fs.existsSync(path.join(root, "docs", "note.md"))).toBe(true);
    expect(deleting.listDirectory(directoryId).find((node) => node.name === "docs")?.children?.some((node) => node.name === "note.md")).toBe(true);
  });
});
