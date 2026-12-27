import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const PAGE = readFileSync(new URL("./MobileAiPage.tsx", import.meta.url), "utf8");
const HOME = readFileSync(new URL("../home/HomePage.tsx", import.meta.url), "utf8");

it("embedded AI routes history and new chat through the existing home top bar", () => {
  expect(PAGE).toMatch(/\{!embedded && \(\s*<header[^>]+data-edge="overlay"/);
  expect(PAGE).not.toContain('data-edge="nested"');
  const header = HOME.slice(HOME.indexOf('ref={topbarRef}'), HOME.indexOf('</header>', HOME.indexOf('ref={topbarRef}')));
  expect(header).toContain("aiActions.current?.openHistory()");
  expect(header).toContain("aiActions.current?.newChat()");
  // 261217：顶部搜索入口移除（搜索在设置根页第一位），云同步仍恒在最右。
  expect(header).not.toContain('aria-label="搜索"');
  expect(header).toContain("MobileCloudSyncButton");
  // 261227 生命周期：AI 页按「当前可见」开关，隐藏且安全后空闲休眠（草稿/滚动由 aiPageSession 恢复）。
  expect(HOME).toContain("<MobileAiPage open={active && tab === \"ai\"} embedded ref={aiActions}");
  expect(HOME).toContain("onSleep={handleAiSleep}");
});

it("keeps the mode switch above the scroll area in both empty and active conversations", () => {
  const modeSwitch = PAGE.indexOf('className="mb-segment ai-modes"');
  const headerEnd = PAGE.indexOf("</header>");
  const chatBody = PAGE.indexOf('className="ai-body"');
  expect(modeSwitch).toBeGreaterThan(headerEnd);
  expect(modeSwitch).toBeLessThan(chatBody);
  expect(PAGE).toContain("aria-pressed={selected}");
});
