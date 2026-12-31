// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickNoteTagManager, type QuickNoteTagManagerTag } from "./QuickNoteTagManager";

/**
 * 标签管理弹窗（T2）：合并 / 改名撞名与标签空间目录**共用同一确认文案与处理路径**。
 * - 合并先确认（源/目标/影响面/不可撤销），取消不写；
 * - 改名撞名询问「合并到已有标签」或「换个名字」，取消保留编辑态；
 * - 删除复用统一确认；完成后给轻提示（onNotify）。
 */
const nativeMocks = {
  mergeQuickNoteTags: vi.fn(async () => []),
  updateQuickNoteTag: vi.fn(async () => ({})),
  deleteQuickNoteTag: vi.fn(async () => ({ updated: 0, failed: 0 })),
  reorderQuickNoteTags: vi.fn(async () => []),
};

const tags: QuickNoteTagManagerTag[] = [
  { id: "t1", name: "灵感", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-02T00:00:00.000Z", count: 3, docCount: 2, quickNoteCount: 1 },
  { id: "t2", name: "项目", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-02T00:00:00.000Z", count: 1, docCount: 1, quickNoteCount: 0 },
];

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // 原生桥：QuickNoteTagManager 的写操作走 native.*（window.lakeNative）
  (window as unknown as { lakeNative: typeof nativeMocks }).lakeNative = nativeMocks;
  for (const mock of Object.values(nativeMocks)) mock.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (window as unknown as { lakeNative?: unknown }).lakeNative;
  vi.unstubAllGlobals();
});

interface Props { open?: boolean; tags?: readonly QuickNoteTagManagerTag[]; }
function render(overrides: Props = {}) {
  const onClose = vi.fn();
  const onChanged = vi.fn(async () => {});
  const onError = vi.fn();
  const onNotify = vi.fn();
  act(() => root.render(createElement(QuickNoteTagManager, {
    open: overrides.open ?? true,
    tags: overrides.tags ?? tags,
    onClose, onChanged, onError, onNotify,
  })));
  return { onClose, onChanged, onError, onNotify };
}
const byAria = (label: string): HTMLButtonElement => {
  const found = document.body.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]');
  if (!found) throw new Error("找不到按钮：" + label);
  return found;
};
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

