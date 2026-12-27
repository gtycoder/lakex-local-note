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
/** 自定义皮肤包的运行时 <style>（编译 CSS 存于 skin-packs localStorage；不产生外部请求）。 */
export const SKIN_CUSTOM_STYLE_ID = "lakex-skin-custom";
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
/** 挂载/更新/移除自定义皮肤包的已编译 CSS。桌面端放进 @layer skins（与内置按需皮肤同层，后挂载者胜），移动端保持未分层。 */
export function syncCustomSkinStyle(css: string | null): void {
  if (typeof document === "undefined") return;
  let style = document.getElementById(SKIN_CUSTOM_STYLE_ID) as HTMLStyleElement | null;
  if (!css) {
    style?.remove();
    return;
  }
  if (!style) {
    style = document.createElement("style");
    style.id = SKIN_CUSTOM_STYLE_ID;
    style.dataset.lakeSkin = "custom";
  }
  const text = currentPlatform() === "desktop" ? `@layer skins {\n${css}\n}` : css;
  if (style.textContent !== text) style.textContent = text;
  // 必须在 base 的内置按需 <link> 之后（同层/同特异性时后者才是最终样式）。
  if (style.parentNode !== document.head || document.head.lastElementChild !== style) document.head.appendChild(style);
}
