/**
 * AI 写作 261231 样式护栏：A2/A3/A9/A10 + 第三轮模型选择器；
 * 第三轮反馈：A6 只读模型行（.aiw-composer__meta / .aiw-provider）与 A8 主区标题（.aiw-main__title*）已移除。
 * 颜色、字号、间距仍只走 --lake-*；新增区域不引入过渡或第二套视觉。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./aiWriting.css", import.meta.url), "utf8");

describe("AI 写作 261231 样式（A1–A10 第三轮）", () => {
  it("A3 最新助手回复操作条常显（历史仍 hover / focus，触屏兜底保留；图标低对比 text-4）", () => {
    expect(css).toContain(".aiw-msg--assistant:hover .aiw-actions, .aiw-msg--assistant:focus-within .aiw-actions, .aiw-msg--assistant.aiw-msg--latest .aiw-actions { opacity: 1; }");
    expect(css).toContain(".aiw-actions__icon { color: var(--lake-text-4); }");
    expect(css).toContain("@media (hover: none) { .aiw-msg--assistant .aiw-actions { opacity: 1; } }");
  });

  it("A2 计时数字等宽（tabular-nums）；新增块不写装饰性过渡", () => {
    expect(css).toContain("font-variant-numeric: tabular-nums");
    expect(css).not.toMatch(/\.aiw-(?:quick|docs|more|draft-hint|model|models)[^{]*\{[^}]*transition:/);
  });

  it("第三轮模型选择器：右侧发送组可收缩、模型名优先省略（不换行）；菜单用既有 Overlay 表面，选中勾走主色字；A6 只读行与 A8 标题 CSS 已删除", () => {
    // 追加布局修正：左组（深度思考/提示词/docs）不收缩、默认 nowrap；右组（模型 → 附件 → 发送）可收缩，模型名先省略
    expect(css).toContain(".aiw-composer__bar { display: flex; align-items: center; justify-content: space-between; gap: var(--lake-space-sm); container-type: inline-size; }");
    expect(css).toContain(".aiw-composer__tools { display: flex; align-items: center; gap: var(--lake-space-xs); flex: 0 0 auto; min-width: 0; }");
    expect(css).toContain(".aiw-composer__send { display: flex; align-items: center; gap: var(--lake-space-xs); flex: 0 1 auto; min-width: 0; }");
    // 仅极端窄容器（底行 ≤430px，放不下左组三药丸 + 右组最小宽）才兜底让左组换行；常规宽度不换行（默认 nowrap，不写声明避免重复组）
    expect(css).toContain("@container (max-width: 430px) {\n  .aiw-composer__tools { flex-wrap: wrap; flex-shrink: 1; }\n}");
    expect(css).toContain(".aiw-model-pill { flex: 0 1 auto; max-width: 220px; min-width: 0; }");
    expect(css).toContain(".aiw-model-pill__name { flex: 1 1 auto; min-width: 0; }");
    expect(css).toContain(".aiw-model-pill__chevron { flex: none; color: var(--lake-text-3); }");
    expect(css).toContain(".aiw-models { gap: var(--lake-space-xxs); max-height: min(360px, 60vh); overflow-y: auto; }");
    expect(css).toContain(".aiw-models__check { flex: none; color: var(--lake-accent-text); }");
    // 第三轮：A6 只读模型行（底部第二行）与 A8 主区标题整块移除
    expect(css).not.toContain(".aiw-composer__meta");
    expect(css).not.toContain(".aiw-provider");
    expect(css).not.toContain(".aiw-main__title");
  });

  it("A9 日期组标题粘性头 + 折叠按钮；A1 草稿标记与附件提示", () => {
    expect(css).toContain(".aiw-hist__label { position: sticky; top: 0;");
    expect(css).toContain("button.aiw-hist__label { cursor: pointer; }");
    expect(css).toContain(".aiw-hist__draft");
    expect(css).toContain(".aiw-draft-hint");
  });

  it("A4/A7 浮层与建议：0.5px 边、无颜色字面量、无 1px 实边", () => {
    expect(css).toContain(".aiw-docs__foot { display: flex; justify-content: flex-end;");
    expect(css).toContain(".aiw-more__item:hover");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(css).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/);
    expect(css).not.toMatch(/border:\s*1px/);
  });

  it("A9 提问命中标记 / 检索失败提示；A10 操作条窄栏可换行（不新增装饰性过渡）", () => {
    expect(css).toContain(".aiw-hist__hit {");
    expect(css).toContain(".aiw-hist__search-error {");
    expect(css).toContain(".aiw-actions { display: flex; flex-wrap: wrap; align-items: center;");
    // 第三轮：可见文案「重试」确认复用既有 .aiw-confirm 表面（不新造确认弹窗视觉）
    expect(css).not.toContain(".aiw-retry");
  });
});
