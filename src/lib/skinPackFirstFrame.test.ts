// @vitest-environment jsdom
/** 首帧（index.html / mobile.html 内联脚本）：saved theme=custom 时按已存记录预挂载 base + 作用域 CSS，不回退 light 丢样式。 */
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { SKIN_PACKS_STORAGE_KEY } from "./skinPackRuntime";

const ROOT = process.cwd();
const INDEX_HTML = readFileSync(path.join(ROOT, "index.html"), "utf8");
const MOBILE_HTML = readFileSync(path.join(ROOT, "mobile.html"), "utf8");
const VITE_CONFIG = readFileSync(path.join(ROOT, "vite.config.ts"), "utf8");
const SETTINGS_KEY = "lakex-local-notes-v1.settings";
const CSS = "html[data-custom-skin=\"amber-dusk\"][data-theme] { --lake-accent: #d99a4e; }";

function inlineScript(html: string): string {
  const match = /<script>([\s\S]*?)<\/script>/.exec(html);
  if (!match) throw new Error("inline script not found");
  return match[1];
}
function runFirstFrame(html: string): void {
  const code = inlineScript(html);
  new Function("window", "document", "localStorage", code)(window, document, window.localStorage);
}
function seedSettings(theme: string): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ theme }));
}
function seedStore(theme = "amber-dusk", base = "night", css = CSS): void {
  localStorage.setItem(SKIN_PACKS_STORAGE_KEY, JSON.stringify({
    version: 1, packs: { [theme]: { base, name: "琥珀暮色", css, installedAt: 1 } },
  }));
}
const customStyle = (): HTMLElement | null => document.getElementById("lakex-skin-custom");
const baseLink = (): HTMLLinkElement | null => document.getElementById("lake-skin-stylesheet") as HTMLLinkElement | null;

beforeEach(() => {
  localStorage.clear();
  document.getElementById("lakex-skin-custom")?.remove();
  document.getElementById("lake-skin-stylesheet")?.remove();
  const html = document.documentElement;
  for (const key of ["theme", "skin", "customSkin"]) html.removeAttribute("data-" + key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()));
  html.style.colorScheme = "";
  document.body.className = "";
});

describe("首帧内联脚本预挂载自定义皮肤", () => {
  it("桌面：base=night 先挂 base 按需表，再挂 @layer skins 内联样式", () => {
    seedSettings("amber-dusk");
    seedStore();
    runFirstFrame(INDEX_HTML);
    const html = document.documentElement;
    expect(html.dataset.theme).toBe("dark");
    expect(html.dataset.skin).toBe("night");
    expect(html.dataset.customSkin).toBe("amber-dusk");
    expect(html.style.colorScheme).toBe("dark");
    expect(baseLink()?.getAttribute("href")).toBe("/skins/desktop/night.css");
    expect(customStyle()?.textContent).toBe(`@layer skins {\n${CSS}\n}`);
    expect(baseLink()?.nextElementSibling).toBe(customStyle());
  });

  it("桌面：base=paper 用 light 色阶；base=chat 用经典 data-theme 且不设 data-skin", () => {
    seedSettings("amber-dusk");
    seedStore("amber-dusk", "paper");
    runFirstFrame(INDEX_HTML);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.skin).toBe("paper");
    expect(baseLink()?.getAttribute("href")).toBe("/skins/desktop/paper.css");
    document.getElementById("lakex-skin-custom")?.remove();
    document.getElementById("lake-skin-stylesheet")?.remove();
    document.documentElement.removeAttribute("data-skin");
    seedStore("amber-dusk", "chat");
    runFirstFrame(INDEX_HTML);
    expect(document.documentElement.dataset.theme).toBe("chat");
    expect(document.documentElement.hasAttribute("data-skin")).toBe(false);
    expect(baseLink()).toBeNull();
    expect(customStyle()?.textContent).toContain("@layer skins");
  });

  it("移动：base=night 走 /skins/mobile 且样式保持未分层", () => {
    seedSettings("amber-dusk");
    seedStore();
    runFirstFrame(MOBILE_HTML);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.skin).toBe("night");
    expect(document.documentElement.dataset.customSkin).toBe("amber-dusk");
    expect(baseLink()?.getAttribute("href")).toBe("/skins/mobile/night.css");
    expect(customStyle()?.textContent).toBe(CSS);
    expect(baseLink()?.nextElementSibling).toBe(customStyle());
  });

  it("内置按需皮肤（paper/night/proof）仍只预挂 base 表，行为不变", () => {
    for (const theme of ["paper", "night", "proof"]) {
      document.getElementById("lakex-skin-custom")?.remove();
      document.getElementById("lake-skin-stylesheet")?.remove();
      seedSettings(theme);
      runFirstFrame(INDEX_HTML);
      expect(baseLink()?.getAttribute("href")).toBe(`/skins/desktop/${theme}.css`);
      expect(customStyle()).toBeNull();
      expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);
    }
    document.getElementById("lake-skin-stylesheet")?.remove();
    seedSettings("light");
    runFirstFrame(INDEX_HTML);
    expect(baseLink()).toBeNull();
  });

  it("saved custom 但记录缺失/损坏：不抛错、不设 data-custom-skin（由 main.tsx 回退 light）", () => {
    seedSettings("amber-dusk");
    runFirstFrame(INDEX_HTML);
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);
    expect(baseLink()).toBeNull();
    expect(customStyle()).toBeNull();

    localStorage.setItem(SKIN_PACKS_STORAGE_KEY, "{broken");
    seedSettings("amber-dusk");
    expect(() => runFirstFrame(MOBILE_HTML)).not.toThrow();
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);

    seedStore("amber-dusk", "not-a-theme");
    runFirstFrame(INDEX_HTML);
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);
  });

  it("桌面 prod CSP 的 sha256 与 index.html 内联脚本一致（改了脚本必须同步 hash）", () => {
    const computed = "sha256-" + crypto.createHash("sha256").update(inlineScript(INDEX_HTML), "utf8").digest("base64");
    const prodCsp = /const PROD_CSP\s*=\s*"([^"]+)"/.exec(VITE_CONFIG)?.[1] ?? "";
    expect(prodCsp).toContain(computed);
    expect(computed).toBe("sha256-lm0Outz2WVIO9DtNEqXU1FZrpGiGH/uSQo8fwyQXkLY=");
  });
});
