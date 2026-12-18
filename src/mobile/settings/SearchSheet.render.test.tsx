// @vitest-environment jsdom
/**
 * 移动端搜索 Sheet 渲染护栏（261105 搜索增强；261217 二改：5 个空间，无第二行字段范围）。
 * 覆盖：5 个空间各自的搜索能力、默认空间（从哪个空间进入）、最近搜索、Enter/Esc、失败重试。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

const mocks = vi.hoisted(() => ({
  searchNotes: vi.fn(async (_query: string, _scope: string): Promise<Array<Record<string, unknown>>> => []),
  reportMobileActionError: vi.fn(async () => {}),
}));

vi.mock("../bridge", () => ({ bridge: { searchNotes: mocks.searchNotes } }));
vi.mock("../lib/reportMobileActionError", () => ({ reportMobileActionError: mocks.reportMobileActionError }));

import { SearchSheet } from "./SearchSheet";
import { RECENT_SEARCHES_KEY } from "../search/recentSearches";

const T = "2026-11-05T00:00:00.000Z";
const noteResult = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "n1", title: "项目计划", snippet: "正文里有<mark>项目</mark>", matchType: "body", updatedAt: T, parentTitle: "笔记本", ...patch,
});

let host: HTMLDivElement;
let root: Root;
let onClose: Mock<() => void>;
let onOpenNote: Mock<(id: string) => void>;
let onOpenQuickNote: Mock<(id: string) => void>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  localStorage.clear();
  mocks.searchNotes.mockReset();
  mocks.searchNotes.mockResolvedValue([]);
  mocks.reportMobileActionError.mockClear();
  onClose = vi.fn<() => void>();
  onOpenNote = vi.fn<(id: string) => void>();
  onOpenQuickNote = vi.fn<(id: string) => void>();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

type ExtraProps = { initialSpace?: "library" | "quick" | "tags" | "ai" | "diary"; diaryNoteIds?: ReadonlySet<string>; loadAiConversations?: (q: string) => Promise<Array<{ id: string; title: string; preview?: string; updatedAt: string }>>; onOpenAiConversation?: (id: string) => void };
const render = async (extra: ExtraProps = {}): Promise<void> => {
  await act(async () => {
    root.render(createElement(SearchSheet, { open: true, onClose, onOpenNote, onOpenQuickNote, ...extra }));
  });
};
const input = (): HTMLInputElement => host.querySelector<HTMLInputElement>(".mobile-search-input") as HTMLInputElement;
const setQuery = async (value: string): Promise<void> => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
};
/** 输入路径有 200ms 防抖：等一拍再断言。 */
const settle = async (ms = 240): Promise<void> => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
};
const button = (text: string): HTMLButtonElement | undefined =>
  ([...host.querySelectorAll("button")] as HTMLButtonElement[]).find((el) => (el.textContent ?? "").trim() === text);
