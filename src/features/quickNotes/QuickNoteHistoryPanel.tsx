/**
 * 小记历史版本面板（桌面）：冲突归档快照的列表 / 预览 / 恢复 / 删除。
 * 交互、几何与文档 HistoryPanel 同源（同一套 `.history-*` 浮层/列表/预览类）；
 * 区别只有数据域（quick_note_history）与没有「未引用文件」页签。
 */
import { useEffect, useRef, useState } from "react";
import { Dialog } from "../../components/ui/Overlay";
import { Tooltip } from "../../components/ui/Tooltip";
import { Clock, History, RotateCcw, Trash, X } from "lucide-react";
import { native } from "../../lib/native";
import { createRequestVersion } from "../../core/requestVersion";
import { useFloatingDialog } from "../../components/hooks/useFloatingDialog";
import { useConfirm } from "../../hooks/useConfirm";
import { DialogResizeHandles } from "../../components/ui/DialogResizeHandles";
import { SplitPane } from "../../components/ui/SplitPane";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { NoteDocPreview } from "../../components/app/NoteDocPreview";
import { formatDateTime } from "../../core/dateFormat";
import { pickCurrentHistorySnapshotId } from "../../core/historyCurrent";
import type { QuickNoteHistorySummary } from "../../core/quickNoteHistory";
import { useSettledWorkspaceRevision } from "../../hooks/workspaceRevision";

