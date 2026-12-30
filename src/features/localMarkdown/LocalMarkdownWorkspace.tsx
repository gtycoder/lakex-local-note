/**
 * 本地 Markdown 工作区（261228；261229 改为左侧「本地文件」独立空间的内嵌页面）：左侧本地目录 + 临时文件，右侧 CodeMirror 编辑器。
 * 261229：侧栏改为文档目录栏同一套树行样式（笔记本根 = 已打开的多个本地目录；临时文件区默认置底）。
 *
 * 边界：
 * - 嵌入桌面工作区的独立空间页（不再是覆盖全窗的浮层），不进入 Lake 标签/工作区/同步/数据库/搜索/历史；
 * - 文件读写只经 native.localMd*（主进程校验目录 id/临时 id）；单文件打开 = 登记到临时列表，原文件不搬动；
 * - 自动保存（停止编辑 1.2s 后落盘；保存按钮 / Cmd+S 立即保存）；切换文件/目录前立即保存；关闭前如有未保存修改则询问；
 * - 磁盘被外部修改：保存时返回冲突 → 横幅提供「重新载入 / 覆盖磁盘版本」；
 * - 渲染模式用 MDnotes 同款 CodeMirror 实时预览（MIT，保留署名）；所有图标/浮层走本仓设计系统。
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { BookOpen, ChevronRight, ChevronsDownUp, Code, FilePlus, FileText, Files, Folder, FolderOpen, Image as ImageIcon, MoreHorizontal, Plus, RefreshCw, X } from "lucide-react";
import { Menu, NativeDialog } from "../../components/ui/Overlay";
import { Tooltip } from "../../components/ui/Tooltip";
import { NamePromptDialog } from "../../components/app/NamePromptDialog";
import { useAnchoredMenu } from "../../hooks/useAnchoredMenu";
import { useConfirm } from "../../hooks/useConfirm";
import { native } from "../../lib/native";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import type {
  LocalMarkdownDirectoryInfo,
  LocalMarkdownFileActionResult,
  LocalMarkdownState,
  LocalMarkdownTarget,
  LocalMarkdownTempFileInfo,
  LocalMarkdownTreeNode,
} from "../../core/localMarkdown";
import { LocalMarkdownEditor, type LocalMarkdownEditorHandle, type LocalMarkdownStats } from "./LocalMarkdownEditor";
import { uploadLakeResource, DOCUMENT_IMAGE_DOWNLOAD_LIMITS } from "../editor/resourceUpload";
import { createRemoteImageRetryGate, materializeRemoteImages } from "./remoteImageImport";
import {
  LocalMarkdownFileMenu,
  localMarkdownAbsolutePath,
  localMarkdownMoveDestinations,
  type LocalMarkdownMoveDestination,
} from "./LocalMarkdownFileMenu";
/** 多标签条直接复用文档空间的 TabStrip（拖拽排序 / 切换器 / 右键关闭族 / 顶栏槽位）。 */
import { TabStrip } from "../editor/TabStrip";
import "./localMarkdown.css";

const SOURCE_MODE_KEY = "lakex.localMarkdown.sourceMode";
/** 自动保存防抖：最后一次内容变更后静默 1.2s 再写盘（与 Lakex 自动保存/小记防抖同档，避免逐字写盘）。 */
const AUTO_SAVE_DELAY_MS = 1200;
const EMPTY_PINNED: ReadonlySet<string> = new Set();
const ROOT_TEMP_KEY = "root:temp";
const rootKey = (directoryId: string) => "root:" + directoryId;
const dirNodeKey = (directoryId: string, relPath: string) => directoryId + ":" + relPath;

type ActiveFile =
  | { kind: "directory"; key: string; name: string; displayPath: string; directoryId: string; relPath: string }
  | { kind: "temp"; key: string; name: string; displayPath: string; tempFileId: string };

function targetOf(active: ActiveFile): LocalMarkdownTarget {
  return active.kind === "directory"
    ? { kind: "directory", directoryId: active.directoryId, relPath: active.relPath }
    : { kind: "temp", tempFileId: active.tempFileId };
}

function readSourceMode(): boolean {
  try { return window.localStorage.getItem(SOURCE_MODE_KEY) === "1"; } catch { return false; }
}

function ancestorsOf(relPath: string): string[] {
  const parts = relPath.split("/");
  const out: string[] = [];
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join("/"));
  return out;
}

/** 粘贴/拖入图片的文件名：保留可识别的扩展名；没有扩展名时按 MIME 补一个。 */
function imageUploadName(file: File): string {
  const base = (file.name || "pasted-image").replace(/[\\/]/g, "-");
  if (/\.[a-zA-Z0-9]+$/.test(base)) return base;
  const byMime: Record<string, string> = {
    "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/bmp": ".bmp",
  };
  return base + (byMime[file.type] ?? "");
}

/** 正文里的内嵌 data URL 图片（标准 Markdown 图片语法）：保存前外置到笔记同目录 assets/，正文只留 `assets/<fileName>` 相对路径。 */
const INLINE_DATA_IMAGE = /(!\[([^\]]*)\]\(\s*)(data:image\/([a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+))(\s*\))/g;
const DATA_IMAGE_EXT: Record<string, string> = { png: "png", jpeg: "jpg", jpg: "jpg", gif: "gif", webp: "webp", bmp: "bmp" };

