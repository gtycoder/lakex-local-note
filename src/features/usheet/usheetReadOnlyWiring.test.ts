import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 只读写保护的宿主接线护栏（261215）：两端都必须挂命令守卫、行列尺寸权限点，
 * 并在首帧 Rendered 后把只读态再落一遍（内核 WorkbookEdit 初始化晚于 createWorkbook）。
 */
const DESKTOP = readFileSync(new URL("./UniverSheetEditor.tsx", import.meta.url), "utf8");
const MOBILE = readFileSync(new URL("../../mobile/usheet/MobileUsheetViewer.tsx", import.meta.url), "utf8");

describe("usheet 只读保护接线", () => {
  for (const [name, source] of [["桌面", DESKTOP], ["移动", MOBILE]] as const) {
    it(name + "：命令守卫 + 行列尺寸权限 + Rendered 重放都在", () => {
      expect(source).toContain("installUsheetReadOnlyCommandGuard(");
      expect(source).toContain("setUsheetDimensionPermissions(");
      expect(source).toContain("subscribeUsheetReadOnlyAfterRender(");
      expect(source, name + " Rendered 重放必须重设当前只读态").toMatch(
        /subscribeUsheetReadOnlyAfterRender\([\s\S]{0,500}?setEditable\(/,
      );
    });
  }
});
