import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** 261221：自适应宽度表格（ne-table-hole.ne-full-width）下方仍有一条不能滚的横向滚动条：
 *  vendor 对 ne-table-inner-wrap 无条件 overflow-x: scroll；实测宽度小数时 scrollWidth === clientWidth，
 *  无真正滚动距离却永远占 15px 滚动条槽。只对 fitWidth 表改 auto（真溢出仍可滚）。 */
describe("自适应表格横向滚动条", () => {
  const css = readFileSync(new URL("./app/editor.css", import.meta.url), "utf8");
  it("只把 ne-full-width 的 table inner wrap 改成 overflow-x:auto", () => {
    expect(css).toContain(".lake-editor-mount .ne-engine ne-table-hole.ne-full-width ne-table-inner-wrap { overflow-x: auto; }");
  });
  it("没有全局改 ne-table-inner-wrap（非 fitWidth 表保持 vendor 的横向滚动语义）", () => {
    expect(css).not.toMatch(/^\s*ne-table-inner-wrap\s*\{[^}]*overflow-x:\s*auto/m);
    expect(css).not.toMatch(/\nne-table-inner-wrap\s*\{[^}]*overflow-x:\s*auto/m);
  });
});
