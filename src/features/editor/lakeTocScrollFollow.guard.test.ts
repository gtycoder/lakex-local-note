import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 261214 护栏：大纲双选中。
 * 根因 = 自研 scroll-follow 直接切 .ne-toc-selected 与内核 React state.selected 各写一套；
 * React 对 className 未变的条目不回写 ⇒ 旧选中类残留。修法 = MutationObserver 观察 class 并强制收敛。
 * 这是行为护栏的源码级替身（真实 DOM/计时器路径由人工+隔离实例复验）；删掉 attributeFilter 即双选中回归。
 */
const SRC = fs.readFileSync(path.join(process.cwd(), "src/features/editor/lakeTocScrollFollow.ts"), "utf8");

describe("lakeTocScrollFollow：大纲唯一选中", () => {
  it("MutationObserver 观察 class 变更并在 activeId 已定时强制收敛", () => {
    expect(SRC).toContain('attributes: true, attributeFilter: ["class"]');
    expect(SRC).toContain("if (activeId !== null) apply(activeId, true)");
  });
});
