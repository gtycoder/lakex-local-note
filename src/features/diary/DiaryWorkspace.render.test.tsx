// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiaryWorkspace, type DiaryWorkspaceProps } from "./DiaryWorkspace";
import { diaryEntryClock, diaryWeekdayLabel, formatDiaryDateKey, formatDiaryDayLabel } from "../../core/diary";
import type { TreeNode } from "../../lib/types";

/**
 * 日记空间（桌面）：261231 D1–D9。
 * - D1 写今天 = open 幂等（主按钮 onWriteToday），新建今天 = 「再写一篇」（onCreateEntry）。
 * - D2 空态去技术化、无第二个同义「写今天」。
 * - D3 今日卡（今天 + 日期 + 状态 + 主/次操作）。
 * - D4 条目行（日号 + 星期/今天 + 同日多篇时刻，完整日期在 title/aria，行尾 ⋯）。
 * - D5 日历选日期先识别已有条目（0 篇确认新建 / ≥1 篇当天面板）。
 * - D6 往年今日（同月同日、跨年、默认折叠、无匹配不占位）。
 * - D7 搜索入口 aria/title = 「搜索日记」。
 * - D9 月历点标记（共享 CalendarPanel hasDot）。
 * 本用例不挂内核：EditorTab 是 React.lazy，只在「没有活动日记标签」或 mock 过的阅读测试里跑。
 */
const today = formatDiaryDateKey();
const todayYear = today.slice(0, 4);
const todayMonth = today.slice(5, 7);
const todayDay = today.slice(8, 10);
const previousYear = String(Number(todayYear) - 1);
/** 与今天不同月的去年条目（不构成「往年今日」匹配）。 */
const otherMonth = todayMonth === "01" ? "02" : "01";
const otherDate = previousYear + "-" + otherMonth + "-15";
const otherWeekday = diaryWeekdayLabel(otherDate);
/** 往年今日年份：2 月 29 日取上一个闰年（4 年前），其余取去年。 */
const otdYears = today.endsWith("-02-29")
  ? [Number(todayYear) - 4, Number(todayYear) - 8]
  : [Number(todayYear) - 1, Number(todayYear) - 2];
const otdDate = otdYears[0] + "-" + todayMonth + "-" + todayDay;
const otdDateOlder = otdYears[1] + "-" + todayMonth + "-" + todayDay;

const node = (patch: Partial<TreeNode> & Pick<TreeNode, "id" | "parentId" | "nodeType" | "title">): TreeNode => ({
  workspaceId: "ws", noteFileId: null, sortOrder: 0,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", isConflict: false,
  ...patch,
});

interface EntryFixture { id: string; noteFileId?: string; createdAt?: string; updatedAt?: string }
interface OtdFixture extends EntryFixture { year?: number; dateKey?: string }
interface TreeOptions {
  today?: boolean;
  notebook?: boolean;
  todayEntries?: EntryFixture[];
  thisDay?: OtdFixture[];
}

