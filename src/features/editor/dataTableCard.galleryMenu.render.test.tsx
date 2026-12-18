// @vitest-environment jsdom
/**
 * 文档内联画册右键菜单（261218）：
 * - 编辑态右键画册卡 → 5 项菜单（向左/向右插入记录、复制记录、展开记录（Space）、删除记录），
 *   和「多维表画册」同一语义；只读态不弹菜单、零按钮。
 * - 右键菜单事件不外泄到文档编辑层的 TextContextMenu（stopPropagation）；
 * - menu 开着时 Space = 展开当前菜单的记录；菜单动作各自一次 write。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataTableCardEditor, DataTableCardViewer, createDataTableValue } from "./dataTableCard";
import type { DataTableCardValue } from "../../core/dataTableCard/value";

let host: HTMLDivElement;
let root: Root;

const cards = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(".lake-data-table__gallery-card")];
const menu = () => document.querySelector<HTMLElement>(".lake-data-table__recordmenu");
const menuItems = () => [...document.querySelectorAll<HTMLButtonElement>(".lake-data-table__recordmenu [role='menuitem']")];
const labels = () => menuItems().map((item) => item.textContent?.trim());

function render(node: JSX.Element): HTMLElement {
  act(() => root.render(node));
  return host;
}

function openMenu(el: HTMLElement, index = 0): MouseEvent {
  const card = cards(el)[index];
  if (!card) throw new Error("gallery card not found at " + index);
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 90 });
  act(() => card.dispatchEvent(event));
  return event;
}

function clickItem(label: string): void {
  const item = menuItems().find((button) => button.textContent?.trim() === label);
  if (!item) throw new Error("menu item not found: " + label + "; have " + labels().join(" | "));
  act(() => item.click());
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.classList.remove("lake-mobile");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("文档内联画册：右键记录菜单", () => {
  it("右键弹 5 项菜单（顺序同多维表），并阻止外层 contextmenu 冒泡", () => {
    const outer = vi.fn();
    const el = render(createElement("div", { onContextMenu: outer }, createElement(DataTableCardEditor, { cardValue: createDataTableValue("gallery"), updateCardValue: vi.fn() })));
    const event = openMenu(el);
    expect(event.defaultPrevented).toBe(true);
    expect(outer).not.toHaveBeenCalled();
    expect(labels()).toEqual(["向左插入记录", "向右插入记录", "复制记录", "展开记录（Space）", "删除记录"]);
    expect(document.querySelector(".lake-data-table__record-panel")).toBeNull();
  });

  it("向左/向右插入记录：按锚点原始顺序插空记录（各一次 applyDraft）", () => {
    const original = createDataTableValue("gallery");
    const onUpdate = vi.fn();
    const el = render(createElement(DataTableCardEditor, { cardValue: original, updateCardValue: onUpdate }));
    openMenu(el, 0);
    clickItem("向左插入记录");
    expect(onUpdate).toHaveBeenCalledTimes(1);
    const before = onUpdate.mock.calls[0][0] as DataTableCardValue;
    expect(before.records).toHaveLength(4);
    expect(before.records[1].id).toBe(original.records[0].id);
    expect(before.records[0].id).not.toBe(original.records[0].id);

    openMenu(el, cards(el).length - 1);
    clickItem("向右插入记录");
    expect(onUpdate).toHaveBeenCalledTimes(2);
    const after = onUpdate.mock.calls[1][0] as DataTableCardValue;
    expect(after.records).toHaveLength(5);
    expect(after.records[3].id).toBe(original.records[2].id);
    expect(after.records[4].id).not.toBe(original.records[2].id);
  });

  it("复制记录：新 id、values 深拷贝、插源后；源记录不变", () => {
    const original = createDataTableValue("gallery");
    const onUpdate = vi.fn();
    const el = render(createElement(DataTableCardEditor, { cardValue: original, updateCardValue: onUpdate }));
    openMenu(el, 0);
    clickItem("复制记录");
    expect(onUpdate).toHaveBeenCalledTimes(1);
    const next = onUpdate.mock.calls[0][0] as DataTableCardValue;
    expect(next.records).toHaveLength(4);
    expect(next.records[0]).toEqual(original.records[0]);
    expect(next.records[1].id).not.toBe(original.records[0].id);
    expect(next.records[1].values).toEqual(original.records[0].values);
  });

  it("删除记录：删掉当前记录；展开记录打开面板", () => {
    const original = createDataTableValue("gallery");
    const onUpdate = vi.fn();
    const el = render(createElement(DataTableCardEditor, { cardValue: original, updateCardValue: onUpdate }));
    openMenu(el, 0);
    clickItem("删除记录");
    expect(onUpdate).toHaveBeenCalledTimes(1);
    const next = onUpdate.mock.calls[0][0] as DataTableCardValue;
    expect(next.records).toHaveLength(2);
    expect(next.records.some((record) => record.id === original.records[0].id)).toBe(false);

    const el2 = render(createElement(DataTableCardEditor, { cardValue: original, updateCardValue: vi.fn() }));
    openMenu(el2, 0);
    clickItem("展开记录（Space）");
    expect(document.querySelector(".lake-data-table__record-panel")).not.toBeNull();
    expect(menu()).toBeNull();
  });

  it("菜单开着时 Space 展开当前记录并关菜单（输入区 / 菜单自身不抢）", () => {
    const original = createDataTableValue("gallery");
    const el = render(createElement(DataTableCardEditor, { cardValue: original, updateCardValue: vi.fn() }));
    openMenu(el, 1);
    const event = new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });
    act(() => document.body.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(menu()).toBeNull();
    expect(document.querySelector(".lake-data-table__record-panel")).not.toBeNull();
  });

  it("只读画册不弹右键菜单", () => {
    const value = createDataTableValue("gallery");
    const el = render(createElement(DataTableCardViewer, { cardValue: value }));
    const card = cards(el)[0];
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    act(() => card.dispatchEvent(event));
    expect(menu()).toBeNull();
  });

  it("移动端编辑态不弹桌面右键菜单（移动端不加载 overlay.css/kit.css）", () => {
    document.body.classList.add("lake-mobile");
    try {
      const el = render(createElement(DataTableCardEditor, { cardValue: createDataTableValue("gallery"), updateCardValue: vi.fn() }));
      const event = openMenu(el);
      expect(event.defaultPrevented).toBe(false);
      expect(menu()).toBeNull();
    } finally {
      document.body.classList.remove("lake-mobile");
    }
  });
});
