// @vitest-environment jsdom
/**
 * 移动端提示条「叉号判据」（261208 用户口径：纯提示不做叉号，属于提示不是信息展示）。
 *
 * 判据单一来源 = showToast 的 closable 默认推导：常驻（timeout=0）/ 带明细 / 错误才给叉号，
 * 调用方可以显式覆盖（如同步结果即使某轮没有明细也要保留叉号）。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { getToastSnapshot, hideToast, showToast } from "./toastBus";

const closableOf = (id: string) => getToastSnapshot().find((t) => t.id === id)?.closable;

afterEach(() => {
  for (const item of getToastSnapshot()) hideToast(item.id);
  vi.useRealTimers();
});

describe("toastBus 叉号判据", () => {
  it("纯提示（一行、自动消失、无明细、非错误）不给叉号 —— 「再按一次退出应用」就属于这类", () => {
    expect(closableOf(showToast("再按一次退出应用"))).toBe(false);
  });

  it("错误给叉号（用户常想立刻关掉长文案）", () => {
    expect(closableOf(showToast("保存失败", { type: "error" }))).toBe(true);
  });

  it("带明细给叉号（长信息可回看）", () => {
    expect(closableOf(showToast("同步成功", { detail: "上传 1 小记，265 B" }))).toBe(true);
  });

  it("常驻气泡给叉号（timeout=0 否则关不掉）", () => {
    expect(closableOf(showToast("正在同步…", { timeout: 0 }))).toBe(true);
  });

  it("调用方显式覆盖优先（同步结果即使没有明细也要留叉号 / 提示也可以主动去掉）", () => {
    expect(closableOf(showToast("同步成功：上传 1 小记", { closable: true }))).toBe(true);
    expect(closableOf(showToast("已复制", { type: "error", closable: false }))).toBe(false);
  });
});
