import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** 261222：新开文档下滑时 fit-width 表先被全列 40px 触底压成几千 px 超长表，约 300ms 后才闪正。
 *  根因/修法见 vendor LOCAL-CHANGES #40；此护栏钉住源码与重建产物都有「未连接时全列触底不落地」。 */
describe("fit-width 表首测防 40px 触底", () => {
  const src = readFileSync(path.resolve(process.cwd(), "vendor/lakex-doc-react/src/components/lakex/lakex.js"), "utf8");
  it("_updateFitWidth 在未连接/宽度 0 且全列 ≤40 时不写 colWidthsMap，逐帧重测（上限 240 帧）", () => {
    const at = src.indexOf("i = e._map(o, n.width);");
    expect(at).toBeGreaterThan(-1);
    const block = src.slice(at, at + 1800);
    expect(block).toContain("i.every(function (e) { return e <= 40; })");
    expect(block).toContain("!e._rootNode.isConnected || !(n && n.width > 0)");
    expect(block).toContain("(e._fitRetry || 0) < 240");
    expect(block).toContain("e._updateFitWidth();");
    expect(block.indexOf("_fitRetry")).toBeLessThan(block.indexOf("t.colWidthsMap.set(e.id, i)"));
    expect(block).toContain("e._fitRetry = 0;");
  });
  it("vendor dist 已带同一 guard（避免只改源码没重建）", () => {
    const dist = readFileSync(path.resolve(process.cwd(), "vendor/lakex-doc-react/dist/index.es.js"), "utf8");
    expect(dist).toContain("_fitRetry");
    expect(dist).toContain("_rootNode.isConnected");
  });
});
