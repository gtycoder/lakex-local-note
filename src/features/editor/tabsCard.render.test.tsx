// @vitest-environment jsdom
/** 页签卡交互护栏：思源同款页签切换 / 双击改名 / ＋新增 / 删除 / 内容编辑（300ms 防抖）。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabsCardEditor, TabsCardViewer, TABS_COMMIT_DEBOUNCE_MS } from "./tabsCard";
import { decodeTabsCardValue, type TabsCardValue } from "../../core/tabsCard";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const sample = (): TabsCardValue => ({
  version: 1,
  tabs: [
    { title: "我的心页面", content: "第一页内容" },
    { title: "第二页", content: "第二页内容" },
  ],
  active: 0,
});

function mount(value: TabsCardValue = sample()) {
  const updateCardValue = vi.fn();
  act(() => root.render(<TabsCardEditor cardValue={value} updateCardValue={updateCardValue} />));
  return { updateCardValue };
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function tabEls(): HTMLButtonElement[] {
  return [...host.querySelectorAll<HTMLButtonElement>(".lake-tabs-card__tab")];
}

describe("TabsCardEditor", () => {
  it("默认渲染两页签，第一页选中；空标题显示占位「页签项块」", () => {
    mount({ version: 1, tabs: [{ title: "", content: "" }, { title: "", content: "" }], active: 0 });
    const tabs = tabEls();
    expect(tabs).toHaveLength(2);
    expect(tabs[0].textContent).toBe("页签项块");
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[1].getAttribute("aria-selected")).toBe("false");
    expect(host.querySelector("textarea")!.value).toBe("");
  });

  it("点击页签切换选中页与 textarea 内容，并写 active 到卡值", () => {
    const { updateCardValue } = mount();
    act(() => tabEls()[1].click());
    expect(tabEls()[1].getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector("textarea")!.value).toBe("第二页内容");
    expect(updateCardValue).toHaveBeenCalledWith(expect.objectContaining({ active: 1 }));
  });

  it("在内容 textarea 输入后 300ms 才写卡值（不在组合期间写）", () => {
    const { updateCardValue } = mount();
    const textarea = host.querySelector("textarea")!;
    act(() => setNativeValue(textarea, "改过的第一页"));
    expect(updateCardValue).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(TABS_COMMIT_DEBOUNCE_MS));
    expect(updateCardValue).toHaveBeenCalledTimes(1);
    expect(updateCardValue.mock.calls[0][0].tabs[0].content).toBe("改过的第一页");
  });

  it("输入实时回显 textarea；失焦立即 flush，不等 300ms", () => {
    const { updateCardValue } = mount();
    const textarea = host.querySelector("textarea")!;
    act(() => textarea.focus());
    act(() => setNativeValue(textarea, "失焦保存"));
    expect(textarea.value).toBe("失焦保存");
    expect(updateCardValue).not.toHaveBeenCalled();
    act(() => textarea.blur());
    expect(updateCardValue).toHaveBeenCalledTimes(1);
    expect(updateCardValue.mock.calls[0][0].tabs[0].content).toBe("失焦保存");
    act(() => vi.advanceTimersByTime(TABS_COMMIT_DEBOUNCE_MS));
    expect(updateCardValue).toHaveBeenCalledTimes(1);
  });

  it("切页前 flush 当前页的待写输入，并写新 active", () => {
    const { updateCardValue } = mount();
    act(() => setNativeValue(host.querySelector("textarea")!, "第一页待写"));
    act(() => tabEls()[1].click());
    expect(updateCardValue).toHaveBeenCalledTimes(1);
    expect(updateCardValue.mock.calls[0][0]).toMatchObject({ active: 1 });
    expect(updateCardValue.mock.calls[0][0].tabs[0].content).toBe("第一页待写");
    expect(host.querySelector("textarea")!.value).toBe("第二页内容");
    act(() => vi.advanceTimersByTime(TABS_COMMIT_DEBOUNCE_MS));
    expect(updateCardValue).toHaveBeenCalledTimes(1);
  });

  it("IME 组合期间只记 pending，compositionend 后再排 300ms 写卡值", () => {
    const { updateCardValue } = mount();
    const textarea = host.querySelector("textarea")!;
    act(() => { textarea.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); });
    act(() => setNativeValue(textarea, "第一页内容输入中"));
    act(() => vi.advanceTimersByTime(TABS_COMMIT_DEBOUNCE_MS * 2));
    expect(updateCardValue).not.toHaveBeenCalled();
    expect(textarea.value).toBe("第一页内容输入中");
    act(() => { textarea.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "输入中" })); });
    expect(updateCardValue).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(TABS_COMMIT_DEBOUNCE_MS));
    expect(updateCardValue).toHaveBeenCalledTimes(1);
    expect(updateCardValue.mock.calls[0][0].tabs[0].content).toBe("第一页内容输入中");
  });

  it("卸载时 flush 最后一个防抖窗口里的输入", () => {
    const ownHost = document.createElement("div");
    document.body.append(ownHost);
    const ownRoot = createRoot(ownHost);
    const updateCardValue = vi.fn();
    act(() => ownRoot.render(<TabsCardEditor cardValue={sample()} updateCardValue={updateCardValue} />));
    const textarea = ownHost.querySelector("textarea")!;
    act(() => setNativeValue(textarea, "卸载前保存"));
    expect(updateCardValue).not.toHaveBeenCalled();
    act(() => ownRoot.unmount());
    expect(updateCardValue).toHaveBeenCalledTimes(1);
    expect(updateCardValue.mock.calls[0][0].tabs[0].content).toBe("卸载前保存");
    ownHost.remove();
  });

  it("双击标题进入输入框；Enter 提交改名并写卡值", () => {
    const { updateCardValue } = mount();
    act(() => tabEls()[0].dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    const input = host.querySelector<HTMLInputElement>(".lake-tabs-card__title-input")!;
    expect(input).not.toBeNull();
    act(() => setNativeValue(input, "我的新页面"));
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(updateCardValue).toHaveBeenCalledWith(expect.objectContaining({ tabs: expect.arrayContaining([expect.objectContaining({ title: "我的新页面" })]) }));
    expect(host.querySelector(".lake-tabs-card__title-input")).toBeNull();
  });

  it("Esc 放弃改名，不改卡值", () => {
    const { updateCardValue } = mount();
    act(() => tabEls()[0].dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    const input = host.querySelector<HTMLInputElement>(".lake-tabs-card__title-input")!;
    act(() => setNativeValue(input, "不想保存"));
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(updateCardValue).not.toHaveBeenCalled();
    expect(tabEls()[0].textContent).toBe("我的心页面");
  });

  it("标题输入 IME 组合期按 Enter 不提交改名", () => {
    const { updateCardValue } = mount();
    act(() => tabEls()[0].dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    const input = host.querySelector<HTMLInputElement>(".lake-tabs-card__title-input")!;
    act(() => setNativeValue(input, "组合中"));
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true })));
    expect(host.querySelector(".lake-tabs-card__title-input")).not.toBeNull();
    expect(updateCardValue).not.toHaveBeenCalled();
  });

  it("点 ＋ 新增页签：追加到末尾、立即选中并进入标题编辑；删除页签保留至少一页", () => {
    const { updateCardValue } = mount();
    act(() => host.querySelector<HTMLButtonElement>(".lake-tabs-card__add")!.click());
    expect(tabEls().length + (host.querySelector(".lake-tabs-card__title-input") ? 1 : 0)).toBe(3);
    expect(host.querySelector<HTMLInputElement>(".lake-tabs-card__title-input")).not.toBeNull();
    expect(updateCardValue.mock.calls.at(-1)![0].active).toBe(2);
    act(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    expect(tabEls()).toHaveLength(3);
    act(() => host.querySelector<HTMLButtonElement>(".lake-tabs-card__tab-remove")!.click());
    expect(tabEls()).toHaveLength(2);
  });

  it("键盘 ArrowRight 切到下一页", () => {
    const { updateCardValue } = mount();
    act(() => tabEls()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(updateCardValue.mock.calls.at(-1)![0].active).toBe(1);
    expect(host.querySelector("textarea")!.value).toBe("第二页内容");
  });

  it("外部 cardValue 更新时同步选中页与 textarea 内容", () => {
    const updateCardValue = vi.fn();
    act(() => root.render(<TabsCardEditor cardValue={sample()} updateCardValue={updateCardValue} />));
    const next: TabsCardValue = {
      version: 1,
      tabs: [{ title: "外部 A", content: "外部内容 A" }, { title: "外部 B", content: "外部内容 B" }],
      active: 1,
    };
    act(() => root.render(<TabsCardEditor cardValue={next} updateCardValue={updateCardValue} />));
    expect(tabEls()[1].getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector("textarea")!.value).toBe("外部内容 B");
  });

  it("contentchange 时从 kernel.document.getNodeById 读回卡值（撤销/重做）", () => {
    const card = document.createElement("ne-card");
    card.id = "tabs-card-1";
    document.body.append(card);
    card.append(host);
    let onContentChange: (() => void) | undefined;
    const getNodeById = vi.fn(() => ({
      attrs: { value: { version: 1, tabs: [{ title: "你好", content: "撤销回来" }, { title: "二", content: "" }], active: 0 } },
    }));
    const editor = {
      on: vi.fn((event: string, listener: () => void) => { if (event === "contentchange") onContentChange = listener; }),
      off: vi.fn(),
      kernel: { document: { getNodeById } },
    };
    const updateCardValue = vi.fn();
    act(() => root.render(<TabsCardEditor editor={editor} cardValue={sample()} updateCardValue={updateCardValue} />));
    expect(editor.on).toHaveBeenCalledWith("contentchange", expect.any(Function));
    act(() => onContentChange?.());
    expect(getNodeById).toHaveBeenCalledWith("tabs-card-1");
    expect(host.querySelector("textarea")!.value).toBe("撤销回来");
  });

  it("本地 pending 输入存在时，contentchange 不拿旧模型值覆盖", () => {
    const card = document.createElement("ne-card");
    card.id = "tabs-card-2";
    document.body.append(card);
    card.append(host);
    let onContentChange: (() => void) | undefined;
    const stale: TabsCardValue = { version: 1, tabs: [{ title: "旧标题", content: "旧内容" }, { title: "二", content: "" }], active: 0 };
    const editor = {
      on: vi.fn((event: string, listener: () => void) => { if (event === "contentchange") onContentChange = listener; }),
      off: vi.fn(),
      kernel: { document: { getNodeById: () => ({ attrs: { value: stale } }) } },
    };
    const updateCardValue = vi.fn();
    act(() => root.render(<TabsCardEditor editor={editor} cardValue={sample()} updateCardValue={updateCardValue} />));
    act(() => setNativeValue(host.querySelector("textarea")!, "本地新输入"));
    act(() => onContentChange?.());
    expect(host.querySelector("textarea")!.value).toBe("本地新输入");
    act(() => vi.advanceTimersByTime(TABS_COMMIT_DEBOUNCE_MS));
    expect(updateCardValue).toHaveBeenCalledTimes(1);
    expect(updateCardValue.mock.calls[0][0].tabs[0].content).toBe("本地新输入");
  });
});

describe("TabsCardViewer", () => {
  it("只读态可临时切页但不写回；没有输入框 / 添加按钮", () => {
    const value = sample();
    act(() => root.render(<TabsCardViewer cardValue={value} />));
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.querySelector(".lake-tabs-card__add")).toBeNull();
    expect(host.querySelector(".lake-tabs-card__read")?.textContent).toBe("第一页内容");
    expect(host.textContent).toContain("第一页内容");
    act(() => tabEls()[1].click());
    expect(host.textContent).toContain("第二页内容");
    expect(host.textContent).not.toContain("第一页内容");
    expect(decodeTabsCardValue(value).active).toBe(0);
  });

  it("空内容显示 .lake-tabs-card__empty「暂无内容」，不渲染 textarea", () => {
    act(() => root.render(<TabsCardViewer cardValue={{ version: 1, tabs: [{ title: "空页", content: "" }], active: 0 }} />));
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.querySelector(".lake-tabs-card__read")).toBeNull();
    expect(host.querySelector(".lake-tabs-card__empty")?.textContent).toBe("暂无内容");
  });
});

describe("移动端页签卡只读（261226）", () => {
  it("Capacitor 端 editorComponent 直接渲染只读 Viewer，不渲染可编辑 textarea / add / 改名输入", () => {
    const w = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
    w.Capacitor = { isNativePlatform: () => true };
    try {
      const updateCardValue = vi.fn();
      act(() => root.render(<TabsCardEditor cardValue={sample()} updateCardValue={updateCardValue} />));
      expect(host.querySelector(".lake-tabs-card--readonly")).toBeTruthy();
      expect(host.querySelector("textarea")).toBeNull();
      expect(host.querySelector(".lake-tabs-card__add")).toBeNull();
      expect(host.querySelector(".lake-tabs-card__title-input")).toBeNull();
      act(() => tabEls()[1].click());
      expect(host.textContent).toContain("第二页内容");
      expect(updateCardValue).not.toHaveBeenCalled();
    } finally {
      delete w.Capacitor;
    }
  });
});
