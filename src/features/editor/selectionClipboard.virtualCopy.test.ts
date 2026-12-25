// @vitest-environment jsdom
/** 261225 虚拟渲染审计：共享 copy 桥（移动端文档编辑器）跨出视口的选区只 clone 到窗口 DOM。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachSelectionClipboard } from "./selectionClipboard";

let host: HTMLDivElement;
let dispose: () => void;
beforeEach(() => {
  host = document.createElement("div");
  host.innerHTML = '<div class="lake-content"><p id="first">首屏文字</p><p id="tail">后面正文</p></div>';
  document.body.append(host);
  const range = document.createRange();
  range.selectNodeContents(host.querySelector("#first")!);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
});
afterEach(() => {
  dispose?.();
  window.getSelection()?.removeAllRanges();
  host.remove();
});

function dispatchCopy(): { event: Event; data: Map<string, string> } {
  const data = new Map<string, string>();
  const event = new Event("copy", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { setData: (t: string, v: string) => data.set(t, v), getData: (t: string) => data.get(t) ?? "" } });
  host.dispatchEvent(event);
  return { event, data };
}

describe("共享 selectionClipboard：虚拟渲染下选区跨出视口", () => {
  it("DOM 选区无图、模型选区有图且更长 ⇒ 用 getSelectionContent 全文而不是窗口 DOM", () => {
    const modelPlain = "模型全文".repeat(50);
    const modelHtml = '<div class="lake-content"><p>' + "模型全文".repeat(50) + '</p><img class="ne-image" src="https://example.com/x.png"></div>';
    const getSelectionContent = vi.fn((format: "text/plain" | "text/html") => format === "text/plain" ? modelPlain : modelHtml);
    dispose = attachSelectionClipboard(host, { getSelectionContent });
    const { event, data } = dispatchCopy();
    expect(event.defaultPrevented).toBe(true);
    expect(data.get("text/plain")).toBe(modelPlain);
    expect(data.get("text/html")).toContain("模型全文");
    expect(getSelectionContent).toHaveBeenCalledWith("text/html");
  });

  it("没有 getSelectionContent 时保持旧行为：DOM 选区无图 → 不接管", () => {
    dispose = attachSelectionClipboard(host, {});
    const { event } = dispatchCopy();
    expect(event.defaultPrevented).toBe(false);
  });
});
