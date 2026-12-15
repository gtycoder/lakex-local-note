/**
 * 主进程跨文档资产复制单测（261209）。
 *
 * 用临时目录模拟两篇文档的 note-assets；断言重点是：
 * ① 目标磁盘名是**新**的（不沿用源名）、扩展名沿用、字节一致；
 * ② 缺目录/缺文件/非法名/超限都只进 failures，不抛整体，且不影响同批其它文件；
 * ③ 同批重复文件名只复制一次（孤儿登记也只一次）；
 * ④ 落盘后按目标 id + 新磁盘名登记孤儿，url 指向目标文档；
 * ⑤ id 非法/请求形状不对 ⇒ 整条拒绝（IpcInputError）。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ASSET_NAME_FULL_RE,
  DATA_TABLE_COPY_MAX_BYTES,
  copyNoteAssets,
  createNoteAssetCopier,
  type NoteAssetCopyDeps,
} from "./dataTableAssetCopy";

const SOURCE_ID = "note-source";
const TARGET_ID = "note-target";
const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function makeHarness(): {
  deps: NoteAssetCopyDeps;
  registerOrphan: ReturnType<typeof vi.fn>;
  sourceDir: string;
  targetDir: string;
} {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lake-datatable-copy-"));
  tempRoots.push(root);
  const registerOrphan = vi.fn();
  const deps: NoteAssetCopyDeps = {
    noteAssetsDirFor: (noteId) => path.join(root, noteId),
    assetUrl: (noteId, filename) => `http://127.0.0.1:19877/${noteId}/${filename}`,
    registerOrphan,
  };
  return {
    deps,
    registerOrphan,
    sourceDir: path.join(root, SOURCE_ID),
    targetDir: path.join(root, TARGET_ID),
  };
}

function writeAsset(dir: string, filename: string, bytes: Buffer | string = "asset-bytes"): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), bytes);
}

function request(filenames: string[]): { sourceNoteId: string; targetNoteId: string; filenames: string[] } {
  return { sourceNoteId: SOURCE_ID, targetNoteId: TARGET_ID, filenames };
}

describe("copyNoteAssets：主进程复制资产", () => {
  it("复制到目标目录、换新磁盘名、保留扩展名，并登记目标孤儿", () => {
    const { deps, registerOrphan, sourceDir, targetDir } = makeHarness();
    const sourceFilename = "1700000000000_aaaaaaaa.pdf";
    writeAsset(sourceDir, sourceFilename, Buffer.from("pdf-bytes"));

    const result = copyNoteAssets(deps, request([sourceFilename]));

    expect(result.failures).toEqual([]);
    expect(result.refs).toHaveLength(1);
    const [ref] = result.refs;
    expect(ref.sourceFilename).toBe(sourceFilename);
    // 关键：绝不沿用源磁盘名（同名覆盖 + 时间戳语义），但扩展名沿用。
    expect(ref.filename).not.toBe(sourceFilename);
    expect(ASSET_NAME_FULL_RE.test(ref.filename)).toBe(true);
    expect(ref.filename.endsWith(".pdf")).toBe(true);
    expect(ref.url).toBe(`http://127.0.0.1:19877/${TARGET_ID}/${ref.filename}`);
    expect(ref.size).toBe(Buffer.from("pdf-bytes").length);
    expect(ref.mime).toBe("application/pdf");
    expect(fs.readFileSync(path.join(targetDir, ref.filename))).toEqual(Buffer.from("pdf-bytes"));
    expect(registerOrphan).toHaveBeenCalledTimes(1);
    expect(registerOrphan).toHaveBeenCalledWith(TARGET_ID, ref.filename, ref.size, "application/pdf");
    // 源文件保持原样（复制不是搬运）。
    expect(fs.existsSync(path.join(sourceDir, sourceFilename))).toBe(true);
  });

  it("卡节点重开复用本卡回执；其它卡或已清理的目标文件会重新复制", () => {
    const { deps, registerOrphan, sourceDir, targetDir } = makeHarness();
    const filename = "1700000000000_aaaaaaaa.pdf";
    writeAsset(sourceDir, filename, "source");
    writeAsset(targetDir, "1700000000001_bbbbbbbb.pdf", "target-existing");
    const copy = createNoteAssetCopier(deps);
    const input = { ...request([filename]), cardId: "card-1" };
    const first = copy(input);
    expect(first.failures).toEqual([]);
    expect(copy(input)).toEqual(first);
    expect(registerOrphan).toHaveBeenCalledTimes(1);

    const second = copy({ ...input, cardId: "card-2" });
    expect(second.refs[0].filename).not.toBe(first.refs[0].filename);
    expect(registerOrphan).toHaveBeenCalledTimes(2);

    fs.unlinkSync(path.join(targetDir, first.refs[0].filename));
    const retried = copy(input);
    expect(retried.failures).toEqual([]);
    expect(retried.refs[0].filename).not.toBe(first.refs[0].filename);
    expect(fs.readFileSync(path.join(sourceDir, filename), "utf8")).toBe("source");
    expect(fs.readFileSync(path.join(targetDir, "1700000000001_bbbbbbbb.pdf"), "utf8")).toBe("target-existing");
  });

  it("源文档资产目录不存在 ⇒ 每条失败、不抛整体", () => {
    const { deps, registerOrphan, targetDir } = makeHarness();
    const filenames = ["1700000000000_aaaaaaaa.pdf"];

    const result = copyNoteAssets(deps, request(filenames));

    expect(result.refs).toEqual([]);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].filename).toBe(filenames[0]);
    expect(result.failures[0].reason).toContain("目录不存在");
    expect(registerOrphan).not.toHaveBeenCalled();
    expect(fs.existsSync(targetDir)).toBe(false);
  });

  it("缺单个文件只失败该条，同批其它文件照常复制", () => {
    const { deps, sourceDir, targetDir } = makeHarness();
    const missing = "1700000000001_bbbbbbbb.pdf";
    const present = "1700000000002_cccccccc.png";
    writeAsset(sourceDir, present, Buffer.from("png"));

    const result = copyNoteAssets(deps, request([missing, present]));

    expect(result.refs).toHaveLength(1);
    expect(result.refs[0].sourceFilename).toBe(present);
    expect(result.refs[0].filename.endsWith(".png")).toBe(true);
    expect(result.failures).toEqual([{ filename: missing, reason: "源资产文件不存在（可能已清理）" }]);
    expect(fs.readdirSync(targetDir)).toHaveLength(1);
  });

  it("非法文件名逐条拒绝（路径穿越 / 非约定名 / 大写扩展名），且不落盘", () => {
    const { deps, sourceDir, targetDir } = makeHarness();
    fs.mkdirSync(sourceDir, { recursive: true });
    const invalid = [
      "../../evil.pdf",
      "1700000000000_aaaaaaaa/../../evil.pdf",
      "report.pdf",
      "1700000000000_aaaaaaaa.PDF",
      "1700000000000_AAAAAAAA.pdf",
      "1700000000000_aaaaaaaa.tar.gz",
    ];

    const result = copyNoteAssets(deps, request(invalid));

    expect(result.refs).toEqual([]);
    expect(result.failures.map((item) => item.filename)).toEqual(invalid);
    for (const item of result.failures) expect(item.reason).toContain("资产命名约定");
    expect(fs.existsSync(targetDir)).toBe(false);
  });

  it("单文件超过 25 MiB ⇒ 该条失败，不复制", () => {
    const { deps, registerOrphan, sourceDir, targetDir } = makeHarness();
    const oversized = "1700000000003_dddddddd.zip";
    fs.mkdirSync(sourceDir, { recursive: true });
    // 稀疏文件：逻辑大小超限，不实际占用 25 MiB 磁盘。
    fs.writeFileSync(path.join(sourceDir, oversized), "");
    fs.truncateSync(path.join(sourceDir, oversized), DATA_TABLE_COPY_MAX_BYTES + 1);

    const result = copyNoteAssets(deps, request([oversized]));

    expect(result.refs).toEqual([]);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].reason).toContain("25 MiB 上限");
    expect(registerOrphan).not.toHaveBeenCalled();
    expect(fs.existsSync(targetDir)).toBe(false);
  });

  it("同批重复文件名只复制一次、只登记一次孤儿", () => {
    const { deps, registerOrphan, sourceDir } = makeHarness();
    const sourceFilename = "1700000000004_eeeeeeee.txt";
    writeAsset(sourceDir, sourceFilename, "hello");

    const result = copyNoteAssets(deps, request([sourceFilename, sourceFilename, sourceFilename]));

    expect(result.refs).toHaveLength(1);
    expect(result.failures).toEqual([]);
    expect(registerOrphan).toHaveBeenCalledTimes(1);
  });

  it("空文件名列表 = 无事发生", () => {
    const { deps, registerOrphan } = makeHarness();
    expect(copyNoteAssets(deps, request([]))).toEqual({ refs: [], failures: [] });
    expect(registerOrphan).not.toHaveBeenCalled();
  });

  it("id 非法 / filenames 形状不对 ⇒ 整条拒绝", () => {
    const { deps } = makeHarness();
    expect(() => copyNoteAssets(deps, { sourceNoteId: "../etc", targetNoteId: TARGET_ID, filenames: [] })).toThrow("源文档 id 无效");
    expect(() => copyNoteAssets(deps, { sourceNoteId: SOURCE_ID, targetNoteId: "", filenames: [] })).toThrow("目标文档 id 无效");
    expect(() => copyNoteAssets(deps, { sourceNoteId: SOURCE_ID, targetNoteId: TARGET_ID, filenames: "x" })).toThrow("filenames 必须是文件名数组");
    expect(() => copyNoteAssets(deps, { sourceNoteId: SOURCE_ID, targetNoteId: TARGET_ID, filenames: [123] })).toThrow("filenames 只能包含字符串");
    expect(() => copyNoteAssets(deps, null)).toThrow("资产复制请求无效");
  });
});
