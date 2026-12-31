// @vitest-environment jsdom
/**
 * AI 写作左栏（261110）：左侧 14px / 搜索过滤 / 置顶段（不做对话分组）/ 行内 ⋯ 置顶。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_WRITING_SIDEBAR_SEARCH_DEBOUNCE_MS, AiWritingSidebar } from "./AiWritingSidebar";
import type { AiWritingConversation, AiWritingQuestionMatch } from "../../core/aiWriting";

class ResizeObserverStub {
  observe() { /* noop */ }
  unobserve() { /* noop */ }
  disconnect() { /* noop */ }
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = ResizeObserverStub;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;

const conversation = (id: string, title: string, updatedAt: string): AiWritingConversation => ({
  id, mode: "chat", title, promptText: null, docRefs: [],
  createdAt: updatedAt, updatedAt,
});

// 时间**相对 now** 生造：写死日期会让这条用例过一天就红（261111 实测：隔天跑「今天」桶空了）。
const now = new Date();
const yesterdayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12).toISOString();
const list = [
  conversation("a", "周报整理", now.toISOString()),
  conversation("b", "产品标语", new Date(now.getTime() - 3600_000).toISOString()),
  conversation("c", "翻译练习", yesterdayNoon),
];

function render(props: Partial<Parameters<typeof AiWritingSidebar>[0]> = {}) {
  const handlers = {
    onNew: vi.fn(), onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), onTogglePin: vi.fn(),
  };
  const searchQuestions = vi.fn(async () => []);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <AiWritingSidebar
        conversations={list}
        activeId={null}
        pinnedIds={[]}
        searchQuestions={searchQuestions}
        {...handlers}
        {...props}
      />,
    );
  });
  return { ...handlers, searchQuestions };
}

const rowTitles = (): string[] => [...document.querySelectorAll(".aiw-hist .ln-row .ln-ellipsis")].map((el) => (el.textContent ?? "").trim());

afterEach(() => { act(() => { root?.unmount(); }); host?.remove(); root = null; });