/** 日记本 + 去年另一月一篇（oldDate）+ 今天可选 + 往年今日可选。 */
function tree(options: TreeOptions = {}): TreeNode[] {
  const { today: withToday = true, notebook: withNotebook = true, todayEntries = [], thisDay = [] } = options;
  const nodes: TreeNode[] = [node({ id: "nb-doc", parentId: null, nodeType: "notebook", title: "知识库" })];
  if (!withNotebook) return nodes;
  nodes.push(
    node({ id: "nb-diary", parentId: null, nodeType: "notebook", title: "日记", space: "diary" }),
    node({ id: "y-old", parentId: "nb-diary", nodeType: "group", title: previousYear }),
    node({ id: "m-old", parentId: "y-old", nodeType: "group", title: otherMonth }),
    node({ id: "e-old", parentId: "m-old", nodeType: "note", title: otherDate, noteFileId: "note-old" }),
  );
  if (withToday) {
    nodes.push(
      node({ id: "y-now", parentId: "nb-diary", nodeType: "group", title: todayYear }),
      node({ id: "m-now", parentId: "y-now", nodeType: "group", title: todayMonth }),
    );
    const list = todayEntries.length ? todayEntries : [{ id: "e-today", noteFileId: "note-today" }];
    list.forEach((entry, index) => {
      const createdAt = entry.createdAt ?? "2026-01-01T0" + index + ":00:00.000Z";
      nodes.push(node({
        id: entry.id, parentId: "m-now", nodeType: "note", title: today,
        noteFileId: entry.noteFileId ?? "note-today", createdAt, updatedAt: entry.updatedAt ?? createdAt,
      }));
    });
  }
  thisDay.forEach((entry, index) => {
    const year = entry.year ?? otdYears[0];
    const dateKey = entry.dateKey ?? year + "-" + todayMonth + "-" + todayDay;
    const yearId = nodes.find((item) => item.parentId === "nb-diary" && item.nodeType === "group" && item.title === String(year))?.id
      ?? "y-otd-" + year;
    if (!nodes.some((item) => item.id === yearId)) {
      nodes.push(node({ id: yearId, parentId: "nb-diary", nodeType: "group", title: String(year) }));
    }
    const monthId = "m-otd-" + year + "-" + dateKey.slice(5, 7) + "-" + index;
    const createdAt = entry.createdAt ?? dateKey + "T0" + index + ":00:00.000Z";
    nodes.push(
      node({ id: monthId, parentId: yearId, nodeType: "group", title: dateKey.slice(5, 7) }),
      node({
        id: entry.id, parentId: monthId, nodeType: "note", title: dateKey,
        noteFileId: entry.noteFileId ?? "note-" + entry.id, createdAt, updatedAt: entry.updatedAt ?? createdAt,
      }),
    );
  });
  return nodes;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // 本用例验的是自研 Select 的弹层（jsdom 的 CSS.supports 恒真，不钉住会走原生 select）。
  vi.stubGlobal("CSS", { supports: () => false });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

function props(overrides: Partial<DiaryWorkspaceProps> = {}): DiaryWorkspaceProps {
  return {
    active: true,
    treeNodes: tree(),
    activeNoteId: null,
    tabs: [],
    lockedNoteIds: new Set<string>(),
    tocEnabled: true,
    outlineEnhance: false,
    editorPrefs: { fontSize: 14 },
    onConvertEntry: vi.fn(),
    onConvertToQuickNote: vi.fn(),
    onDeleteEntry: vi.fn(),
    onRenameNotebook: vi.fn(async () => undefined),
    onSetNotebookIcon: vi.fn(async () => undefined),
    onCreateEntry: vi.fn(),
    onOpenEntry: vi.fn(),
    onWriteToday: vi.fn(),
    onOpenSearch: vi.fn(),
    onContentChange: vi.fn(),
    onEditorReady: vi.fn(),
    onReloadNote: vi.fn(),
    ...overrides,
  };
}
const render = (overrides: Partial<DiaryWorkspaceProps> = {}) => {
  const merged = props(overrides);
  act(() => root.render(createElement(DiaryWorkspace, merged)));
  return merged;
};
const byAria = (label: string) => document.body.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const allText = () => document.body.textContent ?? "";
const rowsByTitle = (title: string) => [...document.body.querySelectorAll<HTMLElement>(".diary-entry")].filter((el) => el.getAttribute("title") === title);
const rowByTitle = (title: string) => rowsByTitle(title)[0] ?? null;
const menuItems = () => [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].map((el) => (el.textContent ?? "").trim());
const menuItem = (label: string) => [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => (el.textContent ?? "").trim() === label);
const calendarTodayButton = () => [...document.body.querySelectorAll<HTMLButtonElement>(".ln-calendar__foot button")].find((el) => (el.textContent ?? "").trim() === "今天")!;

describe("日记空间（桌面）· 左栏与今日卡（D1/D3）", () => {
  it("左栏按 core 的年/月分组渲染；条目行只留日号 + 星期/今天，完整日期在 title/aria（D4）", () => {
    render({ treeNodes: tree() });
    const text = allText();
    expect(text).toContain(todayYear);
    expect(text).toContain(previousYear);
    expect(text).toContain(todayMonth + " 月");
    expect(text).toContain(otherMonth + " 月");
    const oldRow = rowByTitle(otherDate);
    expect(oldRow, "条目行应存在（title = 完整日期）").toBeTruthy();
    expect(oldRow!.getAttribute("title")).toBe(otherDate);
    expect(oldRow!.getAttribute("aria-label")).toContain(otherDate);
    expect(oldRow!.getAttribute("role")).toBe("treeitem");
    expect(oldRow!.textContent).toContain(otherDate.slice(8, 10));
    expect(oldRow!.textContent).toContain(otherWeekday);
    expect(oldRow!.textContent).not.toContain(otherDate);
    const todayRow = rowByTitle(today);
    expect(todayRow).toBeTruthy();
    expect(todayRow!.textContent).toContain("今天");
    expect(todayRow!.textContent).not.toContain(today);
  });

  it("今天已经写过 ⇒ 进入空间自动打开今天那篇（不建文档、不抢别的条目）", () => {
    const merged = render({ treeNodes: tree() });
    expect(merged.onOpenEntry).toHaveBeenCalledWith("note-today");
  });

  it("今日卡（D3）：今天 + 日期 + 已写篇数 + 主操作 open 幂等 + 再写一篇（新建）", () => {
    const onWriteToday = vi.fn();
    const onCreateEntry = vi.fn();
    render({ treeNodes: tree(), activeNoteId: "note-today", onWriteToday, onCreateEntry });
    const card = document.body.querySelector<HTMLElement>(".diary-today")!;
    expect(card).toBeTruthy();
    expect(card.textContent).toContain("今天");
    expect(card.textContent).toContain(formatDiaryDayLabel(today));
    expect(card.textContent).toContain("已写 1 篇，可继续写");
    expect(card.textContent).not.toContain("·");
    const write = byAria("继续写今天的日记")!;
    expect(write.textContent).toContain("继续写今天");
    act(() => write.click());
    expect(onWriteToday).toHaveBeenCalledWith(today);
    const more = byAria("再写一篇今天的日记")!;
    expect(more.textContent).toContain("再写一篇");
    act(() => more.click());
    expect(onCreateEntry).toHaveBeenCalledWith(today);
  });

  it("今天没写 ⇒ 今日卡主按钮「写今天」走 open（onWriteToday），不出现「再写一篇」", () => {
    const merged = render({ treeNodes: tree({ today: false }), onWriteToday: vi.fn() });
    const write = byAria("写今天的日记")!;
    expect(write.textContent).toContain("写今天");
    act(() => write.click());
    expect(merged.onWriteToday).toHaveBeenCalledWith(today);
    expect(byAria("再写一篇今天的日记")).toBeNull();
    const card = document.body.querySelector<HTMLElement>(".diary-today")!;
    expect(card.textContent).toContain("还没有写");
  });

  it("头部按钮顺序 = 搜索、日历、更多（日记本设置）；「写今天」不再在头部，改由今日卡承载", () => {
    render();
    const head = document.body.querySelector<HTMLElement>(".diary-dir__head");
    expect(head).toBeTruthy();
    const labels = [...head!.querySelectorAll<HTMLElement>("button")]
      .map((el) => el.getAttribute("aria-label") ?? "")
      .filter((label) => label === "搜索日记" || label === "选择日期" || label === "日记本设置");
    expect(labels).toEqual(["搜索日记", "选择日期", "日记本设置"]);
    expect(head!.querySelector(".diary-entry")).toBeNull();
    expect(document.body.querySelector(".diary-new")).toBeNull();
    const card = document.body.querySelector<HTMLElement>(".diary-today")!;
    expect(card).toBeTruthy();
    expect(card.closest(".diary-dir__head")).toBeNull();
    expect(card.textContent).toContain("写今天");
  });

  it("搜索入口（D7）：aria/title = 「搜索日记」，不再写全库范围；点击打开现有搜索面板", () => {
    const merged = render();
    const search = byAria("搜索日记");
    expect(search).toBeTruthy();
    expect(search!.getAttribute("title")).toBe("搜索日记");
    expect(allText()).not.toContain("全库范围");
    act(() => search!.click());
    expect(merged.onOpenSearch).toHaveBeenCalledTimes(1);
  });
});

describe("日记空间（桌面）· 空态（D2）", () => {
  it("空态去技术化：温和引导 + 今日一问 + 从日历选一天；不再放第二个同义「写今天」", () => {
    const merged = render({ treeNodes: tree({ today: false }) });
    expect(merged.onOpenEntry).not.toHaveBeenCalled();
    const empty = document.body.querySelector<HTMLElement>(".diary-empty")!;
    expect(empty).toBeTruthy();
    expect(empty.textContent).toContain("今天还没有写");
    expect(empty.textContent).toContain("记录今天的一件小事、一个念头，或一句总结。");
    expect(empty.textContent).toContain("今日一问：");
    expect(empty.textContent).not.toContain("日记按天一篇");
    expect(empty.textContent).not.toContain("标题就是日期");
    expect(empty.textContent).not.toContain("同一套存储");
    expect(empty.textContent).not.toContain("还没有日记本");
    // 今日卡已承担主 CTA：空态里不再放第二个「写今天」。
    const emptyButtons = [...empty.querySelectorAll<HTMLButtonElement>("button")];
    expect(emptyButtons.some((button) => (button.textContent ?? "").includes("写今天"))).toBe(false);
    const pickDay = emptyButtons.find((button) => (button.textContent ?? "").includes("从日历选一天"))!;
    expect(pickDay).toBeTruthy();
    act(() => pickDay.click());
    expect(document.body.querySelector(".ln-calendar"), "次级入口 = 应用内月历（选一天）").toBeTruthy();
  });

  it("没有日记本 ⇒ 仍显示「今天还没有写」，今日卡「写今天」可点（建本 + 建文档由主进程单事务负责）", () => {
    const merged = render({ treeNodes: tree({ today: false, notebook: false }), onWriteToday: vi.fn() });
    expect(allText()).toContain("今天还没有写");
    expect(allText()).not.toContain("同一套存储");
    const write = byAria("写今天的日记")!;
    expect(write).toBeTruthy();
    act(() => write.click());
    expect(merged.onWriteToday).toHaveBeenCalledWith(today);
  });
});

describe("日记空间（桌面）· 条目行与菜单（D4）", () => {
  it("点条目 = 打开该篇；点年 = 只折叠清单（不打开文档）", () => {
    const onOpenEntry = vi.fn();
    render({ treeNodes: tree(), onOpenEntry, activeNoteId: "note-today" });
    const entry = rowByTitle(otherDate)!;
    act(() => entry.click());
    expect(onOpenEntry).toHaveBeenCalledWith("note-old");

    const yearHead = [...document.body.querySelectorAll<HTMLElement>(".diary-year__head")]
      .find((el) => (el.textContent ?? "").trim().startsWith(previousYear));
    expect(yearHead).toBeTruthy();
    const callsBeforeCollapse = onOpenEntry.mock.calls.length;
    act(() => yearHead!.click());
    expect(rowByTitle(otherDate)).toBeNull();
    expect(onOpenEntry.mock.calls.length).toBe(callsBeforeCollapse);
  });

  it("同日多篇保留 HH:mm，单篇不显示时刻；行尾 ⋯ 打开同一菜单（打开 / 今天再写一篇 / 转文档 / 转小记 / 删除）", () => {
    const onCreateEntry = vi.fn();
    const onOpenEntry = vi.fn();
    const entries = [
      { id: "e-today-a", noteFileId: "note-today-a", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "e-today-b", noteFileId: "note-today-b", createdAt: "2026-01-01T02:00:00.000Z" },
    ];
    render({ treeNodes: tree({ todayEntries: entries }), activeNoteId: "note-today-b", onCreateEntry, onOpenEntry });
    const todayRows = rowsByTitle(today);
    expect(todayRows).toHaveLength(2);
    const times = [...document.body.querySelectorAll<HTMLElement>(".diary-entry__time")].map((el) => el.textContent ?? "");
    expect(times.sort()).toEqual([
      diaryEntryClock({ createdAt: entries[0].createdAt, updatedAt: entries[0].createdAt }),
      diaryEntryClock({ createdAt: entries[1].createdAt, updatedAt: entries[1].createdAt }),
    ].sort());
    const oldRow = rowByTitle(otherDate)!;
    expect(oldRow.querySelector(".diary-entry__time")).toBeNull();
    expect(oldRow.getAttribute("aria-selected")).toBe("false");
    expect(todayRows.find((row) => row.getAttribute("aria-selected") === "true")?.getAttribute("title")).toBe(today);
    expect(oldRow.tabIndex).toBe(0);

    // 行尾常驻 ⋯ 菜单
    const more = oldRow.querySelector<HTMLButtonElement>(".diary-entry__more")!;
    expect(more).toBeTruthy();
    expect(more.getAttribute("aria-label")).toBe("日记操作 " + otherDate);
    act(() => more.click());
    expect(menuItems()).toEqual(["打开", "今天再写一篇", "转为文档…", "转为小记", "删除"]);
    act(() => menuItem("今天再写一篇")!.click());
    expect(onCreateEntry).toHaveBeenCalledWith(today);
    expect(onOpenEntry).not.toHaveBeenCalledWith("note-old");

    act(() => more.click());
    act(() => menuItem("打开")!.click());
    expect(onOpenEntry).toHaveBeenCalledWith("note-old");
  });

  it("右键条目 →「转为文档…」：与 AI「生成文档」共用弹窗，只列笔记本（无分组/日记本），标题默认日期可改，确认交出 (条目, 笔记本, 标题)", () => {
    const onConvertEntry = vi.fn();
    render({ treeNodes: tree(), onConvertEntry, activeNoteId: "note-today" });
    const entry = rowByTitle(otherDate)!;
    expect(entry).toBeTruthy();
    act(() => {
      entry.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 20, clientY: 20 }));
    });

    const convert = menuItem("转为文档…");
    expect(convert).toBeTruthy();
    act(() => convert!.click());

    // 共享弹窗（不是目录树弹窗）：浮窗 + 两行表单，标题头 = 转为文档
    const dialog = document.body.querySelector<HTMLElement>(".floating-dialog.publish-doc");
    expect(dialog, "转为文档 = 与 AI 写作「生成文档」同一弹窗").toBeTruthy();
    expect(document.body.querySelector('[role="tree"][aria-label="目标位置"]')).toBeNull();
    expect(document.body.querySelector(".move-target-tree-dialog")).toBeNull();
    expect(document.body.querySelector(".ln-dialog__title")?.textContent).toBe("转为文档");

    // 候选只到知识库（笔记本）这一层：只有「知识库」，没有分组、没有日记本
    act(() => { dialog!.querySelector<HTMLButtonElement>('[aria-label="选择知识库"]')!.click(); });
    const options = [...document.querySelectorAll('[role="listbox"] [role="option"]')]
      .map((el) => (el.textContent ?? "").trim());
    expect(options).toEqual(["知识库"]);

    // 标题默认 = 日期键，可改
    const titleInput = dialog!.querySelector<HTMLInputElement>('[aria-label="文档标题"]')!;
    expect(titleInput.value).toBe(otherDate);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(titleInput, "去年总结");
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const confirm = [...dialog!.querySelectorAll<HTMLButtonElement>(".ln-dialog__actions button")]
      .find((el) => (el.textContent ?? "").trim() === "转为文档");
    expect(confirm, "确认按钮 = 转为文档，不是「移动到此处」").toBeTruthy();
    act(() => confirm!.click());
    expect(onConvertEntry).toHaveBeenCalledWith("e-old", "nb-doc", "去年总结");
  });

  it("右键「转为小记」：先二次确认，确认后把树节点 id 交给宿主", async () => {
    const onConvertToQuickNote = vi.fn();
    render({ treeNodes: tree(), onConvertToQuickNote, activeNoteId: "note-today" });
    const entry = rowByTitle(otherDate)!;
    expect(entry).toBeTruthy();
    act(() => { entry.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 10, clientY: 10 })); });
    const item = menuItem("转为小记");
    expect(item).toBeTruthy();
    act(() => item!.click());
    // 261113 用户裁决：转为小记 = 复制 + 原稿进回收站 ⇒ 菜单点击后先弹确认，确认才交给宿主。
    const confirmButton = [...document.body.querySelectorAll<HTMLButtonElement>(".confirm-dialog button")]
      .find((el) => (el.textContent ?? "").trim() === "转为小记");
    expect(confirmButton, "转为小记必须先二次确认").toBeTruthy();
    expect(onConvertToQuickNote).not.toHaveBeenCalled();
    await act(async () => { confirmButton!.click(); await Promise.resolve(); });
    expect(onConvertToQuickNote).toHaveBeenCalledWith("e-old");
  });
});

