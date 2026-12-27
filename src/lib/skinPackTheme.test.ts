// @vitest-environment jsdom
/** 自定义皮肤应用契约（261227）：base 内置皮肤 + data-custom-skin + 已编译 CSS；未知/损坏包回退 light。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTheme } from "./theme";
import type { ThemeMode } from "./settings";
import { SKIN_CUSTOM_STYLE_ID, SKIN_STYLESHEET_ID } from "./skinStyles";
import { SKIN_PACKS_STORAGE_KEY } from "./skinPackRuntime";

const CSS = "html[data-custom-skin=\"amber-dusk\"][data-theme] {\n  --lake-accent: #d99a4e;\n}\n";

function seed(record: Record<string, unknown> | null, id = "amber-dusk"): void {
  localStorage.setItem(SKIN_PACKS_STORAGE_KEY, JSON.stringify({
    version: 1,
    packs: record ? { [id]: record } : {},
  }));
}
function record(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { base: "night", name: "琥珀暮色", css: CSS, installedAt: 1, ...overrides };
}
const custom = (id = "amber-dusk"): ThemeMode => id as ThemeMode;
const flush = async () => { await new Promise((resolve) => setTimeout(resolve, 30)); };
/** 自定义皮肤应用走按需 chunk（异步）；测试统一等它落定。 */
async function apply(theme: ThemeMode): Promise<void> { applyTheme(theme); await flush(); }

beforeEach(() => {
  localStorage.clear();
  for (const id of [SKIN_CUSTOM_STYLE_ID, SKIN_STYLESHEET_ID]) document.getElementById(id)?.remove();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-skin");
  document.documentElement.removeAttribute("data-custom-skin");
  document.documentElement.style.colorScheme = "";
  document.body.className = "";
  delete (window as unknown as Record<string, unknown>).lakeSystemBars;
});
afterEach(() => { delete (window as unknown as Record<string, unknown>).lakeSystemBars; });

describe("applyTheme：自定义皮肤包", () => {
  it("按 base=night 走 dark 色阶 + data-skin + 按需 stylesheet，并叠加 data-custom-skin 与作用域样式", async () => {
    seed(record());
    await apply(custom());
    const html = document.documentElement;
    expect(html.dataset.theme).toBe("dark");
    expect(html.dataset.skin).toBe("night");
    expect(html.dataset.customSkin).toBe("amber-dusk");
    expect(html.style.colorScheme).toBe("dark");
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/desktop/night.css");
    const style = document.getElementById(SKIN_CUSTOM_STYLE_ID);
    expect(style?.textContent).toBe(`@layer skins {\n${CSS}\n}`);
    expect(document.head.lastElementChild).toBe(style);
  });

  it("base=paper/proof 使用 light 色阶 + data-skin，并保留按需 base 样式表", async () => {
    seed(record({ base: "paper" }));
    await apply(custom());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.skin).toBe("paper");
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/desktop/paper.css");
    seed(record({ base: "proof" }));
    await apply(custom());
    expect(document.documentElement.dataset.skin).toBe("proof");
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/desktop/proof.css");
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)?.textContent).toContain("@layer skins");
  });

  it("base 为经典皮肤时直接复用 data-theme=base（不设 data-skin）", async () => {
    seed(record({ base: "chat" }));
    await apply(custom());
    expect(document.documentElement.dataset.theme).toBe("chat");
    expect(document.documentElement.hasAttribute("data-skin")).toBe(false);
    expect(document.getElementById(SKIN_STYLESHEET_ID)).toBeNull();
    expect(document.documentElement.dataset.customSkin).toBe("amber-dusk");
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)?.textContent).toContain(CSS.trim());
  });

  it("移动端（body.lake-mobile）使用移动按需表，且自定义样式不包 @layer", async () => {
    document.body.classList.add("lake-mobile");
    seed(record({ base: "night" }));
    await apply(custom());
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/mobile/night.css");
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)?.textContent).toBe(CSS);
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.nextElementSibling).toBe(document.getElementById(SKIN_CUSTOM_STYLE_ID));
  });

  it("自定义 → 自定义替换内容；自定义 → 内置清除 data-custom-skin 与样式", async () => {
    seed(record());
    await apply(custom());
    const css2 = "html[data-custom-skin=\"other-skin\"][data-theme] { --lake-accent: #123456; }";
    seed(record({ base: "light", name: "另一套", css: css2 }), "other-skin");
    await apply(custom("other-skin"));
    expect(document.documentElement.dataset.customSkin).toBe("other-skin");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.querySelectorAll(`#${SKIN_CUSTOM_STYLE_ID}`)).toHaveLength(1);
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)?.textContent).toContain("--lake-accent: #123456;");
    expect(document.getElementById(SKIN_STYLESHEET_ID)).toBeNull();
    await apply("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);
    expect(document.documentElement.hasAttribute("data-skin")).toBe(false);
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)).toBeNull();
  });

  it("自定义 base=night → 内置 paper 时 data-skin/样式正确切换，样式表后移顺序正确", async () => {
    seed(record());
    await apply(custom());
    await apply("paper");
    expect(document.documentElement.dataset.skin).toBe("paper");
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/desktop/paper.css");
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)).toBeNull();
    seed(record());
    await apply(custom());
    expect(document.head.lastElementChild).toBe(document.getElementById(SKIN_CUSTOM_STYLE_ID));
    expect(document.getElementById(SKIN_STYLESHEET_ID)?.getAttribute("href")).toBe("/skins/desktop/night.css");
  });

  it("记录缺失/损坏/版本不符/未知 id 一律安全回退 light", async () => {
    seed(null);
    await apply(custom());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)).toBeNull();

    seed(record({ base: "solarized" }));
    await apply(custom());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);

    seed(record({ css: "" }));
    await apply(custom());
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);

    localStorage.setItem(SKIN_PACKS_STORAGE_KEY, "{broken");
    await apply(custom());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)).toBeNull();

    localStorage.setItem(SKIN_PACKS_STORAGE_KEY, JSON.stringify({ version: 2, packs: { "amber-dusk": record() } }));
    await apply(custom());
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);

    await apply("does-not-exist" as ThemeMode);
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("异步应用中切回内置：过期自定义回调不覆盖后选主题", async () => {
    seed(record());
    applyTheme(custom());
    applyTheme("dark");
    await flush();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)).toBeNull();
  });

  it("自定义皮肤落定后同步移动系统栏暗色判据（异步应用不遗留旧系统栏）", async () => {
    const setDark = vi.fn();
    (window as unknown as Record<string, unknown>).lakeSystemBars = { setDark };
    seed(record({ base: "night" }));
    await apply(custom());
    expect(setDark).toHaveBeenLastCalledWith(true);
    seed(record({ base: "paper" }));
    await apply(custom());
    expect(setDark).toHaveBeenLastCalledWith(false);
    seed(record({ base: "chat" }));
    await apply(custom());
    expect(setDark).toHaveBeenLastCalledWith(false);
  });

  it("记录 CSS 更新后重新 applyTheme 会更新样式内容", async () => {
    seed(record());
    await apply(custom());
    seed(record({ css: "html[data-custom-skin=\"amber-dusk\"][data-theme] { --lake-accent: #abcdef; }" }));
    await apply(custom());
    expect(document.getElementById(SKIN_CUSTOM_STYLE_ID)?.textContent).toContain("#abcdef");
  });
});