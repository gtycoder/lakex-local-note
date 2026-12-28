/**
 * 本地 Markdown 工作区（261228）：左侧本地目录 + 临时文件，右侧 CodeMirror 编辑器。
 *
 * 边界：
 * - 这是一块独立面板（Overlay Dialog），不进入 Lake 标签/工作区/同步/数据库/搜索/历史；
 * - 文件读写只经 native.localMd*（主进程校验目录 id/临时 id）；单文件打开 = 登记到临时列表，原文件不搬动；
 * - 手动保存（保存按钮 / Cmd+S）；切换文件/目录前自动保存；关闭前如有未保存修改则询问；
 * - 磁盘被外部修改：保存时返回冲突 → 横幅提供「重新载入 / 覆盖磁盘版本」；
 * - 渲染模式用 MDnotes 同款 CodeMirror 实时预览（MIT，保留署名）；所有图标/浮层走本仓设计系统。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Plus, RefreshCw, X } from "lucide-react";
import { Dialog, NativeDialog } from "../../components/ui/Overlay";
import { Tooltip } from "../../components/ui/Tooltip";
import { NamePromptDialog } from "../../components/app/NamePromptDialog";
import { useConfirm } from "../../hooks/useConfirm";
import { native } from "../../lib/native";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import type {
  LocalMarkdownState,
  LocalMarkdownTarget,
  LocalMarkdownTempFileInfo,
  LocalMarkdownTreeNode,
} from "../../core/localMarkdown";
import { FormatBar } from "./FormatBar";
import { LocalMarkdownEditor, type LocalMarkdownEditorHandle, type LocalMarkdownStats } from "./LocalMarkdownEditor";
import "./localMarkdown.css";

const SOURCE_MODE_KEY = "lakex.localMarkdown.sourceMode";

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

export interface LocalMarkdownWorkspaceProps {
  onClose: () => void;
  /** 从左侧栏进入时：若没有已保存的当前目录，直接弹目录选择框。 */
  pickDirectoryOnMount?: boolean;
}

