// @vitest-environment jsdom
/**
 * 261213 活动轨（A 方案）行为护栏：
 *  ① 上组 = 五个一级空间、下组 = 回收站/资源、最底 = 偏好设置（顺序 = spaceNav 单一来源）；
 *  ② 选中态 = 当前空间（aria-current=page + kit is-selected），点击切空间；设置钮单独回调；
 *  ③ 设置里关闭的可关闭空间（AI 写作 / 日记）不出现在轨上（与 ⌘ 快捷键失效同一判据）。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DesktopActivityRail } from "./DesktopActivityRail";

const hiddenState = vi.hoisted(() => ({ ids: [] as string[] }));

vi.mock("../hooks/useHiddenDesktopSpaces", () => ({
  useHiddenDesktopSpaces: () => ({
    hidden: hiddenState.ids,
    visible: [],
    isVisible: (id: string) => !hiddenState.ids.includes(id),
    toggle: () => undefined,
  }),
}));

let host: HTMLDivElement;
let root: Root;
const onSwitchWorkspace = vi.fn();
const onOpenSettings = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  hiddenState.ids = [];
  onSwitchWorkspace.mockReset();
  onOpenSettings.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

function render(desktopWorkspace: "library" | "quick-notes" | "tags" | "ai-writing" | "diary" | "trash" | "resources" = "library") {
  act(() => {
    root.render(<DesktopActivityRail desktopWorkspace={desktopWorkspace} onSwitchWorkspace={onSwitchWorkspace} onOpenSettings={onOpenSettings} />);
  });
}

const rail = () => host.querySelector<HTMLElement>('nav[aria-label="一级空间"]')!;
const labels = () => [...rail().querySelectorAll<HTMLButtonElement>("button")].map((b) => b.getAttribute("aria-label"));
const button = (label: string) => rail().querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!;

describe("桌面活动轨（一级空间固定展示）", () => {
  it("上组五个一级空间 + 工作空间/设置贴底；顺序与 spaceNav 单一来源一致", () => {
    render();
    expect(rail()).not.toBeNull();
    expect(labels()).toEqual(["知识库", "小记", "标签", "AI 写作", "日记", "回收站", "资源", "偏好设置"]);
    expect(rail().querySelectorAll(".activity-rail__spacer").length).toBe(1);
    expect(rail().querySelectorAll("button").length).toBe(8);
  });

  it("选中态 = 当前空间（aria-current + kit is-selected），点击切空间；设置钮单独回调", () => {
    render("tags");
    const active = button("标签");
    expect(active.getAttribute("aria-current")).toBe("page");
    expect(active.classList.contains("is-selected")).toBe(true);
    expect(button("知识库").getAttribute("aria-current")).toBeNull();
    act(() => { button("小记").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
    act(() => { button("回收站").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("trash");
    act(() => { button("偏好设置").click(); });
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("设置里关闭的可关闭空间不出现在轨上（AI 写作 / 日记各自可关）", () => {
    hiddenState.ids = ["ai-writing"];
    render();
    expect(labels()).toEqual(["知识库", "小记", "标签", "日记", "回收站", "资源", "偏好设置"]);
    hiddenState.ids = ["ai-writing", "diary"];
    render();
    expect(labels()).toEqual(["知识库", "小记", "标签", "回收站", "资源", "偏好设置"]);
  });
});
