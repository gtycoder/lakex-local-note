// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { initialSidebarWidth } from "./desktopTypes";
import { SIDEBAR_DEFAULT_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH } from "../core/layoutConstants";

const KEY = "lakex-local-notes-v3.sidebar-width";
beforeEach(() => window.localStorage.clear());

describe("目录栏默认宽度（261221 恢复到 252）", () => {
  it("默认 252，空存储使用 DEFAULT_WIDTH", () => {
    expect(SIDEBAR_DEFAULT_WIDTH).toBe(252);
    expect(initialSidebarWidth()).toBe(252);
  });

  it("旧版本落盘的精确 224 默认值视同未设置 ⇒ 252", () => {
    window.localStorage.setItem(KEY, "224");
    expect(initialSidebarWidth()).toBe(252);
  });

  it("其它手动宽度仍被尊重并钳在 MIN/MAX", () => {
    window.localStorage.setItem(KEY, "300");
    expect(initialSidebarWidth()).toBe(300);
    window.localStorage.setItem(KEY, "10");
    expect(initialSidebarWidth()).toBe(SIDEBAR_MIN_WIDTH);
    window.localStorage.setItem(KEY, "9999");
    expect(initialSidebarWidth()).toBe(SIDEBAR_MAX_WIDTH);
  });
});
