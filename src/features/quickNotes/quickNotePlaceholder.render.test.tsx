// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { syncQuickNotePlaceholder } from "./quickNotePlaceholder";

const PLACEHOLDER = "记下此刻的想法…";
let host: HTMLDivElement;
afterEach(() => { host?.remove(); });

function makeHost(html: string): HTMLDivElement {
  host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

describe("空草稿 placeholder（Q5）", () => {
  it("空段落（含空文本/BOM）挂 data-placeholder；有内容即摘掉", () => {
    const el = makeHost('<div class="ne-engine"><ne-p><ne-text>\uFEFF </ne-text></ne-p></div>');
    syncQuickNotePlaceholder(el, PLACEHOLDER);
    const target = el.querySelector("ne-text")!;
    expect(target.getAttribute("data-placeholder")).toBe(PLACEHOLDER);
    // 输入内容 → 摘掉标记
    target.textContent = "买牛奶";
    syncQuickNotePlaceholder(el, PLACEHOLDER);
    expect(el.querySelector("[data-placeholder]")).toBeNull();
    // 清空后重新出现
    target.textContent = " ";
    syncQuickNotePlaceholder(el, PLACEHOLDER);
    expect(target.getAttribute("data-placeholder")).toBe(PLACEHOLDER);
  });

  it("正文为空但含卡片/媒体时不显示 placeholder（图片/附件小记不算空草稿）", () => {
    const el = makeHost('<div class="ne-engine"><ne-p><ne-text></ne-text></ne-p><ne-card></ne-card></div>');
    syncQuickNotePlaceholder(el, PLACEHOLDER);
    expect(el.querySelector("[data-placeholder]")).toBeNull();
  });

  it("没有内核引擎节点 / 没有文本块时静默不写；placeholder 变化时更新同一节点", () => {
    const plain = makeHost("<div class=\"quick-note-editor\"></div>");
    expect(() => syncQuickNotePlaceholder(plain, PLACEHOLDER)).not.toThrow();
    const el = makeHost('<div class="ne-engine"><ne-p><ne-text></ne-text></ne-p></div>');
    syncQuickNotePlaceholder(el, PLACEHOLDER);
    syncQuickNotePlaceholder(el, "新的占位文案");
    expect(el.querySelectorAll("[data-placeholder]")).toHaveLength(1);
    expect(el.querySelector("ne-text")!.getAttribute("data-placeholder")).toBe("新的占位文案");
  });
});
