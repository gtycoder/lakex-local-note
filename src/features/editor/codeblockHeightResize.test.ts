// @vitest-environment jsdom
/**
 * 代码块高度拖拽（261225）：设备本地存储 + pointer 交互 + 阅读态只重放不能改。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CODEBLOCK_HEIGHT_KEY_PREFIX,
  CODEBLOCK_HEIGHT_MIN,
  mountCodeblockHeightResize,
  readCodeblockHeights,
  writeCodeblockHeight,
} from "./codeblockHeightResize";

let host: HTMLDivElement;
let scroller: HTMLElement;
let trigger: HTMLElement;
let dispose: (() => void) | null = null;

beforeEach(() => {
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  host.innerHTML = '<ne-card data-card-name="codeblock" id="cb1"><ne-card-root>'
    + '<div class="ne-card-container"><div class="ne-codeblock"><div class="ne-codeblock-content">'
    + '<div class="cm-editor"><div class="cm-scroller"></div></div></div></div></div>'
    + '<div class="ne-card-resizer"><div class="ne-card-resizer-trigger"></div></div>'
    + '</ne-card-root></ne-card>';
  scroller = host.querySelector(".cm-scroller")!;
  trigger = host.querySelector(".ne-card-resizer-trigger")!;
  Object.defineProperty(scroller, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ x: 0, y: 0, top: 0, left: 0, right: 600, bottom: 200, width: 600, height: 200, toJSON() { return this; } }),
  });
});

afterEach(() => {
  dispose?.();
  dispose = null;
  host.remove();
  localStorage.clear();
});

/** jsdom 没有 PointerEvent 构造器：拿 MouseEvent 带上 pointer 字段即可走同一条 handler。 */
function pointerEvent(type: string, clientY: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY, button: 0 });
  Object.defineProperty(event, "pointerId", { value: 1 });
  Object.defineProperty(event, "pointerType", { value: "touch" });
  return event;
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

describe("代码块高度：设备本地存储", () => {
  it("read/write 按 noteId 分桶，非法值被过滤", () => {
    expect(writeCodeblockHeight("note-a", "cb1", 240.4)).toBe(true);
    expect(readCodeblockHeights("note-a")).toEqual({ cb1: 240 });
    expect(readCodeblockHeights("note-b")).toEqual({});
    localStorage.setItem(CODEBLOCK_HEIGHT_KEY_PREFIX + "note-c", JSON.stringify({ bad: 2, ok: 300, nan: null }));
    expect(readCodeblockHeights("note-c")).toEqual({ ok: 300 });
    expect(localStorage.getItem(CODEBLOCK_HEIGHT_KEY_PREFIX + "note-a")).toContain("cb1");
  });
});

describe("代码块高度：编辑态 pointer 拖拽", () => {
  it("pointerdown → pointermove 改 cm-scroller 高度（保留内核最大高度以外不封顶）→ pointerup 写本地", () => {
    dispose = mountCodeblockHeightResize(host, "note-a", true);
    expect(scroller.style.height).toBe(""); // 没设置过 = 完全走内核默认
    expect(trigger.getAttribute("data-prevent-swipe")).not.toBeNull();
    expect(trigger.getAttribute("role")).toBe("separator");
    trigger.dispatchEvent(pointerEvent("pointerdown", 100));
    window.dispatchEvent(pointerEvent("pointermove", 150));
    expect(scroller.style.height).toBe("250px");
    expect(scroller.style.maxHeight).toBe("none");
    expect(host.querySelector("ne-card")!.getAttribute("data-lake-codeblock-height")).toBe("250");
    window.dispatchEvent(pointerEvent("pointerup", 150));
    expect(readCodeblockHeights("note-a")).toEqual({ cb1: 250 });
  });

  it("向上拖低于 min 30 被夹到 30；pointercancel 也提交当前值", () => {
    dispose = mountCodeblockHeightResize(host, "note-a", true);
    trigger.dispatchEvent(pointerEvent("pointerdown", 100));
    window.dispatchEvent(pointerEvent("pointermove", -500));
    expect(scroller.style.height).toBe(`${CODEBLOCK_HEIGHT_MIN}px`);
    window.dispatchEvent(pointerEvent("pointercancel", -500));
    expect(readCodeblockHeights("note-a").cb1).toBe(CODEBLOCK_HEIGHT_MIN);
  });

  it("Touch 下拦截内核同触发器的 mousedown / dragstart（避免同时写 cardData.__height 进正文）", () => {
    dispose = mountCodeblockHeightResize(host, "note-a", true);
    let builtinMousedown = 0;
    let builtinDragstart = 0;
    trigger.addEventListener("mousedown", () => { builtinMousedown += 1; });
    trigger.addEventListener("dragstart", () => { builtinDragstart += 1; });
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    trigger.dispatchEvent(new Event("dragstart", { bubbles: true, cancelable: true }));
    expect(builtinMousedown).toBe(0);
    expect(builtinDragstart).toBe(0);
  });
});

describe("代码块高度：重放与阅读态禁改", () => {
  it("reload/编辑态初始化会把 localStorage 的高度重放到新 cm-scroller", async () => {
    localStorage.setItem(CODEBLOCK_HEIGHT_KEY_PREFIX + "note-a", JSON.stringify({ cb1: 320 }));
    dispose = mountCodeblockHeightResize(host, "note-a", true);
    expect(scroller.style.height).toBe("320px");
    expect(scroller.style.maxHeight).toBe("none");
    // 虚拟渲染重建 cm-scroller 后，MutationObserver 再重放一次。
    scroller.remove();
    const fresh = document.createElement("div");
    fresh.className = "cm-scroller";
    host.querySelector(".cm-editor")!.append(fresh);
    await flush();
    expect(fresh.style.height).toBe("320px");
  });

  it("移动端：被 leave 置 display:none 的 resizer，pointerdown 代码块内任意处可重新显示", () => {
    document.body.classList.add("lake-mobile");
    try {
      dispose = mountCodeblockHeightResize(host, "note-a", true);
      const resizer = host.querySelector(".ne-card-resizer") as HTMLElement;
      resizer.style.display = "none";
      scroller.dispatchEvent(pointerEvent("pointerdown", 100));
      expect(resizer.style.display).toBe("block");
    } finally {
      document.body.classList.remove("lake-mobile");
    }
  });

  it("阅读态（interactive=false）重放高度，但 pointer 不能改", () => {
    localStorage.setItem(CODEBLOCK_HEIGHT_KEY_PREFIX + "note-a", JSON.stringify({ cb1: 240 }));
    dispose = mountCodeblockHeightResize(host, "note-a", false);
    expect(scroller.style.height).toBe("240px");
    trigger.dispatchEvent(pointerEvent("pointerdown", 100));
    window.dispatchEvent(pointerEvent("pointermove", 300));
    expect(scroller.style.height).toBe("240px");
    expect(readCodeblockHeights("note-a").cb1).toBe(240);
  });
});
