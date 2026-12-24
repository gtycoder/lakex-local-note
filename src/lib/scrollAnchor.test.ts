// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureScrollAnchor, restoreScrollAnchor } from "./scrollAnchor";

function rect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "elementFromPoint");
  document.body.innerHTML = "";
});

function stubElementFromPoint(value: Element | null) {
  Object.defineProperty(document, "elementFromPoint", { configurable: true, writable: true, value: vi.fn(() => value) });
}

describe("scrollAnchor（可视内容锚点）", () => {
  it("捕获 40% 行的块与块内比例；重排后把同一行拉回原位置", () => {
    const scroller = document.createElement("div");
    const block = document.createElement("div");
    block.id = "p7";
    scroller.append(block);
    document.body.append(scroller);
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 400 });
    scroller.getBoundingClientRect = () => rect(0, 400);

    let docTop = 700;
    block.getBoundingClientRect = () => rect(docTop - scroller.scrollTop, 120);
    stubElementFromPoint(block);

    scroller.scrollTop = 600; // block top=100，阅读线=160，ratio=(160-100)/120=0.5
    const anchor = captureScrollAnchor(scroller);
    expect(anchor).toEqual({ id: "p7", ratio: 0.5 });
    if (!anchor) throw new Error("anchor missing");

    // 模拟内容变矮：块整体上移 30px。当前 scrollTop 600 时块顶=70
    docTop = 670;
    expect(restoreScrollAnchor(scroller, anchor)).toBe(true);
    expect(scroller.scrollTop).toBe(570); // 块顶回到 100，reading line 回到 160
    expect(block.getBoundingClientRect().top).toBe(100);
  });

  it("没有命中块 / id 块已消失时返回 null 或 false", () => {
    const scroller = document.createElement("div");
    document.body.append(scroller);
    scroller.getBoundingClientRect = () => rect(0, 400);
    stubElementFromPoint(null);
    expect(captureScrollAnchor(scroller)).toBeNull();
    expect(restoreScrollAnchor(scroller, { id: "gone", ratio: 0.5 })).toBe(false);
  });
});