/** 附件文件名：优先图片 alt / 笔记名；去 Markdown 特殊字符与空白，保证 Obsidian 相对链接可直接解析。 */
function safeAssetStem(raw: string, fallback: string): string {
  const stem = raw
    .replace(/\.(md|markdown)$/i, "")
    .replace(/[\\/:*?"<>|[\]()#%&\x00-\x1f]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 48);
  return stem || fallback;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/**
 * 把正文里的 data:image/...;base64 图片转存到授权目录 assets/，返回改写后的 Markdown（Obsidian 可直接读取相对路径）。
 * 同一张图只转存一次；转存失败保留原内嵌图，至少不丢内容（下次保存会再试）。
 */
async function materializeInlineImages(content: string, target: LocalMarkdownTarget): Promise<string> {
  if (!content.includes("data:image/")) return content;
  const matches = [...content.matchAll(new RegExp(INLINE_DATA_IMAGE))];
  const replacements = new Map<string, string>();
  for (const match of matches) {
    const url = match[3];
    if (replacements.has(url)) continue;
    const ext = DATA_IMAGE_EXT[match[4].toLowerCase()];
    if (!ext) continue;
    let data: ArrayBuffer;
    try { data = base64ToArrayBuffer(match[5]); } catch { continue; }
    const alt = (match[2] ?? "").trim();
    // 默认 image.<ext> / alt 名；重名由 local_md_import_asset 统一追加 -2 / -3 序号，不覆盖已有文件。
    const name = `${safeAssetStem(alt, "image")}.${ext}`;
    try {
      const imported = await native.localMdImportAsset(target, name, data);
      replacements.set(url, imported.relPath);
    } catch { /* 保留内嵌图 */ }
  }
  if (replacements.size === 0) return content;
  return content.replace(new RegExp(INLINE_DATA_IMAGE), (whole, prefix: string, _alt: string, url: string, _mime: string, _b64: string, suffix: string) => {
    const rel = replacements.get(url);
    return rel ? prefix + rel + suffix : whole;
  });
}

/** 远程图片 URL 归一化：协议相对补 https、scheme 小写（让 uploadLakeResource 识别为 url 类型）。 */
function normalizeRemoteImageUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith("//")) return "https:" + trimmed;
  return trimmed.replace(/^https?:\/\//i, (scheme) => scheme.toLowerCase());
}

/** 同一目标文件 + 同一远程 URL 的在途下载去重：WYSIWYG 插件即时下载与保存兜底可能同时命中，
 *  共享同一个 Promise，避免下载两份并多出孤儿附件（261230 实测竞态）。 */
const remoteImageInflight = new Map<string, Promise<string>>();

function remoteImageTargetKey(target: LocalMarkdownTarget): string {
  return target.kind === "directory" ? `directory:${target.directoryId}:${target.relPath}` : `temp:${target.tempFileId}`;
}

/**
 * 下载远程图片并落盘到当前笔记的 `assets/<笔记名>/`：复用 Lakex 上传链路的统计/并发队列/下载预算包装，
 * 实际抓取与落盘走 `local_md_import_remote_asset`（主进程 Lakex 下载核心：SSRF/防盗链/超时重试/格式校验）。
 */
async function importRemoteImageToTarget(target: LocalMarkdownTarget, url: string, alt?: string): Promise<string> {
  const normalized = normalizeRemoteImageUrl(url);
  if (!/^https?:\/\//i.test(normalized)) throw new Error("仅支持 HTTP 或 HTTPS 图片地址");
  const key = remoteImageTargetKey(target) + "\u0000" + normalized;
  const pending = remoteImageInflight.get(key);
  if (pending) return pending;
  const task = (async () => {
    const output = await uploadLakeResource({ type: "url", data: normalized }, "local-markdown", {
      downloadLimits: DOCUMENT_IMAGE_DOWNLOAD_LIMITS,
      remoteDownload: async (remoteUrl) => {
        const res = await native.localMdImportRemoteAsset(target, remoteUrl, alt?.trim() || undefined);
        return { url: res.relPath, resourceRef: res.relPath, filename: res.name, mimeType: "", size: 0 };
      },
    });
    if (!output.url) throw new Error("未返回本地附件路径");
    return output.url;
  })();
  remoteImageInflight.set(key, task);
  try {
    return await task;
  } finally {
    // 只清理自己登记的那一条（不存在被后续同 key 覆盖的情况，因为 finally 前 key 一直被占用）。
    if (remoteImageInflight.get(key) === task) remoteImageInflight.delete(key);
  }
}

export interface LocalMarkdownWorkspaceProps {
  /** 当前是否是活动空间（keep-alive 隐藏时不响应 ⌘S/⌘⇧M 等编辑器快捷键）。 */
  visible?: boolean;
  /** 应用级顶栏左右槽（与其它空间同一份工作区菜单/同步/搜索）。 */
  topbarLeading?: ReactNode;
  topbarTrailing?: ReactNode;
  /** 261229：退出闸接线——本地文件脏状态同步给应用壳层。 */
  onDirtyChange?: (dirty: boolean) => void;
  /** 261229：注册「退出前保存」；组件卸载或没有可保存内容时传 null。 */
  registerSaveBeforeQuit?: (saver: (() => Promise<boolean>) | null) => void;
}

export default function LocalMarkdownWorkspace({ visible = true, topbarLeading, topbarTrailing, onDirtyChange, registerSaveBeforeQuit }: LocalMarkdownWorkspaceProps) {
  const [state, setState] = useState<LocalMarkdownState | null>(null);
  /** 每个已打开目录的树（键 = directoryId）；目录之间互不影响。 */
  const [trees, setTrees] = useState<Record<string, LocalMarkdownTreeNode[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<ActiveFile | null>(null);
  /** 已打开的本地文件标签（顺序即标签条顺序）；只保存文件引用，内容以磁盘为准。 */
  const [fileTabs, setFileTabs] = useState<ActiveFile[]>([]);
  const [baseMeta, setBaseMeta] = useState<{ sha256: string; mtimeMs: number; size: number } | null>(null);
  const [savedContent, setSavedContent] = useState("");
  /** 已保存内容的同步镜像：供 onDocChange / 退出保护等回调即时比对，避免晚到的 markdownUpdated 把已保存状态重新标脏。 */
  const savedContentRef = useRef("");
  const [loadedContent, setLoadedContent] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ sha256: string; mtimeMs: number; size: number } | null>(null);
  /** 每次内容变更递增：驱动自动保存防抖重排（同一 dirty 状态下连续编辑也能重新计时）。 */
  const [docRevision, setDocRevision] = useState(0);
  /** 输入法组合输入中：暂停自动保存，compositionend 后再计时。 */
  const [composing, setComposing] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [refreshingTree, setRefreshingTree] = useState(false);
  const [sourceMode, setSourceMode] = useState<boolean>(readSourceMode);
  const [stats, setStats] = useState<LocalMarkdownStats>({ chars: 0, words: 0, lines: 1 });
  const [createPrompt, setCreatePrompt] = useState<{ directoryId: string; parentRel: string; parentLabel: string } | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [assetPreview, setAssetPreview] = useState<{ name: string; dataUrl: string } | null>(null);
  /** 重命名弹窗（key = 发起时的文件 key，提交前校验当前文件未切换）。 */
  const [renamePrompt, setRenamePrompt] = useState<{ key: string; name: string } | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  /** 顶部操作成功提示（已复制路径 / 已重命名 / 已移动 / 已移到回收站），自动消失。 */
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const editorRef = useRef<LocalMarkdownEditorHandle | null>(null);
  /** 与 state 同步的即时引用：批量关标签/异步切换时始终读最新标签与活动文件。 */
  const fileTabsRef = useRef<ActiveFile[]>([]);
  const activeRef = useRef<ActiveFile | null>(null);
  const saveInFlightRef = useRef<Promise<boolean> | null>(null);
  const saveCurrentRef = useRef<() => Promise<boolean>>(async () => true);
  const refreshTreeRef = useRef<() => Promise<void>>(async () => {});
  const docRevisionRef = useRef(0);
  /** 最近一次失败的自动保存对应的内容版本：同一内容不自动重试（冲突另外由 conflict 状态拦住）。 */
  const autoSaveBlockedRevisionRef = useRef<number | null>(null);
  /** 本轮保存失败的原因：conflict = 等用户处理，error = 明确失败（退出闸按既有口径允许丢弃）。 */
  const lastSaveFailureRef = useRef<"conflict" | "error" | null>(null);
  const saveBeforeQuitRef = useRef<() => Promise<boolean>>(async () => true);
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const openTempFilesRef = useRef<() => Promise<void>>(async () => {});
  const toggleSourceModeRef = useRef<() => void>(() => {});
  const openSeqRef = useRef(0);
  const imageCacheRef = useRef(new Map<string, Promise<string | null>>());
  /** 保存兜底下载远程图片的失败冷却闸：同一失败 URL 30s 内不反复重试（自动保存逐次触发）。 */
  const remoteImageGateRef = useRef(createRemoteImageRetryGate());
  const noticeTimerRef = useRef<number | null>(null);
  /** 顶栏「更多选项」菜单（锚定按钮 + 测量式定位 + 外点/Esc 关闭）。 */
  const fileMenu = useAnchoredMenu({ gap: 6, margin: 6, align: "end" });
  const { confirm, confirmElement } = useConfirm();

  useEffect(() => () => {
    if (noticeTimerRef.current !== null) { window.clearTimeout(noticeTimerRef.current); noticeTimerRef.current = null; }
  }, []);
  useEffect(() => {
    if (!active) fileMenu.close();
  }, [active, fileMenu.close]);

  function toggleSourceMode(): void {
    // 切模式前先抓住当前草稿：新编辑器实例（Crepe / CodeMirror）用这份内容重新挂载，未保存修改不丢。
    const current = editorRef.current?.getContent() ?? savedContent;
    setLoadedContent(current);
    setEditorKey((value) => value + 1);
    setSourceMode((value) => {
      const next = !value;
      try { window.localStorage.setItem(SOURCE_MODE_KEY, next ? "1" : "0"); } catch { /* localStorage 不可用只影响记忆 */ }
      return next;
    });
  }

  function commitTabs(next: ActiveFile[]): void {
    if (next === fileTabsRef.current) return;
    fileTabsRef.current = next;
    setFileTabs(next);
  }

  function updateTabs(updater: (prev: ActiveFile[]) => ActiveFile[]): void {
    commitTabs(updater(fileTabsRef.current));
  }

  function commitActive(next: ActiveFile | null): void {
    activeRef.current = next;
    setActive(next);
  }

  function toggleExpanded(key: string): void {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function onTreeRowKeyDown(event: ReactKeyboardEvent<HTMLDivElement>, action: () => void): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    action();
  }

  function applySavedContent(value: string): void {
    savedContentRef.current = value;
    setSavedContent(value);
  }

  function resetActive(): void {
    openSeqRef.current += 1;
    commitActive(null);
    setBaseMeta(null);
    applySavedContent("");
    setLoadedContent("");
    setDirty(false);
    setConflict(null);
    setSaveError(null);
    setFileError(null);
    setStats({ chars: 0, words: 0, lines: 1 });
  }

  async function saveCurrent(options: { force?: boolean; expectedSha256?: string | null } = {}): Promise<boolean> {
    if (!active || !baseMeta) return true;
    if (saveInFlightRef.current) return saveInFlightRef.current;
    const target = targetOf(active);
    let content = editorRef.current?.getContent() ?? savedContent;
    if (!options.force && content === savedContent) {
      setDirty(false);
      setConflict(null);
      setSaveError(null);
      lastSaveFailureRef.current = null;
      return true;
    }
    const expected = options.expectedSha256 !== undefined ? options.expectedSha256 : baseMeta.sha256;
    setSaving(true);
    setSaveError(null);
    lastSaveFailureRef.current = null;
    const work = (async () => {
      try {
        const originalContent = content;
        content = await materializeInlineImages(content, target);
        // 兜底：源码模式 / 粘贴 Markdown 文本 / WYSIWYG 插件漏网的远程图片，保存前下载落到 assets/；
        // 失败保留原远程链接（不阻断保存），失败地址进冷却闸。
        content = (await materializeRemoteImages(
          content,
          async (url, alt) => {
            try {
              return await importRemoteImageToTarget(target, url, alt);
            } catch (error) {
              // 去掉 IPC 错误码前缀，与 WYSIWYG 路径的失败提示保持一致。
              throw new Error(getNativeErrorMessage(error));
            }
          },
          {
            gate: remoteImageGateRef.current,
            // 插件正在下载的 URL 先跳过：保存立即落盘远程链接，插件完成后触发下一次保存写入本地路径，
            // 避免慢/不可达图片把自动保存卡到下载预算耗尽（最坏 ~46s）。
            shouldSkip: (url) => remoteImageInflight.has(remoteImageTargetKey(target) + "\u0000" + normalizeRemoteImageUrl(url)),
            onFailed: (_url, message) => setFileError("网络图片下载失败，已保留原链接：" + message),
          },
        )).content;
        const attachmentsChanged = content !== originalContent;
        if (content !== originalContent && editorRef.current?.getContent() === originalContent) {
          editorRef.current?.setContent(content);
        }
        const res = await native.localMdWriteFile(target, content, expected);
        if (!res.ok) {
          setConflict({ sha256: res.sha256, mtimeMs: res.mtimeMs, size: res.size });
          lastSaveFailureRef.current = "conflict";
          autoSaveBlockedRevisionRef.current = docRevisionRef.current;
          return false;
        }
        const latest = editorRef.current?.getContent() ?? content;
        setBaseMeta({ sha256: res.sha256, mtimeMs: res.mtimeMs, size: res.size });
        applySavedContent(content);
        setDirty(latest !== content);
        setConflict(null);
        setSaveError(null);
        autoSaveBlockedRevisionRef.current = null;
        if (attachmentsChanged) void refreshTreeRef.current();
        return true;
      } catch (error) {
        setSaveError(getNativeErrorMessage(error));
        lastSaveFailureRef.current = "error";
        autoSaveBlockedRevisionRef.current = docRevisionRef.current;
        return false;
      } finally {
        setSaving(false);
      }
    })();
    saveInFlightRef.current = work;
    try { return await work; } finally { saveInFlightRef.current = null; }
  }
  saveCurrentRef.current = saveCurrent;
  saveBeforeQuitRef.current = async () => {
    if (!activeRef.current) return true;
    const ok = await saveCurrentRef.current();
    if (ok) return true;
    // 外部改动冲突留给用户在本地文件空间处理；其它保存失败按既有退出闸口径允许丢弃，避免卡死退出。
    return lastSaveFailureRef.current !== "conflict";
  };

  /** 打开/切换标签：先把当前未保存修改落盘（既有「切换文件前自动保存」口径），再读目标文件并激活。 */
  async function loadFile(next: ActiveFile, options: { skipSave?: boolean } = {}): Promise<"ok" | "failed" | "stale"> {
    const currentActive = activeRef.current;
    if (!options.skipSave && currentActive && currentActive.key === next.key) return "ok";
    const seq = ++openSeqRef.current;
    if (!options.skipSave && currentActive) {
      const current = editorRef.current?.getContent() ?? savedContent;
      if (dirty || current !== savedContent) {
        const ok = await saveCurrent();
        if (!ok) return seq === openSeqRef.current ? "failed" : "stale";
        if (seq !== openSeqRef.current) return "stale";
      }
    }
    setFileError(null);
    try {
      const res = await native.localMdReadFile(targetOf(next));
      if (seq !== openSeqRef.current) return "stale";
      imageCacheRef.current.clear();
      updateTabs((prev) => prev.some((tab) => tab.key === next.key) ? prev : [...prev, next]);
      commitActive(next);
      setBaseMeta({ sha256: res.sha256, mtimeMs: res.mtimeMs, size: res.size });
      applySavedContent(res.content);
      setLoadedContent(res.content);
      setDirty(false);
      setConflict(null);
      setSaveError(null);
      setEditorKey((value) => value + 1);
      return "ok";
    } catch (error) {
      if (seq !== openSeqRef.current) return "stale";
      setFileError(getNativeErrorMessage(error));
      return "failed";
    }
  }

  async function openDirectoryInternal(): Promise<void> {
    if (!(await saveCurrent())) return;
    try {
      const res = await native.localMdOpenDirectoryDialog();
      if (!res) return;
      setState(res.state);
      setTrees((prev) => ({ ...prev, [res.directoryId]: res.tree }));
      setTreeError(null);
      // 多个目录并存：新目录作为笔记本根追加，已有目录的标签与活动文件保持不动。
      setExpanded((current) => new Set([...current, rootKey(res.directoryId)]));
    } catch (error) {
      setTreeError(getNativeErrorMessage(error));
    }
  }
  async function openTempFilesInternal(): Promise<void> {
    if (!(await saveCurrent())) return;
    try {
      const res = await native.localMdOpenTempFilesDialog();
      if (!res) return;
      setState(res.state);
      if (res.added.length === 0) {
        setFileError("所选文件不是受支持的 Markdown 文件（仅 .md / .markdown）");
        return;
      }
      // 系统选择框支持多选：一次选择多个文件 → 每个文件一个标签，并激活第一个。
      const addedFiles: ActiveFile[] = res.added.map((item) => ({
        kind: "temp", key: "temp:" + item.id, name: item.name, displayPath: item.path, tempFileId: item.id,
      }));
      updateTabs((prev) => {
        const known = new Set(prev.map((tab) => tab.key));
        const missing = addedFiles.filter((tab) => !known.has(tab.key));
        return missing.length ? [...prev, ...missing] : prev;
      });
      const first = addedFiles[0];
      if (first) await loadFile(first, { skipSave: true });
    } catch (error) {
      setFileError(getNativeErrorMessage(error));
    }
  }
  openTempFilesRef.current = openTempFilesInternal;
  toggleSourceModeRef.current = toggleSourceMode;

  async function refreshTree(): Promise<void> {
    const directories = state?.directories ?? [];
    if (directories.length === 0) return;
    setRefreshingTree(true);
    try {
      const results = await Promise.all(directories.map(async (directory) => ({
        directoryId: directory.id,
        tree: await native.localMdListDirectory(directory.id),
      })));
      const next: Record<string, LocalMarkdownTreeNode[]> = {};
      const alive = new Set<string>();
      const walk = (directoryId: string, nodes: LocalMarkdownTreeNode[]) => {
        for (const node of nodes) {
          if (node.type === "directory") { alive.add(dirNodeKey(directoryId, node.relPath)); walk(directoryId, node.children ?? []); }
        }
      };
      for (const { directoryId, tree } of results) { next[directoryId] = tree; walk(directoryId, tree); }
      setTrees(next);
      setTreeError(null);
      setExpanded((current) => new Set([...current].filter((key) => key === ROOT_TEMP_KEY || key.startsWith("root:") || alive.has(key))));
    } catch (error) {
      setTreeError(getNativeErrorMessage(error));
    } finally {
      setRefreshingTree(false);
    }
  }
  refreshTreeRef.current = refreshTree;

  async function openDirectoryNode(directoryId: string, node: LocalMarkdownTreeNode): Promise<void> {
    await loadFile({
      kind: "directory",
      key: "dir:" + directoryId + ":" + node.relPath,
      name: node.name,
      displayPath: node.relPath,
      directoryId,
      relPath: node.relPath,
    });
  }

  /** 预览 assets/ 里的图片附件（用同目录的合成 md 目标走既有 readAsset 校验，不新增 IPC）。 */
  async function openAssetPreview(directoryId: string, node: LocalMarkdownTreeNode): Promise<void> {
    if (node.type !== "image") return;
    const parts = node.relPath.split("/");
    const assetsIndex = parts.indexOf("assets");
    if (assetsIndex < 0 || assetsIndex >= parts.length - 1) return;
    const noteDir = parts.slice(0, assetsIndex).join("/");
    const url = parts.slice(assetsIndex).join("/");
    const target: LocalMarkdownTarget = { kind: "directory", directoryId, relPath: (noteDir ? noteDir + "/" : "") + "__asset_preview__.md" };
    try {
      const res = await native.localMdReadAsset(target, url);
      if (!res.dataUrl) { setFileError("无法读取附件：" + node.name); return; }
      setAssetPreview({ name: node.name, dataUrl: res.dataUrl });
    } catch (error) {
      setFileError(getNativeErrorMessage(error));
    }
  }

  /** 从列表移除一个本地目录（不删除磁盘文件）：保存其下活动文件后关闭相关标签并清理树状态。 */
  async function removeDirectory(directoryId: string): Promise<void> {
    const currentActive = activeRef.current;
    if (currentActive?.kind === "directory" && currentActive.directoryId === directoryId) {
      const current = editorRef.current?.getContent() ?? savedContent;
      if (dirty || current !== savedContent) {
        if (!(await saveCurrent())) return;
      }
    }
    try {
      const next = await native.localMdCloseDirectory(directoryId);
      setState(next);
      setTrees((prev) => {
        const copy = { ...prev };
        delete copy[directoryId];
        return copy;
      });
      setExpanded((current) => new Set([...current].filter((key) => key !== rootKey(directoryId) && !key.startsWith(directoryId + ":"))));
      setTreeError(null);
      const tabsBefore = fileTabsRef.current;
      const activeNow = activeRef.current;
      const removingKeys = new Set(tabsBefore.filter((tab) => tab.kind === "directory" && tab.directoryId === directoryId).map((tab) => tab.key));
      const remaining = tabsBefore.filter((tab) => !removingKeys.has(tab.key));
      const activeIndex = activeNow ? tabsBefore.findIndex((tab) => tab.key === activeNow.key) : -1;
      commitTabs(remaining);
      if (activeNow && removingKeys.has(activeNow.key)) {
        const fallback = remaining[Math.min(Math.max(activeIndex, 0), remaining.length - 1)] ?? null;
        if (fallback) await loadFile(fallback, { skipSave: true });
        else resetActive();
      }
    } catch (error) {
      setTreeError(getNativeErrorMessage(error));
    }
  }

  async function openTempNode(item: LocalMarkdownTempFileInfo): Promise<void> {
    await loadFile({ kind: "temp", key: "temp:" + item.id, name: item.name, displayPath: item.path, tempFileId: item.id });
  }

  async function removeTempFile(id: string): Promise<void> {
    if (activeRef.current?.kind === "temp" && activeRef.current.tempFileId === id) {
      const current = editorRef.current?.getContent() ?? savedContent;
      if (dirty || current !== savedContent) {
        if (!(await saveCurrent())) return;
      }
    }
    try {
      const next = await native.localMdRemoveTempFile(id);
      setState(next);
      const tabsBefore = fileTabsRef.current;
      const activeNow = activeRef.current;
      const removingKeys = new Set(tabsBefore.filter((tab) => tab.kind === "temp" && tab.tempFileId === id).map((tab) => tab.key));
      const remaining = tabsBefore.filter((tab) => !removingKeys.has(tab.key));
      const activeIndex = activeNow ? tabsBefore.findIndex((tab) => tab.key === activeNow.key) : -1;
      commitTabs(remaining);
      if (activeNow && removingKeys.has(activeNow.key)) {
        const fallback = remaining[Math.min(Math.max(activeIndex, 0), remaining.length - 1)] ?? null;
        if (fallback) await loadFile(fallback, { skipSave: true });
        else resetActive();
      }
    } catch (error) {
      setFileError(getNativeErrorMessage(error));
    }
  }

  /** 关闭一个或多个标签：若含当前标签，先落盘（冲突/失败则整批不关），再切到相邻标签或回到空态。 */
  async function closeTabs(keys: readonly string[], options: { skipSave?: boolean } = {}): Promise<void> {
    const closing = new Set(keys);
    const before = fileTabsRef.current;
    const activeBefore = activeRef.current;
    const activeClosing = activeBefore != null && closing.has(activeBefore.key);
    if (!before.some((tab) => closing.has(tab.key))) return;
    if (activeClosing && !options.skipSave) {
      const current = editorRef.current?.getContent() ?? savedContent;
      if (dirty || current !== savedContent) {
        const ok = await saveCurrent();
        if (!ok) return;
      }
    }
    const tabsNow = fileTabsRef.current;
    if (!tabsNow.some((tab) => closing.has(tab.key))) return;
    const activeNow = activeRef.current;
    const shouldSwitch = activeNow != null && closing.has(activeNow.key);
    const activeIndex = shouldSwitch && activeNow ? tabsNow.findIndex((tab) => tab.key === activeNow.key) : -1;
    const remaining = tabsNow.filter((tab) => !closing.has(tab.key));
    commitTabs(remaining);
    if (!shouldSwitch || !activeNow) return;
    const fallback = remaining[Math.min(Math.max(activeIndex, 0), remaining.length - 1)] ?? null;
    if (fallback) {
      const result = await loadFile(fallback, { skipSave: true });
      // stale = 用户已点了别的标签（由那次 loadFile 接管），不要抢着清空。
      if (result === "failed" && activeRef.current?.key === activeNow.key) resetActive();
    } else {
      resetActive();
    }
  }

  /** 保存失败（例如文件被外部删除）时的出口：明确放弃当前修改并关闭标签，避免无法切换/关闭的死锁。 */
  async function discardAndCloseActive(): Promise<void> {
    const current = activeRef.current;
    if (!current) return;
    lastSaveFailureRef.current = null;
    setDirty(false);
    setSaveError(null);
    setConflict(null);
    await closeTabs([current.key], { skipSave: true });
  }

  function reorderTabs(noteIds: readonly string[]): void {
    const byKey = new Map(fileTabsRef.current.map((tab) => [tab.key, tab]));
    const next = noteIds.map((id) => byKey.get(id)).filter((tab): tab is ActiveFile => Boolean(tab));
    if (next.length !== fileTabsRef.current.length) return;
    commitTabs(next);
  }

  function switchTab(key: string): void {
    const target = fileTabsRef.current.find((tab) => tab.key === key);
    if (target) void loadFile(target);
  }

  /* ---------------------------- 顶栏「更多选项」文件操作 ---------------------------- */

  function showActionNotice(text: string): void {
    setActionNotice(text);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setActionNotice(null);
    }, 2200);
  }

  async function copyActivePath(kind: "absolute" | "relative"): Promise<void> {
    const current = activeRef.current;
    if (!current) return;
    const value = kind === "relative"
      ? (current.kind === "directory" ? current.relPath : null)
      : localMarkdownAbsolutePath(state, current);
    if (!value) { setFileError("无法获取当前文件路径"); return; }
    try {
      await navigator.clipboard.writeText(value);
      showActionNotice(kind === "relative" ? "已复制相对路径" : "已复制绝对路径");
    } catch {
      setFileError("复制路径失败：剪贴板不可用");
    }
  }

  /** 在左侧文件列表中定位当前文件：展开目录根与祖先文件夹（或临时文件根），滚动到活动行。 */
  function revealActiveInFileList(): void {
    const current = activeRef.current;
    if (!current) return;
    if (current.kind === "temp") {
      setExpanded((prev) => { const next = new Set(prev); next.add(ROOT_TEMP_KEY); return next; });
    } else {
      const directoryId = current.directoryId;
      const relPath = current.relPath;
      setExpanded((prev) => {
        const next = new Set(prev);
        next.add(rootKey(directoryId));
        for (const ancestor of ancestorsOf(relPath)) next.add(dirNodeKey(directoryId, ancestor));
        return next;
      });
    }
    const key = current.key;
    window.setTimeout(() => {
      const row = Array.from(document.querySelectorAll<HTMLElement>("[data-mdstudio-file-key]"))
        .find((element) => element.getAttribute("data-mdstudio-file-key") === key);
      row?.scrollIntoView?.({ block: "nearest" });
    }, 60);
  }

  async function openActiveExternal(): Promise<void> {
    const current = activeRef.current;
    if (!current) return;
    try {
      await native.localMdOpenExternal(targetOf(current));
    } catch (error) {
      setFileError("使用默认应用打开失败：" + getNativeErrorMessage(error));
    }
  }

  async function revealActiveInFolder(): Promise<void> {
    const current = activeRef.current;
    if (!current) return;
    try {
      await native.localMdRevealInFolder(targetOf(current));
    } catch (error) {
      setFileError("在文件夹中显示失败：" + getNativeErrorMessage(error));
    }
  }

  function openRenamePrompt(): void {
    const current = activeRef.current;
    if (!current) return;
    setRenameError(null);
    setRenamePrompt({ key: current.key, name: current.name });
  }

  /** 重命名 / 移动成功后同步标签、活动文件目标与树；正文与基线不变（操作前已保存）。 */
  function applyFileTargetChange(previous: ActiveFile, result: LocalMarkdownFileActionResult): void {
    const next: ActiveFile = result.target.kind === "directory"
      ? {
          kind: "directory",
          key: "dir:" + result.target.directoryId + ":" + result.target.relPath,
          name: result.name,
          displayPath: result.target.relPath,
          directoryId: result.target.directoryId,
          relPath: result.target.relPath,
        }
      : {
          kind: "temp",
          key: "temp:" + result.target.tempFileId,
          name: result.name,
          displayPath: result.absolutePath,
          tempFileId: result.target.tempFileId,
        };
    updateTabs((prev) => prev.map((tab) => (tab.key === previous.key ? next : tab)));
    commitActive(next);
    imageCacheRef.current.clear();
    setState(result.state);
    if (result.tree && next.kind === "directory") {
      const tree = result.tree;
      setTrees((prev) => ({ ...prev, [next.directoryId]: tree }));
    }
    setExpanded((prev) => {
      const nextExpanded = new Set(prev);
      if (next.kind === "temp") {
        nextExpanded.add(ROOT_TEMP_KEY);
      } else {
        nextExpanded.add(rootKey(next.directoryId));
        for (const ancestor of ancestorsOf(next.relPath)) nextExpanded.add(dirNodeKey(next.directoryId, ancestor));
      }
      return nextExpanded;
    });
    setConflict(null);
    setSaveError(null);
  }

  async function submitRename(name: string): Promise<void> {
    const prompt = renamePrompt;
    const current = activeRef.current;
    if (!prompt || !current || current.key !== prompt.key) { setRenamePrompt(null); return; }
    setRenameBusy(true);
    setRenameError(null);
    try {
      if (!(await saveCurrent())) { setRenameError("当前文件保存失败，未重命名"); return; }
      const latest = activeRef.current;
      if (!latest || latest.key !== prompt.key) { setRenamePrompt(null); return; }
      const result = await native.localMdRenameFile(targetOf(latest), name);
      setRenamePrompt(null);
      if (result.changed) {
        applyFileTargetChange(latest, result);
        showActionNotice("已重命名为 " + result.name);
      }
    } catch (error) {
      setRenameError(getNativeErrorMessage(error));
    } finally {
      setRenameBusy(false);
    }
  }

  async function moveActiveTo(destination: LocalMarkdownMoveDestination): Promise<void> {
    const current = activeRef.current;
    if (!current || current.kind !== "directory") return;
    if (!(await saveCurrent())) return;
    const latest = activeRef.current;
    if (!latest || latest.key !== current.key || latest.kind !== "directory") return;
    try {
      const result = await native.localMdMoveFile(targetOf(latest), destination.directoryId, destination.parentRelPath);
      if (result.changed) {
        applyFileTargetChange(latest, result);
        void refreshTreeRef.current();
        showActionNotice("已移动到 " + (result.relPath ?? result.name));
      }
    } catch (error) {
      setFileError("移动文件失败：" + getNativeErrorMessage(error));
    }
  }

  async function deleteActiveFile(): Promise<void> {
    const current = activeRef.current;
    if (!current) return;
    const currentPath = localMarkdownAbsolutePath(state, current);
    const ok = await confirm({
      title: "删除文件「" + current.name + "」？",
      body: "将移到系统回收站。笔记的 assets 附件目录会保留。" + (dirty ? "当前未保存的修改会丢失。" : ""),
      confirmText: "移到回收站",
      danger: true,
    });
    if (!ok) return;
    if (activeRef.current?.key !== current.key) return;
    try {
      const result = await native.localMdDeleteFile(targetOf(current));
      setState(result.state);
      const samePath = (tab: ActiveFile): boolean => {
        if (tab.key === current.key) return true;
        if (!currentPath) return false;
        return localMarkdownAbsolutePath(state, tab) === currentPath;
      };
      const closing = new Set(fileTabsRef.current.filter(samePath).map((tab) => tab.key));
      const tabsBefore = fileTabsRef.current;
      const activeIndex = tabsBefore.findIndex((tab) => tab.key === current.key);
      const remaining = tabsBefore.filter((tab) => !closing.has(tab.key));
      commitTabs(remaining);
      lastSaveFailureRef.current = null;
      setDirty(false);
      setSaveError(null);
      setConflict(null);
      if (result.tree && current.kind === "directory") {
        const tree = result.tree;
        setTrees((prev) => ({ ...prev, [current.directoryId]: tree }));
      }
      const fallback = remaining[Math.min(Math.max(activeIndex, 0), remaining.length - 1)] ?? null;
      if (fallback) {
        const outcome = await loadFile(fallback, { skipSave: true });
        if (outcome === "failed" && activeRef.current?.key === current.key) resetActive();
      } else {
        resetActive();
      }
      if (result.tree === undefined) void refreshTreeRef.current();
      showActionNotice("已移到系统回收站");
    } catch (error) {
      setFileError("删除文件失败：" + getNativeErrorMessage(error));
    }
  }

  async function submitCreate(name: string): Promise<void> {
    if (!createPrompt) return;
    if (!(await saveCurrent())) { setCreateError("当前文件保存失败，未创建新文件"); return; }
    setCreateBusy(true);
    setCreateError(null);
    const directoryId = createPrompt.directoryId;
    try {
      const res = await native.localMdCreateFile(directoryId, createPrompt.parentRel, name);
      setTrees((prev) => ({ ...prev, [res.directoryId]: res.tree }));
      setExpanded((current) => new Set([
        ...current,
        rootKey(directoryId),
        ...ancestorsOf(res.relPath).map((relPath) => dirNodeKey(directoryId, relPath)),
      ]));
      setCreatePrompt(null);
      await loadFile({
        kind: "directory",
        key: "dir:" + res.directoryId + ":" + res.relPath,
        name: res.name,
        displayPath: res.relPath,
        directoryId: res.directoryId,
        relPath: res.relPath,
      }, { skipSave: true });
    } catch (error) {
      setCreateError(getNativeErrorMessage(error));
    } finally {
      setCreateBusy(false);
    }
  }

  async function reloadFromDisk(): Promise<void> {
    if (!active) return;
    const current = editorRef.current?.getContent() ?? savedContent;
    if (dirty || current !== savedContent) {
      const ok = await confirm({
        title: "重新载入磁盘版本？",
        body: "将放弃当前未保存的修改，读取磁盘上的最新内容。",
        confirmText: "重新载入",
        danger: true,
      });
      if (!ok) return;
    }
    try {
      const res = await native.localMdReadFile(targetOf(active));
      imageCacheRef.current.clear();
      setBaseMeta({ sha256: res.sha256, mtimeMs: res.mtimeMs, size: res.size });
      applySavedContent(res.content);
      setLoadedContent(res.content);
      setDirty(false);
      setConflict(null);
      setSaveError(null);
      setFileError(null);
      setEditorKey((value) => value + 1);
    } catch (error) {
      setFileError(getNativeErrorMessage(error));
    }
  }

  const imageResolver = useMemo(() => {
    if (!active) return async () => null;
    const target = targetOf(active);
    const cache = imageCacheRef.current;
    const keyPrefix = active.key;
    return (url: string): Promise<string | null> => {
      const cacheKey = keyPrefix + "\u0000" + url;
      const cached = cache.get(cacheKey);
      if (cached) return cached;
      const pending = native.localMdReadAsset(target, url).then((result) => result.dataUrl).catch(() => null);
      cache.set(cacheKey, pending);
      return pending;
    };
  }, [active]);

  const importImage = useMemo(() => {
    return async (file: File): Promise<string> => {
      const current = activeRef.current;
      if (!current) throw new Error("没有正在编辑的本地文件");
      const target = targetOf(current);
      const name = imageUploadName(file);
      try {
        const data = await file.arrayBuffer();
        const res = await native.localMdImportAsset(target, name, data);
        void refreshTreeRef.current();
        return res.relPath;
      } catch (error) {
        setFileError("插入图片失败：" + getNativeErrorMessage(error));
        throw error;
      }
    };
  }, []);

  /** WYSIWYG 粘贴/打开远程图片时即时下载：按当前活动文件目标落盘，返回 assets/ 相对路径。 */
  const importRemoteImage = useMemo(() => {
    return async (url: string, alt?: string): Promise<string> => {
      const current = activeRef.current;
      if (!current) throw new Error("没有正在编辑的本地文件");
      try {
        const relPath = await importRemoteImageToTarget(targetOf(current), url, alt);
        void refreshTreeRef.current();
        return relPath;
      } catch (error) {
        throw new Error(getNativeErrorMessage(error));
      }
    };
  }, []);

  // 退出闸接线：把本地文件的脏状态与「退出前保存」注册给应用壳层。
  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);
  useEffect(() => {
    registerSaveBeforeQuit?.(() => saveBeforeQuitRef.current());
    return () => {
      registerSaveBeforeQuit?.(null);
      onDirtyChangeRef.current?.(false);
    };
  }, [registerSaveBeforeQuit]);

  // 输入法组合输入期间暂停自动保存（只认本空间内的 composition 事件，不干扰其它输入框）。
  useEffect(() => {
    const inSpace = (target: EventTarget | null): boolean => target instanceof Element && target.closest(".mdstudio-space") !== null;
    const onStart = (event: Event) => { if (inSpace(event.target)) setComposing(true); };
    const onEnd = (event: Event) => { if (inSpace(event.target)) setComposing(false); };
    window.addEventListener("compositionstart", onStart, true);
    window.addEventListener("compositionend", onEnd, true);
    return () => {
      window.removeEventListener("compositionstart", onStart, true);
      window.removeEventListener("compositionend", onEnd, true);
    };
  }, []);

  // 自动保存：停止编辑 AUTO_SAVE_DELAY_MS 后落盘；冲突 / 保存失败 / 输入法组合期间暂停。
  useEffect(() => {
    if (!active || !dirty || saving || conflict || composing) return;
    if (saveInFlightRef.current || autoSaveBlockedRevisionRef.current === docRevisionRef.current) return;
    const timer = window.setTimeout(() => {
      if (saveInFlightRef.current) return;
      void saveCurrentRef.current();
    }, AUTO_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [active, dirty, saving, conflict, composing, docRevision, editorKey]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const initial = await native.localMdGetState();
        if (!alive) return;
        setState(initial);
        const initialExpanded = new Set<string>([ROOT_TEMP_KEY]);
        for (const directory of initial.directories) initialExpanded.add(rootKey(directory.id));
        setExpanded(initialExpanded);
        const loaded = await Promise.all(initial.directories.map(async (directory) => {
          try {
            return { directoryId: directory.id, tree: await native.localMdListDirectory(directory.id), error: null as string | null };
          } catch (error) {
            return { directoryId: directory.id, tree: [] as LocalMarkdownTreeNode[], error: getNativeErrorMessage(error) };
          }
        }));
        if (!alive) return;
        const nextTrees: Record<string, LocalMarkdownTreeNode[]> = {};
        let firstTreeError: string | null = null;
        for (const item of loaded) {
          nextTrees[item.directoryId] = item.tree;
          if (item.error && !firstTreeError) firstTreeError = item.error;
        }
        setTrees(nextTrees);
        if (firstTreeError) setTreeError(firstTreeError);
        setLoading(false);
      } catch (error) {
        if (alive) {
          setLoadError(getNativeErrorMessage(error));
          setLoading(false);
        }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadSeq]);

  useEffect(() => {
    if (!visible || !active) return;
    const timer = window.setTimeout(() => editorRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [editorKey, visible]);

  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (!(event.metaKey || event.ctrlKey)) return;
      if (!event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveCurrentRef.current();
      } else if (event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        toggleSourceModeRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  const directories = state?.directories ?? [];
  const tempFiles = state?.tempFiles ?? [];

  function openCreatePrompt(directoryId: string, parentRel: string, parentLabel: string): void {
    setCreateError(null);
    setCreatePrompt({ directoryId, parentRel, parentLabel });
  }

  const isDirectoryFileActive = (directoryId: string, relPath: string): boolean =>
    active?.kind === "directory" && active.directoryId === directoryId && active.relPath === relPath;

  /** 目录内子节点（文件夹 / 文件）：与文档目录栏共用 .tree-item / .tree-row / .tree-children 行样式。 */
  const renderNodes = (directoryId: string, nodes: LocalMarkdownTreeNode[]): ReactNode => (
    <>
      {nodes.map((node) => {
        if (node.type === "directory") {
          const key = dirNodeKey(directoryId, node.relPath);
          const open = expanded.has(key);
          const isAssetDir = node.assetDir === true;
          return (
            <div className="tree-item" key={key}>
              <div
                role="treeitem"
                tabIndex={0}
                aria-expanded={open}
                className={"note-row tree-row type-group" + (isAssetDir ? " mdstudio-tree-assets" : "")}
                onClick={() => toggleExpanded(key)}
                onKeyDown={(event) => onTreeRowKeyDown(event, () => toggleExpanded(key))}
              >
                <button type="button" className={"tree-chevron" + (open ? " open" : "")} aria-label={open ? "收起" : "展开"} onClick={(event) => { event.stopPropagation(); toggleExpanded(key); }}><ChevronRight size={14} aria-hidden="true" /></button>
                <span className="tree-row-icon">{open ? <FolderOpen size={15} aria-hidden="true" /> : <Folder size={15} aria-hidden="true" />}</span>
                <span className="note-row-copy"><strong>{node.name}</strong></span>
                <span className="tree-row-lock" aria-hidden="true" />
                <span className="tree-row-actions">
                  {!isAssetDir && (
                    <Tooltip label={"在「" + node.name + "」中新建 Markdown"}>
                      <button
                        type="button"
                        className="tree-row-action ln-iconbtn ln-iconbtn--compact"
                        aria-label={"在「" + node.name + "」中新建 Markdown"}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => { event.stopPropagation(); openCreatePrompt(directoryId, node.relPath, node.name); }}
                      ><Plus size={15} aria-hidden="true" /></button>
                    </Tooltip>
                  )}
                </span>
              </div>
              {open && (
                <div className="tree-children" role="group">
                  {node.children && node.children.length > 0
                    ? renderNodes(directoryId, node.children)
                    : <p className="mdstudio-sidebar-hint mdstudio-tree-empty">{isAssetDir ? "暂无附件" : "空目录，可点「新建」创建"}</p>}
                </div>
              )}
            </div>
          );
        }
        if (node.type === "image") {
          return (
            <div className="tree-item" key={directoryId + ":" + node.relPath}>
              <div
                role="treeitem"
                tabIndex={0}
                title={node.relPath}
                className="note-row tree-row type-note mdstudio-tree-asset"
                onClick={() => void openAssetPreview(directoryId, node)}
                onKeyDown={(event) => onTreeRowKeyDown(event, () => void openAssetPreview(directoryId, node))}
              >
                <button type="button" className="tree-chevron" disabled aria-hidden="true" tabIndex={-1} />
                <span className="tree-row-icon"><ImageIcon size={15} aria-hidden="true" /></span>
                <span className="note-row-copy"><strong>{node.name}</strong></span>
                <span className="tree-row-lock" aria-hidden="true" />
                <span className="tree-row-actions" />
              </div>
            </div>
          );
        }
        const activeNode = isDirectoryFileActive(directoryId, node.relPath);
        return (
          <div className="tree-item" key={directoryId + ":" + node.relPath}>
            <div
              role="treeitem"
              tabIndex={0}
              aria-current={activeNode ? "page" : undefined}
              data-mdstudio-file-key={"dir:" + directoryId + ":" + node.relPath}
              className={"note-row tree-row type-note mdstudio-tree-file" + (activeNode ? " active" : "")}
              onClick={() => void openDirectoryNode(directoryId, node)}
              onKeyDown={(event) => onTreeRowKeyDown(event, () => void openDirectoryNode(directoryId, node))}
            >
              <button type="button" className="tree-chevron" disabled aria-hidden="true" tabIndex={-1} />
              <span className="tree-row-icon"><FileText size={15} aria-hidden="true" /></span>
              <span className="note-row-copy"><strong>{node.name}</strong></span>
              <span className="tree-row-lock" aria-hidden="true" />
              <span className="tree-row-actions" />
            </div>
          </div>
        );
      })}
    </>
  );

  /** 已打开目录 = 笔记本根行（可折叠 / 可移除 / 可新建）；多个目录依次排列。 */
  const renderDirectoryRoot = (directory: LocalMarkdownDirectoryInfo): ReactNode => {
    const key = rootKey(directory.id);
    const open = expanded.has(key);
    const tree = trees[directory.id] ?? [];
    return (
      <div className="tree-item" key={directory.id}>
        <div
          role="treeitem"
          tabIndex={0}
          aria-expanded={open}
          className={"note-row tree-row type-notebook mdstudio-dir-row" + (open ? " is-open" : "")}
          onClick={() => toggleExpanded(key)}
          onKeyDown={(event) => onTreeRowKeyDown(event, () => toggleExpanded(key))}
        >
          <button type="button" className={"tree-chevron" + (open ? " open" : "")} aria-label={open ? "收起" : "展开"} onClick={(event) => { event.stopPropagation(); toggleExpanded(key); }}><ChevronRight size={14} aria-hidden="true" /></button>
          <Tooltip label={directory.path}>
            <span className="tree-row-icon">{open ? <FolderOpen size={15} aria-hidden="true" /> : <Folder size={15} aria-hidden="true" />}</span>
          </Tooltip>
          <span className="note-row-copy"><strong>{directory.name}</strong></span>
          <span className="tree-row-lock" aria-hidden="true" />
          <span className="tree-row-actions">
            <Tooltip label="移除目录（不删文件）">
              <button
                type="button"
                className="tree-row-action ln-iconbtn ln-iconbtn--compact"
                aria-label={"移除目录 " + directory.name}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => { event.stopPropagation(); void removeDirectory(directory.id); }}
              ><X size={15} aria-hidden="true" /></button>
            </Tooltip>
            <Tooltip label="新建 Markdown 文件">
              <button
                type="button"
                className="tree-row-action ln-iconbtn ln-iconbtn--compact"
                aria-label={"在「" + directory.name + "」中新建 Markdown"}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => { event.stopPropagation(); openCreatePrompt(directory.id, "", directory.name); }}
              ><Plus size={15} aria-hidden="true" /></button>
            </Tooltip>
          </span>
        </div>
        {open && (
          <div className="tree-children" role="group">
            {tree.length === 0
              ? <p className="mdstudio-sidebar-hint mdstudio-tree-empty">空目录，可点「新建」创建</p>
              : renderNodes(directory.id, tree)}
          </div>
        )}
      </div>
    );
  };

  /** 临时文件 = 置底的可折叠根行（与目录根同款笔记本样式）。 */
  const renderTempRoot = (): ReactNode => {
    const open = expanded.has(ROOT_TEMP_KEY);
    return (
      <div className="tree-item" key="temp-root">
        <div
          role="treeitem"
          tabIndex={0}
          aria-expanded={open}
          className={"note-row tree-row type-notebook mdstudio-temp-row" + (open ? " is-open" : "")}
          onClick={() => toggleExpanded(ROOT_TEMP_KEY)}
          onKeyDown={(event) => onTreeRowKeyDown(event, () => toggleExpanded(ROOT_TEMP_KEY))}
        >
          <button type="button" className={"tree-chevron" + (open ? " open" : "")} aria-label={open ? "收起" : "展开"} onClick={(event) => { event.stopPropagation(); toggleExpanded(ROOT_TEMP_KEY); }}><ChevronRight size={14} aria-hidden="true" /></button>
          <span className="tree-row-icon"><Files size={15} aria-hidden="true" /></span>
          <span className="note-row-copy"><strong>临时文件<span className="mdstudio-count">{tempFiles.length}</span></strong></span>
          <span className="tree-row-lock" aria-hidden="true" />
          <span className="tree-row-actions">
            <Tooltip label="打开 Markdown 文件">
              <button
                type="button"
                className="tree-row-action ln-iconbtn ln-iconbtn--compact"
                aria-label="打开文件"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => { event.stopPropagation(); void openTempFilesInternal(); }}
              ><FilePlus size={15} aria-hidden="true" /></button>
            </Tooltip>
          </span>
        </div>
        {open && (
          <div className="tree-children" role="group">
            {tempFiles.length === 0
              ? <p className="mdstudio-sidebar-hint mdstudio-tree-empty">通过「打开文件」添加</p>
              : tempFiles.map((item) => {
                const isActive = active?.kind === "temp" && active.tempFileId === item.id;
                return (
                  <div className="tree-item" key={item.id}>
                    <div
                      role="treeitem"
                      tabIndex={0}
                      aria-current={isActive ? "page" : undefined}
                      data-mdstudio-file-key={"temp:" + item.id}
                      className={"note-row tree-row type-note mdstudio-tree-file mdstudio-temp-file" + (isActive ? " active" : "")}
                      onClick={() => void openTempNode(item)}
                      onKeyDown={(event) => onTreeRowKeyDown(event, () => void openTempNode(item))}
                    >
                      <button type="button" className="tree-chevron" disabled aria-hidden="true" tabIndex={-1} />
                      <span className="tree-row-icon"><FileText size={15} aria-hidden="true" /></span>
                      <span className="note-row-copy"><strong>{item.name}</strong></span>
                      <span className="tree-row-lock" aria-hidden="true" />
                      <span className="tree-row-actions">
                        <Tooltip label="移除记录（不删文件）">
                          <button
                            type="button"
                            className="tree-row-action ln-iconbtn ln-iconbtn--compact"
                            aria-label={"移除临时记录 " + item.name}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => { event.stopPropagation(); void removeTempFile(item.id); }}
                          ><X size={15} aria-hidden="true" /></button>
                        </Tooltip>
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </div>
    );
  };
  const activeContentDirty = dirty;
  const stripTabs = fileTabs.map((tab) => ({
    noteId: tab.key,
    title: tab.name,
    dirty: active?.key === tab.key && dirty,
  }));

  return (
    <>
      <TabStrip
        tabs={stripTabs}
        activeNoteId={active?.key ?? null}
        pinned={EMPTY_PINNED}
        splitPair={null}
        splitFirstNote={null}
        splitActive={false}
        splitLeftTab={null}
        splitRightTab={null}
        onTabChange={switchTab}
        onTabClose={(key) => void closeTabs([key])}
        onTabsClose={(keys) => void closeTabs(keys)}
        onTabsReorder={reorderTabs}
        allowPin={false}
        tabsLabel="打开的本地文件"
        topbarLeading={topbarLeading}
        topbarTrailing={topbarTrailing}
      />
      <section className="mdstudio-space" aria-label="本地文件" data-mdstudio-space={visible ? "active" : "idle"}>
      <div className="mdstudio">
        <aside className="mdstudio-sidebar" aria-label="本地文件目录">
          <div className="sidebar-toolbar-row mdstudio-sidebar-toolbar">
            <span className="sidebar-toolbar-title">本地文件<span className="mdstudio-sidebar-note">（不同步）</span></span>
            <div className="list-heading">
              <Tooltip label="刷新目录">
                <button type="button" className="dock-icon-btn ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent" aria-label="刷新目录" disabled={directories.length === 0 || refreshingTree} onClick={() => void refreshTree()}><RefreshCw size={14} className={refreshingTree ? "spin" : undefined} aria-hidden="true" /></button>
              </Tooltip>
              <Tooltip label="全部收起">
                <button type="button" className="dock-icon-btn ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent" aria-label="全部收起" disabled={expanded.size === 0} onClick={() => setExpanded(new Set())}><ChevronsDownUp size={14} aria-hidden="true" /></button>
              </Tooltip>
            </div>
          </div>
          <div className="mdstudio-open-actions">
            <button type="button" className="ln-btn ln-btn--outlined mdstudio-open-action" onClick={() => void openDirectoryInternal()}><FolderOpen size={17} aria-hidden="true" />打开目录</button>
            <button type="button" className="ln-btn ln-btn--secondary mdstudio-open-action" onClick={() => void openTempFilesInternal()}><FilePlus size={17} aria-hidden="true" />打开文件</button>
          </div>
          {loading ? (
            <p className="mdstudio-sidebar-hint" role="status">正在读取本地 Markdown…</p>
          ) : (
            <>
              <nav className="note-list tree-list mdstudio-tree-list" role="tree" aria-label="本地目录与临时文件">
                {directories.map(renderDirectoryRoot)}
                {/* 临时文件 = 常驻且固定置底的笔记本根（即使没有目录/没有临时文件也一直存在）。 */}
                {renderTempRoot()}
              </nav>
              {treeError && <div className="mdstudio-sidebar-error" role="alert">{treeError}</div>}
            </>
          )}
        </aside>

        <main className="mdstudio-main">
          <header className="mdstudio-topbar">
            <div className="mdstudio-topbar-title">
              {active ? (
                <>
                  <FileText size={16} aria-hidden="true" />
                  <span className="mdstudio-filename">{active.name}</span>
                  <span className={"mdstudio-save-state" + (activeContentDirty ? " is-dirty" : "")}>
                    {saving ? "保存中…" : activeContentDirty ? "未保存" : "已保存"}
                  </span>
                  {active.displayPath !== active.name && <span className="mdstudio-filepath">{active.displayPath}</span>}
                </>
              ) : (
                <span className="mdstudio-topbar-name">本地 Markdown</span>
              )}
            </div>
            <div className="mdstudio-topbar-actions">
              {active && (
                <>
                  {/* 模式切换模仿 Obsidian：书本图标 = 阅读（渲染态），代码图标 = 源码；保存只走自动保存 / ⌘S。 */}
                  <div className="mdstudio-mode-icons" role="group" aria-label="编辑模式">
                    <Tooltip label="阅读">
                      <button
                        type="button"
                        className={"ln-iconbtn ln-iconbtn--compact" + (!sourceMode ? " is-selected" : "")}
                        aria-label="阅读"
                        aria-pressed={!sourceMode}
                        onClick={() => { if (sourceMode) toggleSourceMode(); }}
                      >
                        <BookOpen size={15} aria-hidden="true" />
                      </button>
                    </Tooltip>
                    <Tooltip label="源码">
                      <button
                        type="button"
                        className={"ln-iconbtn ln-iconbtn--compact" + (sourceMode ? " is-selected" : "")}
                        aria-label="源码"
                        aria-pressed={sourceMode}
                        onClick={() => { if (!sourceMode) toggleSourceMode(); }}
                      >
                        <Code size={15} aria-hidden="true" />
                      </button>
                    </Tooltip>
                  </div>
                  <Tooltip label="更多选项">
                    <button
                      type="button"
                      className={"ln-iconbtn ln-iconbtn--compact" + (fileMenu.open ? " is-selected" : "")}
                      aria-label="更多选项"
                      {...fileMenu.anchorProps()}
                    >
                      <MoreHorizontal size={15} aria-hidden="true" />
                    </button>
                  </Tooltip>
                </>
              )}
            </div>
          </header>
          {conflict && (
            <div className="mdstudio-banner mdstudio-banner--warn" role="alert">
              <span>磁盘上的文件已被其他程序修改，当前未保存的编辑尚未写入。</span>
              <span className="mdstudio-banner-actions">
                <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => void reloadFromDisk()}>重新载入</button>
                <button type="button" className="ln-btn ln-btn--primary ln-btn--compact" disabled={saving} onClick={() => void saveCurrent({ force: true, expectedSha256: conflict.sha256 })}>覆盖磁盘版本</button>
              </span>
            </div>
          )}
          {saveError && (
            <div className="mdstudio-banner mdstudio-banner--error" role="alert">
              <span>保存失败：{saveError}</span>
              {active && activeContentDirty && (
                <span className="mdstudio-banner-actions">
                  <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact ln-btn--danger-text" onClick={() => void discardAndCloseActive()}>放弃修改并关闭</button>
                </span>
              )}
            </div>
          )}
          {fileError && <div className="mdstudio-banner mdstudio-banner--error" role="alert">{fileError}</div>}
          {actionNotice && <div className="mdstudio-banner" role="status">{actionNotice}</div>}
          {loading ? (
            <div className="mdstudio-center" role="status"><p>正在准备本地 Markdown…</p></div>
          ) : loadError && !state ? (
            <div className="mdstudio-center" role="alert">
              <h3>读取本地 Markdown 状态失败</h3>
              <p>{loadError}</p>
              <div className="mdstudio-center-actions">
                <button type="button" className="ln-btn ln-btn--primary ln-btn--compact" onClick={() => { setLoadError(null); setLoading(true); setReloadSeq((value) => value + 1); }}>重试</button>
              </div>
            </div>
          ) : active ? (
            <>
              <LocalMarkdownEditor
                key={editorKey}
                ref={editorRef}
                initialContent={loadedContent}
                sourceMode={sourceMode}
                resolveImage={imageResolver}
                importImage={importImage}
                importRemoteImage={importRemoteImage}
                onRemoteImageError={(message) => setFileError(message)}
                remoteImageGate={remoteImageGateRef.current}
                onSaveRequest={() => void saveCurrentRef.current()}
                onToggleSourceMode={() => toggleSourceModeRef.current()}
                onDocChange={() => {
                  // 不盲目置脏：Crepe 的 markdownUpdated 有 200ms 防抖，保存后可能晚到；
                  // 以「编辑器当前内容 vs 已保存内容」为准，回退到已保存内容时也应恢复干净状态。
                  const current = editorRef.current?.getContent() ?? savedContentRef.current;
                  const nextDirty = current !== savedContentRef.current;
                  setDirty(nextDirty);
                  if (nextDirty) {
                    docRevisionRef.current += 1;
                    setDocRevision(docRevisionRef.current);
                    // 新一轮编辑允许自动保存重试；冲突仍由 conflict 状态拦住，绝不静默覆盖。
                    autoSaveBlockedRevisionRef.current = null;
                  }
                }}
                onStats={setStats}
                onError={(message) => setFileError("编辑器加载失败：" + message)}
              />
              <footer className="mdstudio-statusbar">
                <span>{stats.words} 字</span>
                <span>{stats.chars} 字符</span>
                <span>{stats.lines} 行</span>
                <span className="mdstudio-statusbar-hint">所见即所得编辑，可切「源码」</span>
              </footer>
            </>
          ) : (
            <div className="mdstudio-center">
              <FileText size={32} aria-hidden="true" />
              <h3>选择或新建一个 Markdown 文件</h3>
              <p>{directories.length > 0 ? "从左侧选择文件，或点目录行的 + 新建" : "从左侧打开目录或文件"}</p>
              <div className="mdstudio-center-actions">
                <button type="button" className="ln-btn ln-btn--primary ln-btn--compact" onClick={() => void openDirectoryInternal()}><FolderOpen size={14} aria-hidden="true" />打开本地目录</button>
                <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" onClick={() => void openTempFilesInternal()}><FileText size={14} aria-hidden="true" />打开 Markdown 文件</button>
              </div>
            </div>
          )}
        </main>
      </div>

      {active && (
        <Menu {...fileMenu.menuProps} surfaceClassName="ln-menu mdstudio-file-menu" label="更多选项">
          <LocalMarkdownFileMenu
            absolutePath={localMarkdownAbsolutePath(state, active)}
            relativePath={active.kind === "directory" ? active.relPath : null}
            moveDestinations={localMarkdownMoveDestinations(directories, trees, active)}
            onCopyPath={(kind) => void copyActivePath(kind)}
            onRevealInFileList={revealActiveInFileList}
            onOpenExternal={() => void openActiveExternal()}
            onRevealInFolder={() => void revealActiveInFolder()}
            onRename={openRenamePrompt}
            onMove={(destination) => void moveActiveTo(destination)}
            onDelete={() => void deleteActiveFile()}
            onClose={fileMenu.close}
          />
        </Menu>
      )}
      {createPrompt && (
        <NamePromptDialog
          key={createPrompt.directoryId + ":" + createPrompt.parentRel}
          open
          title="新建 Markdown 文件"
          inputLabel="文件名"
          placeholder="例如：读书笔记"
          initialValue="未命名"
          submitText="创建并打开"
          busy={createBusy}
          error={createError}
          onSubmit={submitCreate}
          onClose={() => { if (!createBusy) { setCreatePrompt(null); setCreateError(null); } }}
        />
      )}
      {renamePrompt && (
        <NamePromptDialog
          key={renamePrompt.key + ":" + renamePrompt.name}
          open
          title="重命名文件"
          inputLabel="文件名"
          placeholder="输入新的文件名"
          initialValue={renamePrompt.name}
          submitText="重命名"
          busyText="重命名中…"
          busy={renameBusy}
          error={renameError}
          onSubmit={submitRename}
          onClose={() => { if (!renameBusy) { setRenamePrompt(null); setRenameError(null); } }}
        />
      )}
      {confirmElement}
      {assetPreview && (
        <NativeDialog open onDismiss={() => setAssetPreview(null)} label="预览附件" className="mdstudio-asset-preview">
          <div className="ln-dialog__head"><span className="ln-dialog__title">{assetPreview.name}</span></div>
          <div className="ln-dialog__body">
            <img className="mdstudio-asset-preview__img" src={assetPreview.dataUrl} alt={assetPreview.name} />
          </div>
          <div className="ln-dialog__actions">
            <button type="button" className="ln-btn ln-btn--secondary" onClick={() => setAssetPreview(null)}>关闭</button>
          </div>
        </NativeDialog>
      )}
      </section>
    </>
  );
}
