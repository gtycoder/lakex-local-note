// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachImagePreviewClick, closeImagePreview, subscribeImagePreview, type ImagePreviewState } from "./imagePreview";

/**
 * 261112 回归：文档图片预览的**画廊列表必须来自正文**，不是 DOM。
 *
 * 现场：107 张图的文档，桌面双击图片后预览显示「1 / 8」——只能说站视口内那几张。
 * 根因：桌面文档编辑器 = `EditorTab`（自己 createLakeDocument，不走 `LakeEditor` 组件），
 * 它调 `attachImagePreviewClick(host)` 时**没传 resolver** ⇒ 走 DOM 收集；而编辑态开了虚拟渲染 +
 * 卡片懒加载，DOM 里只有视口附近的图。（`LakeEditor` 那里早就有 resolver，所以只有桌面文档踩到；
 * 旧护栏读的也是 LakeEditor.tsx，故一直没抓到 —— 见下方 source 断言。）
 */

// jsdom 环境里 import.meta.url 不是 file: 协议（vite 注入 http 地址）⇒ 用仓库根拼绝对路径读源码。
const readSrc = (rel: string) => readFileSync(path.resolve(process.cwd(), rel), "utf8");
// 读取面 = 三宿主全量（AGENTS §4 记录过「历史护栏只测 LakeEditor 漏 EditorTab」的同型事故：别只测一个宿主）
const EDITOR_TAB_SRC = readSrc("src/features/editor/EditorTab.tsx");
const LAKE_EDITOR_SRC = readSrc("src/features/editor/LakeEditor.tsx");
const NOTE_EDITOR_SRC = readSrc("src/features/quickNotes/QuickNoteEditor.tsx");
const HOST_SURFACE_SRC = readSrc("src/features/editor/editorHostSurface.ts");

let host: HTMLDivElement | null = null;
let detach: (() => void) | null = null;
let unsubscribe: (() => void) | null = null;
let state: ImagePreviewState | null = null;

function mountHost(srcs: string[]): HTMLDivElement {
  host = document.createElement("div");
  for (const src of srcs) {
    const img = document.createElement("img");
    img.className = "ne-image";
    img.src = src;
    host.append(img);
  }
  document.body.append(host);
  state = null;
  unsubscribe = subscribeImagePreview((next) => { state = next; });
  return host;
}

const doubleClick = (img: Element) => {
  img.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
};
/** pointerdown/pointermove：jsdom 没有 PointerEvent 构造器，用带坐标的 MouseEvent 顶 —— 判据只读 target/clientX/clientY */
const pointer = (type: string, clientX: number, clientY: number) =>
  new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });

