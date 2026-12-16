import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { addQuickNoteTagId, normalizeQuickNoteTag, removeQuickNoteTagId, type QuickNoteTagSummary } from "../../core/quickNoteTags";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { MobileSheet } from "../ui/MobileSheet";
import { SheetFooter } from "../ui/SheetFooter";
import { TagChoiceChips } from "../ui/TagChoiceChips";

export interface MobileQuickNoteTagSheetProps {
  open: boolean;
  options: readonly QuickNoteTagSummary[];
  selected: readonly string[];
  onSave: (tagIds: string[]) => void | Promise<void>;
  onCreate: (name: string) => Promise<string>;
  onClose: () => void;
}

export function MobileQuickNoteTagSheet({ open, options, selected, onSave, onCreate, onClose }: MobileQuickNoteTagSheetProps) {
  const [picked, setPicked] = useState<string[]>([]);
  const [createdOptions, setCreatedOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  useEffect(() => {
    if (!open) return;
    setPicked([...selectedRef.current]);
    setCreatedOptions([]);
    setQuery("");
    setError(null);
    setSearchOpen(false);
  }, [open]);

  const allOptions = [...options, ...createdOptions.filter((created) => !options.some((option) => option.id === created.id))];
  let candidate = "";
  let candidateError = "";
  if (query.trim()) {
    try { candidate = normalizeQuickNoteTag(query); }
    catch (reason) { candidateError = getNativeErrorMessage(reason); }
  }
  const existing = allOptions.find((option) => option.name === candidate);
  const toggle = (id: string): void => {
    setPicked((current) => current.includes(id) ? removeQuickNoteTagId(current, id) : addQuickNoteTagId(current, id));
  };

  const selectOrCreate = async (): Promise<void> => {
    if (!candidate || candidateError || busy) return;
    if (existing) {
      setPicked((current) => addQuickNoteTagId(current, existing.id));
      setQuery("");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const id = await onCreate(candidate);
      setCreatedOptions((current) => [...current, { id, name: candidate }]);
      setPicked((current) => addQuickNoteTagId(current, id));
      setQuery("");
    } catch (reason) {
      setError(getNativeErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const save = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(picked);
      onClose();
    } catch (reason) {
      setError(getNativeErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <MobileSheet open={open} title="添加标签" onClose={() => { if (!busy) onClose(); }}
      className="qn-tag-sheet" bodyClassName="qn-tag-sheet__body mb-sheet__body--form"
      footer={<SheetFooter
        cancel={{ label: "取消", disabled: busy, onClick: onClose }}
        confirm={{ label: "完成", busy, onClick: () => void save() }}
      />}
    >
      {!searchOpen && (
        <button type="button" className="qn-tag-sheet__search-toggle"
          onClick={() => { setSearchOpen(true); window.setTimeout(() => inputRef.current?.focus(), 80); }}>
          <ChevronDown size={16} /><span>搜索或新建标签</span>
        </button>
      )}
      {searchOpen && (
        <div className="qn-tag-sheet__input-row">
          <span className="mb-input qn-tag-sheet__input">
            <input ref={inputRef} value={query} aria-label="标签名" placeholder="输入标签名..."
              onChange={(event) => { setQuery(event.target.value); setError(null); }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                void selectOrCreate();
              }} />
          </span>
          <button type="button" disabled={!candidate || !!candidateError || busy || (!!existing && picked.includes(existing.id))}
            onClick={() => void selectOrCreate()}>{existing ? "选中" : "新建"}</button>
        </div>
      )}
      {(candidateError || error) && <div className="qn-tag-sheet__error" role="alert">{error || candidateError}</div>}
      <TagChoiceChips options={allOptions} selected={picked} query={query} disabled={busy} onToggle={toggle} />
    </MobileSheet>
  );
}
