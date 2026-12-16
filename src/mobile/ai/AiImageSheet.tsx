import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { bridge } from "../bridge";
import { useKeyboardStableSheet } from "../hooks/useKeyboardStableSheet";
import { toastActionError } from "../lib/actionError";
import { pushBackHandler } from "../ui/backStack";
import { EmptyState } from "../ui/EmptyState";
import { useSwipeToClose } from "../ui/useSwipeToClose";
import { localAssetDisplaySrc } from "../../lib/assetPort";
import { AI_IMAGES_MAX, type AiPendingImage } from "./aiImages";
import { loadVisibleImageRequests } from "./visibleImageRequests";

interface DocRef { id: string; title: string }
interface AssetItem { filename: string; thumbnail: string }

export interface AiImageSheetProps {
  open: boolean;
  used: number;
  selectedAssets: ReadonlySet<string>;
  onConfirm: (images: AiPendingImage[]) => void;
  onClose: () => void;
}

export function AiImageSheet({ open, used, selectedAssets, onConfirm, onClose }: AiImageSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [docs, setDocs] = useState<DocRef[]>([]);
  const [doc, setDoc] = useState<DocRef>();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<AssetItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useSwipeToClose(sheetRef, onClose, open);
  useKeyboardStableSheet(sheetRef, open);

  useEffect(() => {
    if (!open) {
      setDoc(undefined);
      setQuery("");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    void bridge.getHomeSnapshot().then(({ notes }) => {
      if (!cancelled) setDocs(notes.filter((note) => !note.isPurged).map(({ id, title }) => ({ id, title })));
    }).catch((reason) => {
      if (cancelled) return;
      setError("无法读取文档列表");
      toastActionError("读取文档列表", reason);
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open]);

  useEffect(() => {
    if (!open || !doc) return;
    let cancelled = false;
    setError("");
    setLoading(true);
    setItems([]);
    setSelected(new Set());
    void bridge.aiListNoteImages(doc.id).then((assets) => {
      if (!cancelled) setItems(assets.map(({ filename }) => ({ filename, thumbnail: localAssetDisplaySrc(doc.id, filename, 256) })));
    }).catch((reason) => {
      if (cancelled) return;
      setError("无法读取该文档的附件");
      toastActionError("读取附件", reason);
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, doc]);

  useEffect(() => {
    if (!open) return;
    return pushBackHandler(() => {
      if (doc) {
        setError("");
        setLoading(false);
        setDoc(undefined);
      } else onClose();
      return true;
    });
  }, [open, doc, onClose]);

  useEffect(() => {
    const root = scrollRef.current;
    if (open && root && items.length) return loadVisibleImageRequests(root);
  }, [open, items]);

  if (!open) return null;
  const limit = Math.max(0, AI_IMAGES_MAX - used);
  const keyword = query.trim().toLocaleLowerCase();
  const shownDocs = docs.filter(({ title }) => title.toLocaleLowerCase().includes(keyword));
  return (
    <>
      <div className="mb-scrim" data-prevent-swipe onClick={onClose} aria-hidden="true" />
      <div ref={sheetRef} className="mb-sheet ai-sheet" role="dialog" aria-modal="true" aria-label="文档附件" data-prevent-swipe>
        <div className="mb-sheet__head mb-glass mb-glass--bar" data-mb-topbar data-edge="sheet">
          {doc && <button type="button" className="mb-iconbtn" aria-label="返回文档列表" onClick={() => {
            setError("");
            setLoading(false);
            setDoc(undefined);
          }}><ArrowLeft size={18} /></button>}
          <span className="mb-sheet__title mb-ellipsis">{doc ? doc.title : "选择文档附件"}</span>
          <button type="button" className="mb-btn mb-btn--ghost mb-btn--sm" onClick={onClose}>取消</button>
        </div>
        {!doc && <div className="ai-sheet__search">
          <label className="mb-input ai-sheet__input">
            <input className="mb-input__field" aria-label="搜索附件来源文档" placeholder="搜索文档…" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
        </div>}
        <div className="mb-sheet__body" ref={scrollRef}>
          {loading ? <EmptyState inset>读取中…</EmptyState> : error ? <EmptyState inset>{error}</EmptyState> : doc ? (
            items.length ? <div className="ai-img-group"><div className="ai-img-grid">
              {items.map(({ filename, thumbnail }) => {
                const on = selected.has(filename);
                const alreadyAdded = selectedAssets.has(doc.id + "/" + filename);
                return <button key={filename} type="button" className={"ai-img-cell" + (on || alreadyAdded ? " is-on" : "")}
                  aria-pressed={on || alreadyAdded} aria-label={filename} disabled={alreadyAdded || (!on && selected.size >= limit)}
                  onClick={() => setSelected((previous) => {
                    const next = new Set(previous);
                    if (next.has(filename)) next.delete(filename);
                    else if (next.size < limit) next.add(filename);
                    return next;
                  })}>
                  <img data-preview-src={thumbnail} decoding="async" alt="" />
                </button>;
              })}
            </div></div> : <EmptyState inset>这个文档没有可用的图片附件</EmptyState>
          ) : shownDocs.length ? shownDocs.map((item) => (
            <button key={item.id} type="button" className="mb-row" onClick={() => { setLoading(true); setDoc(item); }}>
              <span className="mb-row__main"><span className="mb-row__title">{item.title}</span></span>
            </button>
          )) : <EmptyState inset>没有匹配的文档</EmptyState>}
        </div>
        {doc && <div className="mb-sheet__foot">
          <span className="ai-budget">本轮已选 {used + selected.size} / {AI_IMAGES_MAX} 个附件</span>
          <button type="button" className="mb-btn mb-btn--primary" disabled={loading || selected.size === 0}
            onClick={() => onConfirm(items.filter(({ filename }) => selected.has(filename)).map(({ filename, thumbnail }) => ({
              id: crypto.randomUUID(), kind: "asset", noteId: doc.id, filename, title: doc.title, dataUrl: thumbnail,
            })))}>添加</button>
        </div>}
      </div>
    </>
  );
}
