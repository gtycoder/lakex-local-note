// @vitest-environment jsdom
/**
 * 画册卡片右键菜单（261218）：
 * - 右键卡片/封面 → 一条与网格行菜单分离的 5 项记录菜单（向左/向右插入记录、复制记录、展开记录（Space）、删除记录）；
 * - 菜单状态复用 rowCtx/rowMenuPos（不另起一套浮层），readOnly 不弹菜单；
 * - 切视图/切表/进入只读自动关 rowCtx；网格旧多选区不能把画册「删除记录」变成多删。
 * - 菜单打开时 Space = 展开记录（输入区/菜单内/浮层不抢 Space）。
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BitableEditor, type BitableEditorProps } from "./BitableEditor";
import { closeImagePreview, subscribeImagePreview, type ImagePreviewState } from "../editor/imagePreview";

const ts = "2026-09-01T00:00:00.000Z";

interface SavedRecord { id: string; values: Record<string, unknown> }
interface SavedDoc { tables: Array<{ records: SavedRecord[] }> }

function galleryBody(): string {
  return JSON.stringify({
    kind: "bitable", version: 1, activeTableId: "t1",
    tables: [
      {
        id: "t1", name: "画册表",
        fields: [
          { id: "f-title", name: "标题", type: "text" },
          { id: "f-cover", name: "封面", type: "image" },
        ],
        records: [
          { id: "r1", values: { "f-title": "甲", "f-cover": [{ file: "a.png", name: "a.png", size: 1 }] }, createdAt: ts, updatedAt: ts },
          { id: "r2", values: { "f-title": "乙", "f-cover": [{ file: "b.png", name: "b.png", size: 1 }] }, createdAt: ts, updatedAt: ts },
          { id: "r3", values: { "f-title": "丙" }, createdAt: ts, updatedAt: ts },
        ],
        views: [
          { id: "v-gallery", name: "画册", type: "gallery", galleryCoverFieldId: "f-cover" },
          { id: "v-grid", name: "表格", type: "grid" },
        ],
        activeViewId: "v-gallery",
      },
      {
        id: "t2", name: "第二张表",
        fields: [{ id: "t2-f", name: "文本", type: "text" }],
        records: [],
        views: [{ id: "t2-v", name: "表格", type: "grid" }],
        activeViewId: "t2-v",
      },
    ],
  });
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) { return this.classList.contains("bt-grid-wrap") ? 600 : 36; });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(900);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});

afterEach(() => {
  vi.useRealTimers();
  act(() => closeImagePreview());
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function props(overrides: Partial<BitableEditorProps> = {}): BitableEditorProps {
  return { noteId: "gallery-menu", content: galleryBody(), visible: true, readOnly: false, onChange: vi.fn(), ...overrides };
}

function cards(): HTMLElement[] {
  return Array.from(host.querySelectorAll<HTMLElement>(".bt-gallery-card"));
}

function menu(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".bt-row-menu");
}

function menuItems(): HTMLButtonElement[] {
  return Array.from(document.querySelectorAll<HTMLButtonElement>(".bt-row-menu [role=\"menuitem\"]"));
}

function openMenu(recordId = "r2"): MouseEvent {
  const card = host.querySelector<HTMLElement>(".bt-gallery-card[data-record-id=\"" + recordId + "\"]");
  if (!card) throw new Error("gallery card not found: " + recordId);
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 90 });
  act(() => { card.dispatchEvent(event); });
  return event;
}

function clickMenuItem(label: string): void {
  const item = menuItems().find((button) => button.textContent?.trim() === label);
  if (!item) throw new Error("menu item not found: " + label + "; have: " + menuItems().map((b) => b.textContent?.trim()).join("|"));
  act(() => { item.click(); });
}

function flushChange(): void {
  act(() => { vi.advanceTimersByTime(801); });
}

function savedRecords(change: ReturnType<typeof vi.fn>): SavedRecord[] {
  const raw = change.mock.calls.at(-1)?.[0] as string | undefined;
  if (!raw) throw new Error("onChange was not called");
  return (JSON.parse(raw) as SavedDoc).tables[0].records;
}

function switchView(index: number): void {
  const tab = host.querySelectorAll<HTMLButtonElement>(".bt-view-name")[index];
  if (!tab) throw new Error("view tab not found: " + index);
  act(() => { tab.click(); });
}

describe("多维表画册右键菜单", () => {
  it("右键卡片 → 5 项菜单且顺序/文案正确；不再出现网格的复制/粘贴", () => {
    act(() => root.render(createElement(BitableEditor, props())));
    expect(cards()).toHaveLength(3);
    const event = openMenu("r2");
    expect(event.defaultPrevented).toBe(true);
    const items = menuItems();
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      "向左插入记录", "向右插入记录", "复制记录", "展开记录（Space）", "删除记录",
    ]);
    expect(items.every((item) => item.getAttribute("role") === "menuitem")).toBe(true);
    expect(items[3].getAttribute("aria-keyshortcuts")).toBe("Space");
    expect(menu()?.className).toContain("bt-row-menu");
  });

  it("向左插入记录 → 锚点前的空白记录（默认值），菜单关闭", () => {
    const change = vi.fn();
    act(() => root.render(createElement(BitableEditor, props({ onChange: change }))));
    openMenu("r2");
    clickMenuItem("向左插入记录");
    expect(menu()).toBeNull();
    flushChange();
    const records = savedRecords(change);
    expect(records.map((record) => record.id)).toEqual(["r1", expect.stringMatching(/^rec/), "r2", "r3"]);
    expect(records[1].id).not.toBe("r2");
    expect(records[1].values["f-title"]).toBeUndefined();
  });

  it("向右插入记录 → 锚点后的空白记录", () => {
    const change = vi.fn();
    act(() => root.render(createElement(BitableEditor, props({ onChange: change }))));
    openMenu("r2");
    clickMenuItem("向右插入记录");
    flushChange();
    const records = savedRecords(change);
    expect(records.map((record) => record.id)).toEqual(["r1", "r2", expect.stringMatching(/^rec/), "r3"]);
    expect(records[3].id).toBe("r3");
  });

  it("复制记录 → 源后追加、源值深拷贝、新 id", () => {
    const change = vi.fn();
    act(() => root.render(createElement(BitableEditor, props({ onChange: change }))));
    openMenu("r2");
    clickMenuItem("复制记录");
    flushChange();
    const records = savedRecords(change);
    expect(records.map((record) => record.id)).toEqual(["r1", "r2", expect.stringMatching(/^rec/), "r3"]);
    expect(records[2].id).not.toBe("r2");
    expect(records[2].values).toEqual(records[1].values);
    expect(records[2].values["f-cover"]).not.toBe(records[1].values["f-cover"]);
  });

  it("展开记录 → 打开记录详情抽屉（菜单关闭，不写正文）", () => {
    const change = vi.fn();
    act(() => root.render(createElement(BitableEditor, props({ onChange: change }))));
    openMenu("r2");
    clickMenuItem("展开记录（Space）");
    expect(menu()).toBeNull();
    const drawer = document.querySelector<HTMLElement>(".bt-drawer");
    expect(drawer).not.toBeNull();
    expect(drawer!.textContent).toContain("乙");
    flushChange();
    expect(change).not.toHaveBeenCalled();
  });

  it("删除记录 → 只删当前右键的记录（不依赖旧多选区）", () => {
    const change = vi.fn();
    act(() => root.render(createElement(BitableEditor, props({ onChange: change }))));
    openMenu("r2");
    clickMenuItem("删除记录");
    expect(menu()).toBeNull();
    flushChange();
    expect(savedRecords(change).map((record) => record.id)).toEqual(["r1", "r3"]);
  });

  it("右键封面同样出菜单，且不打开图片预览", () => {
    const previews: Array<ImagePreviewState | null> = [];
    const unsubscribe = subscribeImagePreview((state) => previews.push(state));
    try {
      act(() => root.render(createElement(BitableEditor, props())));
      const cover = host.querySelector<HTMLButtonElement>(".bt-gallery-card[data-record-id=\"r1\"] .bt-gallery-cover");
      expect(cover).not.toBeNull();
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 50 });
      act(() => { cover!.dispatchEvent(event); });
      expect(event.defaultPrevented).toBe(true);
      expect(menuItems()).toHaveLength(5);
      expect(previews).toHaveLength(0);
    } finally {
      unsubscribe();
    }
  });

  it("菜单打开时 Space 展开记录并关菜单；输入区、菜单内、图片预览层不抢 Space", () => {
    act(() => root.render(createElement(BitableEditor, props())));
    openMenu("r2");
    const input = document.createElement("input");
    document.body.append(input);
    const inputEvent = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    act(() => { input.dispatchEvent(inputEvent); });
    expect(inputEvent.defaultPrevented).toBe(false);
    expect(document.querySelector(".bt-drawer")).toBeNull();
    expect(menu()).not.toBeNull();
    input.remove();

    const firstItem = menuItems()[0];
    const itemEvent = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    act(() => { firstItem.dispatchEvent(itemEvent); });
    expect(itemEvent.defaultPrevented).toBe(false);
    expect(document.querySelector(".bt-drawer")).toBeNull();
    expect(menu()).not.toBeNull();

    const fakeLightbox = document.createElement("div");
    fakeLightbox.className = "image-lightbox";
    document.body.append(fakeLightbox);
    const blocked = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    act(() => { document.dispatchEvent(blocked); });
    expect(blocked.defaultPrevented).toBe(false);
    expect(document.querySelector(".bt-drawer")).toBeNull();
    fakeLightbox.remove();

    const event = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    act(() => { document.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(true);
    expect(menu()).toBeNull();
    expect(document.querySelector(".bt-drawer")?.textContent).toContain("乙");
  });

  it("readOnly：不弹菜单、不 preventDefault；切只读关已开菜单；点卡片仍开只读详情", () => {
    const change = vi.fn();
    const p = props({ onChange: change });
    act(() => root.render(createElement(BitableEditor, p)));
    openMenu("r2");
    expect(menu()).not.toBeNull();
    act(() => root.render(createElement(BitableEditor, { ...p, readOnly: true })));
    expect(menu()).toBeNull();

    const event = openMenu("r2");
    expect(event.defaultPrevented).toBe(false);
    expect(menu()).toBeNull();
    const card = host.querySelector<HTMLElement>(".bt-gallery-card[data-record-id=\"r2\"]");
    act(() => { card!.click(); });
    expect(document.querySelector(".bt-drawer")).not.toBeNull();
    flushChange();
    expect(change).not.toHaveBeenCalled();
  });

  it("切视图 / 切表都会关闭已开的 rowCtx 菜单", () => {
    act(() => root.render(createElement(BitableEditor, props())));
    openMenu("r2");
    expect(menu()).not.toBeNull();
    switchView(1);
    expect(menu()).toBeNull();

    switchView(0);
    openMenu("r2");
    expect(menu()).not.toBeNull();
    const tableItems = host.querySelectorAll<HTMLElement>(".bt-table-item");
    expect(tableItems).toHaveLength(2);
    act(() => { tableItems[1].click(); });
    expect(menu()).toBeNull();
  });

  it("网格多选后切到画册：右键删除只删目标记录，不沿用旧多选区", () => {
    const change = vi.fn();
    act(() => root.render(createElement(BitableEditor, props({ onChange: change }))));
    switchView(1);
    // 先选一个网格单元格（旧 cellSel 会留下非空 cellRange；画册菜单不得把它变成「复制/粘贴」）。
    const cell = host.querySelector<HTMLElement>("td[data-field-id]")!;
    act(() => {
      cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
    const checks = host.querySelectorAll<HTMLInputElement>(".bt-row-check");
    expect(checks).toHaveLength(3);
    act(() => { checks[0].click(); });
    act(() => { checks[1].click(); });
    expect(host.textContent).toContain("选择 2 行");
    switchView(0);
    expect(cards()).toHaveLength(3);
    openMenu("r2");
    expect(menuItems().map((item) => item.textContent?.trim())).toEqual([
      "向左插入记录", "向右插入记录", "复制记录", "展开记录（Space）", "删除记录",
    ]);
    clickMenuItem("删除记录");
    flushChange();
    expect(savedRecords(change).map((record) => record.id)).toEqual(["r1", "r3"]);
  });
});
