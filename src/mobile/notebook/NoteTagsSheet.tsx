/**
 * 目录行「标签…」的文档标签选择弹层（261105 晚，用户验收反馈；261106 文案统一为「标签」）。
 *
 * 语义：多选/取消 + 新建标签；保存调用 bridge.setNoteTags（单库写 tag_links(kind='note') + bump 关系版本，
 * 与桌面 set_note_tags 同语义）。**不写正文**（关系独立于正文 hash）。
 * 只给**文档行**用（分组/笔记本没有标签）；目录名称/顺序来自 bridge.listQuickNoteTags（设备本地视图）。
 * 版式复用移动端标签面板既有类名（.qn-tag-sheet__*），不新增 CSS。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { QuickNoteTag } from "../../core/quickNoteTags";
import { normalizeQuickNoteTag } from "../../core/quickNoteTags";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { bridge } from "../bridge";
import { MobileSheet } from "../ui/MobileSheet";
import { SheetFooter } from "../ui/SheetFooter";
import { TagChoiceChips } from "../ui/TagChoiceChips";
import { EmptyState } from "../ui/EmptyState";
import { showToast } from "../ui/toastBus";
import type { NotebookTreeItem } from "./useNotebookTreeData";

export interface NoteTagsSheetProps {
  open: boolean;
  /** 目标文档；null = 不打开（overlay 载荷）。 */
  note: NotebookTreeItem | null;
  onClose: () => void;
}

export function NoteTagsSheet({ open, note, onClose }: NoteTagsSheetProps) {
  const [options, setOptions] = useState<QuickNoteTag[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const aliveRef = useRef(false);
  useEffect(() => () => { aliveRef.current = false; }, []);

  const noteId = note?.id ?? null;
  useEffect(() => {
    if (!open || !noteId) return;
    aliveRef.current = true;
    let cancelled = false;
    setOptions(null);
    setSelected([]);
    setQuery("");
    setError(null);
    void Promise.all([bridge.listQuickNoteTags(), bridge.listNoteTagLinks()])
      .then(([directory, links]) => {
        if (cancelled) return;
        setOptions(directory);
        setSelected(links[noteId] ?? []);
      })
      .catch((reason) => { if (!cancelled) setError(getNativeErrorMessage(reason)); });
    return () => { cancelled = true; aliveRef.current = false; };
  }, [open, noteId]);

  const toggle = useCallback((tagId: string): void => {
    setSelected((current) => (current.includes(tagId) ? current.filter((id) => id !== tagId) : [tagId, ...current]));
  }, []);

  const createAndSelect = useCallback(async (): Promise<void> => {
    let name = "";
    try { name = normalizeQuickNoteTag(query); } catch (reason) { setError(reason instanceof Error ? reason.message : "标签名无效"); return; }
    setBusy(true);
    setError(null);
    try {
      const created = await bridge.createQuickNoteTag(name);
      if (!aliveRef.current) return;
      setOptions((current) => [created, ...(current ?? []).filter((tag) => tag.id !== created.id)]);
      setSelected((current) => [created.id, ...current.filter((id) => id !== created.id)]);
      setQuery("");
    } catch (reason) {
      if (aliveRef.current) setError(getNativeErrorMessage(reason));
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }, [query]);

  const save = useCallback(async (): Promise<void> => {
    if (!noteId) return;
    setBusy(true);
    setError(null);
    try {
      await bridge.setNoteTags(noteId, selected);
      showToast("已保存标签");
      onClose();
    } catch (reason) {
      if (aliveRef.current) {
        const message = getNativeErrorMessage(reason);
        setError(message);
        showToast("保存标签失败：" + message, { type: "error" });
      }
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }, [noteId, selected, onClose]);

  let candidate = "";
  try { candidate = query.trim() ? normalizeQuickNoteTag(query) : ""; } catch { candidate = ""; }
  const exactExists = !!candidate && (options ?? []).some((option) => option.name === candidate);

  return (
    <MobileSheet
      open={open}
      title={note?.title ? "标签：" + note.title : "标签"}
      titleClassName="mb-ellipsis"
      onClose={() => { if (!busy) onClose(); }}
      className="qn-tag-sheet"
      bodyClassName="qn-tag-sheet__body mb-sheet__body--form"

      footer={<SheetFooter
        cancel={{ label: "取消", disabled: busy, onClick: onClose }}
        confirm={{ label: "保存", disabled: options === null, busy, busyLabel: "保存中…", onClick: () => void save() }}
      />}
    >
      {error && <div className="qn-tag-sheet__error" role="alert">{error}</div>}
      <div className="qn-tag-sheet__input-row">
        <span className="mb-input qn-tag-sheet__input">
          <input
            value={query}
            aria-label="标签名"
            placeholder="输入标签名可筛选或新建…"
            onChange={(event) => { setQuery(event.target.value); setError(null); }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing || !candidate || exactExists || busy || !options) return;
              event.preventDefault();
              void createAndSelect();
            }}
          />
        </span>
        <button type="button" disabled={!options || !candidate || exactExists || busy} onClick={() => void createAndSelect()}>
          {candidate && !exactExists ? "新建并选中" : "新建"}
        </button>
      </div>
      <div className="qn-tag-sheet__section"><span>选择标签（已选 {selected.length}）</span></div>
      {options === null && !error && <EmptyState inset role="status">读取中…</EmptyState>}
      {options && <TagChoiceChips options={options} selected={selected} query={query} disabled={busy} onToggle={toggle} />}
    </MobileSheet>
  );
}
