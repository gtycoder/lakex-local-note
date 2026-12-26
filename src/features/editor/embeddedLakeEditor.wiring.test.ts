import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SRC = readFileSync(new URL("./embeddedLakeEditor.tsx", import.meta.url), "utf8");
const TABS = readFileSync(new URL("./tabsCard.tsx", import.meta.url), "utf8");
const BITABLE = readFileSync(new URL("../bitable/bitableCells.tsx", import.meta.url), "utf8");
const RUNTIME = readFileSync(new URL("./lakeRuntime.ts", import.meta.url), "utf8");

describe("EmbeddedLakeEditor 固定工具条（261226 晚；261227 晚恢复浮动）", () => {
  it("用 Lake 固定工具条，并恢复浮动工具栏", () => {
    expect(SRC).toContain("showToolbar: true");
    expect(SRC).toContain("floatingToolbar: true");
  });
});

describe("lite 动态插入禁用接线（261227）", () => {
  it("EmbeddedLakeEditor 把 forbiddenCardNames 透传给 createLakeDocument，且作为重挂 key", () => {
    expect(SRC).toContain("forbiddenCardNames?: readonly string[]");
    expect(SRC).toContain("...(forbiddenCardNames?.length ? { forbiddenCardNames } : {})");
    expect(SRC).toContain("forbiddenCardKey");
  });
  it("页签卡与多维表富文本各自传上下文禁用集（不传全量 heavy list）", () => {
    expect(TABS).toContain("forbiddenCardNames={TABS_INSERT_FORBIDDEN_CARD_NAMES}");
    expect(TABS).toContain('from "./liteCardProfile"');
    expect(BITABLE).toContain("forbiddenCardNames={BITABLE_RICH_TEXT_FORBIDDEN_CARD_NAMES}");
    expect(BITABLE).toContain("from \"../../features/editor/liteCardProfile\"");
  });
  it("页签卡隐藏 + 号插入入口（hideCardSelect，只页签上下文；其他嵌入不传）", () => {
    expect(SRC).toContain("hideCardSelect?: boolean");
    expect(SRC).toContain("...(hideCardSelect ? { hideCardSelect: true } : {})");
    expect(TABS).toContain("hideCardSelect");
    expect(RUNTIME).toContain("LITE_TOOLBAR_WITHOUT_CARD_SELECT");
    expect(RUNTIME).toContain("prefs?.hideCardSelect && !quickNoteUi");
  });
});
