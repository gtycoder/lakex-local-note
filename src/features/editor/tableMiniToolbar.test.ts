/**
 * 261225 用户：Lake 文档内插入的表格，悬浮工具栏的「全屏」按钮去掉（点击后样式坏）。
 *
 * 内核 miniToolbar 服务按 item.name 过滤 disabledItems；表格编辑态卡片栏
 * `_getTableCardToolbar` 与阅读态容器栏 `_transformToolbarItem` 都走 `getDisabledMiniToolbarItems()`。
 * 这里钉住配置存在，并钉住内核两处入口仍叫 maximize（升级内核改名时本护栏先红）。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Lake 文档表格悬浮工具栏：去掉全屏按钮", () => {
  it("lakeRuntime 把 miniToolbar.disabledItems 设为 maximize", () => {
    const runtime = read("./lakeRuntime.ts");
    expect(runtime).toMatch(/miniToolbar:\s*\{\s*disabledItems:\s*\["maximize"\]\s*\}/);
  });

  it("内核的表格编辑态卡片栏 / 阅读态容器栏仍提供 maximize 入口", () => {
    const lakex = read("../../../vendor/lakex-doc-react/src/components/lakex/lakex.js");
    expect(lakex).toContain("name: 'maximize'");
    expect(lakex).toContain("['copyLink', '|', 'maximize']");
  });
});
