// @vitest-environment jsdom
/** 移动模态浮层焦点圈闭（M-06 补全）：首尾循环 / 面板外进入 / 嵌套 / autofocus / IME / tabindex=-1。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileSheet } from "./MobileSheet";
import { MobileSheetMenu } from "./MobileSheetMenu";
import { ConfirmHost, confirmMobile } from "./ConfirmDialog";
import { tabbableInSurface } from "./sheetFocusTrap";

const noop = (): void => undefined;
let host: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;

function flushFrames(): void {
  const pending = [...frames.values()];
  frames.clear();
  act(() => { for (const cb of pending) cb(0); });
}

function pressTab(target: Element, shiftKey = false): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
  act(() => { target.dispatchEvent(event); });
  return event;
}

function composition(target: Element, type: "compositionstart" | "compositionend"): void {
  act(() => { target.dispatchEvent(new Event(type, { bubbles: true })); });
}

const active = () => document.activeElement as HTMLElement | null;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  frames = new Map();
  nextFrameId = 1;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextFrameId++;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { frames.delete(id); });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  document.body.style.overflow = "";
  document.documentElement.style.overflow = "";
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  document.body.style.overflow = "";
  document.documentElement.style.overflow = "";
});

describe("useSheetModalFocus Tab 圈闭", () => {
  it("首尾循环、跳过 tabindex=-1；焦点在面板外时 Tab/Shift+Tab 进入首/末项", () => {
    act(() => {
      root.render(
        <MobileSheet open dismissible={false} title="标签" onClose={noop}>
          <button id="first" type="button">first</button>
          <div id="skip" tabIndex={-1}>skip</div>
          <button id="disabled" type="button" disabled>disabled</button>
          <button id="hidden" type="button" hidden>hidden</button>
          <button id="last" type="button">last</button>
        </MobileSheet>,
      );
    });
    const sheet = host.querySelector<HTMLElement>(".mb-sheet")!;
    const first = host.querySelector<HTMLButtonElement>("#first")!;
    const last = host.querySelector<HTMLButtonElement>("#last")!;
    expect(tabbableInSurface(sheet)).toEqual([first, last]);
    expect(active()).toBe(sheet);

    pressTab(sheet);
    expect(active()).toBe(first);
    expect(pressTab(first, true).defaultPrevented).toBe(true);
    expect(active()).toBe(last);
    expect(pressTab(last).defaultPrevented).toBe(true);
    expect(active()).toBe(first);

    // 从面板外（body）进入：Tab → 首项，Shift+Tab → 末项。
    act(() => { active()?.blur(); });
    expect(active()).toBe(document.body);
    expect(pressTab(document.body).defaultPrevented).toBe(true);
    expect(active()).toBe(first);
    act(() => { active()?.blur(); });
    expect(pressTab(document.body, true).defaultPrevented).toBe(true);
    expect(active()).toBe(last);
  });

  it("子内容 autoFocus 不被面板抢焦点；input/textarea 首尾循环", () => {
    act(() => {
      root.render(
        <MobileSheet open dismissible={false} title="命名" onClose={noop}>
          <input id="name" autoFocus />
          <textarea id="note" />
        </MobileSheet>,
      );
    });
    const input = host.querySelector<HTMLInputElement>("#name")!;
    const textarea = host.querySelector<HTMLTextAreaElement>("#note")!;
    expect(active()).toBe(input);
    pressTab(input, true);
    expect(active()).toBe(textarea);
    pressTab(textarea);
    expect(active()).toBe(input);
  });

  it("没有任何可聚焦项时 Tab 不逃出面板（停在 tabindex=-1 的容器上）", () => {
    act(() => {
      root.render(
        <MobileSheet open dismissible={false} title="空面板" onClose={noop}>
          <div tabIndex={-1}>非 Tab 项</div>
        </MobileSheet>,
      );
    });
    const sheet = host.querySelector<HTMLElement>(".mb-sheet")!;
    expect(active()).toBe(sheet);
    expect(pressTab(sheet).defaultPrevented).toBe(true);
    expect(active()).toBe(sheet);
  });

  it("输入法组合态（composition 事件 / isComposing / keyCode 229）不拦 Tab", () => {
    act(() => {
      root.render(
        <MobileSheet open dismissible={false} title="命名" onClose={noop}>
          <input id="ime-input" autoFocus />
          <button id="ime-next" type="button">next</button>
        </MobileSheet>,
      );
    });
    const input = host.querySelector<HTMLInputElement>("#ime-input")!;
    const next = host.querySelector<HTMLButtonElement>("#ime-next")!;
    expect(active()).toBe(input);

    composition(input, "compositionstart");
    const duringComposition = pressTab(input, true);
    expect(duringComposition.defaultPrevented).toBe(false);
    expect(active()).toBe(input);
    composition(input, "compositionend");

    const composingEvent = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    Object.defineProperty(composingEvent, "isComposing", { value: true });
    act(() => { input.dispatchEvent(composingEvent); });
    expect(composingEvent.defaultPrevented).toBe(false);
    expect(active()).toBe(input);

    const legacyIme = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    Object.defineProperty(legacyIme, "keyCode", { value: 229 });
    act(() => { input.dispatchEvent(legacyIme); });
    expect(legacyIme.defaultPrevented).toBe(false);
    expect(active()).toBe(input);

    // 组合结束后恢复正常圈闭（首项 Shift+Tab → 末项）。
    pressTab(input, true);
    expect(active()).toBe(next);
  });

  it("嵌套浮层：内层只圈闭内层，关闭内层先撤 inert 再归还焦点并恢复外层圈闭", () => {
    const tree = (inner: boolean) => (
      <div>
        <MobileSheet open dismissible={false} title="外层" onClose={noop}>
          <button id="outer-btn" type="button">outer</button>
        </MobileSheet>
        {inner ? (
          <MobileSheet open dismissible={false} title="内层" onClose={noop}>
            <button id="inner-first" type="button">inner-first</button>
            <button id="inner-last" type="button">inner-last</button>
          </MobileSheet>
        ) : null}
      </div>
    );
    act(() => { root.render(tree(false)); });
    const outerBtn = host.querySelector<HTMLButtonElement>("#outer-btn")!;
    act(() => { outerBtn.focus(); });
    let inertWhenRestored: boolean | null = null;
    const focusOuter = outerBtn.focus.bind(outerBtn);
    outerBtn.focus = (options?: FocusOptions) => {
      inertWhenRestored = outerSheet.hasAttribute("inert");
      focusOuter(options);
    };

    act(() => { root.render(tree(true)); });
    const outerSheet = host.querySelector<HTMLElement>('[aria-label="外层"]')!;
    const innerSheet = host.querySelector<HTMLElement>('[aria-label="内层"]')!;
    const innerFirst = host.querySelector<HTMLButtonElement>("#inner-first")!;
    const innerLast = host.querySelector<HTMLButtonElement>("#inner-last")!;
    expect(active()).toBe(innerSheet);
    expect(outerSheet.hasAttribute("inert")).toBe(true);

    act(() => { innerFirst.focus(); });
    expect(pressTab(innerFirst, true).defaultPrevented).toBe(true);
    expect(active()).toBe(innerLast);
    expect(pressTab(innerLast).defaultPrevented).toBe(true);
    expect(active()).toBe(innerFirst);

    act(() => { root.render(tree(false)); });
    expect(outerSheet.hasAttribute("inert")).toBe(false);
    expect(inertWhenRestored).toBe(false);
    expect(active()).toBe(outerBtn);
    expect(pressTab(outerBtn).defaultPrevented).toBe(true);
    expect(active()).toBe(outerBtn);
  });

  it("嵌套内层 autofocus 输入框不被内层面板抢焦点", () => {
    const tree = (inner: boolean) => (
      <div>
        <MobileSheet open dismissible={false} title="外层" onClose={noop}>
          <button id="outer-btn" type="button">outer</button>
        </MobileSheet>
        {inner ? (
          <MobileSheet open dismissible={false} title="内层" onClose={noop}>
            <input id="inner-auto" autoFocus />
          </MobileSheet>
        ) : null}
      </div>
    );
    act(() => { root.render(tree(false)); });
    act(() => { host.querySelector<HTMLButtonElement>("#outer-btn")!.focus(); });
    act(() => { root.render(tree(true)); });
    expect(active()).toBe(host.querySelector("#inner-auto"));
  });
});

describe("菜单与确认框共用焦点圈闭", () => {
  it("MobileSheetMenu：菜单项首尾循环，未展开子菜单 inert 且不参与循环", () => {
    const items = [
      { id: "a", label: "甲", children: [{ id: "a1", label: "甲一" }] },
      { id: "b", label: "乙" },
    ];
    act(() => {
      root.render(<MobileSheetMenu open items={items} onClose={noop} onSelect={noop} />);
    });
    flushFrames();
    const panel = host.querySelector<HTMLElement>(".mb-menusheet")!;
    const submenu = panel.querySelector<HTMLElement>(".mb-menusheet__submenu")!;
    expect(submenu.hasAttribute("inert")).toBe(true);
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>(".mb-menusheet > .mb-menusheet__items > .mb-menusheet__item")];
    expect(buttons).toHaveLength(2);
    expect(tabbableInSurface(panel)).toEqual(buttons);
    expect(active()).toBe(panel);
    pressTab(panel);
    expect(active()).toBe(buttons[0]);
    pressTab(buttons[0], true);
    expect(active()).toBe(buttons[1]);
    pressTab(buttons[1]);
    expect(active()).toBe(buttons[0]);
  });

  it("ConfirmHost：确认/取消首尾循环", async () => {
    act(() => { root.render(<ConfirmHost />); });
    let resolved: boolean | null = null;
    act(() => {
      void confirmMobile({ title: "删除？", body: "不可恢复" }).then((ok) => { resolved = ok; });
    });
    flushFrames();
    const panel = host.querySelector<HTMLElement>(".mb-actionsheet")!;
    const confirm = panel.querySelector<HTMLButtonElement>(".mb-actionsheet__item")!;
    const cancel = panel.querySelector<HTMLButtonElement>(".mb-actionsheet__cancel")!;
    expect(active()).toBe(panel);
    pressTab(panel);
    expect(active()).toBe(confirm);
    pressTab(confirm, true);
    expect(active()).toBe(cancel);
    pressTab(cancel);
    expect(active()).toBe(confirm);

    // 收尾：点击取消并用 transitionend 结束退场，避免模块级 pending 残留到后续用例。
    act(() => { cancel.click(); });
    const end = new Event("transitionend", { bubbles: true });
    Object.defineProperty(end, "propertyName", { value: "transform" });
    act(() => { panel.dispatchEvent(end); });
    await act(async () => { await Promise.resolve(); });
    expect(resolved).toBe(false);
  });
});
