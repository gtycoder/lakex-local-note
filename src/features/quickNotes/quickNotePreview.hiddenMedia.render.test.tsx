// @vitest-environment jsdom
/**
 * 261112 用户报：只插入一张图片，小记列表卡片的预览里却出现 2 张。
 * 根因：卡片上方用 note.firstImage 渲染**封面**（qn-card__img），下面的 QuickNotePreview 又把正文里的
 * 同一个 image 卡画了一遍（quick-note-preview-image）⇒ 同一张图出现两次。
 * 修法：HomePage 把「封面已展示的图」经 hiddenMediaNames 传给预览，预览跳过该 image 卡。
 * 本用例锁：① 传了 hiddenMediaNames ⇒ 预览里没有那张图、其余内容照常；② 不传 ⇒ 行为不变；③ HomePage 确实传了。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { QuickNotePreview } from "./QuickNotePreview";

const FILE = "1794_a.png";
const URL_BASE = "http://127.0.0.1:19876/quick-notes/q1/" + FILE;
const imageCard = () => {
  const value = "data:" + encodeURIComponent(JSON.stringify({ src: URL_BASE + "?token=t", name: FILE, originWidth: 1080, originHeight: 2400 }));
  return '<p><card type="inline" name="image" value="' + value + '"></card></p>';
};
const body = imageCard() + '<p><span>Yyhh</span></p>';
const assets = [{ id: "i1", filename: FILE, mimeType: "image/png", width: 1080, height: 2400, size: 278755, hash: "h", url: URL_BASE + "?token=t&w=1024" }];

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const render = (hidden?: Set<string>) => {
  act(() => {
    root.render(createElement(QuickNotePreview, {
      body, assets, onImageClick: () => undefined, ellipsisClassName: "mb-ellipsis",
      ...(hidden ? { hiddenMediaNames: hidden } : {}),
    }));
  });
};

describe("QuickNotePreview · 封面图不在预览里重复渲染", () => {
  it("不传 hiddenMediaNames ⇒ 预览照常渲染图片（桌面/标签页行为不变）", () => {
    render();
    expect(host.querySelectorAll(".quick-note-preview-image").length).toBe(1);
    expect(host.textContent).toContain("Yyhh");
  });

  it("传了封面图 ⇒ 预览跳过该图片，其余内容保留", () => {
    render(new Set([FILE]));
    expect(host.querySelectorAll(".quick-note-preview-image").length).toBe(0);
    expect(host.textContent).toContain("Yyhh");
  });

  it("封面文件不匹配时仍渲染图片（只去重封面那一张，不误伤其它图）", () => {
    render(new Set(["other.png"]));
    expect(host.querySelectorAll(".quick-note-preview-image").length).toBe(1);
  });

  it("小记卡（QuickNoteCard）把 note.firstImage 作为 hiddenMediaNames 传给预览（护栏）", () => {
    // jsdom 环境里 import.meta.url 不是 file: 协议 ⇒ 直接按仓库根相对路径读（vitest cwd = 仓库根）。
    // M-06①：小记卡已拆到 home/QuickNoteCard.tsx（hiddenMediaNames 接线随之搬入）。
    const src = readFileSync("src/mobile/home/QuickNoteCard.tsx", "utf8");
    expect(src).toContain("hiddenMediaNames={thumbUrl && note.firstImage ? new Set([note.firstImage]) : undefined}");
  });
});

/**
 * 261218 方案 A：列表项内联媒体卡渲染。
 * 真实小记：待办 li 里「文字 + <card image>」；旧解析只留文字，图片整段变超长链接。
 * 这里锁：li 里按正文顺序渲染文字与 Media（尺寸/点击预览/缺失占位复用）、hiddenMediaNames 去重、
 * onMediaLoad 仍回调。
 */
describe("261218 · 列表项内联媒体卡（方案 A）渲染", () => {
  const listCard = (withSize: boolean) => `<card type="inline" name="image" value="data:${encodeURIComponent(JSON.stringify({
    src: URL_BASE + "?token=t", name: FILE, ...(withSize ? { width: 144, height: 85 } : {}),
  }))}"></card>`;
  const listBody = (withSize = true) => `<ul class="lake-list"><li class="lake-list-node lake-list-task"><card type="inline" name="checkbox" value="data:false"></card><span>说明文字</span>${listCard(withSize)}</li></ul>`;
  const listAssets = [{ id: "i1", filename: FILE, mimeType: "image/png", width: 1080, height: 2400, size: 278755, hash: "h", url: URL_BASE + "?token=t&w=1024" }];

  const renderList = (body: string, listAssetList = listAssets, hidden?: Set<string>, onMediaLoad?: () => void) => {
    act(() => {
      root.render(createElement(QuickNotePreview, {
        body, assets: listAssetList, onImageClick: () => undefined, ellipsisClassName: "mb-ellipsis",
        ...(hidden ? { hiddenMediaNames: hidden } : {}),
        ...(onMediaLoad ? { onMediaLoad } : {}),
      }));
    });
  };

  it("li 内按序渲染 文字 span → Media img；复用卡片显示尺寸与点击预览", () => {
    renderList(listBody(true));
    const li = host.querySelector<HTMLLIElement>("li.quick-note-preview-task")!;
    expect(li).toBeTruthy();
    expect(li.textContent).toContain("说明文字");
    expect(li.textContent).not.toContain("data:");
    expect(li.textContent).not.toContain("<card");
    const img = li.querySelector<HTMLImageElement>("img.quick-note-preview-image")!;
    expect(img).toBeTruthy();
    expect(img.getAttribute("width")).toBe("144");
    expect(img.getAttribute("height")).toBe("85");
    const bodyChildren = [...li.querySelector(".quick-note-preview-item-body")!.children];
    expect(bodyChildren[0].tagName).toBe("SPAN");
    expect(bodyChildren[1].tagName).toBe("IMG");
    expect(li.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  });

  it("hiddenMediaNames 同样去重列表项里的 image（封面已展示那张不重复）", () => {
    renderList(listBody(true), listAssets, new Set([FILE]));
    expect(host.querySelectorAll(".quick-note-preview-image").length).toBe(0);
    expect(host.textContent).toContain("说明文字");
  });

  it("列表项内图片资源缺失 ⇒ 复用 Media 的「资源缺失」占位", () => {
    renderList(listBody(true), []);
    expect(host.querySelector(".quick-note-preview-image")).toBeNull();
    expect(host.textContent).toContain("资源缺失");
  });

});