export default function LocalMarkdownWorkspace({ onClose, pickDirectoryOnMount = false }: LocalMarkdownWorkspaceProps) {
  const [state, setState] = useState<LocalMarkdownState | null>(null);
  const [tree, setTree] = useState<LocalMarkdownTreeNode[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<ActiveFile | null>(null);
  const [baseMeta, setBaseMeta] = useState<{ sha256: string; mtimeMs: number; size: number } | null>(null);
  const [savedContent, setSavedContent] = useState("");
  const [loadedContent, setLoadedContent] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ sha256: string; mtimeMs: number; size: number } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [refreshingTree, setRefreshingTree] = useState(false);
  const [sourceMode, setSourceMode] = useState<boolean>(readSourceMode);
  const [stats, setStats] = useState<LocalMarkdownStats>({ chars: 0, words: 0, lines: 1 });
  const [createPrompt, setCreatePrompt] = useState<{ parentRel: string; parentLabel: string } | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [closePromptOpen, setClosePromptOpen] = useState(false);

  const editorRef = useRef<LocalMarkdownEditorHandle | null>(null);
  const saveInFlightRef = useRef<Promise<boolean> | null>(null);
  const saveCurrentRef = useRef<() => Promise<boolean>>(async () => true);
  const openDirectoryRef = useRef<() => Promise<void>>(async () => {});
  const openTempFilesRef = useRef<() => Promise<void>>(async () => {});
  const toggleSourceModeRef = useRef<() => void>(() => {});
  const openSeqRef = useRef(0);
  const pickerStartedRef = useRef(false);
  const imageCacheRef = useRef(new Map<string, Promise<string | null>>());
  const { confirm, confirmElement } = useConfirm();

  function toggleSourceMode(): void {
    setSourceMode((value) => {
      const next = !value;
      try { window.localStorage.setItem(SOURCE_MODE_KEY, next ? "1" : "0"); } catch { /* localStorage 不可用只影响记忆 */ }
      return next;
    });
  }

  function resetActive(): void {
    openSeqRef.current += 1;
    setActive(null);
    setBaseMeta(null);
    setSavedContent("");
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
    const content = editorRef.current?.getContent() ?? savedContent;
    if (!options.force && content === savedContent) {
      setDirty(false);
      setConflict(null);
      setSaveError(null);
      return true;
    }
    const expected = options.expectedSha256 !== undefined ? options.expectedSha256 : baseMeta.sha256;
    setSaving(true);
    setSaveError(null);
    const work = (async () => {
      try {
        const res = await native.localMdWriteFile(target, content, expected);
        if (!res.ok) {
          setConflict({ sha256: res.sha256, mtimeMs: res.mtimeMs, size: res.size });
          return false;
        }
        const latest = editorRef.current?.getContent() ?? content;
        setBaseMeta({ sha256: res.sha256, mtimeMs: res.mtimeMs, size: res.size });
        setSavedContent(content);
        setDirty(latest !== content);
        setConflict(null);
        setSaveError(null);
        return true;
      } catch (error) {
        setSaveError(getNativeErrorMessage(error));
        return false;
      } finally {
        setSaving(false);
      }
    })();
    saveInFlightRef.current = work;
    try { return await work; } finally { saveInFlightRef.current = null; }
  }
  saveCurrentRef.current = saveCurrent;

  async function loadFile(next: ActiveFile, options: { skipSave?: boolean } = {}): Promise<void> {
    if (!options.skipSave && active && active.key === next.key) return;
    const seq = ++openSeqRef.current;
    if (!options.skipSave && active) {
      const current = editorRef.current?.getContent() ?? savedContent;
      if (dirty || current !== savedContent) {
        const ok = await saveCurrent();
        if (!ok || seq !== openSeqRef.current) return;
      }
    }
    setFileError(null);
    try {
      const res = await native.localMdReadFile(targetOf(next));
      if (seq !== openSeqRef.current) return;
      imageCacheRef.current.clear();
      setActive(next);
      setBaseMeta({ sha256: res.sha256, mtimeMs: res.mtimeMs, size: res.size });
      setSavedContent(res.content);
      setLoadedContent(res.content);
      setDirty(false);
      setConflict(null);
      setSaveError(null);
      setEditorKey((value) => value + 1);
    } catch (error) {
      if (seq === openSeqRef.current) setFileError(getNativeErrorMessage(error));
    }
  }

  async function openDirectoryInternal(): Promise<void> {
    if (!(await saveCurrent())) return;
    const seq = openSeqRef.current;
    try {
      const res = await native.localMdOpenDirectoryDialog();
      if (!res) return;
      setState(res.state);
      setTree(res.tree);
      setTreeError(null);
      setExpanded(new Set());
      if (active && active.kind === "directory" && active.directoryId !== res.state.directory?.id && seq === openSeqRef.current) resetActive();
    } catch (error) {
      setTreeError(getNativeErrorMessage(error));
    }
  }
  openDirectoryRef.current = openDirectoryInternal;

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
      const first = res.added[0];
      await loadFile({ kind: "temp", key: "temp:" + first.id, name: first.name, displayPath: first.path, tempFileId: first.id }, { skipSave: true });
    } catch (error) {
      setFileError(getNativeErrorMessage(error));
    }
  }
  openTempFilesRef.current = openTempFilesInternal;
  toggleSourceModeRef.current = toggleSourceMode;

  async function refreshTree(): Promise<void> {
    if (!state?.directory) return;
    setRefreshingTree(true);
    try {
      const next = await native.localMdListDirectory();
      setTree(next);
      setTreeError(null);
      const alive = new Set<string>();
      const walk = (nodes: LocalMarkdownTreeNode[]) => { for (const node of nodes) { if (node.type === "directory") { alive.add(node.relPath); walk(node.children ?? []); } } };
      walk(next);
      setExpanded((current) => new Set([...current].filter((rel) => alive.has(rel))));
    } catch (error) {
      setTreeError(getNativeErrorMessage(error));
    } finally {
      setRefreshingTree(false);
    }
  }

  async function openDirectoryNode(node: LocalMarkdownTreeNode): Promise<void> {
    if (!state?.directory) return;
    await loadFile({
      kind: "directory",
      key: "dir:" + state.directory.id + ":" + node.relPath,
      name: node.name,
      displayPath: node.relPath,
      directoryId: state.directory.id,
      relPath: node.relPath,
    });
  }

  async function openTempNode(item: LocalMarkdownTempFileInfo): Promise<void> {
    await loadFile({ kind: "temp", key: "temp:" + item.id, name: item.name, displayPath: item.path, tempFileId: item.id });
  }

  async function removeTempFile(id: string): Promise<void> {
    if (active?.kind === "temp" && active.tempFileId === id) {
      const current = editorRef.current?.getContent() ?? savedContent;
      if (dirty || current !== savedContent) {
        if (!(await saveCurrent())) return;
      }
    }
    try {
      const next = await native.localMdRemoveTempFile(id);
      setState(next);
      if (active?.kind === "temp" && active.tempFileId === id) resetActive();
    } catch (error) {
      setFileError(getNativeErrorMessage(error));
    }
  }

  async function submitCreate(name: string): Promise<void> {
    if (!state?.directory || !createPrompt) return;
    if (!(await saveCurrent())) { setCreateError("当前文件保存失败，未创建新文件"); return; }
    setCreateBusy(true);
    setCreateError(null);
    try {
      const res = await native.localMdCreateFile(state.directory.id, createPrompt.parentRel, name);
      setTree(res.tree);
      setExpanded((current) => new Set([...current, ...ancestorsOf(res.relPath)]));
      const directoryId = state.directory.id;
      setCreatePrompt(null);
      await loadFile({
        kind: "directory",
        key: "dir:" + directoryId + ":" + res.relPath,
        name: res.name,
        displayPath: res.relPath,
        directoryId,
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
      setSavedContent(res.content);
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

  async function requestClose(): Promise<void> {
    const current = editorRef.current?.getContent() ?? savedContent;
    if (dirty || current !== savedContent) {
      setDirty(true);
      setClosePromptOpen(true);
      return;
    }
    onClose();
  }

  async function saveAndClose(): Promise<void> {
    const ok = await saveCurrent();
    setClosePromptOpen(false);
    if (ok) onClose();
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

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const initial = await native.localMdGetState();
        if (!alive) return;
        setState(initial);
        if (initial.directory) {
          try {
            const nextTree = await native.localMdListDirectory();
            if (alive) setTree(nextTree);
          } catch (error) {
            if (alive) setTreeError(getNativeErrorMessage(error));
          }
        }
        if (!alive) return;
        setLoading(false);
        if (pickDirectoryOnMount && !initial.directory && !pickerStartedRef.current) {
          pickerStartedRef.current = true;
          await openDirectoryRef.current();
        }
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
    if (!active) return;
    const timer = window.setTimeout(() => editorRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [editorKey]);

  useEffect(() => {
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
  }, []);

  const renderTree = (nodes: LocalMarkdownTreeNode[]) => (
    <ul className="mdstudio-tree">
      {nodes.map((node) => node.type === "directory" ? (
        <li key={node.relPath}>
          <div className="mdstudio-tree-row">
            <button
              type="button"
              className="mdstudio-tree-label"
              aria-expanded={expanded.has(node.relPath)}
              onClick={() => setExpanded((current) => {
                const next = new Set(current);
                if (next.has(node.relPath)) next.delete(node.relPath); else next.add(node.relPath);
                return next;
              })}
            >
              {expanded.has(node.relPath) ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
              {expanded.has(node.relPath) ? <FolderOpen size={15} aria-hidden="true" /> : <Folder size={15} aria-hidden="true" />}
              <span className="mdstudio-tree-name">{node.name}</span>
            </button>
            <Tooltip label={"在「" + node.name + "」中新建 Markdown"}>
              <button
                type="button"
                className="mdstudio-tree-action"
                aria-label={"在「" + node.name + "」中新建 Markdown"}
                onClick={() => { setCreateError(null); setCreatePrompt({ parentRel: node.relPath, parentLabel: node.name }); }}
              ><Plus size={14} aria-hidden="true" /></button>
            </Tooltip>
          </div>
          {expanded.has(node.relPath) && node.children && renderTree(node.children)}
        </li>
      ) : (
        <li key={node.relPath}>
          <button
            type="button"
            className={"mdstudio-tree-file" + (active?.kind === "directory" && active.relPath === node.relPath ? " is-active" : "")}
            aria-current={active?.kind === "directory" && active.relPath === node.relPath ? "page" : undefined}
            onClick={() => void openDirectoryNode(node)}
          >
            <FileText size={15} aria-hidden="true" />
            <span className="mdstudio-tree-name">{node.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  const directory = state?.directory ?? null;
  const tempFiles = state?.tempFiles ?? [];
  const activeContentDirty = dirty;

  return (
    <Dialog open onDismiss={() => void requestClose()} label="本地 Markdown" className="mdstudio-dialog" scrimClassName="mdstudio-scrim">
      <div className="mdstudio">
        <aside className="mdstudio-sidebar">
          <header className="mdstudio-sidebar-head">
            <span className="mdstudio-sidebar-title"><FileText size={16} aria-hidden="true" />本地 Markdown</span>
            <span className="mdstudio-sidebar-head-meta">独立文件，不进入知识库与同步</span>
          </header>
          <div className="mdstudio-sidebar-actions">
            <Tooltip label="打开本地 Markdown 目录">
              <button type="button" className="ln-btn ln-btn--outlined ln-btn--compact" onClick={() => void openDirectoryInternal()}><FolderOpen size={14} aria-hidden="true" />打开目录</button>
            </Tooltip>
            <Tooltip label="打开本地 Markdown 文件（登记到临时文件，不移动原文件）">
              <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => void openTempFilesInternal()}><FileText size={14} aria-hidden="true" />打开文件</button>
            </Tooltip>
            <Tooltip label={directory ? "在当前目录新建 Markdown 文件" : "先打开本地目录"}>
              <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" disabled={!directory} onClick={() => { setCreateError(null); setCreatePrompt({ parentRel: "", parentLabel: directory?.name ?? "" }); }}><Plus size={14} aria-hidden="true" />新建</button>
            </Tooltip>
          </div>
          {loading ? (
            <p className="mdstudio-sidebar-hint" role="status">正在读取本地 Markdown…</p>
          ) : (
            <>
              {directory ? (
                <section className="mdstudio-section" aria-label="本地目录">
                  <div className="mdstudio-section-head">
                    <Tooltip label={directory.path}>
                      <span className="mdstudio-dir-name"><FolderOpen size={14} aria-hidden="true" /><span className="mdstudio-ellipsis">{directory.name}</span></span>
                    </Tooltip>
                    <Tooltip label="刷新目录">
                      <button type="button" className="mdstudio-tree-action" aria-label="刷新目录" disabled={refreshingTree} onClick={() => void refreshTree()}><RefreshCw size={14} className={refreshingTree ? "spin" : undefined} aria-hidden="true" /></button>
                    </Tooltip>
                  </div>
                  <div className="mdstudio-tree-wrap">
                    {tree.length === 0 ? <p className="mdstudio-sidebar-hint">这个目录里还没有 Markdown 文件。可以点「新建」创建。</p> : renderTree(tree)}
                  </div>
                </section>
              ) : (
                <p className="mdstudio-sidebar-hint">还没有打开本地目录。可以打开一个目录，或直接打开单个 Markdown 文件。</p>
              )}
              <section className="mdstudio-section mdstudio-section--temp" aria-label="临时文件">
                <div className="mdstudio-section-head">
                  <span className="mdstudio-dir-name">临时文件<span className="mdstudio-count">{tempFiles.length}</span></span>
                </div>
                {tempFiles.length === 0 ? (
                  <p className="mdstudio-sidebar-hint">「打开文件」选择的 Markdown 文件会列在这里，原文件位置不变。</p>
                ) : (
                  <ul className="mdstudio-temp-list">
                    {tempFiles.map((item) => {
                      const isActive = active?.kind === "temp" && active.tempFileId === item.id;
                      return (
                        <li key={item.id}>
                          <div className="mdstudio-tree-row">
                            <Tooltip label={item.path}>
                              <button
                                type="button"
                                className={"mdstudio-tree-file" + (isActive ? " is-active" : "")}
                                aria-current={isActive ? "page" : undefined}
                                aria-label={"打开 " + item.name}
                                onClick={() => void openTempNode(item)}
                              >
                                <FileText size={15} aria-hidden="true" />
                                <span className="mdstudio-tree-name">{item.name}</span>
                              </button>
                            </Tooltip>
                            <Tooltip label="从临时列表移除（不删除磁盘文件）">
                              <button type="button" className="mdstudio-tree-action" aria-label={"移除临时记录 " + item.name} onClick={() => void removeTempFile(item.id)}><X size={13} aria-hidden="true" /></button>
                            </Tooltip>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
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
                  <div className="mdstudio-mode-switch" role="group" aria-label="编辑模式">
                    <button type="button" className={!sourceMode ? "is-active" : undefined} aria-pressed={!sourceMode} onClick={() => { if (sourceMode) toggleSourceMode(); }}>渲染</button>
                    <button type="button" className={sourceMode ? "is-active" : undefined} aria-pressed={sourceMode} onClick={() => { if (!sourceMode) toggleSourceMode(); }}>源码</button>
                  </div>
                  <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" disabled={saving} onClick={() => void saveCurrent()}><FileText size={14} aria-hidden="true" />{saving ? "保存中…" : "保存"}</button>
                </>
              )}
              <Tooltip label="关闭本地 Markdown">
                <button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="关闭本地 Markdown" onClick={() => void requestClose()}><X size={15} aria-hidden="true" /></button>
              </Tooltip>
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
          {saveError && <div className="mdstudio-banner mdstudio-banner--error" role="alert">保存失败：{saveError}</div>}
          {fileError && <div className="mdstudio-banner mdstudio-banner--error" role="alert">{fileError}</div>}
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
              <FormatBar onFormat={(command) => editorRef.current?.format(command)} />
              <LocalMarkdownEditor
                key={editorKey}
                ref={editorRef}
                initialContent={loadedContent}
                sourceMode={sourceMode}
                resolveImage={imageResolver}
                onSaveRequest={() => void saveCurrentRef.current()}
                onToggleSourceMode={() => toggleSourceModeRef.current()}
                onDocChange={() => setDirty(true)}
                onStats={setStats}
              />
              <footer className="mdstudio-statusbar">
                <span>{stats.words} 字</span>
                <span>{stats.chars} 字符</span>
                <span>{stats.lines} 行</span>
                <span className="mdstudio-statusbar-hint">渲染模式可直接编辑；修改原始语法请切到「源码」</span>
              </footer>
            </>
          ) : (
            <div className="mdstudio-center">
              <FileText size={32} aria-hidden="true" />
              <h3>选择或新建一个 Markdown 文件</h3>
              <p>{directory ? "从左侧目录选择文件，或点击「新建」创建 Markdown 文件。" : "打开一个本地目录，或直接打开单个 Markdown 文件开始编辑。"}</p>
              <div className="mdstudio-center-actions">
                {directory ? (
                  <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => { setCreateError(null); setCreatePrompt({ parentRel: "", parentLabel: directory.name }); }}><Plus size={14} aria-hidden="true" />新建 Markdown 文件</button>
                ) : (
                  <button type="button" className="ln-btn ln-btn--primary ln-btn--compact" onClick={() => void openDirectoryInternal()}><FolderOpen size={14} aria-hidden="true" />打开本地目录</button>
                )}
                <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" onClick={() => void openTempFilesInternal()}><FileText size={14} aria-hidden="true" />打开 Markdown 文件</button>
              </div>
            </div>
          )}
        </main>
      </div>

      {createPrompt && (
        <NamePromptDialog
          key={createPrompt.parentRel || "root"}
          open
          title="新建 Markdown 文件"
          inputLabel="文件名"
          placeholder="例如：读书笔记.md"
          initialValue="未命名.md"
          submitText="创建并打开"
          busy={createBusy}
          error={createError}
          onSubmit={submitCreate}
          onClose={() => { if (!createBusy) { setCreatePrompt(null); setCreateError(null); } }}
        />
      )}
      {confirmElement}
      {closePromptOpen && (
        <NativeDialog open onDismiss={() => { if (!saving) setClosePromptOpen(false); }} label="关闭本地 Markdown" className="mdstudio-unsaved-dialog">
          <div className="ln-dialog__head"><span className="ln-dialog__title">保存并关闭？</span></div>
          <div className="ln-dialog__body">「{active?.name ?? "当前文件"}」有未保存的修改。</div>
          <div className="ln-dialog__actions">
            <button type="button" className="ln-btn ln-btn--ghost" disabled={saving} onClick={() => setClosePromptOpen(false)}>取消</button>
            <button type="button" className="ln-btn ln-btn--secondary ln-btn--danger-text" disabled={saving} onClick={() => { setClosePromptOpen(false); onClose(); }}>不保存并关闭</button>
            <button type="button" className="ln-btn ln-btn--primary" disabled={saving} onClick={() => void saveAndClose()}>{saving ? "保存中…" : "保存并关闭"}</button>
          </div>
        </NativeDialog>
      )}
    </Dialog>
  );
}
