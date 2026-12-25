import { describe, expect, it } from "vitest";
import { mobileViewTabLabel, mobileViewTabs, mobileViewTypeLabel, resolveMobileDefaultViewId } from "./mobileBitableViewTabs";
import { createBitableView, createDefaultBitableTable } from "../../core/bitableDoc";

describe("移动端视图页签 / 默认视图", () => {
  it("默认视图 = 第一个表单视图（用户 261030：进来默认选中表单）", () => {
    const table = createDefaultBitableTable("表");
    table.views = [createBitableView("grid", "表格", "v-grid"), createBitableView("form", "表单", "v-form")];
    table.activeViewId = "v-grid";
    expect(resolveMobileDefaultViewId(table)).toBe("v-form");
  });

  it("没有表单视图时回落正文 activeViewId，再回落第一视图", () => {
    const table = createDefaultBitableTable("表");
    table.views = [createBitableView("kanban", "看板", "v-k"), createBitableView("grid", "表格", "v-grid")];
    table.activeViewId = "v-grid";
    expect(resolveMobileDefaultViewId(table)).toBe("v-grid");
    table.activeViewId = "gone";
    expect(resolveMobileDefaultViewId(table)).toBe("v-k");
  });

  it("页签文案 = 用户可见的视图名（改名即时刷新），空名回落类型短标签", () => {
    expect(mobileViewTabLabel(createBitableView("form", "A", "a"))).toBe("A");
    expect(mobileViewTabLabel(createBitableView("grid", "B", "b"))).toBe("B");
    expect(mobileViewTabLabel(createBitableView("grid", "   ", "c"))).toBe("表格");
    expect(mobileViewTabLabel({ id: "c", name: "C", type: "weird" })).toBe("C");
    // 261225 用户报：重命名后顶部页签仍停在类型短标签（表格 / 表单）
    expect(mobileViewTabLabel(createBitableView("grid", "观点", "d"))).toBe("观点");
  });

  it("类型短标签只做视图列表右侧的类型提示，不随用户改名变化", () => {
    expect(mobileViewTypeLabel(createBitableView("form", "观点", "a"))).toBe("表单");
    expect(mobileViewTypeLabel(createBitableView("grid", "收集", "b"))).toBe("表格");
    expect(mobileViewTypeLabel({ id: "c", name: "C", type: "weird" })).toBe("C");
  });

  it("页签按视图名展示；同名第 2 个起自动编号（不改存储名）", () => {
    const table = createDefaultBitableTable("表");
    table.views = [
      createBitableView("grid", "表格一", "v1"),
      createBitableView("grid", "表格二", "v2"),
      createBitableView("form", "我的表单", "v3"),
      createBitableView("grid", "第三张", "v4"),
    ];
    expect(mobileViewTabs(table).map((tab) => tab.label)).toEqual(["表格一", "表格二", "我的表单", "第三张"]);
    // 只改展示：存储名一个都不动
    expect(table.views.map((view) => view.name)).toEqual(["表格一", "表格二", "我的表单", "第三张"]);

    table.views = [createBitableView("grid", "观点", "v1"), createBitableView("grid", "观点", "v2")];
    expect(mobileViewTabs(table).map((tab) => tab.label)).toEqual(["观点", "观点 2"]);
  });

  it("未知类型页签按视图名分组编号（第 2 个同名加序号）", () => {
    const table = createDefaultBitableTable("表");
    table.views = [
      { id: "g1", name: "甘特", type: "gantt" },
      { id: "g2", name: "甘特", type: "gantt" },
      { id: "g3", name: "其他", type: "gantt" },
    ];
    expect(mobileViewTabs(table).map((tab) => tab.label)).toEqual(["甘特", "甘特 2", "其他"]);
  });
});
