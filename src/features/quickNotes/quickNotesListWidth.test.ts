import { afterEach, describe, expect, it, vi } from "vitest";
import {
  QUICK_NOTES_LIST_GAP, QUICK_NOTES_LIST_MIN_RIGHT,
  QUICK_NOTES_LIST_WIDTH_DEFAULT, QUICK_NOTES_LIST_WIDTH_KEY,
  QUICK_NOTES_LIST_WIDTH_MAX, QUICK_NOTES_LIST_WIDTH_MIN,
  clampQuickNotesListWidth, readQuickNotesListWidth, writeQuickNotesListWidth,
} from "./quickNotesListWidth";

/**
 * 小记列表视图左右分栏拖宽（261218）：夹取口径与设备本地读写。
 * 交互本身复用 SplitHandle（splitHandle.test.ts / splitPane.test.ts 背靠背），这里只钉我们这站点的数。
 */
describe("小记列表分栏宽度夹取（220–480，右栏 min 320 + gap 14）", () => {
  it("静态区间与默认 300", () => {
    expect(QUICK_NOTES_LIST_WIDTH_MIN).toBe(220);
    expect(QUICK_NOTES_LIST_WIDTH_MAX).toBe(480);
    expect(QUICK_NOTES_LIST_WIDTH_DEFAULT).toBe(300);
    expect(QUICK_NOTES_LIST_MIN_RIGHT).toBe(320);
    expect(QUICK_NOTES_LIST_GAP).toBe(14);
    expect(clampQuickNotesListWidth(10, 0)).toBe(220);
    expect(clampQuickNotesListWidth(9999, 0)).toBe(480);
    expect(clampQuickNotesListWidth(360, 0)).toBe(360);
  });

  it("容器足够宽：上界仍 480", () => {
    expect(clampQuickNotesListWidth(9999, 1400)).toBe(480);
  });

  it("给右栏留 320 + 14px gap：容器 800 → 上界 466", () => {
    expect(clampQuickNotesListWidth(9999, 800)).toBe(800 - QUICK_NOTES_LIST_GAP - QUICK_NOTES_LIST_MIN_RIGHT);
    expect(clampQuickNotesListWidth(9999, 800)).toBe(466);
    expect(clampQuickNotesListWidth(400, 800)).toBe(400);
  });

  it("容器窄到放不下 220 + 320 + gap 时仍保左栏 220（CSS 的 minmax 下限）", () => {
    expect(clampQuickNotesListWidth(9999, 500)).toBe(QUICK_NOTES_LIST_WIDTH_MIN);
    expect(clampQuickNotesListWidth(9999, 0)).toBe(480);
  });

  it("NaN / 负容器不算数：退回静态区间", () => {
    expect(clampQuickNotesListWidth(Number.NaN, 800)).toBe(300);
    expect(clampQuickNotesListWidth(360, Number.NaN)).toBe(360);
    expect(clampQuickNotesListWidth(360, -1)).toBe(360);
  });
});

describe("小记列表分栏宽度设备本地读写", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("没有存储 / 坏值 ⇒ null（走 CSS 默认，不写变量）", () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    expect(readQuickNotesListWidth()).toBeNull();
    vi.stubGlobal("localStorage", { getItem: () => "not-a-number" });
    expect(readQuickNotesListWidth()).toBeNull();
    vi.stubGlobal("localStorage", { getItem: () => "0" });
    expect(readQuickNotesListWidth()).toBeNull();
    vi.stubGlobal("localStorage", { getItem: () => "-5" });
    expect(readQuickNotesListWidth()).toBeNull();
  });

  it("读回后按静态区间夹取；存储抛错 ⇒ null", () => {
    vi.stubGlobal("localStorage", { getItem: () => "9999" });
    expect(readQuickNotesListWidth()).toBe(480);
    vi.stubGlobal("localStorage", { getItem: () => "370" });
    expect(readQuickNotesListWidth()).toBe(370);
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("denied"); } });
    expect(readQuickNotesListWidth()).toBeNull();
  });

  it("写入 = key 下 px 字符串；null = 删键（双击复位）", () => {
    const map = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    });
    writeQuickNotesListWidth(424.6);
    expect(map.get(QUICK_NOTES_LIST_WIDTH_KEY)).toBe("425");
    expect(readQuickNotesListWidth()).toBe(425);
    writeQuickNotesListWidth(9999);
    expect(map.get(QUICK_NOTES_LIST_WIDTH_KEY)).toBe("480");
    writeQuickNotesListWidth(null);
    expect(map.has(QUICK_NOTES_LIST_WIDTH_KEY)).toBe(false);
  });

  it("存储抛错不炸 UI", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("localStorage", {
      setItem: () => { throw new Error("quota"); },
      removeItem: () => { throw new Error("denied"); },
    });
    expect(() => writeQuickNotesListWidth(320)).not.toThrow();
    expect(() => writeQuickNotesListWidth(null)).not.toThrow();
    warn.mockRestore();
  });
});
