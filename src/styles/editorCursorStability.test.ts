import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** 261221：鼠标缓慢移动时 I-beam ↔ 箭头高频闪。
 *  根因：Lake 正文的 ne-text 等 inline 节点没有 cursor 规则，Blink 的 cursor:auto 在字缝处落回箭头。
 *  修法只在文本块容器显式 cursor:text；不能把整个 .ne-engine 设成 text（会污染卡片/表格/按钮）。 */
describe("Lake 正文 cursor:text 稳定性修复", () => {
  const css = readFileSync(new URL("./app/editor.css", import.meta.url), "utf8");
  it("文本块容器显式 cursor:text（含 ne-p / 标题 / 列表内容）", () => {
    expect(css).toMatch(/\.lake-editor-mount :is\(\.ne-engine, \.ne-viewer\) :is\(ne-p, ne-h1, ne-h2, ne-h3, ne-h4, ne-h5, ne-h6, ne-uli-c, ne-oli-c, ne-tli-c\) \{\s*cursor: text;/);
  });
  it("没有把 .ne-engine 根整体设成 text（卡片/按钮的 cursor 语义不能污染）", () => {
    expect(css).not.toMatch(/\.lake-editor-mount \.ne-engine\s*\{[^}]*cursor:\s*text/);
    expect(css).not.toMatch(/\.ne-engine\s*\{[^}]*cursor:\s*text/);
  });
});
