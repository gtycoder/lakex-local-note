// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TagsWorkspace, type TagsWorkspaceProps } from "./TagsWorkspace";
import { TAG_STATE_STORAGE_KEY } from "./tagsWorkspaceState";
import { TAG_DIRECTORY_SORT_STORAGE_KEY } from "./tagsModel";
import type { NoteSummary, QuickNoteListSummary, QuickNoteTag } from "../../lib/types";

/**
 * 标签空间（P1）：目录、聚合列表、预览、元数据管理 + 261231 批准项 T1–T8。
 * - T1 计数口径（tab 用真实总数、摘要真实总数+当前显示、空态分型）
 * - T2 合并/改名撞名统一先确认（目录入口；管理弹窗在同目录 QuickNoteTagManager 测试）
 * - T3 目录搜索 + 临时排序（纯展示、设备本地、名称/关联数禁拖拽）
 * - T4 预览概览、↑↓ 联动、全部标签 chips 跳转、摘要前置标签名
 * - T5 多标签 AND/OR（⌘/Ctrl 点击、tagIds+mode 状态）
 * - T6 聚合行多选批量移除/添加标签
 * - T7 未使用筛选、批量删除/合并、⌥↑↓/菜单重排、恢复默认顺序
 * - T8 文档行按 docKind 图标 + 相对时间
 */
const tag = (id: string, name: string, createdAt = "2026-11-01T00:00:00.000Z"): QuickNoteTag => ({ id, name, createdAt, updatedAt: "2026-11-02T00:00:00.000Z" });
const note = (id: string, title: string, updatedAt: string, kind = "doc"): NoteSummary => ({ id, title, parentId: "nb1", sortOrder: 0, updatedAt, isConflict: false, kind } as NoteSummary);
const quick = (id: string, previewText: string, updatedAt: string, tagIds: string[]): QuickNoteListSummary => ({
  id, createdAt: updatedAt, updatedAt, previewText, imageCount: 0, contentHash: "h", syncState: "synced", isConflict: false, tagIds, tags: [], assetMimeTypes: [],
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // 行 ⋯ 菜单 / 排序菜单 / 标签选择器用定位测量 → jsdom 需要 ResizeObserver
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  // 小记预览（QuickNotePreview 内核兜底）需要 IntersectionObserver
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  // 状态持久化：每个用例从干净存储开始（否则上一个用例的选中会漏到下一个）
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

function props(overrides: Partial<TagsWorkspaceProps> = {}): TagsWorkspaceProps {
  return {
    active: true,
    tags: [tag("t1", "灵感"), tag("t2", "项目")],
    documentLinks: { n1: ["t1"], n2: ["t1", "t2"] },
    notes: [note("n1", "文档一", "2026-11-01T00:00:00.000Z"), note("n2", "文档二", "2026-11-05T00:00:00.000Z")],
    quickNotes: [quick("q1", "小记一", "2026-11-03T00:00:00.000Z", ["t1"])],
    available: true,
    onReload: vi.fn(async () => {}),
    onCreateTag: vi.fn(async (name: string) => "t_new_" + name),
    onRenameTag: vi.fn(async () => {}),
    onMergeTag: vi.fn(async () => {}),
    onDeleteTag: vi.fn(async () => {}),
    onReorderTags: vi.fn(async () => {}),
    onOpenDocument: vi.fn(),
    onOpenQuickNote: vi.fn(),
    onLoadPreview: vi.fn(async () => "<p>正文</p>"),
    onRemoveTagFromItem: vi.fn(async () => {}),
    onAddTagToItem: vi.fn(async () => {}),
    onNotify: vi.fn(),
    onResetTagOrder: vi.fn(async () => {}),
    onError: vi.fn(),
    ...overrides,
  };
}
function render(overrides: Partial<TagsWorkspaceProps> = {}) {
  const merged = props(overrides);
  act(() => root.render(createElement(TagsWorkspace, merged)));
  return merged;
}
/** 重新挂载（模拟「离开标签空间再回来」）：换 root 而不是复用旧组件状态。 */
function remount(overrides: Partial<TagsWorkspaceProps> = {}) {
  act(() => root.unmount());
  root = createRoot(host);
  return render(overrides);
}
const byText = (text: string): HTMLElement | undefined => [...document.body.querySelectorAll<HTMLElement>("button, h1, h3, p, span, strong")].find((el) => (el.textContent ?? "").includes(text));
const openRowMenu = (name: string) => act(() => byAria("标签操作 " + name).click());
const menuItem = (text: string): HTMLButtonElement => {
  const found = [...document.body.querySelectorAll<HTMLButtonElement>(".context-menu button")].find((btn) => (btn.textContent ?? "").includes(text));
  if (!found) throw new Error("菜单项不存在：" + text);
  return found;
};
const byAria = (label: string): HTMLButtonElement => {
  const found = document.body.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]');
  if (!found) throw new Error("找不到按钮：" + label);
  return found;
};
const dirRows = (): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>(".tags-dir__row")];
const dirNames = (): string[] => dirRows().map((row) => row.querySelector<HTMLElement>(".tags-dir__name")?.textContent ?? "");
const dirSelect = (name: string): HTMLButtonElement => {
  const found = [...document.body.querySelectorAll<HTMLButtonElement>(".tags-dir__select")].find((btn) => (btn.textContent ?? "").trim() === name);
  if (!found) throw new Error("找不到目录行：" + name);
  return found;
};
const aggRows = (): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>(".tags-aggregate__row")];
const aggTitles = (): string[] => aggRows().map((row) => row.querySelector<HTMLElement>(".tags-aggregate__row-title")?.textContent ?? "");
const aggRow = (title: string): HTMLElement => {
  const found = aggRows().find((row) => row.querySelector<HTMLElement>(".tags-aggregate__row-title")?.textContent === title);
  if (!found) throw new Error("找不到聚合行：" + title);
  return found;
};
const openAgg = (title: string) => act(() => aggRow(title).querySelector<HTMLButtonElement>(".tags-aggregate__open")!.click());
const previewTitle = (): string => document.querySelector<HTMLElement>(".tags-preview__title")?.textContent ?? "";
const overview = (): HTMLElement | null => document.querySelector<HTMLElement>(".tags-preview__overview");
const confirmDialog = (): HTMLElement => {
  const dialog = document.querySelector<HTMLElement>(".confirm-dialog");
  if (!dialog) throw new Error("确认框未打开");
  return dialog;
};
const confirmButton = (text: string): HTMLButtonElement => {
  const found = [...confirmDialog().querySelectorAll<HTMLButtonElement>("button")].find((btn) => (btn.textContent ?? "").trim() === text);
  if (!found) throw new Error("确认框按钮不存在：" + text);
  return found;
};
const setInput = (input: HTMLInputElement, value: string) => {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const pressKey = (target: EventTarget, init: KeyboardEventInit) => {
  act(() => { target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })); });
};

