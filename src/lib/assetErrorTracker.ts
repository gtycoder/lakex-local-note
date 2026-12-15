/**
 * 首拉/续拉期间「还没下到的本地图片」记录（261215）。
 *
 * 桌面内核自身显示 .ne-image-error 占位；附件到位后，已打开的 tab 内容 hash 没变，
 * 同步收尾的 digest 判定会跳过重载 ⇒ 占位会一直停在那里。这里只记录【哪些文档的本地资产图片加载失败】，
 * 同步 done 时交给 useSyncProgress 精准强制重载这些 clean tab（最多重建一次内核），不广撒网。
 */
import { parseLocalAssetUrl } from "../core/assetUrl";

const missingNoteIds = new Set<string>();

/** App 级安装：捕获阶段监听 img error（不阻止内核自身占位）。 */
export function installAssetErrorTracker(target: Document = document): () => void {
  const onError = (event: Event): void => {
    const el = event.target as Element | null;
    if (!el || el.tagName !== "IMG") return;
    const ref = parseLocalAssetUrl(el.getAttribute("src") ?? "");
    if (ref && ref.space === "note" && !ref.staging) missingNoteIds.add(ref.noteId);
  };
  target.addEventListener("error", onError, true);
  return () => target.removeEventListener("error", onError, true);
}

/** 取走本轮记录（同步 done 时调用；返回集合同时清空，避免下次同步无谓重载）。 */
export function takeNotesWithMissingImages(): Set<string> {
  const out = new Set(missingNoteIds);
  missingNoteIds.clear();
  return out;
}
