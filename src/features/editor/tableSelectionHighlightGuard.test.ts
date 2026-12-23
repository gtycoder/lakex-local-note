// @vitest-environment jsdom
/**
 * 261211 用户报障护栏：Electron 44 里内核删除按钮的 mouseleave 不派发，
 * 悬停删除后 ne-ui-selection-highlight-* 会永久留在 ne-table-wrap 上，
 * 之后所有行/列选中都按 danger 色渲染（看起来像「选不中」）。
 * 这里钉住宿主的 pointerout/mouseout/pointerdown/scroll/blur 兜底清理。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupTableSelectionHighlightGuard } from "./tableSelectionHighlightGuard";

let host: HTMLElement;
let wrap: HTMLElement;
let deleteButton: HTMLElement;
let overlay: HTMLElement;
let rowBar: HTMLElement;
let rowController: HTMLElement;
let rowAddButton: HTMLElement;
let columnController: HTMLElement;
let columnAddButton: HTMLElement;
let dispose: (() => void) | null = null;

const HIGHLIGHT = [
  "ne-ui-selection-highlight",
  "ne-ui-selection-highlight-row",
  "ne-ui-selection-highlight-table",
  "ne-ui-selection-highlight-column",
];

function makeFixture(): void {
  document.body.innerHTML = "";
  host = document.createElement("div");
  wrap = document.createElement("ne-table-wrap");
  wrap.className = "ne-table-focus";
  overlay = document.createElement("div");
  overlay.className = "ne-table-highlight";
  overlay.style.display = "block";

  const tableUi = document.createElement("div");
  tableUi.className = "ne-ui-table";
  rowController = document.createElement("div");
  rowController.className = "ne-ui-table-row-controller";
  deleteButton = document.createElement("div");
  deleteButton.className = "ne-ui-table-row-delete-button";
  rowAddButton = document.createElement("div");
  rowAddButton.className = "ne-ui-table-row-add-button";
  rowController.append(deleteButton, rowAddButton);
  columnController = document.createElement("div");
  columnController.className = "ne-ui-table-column-controller";
  columnAddButton = document.createElement("div");
  columnAddButton.className = "ne-ui-table-column-add-button";
  columnController.append(columnAddButton);
  tableUi.append(rowController, columnController);

  const innerWrap = document.createElement("ne-table-inner-wrap");
  const box = document.createElement("ne-table-box");
  rowBar = document.createElement("div");
  rowBar.className = "ne-ui-table-row-bar ne-ui-selected";
  box.append(overlay, rowBar);
  innerWrap.append(box);
  wrap.append(tableUi, innerWrap);
  host.append(wrap);
  document.body.append(host);
  dispose = setupTableSelectionHighlightGuard(host);
}

function stickHighlight(): void {
  wrap.classList.add(...HIGHLIGHT);
  overlay.style.display = "block";
}

function expectCleared(): void {
  for (const cls of HIGHLIGHT) expect(wrap.classList.contains(cls)).toBe(false);
  expect(overlay.style.display).toBe("none");
}

beforeEach(makeFixture);
afterEach(() => {
  dispose?.();
  dispose = null;
  document.body.innerHTML = "";
});

describe("tableSelectionHighlightGuard", () => {
  it("pointerout 离开删除按钮（relatedTarget 在按钮外）清掉残留高亮", () => {
    stickHighlight();
    deleteButton.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: rowBar }));
    expectCleared();
  });

  it("mouseout 同样兜底（部分环境只有 mouseout 没有 pointerout）", () => {
    stickHighlight();
    deleteButton.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: rowBar }));
    expectCleared();
  });

  it("pointerout 仍在按钮内部（relatedTarget 是子节点）不清，避免误伤正常 hover", () => {
    const child = document.createElement("span");
    deleteButton.append(child);
    stickHighlight();
    deleteButton.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: child }));
    for (const cls of HIGHLIGHT) expect(wrap.classList.contains(cls)).toBe(true);
    expect(overlay.style.display).toBe("block");
  });

  it("点击行条前（pointerdown）也清：已残留时点任意非删除区域都能恢复蓝条", () => {
    stickHighlight();
    rowBar.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expectCleared();
  });

  it("pointerdown 落在删除按钮上不清（交给内核 click 的 highlight(false)）", () => {
    stickHighlight();
    deleteButton.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    for (const cls of HIGHLIGHT) expect(wrap.classList.contains(cls)).toBe(true);
    expect(overlay.style.display).toBe("block");
  });

  it("滚动/窗口失焦也收口", () => {
    stickHighlight();
    host.dispatchEvent(new Event("scroll"));
    expectCleared();

    stickHighlight();
    window.dispatchEvent(new Event("blur"));
    expectCleared();
  });

  it("dispose 后不再响应", () => {
    dispose?.();
    dispose = null;
    stickHighlight();
    deleteButton.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: rowBar }));
    for (const cls of HIGHLIGHT) expect(wrap.classList.contains(cls)).toBe(true);
  });

  it("createLakeDocument 真的挂载并随 editor 一起 dispose（防只写模块不接线）", () => {
    const runtime = readFileSync(
      path.resolve(process.cwd(), "src/features/editor/lakeRuntime.ts"),
      "utf8",
    );
    expect(runtime).toContain(
      "appendDisposeExtras(editor, setupTableSelectionHighlightGuard(mount));",
    );
  });

  it("离开行列控制器：代发 mouseleave 让内核原 handler 收起加号（261221 无光标常驻）", () => {
    const leave = vi.fn(() => {
      rowController.classList.remove("ne-add-row-btn-show");
      rowAddButton.style.cssText = "";
    });
    rowController.addEventListener("mouseleave", leave);
    rowController.classList.add("ne-add-row-btn-show");
    rowAddButton.style.cssText = "display: flex;";
    rowAddButton.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
    expect(leave).toHaveBeenCalledTimes(1);
    expect(rowController.classList.contains("ne-add-row-btn-show")).toBe(false);
    expect(rowAddButton.style.display).toBe("");
  });

  it("离开列控制器也能收起；在控制器内部移动不误发 mouseleave", () => {
    const leave = vi.fn(() => columnController.classList.remove("ne-add-column-btn-show"));
    columnController.addEventListener("mouseleave", leave);
    columnController.classList.add("ne-add-column-btn-show");
    columnAddButton.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: columnController }));
    expect(leave).not.toHaveBeenCalled();
    columnAddButton.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body }));
    expect(leave).toHaveBeenCalledTimes(1);
    // 再来的 mouseout（类已清）不重复触发。
    columnAddButton.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it("滚动 / 失焦 / 点其它区域也收残留加号；点控制器本身不先收（click 仍需命中）", () => {
    const leave = vi.fn(() => rowController.classList.remove("ne-add-row-btn-show"));
    rowController.addEventListener("mouseleave", leave);
    rowController.classList.add("ne-add-row-btn-show");
    host.dispatchEvent(new Event("scroll"));
    expect(leave).toHaveBeenCalledTimes(1);
    rowController.classList.add("ne-add-row-btn-show");
    window.dispatchEvent(new Event("blur"));
    expect(leave).toHaveBeenCalledTimes(2);
    rowController.classList.add("ne-add-row-btn-show");
    rowController.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(leave).toHaveBeenCalledTimes(2);
    rowController.classList.remove("ne-add-row-btn-show");
    rowController.classList.add("ne-add-row-btn-show");
    rowBar.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(leave).toHaveBeenCalledTimes(3);
  });

});