// @vitest-environment jsdom
/**
 * 画册 / 看板「记录面板」render 护栏（261209）：
 * 主字段标题 + 其余字段复用 cells 控件（文本/数字/单选/日期/附件增删）、"+ 字段" 走现有加字段回调、
 * 关闭（按钮 / Esc / 点外）先 flush、面板内按键不冒泡到外层、移动端形态可编辑。
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataTableCardValue } from "../../../core/dataTableCard/value";
import { RecordPanel, type RecordPanelCallbacks } from "./RecordPanel";

const HOST = "note-host";
const FILE = "1700000000000_abcdef12.png";

function fixture(): DataTableCardValue {
  return {
    version: 1,
    tableId: "tbl-record-panel",
    name: "项目数据",
    fields: [
      { id: "f-name", name: "任务", type: "text" },
      { id: "f-num", name: "工时", type: "number" },
      { id: "f-status", name: "状态", type: "select", options: [{ id: "o1", name: "进行中" }] },
      { id: "f-date", name: "截止", type: "date" },
      { id: "f-file", name: "附件", type: "attachment" },
    ],
    records: [
      {
        id: "r1",
        values: {
          "f-name": "写方案",
          "f-num": 3,
          "f-status": "o1",
          "f-date": "2026-12-10",
          "f-file": [{ filename: FILE, url: "http://127.0.0.1:19877/" + HOST + "/" + FILE, name: "方案.png", size: 10 }],
        },
        createdAt: "2026-12-09T00:00:00.000Z",
        updatedAt: "2026-12-09T00:00:00.000Z",
      },
      { id: "r2", values: { "f-name": "复盘" }, createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z" },
    ],
    views: [{ id: "v-gallery", name: "画册", type: "gallery", galleryCoverFieldId: "f-file" }],
    activeViewId: "v-gallery",
  };
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const panel = (): HTMLElement => document.querySelector<HTMLElement>(".lake-data-table__record-panel")!;
const inputByLabel = (label: string): HTMLInputElement => panel().querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!;

const render = (props: {
  value?: DataTableCardValue;
  recordId?: string;
  mobile?: boolean;
  callbacks?: Partial<RecordPanelCallbacks>;
  onClose?: () => void;
}) => {
  const callbacks: RecordPanelCallbacks = {
    onCellChange: vi.fn(),
    onFlush: vi.fn(),
    onCompositionStart: vi.fn(),
    onCompositionEnd: vi.fn(),
    onAddFiles: vi.fn(),
    onPickFiles: vi.fn(),
    onRemoveAttachment: vi.fn(),
    onAddField: vi.fn(),
    ...props.callbacks,
  };
  const onClose = props.onClose ?? vi.fn();
  act(() => {
    root.render(createElement(RecordPanel, {
      value: props.value ?? fixture(),
      recordId: props.recordId ?? "r1",
      noteId: HOST,
      mobile: props.mobile ?? false,
      callbacks,
      onClose,
    }));
  });
  return { callbacks, onClose };
};

const typeInto = (input: HTMLInputElement, text: string): void => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const setSelect = (select: HTMLSelectElement, value: string): void => {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  act(() => {
    setter.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  document.body.classList.remove("lake-mobile");
  vi.restoreAllMocks();
});

describe("记录面板：内容与字段编辑", () => {
  it("主字段 = 记录标题，其余字段逐个列出（复用 cells 的编辑控件）", () => {
    render({});
    const text = panel().textContent ?? "";
    for (const label of ["任务", "工时", "状态", "截止", "附件"]) expect(text).toContain(label);
    expect(panel().querySelector(".lake-data-table__record-title input")).toBeTruthy();
    expect(inputByLabel("工时")).toBeTruthy();
    expect(panel().querySelector('select[aria-label="状态"]')).toBeTruthy();
    expect(inputByLabel("截止").type).toBe("date");
  });

  it("改文本 / 数字 / 单选 / 日期都带正确的 record + field（面板不自己写卡值）", () => {
    const { callbacks } = render({});
    typeInto(inputByLabel("任务"), "写方案 v2");
    expect(callbacks.onCellChange).toHaveBeenLastCalledWith("r1", "f-name", "写方案 v2");

    typeInto(inputByLabel("工时"), "8");
    expect(callbacks.onCellChange).toHaveBeenLastCalledWith("r1", "f-num", 8);

    setSelect(panel().querySelector<HTMLSelectElement>('select[aria-label="状态"]')!, "o1");
    expect(callbacks.onCellChange).toHaveBeenLastCalledWith("r1", "f-status", "o1");

    typeInto(inputByLabel("截止"), "2026-12-12");
    expect(callbacks.onCellChange).toHaveBeenLastCalledWith("r1", "f-date", "2026-12-12");
  });

  it("附件：添加走 onPickFiles、移除走 onRemoveAttachment（都是当前记录 + 当前字段）", () => {
    const { callbacks } = render({});
    act(() => { panel().querySelector<HTMLButtonElement>('button[aria-label="附件：添加文件"]')!.click(); });
    expect(callbacks.onPickFiles).toHaveBeenCalledWith("r1", "f-file");

    act(() => { panel().querySelector<HTMLButtonElement>('button[aria-label="移除 方案.png"]')!.click(); });
    expect(callbacks.onRemoveAttachment).toHaveBeenCalledWith("r1", "f-file", FILE);
  });

  it("「+ 字段」列出五种类型并只发出 onAddField（走父层现有加字段流程）", () => {
    const { callbacks } = render({});
    const addButton = [...panel().querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("字段"))!;
    act(() => { addButton.click(); });
    const menu = panel().querySelector('[role="menu"][aria-label="选择字段类型"]')!;
    expect(menu).toBeTruthy();
    const select = [...menu.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "单选")!;
    act(() => { select.click(); });
    expect(callbacks.onAddField).toHaveBeenCalledWith("select");
    expect(panel().querySelector('[role="menu"][aria-label="选择字段类型"]')).toBeNull();
  });

  it("渲染的是当前 recordId 的记录（切换记录不串值）", () => {
    render({ recordId: "r2" });
    expect(inputByLabel("任务").value).toBe("复盘");
  });
});

describe("记录面板：关闭与事件边界", () => {
  it("关闭按钮：先 flush 再 onClose", () => {
    const { callbacks, onClose } = render({});
    act(() => { panel().querySelector<HTMLButtonElement>('button[aria-label="关闭记录面板"]')!.click(); });
    expect(callbacks.onFlush).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(vi.mocked(callbacks.onFlush!).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(onClose).mock.invocationCallOrder[0]);
  });

  it("Esc 关闭（输入框内按 Esc 也生效），同样先 flush", () => {
    const { callbacks, onClose } = render({});
    act(() => {
      inputByLabel("任务").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(callbacks.onFlush).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("点外关闭；点面板内部不关闭", () => {
    const { onClose } = render({});
    act(() => { panel().dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    expect(onClose).not.toHaveBeenCalled();

    act(() => { document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("点画册 / 看板卡片本身不算外点（那一下负责切换记录，不闪）", () => {
    const { onClose } = render({});
    const card = document.createElement("article");
    card.className = "lake-data-table__gallery-card";
    document.body.append(card);
    act(() => { card.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    expect(onClose).not.toHaveBeenCalled();
    card.remove();
  });

  it("面板内按键不冒泡到外层（内核快捷键边界）：根标记 data-event-boundary=card，document 收不到 keydown", () => {
    const { onClose } = render({});
    expect(panel().getAttribute("data-event-boundary")).toBe("card");
    const spy = vi.fn();
    document.addEventListener("keydown", spy);
    act(() => {
      inputByLabel("任务").dispatchEvent(new KeyboardEvent("keydown", { key: "b", bubbles: true }));
    });
    document.removeEventListener("keydown", spy);
    expect(spy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("记录面板：移动端形态", () => {
  it("底部 Sheet：有遮罩、data-mobile 标记，字段仍可编辑并回调正确 record", () => {
    document.body.classList.add("lake-mobile");
    const { callbacks } = render({ mobile: true });
    expect(panel().dataset.mobile).toBe("true");
    expect(document.querySelector(".lake-data-table__record-scrim")).toBeTruthy();
    typeInto(inputByLabel("任务"), "手机改标题");
    expect(callbacks.onCellChange).toHaveBeenLastCalledWith("r1", "f-name", "手机改标题");
  });
});
