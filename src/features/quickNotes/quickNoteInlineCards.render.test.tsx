// @vitest-environment jsdom
/** 小记快路径行内叶卡（261227）：日期 / 表情 / 状态标签不再触发整条 Lake 兜底。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { QuickNotePreview } from "./QuickNotePreview";

const card = (name: string, value: unknown) =>
  `<card type="inline" name="${name}" value="data:${encodeURIComponent(JSON.stringify(value))}"></card>`;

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
const render = (body: string) => {
  act(() => {
    root.render(createElement(QuickNotePreview, { body, assets: [], onImageClick: () => undefined }));
  });
};

describe("QuickNotePreview · 行内日期/表情/状态标签卡（261227 快路径）", () => {
  it("三类行内卡按正文顺序嵌在段落里，不出现 unsupported 或内核挂载点", () => {
    const now = new Date();
    const date = new Date(now.getFullYear(), 11, 27, 12, 0, 0).getTime();
    render(`<p><span>今天</span>${card("dateCard", { date, time: "09:30" })}`
      + `${card("label", { label: "设置状态", colorIndex: 4 })}${card("unicodeEmoji", { emoji: "😀" })}<span>完成</span></p>`);
    const paragraph = host.querySelector<HTMLElement>(".quick-note-preview-paragraph")!;
    const dateEl = paragraph.querySelector<HTMLElement>(".quick-note-preview-date")!;
    expect(dateEl.textContent).toBe("12月27日 09:30");
    expect(dateEl.querySelector("svg")).toBeTruthy();
    const label = paragraph.querySelector<HTMLElement>(".quick-note-preview-label")!;
    expect(label.textContent).toBe("设置状态");
    expect(label.getAttribute("data-color")).toBe("4");
    expect(paragraph.textContent).toBe("今天12月27日 09:30设置状态😀完成");
    expect(host.querySelector(".quick-note-preview-unsupported")).toBeNull();
    expect(host.querySelector(".quick-note-kernel-preview")).toBeNull();
  });

  it("跨年日期补年份；空 label 显示设置状态占位并弱化", () => {
    const year = new Date().getFullYear() - 1;
    render(`<p>${card("dateCard", { date: new Date(year, 0, 2, 12, 0, 0).getTime() })}${card("label", {})}</p>`);
    expect(host.querySelector(".quick-note-preview-date")!.textContent).toBe(`${year}年01月02日`);
    const label = host.querySelector<HTMLElement>(".quick-note-preview-label")!;
    expect(label.textContent).toBe("设置状态");
    expect(label.classList.contains("is-empty")).toBe(true);
    expect(label.getAttribute("data-color")).toBe("0");
  });

  it("列表项里的日期/标签卡与文字同段渲染（不再拆成 unsupported 兄弟）", () => {
    render(`<ul class="lake-list"><li class="lake-list-node lake-list-task"><card type="inline" name="checkbox" value="data:false"></card>`
      + `<span>今天</span>${card("dateCard", { date: Date.now() })}${card("label", { label: "待处理", colorIndex: 1 })}</li></ul>`);
    const item = host.querySelector<HTMLElement>(".quick-note-preview-task")!;
    expect(item.querySelector(".quick-note-preview-date")).toBeTruthy();
    expect(item.querySelector(".quick-note-preview-label")!.textContent).toBe("待处理");
    expect(host.querySelector(".quick-note-preview-unsupported")).toBeNull();
  });
});
