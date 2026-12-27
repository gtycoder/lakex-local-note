/**
 * M-04 静态护栏：拖拽 FLIP 必须尊重 reduced-motion；桌面行内过渡 / 移动端拖拽过渡走统一曲线与令牌。
 * 行为用例：DesktopActivityRail.render.test.tsx（WAAPI 令牌与 reduced-motion）、
 * mobile/ui/MobileSheetMenu.render.test.tsx、mobile/ui/ConfirmDialog.render.test.tsx。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const TAB = read("./useTabStripDrag.ts");
const TREE = read("./useTreeDrag.ts");
const MOBILE = read("../mobile/notebook/useTreeDrag.ts");

describe("拖拽 FLIP 的 reduced-motion 与令牌护栏（M-04）", () => {
  it("useTabStripDrag：WAAPI 前先判 reduced-motion，且不再自造 cubic-bezier", () => {
    expect(TAB).toContain('window.matchMedia("(prefers-reduced-motion: reduce)").matches');
    expect(TAB.indexOf("prefers-reduced-motion")).toBeLessThan(TAB.indexOf(".animate("));
    expect(TAB).toContain("!reduceMotion &&");
    expect(TAB).not.toContain("cubic-bezier");
    expect(TAB).toContain('easing: "ease-out"');
  });

  it("useTreeDrag（桌面）：reduced-motion 直接落位并清行内样式；过渡走 --lake-motion-panel / --lake-ease-standard", () => {
    expect(TREE).toContain('window.matchMedia("(prefers-reduced-motion: reduce)").matches');
    expect(TREE.indexOf("prefers-reduced-motion")).toBeLessThan(TREE.indexOf('row.style.transition = "transform var(--lake-motion-panel) var(--lake-ease-standard)"'));
    expect(TREE).toContain('row.style.transition = "transform var(--lake-motion-panel) var(--lake-ease-standard)"');
    expect(TREE).not.toContain('"transform 250ms ease"');
    expect(TREE).toContain('rows.forEach((row) => { row.style.transition = ""; row.style.transform = ""; });');
  });

  it("useTreeDrag（移动）：reduced-motion 守卫 + 移动端令牌 + transitionend/兜底 + 可清理，无 180ms/cubic-bezier/220ms", () => {
    expect(MOBILE).toContain("prefersReducedMotion()");
    expect(MOBILE).toContain('el.style.transition = "transform var(--mobile-duration-panel) var(--mobile-ease-out)"');
    expect(MOBILE).toContain('addEventListener("transitionend", onTransitionEnd)');
    expect(MOBILE).toContain("flipCleanupRef");
    expect(MOBILE).toContain("cancelFlip");
    expect(MOBILE).not.toMatch(/180ms|cubic-bezier|220/);
    const fallback = Number(MOBILE.match(/TREE_DRAG_FLIP_FALLBACK_MS = (\d+)/)?.[1]);
    expect(fallback).toBeGreaterThanOrEqual(250);
  });
});