describe("TagsWorkspace（标签空间）", () => {
  it("左栏展示名称 + 关联数（文档+小记）；头部有 ＋新建/标签管理/刷新 按钮；⋯ 菜单固定可见", () => {
    render();
    expect(document.body.textContent).toContain("灵感");
    expect(document.body.textContent).toContain("项目");
    // 用户验收：条数（文2 记0）与更新时间都只在选中后于中栏摘要展示 ⇒ 左行文本里不出现
    const rowText = [...document.body.querySelectorAll(".tags-dir__row")].map((row) => row.textContent ?? "").join("|");
    expect(rowText).not.toMatch(/文\s*\d|记\s*\d/);
    expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    // 261224：标签空间也直接显示当前关联数（文档 + 小记），与标签管理弹窗同数。
    const rows = [...document.body.querySelectorAll<HTMLElement>(".tags-dir__row")];
    expect(rows.find((row) => row.textContent?.includes("灵感"))!.querySelector(".tags-dir__counts")!.textContent).toBe("(3)");
    expect(rows.find((row) => row.textContent?.includes("项目"))!.querySelector(".tags-dir__counts")!.textContent).toBe("(1)");
    // 头部三个 icon 按钮（顺序：＋ 在前、刷新在后）
    const headButtons = [...document.body.querySelectorAll(".tags-dir__head button")].map((btn) => btn.getAttribute("aria-label"));
    expect(headButtons).toContain("新建标签");
    expect(headButtons).toContain("刷新标签");
    expect(headButtons).toContain("标签管理");
    expect(headButtons.indexOf("新建标签")).toBeLessThan(headButtons.indexOf("刷新标签"));
    // 行操作入口 = 固定可见的 ⋯ 菜单
    expect(byAria("标签操作 灵感").getAttribute("aria-haspopup")).toBe("menu");
    expect(byAria("标签操作 灵感").getAttribute("aria-expanded")).toBe("false");
    expect(document.body.textContent).toContain("从左侧选择一个标签");
  });

  it("三栏可拖：两条 SplitHandle（目录/预览）+ 默认宽度 aria-valuenow", () => {
    render();
    const handles = [...document.body.querySelectorAll<HTMLElement>('[role="separator"]')];
    const labels = handles.map((el) => el.getAttribute("aria-label"));
    expect(labels).toEqual(expect.arrayContaining(["调整标签目录宽度", "调整标签预览宽度"]));
    const dirHandle = document.body.querySelector<HTMLElement>('[role="separator"][aria-label="调整标签目录宽度"]')!;
    const previewHandle = document.body.querySelector<HTMLElement>('[role="separator"][aria-label="调整标签预览宽度"]')!;
    expect(dirHandle).toBeTruthy();
    expect(previewHandle).toBeTruthy();
    expect(dirHandle.getAttribute("aria-valuenow")).toBe("260");
    expect(previewHandle.getAttribute("aria-valuenow")).toBe("380");
    expect(dirHandle.getAttribute("tabindex")).toBe("0");
    // 键盘微调：← 收窄左栏 16px（接线到 onPreview/onCommit）
    act(() => { dirHandle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })); });
    expect(document.body.querySelector<HTMLElement>('[role="separator"][aria-label="调整标签目录宽度"]')!.getAttribute("aria-valuenow")).toBe("244");
  });

  it("鼠标拖拽左栏分隔条：pointerdown + window pointermove 改变宽度，pointerup 落盘", () => {
    render();
    const handle = document.body.querySelector<HTMLElement>('[role="separator"][aria-label="调整标签目录宽度"]')!;
    act(() => { handle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX: 0 })); });
    // 4px 死区：第一下越过门槛只重定起点，第二下才按位移改宽（SplitHandle 既有契约）
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 30 })); });
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 40 })); });
    expect(document.body.querySelector<HTMLElement>('[role="separator"][aria-label="调整标签目录宽度"]')!.getAttribute("aria-valuenow")).toBe("270");
    act(() => { window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 40 })); });
    expect(localStorage.getItem("lakex-local-notes-v3.tag-space-layout")).toContain('"dir":270');
  });

  it("右预览占满时左栏仍可向右拖：预览列让位，不做「拖不动」死端", () => {
    vi.stubGlobal("innerWidth", 1135);
    localStorage.setItem("lakex-local-notes-v3.tag-space-layout", JSON.stringify({ dir: 213, preview: 642 }));
    render();
    const handle = document.body.querySelector<HTMLElement>('[role="separator"][aria-label="调整标签目录宽度"]')!;
    const prev = document.body.querySelector<HTMLElement>('[role="separator"][aria-label="调整标签预览宽度"]')!;
    expect(handle.getAttribute("aria-valuenow")).toBe("213");
    expect(prev.getAttribute("aria-valuenow")).toBe("642");
    act(() => { handle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX: 0 })); });
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 10 })); });
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 20 })); });
    expect(document.body.querySelector<HTMLElement>('[role="separator"][aria-label="调整标签目录宽度"]')!.getAttribute("aria-valuenow")).toBe("223");
    expect(document.body.querySelector<HTMLElement>('[role="separator"][aria-label="调整标签预览宽度"]')!.getAttribute("aria-valuenow")).toBe("632");
    act(() => { window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 20 })); });
    expect(JSON.parse(localStorage.getItem("lakex-local-notes-v3.tag-space-layout")!)).toEqual({ dir: 223, preview: 632 });
  });

  it("头部刷新按钮触发 onReload；新建按钮展开内联输入", () => {
    const merged = render();
    act(() => byAria("刷新标签").click());
    expect(merged.onReload).toHaveBeenCalledTimes(1);
    act(() => byAria("新建标签").click());
    expect(document.body.querySelector('input[aria-label="新标签名称"]')).not.toBeNull();
  });

  it("选中标签后中栏说明：主文案（条数）+ 弱化时间（无「」/分号）", () => {
    render();
    act(() => dirSelect("灵感").click());
    const main = document.querySelector(".tags-aggregate__hint-main")!;
    const meta = document.querySelector(".tags-aggregate__hint-meta")!;
    expect(main.textContent).toContain("2 篇文档");
    expect(main.textContent).toContain("1 条小记");
    expect(meta.textContent).toContain("按更新时间倒序");
    expect(meta.textContent).toContain("更新于");
    const hint = document.querySelector(".tags-aggregate__hint")!.textContent ?? "";
    expect(hint).not.toContain("「");
    expect(hint).not.toContain("；");
  });

  it("聚合行「移除该标签」：调 onRemoveTagFromItem(当前条目, 当前标签) 并刷新（无二次确认）", async () => {
    const merged = render();
    act(() => dirSelect("灵感").click());
    await act(async () => {
      byAria("移除标签 灵感").click();
      await Promise.resolve();
    });
    expect(merged.onRemoveTagFromItem).toHaveBeenCalledWith(expect.objectContaining({ kind: "doc", id: "n2" }), "t1");
    expect(merged.onReload).toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已移除标签「灵感」");
  });

  it("预览头部也提供「移除该标签」（与行内同一动作）", async () => {
    const merged = render();
    act(() => dirSelect("灵感").click());
    await act(async () => { openAgg("文档二"); await Promise.resolve(); });
    const removeBtn = [...document.querySelectorAll<HTMLButtonElement>(".tags-preview__head button")].find((btn) => (btn.textContent ?? "") === "移除标签")!;
    expect(removeBtn).toBeTruthy();
    await act(async () => { removeBtn.click(); await Promise.resolve(); });
    expect(merged.onRemoveTagFromItem).toHaveBeenCalledWith(expect.objectContaining({ kind: "doc", id: "n2" }), "t1");
  });

  it("选中标签 ⇒ 文档分组 + 小记分组，各自按更新时间倒序", () => {
    render();
    act(() => dirSelect("灵感").click());
    expect(document.body.textContent).toContain("文档（2）");
    expect(document.body.textContent).toContain("小记（1）");
    // 文档按更新时间倒序：n2(11-05) 在 n1(11-01) 前
    expect(aggTitles().slice(0, 2)).toEqual(["文档二", "文档一"]);
  });

  it("切换「仅文档 / 仅小记」只影响分组显示", () => {
    render();
    act(() => dirSelect("灵感").click());
    act(() => byText("仅小记")!.click());
    expect(document.body.textContent).toContain("小记（1）");
    expect(document.body.textContent).not.toContain("文档（2）");
    act(() => byText("仅文档")!.click());
    expect(document.body.textContent).toContain("文档（2）");
    expect(document.body.textContent).not.toContain("小记（1）");
  });

  it("文档预览只显示少量信息（不读正文），点击卡片 = 打开文档", async () => {
    const merged = render();
    act(() => dirSelect("灵感").click());
    await act(async () => { openAgg("文档二"); await Promise.resolve(); });
    // 261106：不再内嵌整篇正文 ⇒ 不读正文、不出内核预览容器
    expect(merged.onLoadPreview).not.toHaveBeenCalled();
    expect(document.querySelector(".tags-preview__open-doc")).not.toBeNull();
    const card = document.querySelector<HTMLButtonElement>(".tags-preview__open-doc")!;
    expect(card.textContent).toContain("文档二");
    expect(card.textContent).toContain("更新于");
    expect(card.textContent).toContain("点击打开文档");
    act(() => card.click());
    expect(merged.onOpenDocument).toHaveBeenCalledWith("n2");
  });

  it("小记预览 = 卡片（限高）+ 展开/收起 + 编辑入口打开小记", async () => {
    const merged = render();
    act(() => dirSelect("灵感").click());
    await act(async () => { openAgg("小记一"); await Promise.resolve(); });
    expect(merged.onLoadPreview).toHaveBeenCalledWith(expect.objectContaining({ kind: "quickNote", id: "q1" }));
    const card = document.querySelector(".tags-preview__note-card")!;
    expect(card).not.toBeNull();
    expect(card.classList.contains("is-expanded")).toBe(false);
    expect(card.querySelector(".tags-preview__note-body")).not.toBeNull();
    const toggle = [...card.querySelectorAll<HTMLButtonElement>("button")].find((btn) => (btn.textContent ?? "") === "展开")!;
    act(() => toggle.click());
    expect(document.querySelector(".tags-preview__note-card")!.classList.contains("is-expanded")).toBe(true);
    const collapse = [...document.querySelectorAll<HTMLButtonElement>(".tags-preview__note-actions button")].find((btn) => (btn.textContent ?? "") === "收起")!;
    act(() => collapse.click());
    expect(document.querySelector(".tags-preview__note-card")!.classList.contains("is-expanded")).toBe(false);
    const edit = [...document.querySelectorAll<HTMLButtonElement>(".tags-preview__note-actions button")].find((btn) => (btn.textContent ?? "") === "编辑")!;
    act(() => edit.click());
    expect(merged.onOpenQuickNote).toHaveBeenCalledWith("q1");
  });

  it("删除标签：二次确认并说明会同时移除文档与小记上的该标签", async () => {
    const merged = render();
    openRowMenu("灵感");
    expect(byAria("标签操作 灵感").getAttribute("aria-expanded")).toBe("true");
    act(() => menuItem("删除").click());
    expect(document.body.textContent).toContain("会同时移除文档与小记上的该标签");
    await act(async () => {
      const confirmBtn = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((btn) => (btn.textContent ?? "").includes("删除标签") && !btn.hasAttribute("aria-label"));
      confirmBtn?.click();
      await Promise.resolve();
    });
    expect(merged.onDeleteTag).toHaveBeenCalledWith("t1");
    expect(merged.onNotify).toHaveBeenCalledWith("已删除标签「灵感」");
  });

  it("合并：选目标后先弹确认（源/目标/影响/不可撤销），确认才调 onMergeTag；取消不写", async () => {
    const merged = render();
    openRowMenu("灵感");
    act(() => menuItem("合并到…").click());
    const dialog = document.querySelector(".tags-merge-dialog")!;
    expect(dialog.textContent).toContain("把「灵感」合并到");
    const targetButton = [...dialog.querySelectorAll<HTMLButtonElement>(".ln-row")].find((btn) => (btn.textContent ?? "").includes("项目"))!;
    await act(async () => { targetButton.click(); await Promise.resolve(); });
    // 先确认：源、目标、影响面（2 篇文档、1 条小记）、不可撤销
    const confirmText = confirmDialog().textContent ?? "";
    expect(confirmText).toContain("把「灵感」合并到「项目」？");
    expect(confirmText).toContain("2 篇文档、1 条小记");
    expect(confirmText).toContain("源标签「灵感」消失");
    expect(confirmText).toContain("不可撤销");
    expect(merged.onMergeTag).not.toHaveBeenCalled();
    await act(async () => { confirmButton("合并").click(); await Promise.resolve(); });
    expect(merged.onMergeTag).toHaveBeenCalledWith("t1", "t2");
    expect(merged.onReload).toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已把「灵感」合并到「项目」");
  });

  it("合并：确认框点取消 ⇒ 不调 onMergeTag、不刷新", async () => {
    const merged = render();
    openRowMenu("灵感");
    act(() => menuItem("合并到…").click());
    const targetButton = [...document.querySelectorAll<HTMLButtonElement>(".tags-merge-dialog .ln-row")].find((btn) => (btn.textContent ?? "").includes("项目"))!;
    await act(async () => { targetButton.click(); await Promise.resolve(); });
    await act(async () => { confirmButton("取消").click(); await Promise.resolve(); });
    expect(merged.onMergeTag).not.toHaveBeenCalled();
    expect(merged.onReload).not.toHaveBeenCalled();
  });

  it("目录只剩一个标签时：⋯ 菜单里的「合并到…」禁用", () => {
    render({ tags: [tag("t1", "唯一")] });
    openRowMenu("唯一");
    expect(menuItem("合并到…").disabled).toBe(true);
  });

  it("行主区 = kit 的 .ln-row__main--row（261110 第二批）：父行仍负责 hover/选中", () => {
    render();
    const rowMain = document.body.querySelector<HTMLButtonElement>(".tags-dir__row .tags-dir__select")!;
    expect(rowMain).not.toBeNull();
    expect(rowMain.className).toContain("ln-row__main");
    expect(rowMain.className).toContain("ln-row__main--row");
    act(() => dirSelect("灵感").click());
    const aggregateMain = document.body.querySelector<HTMLButtonElement>(".tags-aggregate__row .tags-aggregate__open")!;
    expect(aggregateMain.className).toContain("ln-row__main");
    // 父行 = ln-row（选中态仍由父行 is-selected 提供）
    expect(document.body.querySelector(".tags-aggregate__row")!.className).toContain("ln-row");
    expect(document.querySelector(".tags-dir__row.is-selected")).not.toBeNull();
  });

  it("拖拽排序：把后一个拖到前一个之前 ⇒ onReorderTags；拖完切到手动展示（不改写默认排序外的状态）", async () => {
    const merged = render();
    const rows = dirRows();
    expect(rows).toHaveLength(2);
    // 必须分两次 act：drop 处理器读的是 dragstart 之后的状态（同一次 act 里还是旧闭包）。
    act(() => { rows[1]!.dispatchEvent(new Event("dragstart", { bubbles: true })); });
    await act(async () => { rows[0]!.dispatchEvent(new Event("drop", { bubbles: true })); await Promise.resolve(); });
    expect(merged.onReorderTags).toHaveBeenCalledWith(["t2", "t1"]);
    expect(localStorage.getItem(TAG_DIRECTORY_SORT_STORAGE_KEY)).toBe("manual");
  });

  it("空态：无标签 / 标签下无内容 / 数据层不可用 / 目录读取失败", () => {
    render({ tags: [], documentLinks: {} });
    expect(document.body.textContent).toContain("还没有标签");
    render();
    act(() => dirSelect("项目").click());
    // 项目：有 1 篇文档、0 条小记 ⇒ 切「仅小记」= 筛选空结果（真实总数仍为 1，T1）
    act(() => byText("仅小记")!.click());
    expect(document.body.textContent).toContain("当前筛选下没有小记");
    expect(document.body.textContent).toContain("查看全部内容");
    render({ available: false });
    expect(document.body.textContent).toContain("标签数据暂不可用");
    render({ dataError: "标签目录暂不可用：小记库降级" });
    expect(document.body.textContent).toContain("标签目录暂不可用");
  });

  it("新建标签：头部与空目录都有入口；点击出现弹窗输入", () => {
    render({ tags: [], documentLinks: {} });
    const buttons = [...document.body.querySelectorAll<HTMLButtonElement>('button[aria-label="新建标签"]')];
    expect(buttons.length).toBeGreaterThanOrEqual(2); // 头部 + 空目录 CTA
    expect(document.body.textContent).toContain("新建一个标签");
    act(() => buttons[0]!.click());
    // 261105 用户验收：新建标签 = 弹窗（不再是内联输入行）
    expect(document.body.querySelector(".name-prompt-dialog")).not.toBeNull();
    expect(document.body.textContent).toContain("新建标签");
    expect(document.body.querySelector('input[aria-label="新标签名称"]')).not.toBeNull();
    // 空名 ⇒ 「创建」禁用
    const createButton = [...document.body.querySelectorAll<HTMLButtonElement>(".name-prompt-dialog button")].find((btn) => (btn.textContent ?? "") === "创建")!;
    expect(createButton.disabled).toBe(true);
  });

  it("新建标签：Enter 调 onCreateTag → reload → 自动选中该标签", async () => {
    // 有状态宿主：onReload 后把新标签放进 props（模拟 App 的 tagSpace.reload）
    const created = tag("t_new", "新标签");
    const onCreateTag = vi.fn(async (_name: string) => created.id);
    const onReload = vi.fn(async () => {});
    function Host() {
      const [tags, setTags] = useState<QuickNoteTag[]>([tag("t1", "灵感")]);
      return createElement(TagsWorkspace, {
        ...props({ tags, onCreateTag, onReload }),
        onReload: async () => { const next = [created, tag("t1", "灵感")]; setTags(next); await onReload(); },
        onCreateTag: async (name: string) => { const id = await onCreateTag(name); return id; },
      });
    }
    act(() => root.render(createElement(Host)));
    act(() => document.body.querySelectorAll<HTMLButtonElement>('button[aria-label="新建标签"]')[0]!.click());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="新标签名称"]')!;
    setInput(input, "新标签");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    expect(onCreateTag).toHaveBeenCalledWith("新标签");
    expect(onReload).toHaveBeenCalled();
    // 创建后自动选中新标签（左栏出现 selected 行，中栏进入其聚合视图）
    expect(document.querySelector(".tags-dir__row.is-selected")?.textContent).toContain("新标签");
  });

  it("新建标签：Esc 取消（不调 onCreateTag，输入消失）", () => {
    const merged = render();
    act(() => document.body.querySelectorAll<HTMLButtonElement>('button[aria-label="新建标签"]')[0]!.click());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="新标签名称"]')!;
    act(() => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(merged.onCreateTag).not.toHaveBeenCalled();
    expect(document.body.querySelector('input[aria-label="新标签名称"]')).toBeNull();
  });

  it("行 ⋯ 菜单：开合、aria-expanded 跟随；动作齐全（重命名 / 合并到… / 上移 / 下移 / 删除）", () => {
    render();
    expect(byAria("标签操作 灵感").getAttribute("aria-expanded")).toBe("false");
    openRowMenu("灵感");
    expect(byAria("标签操作 灵感").getAttribute("aria-expanded")).toBe("true");
    expect(menuItem("重命名")).toBeTruthy();
    expect(menuItem("合并到…")).toBeTruthy();
    expect(menuItem("上移")).toBeTruthy();
    expect(menuItem("下移")).toBeTruthy();
    expect(menuItem("删除")).toBeTruthy();
    // 第一行上移禁用、第二行下移禁用
    expect(menuItem("上移").disabled).toBe(true);
    act(() => byAria("标签操作 灵感").click());
    expect(document.querySelector(".context-menu")).toBeNull();
    expect(byAria("标签操作 灵感").getAttribute("aria-expanded")).toBe("false");
  });

  it("行 ⋯ 菜单：重命名进入内联编辑，且打开即全选原名（261106）", () => {
    render();
    openRowMenu("灵感");
    act(() => menuItem("重命名").click());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="重命名标签 灵感"]');
    expect(input).not.toBeNull();
    // 全选覆盖整个名称：直接打字 = 整体替换（标签行内输入与目录弹窗同一条 InlineRenameInput 契约）
    expect(input!.value).toBe("灵感");
    expect(input!.selectionStart).toBe(0);
    expect(input!.selectionEnd).toBe(input!.value.length);
    // 进入编辑态后 ⋯ 让位给「保存名称」
    expect(byAria("保存名称")).toBeTruthy();
  });
});

