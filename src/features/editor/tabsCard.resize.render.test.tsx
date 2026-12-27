// @vitest-environment jsdom
/** 页签卡高度拖拽（261227）：设备本地存储恢复 + pointer 拖拽 + 句柄。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TabsCardEditor, TabsCardViewer } from "./tabsCard";
import { readTabsCardHeights, writeTabsCardHeight } from "./tabsCardHeight";

let host: HTMLDivElement;
let mountEl: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  host = document.createElement("div");
  host.setAttribute("data-note-id", "note-resize");
  document.body.append(host);
  const card = document.createElement("ne-card");
  card.id = "tabs-resize-1";
  host.append(card);
  mountEl = document.createElement("div");
  card.append(mountEl);
  root = createRoot(mountEl);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  localStorage.clear();
});

const VALUE = { version: 1 as const, tabs: [{ title: "页", content: "内容" }], active: 0 };

function pointerEvent(type: string, clientY: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY, button: 0 });
  Object.defineProperty(event, "pointerId", { value: 1 });
  Object.defineProperty(event, "pointerType", { value: "mouse" });
  return event;
}

describe("页签卡高度拖拽", () => {
  it("挂载时从 localStorage 恢复高度（data-tabs-card-resized + CSS 变量），并有底部句柄", () => {
    writeTabsCardHeight("note-resize", "tabs-resize-1", 300);
    act(() => root.render(<TabsCardEditor cardValue={VALUE} updateCardValue={() => {}} />));
    const card = host.querySelector<HTMLElement>(".lake-tabs-card")!;
    expect(card.getAttribute("data-tabs-card-resized")).toBe("true");
    expect(card.style.getPropertyValue("--lake-tabs-card-panel-height")).toBe("300px");
    const handle = host.querySelector<HTMLElement>(".lake-tabs-card__resize")!;
    expect(handle.getAttribute("role")).toBe("separator");
    expect(handle.getAttribute("aria-orientation")).toBe("horizontal");
  });

  it("拖 pointer：move 改高度 CSS 变量，up 写设备本地；读档再挂回 Viewer 也还原", () => {
    act(() => root.render(<TabsCardEditor cardValue={VALUE} updateCardValue={() => {}} />));
    const card = host.querySelector<HTMLElement>(".lake-tabs-card")!;
    const panel = host.querySelector<HTMLElement>(".lake-tabs-card__panel")!;
    Object.defineProperty(panel, "getBoundingClientRect", { configurable: true, value: () => ({ height: 200, top: 0, left: 0, bottom: 200, right: 500, width: 500, x: 0, y: 0, toJSON() { return this; } }) });
    const handle = host.querySelector<HTMLElement>(".lake-tabs-card__resize")!;
    act(() => handle.dispatchEvent(pointerEvent("pointerdown", 100)));
    act(() => window.dispatchEvent(pointerEvent("pointermove", 150)));
    expect(card.style.getPropertyValue("--lake-tabs-card-panel-height")).toBe("250px");
    expect(card.getAttribute("data-tabs-card-resized")).toBe("true");
    act(() => window.dispatchEvent(pointerEvent("pointerup", 150)));
    expect(readTabsCardHeights("note-resize")).toEqual({ "tabs-resize-1": 250 });

    act(() => root.unmount());
    root = createRoot(mountEl);
    act(() => root.render(<TabsCardViewer cardValue={VALUE} />));
    const viewerCard = host.querySelector<HTMLElement>(".lake-tabs-card")!;
    expect(viewerCard.getAttribute("data-tabs-card-resized")).toBe("true");
    expect(viewerCard.style.getPropertyValue("--lake-tabs-card-panel-height")).toBe("250px");
    expect(host.querySelector(".lake-tabs-card__resize")).toBeNull(); // 只读没有拖拽句柄
  });

  it("自然高度 > 旧 1600 上限时，第一次 pointerdown 不会被压短（261227 GIF 回归）", () => {
    act(() => root.render(<TabsCardEditor cardValue={VALUE} updateCardValue={() => {}} />));
    const card = host.querySelector<HTMLElement>(".lake-tabs-card")!;
    const panel = host.querySelector<HTMLElement>(".lake-tabs-card__panel")!;
    Object.defineProperty(panel, "getBoundingClientRect", { configurable: true, value: () => ({ height: 1862, top: 0, left: 0, bottom: 1862, right: 500, width: 500, x: 0, y: 0, toJSON() { return this; } }) });
    const handle = host.querySelector<HTMLElement>(".lake-tabs-card__resize")!;
    act(() => handle.dispatchEvent(pointerEvent("pointerdown", 100)));
    expect(card.style.getPropertyValue("--lake-tabs-card-panel-height")).toBe("1862px");
    act(() => window.dispatchEvent(pointerEvent("pointermove", 90)));
    expect(card.style.getPropertyValue("--lake-tabs-card-panel-height")).toBe("1852px");
    act(() => window.dispatchEvent(pointerEvent("pointerup", 90)));
    expect(readTabsCardHeights("note-resize")).toEqual({ "tabs-resize-1": 1852 });
  });
});
