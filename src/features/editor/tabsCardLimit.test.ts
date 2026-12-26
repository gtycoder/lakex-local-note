import { describe, expect, it, vi } from "vitest";
import { countTabsCardsInLakeBody, installTabsCardLimit, subscribeTabsCardLimitNotice, TABS_CARD_LIMIT, TABS_CARD_LIMIT_MESSAGE, tabsCardLimitReached } from "./tabsCardLimit";

const card = '<card type="block" name="customBlock" customName="lake-tabs" value="data:%7B%7D"></card>';
const bodyWith = (n: number) => '<p>基准</p>' + Array.from({ length: n }, () => card).join('<p>x</p>');

describe("页签卡上限（每篇 10 个）", () => {
  it("countTabsCardsInLakeBody 只数 lake-tabs customBlock 卡", () => {
    expect(countTabsCardsInLakeBody('')).toBe(0);
    expect(countTabsCardsInLakeBody(bodyWith(3))).toBe(3);
    expect(countTabsCardsInLakeBody('<card type="block" name="customBlock" customName="lake-note-ref"></card>')).toBe(0);
    expect(countTabsCardsInLakeBody('<p>lake-tabs</p>' + card)).toBe(1);
  });

  it("达到 10 个时 insertCard customBlock lake-tabs 被拦，其他插入不受影响", () => {
    const calls: unknown[] = [];
    const editor = { getDocument: () => bodyWith(TABS_CARD_LIMIT), execCommand: (name: string, ...args: unknown[]) => { calls.push([name, ...args]); return 'ok'; } };
    installTabsCardLimit(editor);
    const heard: string[] = [];
    const dispose = subscribeTabsCardLimitNotice((m) => heard.push(m));
    expect(editor.execCommand("insertCard", "customBlock", { $name: "lake-tabs" }, true)).toBe(false);
    expect(heard).toEqual([TABS_CARD_LIMIT_MESSAGE]);
    expect(editor.execCommand("insertCard", "customBlock", { $name: "lake-note-ref" }, true)).toBe('ok');
    expect(editor.execCommand("insertCard", "table")).toBe('ok');
    expect(calls).toHaveLength(2);
    dispose();
  });

  it("未达上限放行；同一实例重复 install 不重复包（幂等）", () => {
    const exec = vi.fn((..._args: unknown[]) => 'inserted');
    const editor = { getDocument: () => bodyWith(TABS_CARD_LIMIT - 1), execCommand: exec };
    installTabsCardLimit(editor);
    installTabsCardLimit(editor);
    expect(editor.execCommand("insertCard", "customBlock", { $name: "lake-tabs" })).toBe('inserted');
    expect(exec).toHaveBeenCalledTimes(1);
    expect(tabsCardLimitReached(editor)).toBe(false);
  });
});