const click = async (el: HTMLElement | undefined | null): Promise<void> => {
  expect(el).toBeTruthy();
  await act(async () => { (el as HTMLElement).click(); });
};
const keydown = async (key: string): Promise<void> => {
  await act(async () => { input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
};
const spaceTabs = (): string[] => [...host.querySelectorAll(".mb-segment[aria-label='搜索空间'] .mb-segment__item")].map((el) => (el.textContent ?? "").trim());
const activeSpace = (): string => (host.querySelector(".mb-segment[aria-label='搜索空间'] .is-active")?.textContent ?? "").trim();
const rowTitles = (): string[] => [...host.querySelectorAll("button.mobile-doc-row .mobile-search-title")].map((el) => (el.textContent ?? "").trim());

describe("移动端搜索：5 个空间（261217 二改）", () => {
  it("空间顺序 = 小记 / 知识库 / 标签 / AI 写作 / 日记（与 261218 底部 Dock 顺序一致）；默认空间来自 initialSpace", async () => {
    await render();
    expect(spaceTabs()).toEqual(["小记", "知识库", "标签", "AI 写作", "日记"]);
    expect(activeSpace()).toBe("知识库");
    expect(host.querySelector(".mb-segment[aria-label='搜索范围']")).toBeNull();
  });

  it("各空间搜索能力：知识库=文档(排除日记/小记)；小记=quick-note；日记=diaryNoteIds；标签=标签名；AI=会话", async () => {
    const doc = noteResult({ id: "n1", title: "文档命中" });
    const diary = noteResult({ id: "d1", title: "日记命中" });
    const quick = noteResult({ id: "q1", kind: "quick-note", title: "小记命中", parentTitle: null });
    mocks.searchNotes.mockImplementation(async (_q: string, scope: string) => {
      if (scope === "tags") return [noteResult({ id: "t1", title: "标签文档", matchType: "title", matchedTags: ["项目"] })];
      if (scope === "title") return [doc, diary];
      return [quick];
    });
    const loadAiConversations = vi.fn(async () => [{ id: "c1", title: "AI 会话", preview: "会话摘要", updatedAt: T }]);
    const onOpenAiConversation = vi.fn();
    await render({ diaryNoteIds: new Set(["d1"]), loadAiConversations, onOpenAiConversation });
    await setQuery("命中"); await settle();
    expect(rowTitles()).toEqual(["文档命中"]);
    await click(button("小记")); await settle();
    expect(rowTitles()).toEqual(["小记命中"]);
    await click(button("日记")); await settle();
    expect(rowTitles()).toEqual(["日记命中"]);
    await click(button("标签")); await settle();
    expect(mocks.searchNotes).toHaveBeenLastCalledWith("命中", "tags");
    expect(rowTitles()).toEqual(["标签文档"]);
    await click(button("AI 写作")); await settle();
    expect(loadAiConversations).toHaveBeenCalledWith("命中");
    expect(rowTitles()).toEqual(["AI 会话"]);
    await click(host.querySelector<HTMLButtonElement>("button.mobile-doc-row"));
    expect(onOpenAiConversation).toHaveBeenCalledWith("c1");
    expect(onClose).toHaveBeenCalled();
  });

  it("空查询展示最近搜索；点一条直接执行，点结果打开笔记并关闭", async () => {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(["旧查询", "项目"]));
    mocks.searchNotes.mockResolvedValue([noteResult()]);
    await render();
    expect(host.textContent).toContain("最近搜索");
    await click(button("旧查询"));
    await settle();
    expect(input().value).toBe("旧查询");
    expect(mocks.searchNotes).toHaveBeenCalledWith("旧查询", "title");
    expect(mocks.searchNotes).toHaveBeenCalledWith("旧查询", "body");
    expect(host.textContent).toContain("项目计划");
    await click(host.querySelector<HTMLButtonElement>("button.mobile-doc-row"));
    expect(onOpenNote).toHaveBeenCalledWith("n1");
    expect(onClose).toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(RECENT_SEARCHES_KEY) as string)[0]).toBe("旧查询");
  });

  it("Enter 立即搜索并记入最近搜索；输入框内 Esc 也能关闭", async () => {
    await render();
    await setQuery("移动 搜索");
    await keydown("Enter");
    await settle();
    expect(mocks.searchNotes).toHaveBeenCalledWith("移动 搜索", "title");
    expect(JSON.parse(localStorage.getItem(RECENT_SEARCHES_KEY) as string)).toContain("移动 搜索");
    await keydown("Escape");
    expect(onClose).toHaveBeenCalled();
  });

  it("没有最近搜索时给出当前空间说明（不出现空历史区）", async () => {
    await render({ initialSpace: "tags" });
    expect(host.textContent).not.toContain("最近搜索");
    expect(host.textContent).toContain("按标签名匹配文档与小记");
    expect(activeSpace()).toBe("标签");
  });

  it("无结果：按当前空间说人话，没有「放宽到全部」假动作", async () => {
    await render({ initialSpace: "quick" });
    await setQuery("无"); await settle();
    expect(host.textContent).toContain("当前空间（小记）没有匹配");
    expect(button("搜索全部空间")).toBeFalsy();
  });

  it("搜索失败给出错误与重试（不静默）", async () => {
    mocks.searchNotes.mockRejectedValueOnce(new Error("boom"));
    await render();
    await setQuery("项目"); await settle();
    expect(host.textContent).toContain("搜索失败");
    expect(mocks.reportMobileActionError).toHaveBeenCalled();
    mocks.searchNotes.mockResolvedValue([]);
    await click(button("重试搜索")); await settle();
    expect(mocks.searchNotes).toHaveBeenCalledTimes(4);
  });

  it("清空最近搜索只清本机这一项", async () => {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(["项目"]));
    await render();
    expect(host.textContent).toContain("项目");
    await click(button("清空"));
    expect(host.textContent).not.toContain("最近搜索");
    expect(localStorage.getItem(RECENT_SEARCHES_KEY)).toBeNull();
  });
});

describe("搜索 Sheet 接线（原语负责返回/Esc/右滑）", () => {
  const SOURCE = readFileSync(path.join(process.cwd(), "src/mobile/settings/SearchSheet.tsx"), "utf8");

  it("复用 MobileSheet，不手写浮层（返回栈/右滑/遮罩/焦点只有一套）", () => {
    expect(SOURCE).toContain("<MobileSheet");
    expect(SOURCE).toContain("onClose={onClose}");
    expect(SOURCE).not.toContain("createPortal");
    expect(SOURCE).not.toContain('className="mb-scrim"');
  });

  it("空间能力走既有 bridge 范围 + 纯逻辑模块；不再有第二行字段范围", () => {
    expect(SOURCE).toContain('bridge.searchNotes(trimmed, "tags")');
    expect(SOURCE).toContain('bridge.searchNotes(trimmed, "title")');
    expect(SOURCE).toContain('bridge.searchNotes(trimmed, "body")');
    expect(SOURCE).toContain("searchSpaceHint");
    expect(SOURCE).toContain("recordRecentSearch");
    expect(SOURCE).toContain("clearRecentSearches");
    expect(SOURCE).not.toContain("SEARCH_SCOPES");
    expect(SOURCE).not.toContain('aria-label="搜索范围"');
  });

  it("搜索框走 .mb-input 原语；空间 tab 单行不折行、放不下时横向滚动", () => {
    const css = readFileSync(path.join(process.cwd(), "src/mobile/mobile.css"), "utf8");
    const kit = readFileSync(path.join(process.cwd(), "src/mobile/kit.css"), "utf8");
    expect(SOURCE).toContain('className="mb-input mobile-search-input-row"');
    expect(css).not.toContain(".mobile-search-input { flex:");
    expect(css).toContain(".mobile-search-scope { display: flex; margin: 0 16px 8px; overflow-x: auto; scrollbar-width: none; }");
    expect(kit).toContain("flex: 0 0 auto; white-space: nowrap;");
  });
});