describe("AiWritingSidebar（搜索 + 置顶）", () => {
  beforeEach(() => { localStorage.clear(); });

  it("默认按日期分组（今天/昨天/更早），没有「置顶」段", () => {
    render();
    const labels = [...document.querySelectorAll(".aiw-hist__label")].map((el) => (el.textContent ?? "").trim());
    expect(labels).toContain("今天");
    expect(labels).toContain("昨天");
    expect(labels).not.toContain("置顶");
    expect(rowTitles()).toEqual(["周报整理", "产品标语", "翻译练习"]);
  });

  it("置顶会话排在最前（独立「置顶」段，不并进日期分组）", () => {
    render({ pinnedIds: ["c"] });
    const labels = [...document.querySelectorAll(".aiw-hist__label")].map((el) => (el.textContent ?? "").trim());
    expect(labels[0]).toBe("置顶");
    expect(rowTitles()[0]).toBe("翻译练习");
    // 其余仍按日期分组
    expect(rowTitles().slice(1)).toEqual(["周报整理", "产品标语"]);
  });

  it("搜索框按标题过滤；无结果给提示", async () => {
    render();
    const input = document.querySelector<HTMLInputElement>(".aiw-search input")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "标语");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(rowTitles()).toEqual(["产品标语"]);
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "不存在");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(rowTitles()).toEqual([]);
    // A9：提问检索待返回时显示「正在检索提问…」，返回后才是最终空结果文案
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, AI_WRITING_SIDEBAR_SEARCH_DEBOUNCE_MS + 60)); });
    expect(document.querySelector(".aiw-hist__empty")?.textContent).toContain("没有匹配的对话");
  });

  it("新对话 = 重点按钮（ln-btn--primary，261110 用户点单）", () => {
    render();
    const button = document.querySelector(".aiw-new")!;
    expect(button.className).toContain("ln-btn");
    expect(button.className).toContain("ln-btn--primary");
  });

  it("行内 ⋯ → 置顶：回调带上会话 id", () => {
    const handlers = render();
    const more = document.querySelector<HTMLButtonElement>('[aria-label="对话操作"]')!;
    act(() => { more.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    const pinItem = [...document.querySelectorAll('[role="menuitem"]')].find((el) => (el.textContent ?? "").includes("置顶"))!;
    act(() => { pinItem.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(handlers.onTogglePin).toHaveBeenCalledWith("a");
  });

  it("重命名弹窗预填旧标题，取消保留原名，确定提交新名称", () => {
    const { onRename } = render();
    const launch = () => {
      act(() => document.querySelector<HTMLButtonElement>('button[aria-label="对话操作"]')!.click());
      const item = [...document.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')]
        .find((button) => button.textContent?.trim() === "重命名")!;
      act(() => item.click());
      return document.querySelector<HTMLElement>('dialog[aria-label="重命名对话"]')!;
    };
    let dialog = launch();
    expect(dialog.querySelector<HTMLInputElement>('input[aria-label="对话名称"]')?.value).toBe("周报整理");
    expect(rowTitles()[0]).toBe("周报整理");
    act(() => ([...dialog.querySelectorAll("button")].find((button) => button.textContent === "取消"))!.click());
    expect(onRename).not.toHaveBeenCalled();

    dialog = launch();
    const input = dialog.querySelector<HTMLInputElement>('input[aria-label="对话名称"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "  新标题  ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => ([...dialog.querySelectorAll("button")].find((button) => button.textContent === "确定"))!.click());
    expect(onRename).toHaveBeenCalledOnce();
    expect(onRename).toHaveBeenCalledWith("a", "新标题");
  });

  it("右键行 = 打开同一个菜单（与知识库目录右键同一入口/同一形式，用户 261111）", () => {
    render();
    const row = document.querySelector<HTMLElement>(".aiw-hist .ln-row[role=listitem]")!;
    act(() => {
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 200 }));
    });
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((el) => (el.textContent ?? "").trim())).toEqual(["置顶", "重命名", "删除"]);
    // 与目录右键同一套表面/分隔线/危险项（surfaceClassName 覆盖默认 .ln-menu ⇒ 表面类就是 .context-menu）
    const surface = document.querySelector(".context-menu")!;
    expect(surface).toBeTruthy();
    expect(surface.querySelector(".context-menu-sep")).toBeTruthy();
    const danger = [...surface.querySelectorAll('button[role="menuitem"]')].find((el) => (el.textContent ?? "").includes("删除"))!;
    expect(danger.className).toBe("danger");
  });

  it("行内 ⋯ 菜单：三项都带图标、且挂到 body（不受左栏 overflow 裁剪，用户 261111）", () => {
    render();
    const more = document.querySelector<HTMLButtonElement>('[aria-label="对话操作"]')!;
    act(() => { more.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((el) => (el.textContent ?? "").trim())).toEqual(["置顶", "重命名", "删除"]);
    // 每一项都有 lead 图标（与知识库右键菜单同一身份：lucide 14 / aria-hidden）
    for (const item of items) {
      const icon = item.querySelector("svg");
      expect(icon, "菜单项缺图标：" + (item.textContent ?? "")).toBeTruthy();
      expect(icon!.getAttribute("aria-hidden")).toBe("true");
    }
    // 菜单是 portal 到 body 的浮层 ⇒ 左栏 .aiw-side 的 overflow:hidden 裁不到它
    const surface = document.querySelector(".context-menu")!;
    expect(surface).toBeTruthy();
    expect(surface.closest(".aiw-side")).toBeNull();
  });
});

describe("AiWritingSidebar · A1 草稿标记", () => {
  it("有草稿的会话行显示小「草稿」标记，其它行不显示（标题文本不变）", () => {
    render({ draftIds: ["a"] });
    const rows = [...document.querySelectorAll(".aiw-hist .ln-row")];
    const rowOf = (title: string) => rows.find((row) => row.querySelector(".ln-ellipsis")?.textContent === title)!;
    expect(rowOf("周报整理").querySelector(".aiw-hist__draft")?.textContent).toBe("草稿");
    expect(rowOf("产品标语").querySelector(".aiw-hist__draft")).toBeNull();
    expect(rowTitles()).toEqual(["周报整理", "产品标语", "翻译练习"]);
  });
});

describe("AiWritingSidebar · A9 日期组折叠 + 删除确认", () => {
  it("日期组标题是可折叠按钮（aria-expanded / aria-controls）；收起隐藏该组行，再点恢复", () => {
    const older = conversation("d", "旧记录", new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3, 12).toISOString());
    render({ conversations: [...list, older] });
    const toggles = [...document.querySelectorAll<HTMLButtonElement>(".aiw-hist__label--toggle")];
    expect(toggles.map((toggle) => (toggle.textContent ?? "").trim())).toEqual(["今天", "昨天", "更早"]);
    const yesterday = toggles.find((toggle) => (toggle.textContent ?? "").includes("昨天"))!;
    expect(yesterday.getAttribute("aria-expanded")).toBe("true");
    const controls = yesterday.getAttribute("aria-controls")!;
    expect(document.getElementById(controls)).toBeTruthy();
    expect(rowTitles()).toEqual(["周报整理", "产品标语", "翻译练习", "旧记录"]);

    act(() => { yesterday.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(yesterday.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(controls)).toBeNull();
    expect(rowTitles()).toEqual(["周报整理", "产品标语", "旧记录"]);

    act(() => { yesterday.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(yesterday.getAttribute("aria-expanded")).toBe("true");
    expect(rowTitles()).toEqual(["周报整理", "产品标语", "翻译练习", "旧记录"]);
  });

  it("删除确认写清后果（对话与消息一并删除，无法恢复），危险按钮才执行删除", () => {
    const handlers = render();
    const more = document.querySelector<HTMLButtonElement>('[aria-label="对话操作"]')!;
    act(() => { more.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    const deleteItem = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((el) => (el.textContent ?? "").includes("删除"))!;
    act(() => { deleteItem.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    const confirm = document.querySelector(".aiw-confirm")!;
    expect(confirm).toBeTruthy();
    expect(confirm.querySelector(".aiw-confirm__title")?.textContent).toBe("删除这个对话？");
    expect(confirm.textContent).toContain("对话和其中的全部消息将一并删除，无法恢复。");
    const buttons = [...confirm.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.map((button) => button.textContent)).toEqual(["取消", "删除"]);
    const danger = buttons.find((button) => button.textContent === "删除")!;
    expect(danger.className).toContain("ln-btn--danger");
    expect(handlers.onDelete).not.toHaveBeenCalled();
    act(() => { danger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(handlers.onDelete).toHaveBeenCalledWith("a");
  });
});

describe("AiWritingSidebar · A9 完整首条提问检索（261231）", () => {
  const wait = (ms = AI_WRITING_SIDEBAR_SEARCH_DEBOUNCE_MS + 60) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
  const typeQuery = (value: string) => act(() => {
    const input = document.querySelector<HTMLInputElement>(".aiw-search input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  }

  it("首条提问命中但标题不含关键词：行保留并显示小「提问命中」+ 片段 tooltip；标题命中不加标记", async () => {
    const searchQuestions = vi.fn(async (query: string): Promise<AiWritingQuestionMatch[]> => {
      if (query === "完整提问") return [{ conversationId: "a", snippet: "…帮我处理完整提问并给出结论…" }];
      if (query === "周报") return [{ conversationId: "a", snippet: "…周报…" }];
      return [];
    });
    render({ searchQuestions });
    typeQuery("完整提问");
    expect(rowTitles()).toEqual([]); // 防抖期间尚未发起/返回，不伪造命中
    await wait();
    expect(searchQuestions).toHaveBeenCalledWith("完整提问");
    expect(rowTitles()).toEqual(["周报整理"]);
    const hit = document.querySelector<HTMLElement>(".aiw-hist__hit")!;
    expect(hit).toBeTruthy();
    expect(hit.textContent).toBe("提问命中");
    expect(hit.getAttribute("title")).toContain("帮我处理完整提问并给出结论");
    expect(document.querySelectorAll(".aiw-hist__hit").length).toBe(1);

    // 标题本身含关键词 ⇒ 一眼可见，不再叠「提问命中」标记
    typeQuery("周报");
    await wait();
    expect(rowTitles()).toEqual(["周报整理"]);
    expect(document.querySelector(".aiw-hist__hit")).toBeNull();
  });

  it("查询变化 → 待返回显示「正在检索提问…」（不把空结果当最终结果）→ 返回后显示命中与「提问命中」标记", async () => {
    const first = deferred<AiWritingQuestionMatch[]>();
    const second = deferred<AiWritingQuestionMatch[]>();
    const searchQuestions = vi.fn((query: string) => {
      if (query === "第一词") return first.promise;
      return second.promise;
    });
    render({ searchQuestions });

    // 首次查询：防抖期间即进入检索中，不显示空结果
    typeQuery("第一词");
    expect(rowTitles()).toEqual([]);
    expect(document.querySelector(".aiw-hist__empty")?.textContent).toBe("正在检索提问…");
    expect(document.querySelector(".aiw-hist__empty")?.textContent).not.toContain("没有匹配");
    await wait();
    expect(searchQuestions).toHaveBeenCalledWith("第一词");
    expect(document.querySelector(".aiw-hist__empty")?.textContent).toBe("正在检索提问…");
    await act(async () => { first.resolve([{ conversationId: "a", snippet: "…第一词命中…" }]); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(rowTitles()).toEqual(["周报整理"]);
    expect(document.querySelector(".aiw-hist__hit")?.getAttribute("title")).toContain("第一词命中");
    expect(document.querySelector(".aiw-hist__empty")).toBeNull();

    // 查询变化：旧命中立即清掉并进入检索中；待返回期间不显示「没有匹配的对话」
    typeQuery("第二词");
    expect(rowTitles()).toEqual([]);
    expect(document.querySelector(".aiw-hist__empty")?.textContent).toBe("正在检索提问…");
    expect(document.querySelector(".aiw-hist__empty")?.textContent).not.toContain("没有匹配");
    await wait();
    expect(searchQuestions).toHaveBeenLastCalledWith("第二词");
    expect(document.querySelector(".aiw-hist__empty")?.textContent).toBe("正在检索提问…");
    await act(async () => { second.resolve([{ conversationId: "b", snippet: "…第二词命中…" }]); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(rowTitles()).toEqual(["产品标语"]);
    expect(document.querySelector(".aiw-hist__hit")?.getAttribute("title")).toContain("第二词命中");
    expect(document.querySelector(".aiw-hist__empty")).toBeNull();
  });

  it("异步防抖 + 旧响应不覆盖新查询（慢响应晚到被丢弃）", async () => {
    const first = deferred<AiWritingQuestionMatch[]>();
    const second = deferred<AiWritingQuestionMatch[]>();
    const searchQuestions = vi.fn((query: string) => {
      if (query === "第一") return first.promise;
      if (query === "第二") return second.promise;
      return Promise.resolve([]);
    });
    render({ searchQuestions });
    typeQuery("第一");
    await wait();
    expect(searchQuestions).toHaveBeenCalledTimes(1);
    expect(searchQuestions).toHaveBeenLastCalledWith("第一");

    typeQuery("第二");
    await wait();
    expect(searchQuestions).toHaveBeenCalledTimes(2);
    expect(searchQuestions).toHaveBeenLastCalledWith("第二");

    // 新查询先返回：产品标语（b）命中首条提问
    await act(async () => { second.resolve([{ conversationId: "b", snippet: "…第二问命中…" }]); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(rowTitles()).toEqual(["产品标语"]);
    expect(document.querySelector(".aiw-hist__hit")?.getAttribute("title")).toContain("第二问命中");

    // 旧查询的响应更晚到达：不得把翻译练习（c）塞进当前结果
    await act(async () => { first.resolve([{ conversationId: "c", snippet: "…第一问命中…" }]); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(rowTitles()).toEqual(["产品标语"]);
    expect(document.querySelector(".aiw-hist__hit")?.getAttribute("title")).toContain("第二问命中");
  });

  it("空查询不触发 IPC 检索；清空查询恢复完整列表", async () => {
    const { searchQuestions } = render();
    expect(document.querySelector<HTMLInputElement>(".aiw-search input")!.placeholder).toBe("搜索标题或提问");
    typeQuery("   ");
    await wait();
    expect(searchQuestions).not.toHaveBeenCalled();
    expect(rowTitles()).toEqual(["周报整理", "产品标语", "翻译练习"]);

    typeQuery("周报");
    await wait();
    expect(searchQuestions).toHaveBeenCalledWith("周报");
    expect(rowTitles()).toEqual(["周报整理"]);

    typeQuery("");
    await wait();
    expect(searchQuestions).toHaveBeenCalledTimes(1);
    expect(rowTitles()).toEqual(["周报整理", "产品标语", "翻译练习"]);
  });

  it("提问检索失败：标题过滤仍可用 + 轻提示；无结果仍显示「没有匹配的对话」", async () => {
    const searchQuestions = vi.fn(async () => { throw new Error("ipc down"); });
    render({ searchQuestions });
    typeQuery("标语");
    expect(rowTitles()).toEqual(["产品标语"]);
    await wait();
    expect(rowTitles()).toEqual(["产品标语"]);
    expect(document.querySelector(".aiw-hist__search-error")?.textContent).toContain("提问检索失败");

    typeQuery("不存在的词");
    await wait();
    expect(rowTitles()).toEqual([]);
    expect(document.querySelector(".aiw-hist__empty")?.textContent).toBe("没有匹配的对话");
    expect(document.querySelector(".aiw-hist__search-error")).toBeTruthy();
  });
});
