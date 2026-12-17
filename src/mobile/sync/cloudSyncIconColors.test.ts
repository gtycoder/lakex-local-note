import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** 261217 用户点单：存在待上传用醒目黄、待下载用醒目蓝（移动 + 桌面云图标）。 */
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const mobileCss = read("../mobile.css");
const desktopChrome = read("../../styles/chrome.css");

describe("云同步图标方向色（待上传黄 / 待下载蓝）", () => {
  it("移动端：上传/下载/双向箭头分别使用方向色", () => {
    expect(mobileCss).toContain(".mb-cloud-sync--pending { color: var(--lake-cloud-upload); }");
    expect(mobileCss).toContain(".mb-cloud-sync--download { color: var(--lake-cloud-download); }");
    expect(mobileCss).toContain(".mb-cloud-sync-up { color: var(--lake-cloud-upload); }");
    expect(mobileCss).toContain(".mb-cloud-sync-down { color: var(--lake-cloud-download); }");
  });

  it("桌面端：pending 上传金色、remoteAhead 下载蓝色都有独立选择器", () => {
    expect(desktopChrome).toContain(".sync-status-button.pending { color: var(--lake-cloud-upload); }");
    expect(desktopChrome).toContain(".sync-status-button.pending.sync-status-button--download { color: var(--lake-cloud-download); }");
  });

  it("两端浅/深色主题都定义了独立云图标令牌", () => {
    for (const file of ["../theme/light.css", "../theme/dark.css", "../../styles/themes/light.css", "../../styles/themes/dark.css", "../../styles/themes/warm.css"]) {
      const css = read(file);
      expect(css, file).toContain("--lake-cloud-upload:");
      expect(css, file).toContain("--lake-cloud-download:");
    }
  });
});