describe("T1 计数口径：tab 用未过滤总数，摘要显示真实总数与当前显示，空态分型", () => {
  it("选中标签：tab「全部 n / 仅文档 a / 仅小记 b」= 真实总数；摘要「共 a 篇文档、b 条小记，当前显示 c 条」", () => {
    render();
    act(() => dirSelect("灵感").click());
    const tabs = [...document.querySelectorAll<HTMLButtonElement>(".tags-aggregate__tabs [role=tab]")];
    expect(tabs.map((tab) => tab.textContent)).toEqual(["全部3", "仅文档2", "仅小记1"]);
    expect(document.querySelector(".tags-aggregate__hint-tag")!.textContent).toBe("灵感");
    expect(document.querySelector(".tags-aggregate__hint-main")!.textContent).toBe("共 2 篇文档、1 条小记，当前显示 3 条");
    // 切「仅文档」：当前显示 2，真实总数与小记 tab 不变
    act(() => byText("仅文档")!.click());
    expect(document.querySelector(".tags-aggregate__hint-main")!.textContent).toBe("共 2 篇文档、1 条小记，当前显示 2 条");
    expect([...document.querySelectorAll<HTMLButtonElement>(".tags-aggregate__tabs [role=tab]")].map((tab) => tab.textContent))
      .toEqual(["全部3", "仅文档2", "仅小记1"]);
  });

  it("单类为空：项目只有文档 ⇒ 切「仅小记」显示筛选空态 + 清除入口，不误报「该标签下暂无内容」", () => {
    render();
    act(() => dirSelect("项目").click());
    expect(document.querySelector(".tags-aggregate__hint-main")!.textContent).toBe("共 1 篇文档、0 条小记，当前显示 1 条");
    act(() => byText("仅小记")!.click());
    expect(document.body.textContent).toContain("当前筛选下没有小记");
    expect(document.body.textContent).not.toContain("该标签下暂无内容");
    // 当前结果为空时不出现多选入口（无行可选）
    expect(document.querySelector(".tags-aggregate__select-toggle")).toBeNull();
    act(() => byText("查看全部内容")!.click());
    expect(aggTitles()).toEqual(["文档二"]);
    expect(document.querySelector(".tags-aggregate__hint-main")!.textContent).toBe("共 1 篇文档、0 条小记，当前显示 1 条");
  });

  it("全空：0 引用标签 ⇒ 真实总数 0，空态显示「该标签下暂无内容」", () => {
    render({ tags: [tag("t1", "灵感"), tag("t3", "空标签")] });
    act(() => dirSelect("空标签").click());
    expect([...document.querySelectorAll<HTMLButtonElement>(".tags-aggregate__tabs [role=tab]")].map((tab) => tab.textContent))
      .toEqual(["全部0", "仅文档0", "仅小记0"]);
    expect(document.querySelector(".tags-aggregate__hint-main")!.textContent).toBe("共 0 篇文档、0 条小记，当前显示 0 条");
    expect(document.body.textContent).toContain("该标签下暂无内容");
    // 概览也按真实总数给出空态，不自动读正文
    expect(overview()?.textContent).toContain("该标签下暂无内容");
  });
});

