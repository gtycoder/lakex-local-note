/**
 * 自定义皮肤包运行期应用（懒加载 chunk，绝不进入 mobile entry 静态图）。
 * 首帧由 index.html / mobile.html 的内联脚本预挂载；运行期切换/回退到这里按「base + data-custom-skin + 已编译 CSS」叠加。
 */
import { DEFAULT_THEME_ID, type LakeThemeId } from "./themes";
import { readInstalledSkinPackRuntime } from "./skinPackRuntime";
import { syncCustomSkinStyle } from "./skinStyles";

/** 应用自定义皮肤：先走 base 内置契约，再叠加 data-custom-skin 与已编译样式；记录缺失/损坏时回退 light。 */
export function applyCustomSkinTheme(id: string, applyBase: (theme: LakeThemeId) => void): void {
  const custom = readInstalledSkinPackRuntime(id);
  const baseId: LakeThemeId = custom?.base ?? DEFAULT_THEME_ID;
  applyBase(baseId);
  if (custom) {
    document.documentElement.dataset.customSkin = custom.id;
    syncCustomSkinStyle(custom.css);
  }
  // 自定义应用是异步 chunk：移动端系统栏不能只依赖 main.tsx 在调用瞬间读到的 data-theme，这里在落定后补一次。
  // 桌面无 lakeSystemBars 桥 ⇒ 无副作用（不 import mobile 模块，保持跨端独立）。
  const bridge = (window as { lakeSystemBars?: { setDark?: (dark: boolean) => void } }).lakeSystemBars;
  if (typeof bridge?.setDark === "function") bridge.setDark(document.documentElement.dataset.theme === "dark");
}