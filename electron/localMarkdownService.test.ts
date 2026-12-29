import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    fs.writeFileSync(path.join(root, "assets", "pic.png"), png);
    fs.writeFileSync(path.join(base, "outside.png"), png);
    const ok = service.readAsset(dirTarget("docs/note.md"), "../assets/pic.png");
    expect(ok.dataUrl).toMatch(/^data:image\/png;base64,/);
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
    expect(first).toEqual({ relPath: "../assets/截图.png", name: "截图.png" });
    expect(fs.existsSync(path.join(root, "assets", "截图.png"))).toBe(true);
    const second = service.importAsset(dirTarget("docs/note.md"), "截图.png", png);
    expect(second.name).toBe("截图-2.png");
    expect(service.readAsset(dirTarget("docs/note.md"), first.relPath).dataUrl).toMatch(/^data:image\/png;base64,/);
    // 名字里的路径分隔符被剥除，不会逃出 assets/
    const sanitized = service.importAsset(dirTarget("README.md"), "../../evil.png", png);
    expect(sanitized.relPath).toBe("assets/evil.png");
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
  });

  it("临时文件的粘贴图片写在文件所在目录的 assets/，不写入授权根之外", () => {
    const loose = path.join(base, "loose-dir", "loose.md");
    fs.mkdirSync(path.dirname(loose), { recursive: true });
    fs.writeFileSync(loose, "loose\n");
    const { added } = service.registerTempFiles([loose]);
    const target = { kind: "temp" as const, tempFileId: added[0].id };
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const res = service.importAsset(target, "pasted.png", png);
    expect(res.relPath).toBe("assets/pasted.png");
    expect(fs.existsSync(path.join(base, "loose-dir", "assets", "pasted.png"))).toBe(true);
    expect(service.readAsset(target, res.relPath).dataUrl).toMatch(/^data:image\/png/);
  });
});
