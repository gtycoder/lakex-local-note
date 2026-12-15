// @vitest-environment jsdom
/**
 * 「数据表」轻 init 模块（261209 P1）：三个插入模板的 initValue 从卡 UI 抽到独立轻模块。
 *
 * 钉三件事：
 *  ① 三个入口各一份 initValue、互不共享对象，且**每个入口只有一个自己的视图**
 *     （/table 表格、/gallery 画册、/kanban 看板；老卡的多视图不受影响，不迁移）；
 *  ② 插入卡值 = 内核 customCard 的正式形状（{ $name, $htmlStr, ...initValue }），且**不改写**共享常量；
 *  ③ 依赖面：light 模块只碰 core 纯卡值；卡注册 / 移动 dock 都从它取，不把卡 UI 拖进移动入口静态图。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DATA_TABLE_CARD_NAME,
  DATA_TABLE_GALLERY_CARD_NAME,
  DATA_TABLE_GALLERY_INITIAL_VALUE,
  DATA_TABLE_INITIAL_VALUE,
  DATA_TABLE_KANBAN_CARD_NAME,
  DATA_TABLE_KANBAN_INITIAL_VALUE,
  DATA_TABLE_TEMPLATE_CARD_NAME,
  createDataTableValue,
  dataTableInsertValue,
  isTemplateValueOf,
} from "./initValues";
import {
  DATA_TABLE_INITIAL_VALUE as INITIAL_FROM_MODEL,
  DATA_TABLE_GALLERY_INITIAL_VALUE as GALLERY_FROM_MODEL,
  DATA_TABLE_KANBAN_INITIAL_VALUE as KANBAN_FROM_MODEL,
  createDataTableValue as createFromModel,
  isTemplateValue,
} from "./model";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("数据表轻 init 模块：三个模板", () => {
  it("三个入口各一份 initValue（对象与内容都不共享）", () => {
    expect(DATA_TABLE_INITIAL_VALUE).not.toBe(DATA_TABLE_GALLERY_INITIAL_VALUE);
    expect(DATA_TABLE_INITIAL_VALUE).not.toBe(DATA_TABLE_KANBAN_INITIAL_VALUE);
    expect(DATA_TABLE_GALLERY_INITIAL_VALUE).not.toBe(DATA_TABLE_KANBAN_INITIAL_VALUE);
    // grid：2 列文本 × 2 行 + **只有**表格视图
    expect(DATA_TABLE_INITIAL_VALUE.fields.map((f) => f.type)).toEqual(["text", "text"]);
    expect(DATA_TABLE_INITIAL_VALUE.records).toHaveLength(2);
    expect(DATA_TABLE_INITIAL_VALUE.views).toHaveLength(1);
    expect(DATA_TABLE_INITIAL_VALUE.views[0].type).toBe("grid");
    expect(DATA_TABLE_INITIAL_VALUE.activeViewId).toBe(DATA_TABLE_INITIAL_VALUE.views[0].id);
    // gallery：文本列 + 附件列（2 列）+ **只有**画册视图（封面 = 附件字段）
    expect(DATA_TABLE_GALLERY_INITIAL_VALUE.records).toHaveLength(3);
    expect(DATA_TABLE_GALLERY_INITIAL_VALUE.fields[0].type).toBe("text");
    expect(DATA_TABLE_GALLERY_INITIAL_VALUE.fields[1].type).toBe("attachment");
    // 261210：卡片默认带名字（主字段 = 卡片 1/2/3），可随时改
    expect(DATA_TABLE_GALLERY_INITIAL_VALUE.records.map((record) => record.values[DATA_TABLE_GALLERY_INITIAL_VALUE.fields[0].id]))
      .toEqual(["卡片 1", "卡片 2", "卡片 3"]);
    expect(DATA_TABLE_GALLERY_INITIAL_VALUE.views).toHaveLength(1);
    const galleryView = DATA_TABLE_GALLERY_INITIAL_VALUE.views[0];
    expect(galleryView.type).toBe("gallery");
    expect(DATA_TABLE_GALLERY_INITIAL_VALUE.activeViewId).toBe(galleryView.id);
    expect(galleryView.galleryCoverFieldId).toBe(DATA_TABLE_GALLERY_INITIAL_VALUE.fields[1].id);
    // kanban：单选列（3 个选项）+ **只有**看板视图（分组 = 单选字段）
    expect(DATA_TABLE_KANBAN_INITIAL_VALUE.records).toHaveLength(3);
    expect(DATA_TABLE_KANBAN_INITIAL_VALUE.fields[1].type).toBe("select");
    expect(DATA_TABLE_KANBAN_INITIAL_VALUE.fields[1].options?.map((o) => o.name)).toEqual(["待办", "进行中", "已完成"]);
    expect(DATA_TABLE_KANBAN_INITIAL_VALUE.views).toHaveLength(1);
    const kanbanView = DATA_TABLE_KANBAN_INITIAL_VALUE.views[0];
    expect(kanbanView.type).toBe("kanban");
    expect(DATA_TABLE_KANBAN_INITIAL_VALUE.activeViewId).toBe(kanbanView.id);
    expect(kanbanView.kanbanGroupFieldId).toBe(DATA_TABLE_KANBAN_INITIAL_VALUE.fields[1].id);
  });

  it("共享 initValue 可被识别；新建值（id 已重新生成）不再等于模板", () => {
    expect(isTemplateValueOf(DATA_TABLE_INITIAL_VALUE, "grid")).toBe(true);
    expect(isTemplateValueOf(DATA_TABLE_GALLERY_INITIAL_VALUE, "gallery")).toBe(true);
    expect(isTemplateValueOf(DATA_TABLE_KANBAN_INITIAL_VALUE, "kanban")).toBe(true);
    expect(isTemplateValueOf(createDataTableValue("grid"), "grid")).toBe(false);
    expect(DATA_TABLE_TEMPLATE_CARD_NAME).toEqual({
      grid: DATA_TABLE_CARD_NAME,
      gallery: DATA_TABLE_GALLERY_CARD_NAME,
      kanban: DATA_TABLE_KANBAN_CARD_NAME,
    });
  });

  it("model.ts 只做 re-export（对外 API 仍是同一批对象）", () => {
    expect(INITIAL_FROM_MODEL).toBe(DATA_TABLE_INITIAL_VALUE);
    expect(GALLERY_FROM_MODEL).toBe(DATA_TABLE_GALLERY_INITIAL_VALUE);
    expect(KANBAN_FROM_MODEL).toBe(DATA_TABLE_KANBAN_INITIAL_VALUE);
    expect(isTemplateValue(DATA_TABLE_INITIAL_VALUE, "grid")).toBe(true);
    expect(createFromModel).toBe(createDataTableValue);
  });
});

describe("插入用卡值（内核 customBlock 形状）", () => {
  it("$name / $htmlStr + 整份 initValue；三个入口各自的注册名", () => {
    const grid = dataTableInsertValue("grid");
    expect(grid.$name).toBe(DATA_TABLE_CARD_NAME);
    expect(grid.$htmlStr).toBe("");
    expect(grid.version).toBe(DATA_TABLE_INITIAL_VALUE.version);
    expect(grid.tableId).toBe(DATA_TABLE_INITIAL_VALUE.tableId);
    expect((grid.fields as unknown[]).length).toBe(2);
    expect(dataTableInsertValue("gallery").$name).toBe(DATA_TABLE_GALLERY_CARD_NAME);
    expect(dataTableInsertValue("kanban").$name).toBe(DATA_TABLE_KANBAN_CARD_NAME);
    // 默认 = 数据表（移动端 dock 用这一档）
    expect(dataTableInsertValue().$name).toBe(DATA_TABLE_CARD_NAME);
  });

  it("写入卡值不会改写共享 initValue（卡内编辑走不可变 ops）", () => {
    const shared = JSON.stringify(DATA_TABLE_INITIAL_VALUE);
    const value = dataTableInsertValue("grid");
    value.name = "被改了";
    (value.fields as Array<{ name: string }>)[0].name = "被改了";
    expect(JSON.stringify(DATA_TABLE_INITIAL_VALUE)).toBe(shared);
  });
});

describe("依赖面（移动端入口静态图）", () => {
  it("light 模块只 import core 纯卡值/纯工厂，不碰 React / 卡 UI / 附件层 / 内核", () => {
    const src = read("./initValues.ts");
    const imports = [...src.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const spec of imports) {
      expect(spec, "light 模块只许引 core：" + spec).toMatch(/^\.\.\/\.\.\/\.\.\/core\//);
      expect(spec).not.toMatch(/react|dataTableAssets|model\.js|lakeRuntime|\.css/);
    }
    expect(src).not.toMatch(/from "react"/);
  });

  it("卡注册从 light 模块取模板；移动 dock 只引 light 模块（不引卡 UI）", () => {
    const card = read("../dataTableCardRegistration.tsx");
    expect(card).toContain('from "./dataTableCard/initValues.js"');
    expect(card).toContain("DATA_TABLE_INITIAL_VALUE");
    expect(card).toContain('() => import("./dataTableCard")');
    expect(card).not.toMatch(/^import \{[^}]+\} from "\.\/dataTableCard";/m);
    const dock = read("../../../mobile/editor/DockPanels.tsx");
    expect(dock).toContain('from "../../features/editor/dataTableCard/initValues"');
    expect(dock).not.toContain('features/editor/dataTableCard"');
    expect(dock).not.toContain("dataTableCard/model");
  });
});
