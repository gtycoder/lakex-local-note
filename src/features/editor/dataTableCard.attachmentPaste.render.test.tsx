// @vitest-environment jsdom
/**
 * 数据表卡 · 表格附件格粘贴 P0（261218）。
 *
 * 钉：① 点附件格空白 → active + activeElement=容器 + 空态「粘贴或拖拽至此」；
 * ② clipboardData.files 与 clipboardData.items(kind=file)（items-only）都能上传，同一次事件只上传一次；
 * ③ readOnly 不进入 active、不建 tabIndex、不显示提示、粘贴不上传；
 * ④ 焦点在文本 input 时粘贴图片不会误传到附件格（粘贴事件目标不在格内）。
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataTableCardEditor, createDataTableValue } from "./dataTableCard";
import { AttachmentCell } from "./dataTableCard/cells";
import { addFieldOfType } from "./dataTableCard/model";
import type { DataTableCardValue } from "../../core/dataTableCard/value";

vi.mock("./dataTableAssets", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./dataTableAssets")>();
  return { ...actual, pickDataTableFiles: vi.fn(), uploadDataTableFiles: vi.fn() };
});

import { uploadDataTableFiles } from "./dataTableAssets";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const render = (node: JSX.Element): HTMLElement => {
  act(() => { root.render(node); });
  return host;
};

const renderInNote = (node: JSX.Element, noteId = "note-1"): HTMLElement => {
  act(() => { root.render(createElement("div", { "data-note-id": noteId }, node)); });
  return host;
};

/** 表格模板（文本 + 文本）再追加一个附件字段：fields[2]。 */
function attachmentGridValue(): DataTableCardValue {
  return addFieldOfType(createDataTableValue("grid"), "attachment");
}

/** 最小 ClipboardEvent（jsdom 的 ClipboardEvent 没有可写 clipboardData）。 */
function pasteEvent(
  files: File[] = [],
  items: Array<{ kind: string; getAsFile: () => File | null }> = [],
): ClipboardEvent {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { files, items } });
  return event as unknown as ClipboardEvent;
}

const fileOf = (name = "shot.png"): File => new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.mocked(uploadDataTableFiles).mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => { root.unmount(); });
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderAttachmentCell(readOnly = false) {
  const onAddFiles = vi.fn();
  const onPickFiles = vi.fn();
  const el = render(createElement(AttachmentCell, {
    refs: [],
    noteId: "note-1",
    readOnly,
    label: "附件",
    handlers: { onAddFiles, onPickFiles },
  }));
  const cell = el.querySelector<HTMLDivElement>(".lake-data-table__attachments")!;
  return { cell, onAddFiles, onPickFiles };
}

