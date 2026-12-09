// @vitest-environment jsdom
/**
 * 「内联数据表卡」移动端只读 + 窄屏适配护栏。
 *
 * 钉：
 *  ① body.lake-mobile 下编辑态内核入口**强制走 viewer**：无 input/textarea/select，只有 ViewBar 三个导航按钮；
 *     不挂编辑事件、不调 updateCardValue / 上传 / 跨文档复制 IPC；
 *  ② 只读 ViewBar 的三视图切换只改组件本地 state（不写卡值、不新增视图）；
 *  ③ 移动端表格走外层滚动容器（CSS 作用域 + 关键几何）；看板/画册几何与 4:3 封面；
 *  ④ 图片/封面/文件 chip 只展示：无 tabIndex、点击不调桌面 preview / openAssetEntry；
 *  ⑤ 桌面（无 lake-mobile）保持原有可编辑与阅读态（viewer 仍无按钮）。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DATA_TABLE_GALLERY_INITIAL_VALUE,
  DATA_TABLE_INITIAL_VALUE,
  DATA_TABLE_KANBAN_INITIAL_VALUE,
  createDataTableValue,
  dataTableCardConfig,
  dataTableGalleryCardConfig,
  dataTableKanbanCardConfig,
} from "./dataTableCard";
import { addFieldOfType, DATA_TABLE_FIELD_TYPES } from "./dataTableCard/model";
import type { DataTableCardValue } from "../../core/dataTableCard/value";
import { updateCell } from "../../core/dataTableCard/ops";

vi.mock("./dataTableAssets", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./dataTableAssets")>();
  return {
    ...actual,
    pickDataTableFiles: vi.fn(),
    uploadDataTableFiles: vi.fn(),
  };
});

vi.mock("./dataTableAssetCopy", () => ({
  copyDataTableAssetsToDocument: vi.fn(),
}));

vi.mock("./imagePreview", () => ({
  openImagePreview: vi.fn(),
}));

vi.mock("../attachment/openAssetEntry", () => ({
  openAssetEntry: vi.fn(),
}));

import { pickDataTableFiles, uploadDataTableFiles } from "./dataTableAssets";
import { copyDataTableAssetsToDocument } from "./dataTableAssetCopy";
import { openImagePreview } from "./imagePreview";
import { openAssetEntry } from "../attachment/openAssetEntry";

type CardProps = { editor?: unknown; cardValue?: unknown; updateCardValue?: (value: DataTableCardValue) => void };
const Editor = dataTableCardConfig.editorComponent as unknown as ComponentType<CardProps>;
const Viewer = dataTableCardConfig.viewerComponent as unknown as ComponentType<CardProps>;
const GalleryEditor = dataTableGalleryCardConfig.editorComponent as unknown as ComponentType<CardProps>;
const KanbanEditor = dataTableKanbanCardConfig.editorComponent as unknown as ComponentType<CardProps>;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CARD_CSS = readFileSync(path.join(HERE, "dataTableCard.css"), "utf8");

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

const click = (el: Element | null): void => {
  if (!el) throw new Error("未找到可点元素");
  act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
};

const clickViewTab = (el: HTMLElement, label: string): void => {
  const tab = [...el.querySelectorAll<HTMLButtonElement>(".lake-data-table__viewtab")].find((node) => node.textContent?.includes(label));
  click(tab ?? null);
};

const editorSpy = () => {
  const on = vi.fn();
  const off = vi.fn();
  return { on, off, kernel: { document: { getNodeById: vi.fn() } } };
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(pickDataTableFiles).mockReset();
  vi.mocked(uploadDataTableFiles).mockReset();
  vi.mocked(copyDataTableAssetsToDocument).mockReset();
  vi.mocked(openImagePreview).mockReset();
  vi.mocked(openAssetEntry).mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => { root.unmount(); });
  host.remove();
  document.body.classList.remove("lake-mobile");
  vi.unstubAllGlobals();
});

describe("移动端只读：编辑态内核入口强制 viewer", () => {
  it("lake-mobile 下无 input/textarea/select，只有 ViewBar 三个导航按钮；不挂编辑事件、不写卡值", () => {
    document.body.classList.add("lake-mobile");
    const editor = editorSpy();
    const onUpdate = vi.fn();
    const el = render(createElement(Editor, { editor, cardValue: createDataTableValue("grid"), updateCardValue: onUpdate }));

    expect(el.querySelectorAll("input")).toHaveLength(0);
    expect(el.querySelectorAll("textarea")).toHaveLength(0);
    expect(el.querySelectorAll("select")).toHaveLength(0);
    expect(el.querySelector(".lake-data-table")?.getAttribute("data-mode")).toBe("view");
    expect(el.querySelector(".lake-data-table")?.getAttribute("data-event-boundary")).toBe("card");

    const buttons = [...el.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons).toHaveLength(3);
    expect(buttons.every((button) => button.classList.contains("lake-data-table__viewtab"))).toBe(true);
    expect(buttons.map((button) => button.textContent)).toEqual(["表格", "看板", "画册"]);

    // 编辑事件（撤销补丁的 contentchange 订阅）与任何写入都不发生。
    expect(editor.on).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(pickDataTableFiles).not.toHaveBeenCalled();
    expect(uploadDataTableFiles).not.toHaveBeenCalled();
    expect(copyDataTableAssetsToDocument).not.toHaveBeenCalled();
  });

  it("跨文档附件引用在移动只读下绝不触发复制 IPC（只给静态提示）", () => {
    document.body.classList.add("lake-mobile");
    let value = addFieldOfType(createDataTableValue("grid"), "attachment");
    const field = value.fields[value.fields.length - 1];
    value = updateCell(value, value.records[0].id, field.id, [
      { filename: "pic.png", url: "http://127.0.0.1:19876/other-note/pic.png", name: "pic.png", size: 10 },
    ]);
    const el = renderInNote(createElement(Editor, { cardValue: value, updateCardValue: vi.fn() }));
    expect(el.textContent).toContain("1 个附件来自其它文档");
    expect(copyDataTableAssetsToDocument).not.toHaveBeenCalled();
    expect(uploadDataTableFiles).not.toHaveBeenCalled();
  });

  it("移动端阅读态 viewer 同样可切视图；三视图渲染都无表单控件", () => {
    document.body.classList.add("lake-mobile");
    const grid = render(createElement(Viewer, { cardValue: DATA_TABLE_INITIAL_VALUE }));
    expect(grid.querySelector(".lake-data-table__table")).not.toBeNull();
    expect(grid.querySelectorAll("button")).toHaveLength(3);

    const gallery = render(createElement(GalleryEditor, { cardValue: DATA_TABLE_GALLERY_INITIAL_VALUE }));
    expect(gallery.querySelector(".lake-data-table__gallery")).not.toBeNull();
    expect(gallery.querySelectorAll("input, select, textarea")).toHaveLength(0);

    const kanban = render(createElement(KanbanEditor, { cardValue: DATA_TABLE_KANBAN_INITIAL_VALUE }));
    expect(kanban.querySelector(".lake-data-table__kanban")).not.toBeNull();
    expect(kanban.querySelectorAll("input, select, textarea")).toHaveLength(0);
  });
});

describe("移动端只读：本地视图切换（不写卡值）", () => {
  it("点「看板 / 画册 / 表格」只改本地 state：三视图轮换、activeViewId 原值不写回", () => {
    document.body.classList.add("lake-mobile");
    const value = createDataTableValue("grid");
    const onUpdate = vi.fn();
    const el = render(createElement(Editor, { cardValue: value, updateCardValue: onUpdate }));

    clickViewTab(el, "看板");
    expect(el.querySelector(".lake-data-table__kanban")).not.toBeNull();
    expect(el.querySelector(".lake-data-table__table")).toBeNull();
    expect(el.querySelector(".lake-data-table__viewtab.is-active")?.textContent).toContain("看板");

    clickViewTab(el, "画册");
    expect(el.querySelector(".lake-data-table__gallery")).not.toBeNull();
    expect(el.querySelector(".lake-data-table__kanban")).toBeNull();

    clickViewTab(el, "表格");
    expect(el.querySelector(".lake-data-table__table")).not.toBeNull();
    expect(el.querySelector(".lake-data-table__gallery")).toBeNull();

    // 只改本地 state：没有新增视图、没有落盘、没有上传/复制 IPC。
    expect(onUpdate).not.toHaveBeenCalled();
    expect(pickDataTableFiles).not.toHaveBeenCalled();
    expect(uploadDataTableFiles).not.toHaveBeenCalled();
    expect(copyDataTableAssetsToDocument).not.toHaveBeenCalled();
  });

  it("只读导航按钮不是编辑控件：aria-pressed 反映当前视图，视图名跟随本地视图", () => {
    document.body.classList.add("lake-mobile");
    const el = render(createElement(Editor, { cardValue: createDataTableValue("grid") }));
    const pressed = () => [...el.querySelectorAll<HTMLButtonElement>(".lake-data-table__viewtab")].map((button) => button.getAttribute("aria-pressed"));
    expect(pressed()).toEqual(["true", "false", "false"]);
    clickViewTab(el, "看板");
    expect(pressed()).toEqual(["false", "true", "false"]);
    expect(el.querySelector(".lake-data-table__viewname")?.textContent).toBe("看板");
  });
});

describe("移动端只读：触摸细节（只展示，不调桌面 preview）", () => {
  it("表格附件缩略图 / 文件 chip 无 tabIndex，点击不调 openImagePreview / openAssetEntry", () => {
    document.body.classList.add("lake-mobile");
    let value = addFieldOfType(createDataTableValue("grid"), "attachment");
    const field = value.fields[value.fields.length - 1];
    value = updateCell(value, value.records[0].id, field.id, [
      { filename: "pic.png", url: "http://127.0.0.1:19876/note-1/pic.png", name: "pic.png", size: 10 },
      { filename: "spec.pdf", url: "http://127.0.0.1:19876/note-1/spec.pdf", name: "spec.pdf", size: 10 },
    ]);
    const el = renderInNote(createElement(Editor, { cardValue: value }));
    const thumb = el.querySelector<HTMLImageElement>(".lake-data-table__thumb")!;
    const chip = el.querySelector<HTMLElement>(".lake-data-table__filechip")!;
    expect(thumb).not.toBeNull();
    expect(chip).not.toBeNull();
    expect(thumb.getAttribute("tabindex")).toBeNull();
    expect(chip.getAttribute("tabindex")).toBeNull();
    expect(chip.getAttribute("role")).toBeNull();

    click(thumb);
    click(chip);
    expect(openImagePreview).not.toHaveBeenCalled();
    expect(openAssetEntry).not.toHaveBeenCalled();
  });

  it("画册封面与看板封面只展示；点击不调 openImagePreview", () => {
    document.body.classList.add("lake-mobile");
    let gallery = createDataTableValue("gallery");
    const galleryField = gallery.fields[1];
    gallery = updateCell(gallery, gallery.records[0].id, galleryField.id, [
      { filename: "pic.png", url: "http://127.0.0.1:19876/note-1/pic.png", name: "pic.png", size: 10 },
    ]);
    const galleryEl = renderInNote(createElement(GalleryEditor, { cardValue: gallery }));
    const cover = galleryEl.querySelector<HTMLImageElement>(".lake-data-table__gallery-cover")!;
    expect(cover).not.toBeNull();
    expect(cover.getAttribute("tabindex")).toBeNull();
    click(cover);
    expect(openImagePreview).not.toHaveBeenCalled();

    let kanban = createDataTableValue("kanban");
    const kanbanField = kanban.fields[1];
    kanban = updateCell(kanban, kanban.records[0].id, kanbanField.id, kanbanField.options![0].id);
    kanban = addFieldOfType(kanban, "attachment");
    const attachmentField = kanban.fields[kanban.fields.length - 1];
    kanban = updateCell(kanban, kanban.records[0].id, attachmentField.id, [
      { filename: "cover.png", url: "http://127.0.0.1:19876/note-1/cover.png", name: "cover.png", size: 10 },
    ]);
    const kanbanEl = renderInNote(createElement(KanbanEditor, { cardValue: kanban }));
    const kanbanCover = kanbanEl.querySelector<HTMLImageElement>(".lake-data-table__kanban-cover")!;
    expect(kanbanCover).not.toBeNull();
    expect(kanbanCover.getAttribute("tabindex")).toBeNull();
    click(kanbanCover);
    expect(openImagePreview).not.toHaveBeenCalled();
  });
});

describe("移动端窄屏 CSS 作用域（桌面零变化）", () => {
  it("新增规则全部挂在 body.lake-mobile 下；表格滚动/sticky、看板 240px、画册 2 列/4:3 齐备", () => {
    const mobileRules = CARD_CSS.split("\n").filter((line) => line.includes("lake-mobile"));
    expect(mobileRules.length).toBeGreaterThan(10);

    // 表格：外层横向滚动 + 惯性 + 50vh 纵向窗口；表头 sticky；行高 40px。
    expect(CARD_CSS).toMatch(/body\.lake-mobile \.lake-data-table__tablewrap \{[^}]*max-height: 50vh;/);
    expect(CARD_CSS).toMatch(/body\.lake-mobile \.lake-data-table__tablewrap \{[^}]*overflow-x: auto;/);
    expect(CARD_CSS).toMatch(/body\.lake-mobile \.lake-data-table__tablewrap \{[^}]*overflow-y: auto;/);
    expect(CARD_CSS).toMatch(/-webkit-overflow-scrolling: touch;/);
    expect(CARD_CSS).toMatch(/body\.lake-mobile \.lake-data-table__rownum-head,\s*body\.lake-mobile \.lake-data-table__head \{[^}]*position: sticky;/);
    expect(CARD_CSS).toMatch(/body\.lake-mobile \.lake-data-table__celltext \{[^}]*min-height: 40px;/);

    // 看板：横滚 + 240px 列；画册：2 列 + 4:3。
    expect(CARD_CSS).toMatch(/body\.lake-mobile \.lake-data-table__kanban-col \{[^}]*flex: 0 0 240px;/);
    expect(CARD_CSS).toMatch(/body\.lake-mobile \.lake-data-table__gallery \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
    expect(CARD_CSS).toMatch(/body\.lake-mobile \.lake-data-table__gallery-cover,\s*body\.lake-mobile \.lake-data-table__gallery-placeholder \{[^}]*aspect-ratio: 4 \/ 3;/);

    // 卡根不加 touch-action（保留原生惯性/手势）。
    const rootRule = /body\.lake-mobile \.lake-data-table \{([^}]*)\}/.exec(CARD_CSS)?.[1] ?? "";
    expect(rootRule).not.toContain("touch-action");

    // 每一条带 lake-mobile 的选择器都必须以 body.lake-mobile 开头（不存在桌面可命中的新规则）。
    const cssNoComments = CARD_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors = [...cssNoComments.matchAll(/([^{}]+)\{/g)].map((match) => match[1].trim()).filter((head) => head.includes("lake-mobile"));
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      for (const single of selector.split(",")) expect(single.trim().startsWith("body.lake-mobile ")).toBe(true);
    }
  });
});

describe("桌面零变化（无 lake-mobile）", () => {
  it("编辑态仍可编辑：五种单元格控件都在，且点击视图会写卡值", () => {
    let value = createDataTableValue("grid");
    for (const type of DATA_TABLE_FIELD_TYPES) value = addFieldOfType(value, type);
    const onUpdate = vi.fn();
    const el = render(createElement(Editor, { cardValue: value, updateCardValue: onUpdate }));
    expect(el.querySelectorAll(".lake-data-table__input").length).toBeGreaterThan(0);
    expect(el.querySelectorAll(".lake-data-table__select").length).toBeGreaterThan(0);
    expect(el.querySelector(".lake-data-table")?.getAttribute("data-mode")).toBe("edit");
    expect(el.querySelectorAll(".lake-data-table__viewtab")).toHaveLength(3);

    clickViewTab(el, "看板");
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect((onUpdate.mock.calls[0][0] as DataTableCardValue).views.some((view) => view.type === "kanban")).toBe(true);
  });

  it("桌面阅读态仍是纯静态（无按钮、无 input；不能切视图）", () => {
    const el = render(createElement(Viewer, { cardValue: createDataTableValue("grid") }));
    expect(el.querySelectorAll("button")).toHaveLength(0);
    expect(el.querySelectorAll("input, select, textarea")).toHaveLength(0);
    expect(el.querySelector(".lake-data-table")?.getAttribute("data-mode")).toBe("view");
  });

  it("桌面阅读态的图片/文件预览没有被移动端减法误伤（仍然可点、走桌面 preview）", () => {
    let value = addFieldOfType(createDataTableValue("grid"), "attachment");
    const field = value.fields[value.fields.length - 1];
    value = updateCell(value, value.records[0].id, field.id, [
      { filename: "pic.png", url: "http://127.0.0.1:19876/note-1/pic.png", name: "pic.png", size: 10 },
      { filename: "spec.pdf", url: "http://127.0.0.1:19876/note-1/spec.pdf", name: "spec.pdf", size: 10 },
    ]);
    const el = renderInNote(createElement(Viewer, { cardValue: value }));
    const thumb = el.querySelector<HTMLImageElement>(".lake-data-table__thumb")!;
    const chip = el.querySelector<HTMLElement>(".lake-data-table__filechip")!;
    expect(thumb.getAttribute("tabindex")).toBe("0");
    expect(chip.getAttribute("tabindex")).toBe("0");
    click(thumb);
    expect(openImagePreview).toHaveBeenCalledTimes(1);
    click(chip);
    expect(openAssetEntry).toHaveBeenCalledTimes(1);
  });
});