describe("T2 合并 / 改名撞名统一先确认（目录入口）", () => {
  it("行内改名撞名：先询问「合并到已有标签」或「换个名字」；取消保留编辑态、不写不改名", async () => {
    const merged = render();
    openRowMenu("灵感");
    act(() => menuItem("重命名").click());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="重命名标签 灵感"]')!;
    setInput(input, "项目");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    const dialog = confirmDialog();
    expect(dialog.textContent).toContain("已存在标签「项目」");
    expect(dialog.textContent).toContain("是否把「灵感」合并到已有标签「项目」？");
    expect(dialog.textContent).toContain("2 篇文档、1 条小记");
    expect(dialog.textContent).toContain("不可撤销");
    expect(confirmButton("换个名字")).toBeTruthy();
    expect(confirmButton("合并到已有标签")).toBeTruthy();
    expect(merged.onRenameTag).not.toHaveBeenCalled();
    expect(merged.onMergeTag).not.toHaveBeenCalled();
    // 取消 = 换个名字：保留编辑态与输入内容（绝不偷偷合并）
    await act(async () => { confirmButton("换个名字").click(); await Promise.resolve(); });
    const stillEditing = document.body.querySelector<HTMLInputElement>('input[aria-label="重命名标签 灵感"]');
    expect(stillEditing).not.toBeNull();
    expect(stillEditing!.value).toBe("项目");
    expect(merged.onMergeTag).not.toHaveBeenCalled();
    expect(merged.onRenameTag).not.toHaveBeenCalled();
    // 再次提交并确认 ⇒ 走合并路径（不是改名）
    await act(async () => { stillEditing!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    await act(async () => { confirmButton("合并到已有标签").click(); await Promise.resolve(); });
    expect(merged.onMergeTag).toHaveBeenCalledWith("t1", "t2");
    expect(merged.onRenameTag).not.toHaveBeenCalled();
    expect(merged.onReload).toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已把「灵感」合并到「项目」");
  });

  it("行内改名撞名按归一化比较（多空格/NFC 同口径），不撞名则正常改名并给轻提示", async () => {
    const merged = render({ tags: [tag("t1", "灵感"), tag("t2", "待读 清单")] });
    openRowMenu("灵感");
    act(() => menuItem("重命名").click());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="重命名标签 灵感"]')!;
    setInput(input, "  待读   清单  ");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    expect(confirmDialog().textContent).toContain("已存在标签「待读 清单」");
    await act(async () => { confirmButton("换个名字").click(); await Promise.resolve(); });
    setInput(input, "新灵感");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    expect(merged.onRenameTag).toHaveBeenCalledWith("t1", "新灵感");
    expect(merged.onMergeTag).not.toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已重命名标签为「新灵感」");
  });

  it("改名后端唯一性报错继续兜底（onError 可读提示），不弹确认", async () => {
    const merged = render({ onRenameTag: vi.fn(async () => { throw new Error("已存在同名标签“待读”，请改用合并"); }) });
    openRowMenu("灵感");
    act(() => menuItem("重命名").click());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="重命名标签 灵感"]')!;
    setInput(input, "待读");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    expect(document.querySelector(".confirm-dialog")).toBeNull();
    expect(merged.onError).toHaveBeenCalledWith(expect.stringContaining("已存在同名标签"));
  });
});