describe("dataTable 附件格：active / focus / hint", () => {
  it("点击空白 → is-active + activeElement=容器 + 空态粘贴提示；点外面收起", () => {
    const { cell } = renderAttachmentCell();
    expect(cell.className).not.toContain("is-active");
    expect(cell.textContent).not.toContain("粘贴或拖拽至此");

    act(() => { cell.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(cell.className).toContain("is-active");
    expect(document.activeElement).toBe(cell);
    expect(cell.textContent).toContain("粘贴或拖拽至此");

    act(() => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(cell.className).not.toContain("is-active");
    expect(cell.textContent).not.toContain("粘贴或拖拽至此");
  });

  it("点提示文字也把焦点放回容器（不切走 active）", () => {
    const { cell } = renderAttachmentCell();
    act(() => { cell.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const hint = cell.querySelector<HTMLElement>(".lake-data-table__attach-hint")!;
    expect(hint).toBeTruthy();
    (document.activeElement as HTMLElement).blur();
    act(() => { hint.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(document.activeElement).toBe(cell);
    expect(cell.className).toContain("is-active");
  });

  it("点「+ 添加」/ 缩略图不算选中本格（各走 picker / 预览）", () => {
    const { cell, onPickFiles } = renderAttachmentCell();
    const add = cell.querySelector<HTMLButtonElement>(".lake-data-table__attach-add")!;
    act(() => { add.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onPickFiles).toHaveBeenCalledTimes(1);
    expect(cell.className).not.toContain("is-active");
  });
});

describe("dataTable 附件格：粘贴上传", () => {
  it("焦点在附件格 + clipboardData.files → onAddFiles 一次、preventDefault + stopPropagation", () => {
    const { cell, onAddFiles } = renderAttachmentCell();
    act(() => { cell.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const file = fileOf();
    const parentPaste = vi.fn();
    document.body.addEventListener("paste", parentPaste);
    const event = pasteEvent([file]);
    act(() => { cell.dispatchEvent(event); });
    expect(onAddFiles).toHaveBeenCalledExactlyOnceWith([file]);
    expect(event.defaultPrevented).toBe(true);
    expect(parentPaste).not.toHaveBeenCalled();
    expect(cell.className).toContain("is-active");
    document.body.removeEventListener("paste", parentPaste);
  });

  it("clipboardData.items(kind=file)（files 为空）也能上传；纯文本 items 不触发", () => {
    const { cell, onAddFiles } = renderAttachmentCell();
    const file = fileOf("from-items.png");
    const event = pasteEvent([], [{ kind: "file", getAsFile: () => file }]);
    act(() => { cell.dispatchEvent(event); });
    expect(onAddFiles).toHaveBeenCalledExactlyOnceWith([file]);
    expect(event.defaultPrevented).toBe(true);
    expect(cell.className).toContain("is-active");

    onAddFiles.mockReset();
    const textOnly = pasteEvent([], [{ kind: "string", getAsFile: () => null }]);
    act(() => { cell.dispatchEvent(textOnly); });
    expect(onAddFiles).not.toHaveBeenCalled();
    expect(textOnly.defaultPrevented).toBe(false);
  });

  it("files 与 items 同时给 → 同一事件只上传一次（不叠加）", () => {
    const { cell, onAddFiles } = renderAttachmentCell();
    const file = fileOf();
    const event = pasteEvent([file], [{ kind: "file", getAsFile: () => file }]);
    act(() => { cell.dispatchEvent(event); });
    expect(onAddFiles).toHaveBeenCalledTimes(1);
    expect(onAddFiles).toHaveBeenCalledWith([file]);
  });

  it("readOnly：无 tabIndex / 无 active / 无 hint / 粘贴不上传", () => {
    const { cell, onAddFiles } = renderAttachmentCell(true);
    expect(cell.hasAttribute("tabindex")).toBe(false);
    act(() => { cell.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(cell.className).not.toContain("is-active");
    expect(cell.textContent).not.toContain("粘贴或拖拽至此");
    const event = pasteEvent([fileOf()]);
    act(() => { cell.dispatchEvent(event); });
    expect(onAddFiles).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("数据表卡集成：焦点路由", () => {
  it("文本 input 聚焦时粘贴图片不误传（upload 0 次、input 外不 active）", () => {
    vi.mocked(uploadDataTableFiles).mockResolvedValue({ refs: [], failures: [] });
    const value = attachmentGridValue();
    const onUpdate = vi.fn();
    const el = renderInNote(createElement(DataTableCardEditor, { cardValue: value, updateCardValue: onUpdate }));
    const textInput = el.querySelector<HTMLInputElement>(".lake-data-table__input")!;
    act(() => { textInput.focus(); });
    expect(document.activeElement).toBe(textInput);
    const event = pasteEvent([fileOf()]);
    act(() => { textInput.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(false);
    expect(uploadDataTableFiles).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(el.querySelector(".lake-data-table__attachments.is-active")).toBeNull();
  });

  it("点附件格空白 → activeElement=格 → 粘贴 items-only 图片 → upload 1 次并写回引用", async () => {
    vi.useRealTimers();
    const value = attachmentGridValue();
    const attachmentField = value.fields[2];
    const uploaded = {
      filename: "1700000000000_abcdef12.png",
      url: "http://127.0.0.1:19876/note-1/1700000000000_abcdef12.png",
      name: "shot.png",
      size: 3,
      mime: "image/png",
    };
    vi.mocked(uploadDataTableFiles).mockResolvedValue({ refs: [uploaded], failures: [] });
    const onUpdate = vi.fn();
    const el = renderInNote(createElement(DataTableCardEditor, { cardValue: value, updateCardValue: onUpdate }));
    const cell = el.querySelector<HTMLDivElement>(".lake-data-table__attachments")!;
    act(() => { cell.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(document.activeElement).toBe(cell);
    expect(cell.className).toContain("is-active");

    const file = fileOf();
    await act(async () => {
      cell.dispatchEvent(pasteEvent([file], [{ kind: "file", getAsFile: () => file }]));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(uploadDataTableFiles).toHaveBeenCalledTimes(1);
    expect(uploadDataTableFiles).toHaveBeenCalledWith([file], "note-1");
    expect(onUpdate).toHaveBeenCalledTimes(1);
    const next = onUpdate.mock.calls[0][0] as DataTableCardValue;
    expect(next.records[0].values[attachmentField.id]).toEqual([uploaded]);
  });
});
