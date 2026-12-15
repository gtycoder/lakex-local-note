const PREVIEW_CONCURRENCY = 3;

/** 小图在进入滚动视口时才交给 WebView，离开后撤销尚未发出的请求。 */
export function loadVisibleImageRequests(root: HTMLElement): () => void {
  const images = [...root.querySelectorAll<HTMLImageElement>("img[data-preview-src]")];
  const queued = new Set<HTMLImageElement>();
  const active = new Set<HTMLImageElement>();
  let disposed = false;

  function pump() {
    for (const img of queued) {
      if (disposed || active.size >= PREVIEW_CONCURRENCY) break;
      queued.delete(img);
      const url = img.dataset.previewSrc;
      if (!url || img.hasAttribute("src")) continue;
      active.add(img);
      img.src = url;
    }
  }

  const finish = (event: Event) => {
    const img = event.currentTarget as HTMLImageElement;
    if (!active.delete(img)) return;
    if (event.type === "error") img.removeAttribute("src");
    pump();
  };
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const img = (entry.target as HTMLElement).querySelector<HTMLImageElement>("img[data-preview-src]");
      if (!img) continue;
      if (entry.isIntersecting && !active.has(img) && !img.hasAttribute("src")) queued.add(img);
      else queued.delete(img);
    }
    pump();
  }, { root, rootMargin: "100px 0px" });

  for (const img of images) {
    img.addEventListener("load", finish);
    img.addEventListener("error", finish);
    if (img.parentElement) observer.observe(img.parentElement);
  }
  return () => {
    disposed = true;
    observer.disconnect();
    queued.clear();
    for (const img of images) {
      img.removeEventListener("load", finish);
      img.removeEventListener("error", finish);
      img.removeAttribute("src");
    }
    active.clear();
  };
}
