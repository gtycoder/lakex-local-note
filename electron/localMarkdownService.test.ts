import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalMarkdownService } from "./localMarkdownService.js";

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
    const tree = service.listDirectory();
    expect(tree.map((n) => n.name)).toEqual(["docs", "README.md"]);
    expect(tree[0].children?.map((n) => n.name)).toEqual(["deep", "note.md"]);
    expect(tree[0].children?.[0].children?.[0].relPath).toBe("docs/deep/child.md");
    const reloaded = new LocalMarkdownService(stateFile);
    expect(reloaded.getState().directory?.id).toBe(directoryId);
    expect(reloaded.listDirectory()).toHaveLength(2);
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
    expect(() => service.readFile({ kind: "directory", directoryId: "other", relPath: "README.md" })).toThrow(/已切换/);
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
});