describe("日记空间（桌面）· 日历识别已有条目（D5/D9）", () => {
  it("月历给有日记的日期加中性点；选今天（已有条目）→ 列出当天条目 + 打开最新一篇 / 再写一篇", () => {
    const onOpenEntry = vi.fn();
    const onCreateEntry = vi.fn();
    render({ treeNodes: tree(), activeNoteId: "note-today", onOpenEntry, onCreateEntry });

    act(() => byAria("选择日期")!.click());
    const calendar = document.body.querySelector<HTMLElement>(".ln-calendar")!;
    expect(calendar).toBeTruthy();
    // 有日记的日期带点（今天），其它日期不打点（去年条目不在本月）
    const dots = calendar.querySelectorAll(".ln-calendar__day-dot");
    expect(dots).toHaveLength(1);
    const todayCell = [...calendar.querySelectorAll<HTMLButtonElement>(".ln-calendar__day")]
      .find((el) => (el.textContent ?? "").trim() === todayDay);
    expect(todayCell?.querySelector(".ln-calendar__day-dot")).toBeTruthy();

    act(() => calendarTodayButton().click());
    const panel = document.body.querySelector<HTMLElement>(".diary-day-panel");
    expect(panel, "≥1 篇 ⇒ 当天面板（不是新建确认）").toBeTruthy();
    expect(panel!.textContent).toContain(formatDiaryDayLabel(today));
    expect(panel!.textContent).toContain("打开最新一篇");
    expect(panel!.textContent).toContain("再写一篇");
    const entryRow = panel!.querySelector<HTMLButtonElement>(".diary-day-panel__item")!;
    expect(entryRow.getAttribute("aria-label")).toContain(today);
    act(() => entryRow.click());
    expect(onOpenEntry).toHaveBeenCalledWith("note-today");
    expect(onCreateEntry).not.toHaveBeenCalled();

    // 重新打开：选今天 →「再写一篇」= 显式新建今天（D1 的独立入口）
    act(() => byAria("选择日期")!.click());
    act(() => calendarTodayButton().click());
    const again = [...document.body.querySelectorAll<HTMLButtonElement>(".diary-day-panel button")]
      .find((el) => (el.textContent ?? "").trim() === "再写一篇")!;
    expect(again).toBeTruthy();
    act(() => again.click());
    expect(onCreateEntry).toHaveBeenCalledWith(today);
  });

  it("选日期 0 篇 ⇒ 保留原「新建」确认；按新建走 mode:new（onCreateEntry）", () => {
    const onCreateEntry = vi.fn();
    render({ treeNodes: tree({ today: false }), activeNoteId: null, onCreateEntry });
    act(() => byAria("选择日期")!.click());
    act(() => calendarTodayButton().click());
    const picker = document.body.querySelector<HTMLElement>(".diary-date-picker")!;
    expect(picker).toBeTruthy();
    expect(picker.querySelector(".diary-date-picker__value")?.textContent).toBe(today);
    expect(document.body.querySelector(".diary-day-panel")).toBeNull();
    const create = [...picker.querySelectorAll<HTMLButtonElement>("button")].find((el) => (el.textContent ?? "").trim() === "新建")!;
    expect(create).toBeTruthy();
    act(() => create.click());
    expect(onCreateEntry).toHaveBeenCalledWith(today);
  });

  it("点「选择日期」只走共享月历（不造第二套日期选择器）且 aria 不再写「新建日记」", () => {
    render();
    const calendarButton = byAria("选择日期")!;
    expect(calendarButton.getAttribute("title")).toBe("选择日期");
    expect(byAria("选择日期新建日记")).toBeNull();
    act(() => calendarButton.click());
    expect(document.body.querySelector(".ln-calendar")).toBeTruthy();
  });
});

