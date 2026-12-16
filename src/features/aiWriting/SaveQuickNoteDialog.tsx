/**
 * 「保存到小记」弹窗：**浮动窗（可拖动/8 向缩放，尺寸本地记忆）** + ln-* 原语。
 * 正文使用与对话相同的 Markdown 预览。
 */
import { useRef } from "react";
import { X } from "lucide-react";
import { Dialog } from "../../components/ui/Overlay";
import { DialogResizeHandles } from "../../components/ui/DialogResizeHandles";
import { useFloatingDialog } from "../../components/hooks/useFloatingDialog";
import { MarkdownView } from "../../components/ui/markdown/MarkdownView";
export interface SaveQuickNoteDialogProps {
  open: boolean;
  content: string;
  busy: boolean;
  error: string | null;
  onConfirm: (text: string) => void;
  onClose: () => void;
}

export function SaveQuickNoteDialog({ open, content, busy, error, onConfirm, onClose }: SaveQuickNoteDialogProps) {
  const floating = useFloatingDialog({ id: "aiw-save-quicknote", initialSize: { w: 860, h: 620 }, minSize: { w: 560, h: 420 } });
  /** 首焦点 = 主操作（正文改成只读渲染后没有输入框可聚焦）。 */
  const confirmRef = useRef<HTMLButtonElement>(null);
  const canSave = content.trim().length > 0 && !busy;
  return (
    <Dialog
      open={open}
      onDismiss={onClose}
      label="保存到小记"
      surfaceRef={floating.panelRef}
      surfaceClassName="floating-dialog aiw-quicknote"
      style={floating.panelStyle}
      initialFocus={confirmRef}
    >
      <div className="ln-dialog__head floating-dialog-header" onPointerDown={floating.startDrag}>
        <span className="ln-dialog__title">保存到小记</span>
        <button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="关闭" onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="ln-dialog__body">
        <div className="aiw-quicknote__body">
          <div className="aiw-quicknote__preview" role="document" aria-label="小记预览">
            <MarkdownView source={content} />
          </div>
          {error && <p className="aiw-quicknote__error" role="alert">{error}</p>}
        </div>
      </div>
      <div className="ln-dialog__actions">
        <button type="button" className="ln-btn ln-btn--ghost" onClick={onClose}>{busy ? "取消保存" : "关闭"}</button>
        <button ref={confirmRef} type="button" className="ln-btn ln-btn--primary" disabled={!canSave} onClick={() => onConfirm(content)}>
          {busy ? "保存中…" : "小记一下"}
        </button>
      </div>
      <DialogResizeHandles onResize={floating.startResize} />
    </Dialog>
  );
}