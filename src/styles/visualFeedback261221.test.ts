import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 261221–261222 用户视觉校准的源码级护栏：
 * - 选中页签不加底部横线，改为更深一档的 accent 淡底 + accent 描边（261222 第三轮）；
 * - 块句柄与正文离远一点（261221 -10px → 261222 回调 -5px，约 9px）；
 * - 左上 Lakex 入口按思源两态：无光标透明纯文本，hover 才有轻块底，展开用选中淡底；
 * - 全屏顶栏不再撤红绿灯让位（用户已撤回 261023 的对齐）。
 */
const chrome = readFileSync(new URL("./chrome.css", import.meta.url), "utf8");
const editor = readFileSync(new URL("./app/editor.css", import.meta.url), "utf8");
const windowChrome = readFileSync(new URL("./window-chrome.css", import.meta.url), "utf8");
const topBar = readFileSync(new URL("../desktop/DesktopTopBar.tsx", import.meta.url), "utf8");

describe("261221–261222 视觉校准", () => {
  it("选中页签去掉底部横线，改用更深 accent 淡底 + 描边，不再实心 accent-ink 反白", () => {
    const active = chrome.match(/\.tab-item\.active \{[^}]*\}/)?.[0] ?? "";
    expect(active).toContain("background-color: var(--lake-bg-selected-hover);");
    expect(active).toContain("color: var(--lake-accent-text);");
    expect(active).toContain("border-color:");
    expect(active).not.toContain("box-shadow");
    expect(active).not.toContain("--lake-accent-ink");
    expect(chrome).toContain("color-mix(in srgb, var(--lake-bg-selected-hover) 82%, var(--lake-accent))");
  });

  it("钉住页签用浅一档淡底 + 同排 12px 线性图钉，不再做独立圆形色章（261222 末轮）", () => {
    const pinned = chrome.match(/\.tab-item\.pinned \{[^}]*\}/)?.[0] ?? "";
    expect(pinned).toContain("background: var(--lake-bg-selected);");
    expect(pinned).toContain("color: var(--lake-accent-text);");
    expect(pinned).toContain("border-color: color-mix(in srgb, var(--lake-accent) 48%, transparent);");
    expect(chrome).not.toContain("color-mix(in srgb, var(--lake-accent-tint) 70%, var(--lake-bg-panel))");
    const pin = chrome.match(/\.tab-item \.tab-pin \{[^}]*\}/)?.[0] ?? "";
    expect(pin).toContain("color: var(--lake-accent-text);");
    expect(pin).toContain("opacity: .68;");
    expect(pin).not.toContain("background");
    expect(pin).not.toContain("border-radius");
    expect(chrome).toContain(".tab-item.active .tab-pin { opacity: .95; }");
  });

  it("块句柄图标离正文回调到约 9px（261222：仍然比原先近，但不再太远）", () => {
    expect(editor).toContain(".ne-block-hover-handle .ne-block-handle-inner { translate: -5px 0; }");
    expect(editor).not.toContain("translate: 3px 0;");
    expect(editor).not.toContain("translate: -10px 0;");
  });

  it("Lakex 入口平时透明，只有 hover/展开才有块底（思源两态）", () => {
    // 盒模型与 hover 走 kit 的 .ln-btn--ghost.ln-btn--compact；业务类只保留展开态强调。
    expect(topBar).toContain('className="ln-btn ln-btn--ghost ln-btn--compact workspace-menu-trigger"');
    expect(chrome).not.toContain(".workspace-menu-trigger.toolbar__item");
    expect(chrome).not.toMatch(/\.workspace-menu-trigger\.ln-btn \{[^}]*\}/);
    const expanded = chrome.match(/\.workspace-menu-trigger\[aria-expanded="true"\] \{[^}]*\}/)?.[0] ?? "";
    expect(expanded).toContain("background: var(--lake-bg-selected);");
    expect(expanded).toContain("color: var(--lake-accent-text);");
  });

  it("全屏顶栏保持默认 82px 红绿灯让位（window-chrome 不再覆盖）", () => {
    expect(windowChrome).not.toMatch(/:root\.window-fullscreen \.platform-(mac|win) \.tab-bar/);
  });
});