describe("T3 目录搜索 + 临时排序", () => {
  const sortFixture = () => ({
    tags: [
      tag("t1", "灵感", "2026-11-03T00:00:00.000Z"),
      tag("t2", "项目", "2026-11-02T00:00:00.000Z"),
      tag("t3", "笔记", "2026-11-01T00:00:00.000Z"),
    ],
    documentLinks: { n1: ["t1"], n2: ["t1", "t2"], n3: ["t1"], n4: ["t2"], n5: ["t3"], n6: ["t3"] },
    notes: [
      note("n1", "文档一", "2026-11-01T00:00:00.000Z"),
      note("n2", "文档二", "2026-11-05T00:00:00.000Z"),
      note("n3", "文档三", "2026-11-06T00:00:00.000Z"),
      note("n4", "文档四", "2026-11-07T00:00:00.000Z"),
      note("n5", "文档五", "2026-11-08T00:00:00.000Z"),
      note("n6", "文档六", "2026-11-09T00:00:00.000Z"),
    ],
  });
  it("默认排序 = 新的在前（createdAt DESC）；搜索按名称过滤并显示 n / N，可清除", () => {
    const merged = render(sortFixture());
    expect(dirNames()).toEqual(["灵感", "项目", "笔记"]);
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="搜索标签"]')!;
    setInput(input, "项");
    expect(dirNames()).toEqual(["项目"]);
    expect(document.querySelector(".tags-dir__search-count")!.textContent).toBe("1 / 3");
    act(() => byAria("清除搜索").click());
    expect(dirNames()).toEqual(["灵感", "项目", "笔记"]);
    expect(document.querySelector(".tags-dir__search-count")!.textContent).toBe("3 / 3");
    // 排序/搜索只作用于目录：不调写入通道
    expect(merged.onReorderTags).not.toHaveBeenCalled();
    expect(merged.onResetTagOrder).not.toHaveBeenCalled();
  });

  it("搜索无结果：提示 + 清除搜索；Esc 也能清除", () => {
    render(sortFixture());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="搜索标签"]')!;
    setInput(input, "不存在");
    expect(document.body.textContent).toContain("没有匹配的标签");
    expect(document.body.textContent).toContain("0 / 3");
    const rowsEmpty = document.body.querySelector(".tags-dir__empty .ln-btn") as HTMLButtonElement;
    expect(rowsEmpty.textContent).toContain("清除搜索");
    act(() => rowsEmpty.click());
    expect(dirNames()).toEqual(["灵感", "项目", "笔记"]);
    setInput(input, "zzz");
    pressKey(input, { key: "Escape" });
    expect(dirNames()).toEqual(["灵感", "项目", "笔记"]);
  });

  it("临时排序：新的在前 / 手动 / 名称 / 关联数降序；偏好写设备本地；不改聚合结果", async () => {
    const merged = render(sortFixture());
    act(() => dirSelect("灵感").click());
    const aggregateBefore = aggTitles();
    act(() => byAria("排序标签").click());
    act(() => menuItem("名称").click());
    // 名称 zh-CN：笔记(bi) < 灵感(ling) < 项目(xiang)
    expect(dirNames()).toEqual(["笔记", "灵感", "项目"]);
    expect(localStorage.getItem(TAG_DIRECTORY_SORT_STORAGE_KEY)).toBe("name");
    expect(aggTitles()).toEqual(aggregateBefore);
    // 名称排序时禁用拖拽并给提示
    expect(dirRows().every((row) => row.getAttribute("draggable") === "false")).toBe(true);
    expect(document.querySelector(".tags-dir__hint")!.textContent).toContain("按名称排序时拖拽");
    // 关联数降序：灵感 3 > 笔记 2 > 项目 2（同数按名称：笔记 < 项目）→ 灵感、笔记、项目
    act(() => byAria("排序标签").click());
    act(() => menuItem("关联数降序").click());
    expect(dirNames()).toEqual(["灵感", "笔记", "项目"]);
    expect(localStorage.getItem(TAG_DIRECTORY_SORT_STORAGE_KEY)).toBe("count");
    expect(document.querySelector(".tags-dir__hint")!.textContent).toContain("按关联数排序时拖拽");
    // 手动（拖拽后）= 传入目录顺序；可重新拖拽
    act(() => byAria("排序标签").click());
    act(() => menuItem("手动（拖拽后）").click());
    expect(dirNames()).toEqual(["灵感", "项目", "笔记"]);
    expect(localStorage.getItem(TAG_DIRECTORY_SORT_STORAGE_KEY)).toBe("manual");
    expect(dirRows().every((row) => row.getAttribute("draggable") === "true")).toBe(true);
    expect(document.querySelector(".tags-dir__hint")).toBeNull();
    // 全部只是展示视图：没有一次排序写入
    expect(merged.onReorderTags).not.toHaveBeenCalled();
    expect(merged.onResetTagOrder).not.toHaveBeenCalled();
  });

  it("名称/关联数排序下拖拽与 ⌥↑↓ 被禁用（不调 onReorderTags）", async () => {
    const merged = render(sortFixture());
    act(() => byAria("排序标签").click());
    act(() => menuItem("关联数降序").click());
    const row = dirRows()[0]!;
    const before = dirNames();
    act(() => { row.dispatchEvent(new Event("dragstart", { bubbles: true })); });
    await act(async () => { dirRows()[1]!.dispatchEvent(new Event("drop", { bubbles: true })); await Promise.resolve(); });
    expect(merged.onReorderTags).not.toHaveBeenCalled();
    expect(dirNames()).toEqual(before);
    const select = dirSelect("灵感");
    select.focus();
    pressKey(select, { key: "ArrowDown", altKey: true });
    await act(async () => { await Promise.resolve(); });
    expect(merged.onReorderTags).not.toHaveBeenCalled();
  });

  it("排序偏好设备本地：重新挂载保留所选排序", () => {
    localStorage.setItem(TAG_DIRECTORY_SORT_STORAGE_KEY, "name");
    remount(sortFixture());
    expect(dirNames()).toEqual(["笔记", "灵感", "项目"]);
    expect(document.querySelector(".tags-dir__hint")!.textContent).toContain("按名称排序时拖拽");
  });

  it("恢复默认顺序：先确认；接 onResetTagOrder 时清后端标记，不调用 onReorderTags", async () => {
    const merged = render({
      tags: [tag("t2", "项目", "2026-11-02T00:00:00.000Z"), tag("t1", "灵感", "2026-11-03T00:00:00.000Z")],
    });
    // 传入顺序（手动）与默认顺序（新的在前 = 灵感、项目）不同 ⇒ 可恢复
    act(() => byAria("排序标签").click());
    act(() => menuItem("恢复默认顺序").click());
    const dialog = confirmDialog();
    expect(dialog.textContent).toContain("恢复默认顺序？");
    expect(dialog.textContent).toContain("会清除本机的手动排序");
    await act(async () => { confirmButton("恢复默认").click(); await Promise.resolve(); });
    expect(merged.onResetTagOrder).toHaveBeenCalledTimes(1);
    expect(merged.onReorderTags).not.toHaveBeenCalled();
    expect(localStorage.getItem(TAG_DIRECTORY_SORT_STORAGE_KEY)).toBe("default");
    expect(merged.onReload).toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已恢复默认顺序");
  });

  it("恢复默认顺序：未接 onResetTagOrder 也绝不写 sort_order/manual_order（只清本机偏好、回到新的在前展示）", async () => {
    const merged = render({
      tags: [tag("t2", "项目", "2026-11-02T00:00:00.000Z"), tag("t1", "灵感", "2026-11-03T00:00:00.000Z")],
      onResetTagOrder: undefined,
    });
    act(() => byAria("排序标签").click());
    act(() => menuItem("恢复默认顺序").click());
    await act(async () => { confirmButton("恢复默认").click(); await Promise.resolve(); });
    expect(merged.onReorderTags).not.toHaveBeenCalled();
    expect(localStorage.getItem(TAG_DIRECTORY_SORT_STORAGE_KEY)).toBe("default");
    // 默认视图按 createdAt DESC 展示 ⇒ 新的在前（不依赖后端 sort_order）
    expect(dirNames()).toEqual(["灵感", "项目"]);
    expect(merged.onNotify).toHaveBeenCalledWith("已恢复默认顺序");
  });

  it("恢复默认顺序取消不写；无手动顺序时菜单项禁用", async () => {
    const merged = render({ tags: [tag("t1", "灵感", "2026-11-03T00:00:00.000Z"), tag("t2", "项目", "2026-11-02T00:00:00.000Z")] });
    act(() => byAria("排序标签").click());
    expect(menuItem("恢复默认顺序").disabled).toBe(true);
    act(() => menuItem("手动（拖拽后）").click());
    act(() => byAria("排序标签").click());
    act(() => menuItem("恢复默认顺序").click());
    await act(async () => { confirmButton("取消").click(); await Promise.resolve(); });
    expect(merged.onResetTagOrder).not.toHaveBeenCalled();
    expect(merged.onReorderTags).not.toHaveBeenCalled();
  });
});

describe("T4 预览概览 + 键盘联动 + 全部标签跳转", () => {
  it("未选中条目时右栏显示标签概览（标签名/真实计数/最近更新/最近 3 条可点项），不自动读正文", async () => {
    const merged = render();
    act(() => dirSelect("灵感").click());
    const panel = overview()!;
    expect(panel).not.toBeNull();
    expect(panel.textContent).toContain("标签概览");
    expect(panel.textContent).toContain("灵感");
    expect(panel.textContent).toContain("共 2 篇文档、1 条小记");
    expect(panel.textContent).toContain("最近更新");
    const recent = [...panel.querySelectorAll<HTMLButtonElement>(".tags-preview__overview-item")];
    // 合并文档+小记按更新时间倒序：文档二(11-05) → 小记一(11-03) → 文档一(11-01)
    expect(recent.map((btn) => btn.textContent)).toEqual(expect.arrayContaining([
      expect.stringContaining("文档二"),
      expect.stringContaining("小记一"),
      expect.stringContaining("文档一"),
    ]));
    expect(recent).toHaveLength(3);
    expect(merged.onLoadPreview).not.toHaveBeenCalled();
    // 点概览项 → 打开预览
    const quickItem = recent.find((btn) => (btn.textContent ?? "").includes("小记一"))!;
    await act(async () => { quickItem.click(); await Promise.resolve(); });
    expect(merged.onLoadPreview).toHaveBeenCalledWith(expect.objectContaining({ kind: "quickNote", id: "q1" }));
    expect(previewTitle()).toContain("小记一");
    expect(overview()).toBeNull();
  });

  it("打开预览后 ↑/↓ 跨文档/小记分组连续切换预览并聚焦行；关闭预览回到概览且焦点回到行", async () => {
    const merged = render();
    act(() => dirSelect("灵感").click());
    await act(async () => { openAgg("文档二"); await Promise.resolve(); });
    expect(previewTitle()).toBe("文档二");
    // ↓：文档二 → 文档一（组内）
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); await Promise.resolve(); });
    expect(previewTitle()).toBe("文档一");
    expect(document.activeElement?.closest(".tags-aggregate__row")?.querySelector(".tags-aggregate__row-title")?.textContent).toBe("文档一");
    // ↓：文档一 → 小记一（跨组）
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); await Promise.resolve(); });
    expect(previewTitle()).toBe("小记一");
    expect(merged.onLoadPreview).toHaveBeenCalledWith(expect.objectContaining({ id: "q1" }));
    // ↑：小记一 → 文档一
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })); await Promise.resolve(); });
    expect(previewTitle()).toBe("文档一");
    // ↑：文档一 → 文档二（回到首项）
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })); await Promise.resolve(); });
    expect(previewTitle()).toBe("文档二");
    // 在首项按 ↑ 不越界
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })); await Promise.resolve(); });
    expect(previewTitle()).toBe("文档二");
    // 关闭预览：回到概览，焦点返回刚预览的行
    act(() => byAria("关闭预览").click());
    expect(overview()).not.toBeNull();
    expect(document.querySelector(".tags-preview__title")).toBeNull();
    expect(document.activeElement?.closest(".tags-aggregate__row")?.querySelector(".tags-aggregate__row-title")?.textContent).toBe("文档二");
  });

  it("预览头显示该条目的全部标签 chips；点击 chip 跳转到对应标签并保留预览", async () => {
    render();
    act(() => dirSelect("灵感").click());
    await act(async () => { openAgg("文档二"); await Promise.resolve(); });
    const chips = [...document.querySelectorAll<HTMLButtonElement>(".tags-preview__tags button")];
    expect(chips.map((chip) => chip.textContent)).toEqual(["灵感", "项目"]);
    // 点「项目」：选中标签切到项目；文档二仍在项目下 ⇒ 预览保留
    await act(async () => { chips.find((chip) => chip.textContent === "项目")!.click(); await Promise.resolve(); });
    expect(document.querySelector(".tags-dir__row.is-selected")?.textContent).toContain("项目");
    expect(previewTitle()).toBe("文档二");
    expect([...document.querySelectorAll<HTMLButtonElement>(".tags-preview__tags button")].map((chip) => chip.textContent)).toEqual(["灵感", "项目"]);
    // 点「灵感」：切回灵感；仍保留预览
    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>(".tags-preview__tags button")].find((chip) => chip.textContent === "灵感")!.click();
      await Promise.resolve();
    });
    expect(document.querySelector(".tags-dir__row.is-selected")?.textContent).toContain("灵感");
    expect(previewTitle()).toBe("文档二");
    // 小记的 tags 也从 quickNotes 派生
    await act(async () => { openAgg("小记一"); await Promise.resolve(); });
    expect([...document.querySelectorAll<HTMLButtonElement>(".tags-preview__tags button")].map((chip) => chip.textContent)).toEqual(["灵感"]);
  });

  it("切标签 / 切类型回到概览（关闭当前预览）", async () => {
    render();
    act(() => dirSelect("灵感").click());
    await act(async () => { openAgg("文档二"); await Promise.resolve(); });
    expect(previewTitle()).toBe("文档二");
    act(() => dirSelect("项目").click());
    expect(document.querySelector(".tags-preview__title")).toBeNull();
    expect(overview()?.textContent).toContain("项目");
    await act(async () => { openAgg("文档二"); await Promise.resolve(); });
    expect(previewTitle()).toBe("文档二");
    act(() => byText("仅小记")!.click());
    expect(document.querySelector(".tags-preview__title")).toBeNull();
    expect(overview()).not.toBeNull();
    expect(aggTitles()).toEqual([]);
    expect(document.body.textContent).toContain("当前筛选下没有小记");
  });

  it("无选中标签时右栏是轻提示而不是空白/错误态", () => {
    render();
    expect(overview()).toBeNull();
    expect(document.querySelector(".tags-preview")!.textContent).toContain("从左侧选择一个标签");
  });

});

