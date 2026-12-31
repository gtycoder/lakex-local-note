// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickNoteBatchTagPicker } from "./QuickNoteBatchTagPicker";
import type { QuickNoteTagSummary } from "../../core/quickNoteTags";

const options: QuickNoteTagSummary[] = [
  { id: "t_0000000000000001", name: "灵感", createdAt: "T", updatedAt: "T", count: 3 },
  { id: "t_0000000000000002", name: "项目", createdAt: "T", updatedAt: "T", count: 1 },
  { id: "t_0000000000000003", name: "读书", createdAt: "T", updatedAt: "T", count: 0 },
];
const selectedTagSets = [["t_0000000000000001"], ["t_0000000000000001", "t_0000000000000002"]]; // 灵感=全有；项目=部分有；读书=全无

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let anchor: HTMLButtonElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement("div");
  document.body.append(host);
  anchor = document.createElement("button");
  document.body.append(anchor);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); anchor.remove(); vi.unstubAllGlobals(); });

function render(onConfirm = vi.fn(), onClose = vi.fn()) {
  act(() => root.render(createElement(QuickNoteBatchTagPicker, { anchor, options, selectedTagSets, onConfirm, onClose })));
  return { onConfirm, onClose };
}
const rows = (): HTMLButtonElement[] => [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-batch-tag-picker .quick-note-tag-picker__list button")];
const rowByText = (text: string): HTMLButtonElement => rows().find((button) => (button.textContent ?? "").includes(text))!;
const confirmButton = (): HTMLButtonElement => [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-batch-tag-picker__footer button")].find((button) => button.textContent === "确认")!;
const cancelButton = (): HTMLButtonElement => [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-batch-tag-picker__footer button")].find((button) => button.textContent === "取消")!;

describe("QuickNoteBatchTagPicker（Q2 批量加/移标签）", () => {
  it("独立新写的批量模式：禁新建、全有 / 部分有 / 全无三态并带 aria-checked=mixed", () => {
    render();
    expect(document.body.querySelector(".quick-note-batch-tag-picker")).not.toBeNull();
    expect(rows().map((row) => (row.textContent ?? "").replace(/\s+/g, ""))).toEqual(["灵感全有3", "项目部分有1", "读书全无0"]);
    expect(rowByText("灵感").getAttribute("aria-checked")).toBe("true");
    expect(rowByText("项目").getAttribute("aria-checked")).toBe("mixed");
    expect(rowByText("读书").getAttribute("aria-checked")).toBe("false");
    expect(rowByText("项目").querySelector(".ln-check.is-on")).not.toBeNull();
    expect(rowByText("项目").querySelector(".ln-check.is-on svg")).not.toBeNull();
    // 禁新建：没有「创建标签」行，唯一输入是搜索
    expect(document.body.querySelector(".quick-note-batch-tag-picker")!.textContent).not.toContain("创建标签");
    expect(document.body.querySelectorAll(".quick-note-batch-tag-picker input")).toHaveLength(1);
    expect(document.body.querySelector<HTMLInputElement>(".quick-note-batch-tag-picker input")!.getAttribute("aria-label")).toBe("搜索标签");
  });

  it("三态点击：全有→全无、部分有→全有、全无→全有；确认只回传变化项（add/remove）", () => {
    const { onConfirm } = render();
    expect(confirmButton().disabled).toBe(true); // 没有改动不能确认
    act(() => rowByText("灵感").click()); // 全有 → 全无（remove）
    expect(rowByText("灵感").getAttribute("aria-checked")).toBe("false");
    expect(confirmButton().disabled).toBe(false);
    act(() => rowByText("项目").click()); // 部分有 → 全有（add）
    expect(rowByText("项目").getAttribute("aria-checked")).toBe("true");
    act(() => confirmButton().click());
    expect(onConfirm).toHaveBeenCalledWith({ add: ["t_0000000000000002"], remove: ["t_0000000000000001"] });
  });

  it("部分有没有改动时确认禁用；取消/确认各自回调；搜索可过滤标签", () => {
    const { onConfirm, onClose } = render();
    expect(confirmButton().disabled).toBe(true);
    act(() => cancelButton().click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    // 搜索
    const input = document.body.querySelector<HTMLInputElement>(".quick-note-batch-tag-picker input")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "读书");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(rows().map((row) => (row.textContent ?? "").replace(/\s+/g, ""))).toEqual(["读书全无0"]);
    act(() => rowByText("读书").click());
    act(() => confirmButton().click());
    expect(onConfirm).toHaveBeenCalledWith({ add: ["t_0000000000000003"], remove: [] });
  });
});
