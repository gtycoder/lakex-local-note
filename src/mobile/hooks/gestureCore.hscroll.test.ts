// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { isHorizontalScrollable } from "./gestureCore";

/**
 * 261224：CodeMirror 6 代码块的真实横向滚动层是 .cm-scroller（overflow-x:auto）；
 * .ne-codeblock/.ne-codeblock-content 的外框 scrollWidth === clientWidth，量不到可滚。
 * 用户录屏里在代码块上横滑会同时拉出大纲/目录（usePanelDrag 把外框判成不可滚）。
 */
function mountCodeBlock(opts: { clientWidth?: number; scrollWidth?: number; scrollLeft?: number } = {}) {
  document.body.innerHTML =
    '<div class="ne-codeblock">' +
    '<div class="ne-codeblock-content ne-code">' +
    '<div class="cm-editor"><div class="cm-scroller"><div class="cm-content">' +
    '<span id="code-text">const a = 1;</span>' +
    '</div></div></div></div></div>';
  const scroller = document.querySelector<HTMLElement>(".cm-scroller")!;
  Object.defineProperty(scroller, "clientWidth", { configurable: true, value: opts.clientWidth ?? 367 });
  Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: opts.scrollWidth ?? 2068 });
  scroller.scrollLeft = opts.scrollLeft ?? 0;
  // 外框（旧 closest 命中的那个）本身不滚：复现 261224 的原 bug 形状。
  const outer = document.querySelector<HTMLElement>(".ne-codeblock")!;
  Object.defineProperty(outer, "clientWidth", { configurable: true, value: 367 });
  Object.defineProperty(outer, "scrollWidth", { configurable: true, value: 367 });
  return { scroller, target: document.getElementById("code-text")! };
}

afterEach(() => document.body.replaceChildren());

describe("isHorizontalScrollable：代码块用 .cm-scroller 判方向（261224）", () => {
  it("在起点，左滑还能往右看代码 → true（不得拉大纲）", () => {
    const { target } = mountCodeBlock({ scrollLeft: 0 });
    expect(isHorizontalScrollable(target, -20)).toBe(true);
  });

  it("在起点，右滑已没有更多左边代码 → false（照常开目录）", () => {
    const { target } = mountCodeBlock({ scrollLeft: 0 });
    expect(isHorizontalScrollable(target, 20)).toBe(false);
  });

  it("滚到中段 → 两个方向都还能滚，仍归代码块", () => {
    const { target } = mountCodeBlock({ scrollLeft: 500 });
    expect(isHorizontalScrollable(target, -20)).toBe(true);
    expect(isHorizontalScrollable(target, 20)).toBe(true);
  });

  it("滚到右边缘 → 左滑让给大纲；右滑仍可滚回代码", () => {
    const { target } = mountCodeBlock({ scrollLeft: 2068 - 367 });
    expect(isHorizontalScrollable(target, -20)).toBe(false);
    expect(isHorizontalScrollable(target, 20)).toBe(true);
  });

  it("自动换行/没有溢出 → 不算横向可滚", () => {
    const { target } = mountCodeBlock({ scrollLeft: 0, scrollWidth: 367 });
    expect(isHorizontalScrollable(target, -20)).toBe(false);
  });

  it("1px 的 scrollWidth 误差不算横向可滚（先前防误判的不变量仍在）", () => {
    const { target } = mountCodeBlock({ scrollLeft: 0, scrollWidth: 368 });
    expect(isHorizontalScrollable(target, -20)).toBe(false);
  });

  it("命中 .ne-codeblock 头部（不在 .cm-scroller 里）→ 仍可拉抽屉", () => {
    const { scroller } = mountCodeBlock({ scrollLeft: 0 });
    const head = document.createElement("span");
    scroller.closest(".ne-codeblock")!.prepend(head);
    expect(isHorizontalScrollable(head, -20)).toBe(false);
  });
});
describe("isHorizontalScrollable：通用横滚祖先（261224 排查其他插入块）", () => {
  it("overflow-x:auto 且该方向还有滚动量 → true（数据表卡 / 文本绘图 / 内联公式等共用）", () => {
    document.body.innerHTML =
      '<div id="tablewrap" class="lake-data-table__tablewrap" style="overflow-x:auto">' +
      '<div id="cell"><span id="cell-text">最右列表格</span></div></div>';
    const wrap = document.getElementById("tablewrap")!;
    Object.defineProperty(wrap, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(wrap, "scrollWidth", { configurable: true, value: 500 });
    wrap.scrollLeft = 0;
    const target = document.getElementById("cell-text")!;
    expect(isHorizontalScrollable(target, -20)).toBe(true); // 手指左滑 → 还能往右看
    expect(isHorizontalScrollable(target, 20)).toBe(false); // 已在最左，右滑让给目录
    wrap.scrollLeft = 300;
    expect(isHorizontalScrollable(target, 20)).toBe(true);
    expect(isHorizontalScrollable(target, -20)).toBe(false);
  });

  it("有溢出但 overflow-x:visible → 不算（防 1px 误差把普通正文误判）", () => {
    document.body.innerHTML = '<div id="w"><span id="t">正文</span></div>';
    const w = document.getElementById("w")!;
    Object.defineProperty(w, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(w, "scrollWidth", { configurable: true, value: 500 });
    expect(isHorizontalScrollable(document.getElementById("t")!, -20)).toBe(false);
  });
});
