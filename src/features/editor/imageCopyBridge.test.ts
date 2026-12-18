// @vitest-environment jsdom
/**
 * 图片卡内层「复制」bridge（桌面入口 installImageCopyBridge）的小记空间护栏（261218）。
 * 旧根因：parseAssetRef 只按 UUID 取 noteId/filename，丢掉 quick-notes 前缀与 staging 段 ⇒
 * copy_asset_image 永远按文档 note-assets 寻址。这里钉住两条接管路径（点击 / ⌘C）的 space 参数。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/native", () => ({
  native: { copyAssetImage: vi.fn(async () => ({ ok: true })) },
}));
import { native } from "../../lib/native";
import { installImageCopyBridge } from "./imageCopyBridge";

const NOTE_ID = "9fe30c7b-1cd5-426b-8969-3cae1da18674";
const DRAFT_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

function setupImageCard(src: string): { card: HTMLElement; copyIcon: HTMLElement; img: HTMLImageElement } {
  document.body.innerHTML = "";
  const card = document.createElement("div");
  card.className = "ne-image-wrap";
  const img = document.createElement("img");
  img.setAttribute("src", src);
  const button = document.createElement("button");
  button.className = "ne-ui-image-inner-button";
  const icon = document.createElement("div");
  icon.className = "ne-icon-action-copy";
  button.appendChild(icon);
  card.append(img, button);
  document.body.appendChild(card);
  return { card, copyIcon: icon, img };
}

function clickCopy(icon: HTMLElement): MouseEvent {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  icon.dispatchEvent(event);
  return event;
}

function pressModC(): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "c", metaKey: true, bubbles: true, cancelable: true });
  document.dispatchEvent(event);
  return event;
}

function clearActiveImage(): void {
  // bridge 在 mousedown 落回 `.ne-engine/.ne-editor-wrap` 时清空「最近图片卡」；测试间手动归零防串台。
  const wrap = document.createElement("div");
  wrap.className = "ne-editor-wrap";
  document.body.appendChild(wrap);
  wrap.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  wrap.remove();
}

beforeEach(() => {
  (native.copyAssetImage as unknown as { mockClear: () => void }).mockClear();
  installImageCopyBridge(); // 幂等（模块内 installed 闩），整个文件只装一次监听。
});

afterEach(() => {
  clearActiveImage();
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

describe("installImageCopyBridge：小记 space/staging 感知（261218）", () => {
  it("文档图卡内层复制：space 缺省 undefined（旧行为不变）", () => {
    const { copyIcon } = setupImageCard("http://127.0.0.1:19876/" + NOTE_ID + "/a.png?token=t");
    const event = clickCopy(copyIcon);
    expect(event.defaultPrevented).toBe(true);
    expect(native.copyAssetImage).toHaveBeenCalledWith(NOTE_ID, "a.png", undefined);
  });

  it("小记已存图卡内层复制：带 quickNotes space（不再去 note-assets 找）", () => {
    const { copyIcon } = setupImageCard("http://127.0.0.1:19876/quick-notes/" + NOTE_ID + "/a.png?w=1024");
    clickCopy(copyIcon);
    expect(native.copyAssetImage).toHaveBeenCalledWith(NOTE_ID, "a.png", "quickNotes");
  });

  it("小记编辑暂存图卡内层复制：带 quickNotesStaging space（noteId = draftId）", () => {
    const { copyIcon } = setupImageCard("http://127.0.0.1:19876/quick-notes/staging/" + DRAFT_ID + "/a.png");
    clickCopy(copyIcon);
    expect(native.copyAssetImage).toHaveBeenCalledWith(DRAFT_ID, "a.png", "quickNotesStaging");
  });

  it("⌘C（当前是图片卡且无文字选区）同样按 space 走 copyAssetImage", () => {
    const { img } = setupImageCard("http://127.0.0.1:19876/quick-notes/staging/" + DRAFT_ID + "/a.png");
    img.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    const event = pressModC();
    expect(event.defaultPrevented).toBe(true);
    expect(native.copyAssetImage).toHaveBeenCalledWith(DRAFT_ID, "a.png", "quickNotesStaging");
  });

  it("外链 / data URL 不接管（不调 copyAssetImage，也不拦默认行为）", () => {
    for (const src of ["https://example.com/a.png", "data:image/png;base64,AAAA"]) {
      const { copyIcon } = setupImageCard(src);
      const event = clickCopy(copyIcon);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(native.copyAssetImage).not.toHaveBeenCalled();
  });
});
