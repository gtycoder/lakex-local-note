// @vitest-environment jsdom
/** K3 保存闸：点面包屑祖先前先持久化当前脏文档；失败/冲突中止；已打开则聚焦现有页签。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MutableRefObject } from "react";
import type { OpenTab } from "../desktop/desktopTypes";
import type { PersistOutcome } from "./useSavePipeline";
import { useBreadcrumbAncestor, type UseBreadcrumbAncestorOptions } from "./useBreadcrumbAncestor";

type Nav = ReturnType<typeof useBreadcrumbAncestor>;
let host: HTMLDivElement;
let root: Root;
let navigate: Nav;

function Harness(props: UseBreadcrumbAncestorOptions) {
  navigate = useBreadcrumbAncestor(props);
  return null;
}

const tab = (noteId: string, dirty = false): OpenTab => ({ noteId, title: noteId, content: "", dirty, lastAccessedAt: 0 });
const ref = (tabs: OpenTab[]): MutableRefObject<OpenTab[]> => ({ current: tabs });

function mount(over: Partial<UseBreadcrumbAncestorOptions> = {}) {
  const options: UseBreadcrumbAncestorOptions = {
    activeNoteId: "cur",
    openTabsRef: ref([tab("cur", false)]),
    persistTab: vi.fn(async (): Promise<PersistOutcome> => ({ ok: true })),
    switchToLibrary: vi.fn(async () => true),
    focusOpenTab: vi.fn(),
    openNote: vi.fn(async () => true),
    showNotice: vi.fn(),
    ...over,
  };
  act(() => { root.render(createElement(Harness, options)); });
  return options;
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
  vi.clearAllMocks();
});

describe("K3 useBreadcrumbAncestor（保存闸）", () => {
  it("干净文档：不调用 persistTab，直接切空间并打开祖先", async () => {
    const options = mount({ activeNoteId: "cur", openTabsRef: ref([tab("cur", false)]) });
    let ok = false;
    await act(async () => { ok = await navigate("parent"); });
    expect(ok).toBe(true);
    expect(options.persistTab).not.toHaveBeenCalled();
    expect(options.switchToLibrary).toHaveBeenCalledTimes(1);
    expect(options.openNote).toHaveBeenCalledWith("parent");
  });

  it("脏文档：先持久化（按当前文档 id）再离开；成功才打开", async () => {
    const options = mount({ activeNoteId: "cur", openTabsRef: ref([tab("cur", true)]) });
    await act(async () => { await navigate("parent"); });
    expect(options.persistTab).toHaveBeenCalledWith("cur");
    expect(options.switchToLibrary).toHaveBeenCalledTimes(1);
    expect(options.openNote).toHaveBeenCalledWith("parent");
  });

  it("保存失败：中止，不切空间不打开，提示留在当前文档", async () => {
    const options = mount({
      activeNoteId: "cur",
      openTabsRef: ref([tab("cur", true)]),
      persistTab: vi.fn(async (): Promise<PersistOutcome> => ({ ok: false })),
    });
    let ok = true;
    await act(async () => { ok = await navigate("parent"); });
    expect(ok).toBe(false);
    expect(options.switchToLibrary).not.toHaveBeenCalled();
    expect(options.openNote).not.toHaveBeenCalled();
    expect(options.showNotice).toHaveBeenCalledWith("保存未完成，已留在当前文档。");
  });

  it("保存冲突（externalChanged）：同样中止，不静默覆盖", async () => {
    const options = mount({
      activeNoteId: "cur",
      openTabsRef: ref([tab("cur", true)]),
      persistTab: vi.fn(async (): Promise<PersistOutcome> => ({ ok: false, externalChanged: { diskHash: "hash" } })),
    });
    let ok = true;
    await act(async () => { ok = await navigate("parent"); });
    expect(ok).toBe(false);
    expect(options.openNote).not.toHaveBeenCalled();
    expect(options.showNotice).toHaveBeenCalled();
  });

  it("祖先已打开：聚焦现有页签，不重复 openNote", async () => {
    const options = mount({
      activeNoteId: "cur",
      openTabsRef: ref([tab("cur", false), tab("parent", false)]),
    });
    await act(async () => { await navigate("parent"); });
    expect(options.focusOpenTab).toHaveBeenCalledWith("parent");
    expect(options.openNote).not.toHaveBeenCalled();
  });

  it("点当前文档自身 / 空 id：no-op", async () => {
    const options = mount();
    let a = true; let b = true;
    await act(async () => { a = await navigate("cur"); b = await navigate(""); });
    expect(a).toBe(false);
    expect(b).toBe(false);
    expect(options.persistTab).not.toHaveBeenCalled();
  });
});
