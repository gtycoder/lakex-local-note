import { describe, expect, it } from "vitest";
import { applyLiteCardProfile, HEAVY_CARD_NAMES } from "./liteCardProfile";

function opts() {
  return {
    customCard: { cards: [
      ...HEAVY_CARD_NAMES.filter((_, i) => i % 2 === 0).map((name) => ({ config: { name } })),
      ...HEAVY_CARD_NAMES.filter((_, i) => i % 2 === 1).map((name) => ({ name })),
      { config: { name: "lake-note-ref-other" } },
      { config: { name: "another" } },
      { name: "another-vendor" },
    ] },
    slash: { cardSelect: {
      general: { groups: [
        { title: "布局", items: ["h1", "custom-drawing-board", { name: "columns", childMenus: ["columns2", "custom-uml-board"] }] },
        { title: "画板", items: ["custom-flowchart-board", "custom-drawing-mindmap-board"] },
        { title: "保留", items: ["h1", "codeblock"] },
      ] },
      table: { groups: [{ title: "数据视图", items: ["custom-lake-data-table", "custom-lake-data-table-gallery", "custom-lake-data-table-kanban"] }] },
    } },
  };
}

describe("liteCardProfile（261227 减负试验）", () => {
  it("摘掉 13 张重卡的注册并清掉所有 slash 面板中的插入项", () => {
    const o = opts();
    const res = applyLiteCardProfile(o);
    expect(res.removedCards.sort()).toEqual([...HEAVY_CARD_NAMES].sort());
    expect(o.customCard.cards.map((c) => c.config?.name ?? c.name)).toEqual(["lake-note-ref-other", "another", "another-vendor"]);
    const groups = o.slash.cardSelect.general.groups as Array<{ title?: string; items: unknown[] }>;
    expect(groups.map((g) => g.title)).toEqual(["布局", "保留"]);
    expect(groups[0].items[0]).toBe("h1");
    expect(JSON.stringify(groups[0].items)).not.toContain("drawing-board");
    expect(JSON.stringify(groups[0].items)).not.toContain("uml-board");
    expect(groups[1].items).toEqual(["h1", "codeblock"]);
    expect(o.slash.cardSelect.table.groups).toEqual([]);
  });

  it("不做 full / 没命中重卡时原样保留", () => {
    const o = { customCard: { cards: [{ config: { name: "another" } }] }, slash: { cardSelect: { general: { groups: [{ items: ["h1"] }] } } } };
    const before = JSON.stringify(o);
    expect(applyLiteCardProfile(o).removedCards).toEqual([]);
    expect(JSON.stringify(o)).toBe(before);
  });
});