afterEach(() => {
  detach?.();
  unsubscribe?.();
  host?.remove();
  closeImagePreview();
  detach = null;
  unsubscribe = null;
  host = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("文档图片预览：画廊列表来自正文（261112）", () => {
  it("三宿主都经共享挂载器取正文 resolver + tick 预览；不许裸调用（DOM 收集）", () => {
    // 261224 D-03：resolver 已从三处各写一遍收进 editorHostSurface，test 改盯唯一实现 + 各宿主 getDocument。
    expect(HOST_SURFACE_SRC).toContain("attachImagePreviewClick(host");
    expect(HOST_SURFACE_SRC).toContain("extractImagesFromContent(live)");
    expect(HOST_SURFACE_SRC).toContain("getDocument?.()");
    expect(HOST_SURFACE_SRC).toContain("{ tap: tapToPreview }");
    // EditorTab：必须传 live getDocument（含未保存的新图），缺省/失败回 DOM 约定在共享器。
    expect(EDITOR_TAB_SRC).toContain("attachEditorHostSurface");
    expect(EDITOR_TAB_SRC).toContain('editorRef.current?.getDocument("text/lake") ?? null');
    expect(EDITOR_TAB_SRC).not.toContain("attachImagePreviewClick(host");
    // LakeEditor：latestDocumentRef resolver + tapToPreview 移动端判据
    expect(LAKE_EDITOR_SRC).toContain("getDocument: () => latestDocumentRef.current");
    expect(LAKE_EDITOR_SRC).toContain("tapToPreview: !isDesktop()");
    expect(LAKE_EDITOR_SRC).not.toContain("attachImagePreviewClick(host");
    // QuickNoteEditor：同共享器 + live editor getDocument
    expect(NOTE_EDITOR_SRC).toContain("attachEditorHostSurface");
    expect(NOTE_EDITOR_SRC).toContain('editor.getDocument("text/lake")');
    expect(NOTE_EDITOR_SRC).toContain("tapToPreview: !isDesktop()");
    expect(NOTE_EDITOR_SRC).not.toContain("attachImagePreviewClick(host");
    // 移动端小记卡片：单击看大图、双击进编辑（首页卡片 + 标签详情都接上了，仍是相同交互口径）
    const homeSrc = readSrc("src/mobile/home/QuickNoteCard.tsx");   // M-06①：小记卡（含图片点按）已从 HomePage 尾部拆出
    const tagSrc = readSrc("src/mobile/tags/TagQuickNotePreview.tsx");
    expect(homeSrc).toContain("onImageClick={handleImageTap}");
    expect(homeSrc).toContain("openImagePreview(shots.map");
    expect(homeSrc).toMatch(/if \(doubleTap\) \{[\s\S]{0,220}onEdit\(cardRef\.current\)/);
    expect(homeSrc).toMatch(/className="qn-card__img"[\s\S]{0,400}handleImageTap\(\{ filename: note\.firstImage \?\? undefined \}\)/);
    expect(homeSrc).toMatch(/if \(suppressTap\.current\) \{ suppressTap\.current = false; return; \}/);
    expect(homeSrc).toMatch(/if \(selecting\) \{ onToggleSelect\(\); return; \}/);
    expect(tagSrc).toContain("openImagePreview(shots.map");
  });
  it("resolver 给全量 ⇒ 条数 = 正文条数，索引按 DOM 子序列对齐（同一张图出现两次也不跳错）", () => {
    const h = mountHost(["https://ex.com/a.png", "https://ex.com/b.png", "https://ex.com/c.png"]);
    const all = ["https://ex.com/a.png", "https://ex.com/b.png", "https://ex.com/c.png", "https://ex.com/d.png", "https://ex.com/e.png"].map((src) => ({ src }));
    detach = attachImagePreviewClick(h, () => all);
    doubleClick(h.querySelectorAll("img.ne-image")[1]);
    expect(state?.images.length).toBe(5);
    expect(state?.index).toBe(1);
    expect(state?.images[1].src).toBe("https://ex.com/b.png");
  });

  it("resolver 返回空（实例不可读/未就绪）⇒ 按既有约定回退 DOM 收集，至少当前这张能看", () => {
    const h = mountHost(["https://ex.com/a.png", "https://ex.com/b.png"]);
    detach = attachImagePreviewClick(h, () => []);
    doubleClick(h.querySelectorAll("img.ne-image")[1]);
    expect(state?.images.length).toBe(2);
    expect(state?.index).toBe(1);
  });

  it("tap 模式（移动端）：按下后一个判定窗开预览（点击看图片；判据在 pointerdown，不等 WebView 的 click）", async () => {
    vi.useFakeTimers();
    const h = mountHost(["https://ex.com/a.png", "https://ex.com/b.png"]);
    const all = ["https://ex.com/a.png", "https://ex.com/b.png", "https://ex.com/c.png"].map((src) => ({ src }));
    detach = attachImagePreviewClick(h, () => all, { tap: true });
    const img = h.querySelectorAll("img.ne-image")[1];
    act(() => { img.dispatchEvent(pointer("pointerdown", 10, 10)); });
    expect(state).toBeNull(); // 判定窗内先不开（等第二击）
    act(() => { vi.advanceTimersByTime(350); });
    expect(state?.images.length).toBe(3);
    expect(state?.index).toBe(1);
    vi.useRealTimers();
  });

  it("tap 模式：窗口内同一位置再按下 = 双击 ⇒ 取消预览（双击编辑，交给宿主/内核）", async () => {
    vi.useFakeTimers();
    const h = mountHost(["https://ex.com/a.png"]);
    detach = attachImagePreviewClick(h, () => [{ src: "https://ex.com/a.png" }], { tap: true });
    const img = h.querySelector("img.ne-image")!;
    act(() => { img.dispatchEvent(pointer("pointerdown", 10, 10)); });
    act(() => { img.dispatchEvent(pointer("pointerdown", 11, 12)); });
    act(() => { vi.advanceTimersByTime(350); });
    expect(state).toBeNull();
    vi.useRealTimers();
  });

  it("tap 模式：第一击后内核换掉图片元素（同位置同图）仍按双击处理（261112 设备实测：写作卡双击弹图）", async () => {
    vi.useFakeTimers();
    const h = mountHost(["https://ex.com/a.png"]);
    detach = attachImagePreviewClick(h, () => [{ src: "https://ex.com/a.png" }], { tap: true });
    const first = h.querySelector("img.ne-image")!;
    act(() => { first.dispatchEvent(pointer("pointerdown", 10, 10)); });
    // 内核在第一次点按后会重渲染图片卡（选中态）：用新元素替换旧元素
    const clone = document.createElement("img");
    clone.className = "ne-image";
    clone.src = "https://ex.com/a.png";
    first.replaceWith(clone);
    act(() => { clone.dispatchEvent(pointer("pointerdown", 10, 11)); });
    act(() => { vi.advanceTimersByTime(350); });
    expect(state).toBeNull();
    vi.useRealTimers();
  });

  it("tap 模式：按下后手指移动（滚动/拖拽）⇒ 取消单击预览", async () => {
    vi.useFakeTimers();
    const h = mountHost(["https://ex.com/a.png"]);
    detach = attachImagePreviewClick(h, () => [{ src: "https://ex.com/a.png" }], { tap: true });
    const img = h.querySelector("img.ne-image")!;
    act(() => { img.dispatchEvent(pointer("pointerdown", 10, 10)); });
    act(() => { img.dispatchEvent(pointer("pointermove", 10, 60)); });
    act(() => { vi.advanceTimersByTime(350); });
    expect(state).toBeNull();
    vi.useRealTimers();
  });

  it("不传 resolver 时仍是 DOM 收集（其它调用方保持原行为）", () => {
    const h = mountHost(["https://ex.com/a.png"]);
    detach = attachImagePreviewClick(h);
    doubleClick(h.querySelector("img.ne-image")!);
    expect(state?.images.length).toBe(1);
  });
});

/**
 * 三宿主「交互面挂载清单」（docs/audit-261125/02-desktop-ui.md D-03 保守护栏）。
 * 261224：三宿主已统一走 `attachEditorHostSurface` 唯一挂载器；本题不再盯每个宿主的 import 名字，
 * 而是盯「共享器拥有全套能力 + 三宿主确实调用它 + 差异是显式 options」。
 */
describe("三宿主交互面挂载清单（统一挂载器）", () => {
  const REQUIRED = ["upgradePastedHtml", "attachImagePreviewClick", "attachFileCardClick", "createCardHoverResidueCleaner", "attachTableCopy", "attachSelectionClipboard", "installMediaCardCategoryRouter"];

  it("共享挂载器包含全部跨宿主共用能力（漏挂 = 能力丢失）", () => {
    for (const name of REQUIRED) expect(HOST_SURFACE_SRC, "editorHostSurface 必须挂 " + name).toContain(name);
  });

  it("三宿主都只调用同一个共享挂载器，不再各自 attach", () => {
    for (const [host, src] of [["EditorTab", EDITOR_TAB_SRC], ["LakeEditor", LAKE_EDITOR_SRC], ["QuickNoteEditor", NOTE_EDITOR_SRC]] as const) {
      expect(src, host + " 必须走 attachEditorHostSurface").toContain("attachEditorHostSurface(");
      expect(src, host + " 不得再直接 attachImagePreviewClick").not.toContain("attachImagePreviewClick(");
      expect(src, host + " 不得再直接 attachFileCardClick").not.toContain("attachFileCardClick(");
    }
  });

  it("宿主差异写成显式 options，不是偷偷少挂", () => {
    expect(EDITOR_TAB_SRC).toContain("withPasteUpgrade: false"); // EditorTab 自有 dataTable-MIME 优先的 paste handler
    expect(EDITOR_TAB_SRC).toContain("withCardBlurGuard: false");
    expect(LAKE_EDITOR_SRC).toContain("selectionClipboard: previewOnly ? null :");
    expect(LAKE_EDITOR_SRC).toContain("onFileCard,"); // LakeEditor 的移动附件预览参数
    expect(NOTE_EDITOR_SRC).toContain("selectionClipboard: { deleteSelection:");
  });
});
