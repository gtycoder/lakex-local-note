// @vitest-environment jsdom
/**
 * 内联数据表卡：桌面下拉迁移到 AdaptiveSelect / NativeSelect / Select 原语（261227，审计动作 10）。
 *
 * 钉：
 *  ① 桌面 4 个原生 select 全部走 AdaptiveSelect：支持 base-select 时是 .ln-select--native，
 *     不支持时同位置回退 .ln-select + .ln-menu（自有弹层，键盘/Esc 后焦点回触发器）；
 *  ② 卡片只用自己的 .lake-data-table__card-select* 修饰类约束宽度，不覆盖 .ln-* 原语；
 *  ③ 看板卡片里的下拉不冒泡到卡片主体（不误开记录面板），改值仍写 onCellChange + onFlush；
 *  ④ 移动端编辑态继续用原生 select（自有样式层，不加载桌面 kit/overlay）。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KanbanView } from "./dataTableCard/KanbanView";
import { DataTableCardEditor, createDataTableValue } from "./dataTableCard";
import { addFieldOfType } from "./dataTableCard/model";
import { updateCell } from "../../core/dataTableCard/ops";
import type { DataTableCardValue } from "../../core/dataTableCard/value";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CARD_CSS = readFileSync(path.join(HERE, "dataTableCard.css"), "utf8");

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const render = (node: JSX.Element): HTMLElement => {
  act(() => { root.render(node); });
  return host;
};

function selectFieldOf(value: DataTableCardValue) {
  return value.fields.find((field) => field.type === "select")!;
}

function selectGridValue(): DataTableCardValue {
  let value = addFieldOfType(createDataTableValue("grid"), "select");
  const field = selectFieldOf(value);
  value = updateCell(value, value.records[0].id, field.id, field.options![0].id);
  return value;
}

function kanbanValue(): DataTableCardValue {
  const base = selectGridValue();
  const field = selectFieldOf(base);
  return {
    ...base,
    views: [{ id: "v-kanban", name: "看板", type: "kanban", kanbanGroupFieldId: field.id }],
    activeViewId: "v-kanban",
  };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => { root.unmount(); });
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("桌面下拉走 AdaptiveSelect 原语", () => {
  it("支持 base-select 时渲染 .ln-select--native（仍是原生 select，但走 kit 的 ::picker 外观）", () => {
    const onUpdate = vi.fn();
    const value = selectGridValue();
    const field = selectFieldOf(value);
    const el = render(createElement(DataTableCardEditor, { cardValue: value, updateCardValue: onUpdate }));
    const select = el.querySelector<HTMLSelectElement>("select.lake-data-table__card-select--cell")!;
    expect(select).not.toBeNull();
    expect(select.className).toContain("ln-select--native");
    expect(select.className).toContain("lake-data-table__card-select");
    expect(el.querySelector(".lake-data-table__card-select-wrap--cell")).not.toBeNull();
    // 当前值来自记录；变更经原生 change 进入卡的值写路径。
    expect(select.value).toBe(field.options![0].id);
    const optionId = field.options![1].id;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    vi.useFakeTimers();
    try {
      act(() => {
        setter.call(select, optionId);
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      act(() => { vi.advanceTimersByTime(350); });
      expect(onUpdate).toHaveBeenCalled();
      const next = onUpdate.mock.calls[onUpdate.mock.calls.length - 1][0] as DataTableCardValue;
      expect(next.records[0].values[field.id]).toBe(optionId);
    } finally {
      vi.useRealTimers();
    }
  });

  it("不支持 base-select 时回退 Select：自有菜单 portal 到 body，Esc 关闭并把焦点还给触发器", () => {
    vi.stubGlobal("CSS", { supports: () => false });
    const value = selectGridValue();
    const field = selectFieldOf(value);
    const optionId = field.options![1].id;
    const onUpdate = vi.fn();
    vi.useFakeTimers();
    try {
      const el = render(createElement("div", { className: "app-shell" }, createElement("div", { className: "lake-editor-mount" }, createElement(DataTableCardEditor, { cardValue: value, updateCardValue: onUpdate }))));
      expect(el.querySelector("select")).toBeNull();
      const trigger = el.querySelector<HTMLButtonElement>("button.lake-data-table__card-select--cell")!;
      expect(trigger).not.toBeNull();
      expect(trigger.className).toContain("ln-select");
      expect(trigger.tagName).toBe("BUTTON");
      act(() => { trigger.click(); });
      const menu = document.querySelector<HTMLElement>(".ln-menu");
      expect(menu).not.toBeNull();
      expect(el.contains(menu)).toBe(false); // 浮层在 body 层，不被编辑器内容卡裁切
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      });
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(trigger);
      act(() => { vi.advanceTimersByTime(200); });
      expect(document.querySelector(".ln-menu")).toBeNull();
      // 重新打开并选中一项：值写入单元格。
      act(() => { trigger.click(); });
      const option = [...document.querySelectorAll<HTMLButtonElement>(".ln-select__item")].find((item) => item.textContent?.includes(field.options![1].name))!;
      act(() => { option.click(); });
      act(() => { vi.advanceTimersByTime(400); });
      expect(onUpdate).toHaveBeenCalled();
      const next = onUpdate.mock.calls[onUpdate.mock.calls.length - 1][0] as DataTableCardValue;
      expect(next.records[0].values[field.id]).toBe(optionId);
      expect(document.activeElement).toBe(trigger);
    } finally {
      vi.useRealTimers();
    }
  });

  it("看板卡片分组下拉用原语且不冒泡打开记录面板；改值写 onCellChange + onFlush", () => {
    vi.stubGlobal("CSS", { supports: () => false });
    const value = kanbanValue();
    const field = selectFieldOf(value);
    const optionId = field.options![1].id;
    const onOpenRecord = vi.fn();
    const onCellChange = vi.fn();
    const onFlush = vi.fn();
    const el = render(createElement(KanbanView, { value, mode: "edit", onOpenRecord, onCellChange, onFlush }));
    const card = el.querySelector<HTMLElement>('article[data-record-id="' + value.records[0].id + '"]')!;
    const trigger = card.querySelector<HTMLButtonElement>(".lake-data-table__card-select--card")!;
    expect(trigger).not.toBeNull();
    act(() => { trigger.click(); });
    expect(onOpenRecord).not.toHaveBeenCalled();
    const option = [...document.querySelectorAll<HTMLButtonElement>(".ln-select__item")].find((item) => item.textContent?.includes(field.options![1].name))!;
    act(() => { option.click(); });
    expect(onOpenRecord).not.toHaveBeenCalled();
    expect(onCellChange).toHaveBeenCalledWith(value.records[0].id, field.id, optionId);
    expect(onFlush).toHaveBeenCalledTimes(1);
  });
});

describe("编辑器内容卡样式边界", () => {
  it("宽度/排版的修饰类只约束本卡下拉，不写 .ln-* 原语覆盖（不污染壳层或其他内容区）", () => {
    expect(CARD_CSS).toContain(".lake-data-table__card-select--cell { width: 100%; min-width: 0; max-width: 100%; }");
    expect(CARD_CSS).toContain(".lake-data-table__card-select-wrap--config,");
    expect(CARD_CSS).toContain(".lake-data-table__card-select--config,");
    expect(CARD_CSS).toMatch(/\.lake-data-table__card-select--config,\n\.lake-data-table__card-select--card \{ width: auto; min-width: 0; max-width: 220px; \}/);
    // 卡 CSS 不能直接改写桌面原语（否则本卡 chunk 加载时会以未分层规则污染全站）。
    const cssNoComments = CARD_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(cssNoComments).not.toMatch(/\.ln-(select|menu|btn|input|iconbtn)\b/);
  });

  it("移动端仍用原生 select（自有样式层）；桌面卡不渲染 .lake-data-table__select", () => {
    document.body.classList.add("lake-mobile");
    const value = kanbanValue();
    const mobileEl = render(createElement(KanbanView, { value, mode: "edit", mobile: true, onCellChange: vi.fn() }));
    const native = mobileEl.querySelector<HTMLSelectElement>("select.lake-data-table__select--card")!;
    expect(native).not.toBeNull();
    expect(native.className).toContain("lake-data-table__select lake-data-table__select--card");
    expect(mobileEl.querySelector(".lake-data-table__card-select")).toBeNull();
    document.body.classList.remove("lake-mobile");
    const desktopEl = render(createElement(KanbanView, { value, mode: "edit", onCellChange: vi.fn() }));
    expect(desktopEl.querySelector(".lake-data-table__select")).toBeNull();
    expect(desktopEl.querySelector(".lake-data-table__card-select--card")).not.toBeNull();
  });
});
