// @vitest-environment jsdom
/**
 * 261225 正式包 2.1.5 现场：全选文档后只复制出其中一张表。
 * 根因是 selectedTableForClipboard 只要 cloneContents 里有 table 就当整表选择，
 * 抢先吞掉 EditorTab 的 getSelectionContent 全量选区兜底。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { selectedTableForClipboard } from "./selectionClipboard";

let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  host.innerHTML = '<div class="lake-content">'
    + '<h2>标题</h2><p>表前正文</p>'
    + '<table class="lake-table"><tbody><tr><td>甲</td><td>乙</td></tr><tr><td>1</td><td>2</td></tr></tbody></table>'
    + '<p>中间正文</p>'
    + '<table class="lake-table"><tbody><tr><td>丙</td><td>丁</td></tr></tbody></table>'
    + '<p>表后正文</p></div>';
  document.body.append(host);
  window.getSelection()?.removeAllRanges();
});
afterEach(() => {
  window.getSelection()?.removeAllRanges();
  host.remove();
});

function selectRange(range: Range) {
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

describe("selectedTableForClipboard：只有整表/表格范围才接管", () => {
  it("全选整篇文档（含多张表）不能命中整表复制（261225 正式包 bug）", () => {
    const range = document.createRange();
    range.selectNodeContents(host);
    selectRange(range);
    expect(selectedTableForClipboard(host)).toBeNull();
  });

  it("只选中一张表（含整张表）仍返回这张表", () => {
    const table = host.querySelector("table.lake-table") as HTMLTableElement;
    const range = document.createRange();
    range.selectNode(table);
    selectRange(range);
    const got = selectedTableForClipboard(host);
    expect(got?.textContent).toContain("甲");
  });

  it("选区从正文跨进表格有其它文字时，不抢整表复制", () => {
    const range = document.createRange();
    range.setStart(host.querySelector("p")!.firstChild!, 0);
    range.setEndAfter(host.querySelector("table.lake-table")!);
    selectRange(range);
    expect(selectedTableForClipboard(host)).toBeNull();
  });

  it("选区跨越多张完整表格时不能被当成单表复制", () => {
    const tables = host.querySelectorAll("table.lake-table");
    const range = document.createRange();
    range.setStartBefore(tables[0]);
    range.setEndAfter(tables[1]);
    selectRange(range);
    expect(selectedTableForClipboard(host)).toBeNull();
  });

  it("表格单元里的文字选区不命中整表复制", () => {
    const cell = host.querySelector("td")!.firstChild!;
    const range = document.createRange();
    range.selectNodeContents(cell);
    selectRange(range);
    expect(selectedTableForClipboard(host)).toBeNull();
  });

  it("内核伪选择标记仍走原路径", () => {
    window.getSelection()?.removeAllRanges();
    const table = host.querySelectorAll("table.lake-table")[1] as HTMLTableElement;
    table.setAttribute("ne-fake-table-selection", "true");
    expect(selectedTableForClipboard(host)).toBe(table);
  });
});