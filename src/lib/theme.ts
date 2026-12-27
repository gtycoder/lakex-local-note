import type { ThemeMode } from "./settings";
import { isLakeThemeId, themeById, type LakeThemeId } from "./themes";
import { syncCustomSkinStyle, syncSkinStylesheet } from "./skinStyles";

/** 应用内置皮肤：经典四套仍用各自的 data-theme 取值；三套新皮肤用「基础色阶 + data-skin」叠加。
 *  night 的 data-theme=dark 让内核/画板/手柄沿用既有暗色判据，data-skin 负责覆盖成 Obsidian 皮肤；
 *  paper/proof 以 light 为兼容底色。这样老代码的 `dataset.theme === "dark"` 判据无需逐个改造。 */
function applyBuiltinTheme(theme: LakeThemeId): void {
  const { id, colorScheme, deferred } = themeById(theme);
  const dataTheme = deferred ? (colorScheme === "dark" ? "dark" : "light") : id;
  const root = document.documentElement;
  root.dataset.theme = dataTheme;
  if (deferred) root.dataset.skin = id;
  else delete root.dataset.skin;
  delete root.dataset.customSkin;
  root.style.colorScheme = colorScheme;
  // 261227：三套新皮肤走按需 stylesheet；经典四套仍由入口 CSS 提供。
  syncSkinStylesheet(id);
  syncCustomSkinStyle(null);
  // win32 融合标题栏（261123）：原生窗口控制按钮配色跟随主题色阶（light/dark 档；暖色/清爽属 light）。
  // 只发色阶字符串——配色常量单一来源 = electron/mainWindowOptions.ts（glue 测试对 themes/*.css 逐值校验）。
  // 直接走 window.lakeNative（不 import native.ts：本文件在移动入口图里，引包装层会伤 mobile entry 预算）；
  // 非 win32 主进程忽略、移动端桥无此键 ⇒ 无副作用。
  window.lakeNative?.setTitleBarOverlayScheme?.(colorScheme);
}

/** 单调序号：自定义皮肤解析是异步懒加载，切回内置或再次切换后丢弃过期回调（避免旧皮肤盖回新主题）。 */
let themeApplySeq = 0;

/** 应用皮肤（261227）：内置皮肤同步应用；自定义皮肤包在按需 chunk（skinPackCustomTheme）里按
 *  「base 内置皮肤 + data-custom-skin + 已编译作用域 CSS」叠加。首帧由 index/mobile.html 内联脚本预先挂载。 */
export function applyTheme(theme: ThemeMode): void | Promise<void> {
  const seq = ++themeApplySeq;
  if (isLakeThemeId(theme)) {
    applyBuiltinTheme(theme);
    return;
  }
  // 返回 Promise 便于调用方/测试等待异步 chunk 落定；常规调用方忽略返回值即可（内置皮肤仍同步生效）。
  return import("./skinPackCustomTheme").then(({ applyCustomSkinTheme }) => {
    if (seq !== themeApplySeq) return;
    applyCustomSkinTheme(theme, applyBuiltinTheme);
  }).catch(() => { /* chunk 加载失败：保留首帧已由内联脚本挂载的样式 */ });
}