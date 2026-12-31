// @vitest-environment jsdom
import { act, createElement, useCallback, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useSplitTabs, type SplitPair } from "./useSplitTabs";

let host: HTMLDivElement;
let root: Root;
interface Api {
  enterSplit(noteId: string): void;
  exitSplit(): void;
  swapSplit(): void;
  activateSplit(): void;
  closeSplit(): void;
  closeTab(noteId: string): void;
  select(noteId: string | null): void;
  dropTab(noteId: string): void;
  state(): { activeNoteId: string | null; splitPair: SplitPair | null; closed: string[]; menusClosed: number; tabs: string[] };
}
let api: Api;

function Harness({ tabs, active, split }: { tabs: string[]; active: string | null; split: SplitPair | null }) {
  const [openTabs, setOpenTabs] = useState(() => tabs.map((noteId) => ({ noteId })));
  const [activeNoteId, setActiveNoteId] = useState<string | null>(active);
  const [splitPair, setSplitPair] = useState<SplitPair | null>(split);
  const [closed, setClosed] = useState<string[]>([]);
  const menusClosed = useRef(0);
  const closeMenus = useCallback(() => { menusClosed.current++; }, []);
  const closeTabBase = useCallback((noteId: string) => {
    setClosed((current) => [...current, noteId]);
    setOpenTabs((current) => current.filter((tab) => tab.noteId !== noteId));
  }, []);
  const splitActions = useSplitTabs({ splitPair, setSplitPair, activeNoteId, setActiveNoteId, openTabs, closeMenus, closeTabBase });
  api = {
    ...splitActions,
    select: (noteId) => setActiveNoteId(noteId),
    dropTab: (noteId) => setOpenTabs((current) => current.filter((tab) => tab.noteId !== noteId)),
    state: () => ({ activeNoteId, splitPair, closed, menusClosed: menusClosed.current, tabs: openTabs.map((tab) => tab.noteId) }),
  };
  return null;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
function mount(tabs: string[], active: string | null, split: SplitPair | null = null) {
  act(() => root.render(createElement(Harness, { tabs, active, split })));
}

describe("分屏控制器 useSplitTabs", () => {
  it("进入分屏：拒绝当前标签/无活动标签；成功时收起顶栏菜单并记住左右两栏", () => {
    mount(["n1", "n2", "n3"], "n1");
    act(() => api.enterSplit("n1"));
    expect(api.state().splitPair).toBeNull();
    act(() => api.enterSplit("n2"));
    expect(api.state().splitPair).toEqual({ left: "n1", right: "n2" });
    expect(api.state().menusClosed).toBe(1);
    expect(api.state().activeNoteId).toBe("n1");
  });

  it("自愈：任一侧标签消失 / 两侧相同 ⇒ 自动退出分屏；左右互换只交换两栏", () => {
    mount(["n1", "n2"], "n1", { left: "n1", right: "n2" });
    act(() => api.swapSplit());
    expect(api.state().splitPair).toEqual({ left: "n2", right: "n1" });
    act(() => api.dropTab("n2"));
    expect(api.state().splitPair).toBeNull();
    act(() => api.exitSplit());
    expect(api.state().splitPair).toBeNull();
  });

  it("合并标签激活：回到组内最后看过的那一栏；关闭分屏保留两个标签", () => {
    mount(["n1", "n2", "n3"], "n1", { left: "n1", right: "n2" });
    act(() => api.select("n2"));
    act(() => api.select("n3"));
    act(() => api.activateSplit());
    expect(api.state().activeNoteId).toBe("n2");
    act(() => api.closeSplit());
    expect(api.state().splitPair).toBeNull();
    expect(api.state().tabs).toEqual(["n1", "n2", "n3"]);
  });

  it("关闭分屏中的标签：先退分屏再走既有 closeTabBase（其它标签保持分屏）", async () => {
    mount(["n1", "n2", "n3"], "n1", { left: "n1", right: "n2" });
    await act(async () => { await api.closeTab("n3"); });
    expect(api.state().splitPair).toEqual({ left: "n1", right: "n2" });
    expect(api.state().closed).toEqual(["n3"]);
    await act(async () => { await api.closeTab("n2"); });
    expect(api.state().splitPair).toBeNull();
    expect(api.state().closed).toEqual(["n3", "n2"]);
    expect(api.state().tabs).toEqual(["n1"]);
  });
});