describe("日记空间（桌面）· 往年今日（D6）", () => {
  it("无同月同日历史条目 ⇒ 不占位、不出现「往年今日」", () => {
    render({ treeNodes: tree({ today: false }) });
    expect(allText()).not.toContain("往年今日");
    expect(document.body.querySelector(".diary-otd")).toBeNull();
  });

  it("有匹配 ⇒ 默认折叠；展开按年份倒序列出年份 + 时刻，点击打开；不自动跳转", () => {
    const onOpenEntry = vi.fn();
    const onThisDayEntries = [
      { id: "e-otd-old", noteFileId: "note-otd-old", year: otdYears[1], createdAt: otdDateOlder + "T00:00:00.000Z" },
      { id: "e-otd-new", noteFileId: "note-otd-new", year: otdYears[0], createdAt: otdDate + "T02:00:00.000Z" },
    ];
    render({ treeNodes: tree({ today: false, thisDay: onThisDayEntries }), activeNoteId: null, onOpenEntry });
    const section = document.body.querySelector<HTMLElement>(".diary-otd")!;
    expect(section).toBeTruthy();
    expect(section.textContent).toContain("往年今日");
    expect(section.textContent).toContain("2 篇");
    expect(section.textContent).not.toContain("·");
    // 默认折叠、不自动打开
    expect(section.querySelectorAll(".diary-otd__item")).toHaveLength(0);
    expect(onOpenEntry).not.toHaveBeenCalled();

    const head = section.querySelector<HTMLButtonElement>(".diary-year__head")!;
    expect(head.getAttribute("aria-expanded")).toBe("false");
    act(() => head.click());
    expect(head.getAttribute("aria-expanded")).toBe("true");
    const items = [...section.querySelectorAll<HTMLButtonElement>(".diary-otd__item")];
    expect(items).toHaveLength(2);
    expect(items.map((el) => el.querySelector(".diary-otd__year")?.textContent)).toEqual([otdYears[0] + " 年", otdYears[1] + " 年"]);
    expect(items[0].textContent).toContain(diaryEntryClock({ createdAt: onThisDayEntries[1].createdAt, updatedAt: onThisDayEntries[1].createdAt }));
    expect(items[0].getAttribute("aria-label")).toContain(otdDate);
    act(() => items[0].click());
    expect(onOpenEntry).toHaveBeenCalledWith("note-otd-new");
  });
});

