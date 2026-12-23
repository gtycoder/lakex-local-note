import { describe, expect, it } from "vitest";
import { createDataTableValue } from "./initValues";
import { buildDataTableDocumentTable } from "./toDocumentTable";
import type { DataTableCardValue } from "../../../core/dataTableCard/value.js";

function cell(value: DataTableCardValue, row: number, field: number, text: string): DataTableCardValue {
  const record = value.records[row];
  return { ...value, records: value.records.map((item, index) => index === row
    ? { ...record, values: { ...record.values, [value.fields[field].id]: text } }
    : item) };
}

describe("261222 数据表卡 → 文档表格", () => {
  it("表头+全部记录按当前视图转成 GFM 表格；管道符与换行转义", () => {
    let value = createDataTableValue("grid");
    value = { ...value, fields: value.fields.map((field, index) => ({ ...field, name: index === 0 ? "名称" : "备注|备注" })) };
    value = cell(value, 0, 0, "a|b");
    value = cell(value, 0, 1, "line1\nline2");
    const plan = buildDataTableDocumentTable(value);
    expect(plan.columns).toBe(2);
    expect(plan.rows).toBe(2);
    expect(plan.markdown.split("\n")[0]).toBe("| 名称 | 备注\\|备注 |");
    expect(plan.markdown).toContain("a\\|b");
    expect(plan.markdown).toContain("line1<br>line2");
    expect(plan.viewName).toBe("表格");
  });

  it("当前视图隐藏字段不转；若无可见字段回退全部字段", () => {
    const value = createDataTableValue("grid");
    const hiddenId = value.fields[1].id;
    const next = { ...value, views: value.views.map((view, i) => i === 0 ? { ...view, hiddenFieldIds: [hiddenId] } : view) };
    const plan = buildDataTableDocumentTable(next);
    expect(plan.columns).toBe(1);
    expect(plan.markdown).toContain("字段 1");
    expect(plan.markdown).not.toContain("字段 2");
  });


  it("图片/附件字段必须转成 inline image/file 卡，不是文件名文本（261222 修正）", () => {
    const base = createDataTableValue("gallery");
    const att = base.fields[1];
    expect(att.type).toBe("attachment");
    const refs = [
      { filename: "1796868125897_c1a8aedd.png", url: "http://127.0.0.1:19876/note-1/1796868125897_c1a8aedd.png", name: "封面.png", size: 100, mime: "image/png" },
      { filename: "1796868125898_c1a8aedd.pdf", url: "http://127.0.0.1:19876/note-1/1796868125898_c1a8aedd.pdf", name: "报告.pdf", size: 200, mime: "application/pdf" },
    ];
    const next = { ...base, records: base.records.map((record, i) => i === 0 ? { ...record, values: { ...record.values, [att.id]: refs } } : record) };
    const plan = buildDataTableDocumentTable(next);
    expect(plan.mediaCount).toBe(2);
    const cards = [...plan.html.matchAll(/<card\s+type="inline"\s+name="([^"]+)"\s+value="data:([^"]+)"/g)].map((m) => ({
      name: m[1],
      value: JSON.parse(decodeURIComponent(m[2])) as Record<string, unknown>,
    }));
    expect(cards.map((card) => card.name)).toEqual(["image", "file"]);
    expect(cards[0].value.src).toBe(refs[0].url);
    expect(cards[0].value.status).toBe("done");
    expect(cards[1].value.src).toBe(refs[1].url);
    expect(cards[1].value.name).toBe("报告.pdf");
    expect(cards[1].value.ext).toBe("pdf");
    expect(plan.html).not.toContain("<img");
    expect(plan.html).toContain("字段 1");
  });
});
