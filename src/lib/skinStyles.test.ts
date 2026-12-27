// @vitest-environment jsdom
/** 261227：三套按需皮肤（paper/night/proof）的样式表映射与 data-theme/data-skin 叠加契约。 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyTheme } from "./theme";
import { SKIN_STYLESHEET_ID, skinStylesheetHref, syncSkinStylesheet } from "./skinStyles";

beforeEach(() => {
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-skin");
  document.documentElement.style.colorScheme = "";
  document.body.className = "";
  document.getElementById(SKIN_STYLESHEET_ID)?.remove();
});
afterEach(() => {
  document.getElementById(SKIN_STYLESHEET_ID)?.remove();
});

describe("按需皮肤样式表（261227）", () => {
  it("经典主题不走外部表；新皮肤按端生成 /skins/<end>/<id>.css", () => {
    expect(skinStylesheetHref("light", "desktop")).toBeNull();
    expect(skinStylesheetHref("paper", "desktop")).toBe("/skins/desktop/paper.css");
    expect(skinStylesheetHref("night", "desktop")).toBe("/skins/desktop/night.css");
    expect(skinStylesheetHref("proof", "desktop")).toBe("/skins/desktop/proof.css");
    expect(skinStylesheetHref("night", "mobile")).toBe("/skins/mobile/night.css");
    // 移动端不支持的 classic warm 仍不回退外部表
    expect(skinStylesheetHref("warm", "mobile")).toBeNull();
  });

  it("applyTheme：新皮肤用基础 data-theme + data-skin；night 兼容既有 dark 判据", () => {
    applyTheme("night");
    const html = document.documentElement;
    expect(html.dataset.theme).toBe("dark");
    expect(html.dataset.skin).toBe("night");
    expect(html.style.colorScheme).toBe("dark");
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/desktop/night.css");

    applyTheme("paper");
    expect(html.dataset.theme).toBe("light");
    expect(html.dataset.skin).toBe("paper");
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/desktop/paper.css");

    applyTheme("light");
    expect(html.dataset.theme).toBe("light");
    expect(html.hasAttribute("data-skin")).toBe(false);
    expect(document.getElementById(SKIN_STYLESHEET_ID)).toBeNull();
  });

  it("移动端 body.lake-mobile 时切换到 mobile 资源；sync 直接切换/移除", () => {
    document.body.classList.add("lake-mobile");
    applyTheme("proof");
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/mobile/proof.css");
    syncSkinStylesheet("paper");
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/mobile/paper.css");
    syncSkinStylesheet("light");
    expect(document.getElementById(SKIN_STYLESHEET_ID)).toBeNull();
  });
});
