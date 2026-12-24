// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiWritingMessage } from "../../core/aiWriting";
import { AiWritingDialogueNav } from "./AiWritingDialogueNav";

function message(id: string, role: "user" | "assistant", content: string, order: number): AiWritingMessage {
  return { id, conversationId: "c1", role, content, reasoning: null, durationMs: null, stopped: false, error: null, sortOrder: order, createdAt: "" };
}
function domRect(top: number, bottom: number): DOMRect {
  return { top, bottom, left: 0, right: 250, width: 250, height: bottom - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); document.body.innerHTML = "";
});

function setupScroll() {
  const scroll = document.createElement("div");
  scroll.innerHTML = '<div data-aiw-message-id="u1"></div><div data-aiw-message-id="a1"></div><div data-aiw-message-id="u2"></div>';
  Object.defineProperty(scroll, "clientHeight", { configurable: true, value: 400 });
  scroll.getBoundingClientRect = () => domRect(0, 400);
  scroll.querySelector<HTMLElement>('[data-aiw-message-id="u1"]')!.getBoundingClientRect = () => domRect(10, 110);
  scroll.querySelector<HTMLElement>('[data-aiw-message-id="a1"]')!.getBoundingClientRect = () => domRect(120, 240);
  scroll.querySelector<HTMLElement>('[data-aiw-message-id="u2"]')!.getBoundingClientRect = () => domRect(300, 400);
  document.body.append(scroll);
  return scroll;
}

describe("AiWritingDialogueNav（DeepSeek ScrollNav 同款右侧对话列表）", () => {
  it("少于 2 条用户提问时隐藏；两条起显示并给出序号语义", () => {
    const scroll = setupScroll();
    const one = [message("u1", "user", "只有一个问题", 1), message("a1", "assistant", "回答", 2)];
    act(() => root.render(createElement(AiWritingDialogueNav, { messages: one, scrollRef: { current: scroll } })));
    expect(document.querySelector(".aiw-nav")).toBeNull();

    const two = [...one, message("u2", "user", "第二个问题", 3)];
    act(() => root.render(createElement(AiWritingDialogueNav, { messages: two, scrollRef: { current: scroll } })));
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>(".aiw-nav__item"));
    expect(items).toHaveLength(2);
    expect(items[0].getAttribute("aria-label")).toContain("第 1 条提问");
    expect(items[0].title).toBe("只有一个问题");
  });

  it("按 40% 阅读线高亮最近提问；悬停展开，点击跳转并高亮被点项", () => {
    const scroll = setupScroll();
    const messages = [message("u1", "user", "第一条", 1), message("a1", "assistant", "回答", 2), message("u2", "user", "第二条", 3)];
    act(() => root.render(createElement(AiWritingDialogueNav, { messages, scrollRef: { current: scroll } })));
    const nav = document.querySelector<HTMLElement>(".aiw-nav")!;
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>(".aiw-nav__item"));
    // line=400*0.4=160，a1 中心 180 不算（只收用户提问）；u1 中心 60 距 100，u2 中心 350 距 190 ⇒ u1
    expect(items.find((item) => item.getAttribute("aria-current") === "location")?.textContent).toContain("第一条");

    act(() => { nav.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
    expect(nav.classList.contains("is-open")).toBe(true);

    const jump = vi.fn();
    scroll.querySelector<HTMLElement>('[data-aiw-message-id="u2"]')!.scrollIntoView = jump;
    act(() => { items[1].click(); });
    expect(jump).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(items[1].getAttribute("aria-current")).toBe("location");
  });
});