export function QuickNoteHistoryPanel({ noteId, onClose, onRestored }: {
  noteId: string;
  onClose: () => void;
  onRestored?: (noteId: string) => void;
}) {
  const [history, setHistory] = useState<QuickNoteHistorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [currentHash, setCurrentHash] = useState<string | null>(null);
  const [inline, setInline] = useState<{ id: number; title: string; body: string; size: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dataVersionRef = useRef(createRequestVersion());
  const previewVersionRef = useRef(createRequestVersion());
  const floating = useFloatingDialog({ id: "quick-note-history", initialSize: { w: 900, h: 640 }, minSize: { w: 680, h: 440 } });
  const { confirm, confirmElement } = useConfirm();

  const historyTime = (value: string): string => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : formatDateTime(date, true);
  };

  const refreshHistory = async () => {
    const version = dataVersionRef.current.next();
    setLoading(true);
    setError(null);
    try {
      const [nextHistory, doc] = await Promise.all([
        native.listQuickNoteHistory(noteId),
        native.readQuickNote(noteId).catch(() => null),
      ]);
      if (!dataVersionRef.current.isCurrent(version)) return;
      setHistory(nextHistory);
      setCurrentHash(doc?.contentHash ?? null);
    } catch (e) {
      if (dataVersionRef.current.isCurrent(version)) setError(getNativeErrorMessage(e));
    } finally {
      if (dataVersionRef.current.isCurrent(version)) setLoading(false);
    }
  };

  useEffect(() => {
    dataVersionRef.current.invalidate();
    previewVersionRef.current.invalidate();
    setHistory([]);
    setInline(null);
    setError(null);
    void refreshHistory();
    return () => {
      dataVersionRef.current.invalidate();
      previewVersionRef.current.invalidate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  // 261228：同步完成 / 其它窗口 / 定时清理后重读（与 HistoryPanel 同源）；保留当前列表，短时多次合并。
  const settledRevision = useSettledWorkspaceRevision();
  const revisionSeenRef = useRef(settledRevision);
  useEffect(() => {
    if (revisionSeenRef.current === settledRevision) return;
    revisionSeenRef.current = settledRevision;
    void refreshHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledRevision, noteId]);

  const previewHistoryInline = async (h: QuickNoteHistorySummary) => {
    const version = previewVersionRef.current.next();
    try {
      const preview = await native.previewQuickNoteHistory(h.id);
      if (!previewVersionRef.current.isCurrent(version)) return;
      if (preview) setInline({ id: h.id, title: historyTime(h.createdAt), body: preview.body, size: h.size });
      else setError("快照预览失败（文件可能已删除）");
    } catch (e) {
      if (previewVersionRef.current.isCurrent(version)) setError(getNativeErrorMessage(e));
    }
  };

  const moveSelection = (delta: number) => {
    if (history.length === 0) return;
    const index = inline ? history.findIndex((h) => h.id === inline.id) : -1;
    const next = index < 0 ? (delta > 0 ? 0 : history.length - 1) : Math.min(history.length - 1, Math.max(0, index + delta));
    const target = history[next];
    if (!target) return;
    void previewHistoryInline(target);
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-quick-history-id="${target.id}"]`);
    if (!list || !row) return;
    const listRect = list.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    if (rowRect.top < listRect.top) list.scrollTop -= listRect.top - rowRect.top;
    else if (rowRect.bottom > listRect.bottom) list.scrollTop += rowRect.bottom - listRect.bottom;
  };

  const restore = async (historyId: number) => {
    if (busyId !== null) return;
    setBusyId(historyId);
    try {
      if (!(await confirm({
        title: "恢复这个历史版本？",
        body: "会覆盖当前小记正文；当前版本会先存入历史快照。",
        confirmText: "恢复",
      }))) return;
      await native.restoreQuickNoteHistory(historyId);
      await refreshHistory();
      onRestored?.(noteId);
    } catch (e) {
      setError(getNativeErrorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const removeHistory = async (historyId: number) => {
    if (busyId !== null) return;
    setBusyId(historyId);
    try {
      if (!(await confirm({
        title: "删除这份历史快照？",
        body: "删除后不可恢复；如果它还是某条同步记录的恢复来源，那条记录也会失去可恢复版本。",
        confirmText: "删除",
        danger: true,
      }))) return;
      await native.deleteQuickNoteHistory(historyId);
      if (inline?.id === historyId) setInline(null);
      await refreshHistory();
    } catch (e) {
      setError(getNativeErrorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const currentSnapshotId = pickCurrentHistorySnapshotId(history, currentHash);

  return (
    <Dialog
      open
      onDismiss={() => { if (!floating.interactionRef.current) onClose(); }}
      label="历史版本"
      surfaceClassName="floating-dialog history-panel"
      style={floating.panelStyle}
      surfaceRef={floating.panelRef}
    >
      <header className="floating-dialog-header" onPointerDown={floating.startDrag}>
        <div className="panel-title">
          <History size={16} />
          <h2>历史版本</h2>
        </div>
        <button className="ln-iconbtn ln-iconbtn--compact" onClick={onClose} aria-label="关闭"><X size={16} /></button>
      </header>
      <p className="history-hint">历史快照保存在本地，不参与同步。恢复前会自动保存当前版本。</p>
      {error && <div className="history-error">{error}</div>}
      <SplitPane ariaLabel="调整历史列表宽度" storageKey="quick-note-history" defaultWidth={440} minRight={280}>
        <div
          className="history-list ln-list-panel ln-list-panel--background history-list-left"
          ref={listRef}
          tabIndex={0}
          role="listbox"
          aria-label="小记历史快照列表（可用 ↑/↓ 切换）"
          aria-activedescendant={inline ? `quick-history-option-${inline.id}` : undefined}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") { event.preventDefault(); moveSelection(1); }
            else if (event.key === "ArrowUp") { event.preventDefault(); moveSelection(-1); }
            else if (event.key === "Enter" || event.key === " ") {
              const focused = listRef.current?.querySelector<HTMLElement>(".ln-list-item--focus .ln-list-item__text");
              if (focused) { event.preventDefault(); focused.click(); }
            }
          }}
        >
          {loading && <div className="ln-empty">加载中…</div>}
          {!loading && !error && history.length === 0 && <div className="ln-empty">暂无历史快照</div>}
          {!loading && history.map((h) => {
            const protectedUntil = h.protectedUntil && Date.parse(h.protectedUntil) > Date.now() ? Date.parse(h.protectedUntil) : null;
            const label = historyTime(h.createdAt);
            return (
              <div key={h.id} id={`quick-history-option-${h.id}`} role="option" aria-selected={inline?.id === h.id} data-quick-history-id={h.id} className={`ln-list-item ln-list-item--hide-action ln-row2${inline?.id === h.id ? " ln-list-item--focus" : ""}`}>
                <span className="ln-list-item__graphic"><Clock size={14} /></span>
                <Tooltip label="点击预览快照">
                  <div className="ln-list-item__text ln-row2__main" aria-label={`预览快照：${label}`} onClick={() => void previewHistoryInline(h)}>
                    <span className="ln-row2__title">{label}</span>
                    <span className="ln-row2__meta">{(h.size / 1024).toFixed(1)} KB，{h.refCount} 个资源，{h.contentHash.slice(0, 8)}</span>
                  </div>
                </Tooltip>
                {h.id === currentSnapshotId && (
                  <span className="badge badge--accent" title="正文与当前已保存版本一致（同内容只标最新一条）">当前</span>
                )}
                {protectedUntil !== null && (
                  <span className="badge badge--warn" title="被远端覆盖时自动保留，保护期内不被自动清理（可手动删除）">
                    快照保留，剩余 {Math.max(1, Math.ceil((protectedUntil - Date.now()) / (24 * 3600 * 1000)))} 天
                  </span>
                )}
                <span className="ln-spacer" />
                <Tooltip label="恢复此版本"><button className="ln-list-item__action" aria-label="恢复此版本" disabled={busyId !== null} onClick={() => void restore(h.id)}><RotateCcw size={14} /></button></Tooltip>
                <Tooltip label="删除快照"><button className="ln-list-item__action ln-list-item__action--danger" aria-label="删除快照" disabled={busyId !== null} onClick={() => void removeHistory(h.id)}><Trash size={14} /></button></Tooltip>
              </div>
            );
          })}
        </div>
        <div className="history-preview-inline">
          {inline ? (
            <>
              <div className="history-preview-inline-title">{inline.title}，{(inline.size / 1024).toFixed(1)} KB</div>
              <NoteDocPreview noteId={noteId} body={inline.body} className="history-preview-viewer" policyKey="history" onError={(message) => setError(message || "快照预览失败")} />
            </>
          ) : (
            <div className="ln-empty">选择左侧快照查看内容</div>
          )}
        </div>
      </SplitPane>
      <DialogResizeHandles onResize={floating.startResize} />
      {confirmElement}
    </Dialog>
  );
}
