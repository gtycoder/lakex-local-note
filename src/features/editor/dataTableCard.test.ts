// @vitest-environment jsdom
/**
 * 「数据表」块卡 —— 纯模型 + 注册形状护栏（P1，261209 续）。
 *
 * 数据层已换成 core/dataTableCard（value + ops）；这里钉：
 *  · 三个插入入口共用一套模型、只有初始视图不同；
 *  · initValue 是内核共享对象 ⇒ 必须能识别（组件首帧再重新生成 id）；
 *  · 加字段（5 种类型）/ 视图配置都是不可变写；
 *  · 复制/导出不丢单元格、不注入 HTML；
 *  · 注册形状 + lakeRuntime 接线不漂。
 */
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isTemplateValue } from "./dataTableCard/model";
import {
  DATA_TABLE_CARD_META,
  DATA_TABLE_CARD_NAME,
  DATA_TABLE_GALLERY_CARD_NAME,
  DATA_TABLE_GALLERY_INITIAL_VALUE,
  DATA_TABLE_GALLERY_MAIN_SEARCH,
  DATA_TABLE_GALLERY_SLASH_ITEM,
  DATA_TABLE_GALLERY_ICON_ID,
  DATA_TABLE_ICON_ID,
  DATA_TABLE_KANBAN_ICON_ID,
  DATA_TABLE_INITIAL_VALUE,
  DATA_TABLE_KANBAN_CARD_NAME,
  DATA_TABLE_KANBAN_INITIAL_VALUE,
  DATA_TABLE_KANBAN_MAIN_SEARCH,
  DATA_TABLE_KANBAN_SLASH_ITEM,
  DATA_TABLE_MAIN_SEARCH,
  DATA_TABLE_SLASH_ITEM,
  DATA_TABLE_SLASH_ITEMS,
  DataTableIconSymbol,
  addFieldOfType,
  createDataTableValue,
  dataTableCardConfig,
  dataTableCardJsonBytes,
  dataTableGalleryCardConfig,
  dataTableKanbanCardConfig,
  dataTableWriteHtml,
  dataTableWriteText,
  registerDataTableCard,
  withDataTableSlashItem,
} from "./dataTableCard";
import { dataTableCapsOf, DATA_TABLE_FIELD_TYPE_LABEL, patchView } from "./dataTableCard/model";
import { addRecord, deleteRecord, updateCell } from "../../core/dataTableCard/ops";
import { dataTableValueBytes, DATA_TABLE_MAX_FIELDS } from "../../core/dataTableCard/value";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("数据表卡：三个插入入口的初始值", () => {
  it("grid 入口 = 2 文本列 × 2 行 + 表格视图", () => {
    const value = createDataTableValue("grid");
    expect(value.fields).toHaveLength(2);
    expect(value.fields.every((field) => field.type === "text")).toBe(true);
    expect(value.records).toHaveLength(2);
    expect(value.views).toHaveLength(1);
    expect(value.views[0].type).toBe("grid");
    expect(value.activeViewId).toBe(value.views[0].id);
    const ids = [...value.fields.map((field) => field.id), ...value.records.map((record) => record.id), ...value.views.map((view) => view.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gallery 入口 = 文本主字段 + 附件字段，active 是画册视图且配好封面字段", () => {
    const value = createDataTableValue("gallery");
    expect(value.fields[0].type).toBe("text");
    expect(value.fields[1].type).toBe("attachment");
    const view = value.views.find((item) => item.id === value.activeViewId);
    expect(view?.type).toBe("gallery");
    expect(view?.galleryCoverFieldId).toBe(value.fields[1].id);
  });

  it("kanban 入口 = 文本主字段 + 单选字段（3 个选项），active 是看板视图且配好分组字段", () => {
    const value = createDataTableValue("kanban");
    expect(value.fields[0].type).toBe("text");
    expect(value.fields[1].type).toBe("select");
    expect(value.fields[1].options?.map((option) => option.name)).toEqual(["待办", "进行中", "已完成"]);
    const view = value.views.find((item) => item.id === value.activeViewId);
    expect(view?.type).toBe("kanban");
    expect(view?.kanbanGroupFieldId).toBe(value.fields[1].id);
  });

  it("initValue 与内核约定一致；三个入口各自有独立 initValue", () => {
    expect(DATA_TABLE_CARD_META.initValue).toBe(DATA_TABLE_INITIAL_VALUE);
    expect(dataTableCardConfig.initValue).toBe(DATA_TABLE_INITIAL_VALUE);
    expect(dataTableGalleryCardConfig.initValue).toBe(DATA_TABLE_GALLERY_INITIAL_VALUE);
    expect(dataTableKanbanCardConfig.initValue).toBe(DATA_TABLE_KANBAN_INITIAL_VALUE);
    expect(DATA_TABLE_INITIAL_VALUE).not.toBe(DATA_TABLE_GALLERY_INITIAL_VALUE);
    expect(isTemplateValue(DATA_TABLE_INITIAL_VALUE, "grid")).toBe(true);
    expect(isTemplateValue(DATA_TABLE_GALLERY_INITIAL_VALUE, "gallery")).toBe(true);
    expect(isTemplateValue(DATA_TABLE_KANBAN_INITIAL_VALUE, "kanban")).toBe(true);
    // 重新生成过 id 的值（组件首帧的草稿）不再等于共享模板
    expect(isTemplateValue(createDataTableValue("grid"), "grid")).toBe(false);
  });
});

describe("数据表卡：不可变字段 / 视图配置", () => {
  it("addFieldOfType 支持 5 种类型；单选自动带 3 个选项；字段触顶返回原引用", () => {
    let value = createDataTableValue("grid");
    for (const type of ["number", "select", "date", "attachment"] as const) {
      value = addFieldOfType(value, type);
    }
    expect(value.fields.map((field) => field.type)).toEqual(["text", "text", "number", "select", "date", "attachment"]);
    const select = value.fields.find((field) => field.type === "select");
    expect(select?.options).toHaveLength(3);
    expect(DATA_TABLE_FIELD_TYPE_LABEL.attachment).toBe("图片/附件");

    let full = createDataTableValue("grid");
    while (full.fields.length < DATA_TABLE_MAX_FIELDS) full = addFieldOfType(full, "text");
    expect(full.fields).toHaveLength(DATA_TABLE_MAX_FIELDS);
    expect(addFieldOfType(full, "number")).toBe(full);
  });

  it("patchView 只改目标视图；视图不存在 / 值未变化返回原引用", () => {
    const value = createDataTableValue("grid");
    const viewId = value.activeViewId;
    const patched = patchView(value, viewId, { kanbanGroupFieldId: "fld_x" });
    expect(patched).not.toBe(value);
    expect(patched.views[0].kanbanGroupFieldId).toBe("fld_x");
    expect(patchView(patched, viewId, { kanbanGroupFieldId: "fld_x" })).toBe(patched);
    expect(patchView(patched, "missing", { kanbanGroupFieldId: "fld_y" })).toBe(patched);
    expect(value.views[0].kanbanGroupFieldId).toBeUndefined();
  });

  it("所有 P1 写入仍是不可变（原值不被修改）", () => {
    const value = createDataTableValue("grid");
    const before = JSON.stringify(value);
    const added = addRecord(value);
    expect(added).not.toBe(value);
    expect(value.records).toHaveLength(2);
    const recordId = value.records[0].id;
    const updated = updateCell(value, recordId, value.fields[0].id, "hello");
    expect(updated).not.toBe(value);
    expect(value.records[0].values[value.fields[0].id]).toBeUndefined();
    expect(deleteRecord(updated, recordId).records).toHaveLength(1);
    expect(JSON.stringify(value)).toBe(before);
  });
});

describe("数据表卡：上限 / 复制导出", () => {
  it("卡值 JSON 字节口径包含内核 $htmlStr（比纯卡值更大）", () => {
    let value = createDataTableValue("grid");
    const recordId = value.records[0].id;
    value = updateCell(value, recordId, value.fields[0].id, "hello world");
    expect(dataTableWriteHtml(value)).toContain("hello world");
    expect(dataTableCardJsonBytes(value)).toBeGreaterThan(dataTableValueBytes(value));
    expect(dataTableCapsOf(value).ok).toBe(true);
  });

  it("writeText：表头 + 单元格，制表符/换行压平（粘贴不破列）", () => {
    let value = createDataTableValue("grid");
    value = updateCell(value, value.records[0].id, value.fields[0].id, "A\tB");
    const text = dataTableWriteText(value);
    expect(text.split("\n")[0]).toBe("字段 1\t字段 2");
    expect(text).toContain("A B");
    expect(text).not.toContain("A\tB");
  });

  it("writeHtml：<table> 结构 + 单元格转义；坏卡值给空串（不凭空造表）", () => {
    expect(dataTableWriteHtml(undefined)).toBe("");
    const own = createDataTableValue("grid");
    const html = dataTableWriteHtml(updateCell(own, own.records[0].id, own.fields[0].id, "<script>alert(1)</script>"));
    expect(html).toContain("<table>");
    expect(html).toContain("<th>字段 1</th>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
  });
});

describe("数据表卡：注册形状与接线", () => {
  it("卡名/斜杠项/主搜索词/文案稳定（改了就面板无项或旧正文不渲染）", () => {
    expect(DATA_TABLE_CARD_NAME).toBe("lake-data-table");
    expect(DATA_TABLE_GALLERY_CARD_NAME).toBe("lake-data-table-gallery");
    expect(DATA_TABLE_KANBAN_CARD_NAME).toBe("lake-data-table-kanban");
    expect(DATA_TABLE_SLASH_ITEM).toBe("custom-lake-data-table");
    expect(DATA_TABLE_GALLERY_SLASH_ITEM).toBe("custom-lake-data-table-gallery");
    expect(DATA_TABLE_KANBAN_SLASH_ITEM).toBe("custom-lake-data-table-kanban");
    expect(DATA_TABLE_SLASH_ITEMS).toHaveLength(3);
    expect(DATA_TABLE_MAIN_SEARCH).toBe("/table");
    expect(DATA_TABLE_GALLERY_MAIN_SEARCH).toBe("/gallery");
    expect(DATA_TABLE_KANBAN_MAIN_SEARCH).toBe("/kanban");
    expect(dataTableCardConfig.name).toBe(DATA_TABLE_CARD_NAME);
    expect(dataTableCardConfig.slash.label).toBe("数据表");
    expect(dataTableGalleryCardConfig.slash.label).toBe("画册");
    expect(dataTableKanbanCardConfig.slash.label).toBe("看板");
    // 三个入口各有自己的图标 id + 一句话说明（面板里必须单行，不带括号补充）。
    expect(new Set([dataTableCardConfig.slash.icon, dataTableGalleryCardConfig.slash.icon, dataTableKanbanCardConfig.slash.icon]).size).toBe(3);
    for (const meta of [dataTableCardConfig.slash, dataTableGalleryCardConfig.slash, dataTableKanbanCardConfig.slash]) {
      expect(meta.description).not.toContain("（");
      expect(meta.description.length).toBeLessThanOrEqual(12);
    }
    expect(dataTableCardConfig.cardType).toBe("block");
  });

  it("图标走 sprite 约定：只渲染 symbol、颜色 currentColor，不引第二套图标源", () => {
    const html = renderToStaticMarkup(DataTableIconSymbol());
    expect(html).toContain('<symbol id="' + DATA_TABLE_ICON_ID + '"');
    expect(html).toContain('<symbol id="' + DATA_TABLE_GALLERY_ICON_ID + '"');
    expect(html).toContain('<symbol id="' + DATA_TABLE_KANBAN_ICON_ID + '"');
    expect(html).toContain("currentColor");
    expect(html).not.toContain("<svg");
  });

  it("registerDataTableCard 一次注册三张卡（幂等；只有第一张带 sprite icon）", () => {
    const config: { customCard: { cards: Array<{ config: { name: string }; icon?: unknown }> } } = { customCard: { cards: [] } };
    registerDataTableCard(config);
    expect(config.customCard.cards.map((card) => card.config.name)).toEqual([
      DATA_TABLE_CARD_NAME,
      DATA_TABLE_GALLERY_CARD_NAME,
      DATA_TABLE_KANBAN_CARD_NAME,
    ]);
    expect(config.customCard.cards.filter((card) => card.icon)).toHaveLength(1);
    registerDataTableCard(config);
    expect(config.customCard.cards).toHaveLength(3);
  });

  it("斜杠项注入「小工具」分组；三个入口都进、幂等且不动其它组", () => {
    const groups = [
      { title: "小工具", name: "tool", items: ["custom-lake-note-ref"] },
      { title: "其它", name: "other", items: ["x"] },
    ];
    const once = withDataTableSlashItem(groups);
    for (const item of DATA_TABLE_SLASH_ITEMS) {
      expect((once[0] as { items: string[] }).items).toContain(item);
    }
    expect((once[1] as { items: string[] }).items).toEqual(["x"]);
    const twice = withDataTableSlashItem(once);
    expect((twice[0] as { items: string[] }).items.filter((item) => item.startsWith("custom-lake-data-table"))).toHaveLength(3);
  });

  it("接线护栏：lakeRuntime 在 prepareCustomCards 前注册，并把斜杠项加进 general + table 两个面板", () => {
    const runtime = read("./lakeRuntime.ts");
    expect(runtime).toMatch(/registerDataTableCard\(mergedOptions\)/);
    expect((runtime.match(/withDataTableSlashItem\(/g) || [])).toHaveLength(2);
    expect(runtime).toMatch(/cardSelect:\s*\{[\s\S]*general:[\s\S]*withDataTableSlashItem\(/);
    expect(runtime).toMatch(/table:[\s\S]*withDataTableSlashItem\(/);
    const registerAt = runtime.indexOf("registerDataTableCard(mergedOptions)");
    const prepareAt = runtime.indexOf("prepareCustomCards(mergedOptions)");
    expect(registerAt).toBeGreaterThan(0);
    expect(registerAt).toBeLessThan(prepareAt);
  });
});
