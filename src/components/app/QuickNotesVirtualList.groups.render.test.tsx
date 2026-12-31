// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickNotesVirtualList, type QuickNotesLeadingGroup } from "./QuickNotesVirtualList";

/** Q8：时间线日期分段的窗口化护栏（组头/条数、键盘跳转、reveal 不被分组破坏）。 */
class Observer { observe() {} unobserve() {} disconnect() {} }
let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("ResizeObserver", Observer);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function(this: HTMLElement) { return this.classList.contains("quick-notes-virtual-item") ? 64 : 640; });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(640);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, width: 640, height: 640, top: 0, left: 0, right: 640, bottom: 640, toJSON: () => ({}) });
  HTMLElement.prototype.scrollIntoView = () => {};
  HTMLElement.prototype.scrollTo = function(options: ScrollToOptions | number = {}, y?: number) { this.scrollTop = typeof options === "number" ? y ?? 0 : options.top ?? 0; this.dispatchEvent(new Event("scroll")); };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

type Item = { id: string; group: string };
const small: Item[] = [
  { id: "q0", group: "今天" }, { id: "q1", group: "今天" },
  { id: "q2", group: "昨天" },
  { id: "q3", group: "本周" }, { id: "q4", group: "本周" }, { id: "q5", group: "本周" },
];
const large: Item[] = Array.from({ length: 100 }, (_, index) => ({
  id: `q${index}`, group: index < 30 ? "今天" : index < 60 ? "昨天" : "更早",
}));
const groupOf = (item: { id: string }) => { const group = (item as Item).group; return { key: group, label: group }; };
const render = async (items: Item[], revealId: string | null = null) => act(async () => {
  root.render(createElement(QuickNotesVirtualList, {
    items, mode: "timeline", className: "quick-notes-timeline", visible: true, keepIds: [], revealId, onRevealed: () => {}, groupOf,
    renderItem: (item: Item) => createElement("article", { "data-quick-note-id": item.id }, createElement("button", null, item.id)),
  }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});
const key = (element: Element, value: string) => act(() => { element.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true })); });
const heads = () => [...host.querySelectorAll<HTMLElement>(".quick-notes-group-head")];

describe("时间线日期分组（Q8）", () => {
  it("非窗口化：组头显示名称与条数；条目 aria-posinset 仍按条目序号（不含组头）", async () => {
    await render(small);
    expect(heads().map((head) => (head.textContent ?? "").replace(/\s+/g, ""))).toEqual(["今天2条", "昨天1条", "本周3条"]);
    const items = [...host.querySelectorAll<HTMLElement>("[role=listitem]")];
    expect(items.map((row) => row.getAttribute("aria-posinset"))).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(items.every((row) => row.getAttribute("aria-setsize") === "6")).toBe(true);
    expect(host.querySelectorAll(".quick-notes-group-sticky")).toHaveLength(0);
  });

  it("非窗口化：键盘 ↓ 从条目跳到下一条目，组头不参与焦点；reveal 能定位组内条目", async () => {
    await render(small, "q5");
    expect(host.querySelector('[data-quick-note-id="q5"]')).not.toBeNull();
    const first = host.querySelector<HTMLButtonElement>("[data-quick-note-id=\"q0\"] button")!;
    act(() => first.focus());
    key(first, "ArrowDown");
    expect(document.activeElement?.textContent).toBe("q1");
    key(document.activeElement!, "ArrowDown");
    // 跨过「昨天」组头，直接到下一条目 q2
    expect(document.activeElement?.textContent).toBe("q2");
    key(document.activeElement!, "End");
    expect(document.activeElement?.textContent).toBe("q5");
  });

  it("窗口化（100 条）：仍只挂载视口附近行；组头作为行参与窗口化；reveal / End 不被分组破坏", async () => {
    await render(large, "q90");
    expect(host.querySelector('[data-quick-note-id="q90"]')).not.toBeNull();
    expect(host.querySelector('[aria-setsize="100"]')).not.toBeNull();
    expect(host.querySelectorAll("[data-quick-note-id]").length).toBeLessThan(80);
    // 组头作为普通行参与窗口化（首组「今天」在首屏范围内）；sticky 覆盖层只在滚动后出现
    expect(heads().length).toBeGreaterThan(0);
    expect(heads().map((head) => head.textContent ?? "").join("")).toContain("今天");
    expect(heads().every((head) => !head.closest("[data-quick-note-id]"))).toBe(true);
    const first = host.querySelector<HTMLButtonElement>("[data-quick-note-id] button")!;
    act(() => first.focus());
    key(first, "End");
    expect(document.activeElement?.textContent).toBe("q99");
    key(document.activeElement!, "Home");
    expect(document.activeElement?.textContent).toBe("q0");
  });
});