describe("日记空间（桌面）· 日记本设置与空态兜底", () => {
  it("日记本设置（261113）：页头 ⋯ → 只有「重命名 / 设置图标」，重命名走 onRenameNotebook", async () => {
    const onRenameNotebook = vi.fn(async () => undefined);
    render({ onRenameNotebook });
    const head = document.body.querySelector<HTMLElement>(".diary-dir__head");
    expect(head, "日记左栏头必须存在").toBeTruthy();
    const more = head!.querySelector<HTMLButtonElement>('button[aria-label="日记本设置"]');
    expect(more, "日记本改名/换图标入口 = 左栏头 ⋯（与 Android 日记页对称）").toBeTruthy();
    act(() => { more!.click(); });
    const items = menuItems();
    expect(items).toContain("重命名");
    expect(items).toContain("设置图标");
    expect(items).not.toContain("删除");
    const rename = menuItem("重命名")!;
    act(() => { rename.click(); });
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="日记本名称"]');
    expect(input, "重命名 = 既有「输入名字」弹窗（NamePromptDialog 原语）").toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input!, "我的日记");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const submit = [...document.body.querySelectorAll<HTMLButtonElement>(".name-prompt-dialog button")]
      .find((el) => (el.textContent ?? "").trim() === "重命名")!;
    expect(submit).toBeTruthy();
    await act(async () => { submit.click(); await Promise.resolve(); });
    expect(onRenameNotebook).toHaveBeenCalledWith("nb-diary", "我的日记");
  });

  it("日记本固定不可变（261112 用户裁决）：不提供重命名/换图标/排序入口，只读展示名字", () => {
    render({ treeNodes: tree() });
    expect(allText()).toContain("日记");
    expect(byAria("重命名日记本")).toBeNull();
    expect(byAria("更换日记本图标")).toBeNull();
    expect(document.body.querySelector('input[aria-label="日记本名称"]')).toBeNull();
    expect(document.body.querySelector(".diary-dir__icon")).toBeNull();
    const labels = [...document.body.querySelectorAll<HTMLElement>("button")]
      .map((el) => (el.getAttribute("aria-label") ?? "") + (el.textContent ?? ""));
    expect(labels.some((text) => text.includes("排序"))).toBe(false);
  });

  it("活动笔记是日记条目但标签还没打开 ⇒ 仍显示空态（不渲染无正文的编辑器）", () => {
    render({ activeNoteId: "note-today", tabs: [] });
    expect(allText()).toContain("今天还没有写");
  });

  it("树里没有 space=diary 的日记本（如同步回来的普通目录）⇒ 左栏年/月树立即清空，落到空态", () => {
    const merged = render({ treeNodes: tree() });
    expect(allText()).toContain(todayYear);
    expect(allText()).toContain(otherMonth + " 月");
    act(() => { root.render(createElement(DiaryWorkspace, { ...merged, treeNodes: tree({ today: false, notebook: false }) })); });
    expect(allText()).not.toContain(todayYear);
    expect(allText()).not.toContain(otherMonth + " 月");
    expect(allText()).toContain("今天还没有写");
  });
});
