/**
 * 本地 Markdown 文件服务（261228）：独立于 Lake store / 同步 / SQLite 的纯文件编辑后端。
 *
 * 边界：
 * - 只操作通过系统选择框登记过的本地目录（多个；目录 id → 绝对路径），或用户显式打开的 .md 临时条目；
 * - 目录内只用 id + 相对路径（posix），拒绝绝对路径 / .. 越界 / 符号链接逃逸；
 * - 临时条目是「原地引用」而非物理移动/复制：不搬动原文件，只登记路径供编辑器打开；
 * - 不写正文数据库、不做历史/索引/同步；状态只记目录与临时文件清单（userData 下一个 JSON）；
 * - 所有写盘 = 同目录临时文件 + fsync + rename 原子替换；保存前用 sha256 检测外部改动；
 * - 保留原文件 BOM 与主导行尾（CRLF/LF）；编辑器内部统一 LF。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createPinnedHttpFetcher } from "./httpFetcher.js";
import { downloadRemoteImageBytes } from "./remoteImageDownload.js";
import type { HttpFetcher } from "../src/core/httpFetcher.js";
import type {
  LocalMarkdownCreateResult,
  LocalMarkdownDeleteResult,
  LocalMarkdownDirectoryInfo,
  LocalMarkdownFileActionResult,
  LocalMarkdownFileMeta,
  LocalMarkdownImportAssetResult,
  LocalMarkdownReadResult,
  LocalMarkdownState,
  LocalMarkdownTarget,
  LocalMarkdownTempFileInfo,
  LocalMarkdownTreeNode,
  LocalMarkdownWriteResult,
  LocalMarkdownEol,
} from "../src/core/localMarkdown.js";

export const LOCAL_MARKDOWN_MD_EXT = /\.(md|markdown)$/i;
export const LOCAL_MARKDOWN_MAX_BYTES = 20 * 1024 * 1024;
export const LOCAL_MARKDOWN_MAX_ASSET_BYTES = 20 * 1024 * 1024;
const IMAGE_MIME: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".bmp": "image/bmp", ".ico": "image/x-icon", ".avif": "image/avif",
};
/** 允许通过粘贴/拖入写入的图片类型（不接收 SVG：避免把可执行标记当图片存进用户目录）。 */
const UPLOAD_IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);
const COLLATOR = new Intl.Collator("zh-Hans-CN", { numeric: true });
const IGNORED_DIR = (name: string) => name.startsWith(".") || name === "node_modules";

interface PersistedLocalMarkdownState {
  version: 2;
  directories: LocalMarkdownDirectoryInfo[];
  tempFiles: LocalMarkdownTempFileInfo[];
}

const EMPTY_PERSISTED: PersistedLocalMarkdownState = { version: 2, directories: [], tempFiles: [] };

function sha256(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function isSubpath(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (!path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep));
}

function resolveInside(root: string, rel: string): string {
  if (typeof rel !== "string" || rel.includes("\0")) throw new Error("路径无效");
  if (path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) throw new Error("不允许使用绝对路径");
  const abs = path.resolve(root, rel);
  if (!isSubpath(root, abs)) throw new Error("路径越界");
  return abs;
}

function toPosix(rel: string): string {
  return rel.split(path.sep).join("/");
}

/** 文件名 / 目录名安全片段：去 Markdown 链接特殊字符与空白，防路径穿越，保证相对链接可解析。 */
function safeStem(raw: string, fallback: string): string {
  const stem = raw
    .replace(/[\\/:*?"<>|[\]()#%&\x00-\x1f]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);
  return stem || fallback;
}

/** 重命名时规范化文件名：与创建同口径；不带扩展名时沿用原 Markdown 扩展名。 */
function normalizeRenamedMarkdownName(rawName: string, oldName: string): string {
  const trimmed = String(rawName ?? "").trim();
  if (!trimmed) throw new Error("请输入文件名");
  if (/[\\/\0]|^\.\.?$/.test(trimmed) || trimmed.startsWith(".")) throw new Error("文件名不能包含路径分隔符，也不能以 . 开头");
  let name = trimmed;
  if (!LOCAL_MARKDOWN_MD_EXT.test(name)) {
    const ext = path.extname(name);
    if (ext && ext !== ".") throw new Error("只能使用 Markdown 扩展名（.md / .markdown）");
    const oldExt = path.extname(oldName).toLowerCase();
    name = name.replace(/\.$/, "") + (oldExt === ".markdown" ? ".markdown" : ".md");
  }
  if (name.length > 255) throw new Error("文件名过长");
  return name;
}

/** 提取正文里引用的本地相对图片路径（跳过远程 / data / 绝对路径）；移动文件时用于判断附件目录。 */
function collectLocalImageRefs(content: string): string[] {
  const refs: string[] = [];
  const re = /!\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))/g;
  for (const match of content.matchAll(re)) {
    const raw = (match[1] ?? match[2] ?? "").trim();
    if (!raw) continue;
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(raw)) continue;
    refs.push(raw.replace(/^\.\//, "").split(/[?#]/)[0]);
  }
  return refs;
}

function decodeText(raw: Buffer): { content: string; eol: LocalMarkdownEol; bom: boolean } {
  if (raw.length >= 2 && ((raw[0] === 0xFF && raw[1] === 0xFE) || (raw[0] === 0xFE && raw[1] === 0xFF))) {
    throw new Error("暂不支持 UTF-16 编码，请先转换为 UTF-8");
  }
  const bom = raw.length >= 3 && raw[0] === 0xEF && raw[1] === 0xBB && raw[2] === 0xBF;
  const text = raw.subarray(bom ? 3 : 0).toString("utf8");
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/\n/g) ?? []).length - crlf;
  const eol: LocalMarkdownEol = crlf > lf ? "crlf" : "lf";
  return { content: text.replace(/\r\n?/g, "\n"), eol, bom };
}

