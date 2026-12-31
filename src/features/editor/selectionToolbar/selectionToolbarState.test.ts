import { describe, expect, it } from "vitest";
import type { LakeEditorInstance } from "../lakeRuntime";
import { readToolbarState } from "./useSelectionToolbar";

/**
 * 浮动工具栏状态读取护栏（261231）：
 *  - 上标/下标/行内代码与 Lakex 固定栏 mixedTextStyle 同判据 = queryCommandState（Executed=1 / Unavailable=-1），
 *    绝不能用粗体那套 queryCommandValue；
 *  - 列表/待办/引用、字号、样式、链接 active 同步读出；
 *  - 供 SelectionToolbar 的「更多」入口 active、菜单打勾/置灰使用。
 */
type Plan = {
  value?: Record<string, unknown>;
  state?: Record<string, number>;
  enabled?: Record<string, boolean>;
};
function fakeEditor(plan: Plan): LakeEditorInstance {
  return {
    queryCommandValue: (name: string, ...args: unknown[]) => {
      if (name === "fontsize" && args[0] === false) return plan.value?.fontsize ?? 15;
      return plan.value?.[name];
    },
    queryCommandState: (name: string) => plan.state?.[name],
    queryCommandEnabled: (name: string) => plan.enabled?.[name] === true,
  } as unknown as LakeEditorInstance;
}

describe("readToolbarState（浮栏状态单一读取）", () => {
  it("上标/下标/行内代码走 queryCommandState；queryCommandValue 不能骗过它们", () => {
    const state = readToolbarState(fakeEditor({
      value: {
        style: "h2",
        // 故意与 commandState 相反：若误用 queryCommandValue，sup/code 会被判成生效。
        bold: ["true"], italic: true, underline: false, strikethrough: "true",
        sup: true, sub: true, code: true,
        alignment: "left", color: "#ff0000", bgColor: "#ffff00",
        fontsize: 22,
      },
      state: {
        orderedList: 0, unorderedList: 0, taskList: 0, quote: 1,
        code: 1, sup: 0, sub: 1, link: 1,
      },
      enabled: { orderedList: true, unorderedList: false, taskList: false },
    }));
    expect(state.style).toBe("h2");
    expect(state.fontSize).toBe(22);
    expect(state.alignment).toBe("left");
    expect(state.color).toBe("#ff0000");
    expect(state.bgColor).toBe("#ffff00");
    expect(state.marks).toMatchObject({ bold: true, italic: true, underline: false, strikethrough: true });
    expect(state.marks.code).toBe(true);
    expect(state.marks.sup).toBe(false);
    expect(state.marks.sub).toBe(true);
    expect(state.blocks.quote).toBe(true);
    expect(state.blocks.orderedList).toBe(false);
    expect(state.itemDisabled.orderedList).toBe(false);
    expect(state.itemDisabled.unorderedList).toBe(true);
    expect(state.itemDisabled.taskList).toBe(true);
    expect(state.itemDisabled.quote).toBe(false);
    expect(state.itemDisabled.code).toBe(false);
    expect(state.itemDisabled.sup).toBe(false);
    expect(state.itemDisabled.sub).toBe(false);
    expect(state.linkActive).toBe(true);
  });

  it("Unavailable(-1) 判置灰：引用/行内代码/上下标均按各自 queryCommandState 解", () => {
    const state = readToolbarState(fakeEditor({
      value: { style: "p", fontsize: 16 },
      state: { orderedList: 0, unorderedList: 0, taskList: 0, quote: -1, code: -1, sup: -1, sub: 0, link: 2 },
      enabled: { orderedList: true, unorderedList: true, taskList: true },
    }));
    expect(state.blocks.quote).toBe(false);
    expect(state.itemDisabled.quote).toBe(true);
    expect(state.marks.code).toBe(false);
    expect(state.itemDisabled.code).toBe(true);
    expect(state.marks.sup).toBe(false);
    expect(state.itemDisabled.sup).toBe(true);
    expect(state.marks.sub).toBe(false);
    expect(state.itemDisabled.sub).toBe(false);
    expect(state.linkActive).toBe(false);
  });
});
