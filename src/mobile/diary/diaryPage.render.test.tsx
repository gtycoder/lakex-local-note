// @vitest-environment jsdom
/**
 * 日记页（261109 v1）渲染判据：
 *  · 分组**只来自 core.diary.groupDiaryEntries**（组件里不重算）⇒ 年 → 月 两层标题与计数对得上；
 *  · 「写今天」= bridge.diaryOpenDate(今天, "open")（幂等 ensure 在 data 层）→ 进现有工作区（mode=editor）；
 *  · 右上角 ＋ = 今天新建（mode="new"）；连点只发一次请求；
 *  · 261231 D5：日历 = 选择日期（共享月历 + D9 打点）→ 点日期先识别当天已有条目：
 *    ≥1 篇展示当天面板（diaryEntriesOnDate 新→旧、显示时刻）＋ 打开最新一篇（openEntry）/ 再写一篇（mode="new"）；
 *    0 篇进新建确认（点「新建」才 mode="new"，不无提示写库）；都可返回日历；
 *  · 点条目 → 现有工作区（mode=viewer）；
 *  · 条目 ⋯ →「转为文档…」= **移动**到选中笔记本：调 bridge.moveTreeNodeOrdered，orderedIds =
 *    目标笔记本现有子节点排序 + 本条追加末尾（与 useTreeActions.moveTreeNode 的 inside 同口径）；
 *  · 目标列表只来自 core.diaryConvertTargets ⇒ **不含日记本、不含分组**；
 *  · **不打标**：页内没有任何标签入口。
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // 261110：日记「打开 / 新建」带 mode（"open" 幂等 / "new" 永远新建）。
  diaryOpenDate: vi.fn(async (_dateKey: string, _mode?: "open" | "new") => ({ noteId: "new-note", created: true, notebookId: "nb-diary", duplicates: [] as string[] })),
  getWorkspaceSnapshot: vi.fn(async (_notebookId: string) => ({ notebook: null, tree: [] as Array<{ id: string; parentId: string | null; sortOrder: number; title: string; kind: "group" | "note"; icon: null }> })),
  moveTreeNodeOrdered: vi.fn(async (_id: string, _parentId: string | null, _orderedIds: string[]) => ({})),
  // 261113 用户裁决：复制正文/媒体到小记（卡片零剥离），原日记软删进回收站（可恢复）。
  diaryToQuickNote: vi.fn(async (_noteId: string) => ({ quickNoteId: "qn-new", droppedKinds: [] as string[], carriedMediaCount: 1 })),
  confirmMobile: vi.fn(async (_options: { title: string; body?: string; confirmText?: string; danger?: boolean }) => true),
  renameTreeNode: vi.fn(async (_id: string, _title: string) => ({})),
  setNodeIcon: vi.fn(async (_id: string, _icon: string | null) => ({})),
  showToast: vi.fn(),
}));
vi.mock("../bridge", () => ({
  bridge: {
    diaryOpenDate: mocks.diaryOpenDate,
    getWorkspaceSnapshot: mocks.getWorkspaceSnapshot,
    moveTreeNodeOrdered: mocks.moveTreeNodeOrdered,
    diaryToQuickNote: mocks.diaryToQuickNote,
    renameTreeNode: mocks.renameTreeNode,
    setNodeIcon: mocks.setNodeIcon,
  },
}));
vi.mock("../ui/toastBus", () => ({ showToast: mocks.showToast }));
vi.mock("../ui/ConfirmDialog", () => ({ confirmMobile: mocks.confirmMobile }));

import type { TreeNode } from "../../lib/types";
import { formatDiaryDateKey, formatDiaryDayLabel } from "../../core/diary.js";
import { formatHm } from "../../core/dateFormat.js";
import { DiaryPage } from "./DiaryPage";

const T = "2025-12-31T09:00:00.000Z";
const node = (over: Partial<TreeNode> & { id: string; title: string }): TreeNode => ({
  workspaceId: "mobile", parentId: null, nodeType: "note", noteFileId: over.id, sortOrder: 0,
  createdAt: T, updatedAt: T, isConflict: false, icon: null, space: null, ...over,
});

const NODES: TreeNode[] = [
  node({ id: "nb-diary", title: "日记", nodeType: "notebook", noteFileId: null, space: "diary" }),
  node({ id: "y2025", title: "2025", nodeType: "group", parentId: "nb-diary", noteFileId: null }),
  node({ id: "m12", title: "12", nodeType: "group", parentId: "y2025", noteFileId: null }),
  node({ id: "d1231", title: "2025-12-31", parentId: "m12" }),
  node({ id: "d1230", title: "2025-12-30", parentId: "m12" }),
  // 同名但不在日记本里的文档：不进日记列表（判据按日记本子树/日期键）
  node({ id: "plain", title: "2025-12-29", parentId: null }),
  // 转为文档的目标笔记本（普通知识库）+ 它已有的子文档（orderedIds 的既有排序位）
  node({ id: "nb-work", title: "工作", nodeType: "notebook", noteFileId: null }),
  node({ id: "work-child", title: "周报", parentId: "nb-work" }),
];

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onOpenEntry = vi.fn();
const onOpenSearch = vi.fn();
const onChanged = vi.fn(async () => undefined);

const render = async (nodes: TreeNode[] = NODES): Promise<void> => {
  await act(async () => {
    root.render(createElement(DiaryPage, { nodes, onOpenEntry, onOpenSearch, onChanged }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
const text = (): string => host.textContent ?? "";
const button = (label: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find((el) => (el.getAttribute("aria-label") ?? "") === label);
/** SheetFooter 按钮没有 aria-label：按可见文案找（返回日历 / 再写一篇 / 新建 / 打开最新一篇）。 */
const sheetButton = (label: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll<HTMLButtonElement>(".mb-sheet__foot button")].find((el) => (el.textContent ?? "").trim() === label);
const calendarCell = (dateKey: string): HTMLButtonElement | undefined =>
  [...host.querySelectorAll<HTMLButtonElement>(".mb-calendar-day")].find((el) => el.getAttribute("aria-label") === dateKey);