function encodeText(content: string, eol: LocalMarkdownEol, bom: boolean): Buffer {
  const lf = content.replace(/\r\n?/g, "\n");
  const body = eol === "crlf" ? lf.replace(/\n/g, "\r\n") : lf;
  const bytes = Buffer.from(body, "utf8");
  return bom ? Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), bytes]) : bytes;
}

function encodeDataUrl(raw: Buffer, mime: string): string {
  return "data:" + mime + ";base64," + raw.toString("base64");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 校验目标真实路径仍位于授权根内（防符号链接逃逸）。目标不存在时抛“文件不存在”。 */
function assertRealInsideRoot(realRoot: string, abs: string): void {
  let real: string;
  try { real = fs.realpathSync(abs); } catch { throw new Error("文件不存在或无法访问"); }
  if (!isSubpath(realRoot, real)) throw new Error("路径越界（符号链接指向授权目录之外）");
}

/** 按图片扩展名校验文件头，避免把任意二进制内容伪装成图片落盘。 */
function matchesImageSignature(ext: string, bytes: Buffer): boolean {
  const starts = (...sig: number[]) => sig.every((byte, index) => bytes[index] === byte);
  if (ext === ".png") return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (ext === ".jpg" || ext === ".jpeg") return starts(0xff, 0xd8, 0xff);
  if (ext === ".gif") return bytes.subarray(0, 6).toString("ascii") === "GIF87a" || bytes.subarray(0, 6).toString("ascii") === "GIF89a";
  if (ext === ".webp") return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (ext === ".bmp") return bytes.subarray(0, 2).toString("ascii") === "BM";
  return false;
}

export class LocalMarkdownService {
  private readonly stateFile: string;
  private state: PersistedLocalMarkdownState;
  /** 复用 Lakex 的主进程 SSRF 安全下载器（连接层钉死 DNS、多地址故障转移、防盗链 Referer、重试预算）。 */
  private readonly remoteFetcher: HttpFetcher;
  /** 删除文件 = 移到系统回收站：由 IPC 层注入 Electron shell.trashItem；纯 Node/测试环境缺省不可用。 */
  private readonly trashFile: ((abs: string) => Promise<void>) | null;

  constructor(stateFile: string, deps: { remoteFetcher?: HttpFetcher; trashFile?: (abs: string) => Promise<void> } = {}) {
    this.stateFile = stateFile;
    this.remoteFetcher = deps.remoteFetcher ?? createPinnedHttpFetcher();
    this.trashFile = deps.trashFile ?? null;
    this.state = this.loadState();
    if (this.pruneState()) this.persistState();
  }

  private loadState(): PersistedLocalMarkdownState {
    try {
      const raw = JSON.parse(fs.readFileSync(this.stateFile, "utf8")) as Partial<PersistedLocalMarkdownState>;
      // 只认 v2 形状（多目录）；旧单目录状态不做兼容迁移（登记信息可重建）。
      const directories = raw.version === 2 && Array.isArray(raw.directories)
        ? raw.directories
          .filter((item): item is LocalMarkdownDirectoryInfo => !!item && typeof item.id === "string" && typeof item.path === "string")
          .map((item) => ({ id: item.id, name: String(item.name ?? ""), path: item.path, addedAt: Number(item.addedAt) || 0 }))
        : [];
      const tempFiles = Array.isArray(raw.tempFiles)
        ? raw.tempFiles.filter((item): item is LocalMarkdownTempFileInfo => !!item && typeof item.id === "string" && typeof item.path === "string")
          .map((item) => ({ id: item.id, name: String(item.name ?? path.basename(item.path)), path: item.path, addedAt: Number(item.addedAt) || 0 }))
        : [];
      return { version: 2, directories, tempFiles };
    } catch {
      return { ...EMPTY_PERSISTED, tempFiles: [] };
    }
  }

  private pruneState(): boolean {
    let changed = false;
    const keptDirectories: LocalMarkdownDirectoryInfo[] = [];
    const seenPaths = new Set<string>();
    for (const directory of this.state.directories) {
      try {
        if (!fs.statSync(directory.path).isDirectory()) { changed = true; continue; }
        const real = fs.realpathSync(directory.path);
        if (real !== directory.path) { directory.path = real; changed = true; }
        if (seenPaths.has(real)) { changed = true; continue; }
        seenPaths.add(real);
        keptDirectories.push(directory);
      } catch { changed = true; }
    }
    if (keptDirectories.length !== this.state.directories.length) { this.state.directories = keptDirectories; changed = true; }
    const kept = this.state.tempFiles.filter((item) => {
      try { return fs.statSync(item.path).isFile(); } catch { changed = true; return false; }
    });
    if (kept.length !== this.state.tempFiles.length) { this.state.tempFiles = kept; changed = true; }
    return changed;
  }

  private persistState(): void {
    const dir = path.dirname(this.stateFile);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, "." + path.basename(this.stateFile) + "." + process.pid + "." + crypto.randomBytes(6).toString("hex") + ".tmp");
    try {
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), "utf8");
      fs.renameSync(tmp, this.stateFile);
    } catch (error) {
      try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
      throw error;
    }
  }

  private publicState(): LocalMarkdownState {
    return {
      directories: this.state.directories.map((directory) => ({ ...directory })),
      tempFiles: this.state.tempFiles.map((item) => ({ ...item })),
    };
  }

  getState(): LocalMarkdownState {
    return this.publicState();
  }

  openDirectory(dirPath: string): LocalMarkdownDirectoryInfo {
    let real: string;
    try { real = fs.realpathSync(dirPath); } catch { throw new Error("目录不存在或无法访问"); }
    if (!fs.statSync(real).isDirectory()) throw new Error("请选择一个目录");
    const existing = this.state.directories.find((directory) => directory.path === real);
    if (existing) return { ...existing };
    const info: LocalMarkdownDirectoryInfo = {
      id: crypto.randomUUID(),
      name: path.basename(real) || real,
      path: real,
      addedAt: Date.now(),
    };
    this.state.directories.push(info);
    this.persistState();
    return { ...info };
  }

  closeDirectory(directoryId: string): LocalMarkdownState {
    const next = this.state.directories.filter((directory) => directory.id !== directoryId);
    if (next.length !== this.state.directories.length) {
      this.state.directories = next;
      this.persistState();
    }
    return this.publicState();
  }

  listDirectory(directoryId: string): LocalMarkdownTreeNode[] {
    const directory = this.requireDirectory(directoryId);
    const root = directory.path;
    /** assets/ 附件目录：按笔记分子目录（assets/<笔记名>/），递归列出其中图片供目录树/预览。 */
    const listAssetTree = (absAssets: string, relAssets: string): LocalMarkdownTreeNode[] => {
      let entries: fs.Dirent[];
      try { entries = fs.readdirSync(absAssets, { withFileTypes: true }); } catch { return []; }
      const dirs: LocalMarkdownTreeNode[] = [];
      const images: LocalMarkdownTreeNode[] = [];
      for (const entry of entries) {
        if (IGNORED_DIR(entry.name)) continue;
        const rel = relAssets + "/" + entry.name;
        if (entry.isDirectory() && !entry.isSymbolicLink()) {
          dirs.push({ name: entry.name, relPath: rel, type: "directory", assetDir: true, children: listAssetTree(path.join(absAssets, entry.name), rel) });
        } else if (entry.isFile() && !entry.isSymbolicLink() && UPLOAD_IMAGE_EXT.has(path.extname(entry.name).toLowerCase())) {
          images.push({ name: entry.name, relPath: rel, type: "image" });
        }
      }
      dirs.sort((a, b) => COLLATOR.compare(a.name, b.name));
      images.sort((a, b) => COLLATOR.compare(a.name, b.name));
      return [...dirs, ...images];
    };
    const walk = (absDir: string, relDir: string): LocalMarkdownTreeNode[] => {
      let entries: fs.Dirent[];
      try { entries = fs.readdirSync(absDir, { withFileTypes: true }); } catch { return []; }
      const dirs: LocalMarkdownTreeNode[] = [];
      const files: LocalMarkdownTreeNode[] = [];
      for (const entry of entries) {
        if (IGNORED_DIR(entry.name)) continue;
        const rel = relDir ? relDir + "/" + entry.name : entry.name;
        if (entry.isDirectory() && !entry.isSymbolicLink()) {
          if (entry.name === "assets") {
            dirs.push({ name: entry.name, relPath: rel, type: "directory", assetDir: true, children: listAssetTree(path.join(absDir, entry.name), rel) });
            continue;
          }
          const children = walk(path.join(absDir, entry.name), rel);
          if (children.length > 0) dirs.push({ name: entry.name, relPath: rel, type: "directory", children });
        } else if (entry.isFile() && LOCAL_MARKDOWN_MD_EXT.test(entry.name)) {
          files.push({ name: entry.name, relPath: rel, type: "file" });
        }
      }
      dirs.sort((a, b) => COLLATOR.compare(a.name, b.name));
      files.sort((a, b) => COLLATOR.compare(a.name, b.name));
      return [...dirs, ...files];
    };
    return walk(root, "");
  }

  private requireDirectory(directoryId: string): LocalMarkdownDirectoryInfo {
    const directory = this.state.directories.find((item) => item.id === directoryId);
    if (!directory) throw new Error("本地目录已移除，请重新打开");
    return directory;
  }

  private resolveDirectoryFile(directoryId: string, relPath: string): { abs: string; root: string; directory: LocalMarkdownDirectoryInfo } {
    const directory = this.requireDirectory(directoryId);
    if (!LOCAL_MARKDOWN_MD_EXT.test(relPath)) throw new Error("只能操作 Markdown 文件（.md / .markdown）");
    const abs = resolveInside(directory.path, relPath);
    // 词法校验之外再做真实路径复核：拒绝经符号链接目录/文件逃出授权根。
    let realRoot: string;
    try { realRoot = fs.realpathSync(directory.path); } catch { throw new Error("目录不存在或无法访问"); }
    if (fs.existsSync(abs)) assertRealInsideRoot(realRoot, abs);
    return { abs, root: directory.path, directory };
  }

  private resolveTempFile(tempFileId: string): LocalMarkdownTempFileInfo {
    const item = this.state.tempFiles.find((entry) => entry.id === tempFileId);
    if (!item) throw new Error("临时文件记录不存在，请重新打开文件");
    try { if (!fs.statSync(item.path).isFile()) throw new Error("not a file"); } catch { throw new Error("文件不存在或已被移动：" + item.name); }
    return item;
  }

  /** 目标文件的绝对路径 + 资产访问根（目录 = 整个目录；临时文件 = 所在目录）。 */
  private resolveTarget(target: LocalMarkdownTarget): { abs: string; assetRoot: string; root: string } {
    if (!target || typeof target !== "object") throw new Error("目标无效");
    if (target.kind === "directory") {
      if (typeof target.directoryId !== "string" || typeof target.relPath !== "string") throw new Error("目标无效");
      const resolved = this.resolveDirectoryFile(target.directoryId, target.relPath);
      return { abs: resolved.abs, root: resolved.directory.path, assetRoot: resolved.directory.path };
    }
    if (target.kind === "temp") {
      if (typeof target.tempFileId !== "string") throw new Error("目标无效");
      const item = this.resolveTempFile(target.tempFileId);
      return { abs: item.path, root: path.dirname(item.path), assetRoot: path.dirname(item.path) };
    }
    throw new Error("目标无效");
  }

  private metaFor(abs: string, name: string, raw: Buffer, eol: LocalMarkdownEol, bom: boolean): LocalMarkdownFileMeta {
    const stat = fs.statSync(abs);
    return { name, mtimeMs: stat.mtimeMs, size: stat.size, sha256: sha256(raw), eol, bom };
  }

  readFile(target: LocalMarkdownTarget): LocalMarkdownReadResult {
    const resolved = this.resolveTarget(target);
    let stat: fs.Stats;
    try { stat = fs.statSync(resolved.abs); } catch { throw new Error("文件不存在或已被移动"); }
    if (!stat.isFile()) throw new Error("不是文件");
    if (stat.size > LOCAL_MARKDOWN_MAX_BYTES) throw new Error("文件超过 20MB，暂不支持在内置编辑器中打开");
    let raw: Buffer;
    try { raw = fs.readFileSync(resolved.abs); } catch (error) { throw new Error("读取文件失败：" + errorMessage(error)); }
    let decoded: { content: string; eol: LocalMarkdownEol; bom: boolean };
    try { decoded = decodeText(raw); } catch (error) { throw new Error("读取文件失败：" + errorMessage(error)); }
    return {
      ...this.metaFor(resolved.abs, path.basename(resolved.abs), raw, decoded.eol, decoded.bom),
      content: decoded.content,
    };
  }

  writeFile(target: LocalMarkdownTarget, content: string, expectedSha256: string | null): LocalMarkdownWriteResult {
    if (typeof content !== "string") throw new Error("文件内容无效");
    if (content.length > LOCAL_MARKDOWN_MAX_BYTES * 2) throw new Error("文件内容过大");
    const resolved = this.resolveTarget(target);
    let currentRaw: Buffer;
    try { currentRaw = fs.readFileSync(resolved.abs); } catch { throw new Error("文件不存在或已被移动，无法保存"); }
    const currentDecoded = decodeText(currentRaw);
    const currentStat = fs.statSync(resolved.abs);
    const currentHash = sha256(currentRaw);
    if (expectedSha256 != null && expectedSha256 !== currentHash) {
      return { ok: false, reason: "conflict", mtimeMs: currentStat.mtimeMs, size: currentStat.size, sha256: currentHash };
    }
    const bytes = encodeText(content, currentDecoded.eol, currentDecoded.bom);
    const tmp = path.join(
      path.dirname(resolved.abs),
      "." + path.basename(resolved.abs) + "." + process.pid + "." + crypto.randomBytes(6).toString("hex") + ".tmp",
    );
    let fd: number | null = null;
    try {
      fd = fs.openSync(tmp, "wx", currentStat.mode & 0o777 || 0o666);
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = null;
      fs.renameSync(tmp, resolved.abs);
    } catch (error) {
      try { if (fd != null) fs.closeSync(fd); } catch { /* ignore */ }
      try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
      throw new Error("写入文件失败：" + errorMessage(error));
    }
    const stat = fs.statSync(resolved.abs);
    return { ok: true, mtimeMs: stat.mtimeMs, size: stat.size, sha256: sha256(bytes) };
  }

  createFile(directoryId: string, parentRelPath: string, rawName: string): LocalMarkdownCreateResult {
    const directory = this.requireDirectory(directoryId);
    const parentRel = (parentRelPath ?? "").replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
    const parentAbs = parentRel ? resolveInside(directory.path, parentRel) : directory.path;
    let parentStat: fs.Stats;
    try { parentStat = fs.statSync(parentAbs); } catch { throw new Error("目标文件夹不存在"); }
    if (!parentStat.isDirectory()) throw new Error("目标位置不是文件夹");
    { // 父目录经符号链接指向授权根之外时，禁止在其中创建文件。
      let realRoot: string;
      let realParent: string;
      try { realRoot = fs.realpathSync(directory.path); realParent = fs.realpathSync(parentAbs); } catch { throw new Error("目标文件夹不存在"); }
      if (!isSubpath(realRoot, realParent)) throw new Error("路径越界（符号链接指向授权目录之外）");
    }
    const trimmed = String(rawName ?? "").trim();
    if (!trimmed) throw new Error("请输入文件名");
    if (/[\\/\0/]|^\\.\.?$/.test(trimmed) || trimmed.startsWith(".")) throw new Error("文件名不能包含路径分隔符，也不能以 . 开头");
    const name = LOCAL_MARKDOWN_MD_EXT.test(trimmed) ? trimmed : trimmed + ".md";
    if (name.length > 255) throw new Error("文件名过长");
    const abs = resolveInside(directory.path, (parentRel ? parentRel + "/" : "") + name);
    let fd: number | null = null;
    try {
      fd = fs.openSync(abs, "wx", 0o666);
      fs.closeSync(fd);
      fd = null;
    } catch (error) {
      try { if (fd != null) fs.closeSync(fd); } catch { /* ignore */ }
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EEXIST") throw new Error("同名文件已存在：" + name);
      throw new Error("创建文件失败：" + errorMessage(error));
    }
    const relPath = toPosix(path.relative(directory.path, abs));
    return { directoryId, tree: this.listDirectory(directoryId), relPath, name };
  }

  /** 校验目标授权并返回磁盘绝对路径（系统打开 / 在访达中显示 / 复制路径用）；文件不存在或不是文件时抛错。 */
  filePathOf(target: LocalMarkdownTarget): string {
    const resolved = this.resolveTarget(target);
    let stat: fs.Stats;
    try { stat = fs.statSync(resolved.abs); } catch { throw new Error("文件不存在或已被移动"); }
    if (!stat.isFile()) throw new Error("不是文件");
    return resolved.abs;
  }

  /**
   * 重命名当前 Markdown 文件：只改文件名、不搬目录；附件目录（assets/<笔记名>/）保留原位，正文相对链接不受影响。
   * 支持目录文件与临时文件；缺扩展名时沿用原扩展名，重名拒绝、不覆盖已有文件。
   */
  renameFile(target: LocalMarkdownTarget, rawName: string): LocalMarkdownFileActionResult {
    const resolved = this.resolveTarget(target);
    const oldAbs = resolved.abs;
    let oldStat: fs.Stats;
    try { oldStat = fs.statSync(oldAbs); } catch { throw new Error("文件不存在或已被移动"); }
    if (!oldStat.isFile()) throw new Error("不是文件");
    const oldName = path.basename(oldAbs);
    const newName = normalizeRenamedMarkdownName(rawName, oldName);
    const unchanged = (): LocalMarkdownFileActionResult => target.kind === "directory"
      ? { state: this.publicState(), target, name: oldName, absolutePath: oldAbs, relPath: target.relPath, tree: this.listDirectory(target.directoryId), changed: false }
      : { state: this.publicState(), target, name: oldName, absolutePath: oldAbs, changed: false };
    if (newName === oldName) return unchanged();
    const newAbs = path.join(path.dirname(oldAbs), newName);
    if (target.kind === "directory") resolveInside(resolved.root, toPosix(path.relative(resolved.root, newAbs)));
    // 大小写不敏感文件系统上「只改大小写」时 newAbs 与 oldAbs 指向同一文件（同 inode）⇒ 允许；
    // 其它已存在目标一律拒绝（POSIX rename 会静默覆盖）。
    let sameFile = false;
    if (fs.existsSync(newAbs)) {
      try { const newStat = fs.statSync(newAbs); sameFile = newStat.dev === oldStat.dev && newStat.ino === oldStat.ino; } catch { sameFile = false; }
    }
    if (newAbs !== oldAbs && fs.existsSync(newAbs) && !sameFile) throw new Error("同名文件已存在：" + newName);
    try {
      fs.renameSync(oldAbs, newAbs);
    } catch (error) {
      throw new Error("重命名失败：" + errorMessage(error));
    }
    let tempChanged = false;
    for (const item of this.state.tempFiles) {
      if (item.path === oldAbs) { item.path = newAbs; item.name = newName; tempChanged = true; }
    }
    if (tempChanged) this.persistState();
    if (target.kind === "directory") {
      const relPath = toPosix(path.relative(resolved.root, newAbs));
      return {
        state: this.publicState(),
        target: { kind: "directory", directoryId: target.directoryId, relPath },
        name: newName,
        absolutePath: newAbs,
        relPath,
        tree: this.listDirectory(target.directoryId),
        changed: true,
      };
    }
    return { state: this.publicState(), target: { kind: "temp", tempFileId: target.tempFileId }, name: newName, absolutePath: newAbs, changed: true };
  }

  /**
   * 将目录内的 Markdown 文件移动到某个已打开目录的子文件夹（支持同目录子文件夹与跨已打开目录）。
   * 附件目录随笔记一起移动：正文的本地图片引用必须全部位于同一个 `assets/<文件夹>/` 下；
   * 目标已有同名文件或同名附件目录、或正文引用了其它本地图片路径时拒绝，避免破坏图片链接或搬走共享附件。
   */
  moveFile(target: LocalMarkdownTarget, destDirectoryId: string, destParentRelPath: string): LocalMarkdownFileActionResult {
    if (target.kind !== "directory") throw new Error("临时文件不支持移动到目录");
    const source = this.resolveTarget(target);
    const oldAbs = source.abs;
    let oldStat: fs.Stats;
    try { oldStat = fs.statSync(oldAbs); } catch { throw new Error("文件不存在或已被移动"); }
    if (!oldStat.isFile()) throw new Error("不是文件");
    const destDirectory = this.requireDirectory(destDirectoryId);
    const destParentRel = String(destParentRelPath ?? "").replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
    // 大小写不敏感文件系统上 docs/ASSETS 可能指向真实的 assets 目录（listDirectory 按 entry.name 识别），统一按小写拒绝。
    if (destParentRel.split("/").some((segment) => segment.toLowerCase() === "assets")) throw new Error("不能将文件移动到附件目录 assets 中");
    const destParentAbs = destParentRel ? resolveInside(destDirectory.path, destParentRel) : destDirectory.path;
    let parentStat: fs.Stats;
    try { parentStat = fs.statSync(destParentAbs); } catch { throw new Error("目标文件夹不存在"); }
    if (!parentStat.isDirectory()) throw new Error("目标位置不是文件夹");
    {
      let realRoot: string;
      let realParent: string;
      try { realRoot = fs.realpathSync(destDirectory.path); realParent = fs.realpathSync(destParentAbs); } catch { throw new Error("目标文件夹不存在"); }
      if (!isSubpath(realRoot, realParent)) throw new Error("路径越界（符号链接指向授权目录之外）");
    }
    const name = path.basename(oldAbs);
    const newAbs = path.join(destParentAbs, name);
    const newRelPath = toPosix(path.relative(destDirectory.path, newAbs));
    if (target.directoryId === destDirectoryId && target.relPath === newRelPath) {
      return { state: this.publicState(), target, name, absolutePath: oldAbs, relPath: target.relPath, tree: this.listDirectory(target.directoryId), changed: false };
    }
    if (fs.existsSync(newAbs)) throw new Error("目标目录已有同名文件：" + name);

    let content = "";
    try { content = decodeText(fs.readFileSync(oldAbs)).content; } catch (error) { throw new Error("读取文件失败：" + errorMessage(error)); }
    const assetFolders = new Set<string>();
    for (const ref of collectLocalImageRefs(content)) {
      const match = /^assets\/([^/]+)\//.exec(ref);
      if (!match || match[1] === "." || match[1] === "..") {
        throw new Error("当前笔记引用了不在 assets/<附件目录>/ 下的本地图片，移动会破坏图片链接，已取消移动");
      }
      assetFolders.add(match[1]);
    }
    if (assetFolders.size > 1) throw new Error("当前笔记引用了多个附件目录，移动会破坏图片链接，已取消移动");
    const sourceDirAbs = path.dirname(oldAbs);
    const destDirAbs = path.dirname(newAbs);
    let assetFolder = [...assetFolders][0] ?? null;
    if (!assetFolder) {
      // 正文没有引用本地图片时，若存在按笔记名命名的附件目录也一并移动，避免留下孤立附件。
      const stem = name.replace(LOCAL_MARKDOWN_MD_EXT, "");
      if (fs.existsSync(path.join(sourceDirAbs, "assets", stem))) assetFolder = stem;
    }
    let sourceAssetsAbs: string | null = null;
    let destAssetsAbs: string | null = null;
    if (assetFolder) {
      const candidate = path.join(sourceDirAbs, "assets", assetFolder);
      let lstat: fs.Stats | null = null;
      try { lstat = fs.lstatSync(candidate); } catch { lstat = null; }
      if (lstat) {
        if (lstat.isSymbolicLink() || !lstat.isDirectory()) throw new Error("附件目录不是普通文件夹，已取消移动");
        const destCandidate = path.join(destDirAbs, "assets", assetFolder);
        if (fs.existsSync(destCandidate)) throw new Error("目标位置已有同名附件目录 assets/" + assetFolder + "，已取消移动");
        sourceAssetsAbs = candidate;
        destAssetsAbs = destCandidate;
      }
    }

    try {
      fs.renameSync(oldAbs, newAbs);
    } catch (error) {
      throw new Error("移动文件失败：" + errorMessage(error));
    }
    if (sourceAssetsAbs && destAssetsAbs) {
      const parentAssets = path.dirname(destAssetsAbs);
      const parentExisted = fs.existsSync(parentAssets);
      try {
        if (!parentExisted) fs.mkdirSync(parentAssets, { recursive: true });
        fs.renameSync(sourceAssetsAbs, destAssetsAbs);
      } catch (error) {
        // 附件目录没搬成功 ⇒ 把文件搬回去，避免笔记与图片分离。
        try { fs.renameSync(newAbs, oldAbs); } catch { /* 回滚失败时保留文件在新位置，错误仍抛出 */ }
        if (!parentExisted) { try { fs.rmdirSync(parentAssets); } catch { /* ignore */ } }
        throw new Error("移动附件目录失败，已取消移动：" + errorMessage(error));
      }
    }

    let tempChanged = false;
    for (const item of this.state.tempFiles) {
      if (item.path === oldAbs) { item.path = newAbs; item.name = name; tempChanged = true; }
    }
    if (tempChanged) this.persistState();
    return {
      state: this.publicState(),
      target: { kind: "directory", directoryId: destDirectoryId, relPath: newRelPath },
      name,
      absolutePath: newAbs,
      relPath: newRelPath,
      tree: this.listDirectory(destDirectoryId),
      changed: true,
    };
  }

  /** 删除文件 = 移到系统回收站（trashFile 由 IPC 注入）；附件目录保留为磁盘孤儿（既有口径）。 */
  async deleteFile(target: LocalMarkdownTarget): Promise<LocalMarkdownDeleteResult> {
    if (!this.trashFile) throw new Error("当前环境不支持移入回收站");
    const abs = this.filePathOf(target);
    await this.trashFile(abs);
    const before = this.state.tempFiles.length;
    this.state.tempFiles = this.state.tempFiles.filter((item) => item.path !== abs);
    if (this.state.tempFiles.length !== before) this.persistState();
    const state = this.publicState();
    if (target.kind === "directory") return { state, directoryId: target.directoryId, tree: this.listDirectory(target.directoryId) };
    return { state };
  }

  registerTempFiles(filePaths: readonly string[]): { state: LocalMarkdownState; added: LocalMarkdownTempFileInfo[] } {
    const result: LocalMarkdownTempFileInfo[] = [];
    const known = new Map(this.state.tempFiles.map((item) => [item.path, item]));
    let changed = false;
    for (const raw of filePaths) {
      if (typeof raw !== "string" || !raw) continue;
      let real: string;
      try { real = fs.realpathSync(raw); } catch { continue; }
      if (!LOCAL_MARKDOWN_MD_EXT.test(real)) continue;
      try { if (!fs.statSync(real).isFile()) continue; } catch { continue; }
      const existing = known.get(real);
      if (existing) { result.push({ ...existing }); continue; }
      const info: LocalMarkdownTempFileInfo = { id: crypto.randomUUID(), name: path.basename(real), path: real, addedAt: Date.now() };
      this.state.tempFiles.unshift(info);
      known.set(real, info);
      result.push({ ...info });
      changed = true;
    }
    if (changed) this.persistState();
    return { state: this.publicState(), added: result };
  }

  removeTempFile(tempFileId: string): LocalMarkdownState {
    const next = this.state.tempFiles.filter((item) => item.id !== tempFileId);
    if (next.length !== this.state.tempFiles.length) {
      this.state.tempFiles = next;
      this.persistState();
    }
    return this.publicState();
  }

  /** 读取 Markdown 引用的本地图片（只允许当前文件所在授权目录树内）；失败/外部 URL → null。 */
  readAsset(target: LocalMarkdownTarget, url: string): { dataUrl: string | null } {
    try {
      if (typeof url !== "string") return { dataUrl: null };
      const clean = url.trim().replace(/^<|>$/g, "");
      if (!clean || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean) || clean.startsWith("//")) return { dataUrl: null };
      const pathPart = clean.split(/[?#]/)[0];
      let decoded: string;
      try { decoded = decodeURIComponent(pathPart); } catch { decoded = pathPart; }
      decoded = decoded.replace(/\\/g, "/");
      if (decoded.startsWith("/") || /^[a-zA-Z]:/.test(decoded)) return { dataUrl: null };
      const resolved = this.resolveTarget(target);
      const baseDir = path.dirname(resolved.abs);
      const abs = path.resolve(baseDir, decoded);
      // 相对 md 的图片允许用 ../ 引用同目录树内的资源（Obsidian/vault 常见布局），
      // 但绝不能越出授权根（目录模式 = 整个目录；临时文件模式 = 该文件所在目录）。
      if (!isSubpath(resolved.assetRoot, abs)) return { dataUrl: null };
      const ext = path.extname(abs).toLowerCase();
      const mime = IMAGE_MIME[ext];
      if (!mime) return { dataUrl: null };
      const realAllowedRoot = fs.realpathSync(resolved.assetRoot);
      const realAbs = fs.realpathSync(abs);
      if (!isSubpath(realAllowedRoot, realAbs)) return { dataUrl: null };
      const stat = fs.statSync(realAbs);
      if (!stat.isFile() || stat.size > LOCAL_MARKDOWN_MAX_ASSET_BYTES) return { dataUrl: null };
      const raw = fs.readFileSync(realAbs);
      return { dataUrl: encodeDataUrl(raw, mime) };
    } catch {
      return { dataUrl: null };
    }
  }

  /**
   * 把粘贴/拖入的图片写入当前文件所在目录的 `assets/<笔记名>/`，返回相对当前 Markdown 的路径。
   * 结构固定为 `assets/<笔记名>/<fileName>`（Obsidian 可直接识别相对路径）；只接收常见位图并校验文件头；
   * 同名时自动追加序号；不覆盖已有文件、不写授权根之外。
   */
  importAsset(target: LocalMarkdownTarget, rawName: string, data: Uint8Array | ArrayBuffer): LocalMarkdownImportAssetResult {
    const resolved = this.resolveTarget(target);
    const bytes = data instanceof Uint8Array ? Buffer.from(data) : Buffer.from(new Uint8Array(data));
    if (bytes.length === 0) throw new Error("图片内容为空");
    if (bytes.length > LOCAL_MARKDOWN_MAX_ASSET_BYTES) throw new Error("图片超过 20MB，暂不支持写入目录");
    const original = path.basename(String(rawName ?? "image").replace(/\\/g, "/"));
    const ext = path.extname(original).toLowerCase();
    if (!UPLOAD_IMAGE_EXT.has(ext)) throw new Error("仅支持 PNG / JPG / GIF / WebP / BMP 图片");
    if (!matchesImageSignature(ext, bytes)) throw new Error("图片文件内容与扩展名不匹配");
    // 空白 / 括号 / #%& 等会在标准 Markdown 相对链接里破坏解析（Obsidian 同样按标准相对路径读）：统一折成 -。
    const stem = safeStem(original.slice(0, -ext.length), "image");

    let realRoot: string;
    try { realRoot = fs.realpathSync(resolved.assetRoot); } catch { throw new Error("授权目录不存在或无法访问"); }
    const noteDir = path.dirname(resolved.abs);
    const noteStem = safeStem(path.basename(resolved.abs, path.extname(resolved.abs)), "note");
    const assetsDir = path.join(noteDir, "assets", noteStem);
    try { fs.mkdirSync(assetsDir, { recursive: true }); } catch (error) { throw new Error("创建 assets 目录失败：" + errorMessage(error)); }
    let realAssets: string;
    try { realAssets = fs.realpathSync(assetsDir); } catch { throw new Error("资源目录不可用"); }
    if (!fs.statSync(realAssets).isDirectory()) throw new Error("assets 路径不是目录");
    if (!isSubpath(realRoot, realAssets)) throw new Error("路径越界（assets 目录指向授权目录之外）");

    let name = stem + ext;
    let abs = "";
    for (let attempt = 1; attempt <= 999; attempt++) {
      // 用词法路径写盘（与 resolved.abs 同一基准）；realAssets 只用于越界校验。
      abs = path.join(assetsDir, name);
      let fd: number | null = null;
      try {
        fd = fs.openSync(abs, "wx", 0o666);
        fs.writeFileSync(fd, bytes);
        fs.closeSync(fd);
        fd = null;
        break;
      } catch (error) {
        try { if (fd != null) fs.closeSync(fd); } catch { /* ignore */ }
        if ((error as NodeJS.ErrnoException).code === "EEXIST" && attempt < 999) {
          name = `${stem}-${attempt + 1}${ext}`;
          continue;
        }
        throw new Error("写入图片失败：" + errorMessage(error));
      }
    }
    return { relPath: toPosix(path.relative(path.dirname(resolved.abs), abs)), name };
  }

  /**
   * 下载远程图片并写入当前笔记的 `assets/<笔记名>/`（复用 Lakex 的下载核心与交互式预算 15s × 3）。
   * 文件名优先用调用方给的 alt/name，否则取 URL 文件名；扩展名以真实字节嗅探结果为准，重名追加序号。
   */
  async importRemoteAsset(target: LocalMarkdownTarget, url: string, name?: string): Promise<LocalMarkdownImportAssetResult> {
    if (typeof url !== "string" || !url.trim()) throw new Error("图片地址无效");
    const cleanUrl = url.trim();
    // 先校验目标授权（不合法目标不触网）
    this.resolveTarget(target);
    // 与 Lakex 文档编辑器交互式粘贴预算一致：15s × 3（主进程内部多地址故障转移）
    const { bytes, format } = await downloadRemoteImageBytes(this.remoteFetcher, cleanUrl, { timeoutMs: 15_000, maxAttempts: 3 });
    const ext = "." + format.extension.toLowerCase();
    if (!UPLOAD_IMAGE_EXT.has(ext)) throw new Error("仅支持 PNG / JPG / GIF / WebP / BMP 图片");
    let base = typeof name === "string" ? name.trim() : "";
    if (!base) {
      try {
        const parsed = new URL(cleanUrl.startsWith("//") ? "https:" + cleanUrl : cleanUrl);
        base = path.basename(parsed.pathname) || "image";
      } catch {
        base = "image";
      }
    }
    const stem = safeStem(base.replace(/\.[a-zA-Z0-9]+$/, ""), "image");
    return this.importAsset(target, `${stem}${ext}`, bytes);
  }
}
