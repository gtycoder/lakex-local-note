import { useEffect, useRef } from "react";
import { Check, Tag, Pencil, MoreHorizontal, Pin } from "lucide-react";
import { useAnchoredMenu } from "../../hooks/useAnchoredMenu";
import type { QuickNoteDocument, QuickNoteImage } from "../../lib/types";
import { isQuickNoteImageMime } from "../../core/quickNoteModel";
import { formatListTime } from "../../core/dateFormat";
import { QuickNotePreview } from "../../features/quickNotes/QuickNotePreview";
import { openImagePreview } from "../../features/editor/imagePreview";

export function QuickNoteCard({ item, onNeedDetail, revealed, deletePending, selecting, checked, pinned, onTogglePin, onToggleSelect, onEdit, onDelete, onConvert, onHistory, onCopyText, onAddTag, onFilterTag, onToggleTask, bodySnippet = null }: {
  item: QuickNoteDocument; onNeedDetail(): void; revealed: boolean; deletePending: boolean; selecting: boolean; checked: boolean;
  /** 本机置顶：卡片 ⋯ 提供入口，已置顶的卡片常显 12px 图钉标记（Q4）。 */
  pinned: boolean; onTogglePin(): void;
  onToggleSelect(): void; onEdit(): void; onDelete(): void; onConvert(): void; onHistory(): void; onCopyText(): void;
  onAddTag(anchor: HTMLElement): void; onFilterTag(name: string): void;
  onToggleTask(checkboxIndex: number, checked: boolean): void;
  /** Q6b：正文搜索命中摘要（buildSnippet 产物：已 HTML 转义、仅含 <mark>）；null = 非正文命中/未搜索。 */
  bodySnippet?: string | null;
}) {
  const cardRef = useRef<HTMLElement | null>(null);
  const moreMenu = useAnchoredMenu({ gap: 6, margin: 6, align: "end" });
  const needDetailRef = useRef(onNeedDetail);
  needDetailRef.current = onNeedDetail;
  /**
   * DT-05：卡片进入视口（含 200px 缓冲）时才按 id 读回完整正文/资源。
   * 列表由QuickNotesVirtualList窗口化；进入缓冲视口时才读正文，保留编辑/菜单锚点不额外读取屏外正文。
   */
  useEffect(() => {
    const host = cardRef.current;
    if (!host) return;
    if (typeof IntersectionObserver === "undefined") { needDetailRef.current(); return; }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      needDetailRef.current();
    }, { rootMargin: "200px" });
    observer.observe(host);
    return () => observer.disconnect();
    // contentHash 变化 = 列表投影已更新且详情缓存被失效（同步/他端改动）⇒ 重新观察并读回新正文。
  }, [item.id, item.contentHash]);
  /** 资源清单（带 url）：预览里的媒体卡按文件名到这里取真实资源。 */
  const assets = item.content.images.filter((asset): asset is QuickNoteImage & { url: string } => Boolean(asset.url));
  const imagesOnly = assets.filter((asset) => isQuickNoteImageMime(asset.mimeType));
  // 仿语雀：时间戳在卡片顶部（"更新于 08-04 14:16"），正文/图片在下
  const stamp = formatListTime(new Date(item.updatedAt || item.createdAt), new Date(), true);
  return <>
    <article
    ref={cardRef}
    data-quick-note-id={item.id}
    className={`quick-note-entry${item.isConflict ? " conflict" : ""}${selecting ? " selecting" : ""}${checked ? " is-checked" : ""}${revealed ? " is-revealed" : ""}`}
    onDoubleClick={selecting ? undefined : onEdit}
    onClick={selecting ? onToggleSelect : undefined}
  >
    {/* 勾选框常驻（左侧固定槽位）：默认 hover 才显形，点多选模式后常显 */}
    <button
      className={"ln-check quick-note-select" + (checked ? " is-on" : "")}
      role="checkbox" aria-checked={checked} aria-label={checked ? "取消选择" : "选择这条小记"}
      onClick={(event) => { event.stopPropagation(); onToggleSelect(); }}
    >{checked && <Check size={13} />}</button>
    <header><time dateTime={item.updatedAt || item.createdAt}>更新于 {stamp}</time>{pinned && <span className="quick-note-pin" role="img" aria-label="已置顶" title="已置顶（仅本机）"><Pin size={12} /></span>}{item.isConflict && <span className="badge badge--warn quick-note-conflict">同步冲突副本</span>}<div className="quick-note-card-actions"><button className="ln-iconbtn ln-iconbtn--compact" onClick={(event) => { event.stopPropagation(); onAddTag(event.currentTarget); }} aria-label="添加标签" title="添加标签"><Tag size={15} /></button><button className="ln-iconbtn ln-iconbtn--compact" onClick={onEdit} aria-label="编辑小记" title="编辑小记"><Pencil size={15} /></button><button className="ln-iconbtn ln-iconbtn--compact" {...moreMenu.anchorProps(null, { stopPropagation: true })} aria-label="更多小记操作" title="更多操作"><MoreHorizontal size={15} /></button></div></header>
    {/* Q6b：正文命中摘要（可解释「为什么这条命中」）；buildSnippet 全量转义、只含 <mark>（同 SearchPanel / W-10）。 */}
    {bodySnippet && <div className="quick-note-card-snippet" dangerouslySetInnerHTML={{ __html: bodySnippet }} />}
    {/* 卡片预览 = 自研只读渲染（零内核实例）：白名单块按真实结构显示（列表/待办/引用/标题/行内格式），
        媒体卡按正文顺序就地渲染；白名单外的块显示占位。解析不出内容时回落到纯文本镜像。 */}
    <QuickNotePreview
      body={item.content.body}
      noteId={item.id}
      assets={assets}
      fallbackText={item.content.text}
      // 桌面小记卡直接用正文里的原始 URL（没有移动端 ?w=1024 显示档）⇒ 放大即原图，不需要 originalSrc。
      onImageClick={(image) => openImagePreview(imagesOnly.map((it) => ({ src: it.url })), imagesOnly.findIndex((it) => it.id === image.id))}
      onToggleTask={onToggleTask}
    />
    {item.content.tagIds.length > 0 && (
      <div className="quick-note-card-tags">
        {item.content.tagIds.map((tagId, index) => {
          const name = item.content.tags[index];
          if (!name) return null;
          return (
            <button type="button" className="ln-chip ln-chip--strong" key={tagId} onClick={(event) => { event.stopPropagation(); onFilterTag(tagId); }} title={`筛选标签：${name}`}>
              <span className="ln-ellipsis">{name}</span>
            </button>
          );
        })}
      </div>
    )}
    </article>
    {moreMenu.menu(<>
      <button className="ln-menu__item" role="menuitem" onClick={() => { moreMenu.close(); onTogglePin(); }}>{pinned ? "取消置顶" : "置顶"}</button>
      <button className="ln-menu__item" role="menuitem" onClick={() => { moreMenu.close(); onCopyText(); }}>复制文本</button>
      <button className="ln-menu__item" role="menuitem" onClick={() => { moreMenu.close(); onConvert(); }}>转为正式笔记</button>
    <button className="ln-menu__item" role="menuitem" onClick={() => { moreMenu.close(); onHistory(); }}>历史版本</button>
    <button className="ln-menu__item ln-menu__item--danger" role="menuitem" disabled={deletePending} onClick={() => { moreMenu.close(); onDelete(); }}>删除小记</button>
  </>, "quick-note-row-menu")}
  </>;
}
