import { describe, expect, it } from "vitest";
import {
  applyForbiddenCardInserts,
  BITABLE_RICH_TEXT_FORBIDDEN_CARD_NAMES,
  BOARD_FAMILY_CARD_NAMES,
  DATA_TABLE_CARD_NAMES,
  installForbiddenCardInsertGuard,
  TABS_INSERT_FORBIDDEN_CARD_NAMES,
} from "./liteCardProfile";

const TABS_WITH_BOARD = ["lake-tabs", ...BOARD_FAMILY_CARD_NAMES] as const;

function opts() {
  return {
    customCard: { cards: [
      ...BOARD_FAMILY_CARD_NAMES.map((name) => ({ config: { name } })),
      ...DATA_TABLE_CARD_NAMES.map((name) => ({ name })),
      { config: { name: "lake-tabs" } },
      { config: { name: "lake-note-ref" } },
    ] },
    slash: { cardSelect: {
      general: { groups: [
        { title: "布局", items: ["h1", "custom-lake-tabs", { name: "columns", childMenus: ["columns2", "custom-uml-board"] }] },
        { title: "画板", items: ["custom-drawing-board", "custom-flowchart-board", "custom-uml-board", "custom-drawing-mindmap-board"] },
        { title: "保留", items: ["h1", "codeblock"] },
      ] },
      table: { groups: [{ title: "数据视图", items: ["custom-lake-data-table", "custom-lake-data-table-gallery", "custom-lake-data-table-kanban"] }] },
      collapse: { groups: [{ items: ["h1", "custom-lake-tabs"] }] },
    } },
  };
}

describe("lite 动态插入禁用（261227）", () => {
  it("页签卡：只剩湖 tabs 与画板族，不摘 customCard 注册（已有内容仍能显示）", () => {
    const o = opts();
    const cardsBefore = o.customCard.cards;
    const cardsJson = JSON.stringify(o.customCard);
    expect(TABS_INSERT_FORBIDDEN_CARD_NAMES).toEqual(["lake-tabs"]);
    const res = applyForbiddenCardInserts(o, TABS_WITH_BOARD);
    expect(o.customCard.cards).toBe(cardsBefore);
    expect(JSON.stringify(o.customCard)).toBe(cardsJson);
    expect([...new Set(res.removedSlashItems)].sort()).toEqual([
      "custom-drawing-board", "custom-drawing-mindmap-board", "custom-flowchart-board", "custom-lake-tabs", "custom-uml-board",
    ].sort());
    const general = o.slash.cardSelect.general.groups as Array<{ title?: string; items: unknown[] }>;
    expect(general.map((g) => g.title ?? "")).toEqual(["布局", "保留"]);
    expect(JSON.stringify(general)).not.toContain("custom-lake-tabs");
    expect(JSON.stringify(general)).not.toContain("drawing-board");
    const layout = general[0].items[1] as { childMenus?: unknown[] };
    expect(layout.childMenus).toEqual(["columns2"]);
    expect((o.slash.cardSelect.table.groups as unknown[]).length).toBe(1); // 数据表不在页签禁用集里
    expect((o.slash.cardSelect.collapse.groups[0].items as unknown[])).toEqual(["h1"]);
  });

  it("多维表富文本：只禁数据表 3 项，画板与页签卡仍在", () => {
    const o = opts();
    const res = applyForbiddenCardInserts(o, BITABLE_RICH_TEXT_FORBIDDEN_CARD_NAMES);
    expect(res.removedSlashItems.sort()).toEqual([
      "custom-lake-data-table", "custom-lake-data-table-gallery", "custom-lake-data-table-kanban",
    ].sort());
    const generalJson = JSON.stringify(o.slash.cardSelect.general.groups);
    expect(generalJson).toContain("custom-drawing-board");
    expect(generalJson).toContain("custom-lake-tabs");
    expect((o.slash.cardSelect.table.groups as unknown[]).length).toBe(0);
    expect(JSON.stringify(o.customCard)).toContain("lake-data-table");
  });

  it("空禁用集 / 未命中不改变配置", () => {
    const o = opts();
    const before = JSON.stringify(o);
    expect(applyForbiddenCardInserts(o, []).removedSlashItems).toEqual([]);
    expect(applyForbiddenCardInserts(o, ["not-a-card"]).removedSlashItems).toEqual([]);
    expect(JSON.stringify(o)).toBe(before);
  });
});

describe("installForbiddenCardInsertGuard", () => {
  it("intercept insertCard(customBlock, 禁用卡) → false；允许的卡与其他命令照常", () => {
    const calls: unknown[][] = [];
    const editor = { execCommand: (name: string, ...args: unknown[]) => { calls.push([name, ...args]); return "original"; } };
    installForbiddenCardInsertGuard(editor, TABS_WITH_BOARD);
    expect(editor.execCommand("insertCard", "customBlock", { $name: "lake-tabs" })).toBe(false);
    expect(editor.execCommand("insertCard", "customBlock", { $name: "drawing-board" })).toBe(false);
    expect(editor.execCommand("insertCard", "customBlock", { $name: "lake-note-ref" })).toBe("original");
    expect(editor.execCommand("insertCard", "table")).toBe("original");
    expect(editor.execCommand("style", "bold")).toBe("original");
    expect(calls.map((c) => c[0])).toEqual(["insertCard", "insertCard", "style"]);
  });

  it("重复 install 会并入新集合且只包一层", () => {
    const calls: unknown[][] = [];
    const editor = { execCommand: (...args: unknown[]) => { calls.push(args); return "original"; } };
    installForbiddenCardInsertGuard(editor, ["lake-tabs"]);
    installForbiddenCardInsertGuard(editor, ["drawing-board"]);
    expect(editor.execCommand("insertCard", "customBlock", { $name: "lake-tabs" })).toBe(false);
    expect(editor.execCommand("insertCard", "customBlock", { $name: "drawing-board" })).toBe(false);
    expect(editor.execCommand("insertCard", "customBlock", { $name: "lake-note-ref" })).toBe("original");
    expect(calls.length).toBe(1);
  });
});
