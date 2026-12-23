/** 261222 导出端口回归：dev(19877) 导出 canonical(19876) md_cache 里的资源不能全丢。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const state = vi.hoisted(() => ({ port: 19877 }));
vi.mock("./assetServer.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./assetServer.js")>();
  return { ...actual, currentAssetServerPort: () => state.port };
});

import { NoteExport, localAssetMdImgRe } from "./noteExport.js";

let dir: string;
let noteExport: NoteExport;
const NOTE = "note-1";
const MD = "![](http://127.0.0.1:19876/note-1/pic.png)\n\n正文";

beforeEach(() => {
  state.port = 19877;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "lake-export-port-"));
  const assets = path.join(dir, "note-assets");
  fs.mkdirSync(path.join(assets, NOTE), { recursive: true });
  fs.writeFileSync(path.join(assets, NOTE, "pic.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const db = { prepare: () => ({ get: () => ({ kind: "doc", title: "导出端口测试" }) }) };
  noteExport = new NoteExport({
    db: db as never,
    notePathFor: () => path.join(dir, "notes", NOTE + ".lake"),
    noteAssetsDir: assets,
    readNoteCaches: () => ({ markdown: MD, plain: "正文" }),
  });
});

afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe("261222 导出：dev 端口 19877 也要匹配规范 19876 的资产 URL", () => {
  it("md 图片正则同时认 19876 和当前 19877；仍不认无关端口", () => {
    expect(localAssetMdImgRe(19877).exec("![](http://127.0.0.1:19876/n1/a.png)")?.[3]).toBe("a.png");
    expect(localAssetMdImgRe(19877).exec("![](http://127.0.0.1:19877/n1/a.png)")?.[3]).toBe("a.png");
    expect(localAssetMdImgRe(19877).exec("![](http://127.0.0.1:19888/n1/a.png)")).toBeNull();
  });

  it("Markdown 资料包在 dev 端口下复制图片并改写相对路径（不再 images 空）", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "lake-export-port-out-"));
    try {
      const result = noteExport.exportNotePackage(NOTE, base);
      expect(result.imageCount).toBe(1);
      expect(result.skipped).toBe(0);
      const index = fs.readFileSync(path.join(result.exportDir, "index.md"), "utf8");
      expect(index).toContain("![](images/pic.png)");
      expect(fs.existsSync(path.join(result.exportDir, "images", "pic.png"))).toBe(true);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  });

  it("PDF HTML 在 dev 端口下把 canonical 图片内嵌成 data URI", async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "lake-export-port-pdf-"));
    try {
      const prep = await noteExport.exportPdfHtml(NOTE, base);
      const html = fs.readFileSync(prep.htmlPath, "utf8");
      expect(prep.imageCount).toBe(1);
      expect(prep.skipped).toBe(0);
      expect(html.includes('src="data:image/png;base64,')).toBe(true);
      expect(html).not.toContain("127.0.0.1:19876");
      fs.rmSync(prep.tempDir, { recursive: true, force: true });
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  });
});