const todayKey = formatDiaryDateKey();
/** 今天所在月里一个没有日记的日期（15/16 号避开今天；固定夹具 2025-12-30/31 也不会撞上）。 */
const emptyDateKey = todayKey.slice(0, 8) + (todayKey.slice(8, 10) === "15" ? "16" : "15");
/** 当前月内「今天」的多篇条目（挂在现有 m12 下即可被 diaryEntries 扫到；日期键以标题为准）。 */
const withTodayEntries = (entries: Array<{ id: string; createdAt: string }>): TreeNode[] => [
  ...NODES,
  ...entries.map((entry) => node({ id: entry.id, title: todayKey, parentId: "m12", createdAt: entry.createdAt, updatedAt: entry.createdAt })),
];
/** 点一下并让 effect/微任务跑完（弹层有位移动画，但不依赖动画结束）。 */
const click = async (el: Element): Promise<void> => {
  await act(async () => { (el as HTMLElement).click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  onOpenEntry.mockReset();
  onOpenSearch.mockReset();
  mocks.diaryOpenDate.mockClear();
  mocks.getWorkspaceSnapshot.mockClear();
  mocks.moveTreeNodeOrdered.mockClear();
  mocks.diaryToQuickNote.mockClear();
  mocks.diaryToQuickNote.mockResolvedValue({ quickNoteId: "qn-new", droppedKinds: [], carriedMediaCount: 1 });
  mocks.confirmMobile.mockClear();
  mocks.getWorkspaceSnapshot.mockResolvedValue({
    notebook: null,
    tree: [{ id: "work-child", parentId: "nb-work", sortOrder: 0, title: "周报", kind: "note", icon: null }],
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("日记页（移动端 v1）", () => {
  it("年/月分组来自 core.diary：年段带计数，月小节在年段内", async () => {
    await render();
    expect(text()).toContain("2025 年（2）");
    expect(text()).toContain("12 月");
    // 两条日记都在（日期标签来自日期键）
    expect(text()).toContain("12 月 31 日");
    expect(text()).toContain("12 月 30 日");
    // 不在日记本里的同名文档不进列表
    expect(text()).not.toContain("12 月 29 日");
  });

  it("「写今天」走 bridge.diaryOpenDate(今天, 'open') → 进现有工作区（editor），并刷新目录", async () => {
    await render();
    const write = [...host.querySelectorAll<HTMLButtonElement>("button")].find((el) => (el.textContent ?? "").includes("写今天"));
    expect(write).toBeTruthy();
    await act(async () => { write!.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mocks.diaryOpenDate).toHaveBeenCalledTimes(1);
    // 主按钮 = **幂等** open（当天已有就打开最新那篇），不是新建。
    expect(mocks.diaryOpenDate.mock.calls[0][1]).toBe("open");
    expect(onOpenEntry).toHaveBeenCalledWith({ noteId: "new-note", notebookId: "nb-diary", mode: "editor" });
    expect(onChanged).toHaveBeenCalled();
  });

  it("右上角 ＋ = 今天新建（mode='new'）→ 进工作区编辑态", async () => {
    await render();
    const plus = button("今天新建日记");
    expect(plus, "页头右上角必须有「＋ = 今天新建」").toBeTruthy();
    await act(async () => { plus!.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mocks.diaryOpenDate).toHaveBeenCalledTimes(1);
    expect(mocks.diaryOpenDate.mock.calls[0][1]).toBe("new");
    expect(onOpenEntry).toHaveBeenCalledWith({ noteId: "new-note", notebookId: "nb-diary", mode: "editor" });
  });

  it("D5/D9：日历入口 aria/title=「选择日期」；共享月历 42 格，有日记的日期打点（D9 保持）", async () => {
    // 今天所在月里已有日记（月历打开时定位到今天的月份）⇒ 该日应打点（hasDot 复用共享原语）。
    await render([...NODES, node({ id: "d-today", title: todayKey, parentId: "m12" })]);
    const calendar = button("选择日期");
    expect(calendar, "页头日历入口 aria-label = 选择日期（不再写按日期新建日记）").toBeTruthy();
    expect(calendar!.getAttribute("title")).toBe("选择日期");
    expect(button("按日期新建日记")).toBeUndefined();
    await click(calendar!);
    // 标题同步：按月历阶段的旧标题「按日期新建」→「选择日期」
    expect(host.querySelector(".mb-sheet__title")?.textContent).toBe("选择日期");
    // 共享月历原语：42 格（周一起始，来自 core.calendarMonthDays）
    const cells = [...host.querySelectorAll<HTMLButtonElement>(".mb-calendar-day")];
    expect(cells.length).toBe(42);
    // D9：有日记的日期打点（复用共享原语 hasDot）；没有日记的日期不打点
    const dotted = cells.filter((el) => el.querySelector(".mb-calendar-day__dot"));
    expect(dotted.map((el) => el.getAttribute("aria-label"))).toContain(todayKey);
    expect(calendarCell(emptyDateKey)?.querySelector(".mb-calendar-day__dot")).toBeNull();
    // 仅打开月历不写库、不新建
    expect(mocks.diaryOpenDate).not.toHaveBeenCalled();
  });

  it("D5 ≥1 篇：点有日记的日期先展示当天面板（diaryEntriesOnDate 新→旧、显示时刻），不直接写库；打开最新一篇复用 openEntry(viewer)", async () => {
    const entries = withTodayEntries([
      { id: "d-today-old", createdAt: "2026-01-01T01:00:00.000Z" },
      { id: "d-today-new", createdAt: "2026-01-01T03:00:00.000Z" },
    ]);
    await render(entries);
    await click(button("选择日期")!);
    const cell = calendarCell(todayKey)!;
    expect(cell.querySelector(".mb-calendar-day__dot")).toBeTruthy();
    await click(cell);
    // 选日期先识别已有条目：不写库、不新建，切换为当天面板
    expect(mocks.diaryOpenDate).not.toHaveBeenCalled();
    expect(host.querySelector(".mb-sheet__title")?.textContent).toBe(formatDiaryDayLabel(todayKey));
    const rows = [...host.querySelectorAll<HTMLButtonElement>(".mb-sheet .mb-list-item")];
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => /写于 \d{2}:\d{2}/.test(row.textContent ?? ""))).toBe(true);
    // 新→旧：03:00Z 那篇（d-today-new）排第一，01:00Z 那篇排第二
    const newestClock = formatHm(new Date("2026-01-01T03:00:00.000Z"));
    const olderClock = formatHm(new Date("2026-01-01T01:00:00.000Z"));
    expect(rows[0].textContent).toContain(newestClock);
    expect(rows[1].textContent).toContain(olderClock);
    // 「打开最新一篇」= 第一项 + openEntry 口径（viewer）
    const latest = sheetButton("打开最新一篇");
    expect(latest, "当天面板必须有「打开最新一篇」").toBeTruthy();
    await click(latest!);
    expect(mocks.diaryOpenDate).not.toHaveBeenCalled();
    expect(onOpenEntry).toHaveBeenCalledWith({ noteId: "d-today-new", notebookId: "nb-diary", mode: "viewer" });
    expect(host.querySelector(".mb-sheet")).toBeNull();
  });

  it("D5 当天面板：可返回日历；点某条条目 = 打开该篇（viewer）；「再写一篇」= 既有新建语义 mode:'new'", async () => {
    await render([...NODES, node({ id: "d-today", title: todayKey, parentId: "m12" })]);
    await click(button("选择日期")!);
    await click(calendarCell(todayKey)!);
    // 返回日历：面板不关闭、不写库，回到月历阶段
    expect(sheetButton("返回日历"), "当天面板必须可返回日历").toBeTruthy();
    await click(sheetButton("返回日历")!);
    expect(host.querySelector(".mb-calendar-grid")).toBeTruthy();
    expect(host.querySelector(".mb-sheet__title")?.textContent).toBe("选择日期");
    expect(host.querySelector(".mb-sheet .mb-list-item")).toBeNull();
    expect(mocks.diaryOpenDate).not.toHaveBeenCalled();
    // 再次进入当天面板：点条目行 = 打开该篇（openEntry viewer）
    await click(calendarCell(todayKey)!);
    const row = host.querySelector<HTMLButtonElement>(".mb-sheet .mb-list-item")!;
    expect(row).toBeTruthy();
    await click(row);
    expect(onOpenEntry).toHaveBeenCalledWith({ noteId: "d-today", notebookId: "nb-diary", mode: "viewer" });
    expect(mocks.diaryOpenDate).not.toHaveBeenCalled();
    expect(host.querySelector(".mb-sheet")).toBeNull();
    // 重新打开 → 当天面板 →「再写一篇」= 显式新建（mode:"new"）
    onOpenEntry.mockClear();
    await click(button("选择日期")!);
    await click(calendarCell(todayKey)!);
    expect(sheetButton("再写一篇"), "当天面板必须有「再写一篇」").toBeTruthy();
    await click(sheetButton("再写一篇")!);
    expect(mocks.diaryOpenDate).toHaveBeenCalledTimes(1);
    expect(mocks.diaryOpenDate).toHaveBeenCalledWith(todayKey, "new");
    expect(onOpenEntry).toHaveBeenCalledWith({ noteId: "new-note", notebookId: "nb-diary", mode: "editor" });
    expect(host.querySelector(".mb-sheet")).toBeNull();
  });

  it("D5 0 篇：点无日记日期 → 新建确认（不无提示写库）；可返回日历；点「新建」才走 mode:'new'", async () => {
    await render();
    await click(button("选择日期")!);
    const emptyCell = calendarCell(emptyDateKey)!;
    expect(emptyCell, "今天所在月里应能找到空日期格").toBeTruthy();
    expect(emptyCell.querySelector(".mb-calendar-day__dot")).toBeNull();
    await click(emptyCell);
    // 0 篇：先给新建确认，不直接写库
    expect(mocks.diaryOpenDate).not.toHaveBeenCalled();
    expect(host.querySelector(".mb-sheet__title")?.textContent).toBe(formatDiaryDayLabel(emptyDateKey));
    expect(host.querySelector(".mb-sheet .mb-empty")?.textContent).toContain("这一天还没有日记");
    expect(sheetButton("返回日历")).toBeTruthy();
    expect(sheetButton("新建")).toBeTruthy();
    // 返回日历：不写库、月历还在
    await click(sheetButton("返回日历")!);
    expect(host.querySelector(".mb-calendar-grid")).toBeTruthy();
    expect(host.querySelector(".mb-sheet__title")?.textContent).toBe("选择日期");
    expect(mocks.diaryOpenDate).not.toHaveBeenCalled();
    // 再选同一日期 → 点「新建」才写库（保留 mode:"new"）
    await click(calendarCell(emptyDateKey)!);
    await click(sheetButton("新建")!);
    expect(mocks.diaryOpenDate).toHaveBeenCalledTimes(1);
    expect(mocks.diaryOpenDate).toHaveBeenCalledWith(emptyDateKey, "new");
    expect(onOpenEntry).toHaveBeenCalledWith({ noteId: "new-note", notebookId: "nb-diary", mode: "editor" });
    expect(host.querySelector(".mb-sheet")).toBeNull();
  });

  it("连点防重：在途期间再点 ＋ 只发一次写请求（不会一天建出两篇）", async () => {
    await render();
    const plus = button("今天新建日记")!;
    let release: (value: { noteId: string; created: boolean; notebookId: string; duplicates: string[] }) => void = () => {};
    mocks.diaryOpenDate.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    await act(async () => {
      plus.click();
      plus.click();
      plus.click();
      await Promise.resolve();
    });
    expect(mocks.diaryOpenDate).toHaveBeenCalledTimes(1);
    await act(async () => {
      release({ noteId: "new-note", created: true, notebookId: "nb-diary", duplicates: [] });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(onOpenEntry).toHaveBeenCalledTimes(1);
  });

  it("点条目 → 现有工作区（viewer）；261217 顶部搜索入口已移除（搜索统一在设置根页）", async () => {
    await render();
    const row = button("打开 2025-12-31 的日记");
    expect(row).toBeTruthy();
    await act(async () => { row!.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(onOpenEntry).toHaveBeenCalledWith({ noteId: "d1231", notebookId: "nb-diary", mode: "viewer" });
    expect(button("搜索日记")).toBeFalsy();
    expect(onOpenSearch).not.toHaveBeenCalled();
  });

  it("v2 版式：玻璃页头 + 白卡分组（今日卡 / 年段都走 .mb-set-section 原语），不新造页面骨架", async () => {
    await render();
    expect(host.querySelector("header.mobile-page-head.mb-glass.mb-glass--bar"), "页头 = 玻璃条（与标签页同形）").toBeTruthy();
    const write = [...host.querySelectorAll<HTMLButtonElement>("button")].find((el) => (el.textContent ?? "").includes("写今天"))!;
    expect(write.closest(".mb-set-section"), "主按钮在白卡分组（今日卡）里，不再裸放在页面上").toBeTruthy();
    // 今日卡 1 + 年段 1 ⇒ 至少两张分组卡；年段标题仍是 .mb-set-section__title
    expect(host.querySelectorAll(".mb-set-section").length).toBeGreaterThanOrEqual(2);
    expect(host.querySelector(".mb-set-section__title")!.textContent).toContain("2025 年（2）");
  });

  it("同日多篇：行内显示时刻区分（docs/DIARY.md 决策 4）", async () => {
    const sameDay: TreeNode[] = [
      ...NODES,
      node({ id: "d1231b", title: "2025-12-31", parentId: "m12", createdAt: "2025-12-31T02:30:00.000Z", updatedAt: "2025-12-31T02:30:00.000Z" }),
    ];
    await render(sameDay);
    // 只数年段里的日记行：今日卡在每年 12-31 也会出现「12 月 31 日」，不能把今日卡算进来。
    const rows = [...host.querySelectorAll('.mb-set-section[aria-label="2025 年"] .mb-set-item__main')].map((el) => el.textContent ?? "");
    const sameDayRows = rows.filter((text) => text.includes("12 月 31 日"));
    expect(sameDayRows.length).toBe(2);
    // 同一日期两篇 ⇒ 靠行内时刻区分（不会出现两行一模一样的"更新于 …"）
    expect(new Set(sameDayRows).size).toBe(2);
    expect(sameDayRows.some((text) => /写于 \d{2}:\d{2}/.test(text))).toBe(true);
  });

  it("不打标：页内没有任何标签入口", async () => {
    await render();
    expect(text()).not.toContain("添加标签");
    const tagButtons = [...host.querySelectorAll("button")].filter((el) => (el.getAttribute("aria-label") ?? "").includes("标签"));
    expect(tagButtons).toEqual([]);
  });

  it("空态：没有日记时给一句引导（不做缺天提示）", async () => {
    await render([]);
    expect(text()).toContain("还没有日记");
    // 261113：没有日记本（还没写过）时不给「日记本设置」入口 —— 否则会打开一个空名字的重命名框。
    expect(button("日记本设置")).toBeUndefined();
  });

  it("条目 ⋯ →「转为文档…」→ 选笔记本 ⇒ bridge.moveTreeNodeOrdered(条目, 笔记本, 既有子节点 + 本条)", async () => {
    await render();
    const more = button("日记操作 2025-12-31");
    expect(more, "条目不只要有内容，还要有可点的操作入口").toBeTruthy();
    await click(more!);
    const convertItem = [...document.body.querySelectorAll<HTMLButtonElement>(".mb-menusheet__item")]
      .find((el) => (el.textContent ?? "").includes("转为文档"));
    expect(convertItem, "菜单里必须有「转为文档…」").toBeTruthy();
    await click(convertItem!);

    // 目标列表 = 普通笔记本（不含日记本）；选中「工作」并确认。
    const target = [...document.body.querySelectorAll<HTMLElement>(".mb-row")]
      .find((el) => (el.textContent ?? "").includes("工作"));
    expect(target, "目标列表应出现普通笔记本「工作」").toBeTruthy();
    await click(target!);
    // 转文档流程的文案 = 调用方传的 title/confirmLabel/description（不再显示「移动到…」）。
    expect(document.body.querySelector(".mb-sheet__title")?.textContent).toBe("转为文档");
    expect(document.body.textContent).toContain("选择目标笔记本");
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>(".mb-sheet__foot button")]
      .find((el) => (el.textContent ?? "").trim() === "转为文档");
    expect(confirm, "确认按钮 = 转为文档，不是「移动到此处」").toBeTruthy();
    await act(async () => { confirm!.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(mocks.getWorkspaceSnapshot).toHaveBeenCalledWith("nb-work");
    // orderedIds = 目标笔记本现有子节点排序（work-child）+ 本条追加末尾；只传 [id] 会被 assertOrderedChildren 拒绝。
    expect(mocks.moveTreeNodeOrdered).toHaveBeenCalledWith("d1231", "nb-work", ["work-child", "d1231"]);
    expect(mocks.showToast).toHaveBeenCalledWith("已转为文档：《工作》");
    expect(onChanged).toHaveBeenCalled();
  });

  it("目标列表不含日记本、不含分组（判据 = core.diaryConvertTargets）", async () => {
    await render();
    await click(button("日记操作 2025-12-30")!);
    const convertItem = [...document.body.querySelectorAll<HTMLButtonElement>(".mb-menusheet__item")]
      .find((el) => (el.textContent ?? "").includes("转为文档"));
    await click(convertItem!);
    const rows = [...document.body.querySelectorAll<HTMLElement>(".mb-row")].map((el) => (el.textContent ?? ""));
    expect(rows.some((row) => row.includes("工作"))).toBe(true);
    expect(rows.some((row) => row.includes("日记")), "日记本不能出现在目标列表").toBe(false);
    // 分组（2025 / 12）也不在目标里
    expect(rows.some((row) => row.includes("2025"))).toBe(false);
  });

  it("条目 ⋯ →「转为小记」：先确认（说明复制+原稿进回收站）⇒ bridge.diaryToQuickNote + 同源提示 + 刷新", async () => {
    await render();
    await click(button("日记操作 2025-12-31")!);
    const item = [...document.body.querySelectorAll<HTMLButtonElement>(".mb-menusheet__item")]
      .find((el) => (el.textContent ?? "").includes("转为小记"));
    expect(item, "菜单里必须有「转为小记」").toBeTruthy();
    await click(item!);
    expect(mocks.confirmMobile).toHaveBeenCalledTimes(1);
    const options = mocks.confirmMobile.mock.calls[0][0] as { title: string; body?: string; confirmText?: string };
    expect(options.title).toContain("转为小记");
    expect(options.body ?? "").toContain("复制");
    expect(options.body ?? "").toContain("回收站");
    expect(options.body ?? "").toContain("可恢复");
    expect(mocks.diaryToQuickNote).toHaveBeenCalledWith("d1231");
    expect(mocks.showToast).toHaveBeenCalledWith("已转为小记（含图片/附件）；日记已移入回收站，可恢复");
    expect(onChanged).toHaveBeenCalled();
  });

  it("「转为小记」零剥离：droppedKinds 恒空，提示不出现「未搬运」", async () => {
    mocks.diaryToQuickNote.mockResolvedValueOnce({ quickNoteId: "qn-x", droppedKinds: [], carriedMediaCount: 0 });
    await render();
    await click(button("日记操作 2025-12-30")!);
    const item = [...document.body.querySelectorAll<HTMLButtonElement>(".mb-menusheet__item")]
      .find((el) => (el.textContent ?? "").includes("转为小记"));
    await click(item!);
    const toast = mocks.showToast.mock.calls.at(-1)?.[0] as string;
    expect(toast).toContain("日记已移入回收站，可恢复");
    expect(toast).not.toContain("未搬运");
  });

  it("「转为小记」失败可见：错误 toast，且不刷新目录/不误报成功", async () => {
    mocks.diaryToQuickNote.mockRejectedValueOnce(new Error("磁盘已满"));
    await render();
    await click(button("日记操作 2025-12-31")!);
    const item = [...document.body.querySelectorAll<HTMLButtonElement>(".mb-menusheet__item")]
      .find((el) => (el.textContent ?? "").includes("转为小记"));
    await click(item!);
    expect(mocks.showToast).toHaveBeenCalledWith("转为小记失败：磁盘已满", { type: "error" });
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("日记本设置（261113 用户裁决）：页头 ⋯ 只给「重命名 / 设置图标」，重命名走 bridge.renameTreeNode(日记本)", async () => {
    await render();
    const more = button("日记本设置");
    expect(more, "日记本改名/换图标的唯一入口 = 页头 ⋯（其它位置都不显示日记本）").toBeTruthy();
    await click(more!);
    const rows = [...document.body.querySelectorAll<HTMLButtonElement>(".mb-list-item")].map((el) => (el.textContent ?? "").trim());
    expect(rows.some((text) => text.includes("重命名"))).toBe(true);
    expect(rows.some((text) => text.includes("设置图标"))).toBe(true);
    expect(rows.some((text) => text.includes("删除"))).toBe(false);

    const renameRow = [...document.body.querySelectorAll<HTMLButtonElement>(".mb-list-item")].find((el) => (el.textContent ?? "").includes("重命名"))!;
    await click(renameRow);
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>(".mb-sheet button")].find((el) => (el.textContent ?? "").trim() === "确定");
    expect(confirm, "重命名走既有 NameSheet").toBeTruthy();
    await click(confirm!);
    expect(mocks.renameTreeNode).toHaveBeenCalledWith("nb-diary", "日记");
    expect(onChanged).toHaveBeenCalled();
  });
});
