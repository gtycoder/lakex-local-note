// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuickNoteDocument, QuickNoteListSummary, QuickNoteTag } from "../../lib/types";
import type { QuickNotesWorkspaceHandle } from "./QuickNotesWorkspace";

const api = vi.hoisted(() => ({
  listQuickNotes: vi.fn(),
  listQuickNoteTags: vi.fn(),
  searchQuickNotes: vi.fn(async () => [] as Array<{ id: string; snippet: string }>),
  readQuickNote: vi.fn(),
  onLibraryChanged: vi.fn(() => () => undefined),
  deleteQuickNote: vi.fn(async (_id: string) => undefined),
  updateQuickNote: vi.fn(),
  createQuickNote: vi.fn(),
  setQuickNoteTags: vi.fn(),
  syncQuickNote: vi.fn(),
  discardQuickNoteDraft: vi.fn(async () => undefined),
  createQuickNoteTag: vi.fn(),
  stageQuickNoteImage: vi.fn(),
  stageQuickNoteFile: vi.fn(),
  convertQuickNote: vi.fn(),
}));
const editorProbe = vi.hoisted(() => ({ props: [] as Array<Record<string, unknown>>, focus: vi.fn(), body: null as string | null, text: null as string | null }));

vi.mock("../../lib/native", () => ({
  native: api,
  isDesktop: () => true,
  hasNativeBridge: () => false,
  canDownloadRemoteAsset: () => false,
  isCapacitorNativePlatform: () => false,
}));
vi.mock("./QuickNoteEditor", async () => {
  const React = await import("react");
  return {
    QuickNoteEditor: (props: Record<string, unknown>) => {
      editorProbe.props.push(props);
      const ownerId = String(props.ownerId ?? "");
      const onReady = props.onReady as ((api: unknown) => void) | undefined;
      React.useEffect(() => {
        // body/text 可被测试临时覆盖，用来模拟内核里真实改过正文（保存闸/脏判定看的是实时正文）。
        const handle = { getBody: () => editorProbe.body ?? String(props.initialBody ?? ""), getText: () => editorProbe.text ?? "", focus: () => editorProbe.focus() };
        onReady?.(handle);
        return () => onReady?.(null);
        // 只在换草稿（ownerId/initialBody）时重挂，模拟真实内核实例生命周期
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [ownerId, props.initialBody]);
      return React.createElement("div", {
        className: "quick-note-editor-stub",
        "data-owner": ownerId,
        "data-body": String(props.initialBody ?? ""),
        "data-placeholder": String(props.placeholder ?? ""),
      });
    },
  };
});
vi.mock("./QuickNotePreview", async () => {
  const React = await import("react");
  return { QuickNotePreview: (props: Record<string, unknown>) => React.createElement("div", { className: "quick-note-preview-stub", "data-body": String(props.body ?? "") }) };
});
vi.mock("../editor/resourceUpload", () => ({ uploadLakeResource: vi.fn() }));

import { QuickNotesWorkspace } from "./QuickNotesWorkspace";

const TAGS: QuickNoteTag[] = [
  { id: "t_0000000000000001", name: "灵感", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
  { id: "t_0000000000000002", name: "项目", createdAt: "2026-01-02T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z" },
  { id: "t_0000000000000003", name: "读书", createdAt: "2026-01-03T00:00:00.000Z", updatedAt: "2026-01-03T00:00:00.000Z" },
  { id: "t_0000000000000004", name: "工作", createdAt: "2026-01-04T00:00:00.000Z", updatedAt: "2026-01-04T00:00:00.000Z" },
  { id: "t_0000000000000005", name: "生活", createdAt: "2026-01-05T00:00:00.000Z", updatedAt: "2026-01-05T00:00:00.000Z" },
];

let docs = new Map<string, QuickNoteDocument>();
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let workspaceRef: { current: QuickNotesWorkspaceHandle | null };
const notifications = { converted: vi.fn(), dirty: vi.fn(), globalSearch: vi.fn() };

const tagName = (id: string): string => TAGS.find((tag) => tag.id === id)?.name ?? "";
const docFrom = (spec: { id: string; text: string; body?: string; createdAt: string; updatedAt: string; tags?: string[]; assets?: string[] }): QuickNoteDocument => {
  const tagIds = spec.tags ?? [];
  const assets = spec.assets ?? [];
  return {
    id: spec.id, createdAt: spec.createdAt, updatedAt: spec.updatedAt, previewText: spec.text.slice(0, 120),
    imageCount: assets.filter((mime) => mime.startsWith("image/")).length,
    contentHash: `h-${spec.id}`, syncState: "local", isConflict: false,
    content: {
      version: 1, text: spec.text, body: spec.body ?? `<p>${spec.text}</p>`,
      images: assets.map((mimeType, index) => ({ id: `${spec.id}-a${index}`, filename: `f${index}`, mimeType, width: null, height: null, size: 1, hash: `hash-${spec.id}-${index}`, url: `/assets/${spec.id}/f${index}` })),
      tagIds, tags: tagIds.map(tagName),
    },
  };
};
const summaryOf = (doc: QuickNoteDocument): QuickNoteListSummary => ({
  id: doc.id, createdAt: doc.createdAt, updatedAt: doc.updatedAt, previewText: doc.previewText,
  imageCount: doc.imageCount, contentHash: doc.contentHash, syncState: doc.syncState, isConflict: doc.isConflict,
  tagIds: doc.content.tagIds, tags: doc.content.tags, assetMimeTypes: [...new Set(doc.content.images.map((image) => image.mimeType))],
});
const updateDocTags = (id: string, tagIds: string[]): QuickNoteDocument => {
  const current = docs.get(id)!;
  const next: QuickNoteDocument = { ...current, content: { ...current.content, tagIds, tags: tagIds.map(tagName) } };
  docs.set(id, next);
  return next;
};

function installDocs(specs: Array<{ id: string; text: string; body?: string; createdAt?: string; updatedAt?: string; tags?: string[]; assets?: string[] }>): void {
  docs = new Map();
  for (const spec of specs) {
    const doc = docFrom({ createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...spec });
    docs.set(doc.id, doc);
  }
  api.listQuickNotes.mockImplementation(async () => [...docs.values()].map(summaryOf));
  api.readQuickNote.mockImplementation(async (id: string) => docs.get(id) ?? null);
  api.listQuickNoteTags.mockImplementation(async () => TAGS);
}

const settle = async (ms = 25) => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); }); };
const click = (el: Element | null | undefined) => { expect(el).toBeTruthy(); act(() => { (el as HTMLElement).click(); }); };
const clickAsync = async (el: Element | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); await Promise.resolve(); }); };
const typeInto = (input: HTMLInputElement, value: string) => {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const buttonByText = (text: string, selector = "button"): HTMLButtonElement | undefined => [...document.body.querySelectorAll<HTMLButtonElement>(selector)].find((button) => (button.textContent ?? "").trim() === text);
const menuButton = (text: string): HTMLButtonElement | undefined => [...document.body.querySelectorAll<HTMLButtonElement>('button[role="menuitem"], button[role="menuitemradio"], button[role="menuitemcheckbox"]')].find((button) => (button.textContent ?? "").trim() === text);
const countText = (): string => document.body.querySelector(".quick-notes-filterbar__count")?.textContent ?? "";
const card = (id: string): HTMLElement | null => document.body.querySelector<HTMLElement>(`[data-quick-note-id="${id}"]`);
const buttonByLabel = (label: string): HTMLButtonElement | null => document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const inputByLabel = (label: string): HTMLInputElement | null => document.body.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
const cardButtonByLabel = (id: string, label: string): HTMLButtonElement | null => card(id)?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? null;
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const press = (el: Element, key: string) => act(() => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
const pinnedToggle = (): HTMLButtonElement | null => document.body.querySelector<HTMLButtonElement>(".quick-notes-group-head--toggle");
const groupHeads = (): string[] => [...document.body.querySelectorAll<HTMLElement>(".quick-notes-group-head")].map((head) => (head.textContent ?? "").replace(/\s+/g, ""));
const cardIds = (): Array<string | undefined> => [...document.body.querySelectorAll<HTMLElement>(".quick-notes-timeline [data-quick-note-id]")].map((el) => el.dataset.quickNoteId);
const recent = (offset: number): string => new Date(Date.now() - offset).toISOString();
const PIN_KEY = "lakex-local-notes-v3.quick-notes-pinned";

function renderWorkspace(): void {
  act(() => {
    root.render(createElement(QuickNotesWorkspace, {
      ref: workspaceRef as never,
      notebooks: [], visible: true, cloudReady: true,
      onConverted: notifications.converted, onDirtyChange: notifications.dirty, onOpenGlobalSearch: notifications.globalSearch,
    }));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollTo = function (options: ScrollToOptions | number = {}, y?: number) {
    this.scrollTop = typeof options === "number" ? y ?? 0 : options.top ?? 0;
    this.dispatchEvent(new Event("scroll"));
  };
  localStorage.clear();
  vi.clearAllMocks();
  api.onLibraryChanged.mockImplementation(() => () => undefined);
  api.searchQuickNotes.mockImplementation(async () => []);
  api.deleteQuickNote.mockImplementation(async (id: string) => { docs.delete(id); });
  api.setQuickNoteTags.mockImplementation(async (id: string, tagIds: string[]) => updateDocTags(id, tagIds));
  editorProbe.props.length = 0;
  editorProbe.body = null;
  editorProbe.text = null;
  workspaceRef = { current: null };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("小记工作区 Q1/Q6 搜索·选区·批量删除", () => {
  it("计数、全选/批量删除只取可见集；搜索防抖 + 空结果清除/全局搜索入口", async () => {
    const now = new Date();
    installDocs([
      { id: "q1", text: "苹果笔记", updatedAt: new Date(now.getTime() - 1000).toISOString() },
      { id: "q2", text: "香蕉计划", updatedAt: new Date(now.getTime() - 2000).toISOString() },
      { id: "q3", text: "苹果第二", updatedAt: new Date(now.getTime() - 3000).toISOString() },
    ]);
    renderWorkspace();
    await settle();
    expect(countText()).toBe("共 3 条");
    // 勾选一条进入多选；全选 = 当前展示结果 3 条
    click(card("q1")!.querySelector(".quick-note-select"));
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 1 条");
    click(document.body.querySelector('button[role="checkbox"][aria-label="全选"]'));
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 3 条");
    // 搜索「苹果」：220ms 防抖后才过滤（未到点仍是共 3 条）
    click(document.body.querySelector('button[aria-label="搜索小记"]'));
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="搜索小记"]')!;
    typeInto(input, "苹果");
    await settle(100);
    expect(countText()).toBe("共 3 条");
    await settle(200);
    expect(countText()).toBe("显示 2 / 共 3 条");
    expect([...document.body.querySelectorAll<HTMLElement>("[data-quick-note-id]")].map((el) => el.dataset.quickNoteId)).toEqual(["q1", "q3"]);
    // 选区收敛到可见集：已选 2 条（q2 不再计入）
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 2 条");
    // 批量删除确认只针对可见的 2 条；隐藏的 q2 不会被删
    click([...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-header-tools button")].find((button) => button.textContent === "批量删除"));
    expect(document.body.querySelector(".confirm-dialog .ln-dialog__title")!.textContent).toBe("删除选中的 2 条小记？");
    await clickAsync([...document.body.querySelectorAll<HTMLButtonElement>(".confirm-dialog button")].find((button) => button.textContent === "删除"));
    await settle();
    expect(api.deleteQuickNote.mock.calls.map((call) => call[0]).sort()).toEqual(["q1", "q3"]);
    // 空结果：清除搜索 + 用全局搜索（⌘K）；清除后 q2 仍在（且多选态已随可见集清空退出）
    expect(document.body.querySelector(".ln-empty")!.textContent).toContain("未能找到相关小记");
    click(buttonByText("用全局搜索（⌘K）"));
    expect(notifications.globalSearch).toHaveBeenCalledTimes(1);
    click(buttonByText("清除搜索"));
    await settle();
    expect(countText()).toBe("共 1 条");
    expect(card("q2")).not.toBeNull();
    expect(document.body.querySelector(".quick-notes-select-info")).toBeNull();
  });
});

describe("小记工作区 Q1/Q4/Q6/Q7/Q9 列表视图", () => {
  it("默认打开尊重搜索、命中高亮、行元信息、可搜索单选标签筛选、行置顶标记", async () => {
    localStorage.setItem("lakex-local-notes-v3.quick-notes-view", "list");
    const now = new Date();
    installDocs([
      { id: "q1", text: "[ ] 待办一 [x] 待办二 苹果", body: "<p>苹果正文</p>", tags: ["t_0000000000000001", "t_0000000000000002", "t_0000000000000003"], assets: ["image/png", "image/jpeg", "application/pdf"], updatedAt: new Date(now.getTime() - 1000).toISOString() },
      { id: "q2", text: "香蕉 计划", body: "<p>香蕉正文</p>", tags: ["t_0000000000000004", "t_0000000000000005"], updatedAt: new Date(now.getTime() - 2000).toISOString() },
      { id: "q3", text: "无标签笔记", body: "<p>无标签正文</p>", updatedAt: new Date(now.getTime() - 3000).toISOString() },
    ]);
    renderWorkspace();
    await settle(40);
    // 默认打开第一条（右侧全尺寸编辑器拿到 q1 正文）
    expect(document.body.querySelector(".quick-notes-detail .quick-note-editor-stub")?.getAttribute("data-body")).toBe("<p>苹果正文</p>");
    // Q9 行第二层：最多 2 个标签 chip + 余量；图片 / 含附件 / 待办计数
    const row1 = card("q1")!;
    expect([...row1.querySelectorAll(".quick-note-index-tag")].map((el) => el.textContent)).toEqual(["灵感", "项目"]);
    expect(row1.querySelector(".quick-note-index-tag-more")!.textContent).toBe("+1");
    const stats = [...row1.querySelectorAll(".quick-note-index-stat")];
    expect(stats.map((el) => el.getAttribute("title"))).toEqual(["图片", "含附件", "待办条目"]);
    expect(stats[0]!.textContent).toBe("2");
    expect(stats[2]!.textContent).toBe("2");
    // 预览清理掉 [ ] / [x] 待办标记
    expect(row1.querySelector(".ln-list-item__text")!.textContent).toBe("待办一 待办二 苹果");
    // 搜索「香蕉」：防抖后只剩 q2；默认打开切到 q2（尊重搜索）；命中高亮
    click(document.body.querySelector('button[aria-label="搜索小记"]'));
    await settle(); // openSearch 先过保存闸（收住正在编辑的 q1），异步完成后才出现输入框
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="搜索小记"]')!;
    typeInto(input, "香蕉");
    await settle(270);
    expect(document.body.querySelector(".quick-notes-detail .quick-note-editor-stub")?.getAttribute("data-body")).toBe("<p>香蕉正文</p>");
    expect(document.body.querySelectorAll(".quick-note-index-row")).toHaveLength(1);
    expect(document.body.querySelector('.quick-note-index-row[data-quick-note-id="q2"]')).not.toBeNull();
    expect(document.body.querySelector("mark.quick-note-hit")?.textContent).toBe("香蕉");
    expect(countText()).toBe("显示 1 / 共 3 条");
    // 清空搜索恢复 3 条
    click(document.body.querySelector('button[aria-label="清空搜索"]'));
    await settle();
    expect(document.body.querySelectorAll(".quick-note-index-row")).toHaveLength(3);
    // Q7 更多标签… 打开可搜索单选选择器 → 选「生活」（不在前 4，当前选中仍可见）
    click([...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")].find((button) => (button.textContent ?? "").includes("更多标签")));
    await settle();
    const picker = document.body.querySelector(".quick-note-tag-filter-picker")!;
    expect(picker).not.toBeNull();
    click([...picker.querySelectorAll<HTMLButtonElement>("button")].find((button) => (button.textContent ?? "").includes("生活")));
    await settle();
    const selectedChip = [...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")].find((button) => (button.textContent ?? "").includes("生活"))!;
    expect(selectedChip.className).toContain("is-selected");
    expect(countText()).toBe("显示 1 / 共 3 条");
    expect(document.body.querySelectorAll(".quick-note-index-row")).toHaveLength(1);
    expect(document.body.querySelector('.quick-note-index-row[data-quick-note-id="q2"]')).not.toBeNull();
    // 再点当前选中标签 = 回到全部
    click(selectedChip);
    await settle();
    expect(document.body.querySelectorAll(".quick-note-index-row")).toHaveLength(3);
    // Q4 行 ⋯ 置顶：行常显 12px 图钉标记，并排到最前
    const row2 = document.body.querySelector('.quick-note-index-row[data-quick-note-id="q2"]')!;
    click(row2.querySelector('button[aria-label="更多"]'));
    await settle();
    click(menuButton("置顶"));
    await settle();
    expect(card("q2")!.querySelector(".quick-note-pin")?.getAttribute("aria-label")).toBe("已置顶");
    expect(document.body.querySelector(".quick-note-index-row")!.getAttribute("data-quick-note-id")).toBe("q2");
  });
});

describe("小记工作区 Q2 批量标签 + Q4 卡片置顶", () => {
  it("批量条「标签」打开新写的批量选择器（全有/部分有/全无、禁新建）；确认后逐条串行写关系并汇总部分失败", async () => {
    const now = new Date();
    installDocs([
      { id: "q1", text: "第一条", tags: ["t_0000000000000001"], updatedAt: new Date(now.getTime() - 1000).toISOString() },
      { id: "q2", text: "香蕉计划", tags: ["t_0000000000000001", "t_0000000000000002"], updatedAt: new Date(now.getTime() - 2000).toISOString() },
      { id: "q3", text: "第三条", updatedAt: new Date(now.getTime() - 3000).toISOString() },
    ]);
    renderWorkspace();
    await settle();
    click(card("q1")!.querySelector(".quick-note-select"));
    click(card("q2")!.querySelector(".quick-note-select"));
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 2 条");
    // 批量条「标签」按钮（两个版式都有；这里是卡片视图页头）
    click(document.body.querySelector(".quick-notes-header-tools .quick-notes-batch-tag"));
    await settle();
    const pickerRows = () => [...document.body.querySelectorAll<HTMLButtonElement>(".quick-note-batch-tag-picker .quick-note-tag-picker__list button")];
    expect(pickerRows().map((row) => (row.textContent ?? "").replace(/\s+/g, ""))).toEqual(["灵感全有2", "项目部分有1", "读书全无0", "工作全无0", "生活全无0"]);
    expect(document.body.querySelector(".quick-note-batch-tag-picker")!.textContent).not.toContain("创建标签");
    const rowByText = (text: string) => pickerRows().find((row) => (row.textContent ?? "").includes(text))!;
    // 灵感：全有 → 全无（remove）；项目：部分有 → 全有（add）
    click(rowByText("灵感"));
    click(rowByText("项目"));
    await clickAsync(buttonByText("确认", ".quick-note-batch-tag-picker__footer button"));
    await settle();
    expect(api.setQuickNoteTags.mock.calls).toEqual([
      ["q1", ["t_0000000000000002"]],
      ["q2", ["t_0000000000000002"]],
    ]);
    expect(document.body.querySelector(".quick-notes-hint")!.textContent).toBe("已更新 2 条小记的标签");
    expect([...card("q1")!.querySelectorAll(".quick-note-card-tags button")].map((el) => el.textContent)).toEqual(["项目"]);
    // 部分失败：q2 写入失败 ⇒ 按条汇总（成功 1 条，失败 1 条 + 该条标题 + 原因）
    api.setQuickNoteTags.mockImplementationOnce(async (id: string, tagIds: string[]) => updateDocTags(id, tagIds));
    api.setQuickNoteTags.mockImplementationOnce(async () => { throw new Error("模拟失败"); });
    click(document.body.querySelector(".quick-notes-header-tools .quick-notes-batch-tag"));
    await settle();
    click(rowByText("项目")); // 全有 → 全无
    await clickAsync(buttonByText("确认", ".quick-note-batch-tag-picker__footer button"));
    await settle();
    const errorText = document.body.querySelector(".quick-notes-error")!.textContent ?? "";
    expect(errorText).toContain("批量标签更新：成功 1 条，失败 1 条");
    expect(errorText).toContain("香蕉计划");
    expect(errorText).toContain("模拟失败");
    // Q4 卡片 ⋯ 置顶入口 + 常显 12px 图钉标记；再点「取消置顶」移除
    click(card("q1")!.querySelector('button[aria-label="更多小记操作"]'));
    await settle();
    click(menuButton("置顶"));
    await settle();
    expect(card("q1")!.querySelector(".quick-note-pin")?.getAttribute("aria-label")).toBe("已置顶");
    expect(card("q1")!.querySelector(".quick-note-pin svg")?.getAttribute("width")).toBe("12");
    click(card("q1")!.querySelector('button[aria-label="更多小记操作"]'));
    await settle();
    expect(menuButton("取消置顶")).toBeTruthy();
    click(menuButton("取消置顶"));
    await settle();
    expect(card("q1")!.querySelector(".quick-note-pin")).toBeNull();
  });
});

describe("小记工作区 Q3/Q8/Q10 摘要栏·日期分段·回顾", () => {
  it("日期分段组头带条数；类型/那年今日 chips 与空结果清除；随机回顾定位高亮", async () => {
    const now = new Date();
    const y = now.getFullYear(); const m = now.getMonth(); const d = now.getDate();
    const today = new Date(y, m, d, 10, 0, 0).toISOString();
    const yesterday = new Date(y, m, d - 1, 10, 0, 0).toISOString();
    const earlier = new Date(y, m, d - 40, 10, 0, 0).toISOString();
    const lastYearSameDay = new Date(y - 1, m, d, 9, 0, 0).toISOString();
    installDocs([
      { id: "q1", text: "今天的笔记", createdAt: today, updatedAt: today, assets: ["image/png"] },
      { id: "q2", text: "昨天的笔记", createdAt: yesterday, updatedAt: yesterday },
      { id: "q3", text: "上个月的笔记", createdAt: earlier, updatedAt: earlier },
      { id: "q4", text: "那年今日", createdAt: lastYearSameDay, updatedAt: earlier },
    ]);
    renderWorkspace();
    await settle();
    const groupHeads = () => [...document.body.querySelectorAll<HTMLElement>(".quick-notes-group-head")].map((head) => (head.textContent ?? "").replace(/\s+/g, ""));
    expect(groupHeads()).toEqual(["今天1条", "昨天1条", "更早2条"]);
    // 类型筛选（图片）：摘要态 chip + 计数
    click(document.body.querySelector('button[aria-label="筛选小记"]'));
    await settle();
    click(menuButton("图片"));
    await settle();
    expect([...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")].map((button) => (button.textContent ?? "").trim())).toEqual(["类型：图片", "清除全部"]);
    expect(countText()).toBe("显示 1 / 共 4 条");
    expect(document.body.querySelectorAll("[data-quick-note-id]")).toHaveLength(1);
    expect(card("q1")).not.toBeNull();
    // 单删 chip → 回到默认快筛与全量
    click([...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")].find((button) => (button.textContent ?? "").includes("类型：图片")));
    await settle();
    expect(countText()).toBe("共 4 条");
    expect(groupHeads()).toEqual(["今天1条", "昨天1条", "更早2条"]);
    // 那年今日：只留去年同月同日的历史小记
    click(document.body.querySelector('button[aria-label="筛选小记"]'));
    await settle();
    click(menuButton("那年今日"));
    await settle();
    expect(countText()).toBe("显示 1 / 共 4 条");
    expect([...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")].map((button) => (button.textContent ?? "").trim())).toEqual(["那年今日", "清除全部"]);
    expect(card("q4")).not.toBeNull();
    expect(groupHeads()).toEqual(["更早1条"]);
    // 叠加类型筛选（图片）：两者 AND ⇒ 0 结果；空态给「清除筛选」（不是「清除搜索」），无全局搜索入口
    click(document.body.querySelector('button[aria-label="筛选小记"]'));
    await settle();
    click(menuButton("图片"));
    await settle();
    expect(document.body.querySelector(".quick-notes-empty-actions")!.textContent).toContain("清除筛选");
    expect(document.body.querySelector(".quick-notes-empty-actions")!.textContent).not.toContain("用全局搜索");
    expect([...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")].map((button) => (button.textContent ?? "").trim())).toEqual(["那年今日", "类型：图片", "清除全部"]);
    expect(countText()).toBe("显示 0 / 共 4 条");
    click(buttonByText("清除筛选"));
    await settle();
    expect(countText()).toBe("共 4 条");
    expect(groupHeads()).toEqual(["今天1条", "昨天1条", "更早2条"]);
    // 随机回顾：从当前展示结果随机定位一条并高亮（Math.random=0 → 第一条 q1）
    vi.spyOn(Math, "random").mockReturnValue(0);
    click(document.body.querySelector('button[aria-label="筛选小记"]'));
    await settle();
    click(menuButton("随机回顾"));
    await settle();
    expect(card("q1")!.className).toContain("is-revealed");
  });
});

describe("小记工作区 Q5 连续记录", () => {
  it("写作卡保存成功：行内显示「已保存 HH:MM」（非 toast）、重挂的新草稿拿到焦点；继续输入后提示消失", async () => {
    installDocs([]);
    api.createQuickNote.mockImplementation(async (input: { text: string; body?: string }) => {
      const doc = docFrom({ id: "q-new", text: input.text, body: input.body || `<p>${input.text}</p>`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      docs.set(doc.id, doc);
      return doc;
    });
    renderWorkspace();
    await settle();
    expect(document.body.querySelector(".ln-empty")!.textContent).toContain("还没有小记");
    // 模拟在内核里输入内容（写作卡 onTextChange 回传镜像）
    const firstEditor = editorProbe.props[editorProbe.props.length - 1]!;
    expect(firstEditor.placeholder).toBe("记下此刻的想法…");
    act(() => { (firstEditor.onTextChange as (text: string) => void)("新小记内容"); });
    await clickAsync(buttonByText("小记一下"));
    await settle(120);
    expect(api.createQuickNote).toHaveBeenCalledTimes(1);
    const hint = document.body.querySelector<HTMLElement>(".quick-note-saved-hint")!;
    expect(hint).not.toBeNull();
    expect(hint.getAttribute("role")).toBe("status");
    expect(hint.textContent).toMatch(/^已保存 \d{2}:\d{2}$/);
    expect(hint.closest(".quick-note-composer-actions")).not.toBeNull();
    // 新草稿已重挂（空正文）且焦点被还回新草稿
    const latest = editorProbe.props[editorProbe.props.length - 1]!;
    expect(latest.ownerId).not.toBe(firstEditor.ownerId);
    expect(latest.initialBody).toBe("");
    expect(editorProbe.focus).toHaveBeenCalled();
    // 新小记进入卡片流与计数
    expect(card("q-new")).not.toBeNull();
    expect(countText()).toBe("共 1 条");
    // 继续输入 ⇒ 行内提示消失（轻反馈不常驻、不弹 toast）
    act(() => { (latest.onTextChange as (text: string) => void)("继续写"); });
    expect(document.body.querySelector(".quick-note-saved-hint")).toBeNull();
  });
});
describe("小记工作区 Q4b 可折叠置顶分区", () => {
  it("卡片视图：置顶组默认展开；折叠后置顶项退出可见集（计数/全选/批量/键盘）；reveal 自动展开；列表视图不折叠", async () => {
    localStorage.setItem(PIN_KEY, JSON.stringify(["q1", "q2"]));
    installDocs([
      { id: "q1", text: "置顶苹果", createdAt: recent(1000), updatedAt: recent(1000) },
      { id: "q2", text: "置顶香蕉", createdAt: recent(2000), updatedAt: recent(2000) },
      { id: "q3", text: "普通橙子", createdAt: recent(3000), updatedAt: recent(3000) },
      { id: "q4", text: "普通葡萄", createdAt: recent(4000), updatedAt: recent(4000) },
    ]);
    renderWorkspace();
    await settle();
    // 展开态与 Q8 现状一致：置顶组头（按钮）在最前，日期组头随后；置顶 2 条在前
    const toggle = pinnedToggle()!;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(groupHeads()).toEqual(["置顶2条", "今天2条"]);
    expect(cardIds()).toEqual(["q1", "q2", "q3", "q4"]);
    expect(countText()).toBe("共 4 条");
    // 选区含置顶项：全选 4 条
    click(card("q1")!.querySelector(".quick-note-select"));
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 1 条");
    click(buttonByLabel("全选"));
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 4 条");
    // 折叠：组头仍在且状态翻转；置顶卡退出 DOM；选区收敛到 2 条未置顶
    click(pinnedToggle());
    await settle();
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("false");
    expect(groupHeads()).toEqual(["置顶2条", "今天2条"]);
    expect(cardIds()).toEqual(["q3", "q4"]);
    expect(countText()).toBe("共 2 条");
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 2 条");
    expect(buttonByLabel("全选")!.getAttribute("aria-checked")).toBe("true");
    // 批量删除确认只针对可见的 2 条（不碰隐藏的置顶项）；取消不删
    click([...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-header-tools button")].find((button) => button.textContent === "批量删除"));
    expect(document.body.querySelector(".confirm-dialog .ln-dialog__title")!.textContent).toBe("删除选中的 2 条小记？");
    await clickAsync([...document.body.querySelectorAll<HTMLButtonElement>(".confirm-dialog button")].find((button) => button.textContent === "取消"));
    await settle();
    expect(api.deleteQuickNote).not.toHaveBeenCalled();
    // 键盘导航只在可见集内：End 停在本组末条、Home 回本组首条、↑ 不越界回置顶
    const firstVisible = card("q3")!.querySelector<HTMLButtonElement>("button")!;
    act(() => firstVisible.focus());
    press(firstVisible, "ArrowDown");
    expect(document.activeElement?.closest("[data-quick-note-id]")?.getAttribute("data-quick-note-id")).toBe("q4");
    press(document.activeElement!, "End");
    expect(document.activeElement?.closest("[data-quick-note-id]")?.getAttribute("data-quick-note-id")).toBe("q4");
    press(document.activeElement!, "Home");
    expect(document.activeElement?.closest("[data-quick-note-id]")?.getAttribute("data-quick-note-id")).toBe("q3");
    press(document.activeElement!, "ArrowUp");
    expect(document.activeElement?.closest("[data-quick-note-id]")?.getAttribute("data-quick-note-id")).toBe("q3");
    // 全局搜索定位折叠中的置顶项：自动展开并高亮；选区仍是 2 条（不把置顶项塞进去）
    await act(async () => { await workspaceRef.current!.revealNote("q1"); });
    await settle();
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("true");
    expect(cardIds()).toEqual(["q1", "q2", "q3", "q4"]);
    expect(card("q1")!.className).toContain("is-revealed");
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 2 条");
    // 再折叠一次后切列表视图：列表视图不折叠（置顶仍可见、无折叠组头）
    click(pinnedToggle());
    await settle();
    await clickAsync(buttonByLabel("列表视图"));
    await settle(40);
    expect(pinnedToggle()).toBeNull();
    expect([...document.body.querySelectorAll<HTMLElement>(".quick-note-index-row")].map((row) => row.dataset.quickNoteId)).toEqual(["q1", "q2", "q3", "q4"]);
    // 切回卡片视图：会话内折叠状态仍在（置顶组仍折叠）
    await clickAsync(buttonByLabel("小记视图"));
    await settle(40);
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("false");
    expect(cardIds()).toEqual(["q3", "q4"]);
    expect(groupHeads()).toEqual(["置顶2条", "今天2条"]);
    expect(countText()).toBe("共 2 条");
  });

  it("全部小记都在置顶组：折叠后隐藏筛选栏，只留组头 + 「置顶小记已折叠」空态；展开置顶恢复", async () => {
    localStorage.setItem(PIN_KEY, JSON.stringify(["q1", "q2"]));
    installDocs([
      { id: "q1", text: "置顶一", createdAt: recent(1000), updatedAt: recent(1000) },
      { id: "q2", text: "置顶二", createdAt: recent(2000), updatedAt: recent(2000) },
    ]);
    renderWorkspace();
    await settle();
    expect(groupHeads()).toEqual(["置顶2条"]);
    expect(countText()).toBe("共 2 条");
    click(pinnedToggle());
    await settle();
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("false");
    // 可见全集为空：不显示快筛/计数条，只留置顶组头 + 空态
    expect(document.body.querySelector(".quick-notes-filterbar")).toBeNull();
    expect(cardIds()).toEqual([]);
    const empty = document.body.querySelector(".ln-empty")!;
    expect(empty.textContent).toContain("置顶小记已折叠");
    expect(empty.textContent).toContain("展开置顶分组查看（2 条）。");
    expect(empty.textContent).not.toContain("未能找到相关小记");
    // 空态「展开置顶」恢复展开态
    click(buttonByText("展开置顶"));
    await settle();
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("true");
    expect(cardIds()).toEqual(["q1", "q2"]);
    expect(countText()).toBe("共 2 条");
    expect(document.body.querySelector(".ln-empty")).toBeNull();
  });

  it("编辑置顶卡时折叠：先保存再收起编辑；保存失败时不折叠、留在编辑里", async () => {
    localStorage.setItem(PIN_KEY, JSON.stringify(["q1"]));
    installDocs([
      { id: "q1", text: "置顶苹果", body: "<p>置顶苹果</p>", createdAt: recent(1000), updatedAt: recent(1000) },
      { id: "q2", text: "普通橙子", body: "<p>普通橙子</p>", createdAt: recent(2000), updatedAt: recent(2000) },
    ]);
    api.updateQuickNote.mockImplementation(async (id: string, input: { text?: string; body?: string }) => {
      const current = docs.get(id)!;
      const next: QuickNoteDocument = {
        ...current,
        updatedAt: new Date().toISOString(),
        previewText: (input.text ?? current.content.text).slice(0, 120),
        content: { ...current.content, text: input.text ?? current.content.text, body: input.body ?? current.content.body },
      };
      docs.set(id, next);
      return next;
    });
    renderWorkspace();
    await settle();
    // 进入置顶卡编辑态
    click(cardButtonByLabel("q1", "编辑小记"));
    await settle();
    expect(document.body.querySelector(".quick-note-entry.editing")?.getAttribute("data-quick-note-id")).toBe("q1");
    const editingProps = editorProbe.props[editorProbe.props.length - 1]!;
    expect(editingProps.initialBody).toBe("<p>置顶苹果</p>");
    // 模拟内核里改了正文 + 文字镜像；保存闸看实时正文
    editorProbe.body = "<p>置顶苹果（已修改）</p>";
    editorProbe.text = "置顶苹果（已修改）";
    act(() => { (editingProps.onTextChange as (text: string) => void)("置顶苹果（已修改）"); });
    // 折叠：保存闸先落盘，再收起编辑、隐藏置顶组
    await clickAsync(pinnedToggle());
    await settle();
    expect(api.updateQuickNote).toHaveBeenCalledTimes(1);
    expect(api.updateQuickNote.mock.calls[0]![0]).toBe("q1");
    expect(api.updateQuickNote.mock.calls[0]![1]).toMatchObject({ text: "置顶苹果（已修改）", body: "<p>置顶苹果（已修改）</p>" });
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.querySelector(".quick-note-entry.editing")).toBeNull();
    expect(cardIds()).toEqual(["q2"]);
    // 展开后置顶卡用的是保存后的正文
    click(pinnedToggle());
    await settle();
    expect(cardIds()).toEqual(["q1", "q2"]);
    expect(card("q1")!.querySelector(".quick-note-preview-stub")?.getAttribute("data-body")).toBe("<p>置顶苹果（已修改）</p>");
    // 保存失败：不折叠、不收起编辑（未保存正文留在编辑器里），错误条可见
    click(cardButtonByLabel("q1", "编辑小记"));
    await settle();
    const editAgain = editorProbe.props[editorProbe.props.length - 1]!;
    editorProbe.body = "<p>再次修改</p>";
    editorProbe.text = "再次修改";
    act(() => { (editAgain.onTextChange as (text: string) => void)("再次修改"); });
    api.updateQuickNote.mockRejectedValueOnce(new Error("磁盘已满"));
    await clickAsync(pinnedToggle());
    await settle();
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("true");
    expect(document.body.querySelector(".quick-note-entry.editing")?.getAttribute("data-quick-note-id")).toBe("q1");
    const errorText = document.body.querySelector(".quick-notes-error")!.textContent ?? "";
    expect(errorText).toContain("保存小记失败");
    expect(errorText).toContain("磁盘已满");
  });

  it("窗口化（>24 条）：折叠后置顶项不挂载、组头仍在、计数/全选按可见集；reveal 自动展开并定位", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) { return this.classList.contains("quick-notes-virtual-item") ? 64 : 640; });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, width: 640, height: 640, top: 0, left: 0, right: 640, bottom: 640, toJSON: () => ({}) } as DOMRect);
    const pinnedIds = ["p0", "p1", "p2", "p3", "p4"];
    localStorage.setItem(PIN_KEY, JSON.stringify(pinnedIds));
    installDocs([
      ...pinnedIds.map((id, index) => ({ id, text: `置顶${index}`, createdAt: recent(1000 + index * 10), updatedAt: recent(1000 + index * 10) })),
      ...Array.from({ length: 30 }, (_, index) => ({ id: `u${index}`, text: `普通${index}`, createdAt: recent(5000 + index * 10), updatedAt: recent(5000 + index * 10) })),
    ]);
    renderWorkspace();
    await settle(40);
    expect(countText()).toBe("共 35 条");
    expect(document.body.querySelectorAll(".quick-notes-timeline [data-quick-note-id]").length).toBeLessThan(35);
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("true");
    expect(groupHeads()[0]).toBe("置顶5条");
    expect([...document.body.querySelectorAll<HTMLElement>("[role=listitem]")].some((row) => row.getAttribute("aria-setsize") === "35")).toBe(true);
    // 折叠：置顶项退出可见集，窗口内不再挂载；组头仍在首屏
    click(pinnedToggle());
    await settle(40);
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("false");
    expect(groupHeads()[0]).toBe("置顶5条");
    expect([...document.body.querySelectorAll<HTMLElement>("[data-quick-note-id]")].filter((el) => (el.dataset.quickNoteId ?? "").startsWith("p"))).toHaveLength(0);
    expect(countText()).toBe("共 30 条");
    expect([...document.body.querySelectorAll<HTMLElement>("[role=listitem]")].some((row) => row.getAttribute("aria-setsize") === "30")).toBe(true);
    // 全选只含可见的 30 条（已折叠的置顶 5 条不计入）
    click(document.body.querySelector(".quick-notes-timeline [data-quick-note-id] .quick-note-select"));
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 1 条");
    click(buttonByLabel("全选"));
    expect(document.body.querySelector(".quick-notes-select-info")!.textContent).toBe("已选 30 条");
    // reveal 折叠中的置顶项：自动展开并定位（p0 在首行附近）
    await act(async () => { await workspaceRef.current!.revealNote("p0"); });
    await settle(80);
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("true");
    expect(card("p0")).not.toBeNull();
    expect(card("p0")!.className).toContain("is-revealed");
  });
});

  it("折叠不改变筛选条件：已选「只落在置顶小记上」的标签仍生效；可见集标签计数随折叠收窄（整库计数保留）", async () => {
    localStorage.setItem(PIN_KEY, JSON.stringify(["q1"]));
    installDocs([
      { id: "q1", text: "置顶灵感", tags: ["t_0000000000000001"], createdAt: recent(1000), updatedAt: recent(1000) },
      { id: "q2", text: "普通项目", tags: ["t_0000000000000002"], createdAt: recent(2000), updatedAt: recent(2000) },
      { id: "q3", text: "无标签普通", createdAt: recent(3000), updatedAt: recent(3000) },
    ]);
    renderWorkspace();
    await settle();
    const chipTexts = () => [...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")].map((button) => (button.textContent ?? "").replace(/\s+/g, ""));
    // 展开态：快筛标签计数 = 整库（全部 3 / 无标签 1 / 灵感 1 / 项目 1）
    expect(chipTexts()).toEqual(["全部(3)", "无标签(1)", "灵感(1)", "项目(1)"]);
    // 选「灵感」（只落在置顶小记 q1 上）
    click([...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")].find((button) => (button.textContent ?? "").includes("灵感")));
    await settle();
    expect(cardIds()).toEqual(["q1"]);
    expect(countText()).toBe("显示 1 / 共 3 条");
    // 折叠置顶组：已选标签筛选必须保留（不得被自动复位清掉而露出 q2/q3）；匹配都在置顶 → 空态提示
    click(pinnedToggle());
    await settle();
    expect(groupHeads()).toEqual(["置顶1条"]);
    expect(cardIds()).toEqual([]);
    // 已选标签仍在标签条里且保持选中态（只落在置顶小记上也不消失）；可见计数收窄到未置顶的 2 条
    expect(chipTexts()).toEqual(["全部(2)", "无标签(1)", "项目(1)", "灵感(1)"]);
    const selectedChip = [...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")].find((button) => (button.textContent ?? "").includes("灵感"))!;
    expect(selectedChip.className).toContain("is-selected");
    expect(selectedChip.getAttribute("aria-pressed")).toBe("true");
    expect(countText()).toBe("显示 0 / 共 2 条");
    const empty = document.body.querySelector(".ln-empty")!;
    expect(empty.textContent).toContain("匹配的小记都在置顶分组里");
    expect(empty.textContent).toContain("置顶分组里有 1 条匹配，展开即可查看。");
    // 清除筛选后仍折叠：可见集只含未置顶的 q2/q3；「灵感」不再出现在快筛（可见集标签计数收窄）
    click(buttonByText("清除筛选"));
    await settle();
    expect(cardIds()).toEqual(["q2", "q3"]);
    expect(countText()).toBe("共 2 条");
    expect(chipTexts()).toEqual(["全部(2)", "无标签(1)", "项目(1)"]);
    // 展开置顶组：整库标签计数恢复
    click(pinnedToggle());
    await settle();
    expect(cardIds()).toEqual(["q1", "q2", "q3"]);
    expect(chipTexts()).toEqual(["全部(3)", "无标签(1)", "灵感(1)", "项目(1)"]);
  });

describe("小记工作区 Q6b 空间内正文搜索", () => {
  it("正文搜索进行中不误报无结果；命中后卡片显示 snippet（<mark>）；轻量命中 ∪ 正文命中；与类型筛选 AND", async () => {
    installDocs([
      { id: "q1", text: "购物清单", body: "<p>记得买面包和牛奶</p>", createdAt: recent(1000), updatedAt: recent(1000) },
      { id: "q2", text: "牛奶计划", body: "<p>无关正文</p>", assets: ["image/png"], createdAt: recent(2000), updatedAt: recent(2000) },
      { id: "q3", text: "会议记录", body: "<p>讨论项目进度</p>", createdAt: recent(3000), updatedAt: recent(3000) },
    ]);
    renderWorkspace();
    await settle();
    expect(cardIds()).toEqual(["q1", "q2", "q3"]);
    // 轻量字段（标题/摘要/标签）都不含「面包」，只有正文命中 ⇒ 挂起 IPC 观察搜索中状态
    const pending = deferred<Array<{ id: string; snippet: string }>>();
    api.searchQuickNotes.mockImplementationOnce(() => pending.promise);
    click(buttonByLabel("搜索小记"));
    const input = inputByLabel("搜索小记")!;
    typeInto(input, "面包");
    await settle(270);
    expect(api.searchQuickNotes).toHaveBeenCalledWith("面包", 200);
    // 搜索进行中：显示「正在搜索正文…」，不误报「未能找到相关小记」
    expect(document.body.querySelector(".quick-notes-search-status")!.textContent).toContain("正在搜索正文…");
    const emptyWhilePending = document.body.querySelector(".ln-empty")!;
    expect(emptyWhilePending.textContent).toContain("正在搜索正文…");
    expect(emptyWhilePending.textContent).not.toContain("未能找到相关小记");
    // 正文命中返回：卡片出现 + snippet 高亮
    await act(async () => { pending.resolve([{ id: "q1", snippet: "记得买 <mark>面包</mark> 和牛奶" }]); await Promise.resolve(); });
    await settle();
    expect(cardIds()).toEqual(["q1"]);
    expect(document.body.querySelector(".quick-notes-search-status")).toBeNull();
    const snippet = card("q1")!.querySelector<HTMLElement>(".quick-note-card-snippet")!;
    expect(snippet).not.toBeNull();
    expect(snippet.innerHTML).toBe("记得买 <mark>面包</mark> 和牛奶");
    expect(countText()).toBe("显示 1 / 共 3 条");
    // 换查询「牛奶」：q2 轻量命中 + q1 正文命中 = 并集；轻量命中不伪造正文摘要
    api.searchQuickNotes.mockResolvedValueOnce([{ id: "q1", snippet: "记得买面包和 <mark>牛奶</mark>" }]);
    typeInto(input, "牛奶");
    await settle(270);
    await settle();
    expect(cardIds().sort()).toEqual(["q1", "q2"]);
    expect(card("q1")!.querySelector(".quick-note-card-snippet")!.innerHTML).toContain("<mark>牛奶</mark>");
    expect(card("q2")!.querySelector(".quick-note-card-snippet")).toBeNull();
    expect(countText()).toBe("显示 2 / 共 3 条");
    // 与前筛选 AND（类型=图片）：只剩同时命中「牛奶」且有图片的 q2
    click(buttonByLabel("筛选小记"));
    await settle();
    click(menuButton("图片"));
    await settle();
    expect(cardIds()).toEqual(["q2"]);
    expect(countText()).toBe("显示 1 / 共 3 条");
  });

  it("正文搜索失败：保留轻量命中并提示降级，可重试；重试成功清除错误并补上正文命中", async () => {
    installDocs([
      { id: "q1", text: "购物清单", body: "<p>记得买牛奶</p>", createdAt: recent(1000), updatedAt: recent(1000) },
      { id: "q2", text: "牛奶计划", body: "<p>无关</p>", createdAt: recent(2000), updatedAt: recent(2000) },
    ]);
    renderWorkspace();
    await settle();
    const pending = deferred<Array<{ id: string; snippet: string }>>();
    api.searchQuickNotes.mockImplementationOnce(() => pending.promise);
    click(buttonByLabel("搜索小记"));
    const input = inputByLabel("搜索小记")!;
    typeInto(input, "牛奶");
    await settle(270);
    // 挂起中：轻量命中 q2 已显示，状态条提示正在搜正文
    expect(cardIds()).toEqual(["q2"]);
    expect(document.body.querySelector(".quick-notes-search-status")!.textContent).toContain("正在搜索正文…");
    // 失败：q2 保留（降级为轻量搜索），状态条给原因 + 重试
    await act(async () => { pending.reject(new Error("搜索索引不可用")); await Promise.resolve(); });
    await settle();
    expect(cardIds()).toEqual(["q2"]);
    const errorNote = document.body.querySelector(".quick-notes-search-status--error")!;
    expect(errorNote).not.toBeNull();
    expect(errorNote.textContent).toContain("正文搜索失败，已降级为标题/标签搜索：搜索索引不可用");
    expect(buttonByText("重试", ".quick-notes-search-status button")).toBeTruthy();
    expect(card("q1")).toBeNull();
    // 重试成功：补上正文命中 + snippet，错误条消失
    api.searchQuickNotes.mockResolvedValueOnce([{ id: "q1", snippet: "记得买<mark>牛奶</mark>" }]);
    await clickAsync(buttonByText("重试", ".quick-notes-search-status button"));
    await settle();
    expect(cardIds().sort()).toEqual(["q1", "q2"]);
    expect(card("q1")!.querySelector(".quick-note-card-snippet")!.innerHTML).toBe("记得买<mark>牛奶</mark>");
    expect(document.body.querySelector(".quick-notes-search-status--error")).toBeNull();
    expect(document.body.querySelector(".quick-notes-search-status")).toBeNull();
    expect(api.searchQuickNotes).toHaveBeenCalledTimes(2);
  });

  it("折叠置顶组时正文命中计入组头计数：匹配都在置顶组→空态提示并可展开；展开后看到 snippet", async () => {
    localStorage.setItem(PIN_KEY, JSON.stringify(["q1"]));
    installDocs([
      { id: "q1", text: "购物清单", body: "<p>保险柜秘钥在抽屉</p>", createdAt: recent(1000), updatedAt: recent(1000) },
      { id: "q2", text: "会议记录", body: "<p>无关</p>", createdAt: recent(2000), updatedAt: recent(2000) },
    ]);
    api.searchQuickNotes.mockResolvedValue([{ id: "q1", snippet: "保险柜<mark>秘钥</mark>在抽屉" }]);
    renderWorkspace();
    await settle();
    expect(groupHeads()).toEqual(["置顶1条", "今天1条"]);
    click(buttonByLabel("搜索小记"));
    const input = inputByLabel("搜索小记")!;
    typeInto(input, "秘钥");
    await settle(270);
    await settle();
    // 展开态：正文命中 q1 可见，卡片带 snippet
    expect(cardIds()).toEqual(["q1"]);
    expect(card("q1")!.querySelector(".quick-note-card-snippet")!.innerHTML).toBe("保险柜<mark>秘钥</mark>在抽屉");
    expect(countText()).toBe("显示 1 / 共 2 条");
    // 折叠：q1 在置顶组里被藏起；组头按当前搜索命中仍显示 1 条；不误报无结果，提示都在置顶分组里
    click(pinnedToggle());
    await settle();
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("false");
    // 搜索「秘钥」把未置顶的 q2 也筛掉了 ⇒ 折叠后只剩置顶组头（组头计数按当前搜索命中算，仍是 1 条）
    expect(groupHeads()).toEqual(["置顶1条"]);
    expect(cardIds()).toEqual([]);
    expect(countText()).toBe("显示 0 / 共 1 条");
    const empty = document.body.querySelector(".ln-empty")!;
    expect(empty.textContent).toContain("匹配的小记都在置顶分组里");
    expect(empty.textContent).toContain("置顶分组里有 1 条匹配，展开即可查看。");
    expect(empty.textContent).not.toContain("未能找到相关小记");
    // 空态「展开置顶」= 展开并看到带 snippet 的置顶小记
    click(buttonByText("展开置顶"));
    await settle();
    expect(pinnedToggle()!.getAttribute("aria-expanded")).toBe("true");
    expect(cardIds()).toEqual(["q1"]);
    expect(card("q1")!.querySelector(".quick-note-card-snippet")!.innerHTML).toContain("<mark>秘钥</mark>");
    expect(countText()).toBe("显示 1 / 共 2 条");
  });

  it("列表视图：正文命中行显示 snippet（<mark>）；默认打开尊重搜索", async () => {
    localStorage.setItem("lakex-local-notes-v3.quick-notes-view", "list");
    installDocs([
      { id: "q1", text: "购物清单", body: "<p>记得买面包</p>", createdAt: recent(1000), updatedAt: recent(1000) },
      { id: "q2", text: "牛奶计划", body: "<p>无关</p>", createdAt: recent(2000), updatedAt: recent(2000) },
    ]);
    api.searchQuickNotes.mockResolvedValue([{ id: "q1", snippet: "记得买<mark>面包</mark>" }]);
    renderWorkspace();
    await settle(40);
    click(buttonByLabel("搜索小记"));
    await settle(); // 列表视图 openSearch 先过保存闸（收住正在编辑的 q1）
    const input = inputByLabel("搜索小记")!;
    typeInto(input, "面包");
    await settle(270);
    await settle();
    expect(document.body.querySelectorAll(".quick-note-index-row")).toHaveLength(1);
    const row = card("q1")!;
    expect(row.className).toContain("quick-note-index-row");
    expect(row.querySelector<HTMLElement>(".quick-note-index-snippet")!.innerHTML).toBe("记得买<mark>面包</mark>");
    expect(countText()).toBe("显示 1 / 共 2 条");
    expect(document.body.querySelector(".quick-notes-detail .quick-note-editor-stub")?.getAttribute("data-body")).toBe("<p>记得买面包</p>");
  });

  it("超长查询（>500 字符）不发起正文 IPC：提示仅按标题/标签搜索，不误报正在搜索", async () => {
    installDocs([{ id: "q1", text: "正常小记", body: "<p>正文</p>", createdAt: recent(1000), updatedAt: recent(1000) }]);
    renderWorkspace();
    await settle();
    click(buttonByLabel("搜索小记"));
    const input = inputByLabel("搜索小记")!;
    typeInto(input, "长".repeat(501));
    await settle(270);
    await settle();
    expect(api.searchQuickNotes).not.toHaveBeenCalled();
    expect(document.body.querySelector(".quick-notes-search-status")!.textContent).toContain("关键词过长，已仅按标题/标签搜索");
    expect(document.body.querySelector(".ln-empty")!.textContent).toContain("未能找到相关小记");
  });
});
