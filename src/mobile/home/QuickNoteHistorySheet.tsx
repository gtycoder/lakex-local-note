/**
 * 移动端小记历史版本（261224）：与桌面 QuickNoteHistoryPanel / 文档历史快照同一交互语义。
 * 快照由冲突归档产生（只存本机）；这里只负责列表、预览、恢复、删除。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { bridge } from "../bridge";
import { MobileSheet } from "../ui/MobileSheet";
import { EmptyState } from "../ui/EmptyState";
import { showToast } from "../ui/toastBus";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { confirmMobile } from "../ui/ConfirmDialog";
import { LAKE_PREVIEW_FONT_SIZE, LakeEditor } from "../../features/editor/LakeEditor";
// 懒入口会挂内核（历史快照只读 viewer）⇒ 自带内核样式（kernelStyleBootstrap 261009 缺陷类）。
import "@dlient/lakex-doc-react/style.css";
import type { QuickNoteHistorySummary } from "../../core/quickNoteHistory";
import { createRequestVersion } from "../../core/requestVersion";
import { rowActivationProps } from "../ui/rowActivation";

export function QuickNoteHistorySheet({ noteId, onClose, onChanged }: {
  noteId: string;
  onClose: () => void;
  onChanged?: () => void | Promise<void>;
}) {
  const [list, setList] = useState<QuickNoteHistorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ id: number; createdAt: string; body: string } | null>(null);
  const loadVersionRef = useRef(createRequestVersion());
  const previewVersionRef = useRef(createRequestVersion());

  const load = useCallback(async () => {
    const version = loadVersionRef.current.next();
    setLoading(true);
    setLoadError(null);
    try {
      const next = await bridge.listQuickNoteHistory(noteId);
      if (loadVersionRef.current.isCurrent(version)) setList(next);
    } catch (error) {
      if (loadVersionRef.current.isCurrent(version)) {
        setLoadError(getNativeErrorMessage(error));
        setList([]);
      }
    } finally {
      if (loadVersionRef.current.isCurrent(version)) setLoading(false);
    }
  }, [noteId]);

  useEffect(() => { void load(); }, [load]);

  const openPreview = async (item: QuickNoteHistorySummary) => {
    const version = previewVersionRef.current.next();
    try {
      const snapshot = await bridge.previewQuickNoteHistory(item.id);
      if (!previewVersionRef.current.isCurrent(version)) return;
      if (!snapshot) { showToast("快照预览失败（文件可能已删除）", { type: "error" }); return; }
      setPreview({ id: item.id, createdAt: item.createdAt, body: snapshot.body });
    } catch (error) {
      showToast("快照预览失败：" + getNativeErrorMessage(error), { type: "error" });
    }
  };

  const restore = async (id: number) => {
    if (busyId !== null) return;
    setBusyId(id);
    try {
      const ok = await confirmMobile({ title: "恢复此版本？", body: "将用该历史版本覆盖当前小记正文（当前正文会先自动留档）。", confirmText: "恢复" });
      if (!ok) return;
      await bridge.restoreQuickNoteHistory(id);
      setPreview(null);
      await load();
      await onChanged?.();
      showToast("已恢复历史版本");
    } catch (error) {
      showToast("恢复失败：" + getNativeErrorMessage(error), { type: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (id: number) => {
    if (busyId !== null) return;
    setBusyId(id);
    try {
      const ok = await confirmMobile({ title: "删除这份历史快照？", body: "删除后不可恢复；如果它还是某条同步记录的恢复来源，那条记录也会失去可恢复版本。", confirmText: "删除", danger: true });
      if (!ok) return;
      await bridge.deleteQuickNoteHistory(id);
      if (preview?.id === id) setPreview(null);
      await load();
    } catch (error) {
      showToast("删除快照失败：" + getNativeErrorMessage(error), { type: "error" });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <MobileSheet open title="历史版本" bodyClassName="mb-list" onClose={onClose}>
        {loading && <EmptyState inset>加载中…</EmptyState>}
        {!loading && loadError && <EmptyState inset role="alert">读取历史版本失败：{loadError}</EmptyState>}
        {!loading && !loadError && list.length === 0 && <EmptyState inset>暂无历史快照</EmptyState>}
        {!loading && !loadError && list.map((item) => (
          <div key={item.id} className="mb-row" onClick={() => void openPreview(item)} title="点击预览快照" {...rowActivationProps(() => void openPreview(item))}>
            <span className="mb-row__title">{new Date(item.createdAt).toLocaleString("zh-CN")}</span>
            <span className="mb-row__meta">{(item.size / 1024).toFixed(1)} KB</span>
            <button className="mb-iconbtn mb-row__action" disabled={busyId !== null} onClick={(event) => { event.stopPropagation(); void restore(item.id); }} aria-label="恢复此版本" title="恢复此版本"><RotateCcw size={16} /></button>
            <button className="mb-iconbtn mb-row__action" disabled={busyId !== null} onClick={(event) => { event.stopPropagation(); void remove(item.id); }} aria-label="删除快照" title="删除快照"><X size={16} /></button>
          </div>
        ))}
      </MobileSheet>
      {preview && (
        <MobileSheet open title="历史版本预览" bodyClassName="mb-list" onClose={() => setPreview(null)}>
          <div className="mb-row">
            <span className="mb-row__title">{new Date(preview.createdAt).toLocaleString("zh-CN")}</span>
            <button type="button" className="mb-btn mb-btn--secondary mb-btn--compact" disabled={busyId !== null} onClick={() => void restore(preview.id)}>恢复</button>
          </div>
          <LakeEditor
            noteId={noteId}
            content={preview.body}
            mode="viewer"
            interaction="preview"
            hostClassName="mb-kernel-host"
            tocEnabled={false}
            onChange={() => undefined}
            prefs={{ fontSize: LAKE_PREVIEW_FONT_SIZE, showToolbar: false, disableVirtualRendering: true, disableNativeToc: true }}
          />
        </MobileSheet>
      )}
    </>
  );
}