describe("T5 多标签 AND / OR 浏览", () => {
  const multiFixture = () => ({
    documentLinks: { n1: ["t1"], n2: ["t1", "t2"], n3: ["t2"] },
    notes: [
      note("n1", "只有灵感", "2026-11-01T00:00:00.000Z"),
      note("n2", "两者都有", "2026-11-02T00:00:00.000Z"),
      note("n3", "只有项目", "2026-11-03T00:00:00.000Z"),
    ],
    quickNotes: [quick("q1", "只有灵感", "2026-11-04T00:00:00.000Z", ["t1"])],
  });

  it("⌘/Ctrl 点击累加、再点取消；出现 chips + 同时满足/任一满足 + 清除；结果按组合重算", async () => {
    render(multiFixture());
    act(() => dirSelect("灵感").click());
    expect(document.querySelector(".tags-aggregate__multi")).toBeNull();
    act(() => dirSelect("项目").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
    expect(document.querySelectorAll(".tags-dir__row.is-selected")).toHaveLength(2);
    const multi = document.querySelector(".tags-aggregate__multi")!;
    expect(multi).not.toBeNull();
    expect([...multi.querySelectorAll(".tags-aggregate__multi-chip .ln-ellipsis")].map((el) => el.textContent)).toEqual(["灵感", "项目"]);
    // 默认「同时满足」：n2 同时带 t1+t2（q1 只有 t1 故不出现）
    expect(multi.querySelector('[aria-pressed="true"]')?.textContent).toBe("同时满足");
    expect(aggTitles()).toEqual(["两者都有"]);
    expect(document.querySelector(".tags-aggregate__hint-tag")!.textContent).toBe("灵感、项目");
    expect(document.querySelector(".tags-aggregate__hint-main")!.textContent).toBe("共 1 篇文档、0 条小记，当前显示 1 条");
    expect([...document.querySelectorAll<HTMLButtonElement>(".tags-aggregate__tabs [role=tab]")].map((tab) => tab.textContent)).toEqual(["全部1", "仅文档1", "仅小记0"]);
    // T4② 多标签下概览也按组合结果（标签名、匹配方式、真实计数）
    expect(overview()?.textContent).toContain("灵感、项目");
    expect(overview()?.textContent).toContain("标签概览（同时满足）");
    expect(overview()?.textContent).toContain("共 1 篇文档、0 条小记");
    // 切「任一满足」：n3,n2,n1 + q1
    act(() => multi.querySelector<HTMLButtonElement>('[aria-pressed="false"]')!.click());
    expect(aggTitles()).toEqual(["只有项目", "两者都有", "只有灵感", "只有灵感"]);
    expect(document.querySelector(".tags-aggregate__hint-main")!.textContent).toBe("共 3 篇文档、1 条小记，当前显示 4 条");
    expect(document.querySelector('.tags-aggregate__multi button[aria-pressed="true"]')?.textContent).toBe("任一满足");
    // aria-posinset/setsize 按组合结果重算
    const docSizes = [...document.querySelectorAll<HTMLLIElement>('.tags-aggregate__group[aria-label="文档"] li')].map((li) => li.getAttribute("aria-setsize"));
    expect(docSizes).toEqual(["3", "3", "3"]);
    // 再 Ctrl 点击已选的「灵感」⇒ 取消它，回到单标签现状（多选条消失）
    act(() => dirSelect("灵感").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
    expect(document.querySelector(".tags-aggregate__multi")).toBeNull();
    expect(document.querySelectorAll(".tags-dir__row.is-selected")).toHaveLength(1);
    expect(aggTitles()).toEqual(["只有项目", "两者都有"]);
  });

  it("chips 上 × 移除单个标签；「清除」清空选择回未选中态", () => {
    render(multiFixture());
    act(() => dirSelect("灵感").click());
    act(() => dirSelect("项目").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
    act(() => byAria("取消选择标签 灵感").click());
    expect(document.querySelector(".tags-aggregate__multi")).toBeNull();
    expect(document.querySelector(".tags-dir__row.is-selected")?.textContent).toContain("项目");
    // 再加回灵感并点清除
    act(() => dirSelect("灵感").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
    act(() => [...document.querySelectorAll<HTMLButtonElement>(".tags-aggregate__multi > button")].find((btn) => btn.textContent === "清除")!.click());
    expect(document.querySelectorAll(".tags-dir__row.is-selected")).toHaveLength(0);
    expect(document.querySelector(".tags-aggregate__multi")).toBeNull();
    expect(document.body.textContent).toContain("从左侧选择一个标签");
    expect(overview()).toBeNull();
  });

  it("T5 结果空态：AND 无交集给出明确空态，可一键改用「任一满足」", () => {
    render({
      documentLinks: { n1: ["t1"], n3: ["t2"] },
      notes: [note("n1", "只有灵感", "2026-11-01T00:00:00.000Z"), note("n3", "只有项目", "2026-11-03T00:00:00.000Z")],
      quickNotes: [],
    });
    act(() => dirSelect("灵感").click());
    act(() => dirSelect("项目").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
    expect(document.body.textContent).toContain("没有同时满足所选标签的内容");
    expect(aggTitles()).toEqual([]);
    act(() => byText("改用「任一满足」")!.click());
    expect(aggTitles()).toEqual(["只有项目", "只有灵感"]);
    expect(document.querySelector(".tags-aggregate__multi")).not.toBeNull();
  });

  it("多标签状态写回设备本地（tagIds + mode），重新挂载恢复", async () => {
    render(multiFixture());
    act(() => dirSelect("灵感").click());
    act(() => dirSelect("项目").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
    act(() => document.querySelector<HTMLButtonElement>('.tags-aggregate__multi-mode button[aria-pressed="false"]')!.click());
    const stored = JSON.parse(localStorage.getItem(TAG_STATE_STORAGE_KEY)!);
    expect(stored).toMatchObject({ tagIds: ["t1", "t2"], mode: "or", filter: "all" });
    remount(multiFixture());
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelectorAll(".tags-dir__row.is-selected")).toHaveLength(2);
    expect(document.querySelector('.tags-aggregate__multi [aria-pressed="true"]')?.textContent).toBe("任一满足");
    expect(aggTitles()).toEqual(["只有项目", "两者都有", "只有灵感", "只有灵感"]);
  });

  it("旧状态（只有 tagId）向后兼容：恢复为单标签选中", async () => {
    localStorage.setItem(TAG_STATE_STORAGE_KEY, JSON.stringify({ tagId: "t2", filter: "all", preview: null, scrollTop: 0 }));
    remount(multiFixture());
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".tags-dir__row.is-selected")?.textContent).toContain("项目");
    expect(document.querySelector(".tags-aggregate__multi")).toBeNull();
  });
});

describe("T6 聚合行多选与批量标签", () => {
  it("选择模式：行勾选 / 全选当前结果 / 批量移除当前标签（复用 onRemoveTagFromItem）+ 轻提示", async () => {
    const merged = render();
    act(() => dirSelect("灵感").click());
    // 进入选择模式
    act(() => byText("选择")!.closest("button")!.click());
    const batch = document.querySelector(".tags-aggregate__batch")!;
    expect(batch).not.toBeNull();
    expect(document.querySelectorAll(".tags-aggregate__check")).toHaveLength(3);
    // 行悬停移除按钮在选择模式下隐藏
    expect(document.querySelectorAll(".tags-aggregate__remove")).toHaveLength(0);
    // 点行主区 = 勾选（不切预览）
    act(() => aggRow("文档二").querySelector<HTMLButtonElement>(".tags-aggregate__open")!.click());
    expect(aggRow("文档二").querySelector(".tags-aggregate__check")!.getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector(".tags-preview__title")).toBeNull();
    expect(batch.textContent).toContain("已选 1 项");
    // 全选当前结果（docs n2,n1 + quick q1）
    act(() => byAria("全选当前结果").click());
    expect(batch.textContent).toContain("已选 3 项");
    expect(byAria("全选当前结果").getAttribute("aria-checked")).toBe("true");
    // 批量移除当前标签（可逆、无确认）
    await act(async () => {
      [...batch.querySelectorAll<HTMLButtonElement>("button")].find((btn) => (btn.textContent ?? "").includes("移除当前标签"))!.click();
      await Promise.resolve();
    });
    expect(merged.onRemoveTagFromItem).toHaveBeenCalledTimes(3);
    expect(merged.onRemoveTagFromItem).toHaveBeenCalledWith(expect.objectContaining({ kind: "doc", id: "n2" }), "t1");
    expect(merged.onRemoveTagFromItem).toHaveBeenCalledWith(expect.objectContaining({ kind: "doc", id: "n1" }), "t1");
    expect(merged.onRemoveTagFromItem).toHaveBeenCalledWith(expect.objectContaining({ kind: "quickNote", id: "q1" }), "t1");
    expect(merged.onReload).toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已从 3 条内容移除标签「灵感」");
    // 选中标签保留（仍选中灵感）。
    expect(document.querySelector(".tags-dir__row.is-selected")?.textContent).toContain("灵感");
  });

  it("选择模式：添加标签…复用统一标签选择器（onAddTagToItem）；成功后刷新并轻提示", async () => {
    const merged = render();
    act(() => dirSelect("灵感").click());
    act(() => byText("选择")!.closest("button")!.click());
    // 只选「文档一」（只带灵感；要添加的「项目」是未选态）
    act(() => aggRow("文档一").querySelector<HTMLButtonElement>(".tags-aggregate__check")!.click());
    const addButton = [...document.querySelectorAll<HTMLButtonElement>(".tags-aggregate__batch button")].find((btn) => (btn.textContent ?? "").includes("添加标签…"))!;
    await act(async () => { addButton.click(); await Promise.resolve(); });
    const picker = document.querySelector(".quick-note-tag-picker")!;
    expect(picker).not.toBeNull();
    expect(picker.textContent).toContain("选择标签");
    // 文档一已有 t1，所以勾选态=灵感；点「项目」应调用 onAddTagToItem（文档一缺它）
    const option = [...picker.querySelectorAll<HTMLButtonElement>(".quick-note-tag-picker__list button.ln-menu__item")].find((btn) => (btn.textContent ?? "").includes("项目"))!;
    await act(async () => { option.click(); await Promise.resolve(); });
    expect(merged.onAddTagToItem).toHaveBeenCalledWith(expect.objectContaining({ kind: "doc", id: "n1" }), "t2");
    expect(merged.onReload).toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已为 1 条内容添加标签「项目」");
    // 再点已勾选的「灵感」= 从所有已选条目取消该标签关系（复用 onRemoveTagFromItem）
    const selectedOption = [...picker.querySelectorAll<HTMLButtonElement>(".quick-note-tag-picker__list button.ln-menu__item")].find((btn) => (btn.textContent ?? "").includes("灵感"))!;
    await act(async () => { selectedOption.click(); await Promise.resolve(); });
    expect(merged.onRemoveTagFromItem).toHaveBeenCalledWith(expect.objectContaining({ kind: "doc", id: "n1" }), "t1");
    expect(merged.onNotify).toHaveBeenCalledWith("已从 1 条内容移除标签「灵感」");
  });

  it("未接 onAddTagToItem 时「添加标签…」禁用并说明；未进入选择模式时无批量条", () => {
    render({ onAddTagToItem: undefined });
    act(() => dirSelect("灵感").click());
    expect(document.querySelector(".tags-aggregate__batch")).toBeNull();
    act(() => byText("选择")!.closest("button")!.click());
    const addButton = [...document.querySelectorAll<HTMLButtonElement>(".tags-aggregate__batch button")].find((btn) => (btn.textContent ?? "").includes("添加标签…"))!;
    expect(addButton.disabled).toBe(true);
  });

  it("退出选择模式恢复行内移除按钮；切类型/切标签自动退出选择模式", () => {
    render();
    act(() => dirSelect("灵感").click());
    act(() => byText("选择")!.closest("button")!.click());
    expect(document.querySelector(".tags-aggregate__batch")).not.toBeNull();
    act(() => byText("完成")!.closest("button")!.click());
    expect(document.querySelector(".tags-aggregate__batch")).toBeNull();
    expect(document.querySelectorAll(".tags-aggregate__remove")).toHaveLength(3);
    // 再进入选择模式后切类型 ⇒ 退出
    act(() => byText("选择")!.closest("button")!.click());
    act(() => byText("仅文档")!.click());
    expect(document.querySelector(".tags-aggregate__batch")).toBeNull();
    expect(document.querySelector(".tags-aggregate__multi")).toBeNull();
  });

  it("多标签选择下批量条「移除所选标签」逐标签移除全部已选标签", async () => {
    const merged = render();
    act(() => dirSelect("灵感").click());
    act(() => dirSelect("项目").dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true })));
    // AND：只剩文档二；进入选择模式并全选
    act(() => byText("选择")!.closest("button")!.click());
    act(() => byAria("全选当前结果").click());
    const batch = document.querySelector(".tags-aggregate__batch")!;
    const removeButton = [...batch.querySelectorAll<HTMLButtonElement>("button")].find((btn) => (btn.textContent ?? "").includes("移除所选标签"))!;
    expect(removeButton).toBeTruthy();
    await act(async () => {
      removeButton.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(merged.onRemoveTagFromItem).toHaveBeenCalledWith(expect.objectContaining({ kind: "doc", id: "n2" }), "t1");
    expect(merged.onRemoveTagFromItem).toHaveBeenCalledWith(expect.objectContaining({ kind: "doc", id: "n2" }), "t2");
    expect(merged.onNotify).toHaveBeenCalledWith("已从 1 条内容移除 2 个标签");
  });
});

describe("T7 未使用标签整理 + 键盘重排 + 恢复默认顺序", () => {
  const unusedFixture = () => ({
    tags: [
      tag("t1", "灵感", "2026-11-03T00:00:00.000Z"),
      tag("t2", "项目", "2026-11-02T00:00:00.000Z"),
      tag("t3", "闲置", "2026-11-01T00:00:00.000Z"),
      tag("t4", "空二", "2026-10-31T00:00:00.000Z"),
    ],
    documentLinks: { n1: ["t1"], n2: ["t1", "t2"] },
  });

  it("默认显示全部标签（不自动隐藏/删除）；未使用筛选只显示 0 关联标签并显示数量", () => {
    render(unusedFixture());
    expect(dirNames()).toEqual(["灵感", "项目", "闲置", "空二"]);
    expect(document.querySelector(".tags-aggregate__unused-bar")).toBeNull();
    const unusedChip = [...document.querySelectorAll<HTMLButtonElement>(".tags-dir__filters .ln-chip")].find((chip) => (chip.textContent ?? "").includes("未使用"))!;
    expect(unusedChip.textContent).toContain("2");
    act(() => unusedChip.click());
    expect(dirNames()).toEqual(["闲置", "空二"]);
    expect(document.querySelector(".tags-dir__search-count")!.textContent).toBe("2 / 4");
    expect(document.querySelector(".tags-dir__unused-bar")!.textContent).toContain("未使用 2 个");
    // 再次点击关闭筛选，恢复全部
    act(() => [...document.querySelectorAll<HTMLButtonElement>(".tags-dir__filters .ln-chip")].find((chip) => (chip.textContent ?? "").includes("未使用"))!.click());
    expect(dirNames()).toEqual(["灵感", "项目", "闲置", "空二"]);
  });

  it("未使用筛选下批量删除：确认说明只移除标签，不删文档与小记；逐个调 onDeleteTag + 轻提示", async () => {
    const merged = render(unusedFixture());
    act(() => [...document.querySelectorAll<HTMLButtonElement>(".tags-dir__filters .ln-chip")].find((chip) => (chip.textContent ?? "").includes("未使用"))!.click());
    act(() => [...document.querySelectorAll<HTMLButtonElement>(".tags-dir__unused-bar button")].find((btn) => btn.textContent === "删除未使用")!.click());
    const dialog = confirmDialog();
    expect(dialog.textContent).toContain("删除 2 个未使用标签？");
    expect(dialog.textContent).toContain("只移除标签，不删文档与小记");
    await act(async () => { confirmButton("删除标签").click(); await Promise.resolve(); });
    expect(merged.onDeleteTag).toHaveBeenCalledWith("t3");
    expect(merged.onDeleteTag).toHaveBeenCalledWith("t4");
    expect(merged.onReload).toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已删除 2 个未使用标签");
  });

  it("没有未使用标签时：未使用筛选给空态 + 「显示全部标签」入口", () => {
    render();
    act(() => [...document.querySelectorAll<HTMLButtonElement>(".tags-dir__filters .ln-chip")].find((chip) => (chip.textContent ?? "").includes("未使用"))!.click());
    expect(dirNames()).toEqual([]);
    expect(document.body.textContent).toContain("没有未使用的标签");
    expect(document.querySelector(".tags-dir__unused-bar")).toBeNull();
    act(() => [...document.querySelectorAll<HTMLButtonElement>(".tags-dir__empty-actions button")].find((btn) => btn.textContent === "显示全部标签")!.click());
    expect(dirNames()).toEqual(["灵感", "项目"]);
  });

  it("未使用筛选下批量合并：选目标后先确认，再逐个 onMergeTag 到目标", async () => {
    const merged = render(unusedFixture());
    act(() => [...document.querySelectorAll<HTMLButtonElement>(".tags-dir__filters .ln-chip")].find((chip) => (chip.textContent ?? "").includes("未使用"))!.click());
    act(() => [...document.querySelectorAll<HTMLButtonElement>(".tags-dir__unused-bar button")].find((btn) => btn.textContent === "合并到…")!.click());
    const dialog = document.querySelector(".tags-merge-dialog")!;
    expect(dialog.textContent).toContain("把未使用的 2 个标签合并到");
    const target = [...dialog.querySelectorAll<HTMLButtonElement>(".ln-row")].find((btn) => (btn.textContent ?? "").includes("项目"))!;
    await act(async () => { target.click(); await Promise.resolve(); });
    const confirm = confirmDialog();
    expect(confirm.textContent).toContain("把 2 个未使用标签合并到「项目」？");
    expect(confirm.textContent).toContain("只移除标签，不删文档与小记");
    await act(async () => { confirmButton("合并").click(); await Promise.resolve(); });
    expect(merged.onMergeTag).toHaveBeenCalledWith("t3", "t2");
    expect(merged.onMergeTag).toHaveBeenCalledWith("t4", "t2");
    expect(merged.onNotify).toHaveBeenCalledWith("已把 2 个未使用标签合并到「项目」");
  });

  it("⌥↑↓ 键盘重排：与相邻行换位 → onReorderTags、切手动展示、焦点回到被移动行", async () => {
    const merged = render(unusedFixture());
    const select = dirSelect("灵感");
    select.focus();
    expect(document.activeElement).toBe(select);
    pressKey(select, { key: "ArrowDown", altKey: true });
    await act(async () => { await Promise.resolve(); });
    expect(merged.onReorderTags).toHaveBeenCalledWith(["t2", "t1", "t3", "t4"]);
    expect(localStorage.getItem(TAG_DIRECTORY_SORT_STORAGE_KEY)).toBe("manual");
    expect(document.activeElement?.textContent).toBe("灵感");
    // 边界：最后一行按 Alt+↓ 不再调用
    (merged.onReorderTags as ReturnType<typeof vi.fn>).mockClear();
    const last = dirSelect("空二");
    // 当前展示顺序已是手动 = 原 props 顺序（测试 mock 不更新 props）；用 props 中最后一行验证边界
    const rows = dirRows();
    const lastSelect = rows[rows.length - 1]!.querySelector<HTMLButtonElement>(".tags-dir__select")!;
    lastSelect.focus();
    pressKey(lastSelect, { key: "ArrowDown", altKey: true });
    await act(async () => { await Promise.resolve(); });
    expect(merged.onReorderTags).not.toHaveBeenCalled();
    expect(last.textContent).toBe("空二");
  });

  it("行 ⋯ 菜单上移/下移与键盘同一处理路径；首行上移/末行下移禁用", async () => {
    const merged = render(unusedFixture());
    openRowMenu("项目");
    expect(menuItem("上移").disabled).toBe(false);
    expect(menuItem("下移").disabled).toBe(false);
    await act(async () => { menuItem("上移").click(); await Promise.resolve(); });
    expect(merged.onReorderTags).toHaveBeenCalledWith(["t2", "t1", "t3", "t4"]);
    // 末行下移禁用
    openRowMenu("空二");
    expect(menuItem("下移").disabled).toBe(true);
    expect(menuItem("上移").disabled).toBe(false);
  });

  it("⌥↑↓ 在名称排序下停用（不调 onReorderTags）", async () => {
    const merged = render(unusedFixture());
    act(() => byAria("排序标签").click());
    act(() => menuItem("名称").click());
    const select = dirRows()[0]!.querySelector<HTMLButtonElement>(".tags-dir__select")!;
    select.focus();
    pressKey(select, { key: "ArrowDown", altKey: true });
    await act(async () => { await Promise.resolve(); });
    expect(merged.onReorderTags).not.toHaveBeenCalled();
  });
});

describe("T8 行内类型图标与相对时间", () => {
  it("文档行按 docKind 用对应图标（data-doc-kind），小记仍 StickyNote；时间用 今天/昨天/YYYY-MM-DD", async () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0, 0).toISOString();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 10, 0, 0).toISOString();
    const old = new Date(2020, 0, 2, 10, 0, 0).toISOString();
    render({
      tags: [tag("t1", "灵感")],
      documentLinks: { d1: ["t1"], d2: ["t1"], d3: ["t1"], d4: ["t1"], d5: ["t1"] },
      notes: [
        note("d1", "普通文档", today, "doc"),
        note("d2", "表格", yesterday, "usheet"),
        note("d3", "多维表", old, "bitable"),
        note("d4", "画板", old, "board"),
        note("d5", "手写板", old, "ink"),
      ],
      quickNotes: [quick("q1", "小记一", today, ["t1"])],
    });
    act(() => dirSelect("灵感").click());
    const rows = aggRows();
    expect(rows.map((row) => row.getAttribute("data-doc-kind"))).toEqual(["doc", "usheet", "bitable", "board", "ink", null]);
    const iconClasses = rows.map((row) => row.querySelector(".tags-aggregate__open svg")?.getAttribute("class") ?? "");
    // 不同 docKind 用不同图标；不再是统一 FileText
    expect(iconClasses[0]).not.toBe(iconClasses[1]);
    expect(iconClasses[1]).not.toBe(iconClasses[2]);
    expect(iconClasses[2]).not.toBe(iconClasses[3]);
    expect(iconClasses[3]).not.toBe(iconClasses[4]);
    expect(iconClasses[5]).toContain("sticky-note");
    // 相对时间：今天 / 昨天 / 跨年 YYYY-MM-DD
    const times = rows.map((row) => row.querySelector(".tags-aggregate__row-time")?.textContent);
    expect(times).toEqual(["今天", "昨天", "2020-01-02", "2020-01-02", "2020-01-02", "今天"]);
    // 行高与 aria-posinset 不变：行仍是 .ln-row；列表项仍带位置
    expect(rows[0]!.className).toContain("ln-row");
    const firstLi = document.querySelector<HTMLLIElement>('.tags-aggregate__group[aria-label="文档"] li')!;
    expect(firstLi.getAttribute("aria-posinset")).toBe("1");
    // 预览头仍走 DOC_KIND_LABELS 短标签（表格）
    await act(async () => { openAgg("表格"); await Promise.resolve(); });
    expect(document.querySelector(".tags-preview__kind")!.textContent).toBe("表格");
    expect(document.querySelector(".tags-preview__open-doc-kind")!.textContent).toBe("表格");
  });
});

