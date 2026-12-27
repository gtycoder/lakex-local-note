import { describe, expect, it } from "vitest";
import { importColdModule } from "./lazyImport.js";

describe("importColdModule：冷模块加载失败给可读错误", () => {
  it("成功时原样返回模块", async () => {
    await expect(importColdModule("测试模块", async () => ({ value: 42 }))).resolves.toEqual({ value: 42 });
  });

  it("失败时带模块标签与原始原因（Error）", async () => {
    await expect(importColdModule("Word/Excel 导入解析模块", async () => { throw new Error("Cannot find module 'mammoth'"); }))
      .rejects.toThrow("Word/Excel 导入解析模块加载失败：Cannot find module 'mammoth'（请重启应用后重试）");
  });

  it("失败时也保留非 Error 原因", async () => {
    await expect(importColdModule("AI 客户端模块", async () => { throw "boom"; }))
      .rejects.toThrow("AI 客户端模块加载失败：boom（请重启应用后重试）");
  });
});
