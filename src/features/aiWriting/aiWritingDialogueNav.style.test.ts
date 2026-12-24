/** 261224：对话列表展开禁止 transition width（违反 DESIGN Motion 的 No-layout 红线）；改 clip-path 揭示。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./aiWriting.css", import.meta.url), "utf8");
const listStart = css.indexOf(".aiw-nav__list {");
const listEnd = css.indexOf("}", listStart);
const listBlock = css.slice(listStart, listEnd + 1);

describe("AI 写作右侧对话列表的展开动画", () => {
  it("固定 260px，用不触发布局的 clip-path 揭示（不是 transition width）", () => {
    expect(listBlock).toContain("width: 260px");
    expect(listBlock).toContain("clip-path: inset(0 0 0 calc(100% - 34px) round var(--lake-radius-lg))");
    expect(listBlock).toContain("transition: clip-path var(--lake-motion-fast) ease-out");
    expect(listBlock).not.toContain("transition: width");
    expect(css).toContain(".aiw-nav.is-open .aiw-nav__list { clip-path: inset(0 0 0 0 round var(--lake-radius-lg)); }");
  });

  it("文本用同一令牌做 opacity 淡入，reduced-motion 由 a11y 层兜底（不写组件特判）", () => {
    expect(css).toContain("opacity: 0; transition: opacity var(--lake-motion-fast) ease-out;");
    expect(css).toContain(".aiw-nav.is-open .aiw-nav__text { opacity: 1; }");
  });
});
