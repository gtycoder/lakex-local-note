/**
 * 261227 QA：Android 阅读态点图片触发 window error：
 * `this.miniToolbarPreOption is not a function`。
 *
 * vendor 的 imageToolbar 用数组 `miniToolbar: []` 关闭原生图片栏；内核却把 image.miniToolbar
 * 挂到 miniToolbarPreOption 后直接调用。空数组真值 ⇒ 进入调用 ⇒ 抛错。本应用直接调
 * createOpenEditor/Viewer（不走 vendor 带 <ImageToolbar> 的 LakexEditor 包装层），
 * 原生图片栏本来就应关闭（showMiniToolbarWhen:"never"）。
 * 这里钉住包装层的函数兜底，并在 vendor 改成函数后提醒移除这层兼容。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("图片原生 miniToolbar 的函数契约兜底", () => {
  it("lakeRuntime 在 deepMerge 后把 image.miniToolbar 覆写为返回 null 的函数", () => {
    const runtime = read("./lakeRuntime.ts");
    expect(runtime).toMatch(/mergedImage\.miniToolbar\s*=\s*\(\)\s*=>\s*null/);
    expect(runtime.indexOf("mergedImage.miniToolbar = () => null")).toBeGreaterThan(
      runtime.indexOf("const mergedOptions = deepMerge(defaultConfig, customOptions)")
    );
  });

  it("vendor imageToolbar 仍是数组关闭原生栏（若已改函数，可移除兼容层）", () => {
    const vendor = read("../../../vendor/lakex-doc-react/src/components/plugin/imageToolbar/index.ts");
    expect(vendor).toMatch(/miniToolbar:\s*\[\s*\]/);
  });
});
