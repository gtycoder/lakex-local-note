import type { ThemeMode } from "./settings";
import { themeById } from "./themes";
import { syncSkinStylesheet } from "./skinStyles";

/** 应用皮肤：经典四套仍用各自的 data-theme 取值；三套新皮肤用「基础色阶 + data-skin」叠加。
 *  night 的 data-theme=dark 让内核/画板/手柄沿用既有暗色判据，data-skin 负责覆盖成 Obsidian 皮肤；
 *  paper/proof 以 light 为兼容底色。这样老代码的 `dataset.theme === "dark"` 判据无需逐个改造。 */
export function applyTheme(theme: ThemeMode): void {
  const { colorScheme, deferred } = themeById(theme);
  const dataTheme = deferred ? (colorScheme === "dark" ? "dark" : "light") : theme;
  document.documentElement.dataset.theme = dataTheme;
  if (deferred) document.documentElement.dataset.skin = theme;
  else delete document.documentElement.dataset.skin;
  document.documentElement.style.colorScheme = colorScheme;
  // 261227：三套新皮肤走按需 stylesheet；经典四套仍由入口 CSS 提供。
  syncSkinStylesheet(theme);
  // win32 融合标题栏（261123）：原生窗口控制按钮配色跟随主题色阶（light/dark 档；暖色/清爽属 light）。
  // 只发色阶字符串——配色常量单一来源 = electron/mainWindowOptions.ts（glue 测试对 themes/*.css 逐值校验）。
  // 直接走 window.lakeNative（不 import native.ts：本文件在移动入口图里，引包装层会伤 mobile entry 预算）；
  // 非 win32 主进程忽略、移动端桥无此键 ⇒ 无副作用。
  window.lakeNative?.setTitleBarOverlayScheme?.(colorScheme);
}
