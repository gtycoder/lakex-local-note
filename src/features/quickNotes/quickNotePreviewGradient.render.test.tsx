// @vitest-environment jsdom
/** 小记快路径文字渐变（261227）：内核把渐变存成 style="color: c1,c2"（两个颜色，不是 CSS 渐变函数）。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { QuickNotePreview } from "./QuickNotePreview";

const gradient = "color: rgb(255, 111, 4),rgb(243, 48, 171)";
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const render = (inner: string) => {
  act(() => {
    root.render(createElement(QuickNotePreview, { body: `<p>${inner}</p>`, assets: [], onImageClick: () => undefined }));
  });
};
const firstSpan = () => host.querySelector<HTMLElement>(".quick-note-preview-paragraph > span")!;

describe("QuickNotePreview · 文字渐变色（261227）", () => {
  it("无底色/下划线/删除线：按内核 CSS 渲染 90° 双色渐变文字", () => {
    render(`<span style="${gradient}">1232322</span>`);
    const el = firstSpan();
    const style = el.getAttribute("style") || "";
    expect(el.textContent).toBe("1232322");
    expect(el.style.color).toBe("rgb(255, 111, 4)");
    expect(style).toContain("background-image: linear-gradient(90deg, rgb(255, 111, 4) 0%, rgb(243, 48, 171) 100%)");
    expect(style).toContain("background-clip: text");
    expect(style).toContain("-webkit-text-fill-color: transparent");
  });

  it("带背景色时与内核一致：保留首色与背景，不启用渐变裁剪", () => {
    render(`<span style="${gradient}; background-color: #73D13D">代发打发打发</span>`);
    const el = firstSpan();
    const style = el.getAttribute("style") || "";
    expect(el.style.color).toBe("rgb(255, 111, 4)");
    expect(el.style.backgroundColor).toBe("rgb(115, 209, 61)");
    expect(style).not.toContain("linear-gradient");
    expect(style).not.toContain("text-fill-color");
  });

  it("下划线/删除线时与内核 :not 条件一致：只显示首色", () => {
    render(`<u><span style="${gradient}">下划线</span></u><del><span style="${gradient}">删除线</span></del>`);
    const spans = [...host.querySelectorAll<HTMLElement>(".quick-note-preview-paragraph > span")];
    expect(spans.length).toBe(2);
    for (const el of spans) {
      expect(el.style.color).toBe("rgb(255, 111, 4)");
      expect(el.getAttribute("style") || "").not.toContain("linear-gradient");
    }
    expect(host.querySelector("u")?.textContent).toBe("下划线");
    expect(host.querySelector("del")?.textContent).toBe("删除线");
  });
});