/**
 * 261106 用户验收：标签空间记住上次状态（选中标签 / 聚合筛选 / 右栏预览 / 中栏滚动）。
 * 设备本地 localStorage；坏值/标签已删回默认；数据不可用时不写坏状态。
 */
describe("TagsWorkspace（记住上次状态）", () => {
  it("恢复选中标签 + 筛选 + 预览（离开再回来）", async () => {
    localStorage.setItem(TAG_STATE_STORAGE_KEY, JSON.stringify({
      tagId: "t1", filter: "quickNote", preview: { kind: "quickNote", id: "q1" }, scrollTop: 0,
    }));
    const merged = remount();
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".tags-dir__row.is-selected")?.textContent).toContain("灵感");
    const activeTab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) => tab.getAttribute("aria-selected") === "true");
    expect(activeTab?.textContent).toBe("仅小记1");
    expect(merged.onLoadPreview).toHaveBeenCalledWith(expect.objectContaining({ id: "q1" }));
    expect(document.querySelector(".tags-preview__note-card")).not.toBeNull();
  });

  it("选择/筛选/预览都写回设备本地（含滚动位置字段）", async () => {
    render();
    act(() => dirSelect("灵感").click());
    act(() => byText("仅文档")!.click());
    await act(async () => { openAgg("文档二"); await Promise.resolve(); });
    const stored = JSON.parse(localStorage.getItem(TAG_STATE_STORAGE_KEY) ?? "null");
    expect(stored).toMatchObject({ tagIds: ["t1"], mode: "and", filter: "doc", preview: { kind: "doc", id: "n2" } });
    expect(typeof stored.scrollTop).toBe("number");
  });

  it("坏存储 / 标签已被删除：回未选中态，不报错", () => {
    localStorage.setItem(TAG_STATE_STORAGE_KEY, "{坏 JSON");
    const merged = remount();
    expect(document.querySelector(".tags-dir__row.is-selected")).toBeNull();
    expect(document.body.textContent).toContain("从左侧选择一个标签");
    expect(merged.onError).not.toHaveBeenCalled();

    localStorage.setItem(TAG_STATE_STORAGE_KEY, JSON.stringify({
      tagId: "t_missing", filter: "all", preview: { kind: "doc", id: "n1" }, scrollTop: 120,
    }));
    remount();
    expect(document.querySelector(".tags-dir__row.is-selected")).toBeNull();
    expect(document.body.textContent).toContain("从左侧选择一个标签");
  });

  it("预览条目已不在该标签下 ⇒ 只清预览（回到标签概览），保留标签与筛选", async () => {
    localStorage.setItem(TAG_STATE_STORAGE_KEY, JSON.stringify({
      tagId: "t1", filter: "all", preview: { kind: "doc", id: "n999" }, scrollTop: 0,
    }));
    const merged = remount({ documentLinks: { n1: ["t1"] } });
    await act(async () => { await Promise.resolve(); });
    expect(document.querySelector(".tags-dir__row.is-selected")?.textContent).toContain("灵感");
    expect(document.querySelector(".tags-preview__open-doc")).toBeNull();
    expect(overview()?.textContent).toContain("灵感");
    expect(merged.onLoadPreview).not.toHaveBeenCalled();
  });

  it("数据不可用（降级）时不恢复也不覆盖存储", () => {
    const stored = JSON.stringify({ tagId: "t1", filter: "doc", preview: null, scrollTop: 0 });
    localStorage.setItem(TAG_STATE_STORAGE_KEY, stored);
    render({ available: false });
    expect(localStorage.getItem(TAG_STATE_STORAGE_KEY)).toBe(stored);
  });

  it("标签管理：标签空间头部入口弹出原标签管理弹窗，计数为文档+小记关联总数", async () => {
    render();
    await act(async () => { byAria("标签管理").click(); });
    const dlg = document.querySelector<HTMLDialogElement>("dialog.quick-note-tag-manager")!;
    expect(dlg).not.toBeNull();
    expect(dlg.textContent).toContain("标签管理");
    const rows = [...dlg.querySelectorAll<HTMLElement>(".quick-note-tag-manager__row")];
    expect(rows.find((row) => row.textContent?.includes("灵感"))!.textContent).toContain("(3)");
    expect(rows.find((row) => row.textContent?.includes("项目"))!.textContent).toContain("(1)");
  });
});