describe("QuickNoteTagManager（T2 共用确认口径）", () => {
  it("合并：选目标后先确认（源/目标/2 篇文档、1 条小记/不可撤销）；取消不写，确认才走合并通道并轻提示", async () => {
    const merged = render();
    act(() => byAria("合并 灵感").click());
    const target = [...document.querySelectorAll<HTMLButtonElement>(".qn-tag-merge-row")].find((btn) => (btn.textContent ?? "").includes("项目"))!;
    await act(async () => { target.click(); await Promise.resolve(); });
    const dialog = confirmDialog();
    expect(dialog.textContent).toContain("把「灵感」合并到「项目」？");
    expect(dialog.textContent).toContain("2 篇文档、1 条小记");
    expect(dialog.textContent).toContain("源标签「灵感」消失");
    expect(dialog.textContent).toContain("不可撤销");
    expect(nativeMocks.mergeQuickNoteTags).not.toHaveBeenCalled();
    // 取消：不写、留在目标选择视图
    await act(async () => { confirmButton("取消").click(); await Promise.resolve(); });
    expect(nativeMocks.mergeQuickNoteTags).not.toHaveBeenCalled();
    expect(merged.onChanged).not.toHaveBeenCalled();
    expect(document.querySelector(".qn-tag-merge-row")).not.toBeNull();
    // 再次选择并确认
    const targetAgain = [...document.querySelectorAll<HTMLButtonElement>(".qn-tag-merge-row")].find((btn) => (btn.textContent ?? "").includes("项目"))!;
    await act(async () => { targetAgain.click(); await Promise.resolve(); });
    await act(async () => { confirmButton("合并").click(); await Promise.resolve(); });
    expect(nativeMocks.mergeQuickNoteTags).toHaveBeenCalledWith("t1", "t2");
    expect(merged.onChanged).toHaveBeenCalledTimes(1);
    expect(merged.onNotify).toHaveBeenCalledWith("已把「灵感」合并到「项目」");
  });

  it("合并：只有总计数（未拆文档/小记）时确认退回「N 条关联」，不编造拆分数字", async () => {
    render({ tags: [{ id: "t1", name: "灵感", createdAt: "T", updatedAt: "T", count: 4 }, { id: "t2", name: "项目", createdAt: "T", updatedAt: "T", count: 1 }] });
    act(() => byAria("合并 灵感").click());
    const target = [...document.querySelectorAll<HTMLButtonElement>(".qn-tag-merge-row")].find((btn) => (btn.textContent ?? "").includes("项目"))!;
    await act(async () => { target.click(); await Promise.resolve(); });
    expect(confirmDialog().textContent).toContain("4 条关联");
  });

  it("行内改名撞名：先问「合并到已有标签」或「换个名字」；取消保留编辑态，确认走合并写通道", async () => {
    const merged = render();
    act(() => byAria("重命名 灵感").click());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="重命名标签 灵感"]')!;
    expect(input.value).toBe("灵感");
    setInput(input, "项目");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    expect(confirmDialog().textContent).toContain("已存在标签「项目」");
    expect(confirmDialog().textContent).toContain("是否把「灵感」合并到已有标签「项目」？");
    await act(async () => { confirmButton("换个名字").click(); await Promise.resolve(); });
    const still = document.body.querySelector<HTMLInputElement>('input[aria-label="重命名标签 灵感"]');
    expect(still).not.toBeNull();
    expect(still!.value).toBe("项目");
    expect(nativeMocks.updateQuickNoteTag).not.toHaveBeenCalled();
    expect(nativeMocks.mergeQuickNoteTags).not.toHaveBeenCalled();
    // 再次提交并确认 ⇒ 合并（不改名）
    await act(async () => { still!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    await act(async () => { confirmButton("合并到已有标签").click(); await Promise.resolve(); });
    expect(nativeMocks.mergeQuickNoteTags).toHaveBeenCalledWith("t1", "t2");
    expect(nativeMocks.updateQuickNoteTag).not.toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已把「灵感」合并到「项目」");
  });

  it("普通改名不撞名：直接 updateQuickNoteTag 并轻提示", async () => {
    const merged = render();
    act(() => byAria("重命名 灵感").click());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="重命名标签 灵感"]')!;
    setInput(input, "  待读  ");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    expect(nativeMocks.updateQuickNoteTag).toHaveBeenCalledWith("t1", { name: "待读" });
    expect(document.querySelector(".confirm-dialog")).toBeNull();
    expect(merged.onChanged).toHaveBeenCalled();
    expect(merged.onNotify).toHaveBeenCalledWith("已重命名标签为「待读」");
  });

  it("删除：复用统一确认（会同时移除文档与小记上的该标签；引用 a 篇文档、b 条小记）并轻提示", async () => {
    const merged = render();
    act(() => byAria("删除 灵感").click());
    const dialog = confirmDialog();
    expect(dialog.textContent).toContain("删除标签「灵感」？");
    expect(dialog.textContent).toContain("会同时移除文档与小记上的该标签");
    expect(dialog.textContent).toContain("2 篇文档、1 条小记");
    await act(async () => { confirmButton("删除标签").click(); await Promise.resolve(); });
    expect(nativeMocks.deleteQuickNoteTag).toHaveBeenCalledWith("t1");
    expect(merged.onNotify).toHaveBeenCalledWith("已删除标签「灵感」");
  });

  it("后端唯一性报错继续兜底：改名失败经 onError 提示，不弹确认", async () => {
    nativeMocks.updateQuickNoteTag.mockRejectedValueOnce(new Error("已存在同名标签“待读”，请改用合并"));
    const merged = render();
    act(() => byAria("重命名 灵感").click());
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="重命名标签 灵感"]')!;
    setInput(input, "待读");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await Promise.resolve(); });
    expect(document.querySelector(".confirm-dialog")).toBeNull();
    expect(merged.onError).toHaveBeenCalledWith(expect.stringContaining("已存在同名标签"));
  });
});
