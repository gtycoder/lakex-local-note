/**
 * 本地 Markdown 编辑器（261228 新功能，独立于 Lakex / 数据库 / 同步）。
 * 共享类型：主进程文件服务与渲染层使用同一套形状；不 import electron/node。
 */

export interface LocalMarkdownDirectoryInfo {
  id: string;
  name: string;
  /** 磁盘绝对路径（只读展示；文件操作只用 id + 相对路径）。 */
  path: string;
  addedAt: number;
}

export interface LocalMarkdownTempFileInfo {
  id: string;
  name: string;
  /** 磁盘绝对路径（原文件原地打开，不移动）。 */
  path: string;
  addedAt: number;
}

export interface LocalMarkdownState {
  /** 已登记的本地目录（多个；顺序 = 打开顺序，侧栏按笔记本根展示）。 */
  directories: LocalMarkdownDirectoryInfo[];
  tempFiles: LocalMarkdownTempFileInfo[];
}

export interface LocalMarkdownTreeNode {
  name: string;
  /** 相对当前目录，posix 分隔（根 = ""）。 */
  relPath: string;
  type: "directory" | "file";
  children?: LocalMarkdownTreeNode[];
}

export type LocalMarkdownEol = "lf" | "crlf";

export interface LocalMarkdownFileMeta {
  name: string;
  mtimeMs: number;
  size: number;
  /** 磁盘原文件的 sha256（用于外部修改冲突检测）。 */
  sha256: string;
  /** 原文件行尾；编辑器内部统一 LF，保存时还原。 */
  eol: LocalMarkdownEol;
  bom: boolean;
}

export interface LocalMarkdownReadResult extends LocalMarkdownFileMeta {
  content: string;
}

export interface LocalMarkdownWriteOk extends Pick<LocalMarkdownFileMeta, "mtimeMs" | "size" | "sha256"> {
  ok: true;
}

export interface LocalMarkdownWriteConflict extends Pick<LocalMarkdownFileMeta, "mtimeMs" | "size" | "sha256"> {
  ok: false;
  reason: "conflict";
}

export type LocalMarkdownWriteResult = LocalMarkdownWriteOk | LocalMarkdownWriteConflict;

export type LocalMarkdownTarget =
  | { kind: "directory"; directoryId: string; relPath: string }
  | { kind: "temp"; tempFileId: string };

export interface LocalMarkdownOpenDirectoryResult {
  state: LocalMarkdownState;
  /** 本次打开/复用的目录 id。 */
  directoryId: string;
  tree: LocalMarkdownTreeNode[];
}

export interface LocalMarkdownOpenTempResult {
  state: LocalMarkdownState;
  added: LocalMarkdownTempFileInfo[];
}

export interface LocalMarkdownCreateResult {
  directoryId: string;
  tree: LocalMarkdownTreeNode[];
  relPath: string;
  name: string;
}

export interface LocalMarkdownAssetResult {
  dataUrl: string | null;
}

export interface LocalMarkdownImportAssetResult {
  /** 相对当前 Markdown 文件的图片路径（posix）；写回正文时使用这个相对路径。 */
  relPath: string;
  name: string;
}
