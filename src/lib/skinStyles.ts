/**
 * 按需皮肤样式表（261227）。
 *
 * 经典四套主题仍随入口样式加载；新增三套皮肤体积较大，移动到 `public/skins/<端>/<id>.css`，
 * 仅在选中时挂载——不把主题 CSS 塞进桌面/移动首屏预算。
 * 每个文件的所有选择器都限定在 `html[data-skin="<id>"][data-theme]` 下（基础 data-theme
 * 取 light/dark，既有内核/画板的暗色判据无需改造）；桌面文件放在 `@layer skins`，
 * 移动文件沿用现有移动主题的未分层加载方式。
 */
import { themeById } from "./themes";

export const SKIN_STYLESHEET_ID = "lake-skin-stylesheet";
export type SkinStylesheetPlatform = "desktop" | "mobile";

function currentPlatform(): SkinStylesheetPlatform {
  return typeof document !== "undefined" && document.body?.classList.contains("lake-mobile") ? "mobile" : "desktop";
}

export function skinStylesheetHref(id: string, platform: SkinStylesheetPlatform = currentPlatform()): string | null {
  const theme = themeById(id);
  if (!theme.deferred) return null;
  if (platform === "mobile" && theme.mobileSupported === false) return null;
  return `/skins/${platform}/${theme.id}.css`;
}

/** 同步当前皮肤的外部 stylesheet：只保留当前需要的一张，经典主题/失效皮肤直接移除。 */
export function syncSkinStylesheet(id: string): void {
  if (typeof document === "undefined") return;
  const href = skinStylesheetHref(id);
  let link = document.getElementById(SKIN_STYLESHEET_ID) as HTMLLinkElement | null;
  if (!href) {
    link?.remove();
    return;
  }
  if (!link) {
    link = document.createElement("link");
    link.id = SKIN_STYLESHEET_ID;
    link.rel = "stylesheet";
    link.dataset.lakeSkin = "true";
    document.head.appendChild(link);
  }
  if (link.getAttribute("href") !== href) link.setAttribute("href", href);
}