const pinnedSmall: Item[] = [{ id: "p0", group: "置顶" }, { id: "p1", group: "置顶" }];
const restSmall: Item[] = [{ id: "q0", group: "今天" }, { id: "q1", group: "昨天" }];
const renderWith = async (options: { items: Item[]; revealId?: string | null; leadingGroup?: QuickNotesLeadingGroup | null; empty?: import("react").ReactNode }) => act(async () => {
  root.render(createElement(QuickNotesVirtualList, {
    items: options.items, mode: "timeline", className: "quick-notes-timeline", visible: true, keepIds: [], revealId: options.revealId ?? null, onRevealed: () => {}, groupOf,
    leadingGroup: options.leadingGroup ?? null, empty: options.empty,
    renderItem: (item: Item) => createElement("article", { "data-quick-note-id": item.id }, createElement("button", null, item.id)),
  }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});
const rows = () => [...host.querySelectorAll<HTMLElement>("[data-quick-note-id]")];
const rowIds = () => rows().map((row) => row.dataset.quickNoteId);
/** 虚拟列表行容器（aria-* 在 role=listitem 上，条目 article 在其内）。 */
const listItems = () => [...host.querySelectorAll<HTMLElement>('[role="listitem"]')];
const headText = (head: HTMLElement) => (head.textContent ?? "").replace(/\s+/g, "");

describe("可折叠置顶分组（Q4b）", () => {
  it("非窗口化展开：组头是带 aria-expanded/条数的按钮；日期组不重复置顶；键盘/reveal 只走可见集", async () => {
    const toggle = vi.fn();
    await renderWith({ items: [...pinnedSmall, ...restSmall], revealId: "p1", leadingGroup: { key: "置顶", label: "置顶", count: 2, collapsed: false, onToggle: toggle } });
    const head = host.querySelector<HTMLButtonElement>(".quick-notes-group-head--toggle")!;
    expect(head).not.toBeNull();
    expect(head.tagName).toBe("BUTTON");
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(headText(head)).toBe("置顶2条");
    // 置顶组头在首行只出现一次；其余组头仍是不可交互的静态 div
    expect(heads().map(headText)).toEqual(["置顶2条", "今天1条", "昨天1条"]);
    expect(heads()[1]!.tagName).toBe("DIV");
    expect(heads()[1]!.getAttribute("role")).toBe("presentation");
    expect(heads()[1]!.getAttribute("aria-expanded")).toBeNull();
    // DOM 顺序：置顶两条在前，再按日期组；aria 序号仍按条目（不含组头）
    expect(rowIds()).toEqual(["p0", "p1", "q0", "q1"]);
    expect(listItems().map((row) => row.getAttribute("aria-posinset"))).toEqual(["1", "2", "3", "4"]);
    expect(listItems().every((row) => row.getAttribute("aria-setsize") === "4")).toBe(true);
    expect(host.querySelector('[data-quick-note-id="p1"]')).not.toBeNull();
    act(() => head.click());
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("非窗口化折叠：置顶条目不在 DOM；组头如实显示条数；键盘 Home/End 与 aria 只按未置顶的可见集", async () => {
    const toggle = vi.fn();
    await renderWith({ items: restSmall, leadingGroup: { key: "置顶", label: "置顶", count: 2, collapsed: true, onToggle: toggle } });
    const head = host.querySelector<HTMLButtonElement>(".quick-notes-group-head--toggle")!;
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(headText(head)).toBe("置顶2条");
    expect(rowIds()).toEqual(["q0", "q1"]);
    expect(listItems().map((row) => row.getAttribute("aria-posinset"))).toEqual(["1", "2"]);
    expect(listItems().every((row) => row.getAttribute("aria-setsize") === "2")).toBe(true);
    // 组头条数与日期组计数如实保留；置顶行不渲染
    expect(heads().map(headText)).toEqual(["置顶2条", "今天1条", "昨天1条"]);
    expect(rowIds()).not.toContain("p0");
    expect(rowIds()).not.toContain("p1");
    // 键盘导航只在可见集内：Home 不跳回被折叠的置顶项，End 停在本组末条
    const first = host.querySelector<HTMLButtonElement>('[data-quick-note-id="q0"] button')!;
    act(() => first.focus());
    key(first, "Home");
    expect(document.activeElement?.textContent).toBe("q0");
    key(document.activeElement!, "End");
    expect(document.activeElement?.textContent).toBe("q1");
    key(document.activeElement!, "ArrowDown");
    expect(document.activeElement?.textContent).toBe("q1");
    key(document.activeElement!, "Home");
    expect(document.activeElement?.textContent).toBe("q0");
    // 折叠态点击组头 = 请求展开
    act(() => head.click());
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("全部小记都在置顶组且折叠（items 为空）：组头仍渲染在空态之前，不渲染任何条目", async () => {
    const toggle = vi.fn();
    await renderWith({
      items: [],
      leadingGroup: { key: "置顶", label: "置顶", count: 2, collapsed: true, onToggle: toggle },
      empty: createElement("div", { className: "empty-stub" }, "置顶小记已折叠"),
    });
    const head = host.querySelector<HTMLButtonElement>(".quick-notes-group-head--toggle")!;
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(headText(head)).toBe("置顶2条");
    expect(host.querySelector(".empty-stub")?.textContent).toBe("置顶小记已折叠");
    expect(head.nextElementSibling?.className).toContain("empty-stub");
    expect(rows()).toHaveLength(0);
  });

  it("窗口化（>24 条）：组头参与窗口化且可交互；折叠后置顶项不挂载、组头仍在、End/Home 仍按可见集", async () => {
    const toggle = vi.fn();
    const pinnedLarge: Item[] = [0, 1, 2].map((index) => ({ id: `p${index}`, group: "置顶" }));
    const restLarge: Item[] = Array.from({ length: 100 }, (_, index) => ({ id: `q${index}`, group: index < 30 ? "今天" : index < 60 ? "昨天" : "更早" }));
    await renderWith({ items: [...pinnedLarge, ...restLarge], leadingGroup: { key: "置顶", label: "置顶", count: 3, collapsed: false, onToggle: toggle } });
    expect(host.querySelectorAll("[data-quick-note-id]").length).toBeLessThan(90);
    const head = host.querySelector<HTMLButtonElement>(".quick-notes-group-head--toggle")!;
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(headText(head)).toBe("置顶3条");
    expect(host.querySelector('[aria-setsize="103"]')).not.toBeNull();
    // 日期组计数不含置顶条目
    expect(heads().map(headText)).toContain("今天30条");
    expect(rowIds().slice(0, 3)).toEqual(["p0", "p1", "p2"]);
    act(() => head.click());
    expect(toggle).toHaveBeenCalledTimes(1);

    // 折叠后 items 只剩 100 条未置顶：组头仍在首屏、置顶行不挂载
    await renderWith({ items: restLarge, leadingGroup: { key: "置顶", label: "置顶", count: 3, collapsed: true, onToggle: toggle } });
    const collapsedHead = host.querySelector<HTMLButtonElement>(".quick-notes-group-head--toggle")!;
    expect(collapsedHead.getAttribute("aria-expanded")).toBe("false");
    expect(headText(collapsedHead)).toBe("置顶3条");
    expect(host.querySelector('[aria-setsize="100"]')).not.toBeNull();
    expect(host.querySelector('[data-quick-note-id^="p"]')).toBeNull();
    expect(rowIds().every((id) => (id ?? "").startsWith("q"))).toBe(true);
    const first = host.querySelector<HTMLButtonElement>("[data-quick-note-id] button")!;
    act(() => first.focus());
    key(first, "End");
    expect(document.activeElement?.textContent).toBe("q99");
    key(document.activeElement!, "Home");
    expect(document.activeElement?.textContent).toBe("q0");
  });

  it("窗口化滚动后：置顶组的吸顶覆盖层仍是可交互按钮；进入日期组后覆盖层回到 aria-hidden 静态头", async () => {
    const toggle = vi.fn();
    const pinnedLarge: Item[] = [0, 1, 2].map((index) => ({ id: `p${index}`, group: "置顶" }));
    const restLarge: Item[] = Array.from({ length: 100 }, (_, index) => ({ id: `q${index}`, group: index < 30 ? "今天" : index < 60 ? "昨天" : "更早" }));
    await renderWith({ items: [...pinnedLarge, ...restLarge], leadingGroup: { key: "置顶", label: "置顶", count: 3, collapsed: false, onToggle: toggle } });
    const scroller = host.querySelector<HTMLElement>(".quick-notes-timeline")!;
    await act(async () => { scroller.scrollTo({ top: 100 }); await new Promise((resolve) => setTimeout(resolve, 30)); });
    const sticky = host.querySelector<HTMLElement>(".quick-notes-group-sticky")!;
    expect(sticky).not.toBeNull();
    expect(sticky.getAttribute("aria-hidden")).toBeNull();
    const stickyButton = sticky.querySelector<HTMLButtonElement>(".quick-notes-group-head--toggle")!;
    expect(stickyButton).not.toBeNull();
    expect(stickyButton.getAttribute("aria-expanded")).toBe("true");
    expect(headText(stickyButton)).toBe("置顶3条");
    act(() => stickyButton.click());
    expect(toggle).toHaveBeenCalledTimes(1);
    // 滚进日期组：静态组头覆盖层保持 aria-hidden，不能误把日期组头变成可折叠
    await act(async () => { scroller.scrollTo({ top: 2000 }); await new Promise((resolve) => setTimeout(resolve, 30)); });
    const staticSticky = host.querySelector<HTMLElement>(".quick-notes-group-sticky")!;
    expect(staticSticky.getAttribute("aria-hidden")).toBe("true");
    expect(staticSticky.querySelector(".quick-notes-group-head--toggle")).toBeNull();
    expect(headText(staticSticky)).toContain("今天");
  });
});
