// @vitest-environment jsdom
/**
 * 思考块默认折叠（261110 用户定稿）：默认只有一行，点行展开思考正文，再点收起；
 * 没有思考输出的消息不显示这一行。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiThinkingBlock } from "./AiThinkingBlock";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;

function render(props: Parameters<typeof AiThinkingBlock>[0]) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => { root!.render(<AiThinkingBlock {...props} />); });
}

const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });

afterEach(() => { act(() => { root?.unmount(); }); host?.remove(); root = null; });

describe("AiThinkingBlock（默认折叠）", () => {
  it("默认折叠：只有一行文案，不渲染思考正文", () => {
    render({ reasoning: "先确认目标读者，再列三条亮点。", label: "已深度思考（用时 3.2 秒）" });
    const toggle = document.querySelector(".aiw-think__toggle")!;
    expect(toggle.textContent).toContain("已深度思考");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".aiw-think")).toBeNull();
  });

  it("点行展开正文，再点收起", () => {
    render({ reasoning: "先确认目标读者，再列三条亮点。", label: "已深度思考（用时 3.2 秒）" });
    const toggle = document.querySelector(".aiw-think__toggle")!;
    click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector(".aiw-think")?.textContent).toContain("先确认目标读者");
    click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".aiw-think")).toBeNull();
  });

  it("流式思考：行前有主色小点，默认仍折叠", () => {
    render({ reasoning: "", label: "正在深度思考…", live: true });
    expect(document.querySelector('[role="status"]')?.textContent).toBe("正在深度思考…");
    expect(document.querySelector(".aiw-think__toggle")).toBeNull();
    expect(document.querySelector(".aiw-think")).toBeNull();
  });

  it("没有思考输出（label=null）⇒ 整块不渲染", () => {
    render({ reasoning: "", label: null });
    expect(host.innerHTML).toBe("");
  });
});

describe("AiThinkingBlock · A2 生成中真实计时", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T00:00:00.000Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("liveLabel + startedAt：每秒刷新一次真实用时（数字等宽，不伪造阶段）", () => {
    render({ reasoning: "", label: "正在深度思考…", live: true, liveLabel: "正在深度思考", startedAt: Date.parse("2026-12-31T00:00:00.000Z") });
    const current = () => document.querySelector('[role="status"]')?.textContent;
    expect(current()).toBe("正在深度思考（0 秒）");
    act(() => { vi.advanceTimersByTime(1000); });
    expect(current()).toBe("正在深度思考（1 秒）");
    act(() => { vi.advanceTimersByTime(2000); });
    expect(current()).toBe("正在深度思考（3 秒）");
  });

  it("非推理回答显示「生成中（N 秒）」；卸载时清掉计时器", () => {
    render({ reasoning: "", label: "生成中…", live: true, liveLabel: "生成中", startedAt: Date.now() });
    expect(document.querySelector('[role="status"]')?.textContent).toBe("生成中（0 秒）");
    expect(vi.getTimerCount()).toBe(1);
    act(() => { root!.unmount(); });
    root = null;
    expect(vi.getTimerCount()).toBe(0);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(host.querySelector('[role="status"]')).toBeNull();
  });

  it("完成态不启动计时器（沿用既有「已深度思考（用时 N 秒）」）", () => {
    render({ reasoning: "", label: "已深度思考（用时 4.20 秒）" });
    expect(document.querySelector(".aiw-think__label")?.textContent).toBe("已深度思考（用时 4.20 秒）");
    expect(vi.getTimerCount()).toBe(0);
  });
});
